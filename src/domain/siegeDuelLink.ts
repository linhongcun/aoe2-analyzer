/** issue 2613：4 门控 2D 混编实战次级入口与防御建筑战斗科技交集（零 core.ts 静态边、零 features/duel 导入）。 */
import { DATA_SOURCES } from '../data/sources';
import { buildingAge, militaryTechAge, treeBlocks } from './availabilityAge';
import { BALLISTICS_TECH_ID } from './ballistics';
import { buildingSimTechs } from './buildingSim';
import { contactFighterError } from './contactValidate';
import { DAT } from './datEffects';
import { fighterFrom } from './duelFighter';
import { getGarrisonTechs, type GeneralGarrisonContext } from './garrisonGeneral';
import { encodeMixedDuel, mixedDataVersion } from './mixedDuelParams';
import { MIXED_RULE } from './mixedFight';
import { prereqChain } from './prereq';
import { parseSiegeCountInput, type SiegeResult, type SiegeTargetAge } from './siegeTypes';
import { SIM2D_DEFENSE_BUILDING_IDS } from './sim2d/buildingTypes';
import { civStatus, makeSimContext, simulate, type SimContext } from './simulator';
import type { Building, Effect, Tech, Trees, Unit } from './types';
import { unitAvailable } from './unitAvailability';

/** 与 src/features/duel/logic/mixedBuildings.ts 保持完全一致（由 56×9=504 组全量对账单测锁死防漂移）。 */
const EXCLUDED_BUILDING_TECH_IDS = new Set([8, 280, 54, 64, 380, 140, 63]);
const COMBAT_BUILDING_STATS = new Set<Effect['s']>([
  'hp', 'atk', 'ma', 'pa', 'rng', 'minr', 'rof', 'barm', 'bonus', 'gar', 'bdr', 'acc', 'ca',
]);

const DEFENSE_BUILDING_ID_SET: ReadonlySet<number> = new Set(SIM2D_DEFENSE_BUILDING_IDS);

/**
 * 纯领域三路并集建筑战斗科技 ID 列表（与 collectBuildingCombatTechs 同源）：
 * 来源 A: buildingSimTechs；来源 B: getGarrisonTechs；来源 C: DAT.techs eco a=22/24。
 */
export function collectDefenseBuildingCombatTechIds(
  simCtx: SimContext,
  gctx: GeneralGarrisonContext,
  b: Building,
  civ: string,
): number[] {
  if (!civ || !treeBlocks(gctx.trees, civ)) return [];
  const st = civStatus(gctx.trees, civ);
  const byId = new Map<number, Tech>();

  for (const item of buildingSimTechs(simCtx, b, civ)) {
    const tid = item.t.id;
    if (EXCLUDED_BUILDING_TECH_IDS.has(tid) || !st['t' + tid]) continue;
    const hasCombatStat = item.ef !== null && item.ef.some((e) => COMBAT_BUILDING_STATS.has(e.s));
    const isBal = tid === BALLISTICS_TECH_ID;
    const isSpecial = Boolean(item.scopeNote);
    if (!hasCombatStat && !isBal && !isSpecial) continue;
    byId.set(tid, item.t);
  }

  for (const t of getGarrisonTechs(gctx, b, { civ, age: 4, techs: [], rows: [] })) {
    if (EXCLUDED_BUILDING_TECH_IDS.has(t.id) || !st['t' + t.id]) continue;
    byId.set(t.id, t);
  }

  for (const data of Object.values(DAT.techs)) {
    if (EXCLUDED_BUILDING_TECH_IDS.has(data.id) || !st['t' + data.id]) continue;
    if (!data.eco.some((e) => (e.a === 22 || e.a === 24) && e.t?.includes(b.id))) continue;
    const t = gctx.core.techById[data.id];
    if (!t) continue;
    if (t.type === 'UniqueTech' && !t.civs.includes(civ)) continue;
    byId.set(t.id, t);
  }

  return [...byId.values()]
    .sort((a, bItem) => a.age - bItem.age || a.id - bItem.id)
    .map((t) => t.id);
}

export interface SiegeDuelLinkInput {
  readonly result: SiegeResult | null;
  readonly isCountInvalid: boolean;
  readonly unit: Unit;
  readonly building: Building;
  readonly count: number;
  readonly attackerCiv: string;
  readonly attackerAge: SiegeTargetAge;
  readonly attackerTechs: readonly number[];
  readonly defenderCiv: string;
  readonly defenderAge: SiegeTargetAge;
  readonly defenderArmorTechs: readonly number[];
  readonly gctx: GeneralGarrisonContext;
  readonly trees: Trees;
}

/**
 * 严格 4 门控构造 #/duel 2D 混编实战链接；任一门控不满足返回 null（不渲染、不产生死链）：
 * 1. 主算 verified === true、无坏数量错误位（跨 REPLACE 持久化）且数量严格在 1..40；
 * 2. 目标属于 9 座防御建筑清单、守方文明可建且守方时代 >= buildingAge；
 * 3. 攻守双文明均已选定且存在于科技树；
 * 4. 攻方为陆战单位（非舰船/船坞）、unitAvailable 通过且 contactFighterError 为 null。
 */
export function buildSiegeDuelHref(input: SiegeDuelLinkInput): string | null {
  const {
    result,
    isCountInvalid,
    unit,
    building,
    count,
    attackerCiv,
    attackerAge,
    attackerTechs,
    defenderCiv,
    defenderAge,
    defenderArmorTechs,
    gctx,
    trees,
  } = input;

  // 门控 1
  if (!result || !result.verified || isCountInvalid) return null;
  const parsedCount = parseSiegeCountInput(String(count));
  if (parsedCount === null) return null;

  // 门控 2
  if (!DEFENSE_BUILDING_ID_SET.has(building.id)) return null;
  if (!defenderCiv || !treeBlocks(trees, defenderCiv)) return null;
  if (!building.civs.includes(defenderCiv)) return null;
  if (buildingAge(building, defenderCiv, trees) > defenderAge) return null;

  // 门控 3
  if (!attackerCiv || !treeBlocks(trees, attackerCiv)) return null;

  // 门控 4
  if (unit.cls.includes(16) || unit.b === 45) return null;
  if (!unitAvailable({ core: gctx.core, trees }, attackerCiv, unit.id, attackerAge)) return null;

  const simCtx = makeSimContext([...gctx.core.techs], trees);
  const attackerStats = simulate(simCtx, unit, attackerCiv, attackerAge, new Set(attackerTechs), new Set());
  if (contactFighterError(fighterFrom(unit, attackerStats)) !== null) return null;

  // 守方科技与 collectDefenseBuildingCombatTechIds 取交集，再按时代与前置闭合裁剪（自动剔除女真 996 及缺前置孤立项）。
  const combatSet = new Set(collectDefenseBuildingCombatTechIds(simCtx, gctx, building, defenderCiv));
  const selectedSet = new Set(defenderArmorTechs);
  const defenderTechs: number[] = [];
  for (const tid of defenderArmorTechs) {
    if (!combatSet.has(tid)) continue;
    const t = gctx.core.techById[tid];
    if (!t) continue;
    if (militaryTechAge(defenderCiv, tid, t.age) > defenderAge) continue;
    const prereqsOk = prereqChain(t, gctx.core.techById).every((pre) => !combatSet.has(pre.id) || selectedSet.has(pre.id));
    if (!prereqsOk) continue;
    defenderTechs.push(tid);
  }
  const uniqueDefTechs = [...new Set(defenderTechs)].sort((a, b) => a - b).map(String);
  const uniqueAtkTechs = [...new Set(attackerTechs)].sort((a, b) => a - b).map(String);

  const query = encodeMixedDuel({
    rule: MIXED_RULE,
    data: mixedDataVersion(DATA_SOURCES),
    a: {
      civ: attackerCiv,
      age: String(attackerAge),
      techs: uniqueAtkTechs,
      rows: [{ uid: String(unit.id), qty: String(parsedCount) }],
    },
    b: {
      civ: defenderCiv,
      age: String(defenderAge),
      techs: uniqueDefTechs,
      rows: [],
      buildings: [{ bid: String(building.id), pos: 'front' }],
    },
  });
  return `/duel?${query}`;
}
