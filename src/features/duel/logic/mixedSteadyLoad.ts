/**
 * 混编 200 人口双侧稳态载入引擎（issue 2584）。
 * 严守按需动态加载：冷开 #/duel?m=mix 不加载阵容数据、C1/C3 或圣物分包；全程零加载 relicIncome。
 */
import type { Core } from '../../../data/core';
import { militaryTechAge } from '../../../domain/availabilityAge';
import type { CivFormationRoute } from '../../../domain/civFormations';
import { TREBUCHET_UNIT_ID } from '../../../domain/gameIds';
import { encodeMixedDuel, type MixedDuelInput, type MixedSideInput } from '../../../domain/mixedDuelParams';
import { MIXED_RULE } from '../../../domain/mixedFight';
import { defaultFormationSteadyValues, type FormationSteadyPace } from '../../../domain/formationSteadyRoute';
import type { FormationDuelScaleInputRow } from '../../../domain/formationDuelScale';
import type { SimContext } from '../../../domain/simulator';
import type { Trees } from '../../../domain/types';
import { isPresetSelectableMixedTech, resolveMixedSide } from './mixedDuel';

export interface MixedSteadyEngine {
  readonly civFormations: typeof import('../../../domain/civFormations');
  readonly steady: typeof import('../../../domain/formationImperialSteady');
  readonly scale: typeof import('../../../domain/formationDuelScale');
  readonly production: typeof import('../../../domain/production');
  readonly trainTotal: typeof import('../../../domain/trainTotal');
}

export interface MixedSteadyRouteOption {
  readonly key: string;
  readonly routeId: string;
  readonly pick: string;
  readonly label: string;
  readonly unitIds: readonly number[];
  readonly route: CivFormationRoute;
}

export interface MixedSteadySideMeta {
  readonly civ: string;
  readonly civZh: string;
  readonly option: MixedSteadyRouteOption;
  readonly techIds: readonly string[];
  readonly techCount: number;
  readonly trebExcluded: boolean;
  readonly reseedApplicable: boolean;
  readonly reseedUnmodeledReason: string | null;
  readonly origRows: readonly FormationDuelScaleInputRow[];
}

export type MixedSteadyPreviewResult =
  | {
      readonly ok: true;
      readonly paceMinutes: FormationSteadyPace;
      readonly closeFarmReseed: boolean;
      readonly scaled: boolean;
      readonly scaleFactor: number;
      readonly aOrigTotal: number;
      readonly bOrigTotal: number;
      readonly aScaledTotal: number;
      readonly bScaledTotal: number;
      readonly origRatio: string;
      readonly scaledRatio: string;
      readonly a: MixedSteadySideMeta;
      readonly b: MixedSteadySideMeta;
      readonly coScaledSides: { readonly a: MixedSideInput; readonly b: MixedSideInput };
      readonly unscaledSides: { readonly a: MixedSideInput; readonly b: MixedSideInput };
    }
  | {
      readonly ok: false;
      readonly side: 'a' | 'b' | 'pair';
      readonly message: string;
    };

let engineCache: MixedSteadyEngine | null = null;
let enginePromise: Promise<MixedSteadyEngine> | null = null;

/** 单一懒加载入口；失败自动清空缓存供重试。严禁导入 relicIncome。 */
export function loadMixedSteadyEngine(): Promise<MixedSteadyEngine> {
  if (engineCache) return Promise.resolve(engineCache);
  enginePromise ??= Promise.all([
    import('../../../domain/civFormations'),
    import('../../../domain/formationImperialSteady'),
    import('../../../domain/formationDuelScale'),
    import('../../../domain/production'),
    import('../../../domain/trainTotal'),
  ]).then(
    ([civFormations, steady, scale, production, trainTotal]) => {
      engineCache = { civFormations, steady, scale, production, trainTotal };
      return engineCache;
    },
    (err: unknown) => {
      enginePromise = null;
      throw err;
    },
  );
  return enginePromise;
}

export function listFormalImperialOptions(
  civ: string,
  core: Core,
  civFormations: MixedSteadyEngine['civFormations'],
): MixedSteadyRouteOption[] {
  const routes = civFormations.formationRoutesForAge(civ, 4);
  const options: MixedSteadyRouteOption[] = [];
  for (const route of routes) {
    if (route.age !== 4 || route.candidate === true) continue;
    const count = Math.max(1, route.units.choices?.length ?? 0);
    for (let i = 0; i < count; i += 1) {
      const group = route.units.choices?.[i];
      const pick = i > 0 && group ? group.join('.') : '';
      const unitIds = [...new Set([...route.units.core, ...(group ?? [])])];
      const label = route.units.choices?.length
        ? unitIds.map((uid) => core.unitById[uid]?.zh ?? `单位 ${uid}`).join('＋')
        : route.title;
      options.push({
        key: pick ? `${route.id}|${pick}` : route.id,
        routeId: route.id,
        pick,
        label,
        unitIds,
        route,
      });
    }
  }
  return options;
}

/** 仅当当前侧为帝王且兵种集合恰好唯一匹配 1 条正式路线时预选，否则返回 null 请玩家选择。 */
export function matchInitialRouteOption(
  sideInput: MixedSideInput,
  options: readonly MixedSteadyRouteOption[],
): MixedSteadyRouteOption | null {
  if (sideInput.age !== '4') return null;
  const rowUids = new Set(sideInput.rows.map((r) => Number(r.uid)).filter((n) => Number.isSafeInteger(n) && n > 0));
  if (rowUids.size === 0) return null;
  const matches = options.filter((opt) => {
    if (opt.unitIds.length !== rowUids.size) return false;
    return opt.unitIds.every((id) => rowUids.has(id));
  });
  return matches.length === 1 ? matches[0]! : null;
}

function fullImperialCombatTechIds(
  ctx: SimContext,
  core: Core,
  civ: string,
  rows: readonly { readonly uid: string; readonly qty: string }[],
): { readonly ok: true; readonly techIds: string[] } | { readonly ok: false; readonly message: string } {
  const probeInput: MixedSideInput = { civ, age: '4', techs: [], rows: rows.map((r) => ({ uid: r.uid, qty: r.qty })) };
  const probeView = resolveMixedSide(ctx, core, probeInput, 'a');
  const techIds = probeView.techs
    .filter((t) => isPresetSelectableMixedTech(t) && militaryTechAge(civ, t.t.id, t.t.age) <= 4)
    .map((t) => String(t.t.id))
    .sort((a, b) => Number(a) - Number(b));
  const verifiedView = resolveMixedSide(ctx, core, { ...probeInput, techs: techIds }, 'a');
  if (verifiedView.errors.length > 0 || !verifiedView.army) {
    return { ok: false, message: verifiedView.errors[0]?.message ?? '帝王满战斗科技校验失败。' };
  }
  return { ok: true, techIds };
}

function formatRatio(num: number, den: number): string {
  if (!Number.isFinite(num) || !Number.isFinite(den) || den <= 0) return '—';
  return (num / den).toFixed(4).replace(/\.?0+$/, '');
}

export function canonicalMixedSidesSig(input: Pick<MixedDuelInput, 'a' | 'b'>, dataVersion: string): string {
  return encodeMixedDuel({ rule: MIXED_RULE, data: dataVersion, a: input.a, b: input.b }).toString();
}

export function isReseedApplicableForCiv(civ: string): { applicable: boolean; reason: string | null } {
  if (civ === 'Khitans') return { applicable: false, reason: '牧场取代农田，暂不估算农田补种木耗。' };
  if (civ === 'Mayans') return { applicable: false, reason: '持久农田实收待核，暂不估算补种木耗。' };
  return { applicable: true, reason: null };
}

function solveSideForDuel(
  engine: MixedSteadyEngine,
  ctx: SimContext,
  core: Core,
  trees: Trees,
  side: 'a' | 'b',
  civ: string,
  civZh: string,
  option: MixedSteadyRouteOption,
  paceMinutes: FormationSteadyPace,
  closeFarmReseed: boolean,
): { readonly ok: true; readonly meta: MixedSteadySideMeta } | { readonly ok: false; readonly side: 'a' | 'b'; readonly message: string } {
  const sideLabel = side === 'a' ? 'A 方' : 'B 方';
  const catalog = { core, trees };
  const heroUnitIds = option.unitIds.filter((uid) => core.unitById[uid]?.trainLimit !== undefined);
  const refillUnitIds = option.unitIds.filter((uid) => core.unitById[uid]?.trainLimit === undefined);

  const freeSet = engine.production.freeProductionTechs(catalog, { civ, age: 4 });
  const unlockProbe = engine.trainTotal.evaluateTrainTotal(catalog, {
    civ, age: 4, ageRaw: null, techs: [], rows: refillUnitIds.map((unit) => ({ unit, qty: '1' })),
  });
  const requiredPaidUnlocks = [...new Set(
    unlockProbe.lines.flatMap((line) =>
      line.status === 'unavail' && line.needUnlockId !== null && !freeSet.has(line.needUnlockId) ? [line.needUnlockId] : [],
    ),
  )].sort((x, y) => x - y);

  const costTechIds = option.route.costTechGuidance ? [option.route.costTechGuidance.techId] : [];
  const steadyValues = { ...defaultFormationSteadyValues(false), mode: 'pace' as const, paceMinutes, closeFarmReseed };
  const res = engine.steady.solveFormationImperialSteady({
    ctx: catalog,
    civ,
    refillUnitIds,
    heroUnitIds,
    activePaidUnlockIds: requiredPaidUnlocks,
    activeCostTechIds: costTechIds,
    roleOverrides: option.route.batchRoleOverrides,
    steady: steadyValues,
    closeFarmReseed,
  });
  if (!res.ok || (res.status !== 'ok' && res.status !== 'hero-only')) {
    const reason = res.ok ? '余军不足以编齐双方，请更换搭配。' : res.reason;
    return { ok: false, side, message: `${sideLabel}${reason}` };
  }

  const rawRows: FormationDuelScaleInputRow[] = [];
  for (const uid of heroUnitIds) {
    const unit = core.unitById[uid];
    if (unit?.trainLimit) rawRows.push({ unitId: uid, unitZh: unit.zh, qty: unit.trainLimit, trainCount: 1, trainLimit: unit.trainLimit });
  }
  for (const row of res.allocation?.ok ? res.allocation.rows : []) {
    if (heroUnitIds.includes(row.unitId)) continue;
    const unit = core.unitById[row.unitId];
    rawRows.push({
      unitId: row.unitId,
      unitZh: unit?.zh ?? `单位 ${row.unitId}`,
      qty: row.qty,
      ...(unit?.trainCount !== undefined ? { trainCount: unit.trainCount } : {}),
    });
  }

  const trebExcluded = rawRows.some((r) => r.unitId === TREBUCHET_UNIT_ID);
  const fieldRows = rawRows.filter((r) => r.unitId !== TREBUCHET_UNIT_ID && r.qty > 0);
  if (fieldRows.length === 0) {
    return { ok: false, side, message: `${sideLabel}没有可参战的野战兵，请更换搭配。` };
  }
  const techRes = fullImperialCombatTechIds(ctx, core, civ, fieldRows.map((r) => ({ uid: String(r.unitId), qty: String(r.qty) })));
  if (!techRes.ok) {
    return { ok: false, side, message: `${sideLabel}${techRes.message}` };
  }
  const reseedInfo = isReseedApplicableForCiv(civ);
  return {
    ok: true,
    meta: {
      civ, civZh, option,
      techIds: techRes.techIds,
      techCount: techRes.techIds.length,
      trebExcluded,
      reseedApplicable: reseedInfo.applicable,
      reseedUnmodeledReason: reseedInfo.reason,
      origRows: fieldRows,
    },
  };
}

export function computeMixedSteadyPairPreview({
  engine,
  ctx,
  core,
  trees,
  aCiv,
  aCivZh,
  aOption,
  bCiv,
  bCivZh,
  bOption,
  paceMinutes,
  closeFarmReseed,
}: {
  readonly engine: MixedSteadyEngine;
  readonly ctx: SimContext;
  readonly core: Core;
  readonly trees: Trees;
  readonly aCiv: string;
  readonly aCivZh: string;
  readonly aOption: MixedSteadyRouteOption;
  readonly bCiv: string;
  readonly bCivZh: string;
  readonly bOption: MixedSteadyRouteOption;
  readonly paceMinutes: FormationSteadyPace;
  readonly closeFarmReseed: boolean;
}): MixedSteadyPreviewResult {
  const aRes = solveSideForDuel(engine, ctx, core, trees, 'a', aCiv, aCivZh, aOption, paceMinutes, closeFarmReseed);
  if (!aRes.ok) return aRes;
  const bRes = solveSideForDuel(engine, ctx, core, trees, 'b', bCiv, bCivZh, bOption, paceMinutes, closeFarmReseed);
  if (!bRes.ok) return bRes;

  const coScale = engine.scale.coScaleFormationDuelPair(aRes.meta.origRows, bRes.meta.origRows, 120);
  if (!coScale.ok) {
    return { ok: false, side: 'pair', message: '无法按上限编齐双方，请更换搭配。' };
  }

  const toSide = (civ: string, techs: readonly string[], rows: readonly { unitId: number; qty: number }[]): MixedSideInput => ({
    civ, age: '4', techs: [...techs], rows: rows.map((r) => ({ uid: String(r.unitId), qty: String(r.qty) })),
  });
  const unscaledSides = {
    a: toSide(aCiv, aRes.meta.techIds, aRes.meta.origRows.map((r) => ({ unitId: r.unitId, qty: r.qty }))),
    b: toSide(bCiv, bRes.meta.techIds, bRes.meta.origRows.map((r) => ({ unitId: r.unitId, qty: r.qty }))),
  };
  const coScaledSides = {
    a: toSide(aCiv, aRes.meta.techIds, coScale.a.rows.map((r) => ({ unitId: r.unitId, qty: r.scaledQty }))),
    b: toSide(bCiv, bRes.meta.techIds, coScale.b.rows.map((r) => ({ unitId: r.unitId, qty: r.scaledQty }))),
  };

  return {
    ok: true,
    paceMinutes,
    closeFarmReseed,
    scaled: coScale.scaled,
    scaleFactor: coScale.scaleFactor,
    aOrigTotal: coScale.a.originalTotal,
    bOrigTotal: coScale.b.originalTotal,
    aScaledTotal: coScale.a.scaledTotal,
    bScaledTotal: coScale.b.scaledTotal,
    origRatio: formatRatio(coScale.a.originalTotal, coScale.b.originalTotal),
    scaledRatio: formatRatio(coScale.a.scaledTotal, coScale.b.scaledTotal),
    a: aRes.meta,
    b: bRes.meta,
    coScaledSides,
    unscaledSides,
  };
}
