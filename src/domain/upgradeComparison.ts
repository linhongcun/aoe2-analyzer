/** 对同一对手比较科技方案；所有属性和战斗结果复用现有模拟器。 */
import { militaryTechAge, trainingUnitAge } from './availabilityAge';
import { BALLISTICS_TECH_ID, ballisticsScope } from './ballistics';
import { duel, fighterCanAttack, fighterFrom, type DuelOutcome, type Fighter } from './duel';
import { unitRelicBonus } from './effects';
import { computeSecondaryProjectileExtraCount, resolveSecondaryVolley } from './secondaryProjectileModel';
import { civStatus, presetUpTo, simTechs, simulate, type SimContext } from './simulator';
import type { Cost, StatSet, Tech, Unit } from './types';
import { resolveUnitOrFormFromMap } from './unitForm';

export interface UpgradeSide {
  uid: number;
  civ: string;
  age: number;
  techs: 'f' | 'c' | number[];
  relics?: number;
}
export interface UpgradePlan {
  ok: true;
  spec: UpgradeSide & { techs: number[] };
  u: Unit;
  sel: Set<number>;
  S: StatSet;
  F: Fighter;
  techs: Tech[];
  prerequisites: Tech[];
}
export interface InvalidUpgrade {
  ok: false;
  reason: string;
}
export interface UpgradeComparison {
  ok: true;
  before: UpgradePlan;
  current: UpgradePlan;
  opponent: UpgradePlan;
  beforeResult: ReturnType<typeof duel>;
  currentResult: ReturnType<typeof duel>;
  added: Tech[];
  removed: Tech[];
  addedPrerequisites: Tech[];
  cost: Cost;
  time: number;
}

const sortedUnique = (ids: readonly number[]) => [...new Set(ids)].sort((a, b) => a - b);
const sameIds = (a: readonly number[], b: readonly number[]) => a.length === b.length && a.every((id, i) => id === b[i]);
const sameContext = (a: UpgradePlan['spec'], b: UpgradePlan['spec']) =>
  a.uid === b.uid && a.civ === b.civ && a.age === b.age && (a.relics ?? 0) === (b.relics ?? 0);

/** 严格解析比较方案；不沿用普通 PK 对非法配置的回落或丢弃行为。 */
export function upgradePlan(ctx: SimContext, byId: Record<number, Unit>, spec: UpgradeSide): UpgradePlan | InvalidUpgrade {
  const resolved = Number.isInteger(spec.uid) ? resolveUnitOrFormFromMap(byId, spec.uid) : undefined;
  if (!Number.isInteger(spec.uid) || !resolved) return { ok: false, reason: '单位不存在，请重新选择单位。' };
  const { unit: u, owner } = resolved;
  if (!Object.hasOwn(ctx.trees.t, spec.civ)) return { ok: false, reason: '文明不存在，请重新选择文明。' };
  const status = civStatus(ctx.trees, spec.civ);
  if (!owner.civs.includes(spec.civ) || !status['u' + owner.id]) return { ok: false, reason: '所选文明不能生产该单位。' };
  if (!Number.isInteger(spec.age) || spec.age < 1 || spec.age > 4 || spec.age < trainingUnitAge(spec.civ, owner.id, owner.age)) {
    return { ok: false, reason: '所选时代无效，或尚未解锁该单位。' };
  }

  const avail = simTechs(ctx, u, spec.civ);
  const baseSecondary = u.secondaryProjectile ? computeSecondaryProjectileExtraCount(spec.civ, spec.age, u, []) : 0;
  const hasModeledSecondary = (t: Tech) =>
    Boolean(u.secondaryProjectile) && computeSecondaryProjectileExtraCount(spec.civ, spec.age, u, [t]) > baseSecondary;
  const numeric = new Set(avail.filter(({ ef, t }) => Boolean(ef?.length) || hasModeledSecondary(t)).map(({ t }) => t.id));
  const fullPreset = sortedUnique([
    ...presetUpTo(avail, spec.age, spec.civ),
    ...avail.filter(({ t }) => hasModeledSecondary(t) && militaryTechAge(spec.civ, t.id, t.age) <= spec.age).map(({ t }) => t.id),
  ]);
  const rawRequested = spec.techs === 'f' || spec.techs === 'c' ? fullPreset : sortedUnique(spec.techs);
  const techById = Object.fromEntries(ctx.techs.map((t) => [t.id, t])) as Record<number, Tech>;
  for (const id of rawRequested) if (!Number.isInteger(id) || !techById[id]) return { ok: false, reason: `科技 ID ${id} 无效。` };

  const ballisticsTech = techById[BALLISTICS_TECH_ID];
  const requested =
    Array.isArray(spec.techs) &&
    rawRequested.includes(BALLISTICS_TECH_ID) &&
    ballisticsScope(u.id) === 'normal' &&
    Boolean(ballisticsTech && status['t' + BALLISTICS_TECH_ID] && militaryTechAge(spec.civ, BALLISTICS_TECH_ID, ballisticsTech.age) <= spec.age) &&
    rawRequested.some((id) => hasModeledSecondary(techById[id]!)) &&
    sameIds(rawRequested.filter((id) => id !== BALLISTICS_TECH_ID), fullPreset)
      ? fullPreset
      : rawRequested;

  const closure = new Set<number>();
  const prerequisites = new Set<number>();
  const visiting = new Set<number>();
  const visit = (id: number): string | null => {
    if (visiting.has(id)) return '科技前置存在循环，无法比较。';
    if (closure.has(id)) return null;
    const t = techById[id];
    if (!t) return `缺少必要前置科技 ${id}，无法比较。`;
    if (!status['t' + id]) return `${t.zh} 在所选文明中不可用。`;
    if (militaryTechAge(spec.civ, id, t.age) > spec.age) return `${t.zh} 在所选时代尚未解锁。`;
    visiting.add(id);
    if (t.pre !== null) {
      prerequisites.add(t.pre);
      const reason = visit(t.pre);
      if (reason) return reason;
    }
    visiting.delete(id);
    closure.add(id);
    return null;
  };

  for (const id of requested) {
    if (!numeric.has(id)) continue;
    const reason = visit(id);
    if (reason) return { ok: false, reason };
  }
  for (const id of requested) if (!closure.has(id)) return { ok: false, reason: `${techById[id]!.zh} 无可模拟效果或不适用于该单位。` };

  const ids = sortedUnique([...closure]);
  const sel = new Set(ids);
  const relicBonus = unitRelicBonus(spec.civ, u);
  const relics =
    relicBonus && typeof spec.relics === 'number' && Number.isInteger(spec.relics) && spec.relics >= 1 && spec.relics <= relicBonus.maxRelics ? spec.relics : 0;
  const S = simulate(ctx, u, spec.civ, spec.age, sel, new Set(), undefined, relics);
  const selectedTechs = ids.map((id) => techById[id]!);
  const secondaryVolley = resolveSecondaryVolley(u, S, { civ: spec.civ, age: spec.age, selectedTechs });
  const { relics: _ignored, ...restSpec } = spec;
  void _ignored;
  return {
    ok: true,
    spec: { ...restSpec, techs: ids, ...(relics > 0 ? { relics } : {}) },
    u,
    sel,
    S,
    F: fighterFrom(u, S, secondaryVolley ? { secondaryVolley } : undefined),
    techs: selectedTechs,
    prerequisites: ids.filter((id) => prerequisites.has(id)).map((id) => techById[id]!),
  };
}

/** 科研投入仅统计新增闭包的基础费用，取消项不退款。模式与数据版本由路由层校验。 */
export function upgradeComparison(
  ctx: SimContext,
  byId: Record<number, Unit>,
  before: UpgradeSide,
  current: UpgradeSide,
  fixed: UpgradeSide,
  opponent: UpgradeSide,
): UpgradeComparison | InvalidUpgrade {
  const a0 = upgradePlan(ctx, byId, before);
  if (!a0.ok) return { ok: false, reason: `升级前方案无效：${a0.reason}` };
  const a1 = upgradePlan(ctx, byId, current);
  if (!a1.ok) return { ok: false, reason: `当前方案无效：${a1.reason}` };
  const b0 = upgradePlan(ctx, byId, fixed);
  if (!b0.ok) return { ok: false, reason: `保存的 B 方案无效：${b0.reason}` };
  const b1 = upgradePlan(ctx, byId, opponent);
  if (!b1.ok) return { ok: false, reason: `当前 B 方案无效：${b1.reason}` };
  if (!sameContext(a0.spec, a1.spec)) return { ok: false, reason: 'A 的单位、文明、时代或圣物数已变化，请重新保存升级前方案。' };
  if (!sameContext(b0.spec, b1.spec) || !sameIds(b0.spec.techs, b1.spec.techs)) return { ok: false, reason: 'B 的配置已变化，请重新保存升级前方案。' };

  const added = a1.techs.filter((t) => !a0.sel.has(t.id));
  const cost: Cost = {};
  let time = 0;
  for (const t of added) {
    for (const [r, v] of Object.entries(t.cost)) cost[r] = (cost[r] ?? 0) + v;
    time += t.rt;
  }
  return {
    ok: true,
    before: a0,
    current: a1,
    opponent: b1,
    beforeResult: duel(a0.F, b1.F),
    currentResult: duel(a1.F, b1.F),
    added,
    removed: a0.techs.filter((t) => !a1.sel.has(t.id)),
    addedPrerequisites: a1.prerequisites.filter((t) => !a0.sel.has(t.id)),
    cost,
    time,
  };
}

const isDecidedOutcome = (outcome: DuelOutcome) => outcome === 'win' || outcome === 'draw';

export const upgradeCombatAvailable = (c: UpgradeComparison): boolean =>
  [c.before.F, c.current.F, c.opponent.F].every((f) => !fighterCanAttack(f) || f.rof > 0) &&
  isDecidedOutcome(c.beforeResult.outcome) &&
  isDecidedOutcome(c.currentResult.outcome) &&
  Number.isFinite(c.beforeResult.duration) &&
  Number.isFinite(c.currentResult.duration);
