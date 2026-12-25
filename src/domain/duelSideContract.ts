/**
 * 单位 PK 侧边配置与选集展开纯域契约（issue 2585）。
 * 供单位 PK（duelSide.ts）与科技模拟器体检引擎（simTechAudit.ts）同源共享，零 React / core.ts / feature 依赖。
 */
import { civByEn } from '../data';
import { militaryTechAge, trainingUnitAge } from './availabilityAge';
import { BALLISTICS_TECH_ID, ballisticsScope } from './ballistics';
import { isDuelExcludedUnit } from './duelBudget';
import { applicableTrainingTechs, selectTrainingIds, type TrainingAgeMarker, type TrainingCostTech } from './duelTrainingCost';
import { keepsScopedUnmodeledTech } from './duelUnmodeledEco';
import type { SideSpec, TechSpec } from './duelState';
import { simTechs, type SimContext, type SimTech } from './simulator';
import type { Tech, Trees, Unit } from './types';
import { unitAvailable } from './unitAvailability';
import { resolveUnitOrFormFromMap } from './unitForm';

const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);

function unitAvailabilityTreeSafe(trees: unknown, civ: string): trees is Trees {
  if (!isRecord(trees) || !isRecord(trees.t) || !Array.isArray(trees.t[civ])) return false;
  const blocks = trees.t[civ] as unknown[];
  return (
    blocks.length > 0 &&
    blocks.some((block) => Array.isArray(block) && Array.isArray(block[3]) && block[3].length > 0) &&
    blocks.every(
      (block) =>
        Array.isArray(block) &&
        block.length >= 4 &&
        Array.isArray(block[3]) &&
        block[3].every(
          (cell: unknown) =>
            Array.isArray(cell) &&
            cell.length >= 6 &&
            Number.isSafeInteger(cell[0]) &&
            cell[0] >= 0 &&
            cell[0] <= 7 &&
            (cell[2] === 'u' || cell[2] === 't' || cell[2] === 'b') &&
            Number.isSafeInteger(cell[3]) &&
            cell[3] >= 0 &&
            (cell[4] === 0 || cell[4] === 1) &&
            (cell[5] === null || Number.isSafeInteger(cell[5])),
        ),
    )
  );
}

export interface ResolvedSideAge {
  age: number;
  earlyAgeMarker?: TrainingAgeMarker;
}

/**
 * 与 resolve() 同源的目标文明实际时代解析：
 * 仅在显式指定时代（ageSet === true）且目标文明科技树允许该单位提前解锁时保留请求时代，
 * 否则回退到 Math.max(u.age, requestedAge)。不复用切换前旧文明被抬高后的 side.age。
 */
export function resolveSideAge(
  data: { byId: Record<number, Unit>; trees: unknown },
  civ: string,
  u: Unit,
  requestedAge: number,
  ageSet?: boolean,
): ResolvedSideAge {
  if (
    !!civByEn(civ) &&
    u.civs.includes(civ) &&
    ageSet === true &&
    Number.isInteger(requestedAge) &&
    requestedAge >= 1 &&
    requestedAge <= 4 &&
    requestedAge < u.age &&
    unitAvailabilityTreeSafe(data.trees, civ)
  ) {
    try {
      if (unitAvailable({ core: { unitById: data.byId }, trees: data.trees }, civ, u.id, requestedAge)) {
        return { age: requestedAge, earlyAgeMarker: { unitId: u.id, civ, age: requestedAge } };
      }
    } catch {
      return { age: Math.max(u.age, requestedAge) };
    }
  }
  return { age: Math.max(u.age, requestedAge) };
}

export function filterExplicitTechsForAge(techs: SideSpec['techs'], techById: Record<number, Tech>, civ: string, age: number): SideSpec['techs'] {
  return Array.isArray(techs)
    ? techs.filter((id) => {
        const tech = techById[id];
        return !!tech && militaryTechAge(civ, id, tech.age) <= age;
      })
    : techs;
}

/** 裁剪按固定数据限定单位作用域的未建模科技（投射物剧毒/直线穿透、近战反伤 a:118、科技充能 a:62）中对目标文明或单位不适用的显式 ID。 */
export function filterExplicitTechsForUnit(
  techs: SideSpec['techs'],
  techById: Record<number, Tech>,
  unitId: number,
  civ?: string,
  baseChargeType = 0,
  unitCls?: readonly number[],
): SideSpec['techs'] {
  if (!Array.isArray(techs) || !techs.length) return techs;
  const next = techs.filter((id) => keepsScopedUnmodeledTech(techById[id], civ, unitId, baseChargeType, unitCls));
  return next.length === techs.length ? techs : next;
}

/** 切单位时剔除对当前文明或新单位不适用的作用域未建模显式科技 ID，其余显式科技与预设保持原样。 */
export function switchSideUnit(techById: Record<number, Tech>, spec: SideSpec, nextUid: number, baseChargeType = 0, unitCls?: readonly number[]): SideSpec {
  return { ...spec, uid: nextUid, techs: filterExplicitTechsForUnit(spec.techs, techById, nextUid, spec.civ, baseChargeType, unitCls) };
}

/** 普通 PK 链接规范化：未知单位回退默认、空/未知文明回落首个可用文明，并剔除对当前文明或单位不适用的作用域未建模科技。 */
export function canonicalizeDuelSide(
  core: { unitById: Record<number, Unit>; techById: Record<number, Tech> } | null | undefined,
  spec: SideSpec,
  fallback: SideSpec,
): SideSpec {
  if (!core) return spec;
  const requested = resolveUnitOrFormFromMap(core.unitById, spec.uid);
  let next = !requested ? fallback : spec;
  const resolved = resolveUnitOrFormFromMap(core.unitById, next.uid);
  if (!civByEn(next.civ)) {
    const u = resolved?.owner.civs.length ? resolved.owner : core.unitById[fallback.uid];
    if (u?.civs.length) next = { ...next, civ: u.civs[0]! };
  }
  const target = resolveUnitOrFormFromMap(core.unitById, next.uid);
  return switchSideUnit(core.techById, next, next.uid, target?.unit.chargeType ?? 0, target?.unit.cls);
}

/** 唯一 PK 选集展开：封装 selectTrainingIds 并在预设模式下按常规作用域补入弹道学（93）。 */
export function resolveDuelSelection(
  techs: TechSpec,
  avail: readonly SimTech[],
  age: number,
  costs: readonly TrainingCostTech[],
  civ: string,
  unit: Pick<Unit, 'id' | 'chargeType' | 'combatAbility' | 'cls'>,
): Set<number> {
  const sel = selectTrainingIds(techs, avail, age, costs, civ, unit.id, unit.chargeType ?? 0, unit.combatAbility ?? 0, unit.cls);
  if ((techs === 'f' || techs === 'c') && ballisticsScope(unit.id) === 'normal') {
    const ballisticsEntry = avail.find((item) => item.t.id === BALLISTICS_TECH_ID);
    if (ballisticsEntry && militaryTechAge(civ, BALLISTICS_TECH_ID, ballisticsEntry.t.age) <= age) {
      sel.add(BALLISTICS_TECH_ID);
    }
  }
  return sel;
}

export interface DuelLosslessExportResult {
  readonly ok: boolean;
  readonly reason?: string;
}

/** 无损导出校验：确认单位可进入 PK、文明合法、时代不低于训练最低时代、规范化幂等且显式科技零丢失。 */
export function verifyDuelSideLosslessExport(
  ctx: SimContext,
  unitById: Record<number, Unit>,
  techById: Record<number, Tech>,
  spec: SideSpec,
): DuelLosslessExportResult {
  const resolved = resolveUnitOrFormFromMap(unitById, spec.uid);
  if (!resolved) return { ok: false, reason: '单位不存在，无法导出至单位 PK。' };
  const { owner, unit } = resolved;
  if (isDuelExcludedUnit(unit.id) || isDuelExcludedUnit(owner.id)) {
    return { ok: false, reason: '该免费召唤单位在单位 PK 中不支持直接导出。' };
  }
  if (!civByEn(spec.civ) || !owner.civs.includes(spec.civ)) {
    return { ok: false, reason: '当前文明无法训练该单位，无法导出至单位 PK。' };
  }
  const minAge = trainingUnitAge(spec.civ, owner.id, owner.age);
  if (!Number.isInteger(spec.age) || spec.age < minAge || spec.age > 4) {
    return { ok: false, reason: '当前时代尚未解锁该单位，无法导出至单位 PK。' };
  }
  const canonical = canonicalizeDuelSide({ unitById, techById }, spec, spec);
  if (canonical.uid !== spec.uid || canonical.civ !== spec.civ || canonical.age !== spec.age) {
    return { ok: false, reason: '单位 PK 无法完整复现当前单位或文明。' };
  }
  if (Array.isArray(spec.techs)) {
    const canonTechs = Array.isArray(canonical.techs) ? canonical.techs : [];
    if (canonTechs.length !== spec.techs.length || canonTechs.some((id, i) => id !== spec.techs[i])) {
      return { ok: false, reason: '单位 PK 无法完整带入部分作用域限定科技。' };
    }
    const { earlyAgeMarker } = resolveSideAge({ byId: unitById, trees: ctx.trees }, spec.civ, owner, spec.age, spec.ageSet ?? true);
    const avail = simTechs(ctx, unit, spec.civ);
    const costs = unit.formOrigin ? [] : applicableTrainingTechs(ctx, owner, spec.civ, spec.age, earlyAgeMarker);
    const expanded = resolveDuelSelection(spec.techs, avail, spec.age, costs, spec.civ, unit);
    for (const id of spec.techs) {
      if (!expanded.has(id)) {
        return { ok: false, reason: `单位 PK 无法带入科技「${techById[id]?.zh ?? id}」。` };
      }
    }
  }
  return { ok: true };
}
