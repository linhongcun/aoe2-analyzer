import { civByEn, type Core } from '../../../data';
import { militaryTechAge } from '../../../domain/availabilityAge';
import { BALLISTICS_TECH_ID, ballisticsScope } from '../../../domain/ballistics';
import { isKiteEligible } from '../../../domain/contactKite';
import { isDuelExcludedUnit } from '../../../domain/duelBudget';
import { DUEL_DEFAULT_SEED, DUEL_SEED_MAX } from '../../../domain/duelParams';
import { fmtSide, type Mode } from '../../../domain/duelState';
import { applicableTrainingTechs } from '../../../domain/duelTrainingCost';
import { applicableUnmodeledTechIds } from '../../../domain/duelUnmodeled';
import { keepsScopedUnmodeledTech } from '../../../domain/duelUnmodeledEco';
import { unitRelicBonus } from '../../../domain/effects';
import type { GeneralGarrisonContext } from '../../../domain/garrisonGeneral';
import { isModeledMeleeTrampleTech } from '../../../domain/meleeTrample';
import { MIXED_MAX_BUILDINGS_PER_SIDE, type MixedDuelInput, type MixedSideInput } from '../../../domain/mixedDuelParams';
import { mixedFighterError, type MixedFighter } from '../../../domain/mixedFight';
import { prereqChain } from '../../../domain/prereq';
import { isModeledPassThroughTech, isModeledRangedSplashTech, isStandardRangedBlastLevel } from '../../../domain/rangedAoe';
import { AGE_ZH } from '../../../domain/ratings';
import { parseRelicCount } from '../../../domain/relicParams';
import { civStatus, simTechs, type SimContext } from '../../../domain/simulator';
import type { Tech, Unit } from '../../../domain/types';
import { unitAvailable } from '../../../domain/unitAvailability';
import { applicablePopSpaceTechs } from '../../../domain/unitPopulation';
import { resolveUnitOrForm } from '../../../domain/unitForm';
import { isUnavail, resolve, type Resolved } from './duelSide';
import { computeMixedSideEntityTotal, resolveMixedBuildingSlot, type MixedResolvedBuildingSlot, type MixedSideEntityCounts } from './mixedBuildings';
import { mergeBuildingTechCandidates } from './mixedBuildingsSanitize';

export interface MixedFieldError { field: string; message: string }
export interface MixedTechOption {
  t: Tech;
  numeric: boolean;
  ballistics?: boolean;
  trample?: boolean;
  rangedSplash?: boolean;
  passThrough?: boolean;
  splashRows?: number[];
  passThroughRows?: number[];
  unmodeledRows?: number[];
  unmodeled?: boolean;
  cost: boolean;
  partial?: boolean;
  /** 纯人口空间效果及独立命中行；不复用 rows 的混编命中集合。 */
  popSpace?: boolean;
  popSpaceRows?: number[];
  rows: number[];
  chargeOnlyRows?: number[];
  buildingIndices?: number[];
  garrisonBuildingIndices?: number[];
  buildingNumeric?: boolean;
  buildingBallistics?: boolean;
  buildingGarrison?: boolean;
  buildingSpecial?: boolean;
}
export interface MixedRowView { unit?: Unit; owner?: Unit; resolved?: Resolved }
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

export const isPresetSelectableMixedTech = (t: MixedTechOption): boolean =>
  Boolean(
    t.numeric || t.ballistics || t.trample || t.rangedSplash || t.passThrough || t.unmodeled || t.cost || t.partial ||
    t.buildingNumeric || t.buildingBallistics || t.buildingGarrison || t.buildingSpecial || t.garrisonBuildingIndices?.length,
  );

export function mixedSideRelicMatchedUnits(civ: string, rows: readonly MixedRowView[]): string[] {
  const seen = new Set<string>();
  for (const row of rows) {
    if (row.unit && !isDuelExcludedUnit(row.unit.id) && unitRelicBonus(civ, row.unit)) seen.add(row.unit.zh);
  }
  return [...seen];
}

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

export function canRecoverSingleDuelSide(ctx: SimContext, core: Core, input: MixedSideInput, requireQty: boolean): boolean {
  const row0 = input.rows[0];
  const uid = row0 ? positiveId(row0.uid) : null;
  const resolved = uid !== null ? resolveUnitOrForm(core.units, core.unitById, uid) : undefined;
  const age = /^[1-4]$/.test(input.age) ? +input.age : null;
  if (!row0 || !resolved?.unit || !resolved.owner.civs.length || !civByEn(input.civ) || !ctx.trees.t[input.civ] || !age) return false;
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

const pushUnique = (arr: number[], v: number) => { if (!arr.includes(v)) arr.push(v); };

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
    const u = resolved?.unit, owner = resolved?.owner;
    if (!u || !owner || !owner.civs.length) fail(`unit-${i}`, `第 ${i + 1} 行单位无效：${row.uid || '未选择'}`);
    else if (isDuelExcludedUnit(u.id)) fail(`unit-${i}`, `第 ${i + 1} 行「精锐钦察（库曼雇佣兵）」没有训练造价，单位 PK 不再提供；本方已存在城堡训练的精锐钦察或重复行，无法在不改动受击顺序的前提下自动替换，请删除该行或更换单位`);
    if (uid !== null && seen.has(uid)) fail(`unit-${i}`, `第 ${i + 1} 行单位重复；具体单位 ID 不能重复`);
    if (uid !== null) seen.add(uid);
    const qty = positiveId(row.qty);
    if (qty === null || qty > 200) fail(`qty-${i}`, `第 ${i + 1} 行数量须为 1–200 的正整数`);
    if (u && owner && !isDuelExcludedUnit(u.id) && civ && age) {
      if (!owner.civs.includes(input.civ)) fail(`unit-${i}`, `第 ${i + 1} 行${civ.zh}不可用${u.zh}，请更换单位或文明`);
      else if (!unitAvailable({ core, trees: ctx.trees }, input.civ, owner.id, age)) fail(`unit-${i}`, `第 ${i + 1} 行${u.zh}在本方时代不可用，请显式提高本方时代或更换单位`);
    }
    return { unit: u, owner };
  });
  const total = input.rows.length === 0 ? 0 : input.rows.every((r) => positiveId(r.qty) !== null) ? input.rows.reduce((s, r) => s + +r.qty, 0) : null;
  if (input.rows.length > 0 && total !== null && (!Number.isSafeInteger(total) || total < 1 || total > 200)) fail('rows', '合计须为 1–200 个单位');

  const candidates = new Map<number, MixedTechOption>();
  const status = civ ? civStatus(ctx.trees, input.civ) : {};
  const ensureOpt = (t: Tech, rowIndex: number): MixedTechOption => {
    let opt = candidates.get(t.id);
    if (!opt) { opt = { t, numeric: false, cost: false, rows: [rowIndex] }; candidates.set(t.id, opt); }
    else pushUnique(opt.rows, rowIndex);
    return opt;
  };
  rows.forEach(({ unit: u, owner }, i) => {
    if (!u || !owner || isDuelExcludedUnit(u.id) || !civ || !owner.civs.includes(input.civ)) return;
    const avail = simTechs(ctx, u, input.civ);
    const unmodeledIds = applicableUnmodeledTechIds(avail, u.id, u.combatAbility ?? 0, u.chargeType ?? 0, u.cls);
    for (const { t, ef, chargeOnly } of avail) {
      if ((ef === null && !keepsScopedUnmodeledTech(t, input.civ, u.id, u.chargeType ?? 0, u.cls)) || !status['t' + t.id]) continue;
      const opt = ensureOpt(t, i);
      const trample = isModeledMeleeTrampleTech(u, t);
      const rangedSplash = isModeledRangedSplashTech(u, t);
      const passThrough = isModeledPassThroughTech(u, t, input.civ);
      const rawUnmodeled = unmodeledIds.has(t.id);
      if (ef) opt.numeric = true;
      if (t.id === BALLISTICS_TECH_ID && !chargeOnly && ballisticsScope(u.id) === 'normal') opt.ballistics = true;
      if (trample) opt.trample = true;
      if (rangedSplash) { opt.rangedSplash = true; pushUnique((opt.splashRows ??= []), i); }
      if (passThrough) { opt.passThrough = true; pushUnique((opt.passThroughRows ??= []), i); }
      if (rawUnmodeled) opt.unmodeled = true;
      if (rawUnmodeled && !trample && !rangedSplash && !passThrough) pushUnique((opt.unmodeledRows ??= []), i);
      if (chargeOnly) pushUnique((opt.chargeOnlyRows ??= []), i);
    }
    for (const { tech, supported, partial } of applicableTrainingTechs(ctx, owner, input.civ, age ?? 4)) {
      if (!status['t' + tech.id]) continue;
      const opt = ensureOpt(tech, i);
      if (supported && !partial) opt.cost = true;
      if (partial) opt.partial = true;
    }
    for (const { tech } of applicablePopSpaceTechs(ctx, u, input.civ, age ?? 4)) {
      if (!status['t' + tech.id]) continue;
      const opt = ensureOpt(tech, i);
      opt.popSpace = true;
      pushUnique((opt.popSpaceRows ??= []), i);
    }
  });

  const gctx: GeneralGarrisonContext = { core, trees: ctx.trees };
  const murderHolesByBldg = mergeBuildingTechCandidates({ simCtx: ctx, gctx, input, civValid: Boolean(civ), age, status, candidates });
  const techs = [...candidates.values()].sort((a, b) => a.t.age - b.t.age || a.t.id - b.t.id);
  const selected = new Set<number>();
  for (const raw of input.techs) {
    const id = positiveId(raw), option = id === null ? undefined : candidates.get(id);
    if (id === null || !option) { fail('techs', `科技无效或对本方全部单位不适用：${raw || '空值'}`); continue; }
    if (selected.has(id)) fail('techs', `科技 ID 重复：${raw}`);
    selected.add(id);
    if (age && militaryTechAge(input.civ, option.t.id, option.t.age) > age) fail('techs', `科技${option.t.zh}高于本方时代`);
    for (const pre of prereqChain(option.t, core.techById)) {
      if (candidates.has(pre.id) && !input.techs.includes(String(pre.id))) fail('techs', `科技${option.t.zh}缺少可选前置${pre.zh}`);
    }
  }

  const sideRelics = parseRelicCount(input.relics);
  rows.forEach((row, i) => {
    const u = row.unit, owner = row.owner;
    if (!u || !owner || isDuelExcludedUnit(u.id) || !civ || !age || !unitAvailable({ core, trees: ctx.trees }, input.civ, owner.id, age)) return;
    const applicable = [...selected].filter((id) => candidates.get(id)?.rows.includes(i));
    const result = resolve(ctx, core.unitById, { uid: u.id, civ: input.civ, age, ageSet: true, techs: applicable }, u.id, sideRelics);
    if (isUnavail(result) || result.civ !== input.civ || result.age !== age || result.u.id !== u.id) { fail(`unit-${i}`, `第 ${i + 1} 行上下文解析不一致，未计算`); return; }
    row.resolved = result;
    const reason = mixedFighterError(result.F);
    if (reason || !Number.isFinite(result.S.acc) || result.S.acc < 0 || result.S.acc > 100) fail(`unit-${i}`, `的${u.zh}${reason ?? '命中率无效'}`);
  });

  const buildingViews: MixedResolvedBuildingSlot[] = (input.buildings ?? []).map((slotInput, bIdx) => {
    const slotView = resolveMixedBuildingSlot({
      simCtx: ctx, gctx, civ: input.civ, age, side, slotIndex: bIdx, slotInput, selectedTechIds: [...selected], sideRelics, hasMurderHolesTech: murderHolesByBldg[bIdx] ?? false,
    });
    errors.push(...slotView.errors);
    return slotView;
  });
  return {
    errors, rows, techs,
    total: errors.some((e) => e.field !== `mix-${side}-techs` && !e.field.startsWith(`mix-${side}-bldg-`)) ? null : total,
    army: errors.length ? null : rows.map((r, i) => ({ uid: r.unit!.id, count: +input.rows[i]!.qty, fighter: r.resolved!.F })),
    ...(buildingViews.length ? { buildings: buildingViews } : {}),
    entityCounts: computeMixedSideEntityTotal(total ?? 0, input.buildings),
  };
}

export type MixedPresetScope = 'none' | 'current' | 'full';

export function resolveActiveMixedPreset(input: MixedSideInput, view: MixedSideView): MixedPresetScope | null {
  const validAge = /^[1-4]$/.test(input.age) ? Number(input.age) : null;
  if (validAge === null || (input.rows.length === 0 && (input.buildings?.length ?? 0) === 0) || !civByEn(input.civ)) return null;
  if (!view.rows.some((r) => Boolean(r.unit)) && !view.buildings?.some((b) => b.available)) return null;
  const selected = new Set(input.techs);
  if (selected.size !== input.techs.length) return null;
  const expectedIds = new Set(view.techs.filter((t) => isPresetSelectableMixedTech(t) && militaryTechAge(input.civ, t.t.id, t.t.age) <= validAge).map((t) => String(t.t.id)));
  if (expectedIds.size === 0) return selected.size === 0 ? 'none' : null;
  if (selected.size === 0) return 'none';
  return selected.size === expectedIds.size && [...expectedIds].every((id) => selected.has(id)) ? (validAge === 4 ? 'full' : 'current') : null;
}

export function formatMixedIdentitySubtitle(unit: Unit | undefined, rawUid: string, formatUnitLabel: (u: Unit) => string, age: number, civ: string): string {
  const civLabel = civByEn(civ)?.zh ?? civ;
  if (!unit) return rawUid ? `无效单位（编号 ${rawUid}） · ${civLabel}` : `尚未选择单位 · ${civLabel}`;
  const optionLabel = formatUnitLabel(unit);
  const prefix = `${unit.zh}（`;
  const suffix = optionLabel.startsWith(prefix) && optionLabel.endsWith('）') ? optionLabel.slice(prefix.length, -1) : '';
  return `${unit.en}${suffix && suffix !== unit.en ? ` · ${suffix}` : ''} · ${AGE_ZH[age] ?? '时代待修正'} · ${civLabel}`;
}

export function resolveExitRetainedTechs(core: Core, sideInput: MixedSideInput, sideView: MixedSideView | null | undefined): number[] {
  const age = +sideInput.age;
  const optById = new Map((sideView?.techs ?? []).map((o) => [o.t.id, o]));
  return [...new Set(sideInput.techs.map(positiveId).filter((id): id is number => id !== null && Boolean(core.techById[id]) && militaryTechAge(sideInput.civ, id, core.techById[id]!.age) <= age && optById.get(id)?.rows.includes(0) === true))];
}

export function resolveExitDroppedTechs(core: Core, sideInput: MixedSideInput, sideView: MixedSideView | null | undefined): number[] {
  const retained = new Set(resolveExitRetainedTechs(core, sideInput, sideView));
  return [...new Set(sideInput.techs.map(positiveId).filter((id): id is number => id !== null && Boolean(core.techById[id])))].filter((id) => !retained.has(id));
}

export function buildExitSingleDuelParams(core: Core, input: MixedDuelInput, view: { a: MixedSideView | null; b: MixedSideView | null } | null, mode: Exclude<Mode, 't'>): URLSearchParams {
  const side = (key: 'a' | 'b') => fmtSide({ uid: +input[key].rows[0]!.uid, civ: input[key].civ, age: +input[key].age, ageSet: true, techs: resolveExitRetainedTechs(core, input[key], view?.[key]) });
  const next = new URLSearchParams({ m: mode, a: side('a'), b: side('b'), ...(mode === 'n' ? { na: input.a.rows[0]!.qty, nb: input.b.rows[0]!.qty } : {}) });
  for (const [k, kp, rp] of [['a', 'ka', 'ra'], ['b', 'kb', 'rb']] as const) {
    const r0 = view?.[k]?.rows[0];
    if (input[k].kite === true && r0?.resolved?.F && isKiteEligible(r0.resolved.F)) next.set(kp, '1');
    const rel = parseRelicCount(input[k].relics);
    if (rel > 0 && r0?.unit && unitRelicBonus(input[k].civ, r0.unit)) next.set(rp, String(rel));
  }
  if (typeof input.seed === 'number' && Number.isSafeInteger(input.seed) && input.seed >= 1 && input.seed <= DUEL_SEED_MAX && input.seed !== DUEL_DEFAULT_SEED) next.set('seed', String(input.seed));
  if (mode !== '1' && input.friendlyFire === false && [view?.a?.rows[0]?.resolved, view?.b?.rows[0]?.resolved].some((r) => Boolean(r?.rangedSplash && isStandardRangedBlastLevel(r.u.blastAttackLevel)))) next.set('ff', '0');
  if (input.elevation === 'a' || input.elevation === 'b') next.set('el', input.elevation);
  if (mode !== '1') {
    if (input.terrain === 'chokepoint') next.set('tf', 'c');
    if (input.staggered === 'a' || input.staggered === 'b' || input.staggered === 'ab') next.set('sf', input.staggered);
  }
  return next;
}
