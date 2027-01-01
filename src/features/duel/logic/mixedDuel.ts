import { civByEn, type Core } from '../../../data';
import { militaryTechAge } from '../../../domain/availabilityAge';
import { isKiteEligible } from '../../../domain/contactKite';
import { DAT } from '../../../domain/datEffects';
import { isDuelExcludedUnit } from '../../../domain/duelBudget';
import { DUEL_DEFAULT_SEED, DUEL_SEED_MAX } from '../../../domain/duelParams';
import { fmtSide, type Mode } from '../../../domain/duelState';
import { unitRelicBonus } from '../../../domain/effects';
import type { GeneralGarrisonContext } from '../../../domain/garrisonGeneral';
import {
  collectFieldMixedTechOptions,
  isPresetSelectableMixedTech,
  selectEraMixedCombatTechIds,
  type MixedTechOption,
} from '../../../domain/mixedCombatTechs';
import { MIXED_MAX_BUILDINGS_PER_SIDE, type MixedDuelInput, type MixedSideInput } from '../../../domain/mixedDuelParams';
import { mixedFighterError, type MixedFighter } from '../../../domain/mixedFight';
import { prereqChain } from '../../../domain/prereq';
import { canGarrisonInRam, computeRamGarrisonEffect, doesRamOccupantBoost, isRamUnitId, RAM_GARRISON_CAPACITY } from '../../../domain/ramGarrison';
import { isStandardRangedBlastLevel } from '../../../domain/rangedAoe';
import { AGE_ZH } from '../../../domain/ratings';
import { parseRelicCount } from '../../../domain/relicParams';
import { civStatus, type SimContext } from '../../../domain/simulator';
import type { Unit } from '../../../domain/types';
import { unitAvailable } from '../../../domain/unitAvailability';
import { resolveUnitOrForm } from '../../../domain/unitForm';
import { isUnavail, resolve, type Resolved } from './duelSide';
import { computeMixedSideEntityTotal, resolveMixedBuildingSlot, type MixedResolvedBuildingSlot, type MixedSideEntityCounts } from './mixedBuildings';
import { mergeBuildingTechCandidates } from './mixedBuildingsSanitize';
import { applyMixedSideHeroLimits } from './mixedHeroPolicy';

export { isPresetSelectableMixedTech, type MixedTechOption };

export interface MixedFieldError { field: string; message: string; heroKey?: string; heroName?: string }
export interface MixedRamGarrisonView {
  uid: number;
  countPerRam: number;
  unit?: Unit;
  owner?: Unit;
  resolved?: Resolved;
  boosts: boolean;
  valid: boolean;
}
export interface MixedRowView { unit?: Unit; owner?: Unit; resolved?: Resolved; ramGarrison?: MixedRamGarrisonView }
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
  const dis = DAT.treeDisabled && Object.hasOwn(DAT.treeDisabled, input.civ) ? DAT.treeDisabled[input.civ] : undefined;
  const seenTechs = new Set<number>();
  for (const raw of input.techs) {
    const id = positiveId(raw);
    const tech = id === null ? undefined : core.techById[id];
    if (id === null || !tech || seenTechs.has(id) || militaryTechAge(input.civ, id, tech.age) > age || !status['t' + id] || dis?.includes(id)) return false;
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
  let ramGarrisonTotal = 0;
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
    let ramGarrison: MixedRamGarrisonView | undefined;
    if (row.garrison) {
      const gUid = positiveId(row.garrison.uid);
      const gQty = positiveId(row.garrison.qty);
      const gRes = gUid === null ? undefined : resolveUnitOrForm(core.units, core.unitById, gUid);
      const gu = gRes?.unit, gOwner = gRes?.owner;
      let garValid = true;
      if (!u || !isRamUnitId(u.id)) {
        garValid = false;
        fail(`gar-${i}`, `第 ${i + 1} 行非冲车单位不能搭载乘员，请清除乘员`);
      }
      if (gQty === null || gQty < 1 || gQty > RAM_GARRISON_CAPACITY) {
        garValid = false;
        fail(`gar-qty-${i}`, `第 ${i + 1} 行每台限载 1–6 名，请改为范围内的整数或选空车`);
      }
      if (!gu || !gOwner || !gOwner.civs.length || isDuelExcludedUnit(gu.id) || !canGarrisonInRam(gu)) {
        garValid = false;
        fail(`gar-uid-${i}`, `第 ${i + 1} 行这名乘员不能搭乘本方冲车。请重选或改为空车。`);
      } else if (civ && age && (!gOwner.civs.includes(input.civ) || !unitAvailable({ core, trees: ctx.trees }, input.civ, gOwner.id, age))) {
        garValid = false;
        fail(`gar-uid-${i}`, `第 ${i + 1} 行这名乘员在本方文明或时代不可用，请重选或改为空车。`);
      }
      if (garValid && qty !== null && gQty !== null) ramGarrisonTotal += qty * gQty;
      ramGarrison = {
        uid: gUid ?? 0,
        countPerRam: gQty ?? 0,
        unit: gu,
        owner: gOwner,
        boosts: Boolean(gu && doesRamOccupantBoost(gu)),
        valid: garValid,
      };
    }
    return { unit: u, owner, ...(ramGarrison ? { ramGarrison } : {}) };
  });
  const total = input.rows.length === 0 ? 0 : input.rows.every((r) => positiveId(r.qty) !== null) ? input.rows.reduce((s, r) => s + +r.qty, 0) : null;
  if (input.rows.length > 0 && total !== null && (!Number.isSafeInteger(total) || total < 1 || total > 200)) fail('rows', '合计须为 1–200 个单位');

  const status = civ ? civStatus(ctx.trees, input.civ) : {};
  const candidates = collectFieldMixedTechOptions({
    ctx,
    civ: input.civ,
    age,
    rows: rows.map((r) => ({
      unit: r.unit,
      owner: r.owner,
      ...(r.ramGarrison?.valid && r.ramGarrison.unit && r.ramGarrison.owner
        ? { ramGarrison: { unit: r.ramGarrison.unit, owner: r.ramGarrison.owner } }
        : {}),
    })),
    status,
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
    if (u && owner && !isDuelExcludedUnit(u.id) && civ && age && unitAvailable({ core, trees: ctx.trees }, input.civ, owner.id, age)) {
      const applicable = [...selected].filter((id) => candidates.get(id)?.rows.includes(i));
      const result = resolve(ctx, core.unitById, { uid: u.id, civ: input.civ, age, ageSet: true, techs: applicable }, u.id, sideRelics);
      if (isUnavail(result) || result.civ !== input.civ || result.age !== age || result.u.id !== u.id) { fail(`unit-${i}`, `第 ${i + 1} 行上下文解析不一致，未计算`); return; }
      let nextResolved = result;
      // issue 2628：步兵乘员增效仅写入冲车 Fighter（先乘后加，不放大科技，不动近战对单位攻击）。
      if (row.ramGarrison?.valid && row.ramGarrison.boosts && isRamUnitId(u.id) && row.ramGarrison.countPerRam > 0 && result.F.contact) {
        const eff = computeRamGarrisonEffect({
          ramId: u.id,
          infantryCount: row.ramGarrison.countPerRam,
          baseAllBuildingAttack: result.F.attack['所有建筑'] ?? 0,
          baseSpeed: result.F.contact.speed,
        });
        if (eff) {
          nextResolved = {
            ...result,
            F: {
              ...result.F,
              attack: { ...result.F.attack, 所有建筑: eff.effectiveAllBuildingAttack },
              contact: { ...result.F.contact, speed: eff.effectiveSpeed },
            },
          };
        }
      }
      row.resolved = nextResolved;
      const reason = mixedFighterError(nextResolved.F);
      if (reason || !Number.isFinite(result.S.acc) || result.S.acc < 0 || result.S.acc > 100) fail(`unit-${i}`, `的${u.zh}${reason ?? '命中率无效'}`);
    }
    if (row.ramGarrison?.valid && row.ramGarrison.unit && row.ramGarrison.owner && civ && age) {
      const garApplicable = [...selected].filter((id) => candidates.get(id)?.ramGarrisonRows?.includes(i));
      const gRes = resolve(ctx, core.unitById, { uid: row.ramGarrison.unit.id, civ: input.civ, age, ageSet: true, techs: garApplicable }, row.ramGarrison.unit.id, sideRelics);
      if (!isUnavail(gRes)) {
        row.ramGarrison.resolved = gRes;
      } else {
        row.ramGarrison.valid = false;
        fail(`gar-uid-${i}`, `第 ${i + 1} 行乘员上下文解析不一致，未计算`);
      }
    }
  });

  const buildingViews: MixedResolvedBuildingSlot[] = (input.buildings ?? []).map((slotInput, bIdx) => {
    const slotView = resolveMixedBuildingSlot({
      simCtx: ctx, gctx, civ: input.civ, age, side, slotIndex: bIdx, slotInput, selectedTechIds: [...selected], sideRelics, hasMurderHolesTech: murderHolesByBldg[bIdx] ?? false,
    });
    errors.push(...slotView.errors);
    return slotView;
  });
  const entityCounts = computeMixedSideEntityTotal(total ?? 0, input.buildings, ramGarrisonTotal);
  return applyMixedSideHeroLimits(core, input, side, {
    errors, rows, techs,
    total: errors.some((e) => e.field !== `mix-${side}-techs` && !e.field.startsWith(`mix-${side}-bldg-`) && !e.field.startsWith(`mix-${side}-gar-`)) ? null : total,
    army: errors.length ? null : rows.map((r, i) => ({ uid: r.unit!.id, count: +input.rows[i]!.qty, fighter: r.resolved!.F })),
    ...(buildingViews.length ? { buildings: buildingViews } : {}),
    entityCounts,
  });
}

export type MixedPresetScope = 'none' | 'current' | 'full';

export function resolveActiveMixedPreset(input: MixedSideInput, view: MixedSideView): MixedPresetScope | null {
  const validAge = /^[1-4]$/.test(input.age) ? Number(input.age) : null;
  if (validAge === null || (input.rows.length === 0 && (input.buildings?.length ?? 0) === 0) || !civByEn(input.civ)) return null;
  if (!view.rows.some((r) => Boolean(r.unit)) && !view.buildings?.some((b) => b.available)) return null;
  const selected = new Set(input.techs);
  if (selected.size !== input.techs.length) return null;
  const expectedIds = new Set(selectEraMixedCombatTechIds(view.techs, input.civ, validAge).map(String));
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
