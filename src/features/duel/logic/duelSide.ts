import { civByEn } from '../../../data';
import { militaryTechAge } from '../../../domain/availabilityAge';
import { BALLISTICS_TECH_ID, ballisticsScope, isBallisticsActiveForUnit } from '../../../domain/ballistics';
import { resolveFallbackUnit } from '../../../domain/civUnitFallback';
import type { CostDiscount } from '../../../domain/costDiscount';
import { hasIgnoreArmor } from '../../../domain/damageCore';
import { resolveFriendlyFireDamage, type FriendlyFireDamageInfo } from '../../../domain/datEffects';
import { isDuelExcludedUnit } from '../../../domain/duelBudget';
import { applicableUnmodeledTechIds } from '../../../domain/duelUnmodeled';
import { getProjectileGuidanceScope, keepsScopedUnmodeledTech } from '../../../domain/duelUnmodeledEco';
import { fighterFrom, type Fighter } from '../../../domain/duel';
import { unitRelicBonus } from '../../../domain/effects';
import { applicableTrainingTechs, quoteTraining, selectTrainingIds, type TrainingAgeMarker, type TrainingQuote } from '../../../domain/duelTrainingCost';
import type { Families } from '../../../domain/family';
import { resolveMeleeTrample, type MeleeTrampleInfo } from '../../../domain/meleeTrample';
import { prereqChain } from '../../../domain/prereq';
import { resolvePassThrough, resolveRangedSplash, type PassThroughInfo, type RangedSplashInfo, type TechAccBoostInfo } from '../../../domain/rangedAoe';
import { simTechs, simulate, type SimContext } from '../../../domain/simulator';
import type { StatSet, Tech, Trees, Unit } from '../../../domain/types';
import type { SideSpec } from '../../../domain/duelState';
import { unitAvailable } from '../../../domain/unitAvailability';
import { resolveUnitOrFormFromMap } from '../../../domain/unitForm';
import { substituteIn } from './substitute';

export interface Resolved {
  spec: SideSpec;
  u: Unit;
  /** Issue 1456：所属可训练目录父单位（主形态时 owner === u）。 */
  owner: Unit;
  isSubform: boolean;
  civ: string;
  age: number;
  sel: Set<number>;
  S: StatSet;
  F: Fighter;
  avail: ReturnType<typeof simTechs>;
  /** 常驻文明训练折扣（不含需研究的费用科技），供「已计入 / 未计入」句式 */
  disc: CostDiscount;
  /** 已选且本站已支持的费用科技之后的训练价，与 Fighter.cost 同一笔 unitCost */
  training: TrainingQuote;
  /** 单位本身不带 bit 1、由已选科技开启无视护甲时的科技中文名（如「乌兹钢」）。 */
  ignoreArmorTech?: string;
  /** 本侧生效的常规近战圆形践踏信息（群战/混编入模，1v1 仅用于边界披露）。 */
  trample?: MeleeTrampleInfo;
  /** 本侧生效的单发主弹远程圆形溅射信息（群战/混编入模，1v1 仅用于边界披露）。 */
  rangedSplash?: RangedSplashInfo;
  /** 本侧生效的单发主弹直线穿透信息（群战/混编入模，1v1 仅用于边界披露）。 */
  passThrough?: PassThroughInfo;
  /** issue 2022：纯 .dat 折叠后的受击友军误伤倍率与女真文明减免信息。 */
  friendlyFire: FriendlyFireDamageInfo;
  earlyAgeMarker?: TrainingAgeMarker;
  /** 本侧驻守圣物件数（仅对命中圣物加攻的文明与单位保留 0..maxRelics，其余为 0）。 */
  relics: number;
}

/** 同源归并已选战斗/未建模与费用科技列表（按 ID 去重），供近战践踏解析与未建模提示共用。 */
export function selectedTechsOf(side: Pick<Resolved, 'avail' | 'sel' | 'training'>): Tech[] {
  const seen = new Set<number>();
  const list: Tech[] = [];
  for (const { t } of side.avail) {
    if (side.sel.has(t.id) && !seen.has(t.id)) {
      seen.add(t.id);
      list.push(t);
    }
  }
  for (const { tech } of side.training.costs) {
    if (side.sel.has(tech.id) && !seen.has(tech.id)) {
      seen.add(tech.id);
      list.push(tech);
    }
  }
  return list;
}
/** issue 124 选的文明造不了这个单位：保留玩家选的文明，不出属性与战斗结果，等玩家点按钮 */
export interface Unavail {
  unavail: true;
  spec: SideSpec;
  u: Unit;
  owner: Unit;
  isSubform: boolean;
  civ: string;
  age: number;
  /** 可替代单位；null = 没有替代 */
  sub: Unit | null;
}
export type SideState = Resolved | Unavail;
export const isUnavail = (s: SideState): s is Unavail => 'unavail' in s;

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

/** 裁剪按固定数据限定单位作用域的未建模科技（投射物剧毒/直线穿透、近战反伤 a:118、科技充能 a:62）中对目标文明或单位不适用的显式 ID，避免残留到 URL、切回时恢复勾选或阻断升级对比。 */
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

/** Issue 1456：在同原单位主/子形态或跨档子形态间切换，按目标形态有效数值/未建模科技与原单位费用科技精确裁剪显式科技。 */
export function switchSideForm(ctx: SimContext, byId: Record<number, Unit>, spec: SideSpec, nextUid: number): SideSpec {
  const resolved = resolveUnitOrFormFromMap(byId, nextUid);
  if (!resolved || !Array.isArray(spec.techs)) return { ...spec, uid: nextUid };
  const { owner, unit: target } = resolved;
  const civ = owner.civs.includes(spec.civ) ? spec.civ : (owner.civs[0] ?? spec.civ);
  const { age, earlyAgeMarker } = resolveSideAge({ byId, trees: ctx.trees }, civ, owner, spec.age, spec.ageSet);
  const avail = simTechs(ctx, target, civ);
  const unmodeled = applicableUnmodeledTechIds(avail, target.id, target.combatAbility ?? 0, target.chargeType ?? 0, target.cls);
  const allowed = new Set<number>([
    ...avail.filter((x) => x.ef !== null || x.t.en === 'Ballistics').map((x) => x.t.id),
    ...unmodeled,
    ...applicableTrainingTechs(ctx, owner, civ, age, earlyAgeMarker).map((x) => x.tech.id),
  ]);
  const nextTechs = spec.techs.filter((id) => allowed.has(id));
  return { ...spec, uid: nextUid, techs: nextTechs.length === spec.techs.length ? spec.techs : nextTechs };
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

/** 切文明时按目标文明实际解析出的时代与作用域未建模科技规则裁剪显式科技，避免沿用旧文明被抬高后的 side.age 或他国作用域科技残留。 */
export function switchSideCiv(
  data: { byId: Record<number, Unit>; techById: Record<number, Tech>; trees: unknown },
  spec: SideSpec,
  u: Unit,
  nextCiv: string,
): SideSpec {
  const { age: nextAge } = resolveSideAge(data, nextCiv, u, spec.age, spec.ageSet);
  const aged = filterExplicitTechsForAge(spec.techs, data.techById, nextCiv, nextAge);
  return { ...spec, civ: nextCiv, techs: filterExplicitTechsForUnit(aged, data.techById, u.id, nextCiv, u.chargeType ?? 0, u.cls) };
}

export interface DuelAutoSwitchInfo {
  civEn: string;
  civZh: string;
  fromUnitId: number;
  fromUnitZh: string;
  toUnitId: number;
  toUnitZh: string;
  exitedSubform: boolean;
}

export type DuelNoticeAction = 'keep' | 'clear' | DuelAutoSwitchInfo;

export interface SwitchSideCivFallbackResult {
  spec: SideSpec;
  switched: DuelAutoSwitchInfo | null;
}

/**
 * issue 2028：单位 PK 文明选择器模式 1 切文明入口（保留 switchSideCiv 原签名零破坏）。
 * 目标文明可训练当前原单位时直接委托 switchSideCiv；不可训练时按五顺位确定性自动换兵，
 * 同步退出子形态、校准最低可用时代并精确裁剪显式科技（含弹道学作用域与前置链收敛）。
 */
export function switchSideCivWithFallback(
  ctx: SimContext,
  data: { units: readonly Unit[]; byId: Record<number, Unit>; techById: Record<number, Tech>; trees: unknown; fam?: Families },
  spec: SideSpec,
  owner: Unit,
  isSubform: boolean,
  nextCiv: string,
): SwitchSideCivFallbackResult {
  if (owner.civs.includes(nextCiv)) {
    return { spec: switchSideCiv(data, spec, owner, nextCiv), switched: null };
  }
  const pool = data.units.filter((u) => u.civs.length > 0 && !isDuelExcludedUnit(u.id));
  const fallback = resolveFallbackUnit(owner, nextCiv, pool, data.byId, { fam: data.fam });
  if (!fallback) {
    return { spec: switchSideCiv(data, spec, owner, nextCiv), switched: null };
  }
  const target = fallback.unit;
  const { age: nextAge, earlyAgeMarker } = resolveSideAge(data, nextCiv, target, spec.age, spec.ageSet);
  let nextTechs: SideSpec['techs'];
  if (Array.isArray(spec.techs)) {
    const avail = simTechs(ctx, target, nextCiv);
    const unmodeled = applicableUnmodeledTechIds(avail, target.id, target.combatAbility ?? 0, target.chargeType ?? 0, target.cls);
    const includeBallistics = ballisticsScope(target.id) === 'normal';
    const selectableAll = new Set<number>([
      ...avail.filter((x) => x.ef !== null || (includeBallistics && x.t.id === BALLISTICS_TECH_ID)).map((x) => x.t.id),
      ...unmodeled,
      ...applicableTrainingTechs(ctx, target, nextCiv, nextAge, earlyAgeMarker).map((x) => x.tech.id),
    ]);
    const kept = new Set<number>();
    for (const id of spec.techs) {
      const tech = data.techById[id];
      if (tech && selectableAll.has(id) && militaryTechAge(nextCiv, id, tech.age) <= nextAge) {
        kept.add(id);
      }
    }
    let changed = true;
    while (changed) {
      changed = false;
      for (const id of [...kept]) {
        const tech = data.techById[id];
        if (!tech || prereqChain(tech, data.techById).some((p) => selectableAll.has(p.id) && !kept.has(p.id))) {
          kept.delete(id);
          changed = true;
        }
      }
    }
    nextTechs = spec.techs.filter((id) => kept.has(id));
  } else {
    nextTechs = spec.techs === 'f' && nextAge < 4 ? 'c' : spec.techs;
  }
  const nextSpec: SideSpec = {
    uid: target.id,
    civ: nextCiv,
    age: nextAge,
    ageSet: spec.ageSet,
    techs: nextTechs,
  };
  return {
    spec: nextSpec,
    switched: {
      civEn: nextCiv,
      civZh: civByEn(nextCiv)?.zh ?? nextCiv,
      fromUnitId: owner.id,
      fromUnitZh: owner.zh,
      toUnitId: target.id,
      toUnitZh: target.zh,
      exitedSubform: isSubform,
    },
  };
}

export function resolve(ctx: SimContext, byId: Record<number, Unit>, spec: SideSpec, fallback: number, relics = 0): SideState {
  const requested = resolveUnitOrFormFromMap(byId, spec.uid);
  const resolved = !requested || !requested.owner.civs.length ? resolveUnitOrFormFromMap(byId, fallback)! : requested;
  const { owner, unit: u, isSubform } = resolved;
  // issue 124：URL 里是一个真实文明但它造不了这个单位时，不再静默换成 civs[0]；只有文明为空/不认识时才回落
  if (!owner.civs.includes(spec.civ) && civByEn(spec.civ)) {
    const s = substituteIn(byId, owner.id, spec.civ);
    return { unavail: true, spec, u, owner, isSubform, civ: spec.civ, age: Math.max(owner.age, spec.age), sub: s !== null && s !== owner.id ? byId[s]! : null };
  }
  const civ = owner.civs.includes(spec.civ) ? spec.civ : owner.civs[0]!;
  const { age, earlyAgeMarker } =
    requested === resolved && requested?.unit.id === spec.uid
      ? resolveSideAge({ byId, trees: ctx.trees }, spec.civ, owner, spec.age, spec.ageSet)
      : { age: Math.max(owner.age, spec.age), earlyAgeMarker: undefined };
  const avail = simTechs(ctx, u, civ);
  const ok = new Set(avail.map((x) => x.t.id));
  // issue 100：模拟、标题、取价统一用 URL 时代（未写时代按帝王）。
  // issue 943：f / c 再纳入本站已支持的适用费用科技；战斗仍只吃 simulate 能用的效果。
  const resolvedTechs =
    Array.isArray(spec.techs) && spec.techs.length
      ? (() => {
          const next = spec.techs.filter((id) =>
            keepsScopedUnmodeledTech(
              ctx.techs.find((t) => t.id === id),
              civ,
              u.id,
              u.chargeType ?? 0,
              u.cls,
            ),
          );
          return next.length === spec.techs.length ? spec.techs : next;
        })()
      : spec.techs;
  const resolvedSpec = resolvedTechs === spec.techs ? spec : { ...spec, techs: resolvedTechs };
  const costs = applicableTrainingTechs(ctx, owner, civ, age, earlyAgeMarker);
  const sel = selectTrainingIds(resolvedSpec.techs, avail, age, costs, civ, u.id, u.chargeType ?? 0, u.combatAbility ?? 0, u.cls);
  if ((resolvedSpec.techs === 'f' || resolvedSpec.techs === 'c') && ballisticsScope(u.id) === 'normal') {
    const ballisticsEntry = avail.find((item) => item.t.id === BALLISTICS_TECH_ID);
    if (ballisticsEntry && militaryTechAge(civ, BALLISTICS_TECH_ID, ballisticsEntry.t.age) <= age) {
      sel.add(BALLISTICS_TECH_ID);
    }
  }
  const relicBonus = unitRelicBonus(civ, u);
  const effectiveRelics = relicBonus ? Math.min(relicBonus.maxRelics, Math.max(0, Math.floor(Number.isFinite(relics) ? relics : 0))) : 0;
  const intrinsicIgnoreArmor = hasIgnoreArmor(u.combatAbility);
  let ignoreArmorTech: string | undefined;
  const accBoostByTechId = new Map<number, TechAccBoostInfo>();
  const S = simulate(
    ctx,
    u,
    civ,
    age,
    sel,
    new Set(),
    (step) => {
      if (step.techId !== undefined && step.after.acc !== step.before.acc) {
        const matchedTech = avail.find((item) => item.t.id === step.techId)?.t;
        if (matchedTech) {
          const prev = accBoostByTechId.get(step.techId);
          accBoostByTechId.set(step.techId, {
            techId: matchedTech.id,
            techEn: matchedTech.en,
            techZh: matchedTech.zh,
            from: prev ? prev.from : step.before.acc,
            to: step.after.acc,
          });
        }
      }
      if (intrinsicIgnoreArmor) return;
      const beforeOn = hasIgnoreArmor(step.before.ca);
      const afterOn = hasIgnoreArmor(step.after.ca);
      if (!beforeOn && afterOn && step.techId !== undefined) {
        ignoreArmorTech = avail.find((item) => item.t.id === step.techId)?.t.zh;
      } else if (beforeOn && !afterOn) {
        ignoreArmorTech = undefined;
      }
    },
    effectiveRelics,
  );
  if (intrinsicIgnoreArmor || !hasIgnoreArmor(S.ca)) ignoreArmorTech = undefined;
  const training = quoteTraining(owner, civ, age, sel, costs, ok, earlyAgeMarker);
  const selectedTechs = selectedTechsOf({ avail, sel, training });
  const trample = resolveMeleeTrample(u, civ, age, selectedTechs, S.rof) ?? undefined;
  const rawRangedSplash = resolveRangedSplash(u, civ, age, selectedTechs, S.rof);
  const splashAcc = rawRangedSplash?.sourceTechId !== undefined ? accBoostByTechId.get(rawRangedSplash.sourceTechId) : undefined;
  const rangedSplash =
    rawRangedSplash && splashAcc && splashAcc.to > splashAcc.from ? { ...rawRangedSplash, accBoost: splashAcc } : (rawRangedSplash ?? undefined);
  const rawPassThrough = resolvePassThrough(u, civ, selectedTechs, S.rof);
  const passAcc = rawPassThrough?.sourceTechId !== undefined ? accBoostByTechId.get(rawPassThrough.sourceTechId) : undefined;
  const passThrough = rawPassThrough && passAcc && passAcc.to > passAcc.from ? { ...rawPassThrough, accBoost: passAcc } : (rawPassThrough ?? undefined);
  const ballistics = isBallisticsActiveForUnit(u.id, sel);
  let projectileSpeedDelta = 0;
  for (const t of selectedTechs) {
    const scope = getProjectileGuidanceScope(t.en);
    if (scope?.speed && t.civs.includes(civ) && scope.units.includes(u.id)) {
      const d = scope.unitSpeedDeltas?.[String(u.id)];
      if (typeof d === 'number' && Number.isFinite(d) && d > 0) projectileSpeedDelta += d;
    }
  }
  const projectileGuidance =
    selectedTechs.some((t) => {
      const scope = getProjectileGuidanceScope(t.en);
      return Boolean(scope?.tracking && t.civs.includes(civ) && scope.units.includes(u.id));
    }) ||
    (civ === 'Spanish' && (u.id === 420 || u.id === 691));
  const friendlyFire = resolveFriendlyFireDamage(u, civ, age, selectedTechs);
  const baseFighter = fighterFrom(u, S, {
    ballistics,
    projectileGuidance,
    ...(projectileSpeedDelta > 0 ? { projectileSpeedDelta } : {}),
    friendlyFireDamage: friendlyFire.effective,
  });
  return {
    spec: resolvedSpec,
    u,
    owner,
    isSubform,
    civ,
    age,
    sel,
    S,
    F: {
      ...baseFighter,
      cost: training.price.cost,
      ...(trample ? { trample: { radius: trample.radius, damage: trample.damage } } : {}),
      ...(rangedSplash ? { rangedSplash: { radius: rangedSplash.radius, damage: rangedSplash.damage } } : {}),
      ...(passThrough ? { passThrough: { ratio: passThrough.ratio } } : {}),
    },
    avail,
    disc: training.price.discount,
    training,
    ...(ignoreArmorTech ? { ignoreArmorTech } : {}),
    ...(trample ? { trample } : {}),
    ...(rangedSplash ? { rangedSplash } : {}),
    ...(passThrough ? { passThrough } : {}),
    friendlyFire,
    ...(earlyAgeMarker ? { earlyAgeMarker } : {}),
    relics: effectiveRelics,
  };
}

export const r1 = (x: number) => String(Math.round(x * 10) / 10);
