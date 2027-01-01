/** issue 1469 / 1873 / 2613：攻城拆建筑纯数据攻守科技提取、前置链联动与首次生效时代推断（无 core.ts 静态边）。 */
import { militaryTechAge } from './availabilityAge';
import { BUILDING_EFFECTS } from './buildingSim';
import { civStatus } from './civStatus';
import { DAT } from './datEffects';
import { CIV_TECH_EXTRAS } from './effects';
import { prereqChain, toggleSelected } from './prereq';
import { isRamUnitId } from './ramGarrison';
import { isSiegeCalculableUnit, minSiegeAttackerAge } from './siegeCatalog';
import type { SiegeDefenderTech, SiegeTargetAge, SiegeTechContext } from './siegeTypes';
import type { Building, Effect, Tech, Unit } from './types';
import { isUnitCostAttribute } from './unitCostAttrs';

const SIEGE_ATTACKER_STATS = new Set(['atk', 'bonus', 'rof']);
const SIEGE_RAM_ATTACKER_STATS = new Set(['atk', 'bonus', 'rof', 'spd']);
export const DEFENDER_SURVIVAL_STATS: ReadonlySet<Effect['s']> = new Set(['hp', 'ma', 'pa', 'barm', 'bdr', 'regenPerMin']);

export function buildTechById(techs: readonly Tech[]): Record<number, Tech> {
  const byId: Record<number, Tech> = {};
  for (const tech of techs) byId[tech.id] = tech;
  return byId;
}

/** 纯数据提取命中当前建筑生存属性（hp/ma/pa/barm/bdr/regenPerMin）的守方防御科技；石墙 117 绝不返回围墙 379。 */
export function siegeArmorTechs(building: Building, defenderCiv = '', ctx?: SiegeTechContext): SiegeDefenderTech[] {
  if (defenderCiv !== '') {
    if (!Object.hasOwn(DAT.civs, defenderCiv) || !DAT.civs[defenderCiv]?.dat || !building.civs.includes(defenderCiv)) return [];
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

function hitsCivTechExtra(u: Unit, civ: string, techEn: string, attackerAge?: SiegeTargetAge, statSet: ReadonlySet<string> = SIEGE_ATTACKER_STATS): boolean {
  const civExtras = civ && Object.hasOwn(CIV_TECH_EXTRAS, civ) ? CIV_TECH_EXTRAS[civ] : undefined;
  return Boolean(
    civExtras &&
      Object.hasOwn(civExtras, techEn) &&
      civExtras[techEn]?.some((x) => !x.b && x.pred(u) && (attackerAge === undefined || x.age <= attackerAge) && x.fx.some((f) => statSet.has(f.s))),
  );
}

/** issue 2628：判断某攻方科技对冲车是否为纯移速科技（如蒙古操练 Tech 6），供预算榜过滤与 UI 徽章使用。 */
export function isSiegeSpeedOnlyTech(u: Unit, tech: Tech, civ = '', attackerAge?: SiegeTargetAge): boolean {
  if (!isRamUnitId(u.id)) return false;
  const entry = Object.hasOwn(DAT.techs, tech.en) && DAT.techs[tech.en];
  if (!entry) return false;
  const hitsSpd = entry.combat && entry.rules.some((r) => !r.b && r.t.includes(u.id) && r.fx.some((f) => f.s === 'spd'));
  const hitsCombat = entry.combat && entry.rules.some((r) => !r.b && r.t.includes(u.id) && r.fx.some((f) => SIEGE_ATTACKER_STATS.has(f.s)));
  const hitsExtra = hitsCivTechExtra(u, civ, tech.en, attackerAge, SIEGE_ATTACKER_STATS);
  const hitsCost = entry.eco.some((e) => isUnitCostAttribute(e.a) && e.t?.includes(u.id));
  return Boolean(hitsSpd) && !hitsCombat && !hitsExtra && !hitsCost;
}

/** 判断某攻方科技对该单位是否为纯造价科技（仅降训练造价，不改战斗属性或文明额外攻击效果）。 */
export function isSiegeCostOnlyTech(u: Unit, tech: Tech, civ = '', attackerAge?: SiegeTargetAge): boolean {
  const entry = Object.hasOwn(DAT.techs, tech.en) && DAT.techs[tech.en];
  if (!entry) return false;
  const hitsCombat = entry.combat && entry.rules.some((r) => !r.b && r.t.includes(u.id) && r.fx.some((f) => SIEGE_ATTACKER_STATS.has(f.s)));
  const hitsExtra = hitsCivTechExtra(u, civ, tech.en, attackerAge);
  const hitsCost = entry.eco.some((e) => isUnitCostAttribute(e.a) && e.t?.includes(u.id));
  return hitsCost && !hitsCombat && !hitsExtra;
}

/**
 * 数据驱动提取 211 标准可算单位适用的已编码攻方科技（atk / bonus / rof / 造价 / CIV_TECH_EXTRAS）。
 * 传入 attackerAge 时按 militaryTechAge 与 CIV_TECH_EXTRAS.age 同步门控（兼容女真 377、波希米亚 47 与印加村民 67/68）。
 */
export function siegeAttackerTechs(u: Unit, civ: string, ctx: SiegeTechContext, attackerAge?: SiegeTargetAge): Tech[] {
  if (!isSiegeCalculableUnit(u)) return [];
  if (civ && (!Object.hasOwn(DAT.civs, civ) || !DAT.civs[civ]?.dat || !u.civs.includes(civ) || !ctx.trees)) return [];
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
    return Boolean(status['t' + techId]) && !(DAT.treeDisabled && Object.hasOwn(DAT.treeDisabled, civEn) && DAT.treeDisabled[civEn]?.includes(techId));
  };
  const statSet = isRamUnitId(u.id) ? SIEGE_RAM_ATTACKER_STATS : SIEGE_ATTACKER_STATS;
  const found: Tech[] = [];
  for (const [en, entry] of Object.entries(DAT.techs)) {
    const hitsCombat = entry.combat && entry.rules.some((r) => !r.b && r.t.includes(u.id) && r.fx.some((f) => statSet.has(f.s)));
    const hitsCost = entry.eco.some((e) => isUnitCostAttribute(e.a) && e.t?.includes(u.id));
    const hitsExtra = hitsCivTechExtra(u, civ, en, attackerAge, statSet);
    if (!hitsCombat && !hitsCost && !hitsExtra) continue;
    const tech = techById[entry.id];
    if (!tech || tech.en !== en) continue;
    if (civ) {
      if (!tech.civs.includes(civ) || !selectedTree?.['t' + tech.id] || (DAT.treeDisabled && Object.hasOwn(DAT.treeDisabled, civ) && DAT.treeDisabled[civ]?.includes(tech.id))) continue;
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

/**
 * 在合法时代 [minSiegeAttackerAge..4] 内查询科技及其全时代前置链首次全部进入有效筛选集的时代。
 * URL 解码与 calculateSiege 缺省时代推断共用此唯一真源（覆盖 CIV_TECH_EXTRAS 时代门控与提前解锁科技）。
 */
export function firstEffectiveSiegeTechAge(u: Unit, civ: string, techId: number, ctx: SiegeTechContext): SiegeTargetAge | null {
  const minAge = minSiegeAttackerAge(u, civ);
  const techById = buildTechById(ctx.techs);
  const tech = techById[techId];
  if (!tech) return null;
  const allAvailIds = new Set(siegeAttackerTechs(u, civ, ctx).map((t) => t.id));
  if (!allAvailIds.has(techId)) return null;
  const requiredIds = [techId, ...prereqChain(tech, techById).filter((pre) => allAvailIds.has(pre.id)).map((pre) => pre.id)];
  for (let age = minAge; age <= 4; age = (age + 1) as SiegeTargetAge) {
    const availSet = new Set(siegeAttackerTechs(u, civ, ctx, age as SiegeTargetAge).map((t) => t.id));
    if (requiredIds.every((id) => availSet.has(id))) return age as SiegeTargetAge;
    if (age === 4) break;
  }
  return null;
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
