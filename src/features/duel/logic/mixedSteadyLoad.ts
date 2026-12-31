/**
 * 混编 200 人口双侧稳态与单侧 B 方快捷选阵引擎（issue 2584 / issue 2615）。
 * 严守按需动态加载：冷开 #/duel?m=mix 不加载阵容数据、C1/C3 或圣物分包；全程零加载 relicIncome；零跨 feature 导入。
 */
import { civByEn } from '../../../data';
import type { Core } from '../../../data/core';
import type { CivFormationRoute } from '../../../domain/civFormations';
import type { FormationDuelScaleInputRow } from '../../../domain/formationDuelScale';
import { defaultFormationSteadyValues, type FormationSteadyPace } from '../../../domain/formationSteadyRoute';
import { isDuelExcludedUnit } from '../../../domain/duelBudget';
import { TREBUCHET_UNIT_ID } from '../../../domain/gameIds';
import { collectFieldMixedTechOptions, computeMixedSideEntityTotal, selectEraMixedCombatTechIds } from '../../../domain/mixedCombatTechs';
import { encodeMixedDuel, type MixedDuelInput, type MixedSideInput } from '../../../domain/mixedDuelParams';
import { MIXED_RULE } from '../../../domain/mixedFight';
import { canGarrisonInRam, isRamUnitId, RAM_GARRISON_CAPACITY } from '../../../domain/ramGarrison';
import { AGE_ZH } from '../../../domain/ratings';
import { parseRelicCount } from '../../../domain/relicParams';
import { fmtTrim } from '../../../domain/shared/formatNumbers';
import { SIM2D_MAX_PER_SIDE } from '../../../domain/sim2d/types';
import type { SimContext } from '../../../domain/simulator';
import type { Trees } from '../../../domain/types';
import { unitAvailable } from '../../../domain/unitAvailability';
import { resolveUnitOrForm } from '../../../domain/unitForm';
import { resolveEffectiveUnitPopSpaceMilli } from '../../../domain/unitPopulation';
import { positiveId, resolveMixedSide, type MixedSideView } from './mixedDuel';
import type { MixedSteadyOriginSession } from './mixedQuickLoadBridge';

export type MixedSteadyAge = 2 | 3 | 4;
export type MixedSteadyModalMode = 'pair' | 'single-b';
export type MixedSingleBScaleMode = 'steady' | 'match-pop';

export interface MixedSteadyEngine {
  readonly civFormations: typeof import('../../../domain/civFormations');
  readonly steady: typeof import('../../../domain/formationImperialSteady');
  readonly scale: typeof import('../../../domain/formationDuelScale');
  readonly production: typeof import('../../../domain/production');
  readonly trainTotal: typeof import('../../../domain/trainTotal');
  readonly alloc: typeof import('../../../domain/formationBatchAlloc');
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
  readonly popCap: number;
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

export interface MixedSingleBASnapshot {
  readonly valid: boolean;
  readonly civZh: string;
  readonly age: number;
  readonly isDarkAge: boolean;
  readonly rows: readonly { readonly uid: number; readonly unitZh: string; readonly qty: number; readonly popUsedMilli: number }[];
  readonly totalQty: number;
  readonly fieldPopMilli: number;
  readonly techCount: number;
  readonly buildingCount: number;
  readonly combatGarrisonCount: number;
  readonly buildingRelicCount: number;
  readonly ramGarrisonTotal: number;
  readonly hasKite: boolean;
  readonly relics: number;
  readonly aEntityTotal: number;
  readonly aIsPureBuilding: boolean;
  readonly aHasBuildings: boolean;
  readonly matchPopAllowed: boolean;
}

export type MixedSingleBFallbackTier = 'sim2d' | 'analytic-field' | 'analytic-mixed' | 'static-fallback' | 'over-hard-cap';

export type MixedSingleBPreviewResult =
  | {
      readonly ok: true;
      readonly bCiv: string;
      readonly bCivZh: string;
      readonly bPopCap: number;
      readonly bAge: MixedSteadyAge;
      readonly bOption: MixedSteadyRouteOption;
      readonly scaleMode: MixedSingleBScaleMode;
      readonly paceMinutes: FormationSteadyPace;
      readonly closeFarmReseed: boolean;
      readonly budgetPop: number | null;
      readonly budgetNotice: string | null;
      readonly bSide: MixedSideInput;
      readonly bUnitRows: readonly { readonly uid: number; readonly unitZh: string; readonly qty: number }[];
      readonly bTotal: number;
      readonly techCount: number;
      readonly trebExcluded: boolean;
      readonly reseedApplicable: boolean;
      readonly reseedUnmodeledReason: string | null;
      readonly overHardCap: boolean;
      readonly staticFallbackBlocked: boolean;
      readonly fallbackTier: MixedSingleBFallbackTier;
      readonly fallbackNotice: string | null;
    }
  | {
      readonly ok: false;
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
    import('../../../domain/formationBatchAlloc'),
  ]).then(
    ([civFormations, steady, scale, production, trainTotal, alloc]) => {
      engineCache = { civFormations, steady, scale, production, trainTotal, alloc };
      return engineCache;
    },
    (err: unknown) => {
      enginePromise = null;
      throw err;
    },
  );
  return enginePromise;
}

export function listFormalAgeOptions(
  civ: string,
  age: MixedSteadyAge,
  core: Core,
  civFormations: MixedSteadyEngine['civFormations'],
): MixedSteadyRouteOption[] {
  if (!civ) return [];
  const routes = civFormations.formationRoutesForAge(civ, age);
  const options: MixedSteadyRouteOption[] = [];
  for (const route of routes) {
    if (route.style === 'fun' || route.age !== age || route.candidate === true) continue;
    const count = Math.max(1, route.units.choices?.length ?? 0);
    for (let i = 0; i < count; i += 1) {
      const group = route.units.choices?.[i];
      const pick = i > 0 && group ? group.join('.') : '';
      const unitIds = [...new Set([...route.units.core, ...(group ?? [])])];
      const label = route.units.choices?.length
        ? unitIds.map((uid) => core.unitById[uid]?.zh ?? `单位 ${uid}`).join('＋')
        : route.title;
      options.push({ key: pick ? `${route.id}|${pick}` : route.id, routeId: route.id, pick, label, unitIds, route });
    }
  }
  return options;
}

export function listFormalImperialOptions(
  civ: string,
  core: Core,
  civFormations: MixedSteadyEngine['civFormations'],
): MixedSteadyRouteOption[] {
  return listFormalAgeOptions(civ, 4, core, civFormations);
}

/** 仅当当前侧为帝王且兵种集合恰好唯一匹配 1 条正式路线时预选，否则返回 null 请玩家选择。 */
export function matchInitialRouteOption(
  sideInput: MixedSideInput,
  options: readonly MixedSteadyRouteOption[],
): MixedSteadyRouteOption | null {
  if (sideInput.age !== '4') return null;
  const rowUids = new Set(sideInput.rows.map((r) => Number(r.uid)).filter((n) => Number.isSafeInteger(n) && n > 0));
  if (rowUids.size === 0) return null;
  const matches = options.filter((opt) => opt.unitIds.length === rowUids.size && opt.unitIds.every((id) => rowUids.has(id)));
  return matches.length === 1 ? matches[0]! : null;
}

/** 单源筛选路线命中的非免费费用与人口独科（collectFieldMixedTechOptions 内部已按 militaryTechAge <= age 过滤）。 */
function resolveRouteCostAndPopTechIds(
  engine: MixedSteadyEngine, ctx: SimContext, core: Core, trees: Trees,
  civ: string, age: MixedSteadyAge, unitIds: readonly number[],
  freeSet: ReadonlySet<number> = engine.production.freeProductionTechs({ core, trees }, { civ, age }),
): number[] {
  const rows = unitIds.map((uid) => {
    const resolved = resolveUnitOrForm(core.units, core.unitById, uid);
    return { unit: resolved?.unit, owner: resolved?.owner };
  });
  const candidates = collectFieldMixedTechOptions({ ctx, civ, age, rows });
  return Array.from(candidates.values())
    .filter((opt) => opt.t.type === 'UniqueTech' && (opt.cost || opt.partial || opt.popSpace) && !freeSet.has(opt.t.id))
    .map((opt) => opt.t.id)
    .sort((a, b) => a - b);
}

function fullEraCombatTechIds(
  ctx: SimContext,
  core: Core,
  civ: string,
  age: MixedSteadyAge,
  unitIds: readonly number[],
  extraTechIds: readonly number[] = [],
): { readonly ok: true; readonly techIds: string[] } | { readonly ok: false; readonly message: string } {
  const probeInput: MixedSideInput = { civ, age: String(age), techs: [], rows: unitIds.map((uid) => ({ uid: String(uid), qty: '1' })) };
  const probeView = resolveMixedSide(ctx, core, probeInput, 'a');
  const techIds = selectEraMixedCombatTechIds(probeView.techs, civ, age, extraTechIds).map(String);
  const verifiedView = resolveMixedSide(ctx, core, { ...probeInput, techs: techIds }, 'a');
  if (verifiedView.errors.length > 0 || !verifiedView.army) {
    return { ok: false, message: verifiedView.errors[0]?.message ?? '战斗科技校验失败，请更换搭配。' };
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

/**
 * 静态兜底仅作动态引擎未就绪前预设展示；引擎就绪后由 resolveDynamicReseedAvailability
 * 调真实域函数 resolveImperialFarmReseedAvailability 决定（issue 2621）。
 */
export function isReseedApplicableForCiv(civ: string): { applicable: boolean; reason: string | null } {
  return civ ? { applicable: true, reason: null } : { applicable: false, reason: null };
}

export function resolveDynamicReseedAvailability(
  engine: MixedSteadyEngine | null,
  core: Core,
  trees: Trees,
  civ: string,
): { applicable: boolean; reason: string | null; mayanDatNote: boolean } {
  if (!civ) return { applicable: false, reason: null, mayanDatNote: false };
  if (!engine) {
    const fallback = isReseedApplicableForCiv(civ);
    return { ...fallback, mayanDatNote: false };
  }
  return engine.steady.resolveImperialFarmReseedAvailability({ core, trees }, civ);
}

export function buildSteadyOriginSession(
  preview: Extract<MixedSteadyPreviewResult, { ok: true }>,
  sessionId: number,
  boundSideSig: string,
): MixedSteadyOriginSession {
  return {
    sessionId,
    mode: preview.scaled ? 'co-scaled-2d' : 'unscaled-2d',
    boundSideSig,
    paceMinutes: preview.paceMinutes,
    closeFarmReseed: preview.closeFarmReseed,
    aCivZh: preview.a.civZh,
    bCivZh: preview.b.civZh,
    aTitle: preview.a.option.label,
    bTitle: preview.b.option.label,
    aTechCount: preview.a.techCount,
    bTechCount: preview.b.techCount,
    aTrebExcluded: preview.a.trebExcluded,
    bTrebExcluded: preview.b.trebExcluded,
    scaled: preview.scaled,
    scaleFactor: preview.scaleFactor,
    aOrigTotal: preview.aOrigTotal,
    bOrigTotal: preview.bOrigTotal,
    aScaledTotal: preview.aScaledTotal,
    bScaledTotal: preview.bScaledTotal,
    origRatio: preview.origRatio,
    scaledRatio: preview.scaledRatio,
    coScaledSides: preview.coScaledSides,
    unscaledSides: preview.unscaledSides,
  };
}

export function buildSingleBASnapshot(
  core: Core,
  ctx: SimContext,
  inputA: MixedSideInput,
  viewA: MixedSideView | null | undefined,
): MixedSingleBASnapshot {
  const age = /^[1-4]$/.test(inputA.age) ? Number(inputA.age) : 4;
  const techNums = inputA.techs.map(Number).filter((n) => Number.isSafeInteger(n) && n > 0);
  const popCtx = { unitById: core.unitById, techById: core.techById, trees: ctx.trees, age: age as 1 | 2 | 3 | 4 };
  const rows = inputA.rows.map((r, i) => {
    const uid = Number(r.uid);
    const qty = Number(r.qty);
    const safeQty = Number.isSafeInteger(qty) && qty > 0 ? qty : 0;
    const popEachMilli = Number.isSafeInteger(uid) && uid > 0 ? resolveEffectiveUnitPopSpaceMilli(uid, inputA.civ, techNums, popCtx) : 1000;
    const unitZh = viewA?.rows[i]?.unit?.zh ?? core.unitById[uid]?.zh ?? `单位 ${r.uid}`;
    return { uid, unitZh, qty: safeQty, popUsedMilli: safeQty * popEachMilli };
  });
  const totalQty = rows.reduce((s, r) => s + r.qty, 0);
  const fieldPopMilli = rows.reduce((s, r) => s + r.popUsedMilli, 0);
  // issue 2741：优先复用 viewA.entityCounts；兜底仅复用 computeMixedSideEntityTotal 与已校验冲车乘员口径。
  const validCiv = Boolean(civByEn(inputA.civ) && ctx.trees.t[inputA.civ]);
  const validAge = /^[1-4]$/.test(inputA.age);
  const ramGarrisonFallback = viewA?.entityCounts
    ? 0
    : rows.reduce((sum, r, i) => {
        if (r.qty <= 0) return sum;
        const viewGar = viewA?.rows[i]?.ramGarrison;
        if (viewGar) return viewGar.valid ? sum + r.qty * viewGar.countPerRam : sum;
        const gar = inputA.rows[i]?.garrison;
        if (!gar || !isRamUnitId(r.uid)) return sum;
        const gUid = positiveId(gar.uid);
        const gQty = positiveId(gar.qty);
        if (gUid === null || gQty === null || gQty > RAM_GARRISON_CAPACITY) return sum;
        const gRes = resolveUnitOrForm(core.units, core.unitById, gUid);
        if (!gRes || !gRes.owner.civs.length || isDuelExcludedUnit(gRes.unit.id) || !canGarrisonInRam(gRes.unit)) return sum;
        if (!validCiv || !validAge || !gRes.owner.civs.includes(inputA.civ) || !unitAvailable({ core, trees: ctx.trees }, inputA.civ, gRes.owner.id, age)) return sum;
        return sum + r.qty * gQty;
      }, 0);
  const counts = viewA?.entityCounts ?? computeMixedSideEntityTotal(totalQty, inputA.buildings, ramGarrisonFallback);
  const buildingCount = counts.buildingCount;
  const aIsPureBuilding = inputA.rows.length === 0 && buildingCount > 0;
  const aHasBuildings = buildingCount > 0;
  return {
    valid: Boolean(viewA && viewA.errors.length === 0 && viewA.army),
    civZh: civByEn(inputA.civ)?.zh ?? inputA.civ,
    age,
    isDarkAge: age === 1,
    rows,
    totalQty,
    fieldPopMilli,
    techCount: new Set(inputA.techs.filter(Boolean)).size,
    buildingCount,
    combatGarrisonCount: counts.combatGarrisonCount,
    buildingRelicCount: counts.relicCount,
    ramGarrisonTotal: counts.ramGarrisonTotal,
    hasKite: inputA.kite === true,
    relics: parseRelicCount(inputA.relics),
    aEntityTotal: counts.entityTotal,
    aIsPureBuilding,
    aHasBuildings,
    matchPopAllowed: fieldPopMilli > 0 && fieldPopMilli <= 200_000,
  };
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

  const costTechIds = resolveRouteCostAndPopTechIds(engine, ctx, core, trees, civ, 4, option.unitIds, freeSet);
  const steadyValues = { ...defaultFormationSteadyValues(false), mode: 'pace' as const, paceMinutes, closeFarmReseed };
  const res = engine.steady.solveFormationImperialSteady({
    ctx: catalog, civ, refillUnitIds, heroUnitIds,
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
      unitId: row.unitId, unitZh: unit?.zh ?? `单位 ${row.unitId}`, qty: row.qty,
      ...(unit?.trainCount !== undefined ? { trainCount: unit.trainCount } : {}),
    });
  }

  const trebExcluded = rawRows.some((r) => r.unitId === TREBUCHET_UNIT_ID);
  const fieldRows = rawRows.filter((r) => r.unitId !== TREBUCHET_UNIT_ID && r.qty > 0);
  if (fieldRows.length === 0) return { ok: false, side, message: `${sideLabel}没有可参战的野战兵，请更换搭配。` };
  const techRes = fullEraCombatTechIds(ctx, core, civ, 4, fieldRows.map((r) => r.unitId), costTechIds);
  if (!techRes.ok) return { ok: false, side, message: `${sideLabel}${techRes.message}` };
  const reseedInfo = engine.steady.resolveImperialFarmReseedAvailability(catalog, civ);
  const popCap = Math.floor(res.popCapMilli / 1000);
  return {
    ok: true,
    meta: {
      civ, civZh, popCap, option, techIds: techRes.techIds, techCount: techRes.techIds.length, trebExcluded,
      reseedApplicable: reseedInfo.applicable, reseedUnmodeledReason: reseedInfo.reason, origRows: fieldRows,
    },
  };
}

export function computeMixedSteadyPairPreview({
  engine, ctx, core, trees, aCiv, aCivZh, aOption, bCiv, bCivZh, bOption, paceMinutes, closeFarmReseed,
}: {
  readonly engine: MixedSteadyEngine; readonly ctx: SimContext; readonly core: Core; readonly trees: Trees;
  readonly aCiv: string; readonly aCivZh: string; readonly aOption: MixedSteadyRouteOption;
  readonly bCiv: string; readonly bCivZh: string; readonly bOption: MixedSteadyRouteOption;
  readonly paceMinutes: FormationSteadyPace; readonly closeFarmReseed: boolean;
}): MixedSteadyPreviewResult {
  const aRes = solveSideForDuel(engine, ctx, core, trees, 'a', aCiv, aCivZh, aOption, paceMinutes, closeFarmReseed);
  if (!aRes.ok) return aRes;
  const bRes = solveSideForDuel(engine, ctx, core, trees, 'b', bCiv, bCivZh, bOption, paceMinutes, closeFarmReseed);
  if (!bRes.ok) return bRes;
  const coScale = engine.scale.coScaleFormationDuelPair(aRes.meta.origRows, bRes.meta.origRows, 120);
  if (!coScale.ok) return { ok: false, side: 'pair', message: '无法按上限编齐双方，请更换搭配。' };

  const toSide = (civ: string, techs: readonly string[], rows: readonly { unitId: number; qty: number }[]): MixedSideInput => ({
    civ, age: '4', techs: [...techs], rows: rows.map((r) => ({ uid: String(r.unitId), qty: String(r.qty) })),
  });
  return {
    ok: true, paceMinutes, closeFarmReseed, scaled: coScale.scaled, scaleFactor: coScale.scaleFactor,
    aOrigTotal: coScale.a.originalTotal, bOrigTotal: coScale.b.originalTotal,
    aScaledTotal: coScale.a.scaledTotal, bScaledTotal: coScale.b.scaledTotal,
    origRatio: formatRatio(coScale.a.originalTotal, coScale.b.originalTotal),
    scaledRatio: formatRatio(coScale.a.scaledTotal, coScale.b.scaledTotal),
    a: aRes.meta, b: bRes.meta,
    coScaledSides: {
      a: toSide(aCiv, aRes.meta.techIds, coScale.a.rows.map((r) => ({ unitId: r.unitId, qty: r.scaledQty }))),
      b: toSide(bCiv, bRes.meta.techIds, coScale.b.rows.map((r) => ({ unitId: r.unitId, qty: r.scaledQty }))),
    },
    unscaledSides: {
      a: toSide(aCiv, aRes.meta.techIds, aRes.meta.origRows),
      b: toSide(bCiv, bRes.meta.techIds, bRes.meta.origRows),
    },
  };
}

/** 单侧 B 方选阵预览与真实引擎四档回落判定（issue 2615）。 */
export function computeMixedSingleBPreview({
  engine, ctx, core, trees, aSnapshot, bCiv, bCivZh, bAge, bOption, scaleMode, paceMinutes, closeFarmReseed,
}: {
  readonly engine: MixedSteadyEngine; readonly ctx: SimContext; readonly core: Core; readonly trees: Trees;
  readonly aSnapshot: MixedSingleBASnapshot; readonly bCiv: string; readonly bCivZh: string;
  readonly bAge: MixedSteadyAge; readonly bOption: MixedSteadyRouteOption;
  readonly scaleMode: MixedSingleBScaleMode; readonly paceMinutes: FormationSteadyPace; readonly closeFarmReseed: boolean;
}): MixedSingleBPreviewResult {
  const effectiveMode: MixedSingleBScaleMode = bAge === 4 ? scaleMode : 'match-pop';
  let budgetPop: number | null = null;
  let budgetNotice: string | null = null;
  let fieldRows: { unitId: number; qty: number }[];
  let techIds: string[];
  let trebExcluded: boolean;
  let reseedApplicable = false;
  let reseedUnmodeledReason: string | null = null;

  if (bAge === 4 && effectiveMode === 'steady') {
    const bRes = solveSideForDuel(engine, ctx, core, trees, 'b', bCiv, bCivZh, bOption, paceMinutes, closeFarmReseed);
    if (!bRes.ok) return { ok: false, message: bRes.message };
    fieldRows = bRes.meta.origRows.map((r) => ({ unitId: r.unitId, qty: r.qty }));
    techIds = [...bRes.meta.techIds];
    trebExcluded = bRes.meta.trebExcluded;
    reseedApplicable = bRes.meta.reseedApplicable;
    reseedUnmodeledReason = bRes.meta.reseedUnmodeledReason;
  } else {
    if (bAge === 4) {
      if (!aSnapshot.matchPopAllowed) return { ok: false, message: '当前 A 方人口不支持同人口配兵，请改用帝王稳态。' };
      budgetPop = aSnapshot.fieldPopMilli / 1000;
    } else if (aSnapshot.fieldPopMilli <= 0) {
      budgetPop = bAge === 2 ? 10 : 24;
      budgetNotice = `无法取得 A 方人口，按${AGE_ZH[bAge]}默认 ${budgetPop} 人口配兵。`;
    } else if (aSnapshot.fieldPopMilli < 1000) {
      budgetPop = 1;
      budgetNotice = '已按配兵范围调整为 1 人口。';
    } else if (aSnapshot.fieldPopMilli > 120_000) {
      budgetPop = 120;
      budgetNotice = '已按配兵范围调整为 120 人口。';
    } else {
      budgetPop = aSnapshot.fieldPopMilli / 1000;
    }

    const popCtx = { unitById: core.unitById, techById: core.techById, trees, age: bAge };
    const costTechIds = resolveRouteCostAndPopTechIds(engine, ctx, core, trees, bCiv, bAge, bOption.unitIds);
    const constraints = bOption.unitIds.map((uid) => {
      const unit = core.unitById[uid];
      return {
        unitId: uid,
        unitZh: unit?.zh ?? `单位 ${uid}`,
        popPerUnit: resolveEffectiveUnitPopSpaceMilli(uid, bCiv, costTechIds, popCtx) / 1000,
        ...(unit?.trainCount !== undefined ? { trainCount: unit.trainCount } : {}),
        ...(unit?.trainLimit !== undefined ? { trainLimit: unit.trainLimit } : {}),
      };
    });
    const alloc = engine.alloc.allocateFormationPop(bAge, budgetPop, constraints, { roleOverrides: bOption.route.batchRoleOverrides });
    if (!alloc.ok) return { ok: false, message: '当前人口不足，请更换搭配。' };
    trebExcluded = alloc.rows.some((r) => r.unitId === TREBUCHET_UNIT_ID);
    fieldRows = alloc.rows.filter((r) => r.unitId !== TREBUCHET_UNIT_ID && r.qty > 0).map((r) => ({ unitId: r.unitId, qty: r.qty }));
    if (fieldRows.length === 0) return { ok: false, message: '没有可参战的野战单位，请更换搭配。' };
    const techRes = fullEraCombatTechIds(ctx, core, bCiv, bAge, fieldRows.map((r) => r.unitId), costTechIds);
    if (!techRes.ok) return { ok: false, message: '战斗科技校验失败，请更换搭配。' };
    techIds = techRes.techIds;
    if (budgetPop !== null && budgetNotice === null && bAge !== 4 && aSnapshot.fieldPopMilli !== Math.round(budgetPop * 1000)) {
      budgetNotice = `已按配兵范围调整为 ${fmtTrim(budgetPop, 1)} 人口。`;
    }
  }

  const bTotal = fieldRows.reduce((s, r) => s + r.qty, 0);
  const bUnitRows = fieldRows.map((r) => ({ uid: r.unitId, unitZh: core.unitById[r.unitId]?.zh ?? `单位 ${r.unitId}`, qty: r.qty }));
  const bSide: MixedSideInput = { civ: bCiv, age: String(bAge), techs: techIds, rows: fieldRows.map((r) => ({ uid: String(r.unitId), qty: String(r.qty) })) };
  const overHardCap = bTotal > 200;
  const overSim2d = aSnapshot.aEntityTotal > SIM2D_MAX_PER_SIDE || bTotal > SIM2D_MAX_PER_SIDE;
  const whoOver = bTotal > SIM2D_MAX_PER_SIDE ? `B 方 ${bTotal} 名` : `A 方总实体 ${aSnapshot.aEntityTotal} 个`;

  let fallbackTier: MixedSingleBFallbackTier = 'sim2d';
  let staticFallbackBlocked = false;
  let fallbackNotice: string | null = null;
  if (overHardCap) {
    fallbackTier = 'over-hard-cap';
    fallbackNotice = 'B 方超过 200 名，请更换搭配或切换到双侧稳态。';
  } else if (overSim2d && aSnapshot.aIsPureBuilding) {
    fallbackTier = 'static-fallback';
    staticFallbackBlocked = true;
    fallbackNotice = `A 方为纯建筑配置，${whoOver}超过 2D 仿真 120 上限，无法进行快速解析战果（仅支持静态对照）。请更换不超过 120 名的搭配，或先为 A 方添加野战兵。`;
  } else if (overSim2d && aSnapshot.aHasBuildings) {
    fallbackTier = 'analytic-mixed';
    fallbackNotice = `${bTotal > SIM2D_MAX_PER_SIDE ? `B 方 ${bTotal} 名，超过 120 名` : `A 方总实体 ${aSnapshot.aEntityTotal} 个，超过 120 上限`}。双方按原规模快速解析，不缩编（快速解析仅计野战兵，不计防御建筑与驻军）。`;
  } else if (overSim2d) {
    fallbackTier = 'analytic-field';
    fallbackNotice = `${bTotal > SIM2D_MAX_PER_SIDE ? `B 方 ${bTotal} 名，超过 120 名` : `A 方总实体 ${aSnapshot.aEntityTotal} 个，超过 120 上限`}。双方按原规模快速解析，不缩编。`;
  }

  const bPopCap = bAge === 4 ? Math.floor(engine.steady.resolveImperialSteadyPopCapMilli(bCiv) / 1000) : 200;
  return {
    ok: true, bCiv, bCivZh, bPopCap, bAge, bOption, scaleMode: effectiveMode, paceMinutes, closeFarmReseed,
    budgetPop, budgetNotice, bSide, bUnitRows, bTotal, techCount: techIds.length, trebExcluded,
    reseedApplicable, reseedUnmodeledReason, overHardCap, staticFallbackBlocked, fallbackTier, fallbackNotice,
  };
}
