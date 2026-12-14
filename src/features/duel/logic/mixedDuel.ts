import { civByEn, type Core } from '../../../data';
import { militaryTechAge } from '../../../domain/availabilityAge';
import { BALLISTICS_TECH_ID, ballisticsScope } from '../../../domain/ballistics';
import { isKiteEligible } from '../../../domain/contactKite';
import { isDuelExcludedUnit } from '../../../domain/duelBudget';
import { DUEL_DEFAULT_SEED, DUEL_SEED_MAX } from '../../../domain/duelParams';
import { fmtSide, type Mode } from '../../../domain/duelState';
import { unitRelicBonus } from '../../../domain/effects';
import { applicableTrainingTechs } from '../../../domain/duelTrainingCost';
import type { GeneralGarrisonContext } from '../../../domain/garrisonGeneral';
import { MIXED_MAX_BUILDINGS_PER_SIDE, type MixedDuelInput, type MixedSideInput } from '../../../domain/mixedDuelParams';
import { mixedFighterError, type MixedFighter } from '../../../domain/mixedFight';
import { prereqChain } from '../../../domain/prereq';
import { AGE_ZH } from '../../../domain/ratings';
import { parseRelicCount } from '../../../domain/relicParams';
import { applicableUnmodeledTechIds } from '../../../domain/duelUnmodeled';
import { keepsScopedUnmodeledTech } from '../../../domain/duelUnmodeledEco';
import { isModeledMeleeTrampleTech } from '../../../domain/meleeTrample';
import { isModeledPassThroughTech, isModeledRangedSplashTech, isStandardRangedBlastLevel } from '../../../domain/rangedAoe';
import { civStatus, simTechs, type SimContext } from '../../../domain/simulator';
import type { Tech, Unit } from '../../../domain/types';
import { unitAvailable } from '../../../domain/unitAvailability';
import { resolveUnitOrForm } from '../../../domain/unitForm';
import { isUnavail, resolve, type Resolved } from './duelSide';
import {
  computeMixedSideEntityTotal,
  resolveMixedBuildingSlot,
  type MixedResolvedBuildingSlot,
  type MixedSideEntityCounts,
} from './mixedBuildings';
import { mergeBuildingTechCandidates } from './mixedBuildingsSanitize';

export interface MixedFieldError {
  field: string;
  message: string;
}
export interface MixedTechOption {
  t: Tech;
  numeric: boolean;
  ballistics?: boolean;
  trample?: boolean;
  rangedSplash?: boolean;
  passThrough?: boolean;
  splashRows?: number[];
  passThroughRows?: number[];
  /** 仅收集该行命中未建模科技且该行既未入模践踏/溅射/穿透（如 575 对 548 冲车）的行下标；无关行绝不进入。 */
  unmodeledRows?: number[];
  unmodeled?: boolean;
  cost: boolean;
  partial?: boolean;
  rows: number[];
  chargeOnlyRows?: number[];
  buildingIndices?: number[];
  garrisonBuildingIndices?: number[];
  buildingNumeric?: boolean;
  buildingBallistics?: boolean;
  buildingGarrison?: boolean;
  buildingSpecial?: boolean;
}
export interface MixedRowView {
  unit?: Unit;
  /** Issue 1456：所属可训练目录父单位（主形态时 owner === unit）。 */
  owner?: Unit;
  resolved?: Resolved;
}
export interface MixedSideView {
  errors: MixedFieldError[];
  rows: MixedRowView[];
  techs: MixedTechOption[];
  army: MixedFighter[] | null;
  total: number | null;
  buildings?: MixedResolvedBuildingSlot[];
  entityCounts?: MixedSideEntityCounts;
}
export const positiveId = (raw: string): number | null => (/^[1-9]\d*$/.test(raw) && Number.isSafeInteger(+raw) ? +raw : null);

/** 混编单侧科技预设（当前时代科技 / 满科技）与高亮判定唯一共享谓词（覆盖野战、防御建筑与驻军科技）。 */
export function isPresetSelectableMixedTech(t: MixedTechOption): boolean {
  return Boolean(
    t.numeric ||
      t.ballistics ||
      t.trample ||
      t.rangedSplash ||
      t.passThrough ||
      t.unmodeled ||
      t.cost ||
      t.partial ||
      t.buildingNumeric ||
      t.buildingBallistics ||
      t.buildingGarrison ||
      t.buildingSpecial ||
      t.garrisonBuildingIndices?.length,
  );
}

/** 混编单侧命中圣物加攻的单位中文名（按行序去重，不依赖 row.resolved 以确保低时代仍显示禁用态）。 */
export function mixedSideRelicMatchedUnits(civ: string, rows: readonly MixedRowView[]): string[] {
  const names: string[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    const u = row.unit;
    if (!u || isDuelExcludedUnit(u.id) || !unitRelicBonus(civ, u)) continue;
    if (!seen.has(u.zh)) {
      seen.add(u.zh);
      names.push(u.zh);
    }
  }
  return names;
}

/** 混编单侧若不再含圣物命中单位行，移除其 relics 字段。 */
export function stripIneligibleMixedRelics(core: Core, sideInput: MixedSideInput): MixedSideInput {
  if (!sideInput.relics) return sideInput;
  const eligible = sideInput.rows.some((row) => {
    const uid = positiveId(row.uid);
    const u = uid !== null ? resolveUnitOrForm(core.units, core.unitById, uid)?.unit : undefined;
    return Boolean(u && !isDuelExcludedUnit(u.id) && unitRelicBonus(sideInput.civ, u));
  });
  if (eligible) return sideInput;
  const { relics: _dropped, ...rest } = sideInput;
  void _dropped;
  return rest;
}

/**
 * issue 1279：判断混编单侧是否具备切回单兵种模式的最小有效上下文（允许自爆单位、子形态与科技树时代滞后单位安全退出，不锁死退路）。
 */
export function canRecoverSingleDuelSide(ctx: SimContext, core: Core, input: MixedSideInput, requireQty: boolean): boolean {
  const row0 = input.rows[0];
  if (!row0) return false;
  const uid = positiveId(row0.uid);
  if (uid === null) return false;
  const resolved = resolveUnitOrForm(core.units, core.unitById, uid);
  const u = resolved?.unit;
  if (!u || !resolved.owner.civs.length) return false;
  if (!civByEn(input.civ) || !ctx.trees.t[input.civ]) return false;
  const age = /^[1-4]$/.test(input.age) ? +input.age : null;
  if (!age) return false;
  if (requireQty) {
    const qty = positiveId(row0.qty);
    if (qty === null || qty > 200) return false;
  }
  const status = civStatus(ctx.trees, input.civ);
  const seenTechs = new Set<number>();
  for (const raw of input.techs) {
    const id = positiveId(raw);
    const tech = id === null ? undefined : core.techById[id];
    if (id === null || !tech || seenTechs.has(id) || militaryTechAge(input.civ, id, tech.age) > age || !status['t' + id]) return false;
    seenTechs.add(id);
  }
  return true;
}

export function resolveMixedSide(ctx: SimContext, core: Core, input: MixedSideInput, side: 'a' | 'b'): MixedSideView {
  const errors: MixedFieldError[] = [];
  const fail = (field: string, message: string) => errors.push({ field: `mix-${side}-${field}`, message: `${side.toUpperCase()} 方${message}` });
  const civ = civByEn(input.civ);
  const age = /^[1-4]$/.test(input.age) ? +input.age : null;
  const hasBuildings = (input.buildings?.length ?? 0) > 0;
  if (!civ || !ctx.trees.t[input.civ]) fail('civ', `文明无效：${input.civ || '未选择'}`);
  if (!age) fail('age', `时代无效：${input.age || '未选择'}`);
  if (input.rows.length > 3) fail('rows', '最多配置 3 行不同单位');
  else if (!input.rows.length && !hasBuildings) fail('rows', '至少需配置 1 行野战单位或 1 座防御建筑');
  if ((input.buildings?.length ?? 0) > MIXED_MAX_BUILDINGS_PER_SIDE) fail('rows', `每侧最多配置 ${MIXED_MAX_BUILDINGS_PER_SIDE} 座防御建筑`);
  const seen = new Set<number>();
  const rows: MixedRowView[] = input.rows.map((row, i) => {
    const uid = positiveId(row.uid);
    const resolved = uid === null ? undefined : resolveUnitOrForm(core.units, core.unitById, uid);
    const u = resolved?.unit;
    const owner = resolved?.owner;
    if (!u || !owner || !owner.civs.length) fail(`unit-${i}`, `第 ${i + 1} 行单位无效：${row.uid || '未选择'}`);
    else if (isDuelExcludedUnit(u.id))
      fail(
        `unit-${i}`,
        `第 ${i + 1} 行「精锐钦察（库曼雇佣兵）」没有训练造价，单位 PK 不再提供；本方已存在城堡训练的精锐钦察或重复行，无法在不改动受击顺序的前提下自动替换，请删除该行或更换单位`,
      );
    if (uid !== null && seen.has(uid)) fail(`unit-${i}`, `第 ${i + 1} 行单位重复；具体单位 ID 不能重复`);
    if (uid !== null) seen.add(uid);
    const qty = positiveId(row.qty);
    if (qty === null || qty > 200) fail(`qty-${i}`, `第 ${i + 1} 行数量须为 1–200 的正整数`);
    if (u && owner && !isDuelExcludedUnit(u.id) && civ && age) {
      if (!owner.civs.includes(input.civ)) fail(`unit-${i}`, `第 ${i + 1} 行${civ.zh}不可用${u.zh}，请更换单位或文明`);
      else if (!unitAvailable({ core, trees: ctx.trees }, input.civ, owner.id, age))
        fail(`unit-${i}`, `第 ${i + 1} 行${u.zh}在本方时代不可用，请显式提高本方时代或更换单位`);
    }
    return { unit: u, owner };
  });
  const total =
    input.rows.length === 0 ? 0 : input.rows.every((r) => positiveId(r.qty) !== null) ? input.rows.reduce((s, r) => s + +r.qty, 0) : null;
  if (input.rows.length > 0 && total !== null && (!Number.isSafeInteger(total) || total < 1 || total > 200)) fail('rows', '合计须为 1–200 个单位');
  const candidates = new Map<number, MixedTechOption>();
  const status = civ ? civStatus(ctx.trees, input.civ) : {};
  rows.forEach(({ unit: u, owner }, i) => {
    if (!u || !owner || isDuelExcludedUnit(u.id) || !civ || !owner.civs.includes(input.civ)) return;
    const avail = simTechs(ctx, u, input.civ);
    const unmodeledIds = applicableUnmodeledTechIds(avail, u.id, u.combatAbility ?? 0, u.chargeType ?? 0, u.cls);
    const costs = applicableTrainingTechs(ctx, owner, input.civ, age ?? 4);
    for (const item of [
      ...avail
        .filter(({ t, ef }) => {
          if (ef !== null) return true;
          return keepsScopedUnmodeledTech(t, input.civ, u.id, u.chargeType ?? 0, u.cls);
        })
        .map(({ t, ef, chargeOnly }) => {
          const trample = isModeledMeleeTrampleTech(u, t);
          const rangedSplash = isModeledRangedSplashTech(u, t);
          const passThrough = isModeledPassThroughTech(u, t, input.civ);
          const ballistics = t.id === BALLISTICS_TECH_ID && !chargeOnly && ballisticsScope(u.id) === 'normal';
          const rawUnmodeled = unmodeledIds.has(t.id);
          return {
            t,
            numeric: !!ef,
            ballistics,
            trample,
            rangedSplash,
            passThrough,
            unmodeled: rawUnmodeled,
            unmodeledRow: rawUnmodeled && !trample && !rangedSplash && !passThrough,
            cost: false,
            partial: false,
            chargeOnly: !!chargeOnly,
          };
        }),
      ...costs.map(({ tech, supported, partial }) => ({
        t: tech,
        numeric: false,
        ballistics: false,
        trample: false,
        rangedSplash: false,
        passThrough: false,
        unmodeled: false,
        unmodeledRow: false,
        cost: supported && !partial,
        partial: Boolean(partial),
        chargeOnly: false,
      })),
    ]) {
      if (!status['t' + item.t.id]) continue;
      const current = candidates.get(item.t.id);
      if (current) {
        if (!current.rows.includes(i)) current.rows.push(i);
        if (item.chargeOnly) {
          current.chargeOnlyRows ??= [];
          if (!current.chargeOnlyRows.includes(i)) current.chargeOnlyRows.push(i);
        }
        current.numeric ||= item.numeric;
        if (item.ballistics) current.ballistics = true;
        if (item.trample) current.trample = true;
        if (item.rangedSplash) {
          current.rangedSplash = true;
          current.splashRows ??= [];
          if (!current.splashRows.includes(i)) current.splashRows.push(i);
        }
        if (item.passThrough) {
          current.passThrough = true;
          current.passThroughRows ??= [];
          if (!current.passThroughRows.includes(i)) current.passThroughRows.push(i);
        }
        if (item.unmodeledRow) {
          current.unmodeledRows ??= [];
          if (!current.unmodeledRows.includes(i)) current.unmodeledRows.push(i);
        }
        if (item.unmodeled) current.unmodeled = true;
        current.cost ||= item.cost;
        if (item.partial) current.partial = true;
      } else {
        const next: MixedTechOption = { t: item.t, numeric: item.numeric, cost: item.cost, rows: [i] };
        if (item.ballistics) next.ballistics = true;
        if (item.trample) next.trample = true;
        if (item.rangedSplash) {
          next.rangedSplash = true;
          next.splashRows = [i];
        }
        if (item.passThrough) {
          next.passThrough = true;
          next.passThroughRows = [i];
        }
        if (item.unmodeledRow) next.unmodeledRows = [i];
        if (item.unmodeled) next.unmodeled = true;
        if (item.partial) next.partial = true;
        if (item.chargeOnly) next.chargeOnlyRows = [i];
        candidates.set(item.t.id, next);
      }
    }
  });
  const gctx: GeneralGarrisonContext = { core, trees: ctx.trees };
  const murderHolesByBldg = mergeBuildingTechCandidates({
    simCtx: ctx,
    gctx,
    input,
    civValid: Boolean(civ),
    age,
    status,
    candidates,
  });
  const techs = [...candidates.values()].sort((a, b) => a.t.age - b.t.age || a.t.id - b.t.id);
  const selected = new Set<number>();
  for (const raw of input.techs) {
    const id = positiveId(raw),
      option = id === null ? undefined : candidates.get(id);
    if (id === null || !option) fail('techs', `科技无效或对本方全部单位不适用：${raw || '空值'}`);
    else {
      if (selected.has(id)) fail('techs', `科技 ID 重复：${raw}`);
      selected.add(id);
      if (age && militaryTechAge(input.civ, option.t.id, option.t.age) > age) fail('techs', `科技${option.t.zh}高于本方时代`);
      for (const pre of prereqChain(option.t, core.techById)) {
        if (candidates.has(pre.id) && !input.techs.includes(String(pre.id))) fail('techs', `科技${option.t.zh}缺少可选前置${pre.zh}`);
      }
    }
  }
  const sideRelics = parseRelicCount(input.relics);
  rows.forEach((row, i) => {
    const u = row.unit;
    const owner = row.owner;
    if (!u || !owner || isDuelExcludedUnit(u.id) || !civ || !age || !unitAvailable({ core, trees: ctx.trees }, input.civ, owner.id, age)) return;
    const applicable = [...selected].filter((id) => candidates.get(id)?.rows.includes(i));
    const result = resolve(ctx, core.unitById, { uid: u.id, civ: input.civ, age, ageSet: true, techs: applicable }, u.id, sideRelics);
    if (isUnavail(result) || result.civ !== input.civ || result.age !== age || result.u.id !== u.id) {
      fail(`unit-${i}`, `第 ${i + 1} 行上下文解析不一致，未计算`);
      return;
    }
    row.resolved = result;
    const reason = mixedFighterError(result.F);
    if (reason || !Number.isFinite(result.S.acc) || result.S.acc < 0 || result.S.acc > 100) {
      fail(`unit-${i}`, `的${u.zh}${reason ?? '命中率无效'}`);
    }
  });
  const buildingViews: MixedResolvedBuildingSlot[] = (input.buildings ?? []).map((slotInput, bIdx) => {
    const slotView = resolveMixedBuildingSlot({
      simCtx: ctx,
      gctx,
      civ: input.civ,
      age,
      side,
      slotIndex: bIdx,
      slotInput,
      selectedTechIds: [...selected],
      sideRelics,
      hasMurderHolesTech: murderHolesByBldg[bIdx] ?? false,
    });
    for (const err of slotView.errors) errors.push(err);
    return slotView;
  });
  const entityCounts = computeMixedSideEntityTotal(total ?? 0, input.buildings);
  return {
    errors,
    rows,
    techs,
    total: errors.some((e) => e.field !== `mix-${side}-techs` && !e.field.startsWith(`mix-${side}-bldg-`)) ? null : total,
    army: errors.length ? null : rows.map((r, i) => ({ uid: r.unit!.id, count: +input.rows[i]!.qty, fighter: r.resolved!.F })),
    ...(buildingViews.length ? { buildings: buildingViews } : {}),
    entityCounts,
  };
}

export type MixedPresetScope = 'none' | 'current' | 'full';

/** issue 1635：纯派生混编单侧科技预设高亮状态（age 4 与满科技重合时优先高亮「满科技」；空科技集不双高亮）。 */
export function resolveActiveMixedPreset(input: MixedSideInput, view: MixedSideView): MixedPresetScope | null {
  const validAge = /^[1-4]$/.test(input.age) ? Number(input.age) : null;
  const hasAnyUnitOrBuilding = input.rows.length > 0 || (input.buildings?.length ?? 0) > 0;
  if (validAge === null || !hasAnyUnitOrBuilding) return null;
  if (!civByEn(input.civ)) return null;
  const hasResolvedEntity = view.rows.some((r) => Boolean(r.unit)) || Boolean(view.buildings?.some((b) => b.available));
  if (!hasResolvedEntity) return null;
  const selected = new Set(input.techs);
  if (selected.size !== input.techs.length) return null;
  const expectedIds = new Set(
    view.techs
      .filter((t) => isPresetSelectableMixedTech(t) && militaryTechAge(input.civ, t.t.id, t.t.age) <= validAge)
      .map((t) => String(t.t.id)),
  );
  if (expectedIds.size === 0) return selected.size === 0 ? 'none' : null;
  if (selected.size === 0) return 'none';
  if (selected.size === expectedIds.size && [...expectedIds].every((id) => selected.has(id))) {
    return validAge === 4 ? 'full' : 'current';
  }
  return null;
}

/** issue 1635：基于单源 unitOptionLabel 派生混编行身份副标，清理内部编号并保留同名消歧。 */
export function formatMixedIdentitySubtitle(unit: Unit | undefined, rawUid: string, formatUnitLabel: (u: Unit) => string, age: number, civ: string): string {
  const civLabel = civByEn(civ)?.zh ?? civ;
  if (!unit) {
    return rawUid ? `无效单位（编号 ${rawUid}） · ${civLabel}` : `尚未选择单位 · ${civLabel}`;
  }
  const ageLabel = AGE_ZH[age] ?? '时代待修正';
  const optionLabel = formatUnitLabel(unit);
  const prefix = `${unit.zh}（`;
  const suffix = optionLabel.startsWith(prefix) && optionLabel.endsWith('）') ? optionLabel.slice(prefix.length, -1) : '';
  const disambig = suffix && suffix !== unit.en ? ` · ${suffix}` : '';
  return `${unit.en}${disambig} · ${ageLabel} · ${civLabel}`;
}

/** 退出混编时首行实际保留的科技（与确认转换同一判定）：去重、入库、时代适用且作用于首行。 */
export function resolveExitRetainedTechs(core: Core, sideInput: MixedSideInput, sideView: MixedSideView | null | undefined): number[] {
  const age = +sideInput.age;
  const optById = new Map((sideView?.techs ?? []).map((o) => [o.t.id, o]));
  return [
    ...new Set(
      sideInput.techs
        .map(positiveId)
        .filter(
          (id): id is number =>
            id !== null &&
            Boolean(core.techById[id]) &&
            militaryTechAge(sideInput.civ, id, core.techById[id]!.age) <= age &&
            optById.get(id)?.rows.includes(0) === true,
        ),
    ),
  ];
}

/** 退出混编时实际舍弃的科技（已选有效科技中未被首行保留的部分），用于有损退出确认清单。 */
export function resolveExitDroppedTechs(core: Core, sideInput: MixedSideInput, sideView: MixedSideView | null | undefined): number[] {
  const retained = new Set(resolveExitRetainedTechs(core, sideInput, sideView));
  const validSelected = [
    ...new Set(
      sideInput.techs
        .map(positiveId)
        .filter((id): id is number => id !== null && Boolean(core.techById[id])),
    ),
  ];
  return validSelected.filter((id) => !retained.has(id));
}

/** issue 1635：从混编模式切回单兵种模式时构造目标 URL 参数。 */
export function buildExitSingleDuelParams(
  core: Core,
  input: MixedDuelInput,
  view: { a: MixedSideView | null; b: MixedSideView | null } | null,
  mode: Exclude<Mode, 't'>,
): URLSearchParams {
  const requireQty = mode === 'n';
  const side = (key: 'a' | 'b') => {
    const s = input[key];
    const age = +s.age;
    const techs = resolveExitRetainedTechs(core, s, view?.[key]);
    return fmtSide({ uid: +s.rows[0]!.uid, civ: s.civ, age, ageSet: true, techs });
  };
  const next = new URLSearchParams({
    m: mode,
    a: side('a'),
    b: side('b'),
    ...(requireQty ? { na: input.a.rows[0]!.qty, nb: input.b.rows[0]!.qty } : {}),
  });
  const firstA = view?.a?.rows[0]?.resolved?.F;
  const firstB = view?.b?.rows[0]?.resolved?.F;
  if (input.a.kite === true && firstA && isKiteEligible(firstA)) next.set('ka', '1');
  if (input.b.kite === true && firstB && isKiteEligible(firstB)) next.set('kb', '1');
  const firstUnitA = view?.a?.rows[0]?.unit;
  const firstUnitB = view?.b?.rows[0]?.unit;
  const ra = parseRelicCount(input.a.relics);
  const rb = parseRelicCount(input.b.relics);
  if (ra > 0 && firstUnitA && unitRelicBonus(input.a.civ, firstUnitA)) next.set('ra', String(ra));
  if (rb > 0 && firstUnitB && unitRelicBonus(input.b.civ, firstUnitB)) next.set('rb', String(rb));
  if (typeof input.seed === 'number' && Number.isSafeInteger(input.seed) && input.seed >= 1 && input.seed <= DUEL_SEED_MAX && input.seed !== DUEL_DEFAULT_SEED) {
    next.set('seed', String(input.seed));
  }
  const firstResolvedA = view?.a?.rows[0]?.resolved;
  const firstResolvedB = view?.b?.rows[0]?.resolved;
  const keepFfOff =
    mode !== '1' &&
    input.friendlyFire === false &&
    [firstResolvedA, firstResolvedB].some((r) => Boolean(r?.rangedSplash && isStandardRangedBlastLevel(r.u.blastAttackLevel)));
  if (keepFfOff) {
    next.set('ff', '0');
  }
  if (input.elevation === 'a' || input.elevation === 'b') {
    next.set('el', input.elevation);
  }
  if (mode !== '1') {
    if (input.terrainFormation === 'staggered') next.set('tf', 's');
    else if (input.terrainFormation === 'chokepoint') next.set('tf', 'c');
  }
  return next;
}
