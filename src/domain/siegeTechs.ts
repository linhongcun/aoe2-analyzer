/** issue 1469 / 1873：攻城拆建筑纯数据攻守科技提取与前置链联动（无 core.ts 静态边）。 */
import { SIEGE_EVIDENCE } from '../data/siege';
import { militaryTechAge } from './availabilityAge';
import { BUILDING_EFFECTS } from './buildingSim';
import { civStatus } from './civStatus';
import { DAT } from './datEffects';
import { prereqChain, toggleSelected } from './prereq';
import { isEvidenceSiegeUnit, isRegularSiegeUnit, type SiegeDefenderTech, type SiegeTargetAge, type SiegeTechContext } from './siegeTypes';
import type { Building, Effect, Tech, Unit } from './types';
import { isUnitCostAttribute } from './unitCostAttrs';

const SIEGE_ATTACKER_STATS = new Set(['atk', 'bonus', 'rof']);
export const DEFENDER_SURVIVAL_STATS: ReadonlySet<Effect['s']> = new Set(['hp', 'ma', 'pa', 'barm', 'bdr', 'regenPerMin']);

export function buildTechById(techs: readonly Tech[]): Record<number, Tech> {
  const byId: Record<number, Tech> = {};
  for (const tech of techs) byId[tech.id] = tech;
  return byId;
}

/** 纯数据提取命中当前建筑生存属性（hp/ma/pa/barm/bdr/regenPerMin）的守方防御科技；石墙 117 绝不返回围墙 379。 */
export function siegeArmorTechs(building: Building, defenderCiv = '', ctx?: SiegeTechContext): SiegeDefenderTech[] {
  if (defenderCiv !== '') {
    if (!DAT.civs[defenderCiv]?.dat || !building.civs.includes(defenderCiv)) return [];
    if (!ctx?.techs || !ctx?.trees) return [];
  }
  if (ctx?.techs) {
    const techById = buildTechById(ctx.techs);
    const selectedTree = defenderCiv && ctx.trees ? civStatus(ctx.trees, defenderCiv) : null;
    const seen = new Set<number>();
    const found: { id: number; en: string; unique: boolean; age: number }[] = [];
    for (const [en, rules] of Object.entries(BUILDING_EFFECTS)) {
      if (!rules.some(([pred, fx]) => pred(building) && fx.some((e) => DEFENDER_SURVIVAL_STATS.has(e.s)))) continue;
      const entry = DAT.techs[en];
      if (!entry) continue;
      const tech = techById[entry.id];
      if (!tech || tech.en !== en || seen.has(tech.id)) continue;
      if (defenderCiv !== '') {
        if (!tech.civs.includes(defenderCiv) || selectedTree?.['t' + tech.id] !== 1) continue;
      } else {
        if (tech.type === 'UniqueTech') continue;
      }
      seen.add(tech.id);
      found.push({ id: tech.id, en, unique: tech.type === 'UniqueTech', age: tech.age });
    }
    return found.sort((a, b) => (a.unique ? 1 : 0) - (b.unique ? 1 : 0) || a.age - b.age || a.id - b.id).map(({ id, en, unique }) => ({ id, en, unique }));
  }
  // 无 ctx 兼容路径（仅 defenderCiv === ''）：纯规则匹配通用 3 项，与有 ctx 全 38 建筑 0 差异。
  return ['Masonry', 'Architecture', 'Hoardings'].flatMap((en) => {
    const entry = DAT.techs[en];
    const rules = BUILDING_EFFECTS[en];
    if (!entry || !rules) return [];
    return rules.some(([pred, fx]) => pred(building) && fx.some((e) => DEFENDER_SURVIVAL_STATS.has(e.s))) ? [{ id: entry.id, en, unique: false }] : [];
  });
}

/** 判断某攻方科技对该单位是否为纯造价科技（仅降训练造价，不改战斗属性）。 */
export function isSiegeCostOnlyTech(u: Unit, tech: Tech): boolean {
  const entry = DAT.techs[tech.en];
  if (!entry) return false;
  const hitsCombat = entry.combat && entry.rules.some((r) => !r.b && r.t.includes(u.id) && r.fx.some((f) => SIEGE_ATTACKER_STATS.has(f.s)));
  const hitsCost = entry.eco.some((e) => isUnitCostAttribute(e.a) && e.t?.includes(u.id));
  return hitsCost && !hitsCombat;
}

/**
 * 数据驱动提取攻城单位适用的已编码攻方攻城科技（atk / bonus / rof 及单位造价属性），零硬编码白名单。
 * 火药证据单位（36/1709）额外与 SIEGE_EVIDENCE.attackerTechs 及已审计覆盖取交集，杜绝展示未审计开关。
 * 传入 attackerAge 时按 militaryTechAge 门控（兼容女真 377 提前解锁）。
 */
export function siegeAttackerTechs(u: Unit, civ: string, ctx: SiegeTechContext, attackerAge?: SiegeTargetAge): Tech[] {
  const isEvidence = isEvidenceSiegeUnit(u.id);
  if (!isRegularSiegeUnit(u.id) && !isEvidence) return [];
  if (civ && (!DAT.civs[civ]?.dat || !u.civs.includes(civ) || !ctx.trees)) return [];
  const techById = buildTechById(ctx.techs);
  const selectedTree = civ && ctx.trees ? civStatus(ctx.trees, civ) : null;
  const treeCache = new Map<string, Record<string, number>>();
  const civHasInTree = (civEn: string, techId: number): boolean => {
    if (!ctx.trees) return true;
    let status = treeCache.get(civEn);
    if (!status) {
      status = civStatus(ctx.trees, civEn);
      treeCache.set(civEn, status);
    }
    return Boolean(status['t' + techId]);
  };
  const found: Tech[] = [];
  for (const [en, entry] of Object.entries(DAT.techs)) {
    const hitsCombat = entry.combat && entry.rules.some((r) => !r.b && r.t.includes(u.id) && r.fx.some((f) => SIEGE_ATTACKER_STATS.has(f.s)));
    const hitsCost = entry.eco.some((e) => isUnitCostAttribute(e.a) && e.t?.includes(u.id));
    if (!hitsCombat && !hitsCost) continue;
    const tech = techById[entry.id];
    if (!tech || tech.en !== en) continue;
    if (isEvidence) {
      const key = String(tech.id);
      if (!Object.hasOwn(SIEGE_EVIDENCE.attackerTechs, key) || SIEGE_EVIDENCE.attackerTechs[key]?.verified !== true) continue;
      if (
        !SIEGE_EVIDENCE.coverage.some(
          (c) => c.status === 'verified' && c.unit === u.id && c.civs.includes(civ) && c.attackerTechs.some((ids) => ids.length === 1 && ids[0] === tech.id),
        )
      )
        continue;
    }
    if (civ) {
      if (!tech.civs.includes(civ) || !selectedTree?.['t' + tech.id]) continue;
    } else {
      if (tech.type === 'UniqueTech') continue;
      if (!u.civs.some((c) => tech.civs.includes(c) && civHasInTree(c, tech.id))) continue;
    }
    if (attackerAge !== undefined && militaryTechAge(civ, tech.id, tech.age) > attackerAge) continue;
    found.push(tech);
  }
  return found.sort((a, b) => {
    const aUnique = a.type === 'UniqueTech' ? 1 : 0;
    const bUnique = b.type === 'UniqueTech' ? 1 : 0;
    return aUnique - bUnique || a.age - b.age || a.id - b.id;
  });
}

/** 过滤不在当前可用集中的攻方科技，并沿 prereqChain 自动补齐合法前置，升序去重返回。 */
export function normalizeSiegeTechs(rawIds: readonly number[], available: readonly Tech[], techById: Record<number, Tech>): number[] {
  const availSet = new Set(available.map((t) => t.id));
  const out = new Set<number>();
  for (const id of rawIds) {
    if (!availSet.has(id)) continue;
    out.add(id);
    const tech = techById[id];
    if (!tech) continue;
    for (const pre of prereqChain(tech, techById)) {
      if (availSet.has(pre.id)) out.add(pre.id);
    }
  }
  return [...out].sort((a, b) => a - b);
}

/** 复用 prereq.ts 切换单项攻方科技：选中补前置，取消级联移除后继，升序返回。 */
export function toggleSiegeTech(id: number, selected: readonly number[], available: readonly Tech[], techById: Record<number, Tech>): number[] {
  const availSet = new Set(available.map((t) => t.id));
  const next = toggleSelected(id, new Set(selected), techById, {
    available: availSet,
    cascadeChain: true,
    crossUnavailable: true,
    sort: true,
  });
  return [...next].filter((tid) => availSet.has(tid)).sort((a, b) => a - b);
}
