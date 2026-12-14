/**
 * 沙盘五种开局条件、七项可调初态、唯一初态结算（ResolvedOpeningState）、
 * 56 文明通用无城全资源可达性 BFS 与下游游牧能力注入契约（NomadModelProvider）。
 * 纯领域模块：零 React、零 features/、零静态 CORE 运行时依赖。
 */
import { civByEn, type Core } from '../data';
import { ECO } from '../data/eco';
import { MAP_CATALOG } from '../data/mapCatalog';
import type { EcoData, EffectRow, Res, Stock } from './buildSim';
import { hasUniqueMayanTree } from './buildSimCivRules';
import { simScope, techAtomicOk } from './buildSimCoverage';
import { applyEffects, baseMods, RES_START, type Mods } from './buildSimEffects';
import { civMechanism, mechanismRowAllowed, mechanismTeamRowAllowed, rowApplication } from './buildSimMechanisms';
import { computeDeduplicatedPostTcGrant, partitionAge1RowsForZeroTc } from './buildSimOpening';
import { constructionTownCenterBuildTime } from './buildTimeFacts';
import { alignAggregatedFactor, civDiscountFactors } from './costPolicy';
import { TC_BY_AGE } from './gameIds';
import { resolveStartingScoutUnitId } from './mapModel';
import type { Trees } from './types';
import { applyAggregatedResource } from './unitCost';
import { NOMAD_1V1_MODEL_PROVIDER } from './nomadTrial';
import {
  cloneInitialSetupConfig,
  DEFAULT_INITIAL_SETUP_CONFIG,
  getNomadModelProvider,
  listOverriddenFields,
  registerNomadModelProvider,
  STANDARD_BASE_STOCK,
  START_PRESET_META_BY_ID,
  type DeferredFirstTcEffects,
  type InitialSetupConfig,
  type OpeningPlayability,
  type ResolvedOpeningState,
  type StartConditionPresetId,
  type ZeroTcCampStep,
  type ZeroTcFeasibilityCheck,
} from './sandboxStartTypes';

registerNomadModelProvider(NOMAD_1V1_MODEL_PROVIDER);

export * from './sandboxStartTypes';

const RES_LIST: readonly Res[] = ['food', 'wood', 'gold', 'stone'];
const RES_NAME: Record<Res, 'Food' | 'Wood' | 'Gold' | 'Stone'> = { food: 'Food', wood: 'Wood', gold: 'Gold', stone: 'Stone' };
const RES_OF: Record<string, Res> = { Food: 'food', Wood: 'wood', Gold: 'gold', Stone: 'stone' };
const RES_ZH: Record<Res, string> = { food: '食物', wood: '木材', gold: '黄金', stone: '石料' };
const zeroStock = (): Stock => ({ food: 0, wood: 0, gold: 0, stone: 0 });
const cloneStock = (s: Readonly<Stock>): Stock => ({ food: s.food, wood: s.wood, gold: s.gold, stone: s.stone });

function filterAge1TimelineRows(eco: EcoData, civ: string, scope: ReturnType<typeof simScope>): EffectRow[] {
  const uniqueMayanTree = hasUniqueMayanTree(eco);
  const uniqueMayanTeam = (eco.civEco.Mayans ?? []).filter((row) => row.source === 'team').length === 1;
  return (eco.civEco[civ] ?? []).filter(
    (r) =>
      r.age === 1 &&
      r.source !== 'team' &&
      mechanismRowAllowed(r, scope, uniqueMayanTree) &&
      mechanismTeamRowAllowed(r, scope, uniqueMayanTeam) &&
      techAtomicOk(r, scope),
  );
}

function calcDarkBuildingCost(eco: EcoData, civ: string, m: Mods, buildingId: number, scope: ReturnType<typeof simScope>): Stock {
  const mechanism = civMechanism(civ);
  const rawCost = mechanism.buildingCost?.(scope, buildingId) ?? eco.buildings[buildingId]?.cost ?? {};
  const out = zeroStock();
  for (const [k, v] of Object.entries(rawCost)) {
    const r = RES_OF[k];
    if (r) out[r] = v ?? 0;
  }
  const add = m.costAdd['unit:' + buildingId];
  const mul = m.costMul['unit:' + buildingId];
  const buildingWood = m.buildingWoodCost[eco.buildings[buildingId]?.class ?? -1];
  const mayanWall = m.mayanWallCost[eco.buildings[buildingId]?.class ?? -1];
  const multiply = Boolean(mul || buildingWood !== undefined || mayanWall !== undefined);
  for (const r of RES_LIST) {
    let factor: number | undefined;
    if (multiply) {
      if (r === 'wood' && buildingWood !== undefined) {
        const raw = (mul?.all ?? 1) * (mul?.[r] ?? 1);
        factor = Math.round(raw * buildingWood * 1e6) / 1e6;
      } else {
        factor = (mul?.all ?? 1) * (mul?.[r] ?? 1) * (mayanWall ?? 1);
      }
    }
    const decision = civDiscountFactors(buildingId, civ, 1)?.[RES_NAME[r]];
    if (decision && factor !== undefined && !(decision.factor === 1 && decision.accumulated === 1)) {
      factor = alignAggregatedFactor(factor, decision);
    }
    const extra = add?.[r];
    out[r] = applyAggregatedResource(out[r], { ...(extra !== undefined ? { add: extra } : {}), ...(factor !== undefined ? { factor } : {}) }, false);
  }
  return out;
}

function deriveCivDarkState(civ: string, tcCount: 0 | 1, eco: EcoData) {
  const scope = simScope(eco, [], civ);
  const mechanism = civMechanism(civ);
  const builderMultiplier = mechanism.builderMultiplier?.(scope) ?? 1;
  const rows = filterAge1TimelineRows(eco, civ, scope);
  const m = baseMods();
  const applyRowList = (targetMods: Mods, list: readonly EffectRow[]) => {
    for (const r of list) {
      if (!mechanism.deferAgeTechs?.includes(r.tech ?? -1)) {
        applyEffects(targetMods, r.effects.filter((e) => e.kind !== 'freeTech'), rowApplication(civ, r, scope, 'timeline', () => true));
      }
    }
  };

  let deferredOnFirstTc: DeferredFirstTcEffects = {
    bonusVillagers: [],
    resourceGrant: zeroStock(),
    bonusBuildings: [],
    deferredTechIds: [],
  };

  const zeroPartition = partitionAge1RowsForZeroTc(rows, builderMultiplier);
  if (tcCount === 0) {
    applyRowList(m, zeroPartition.immediateRows);
  } else {
    applyRowList(m, rows);
  }

  const activeRows = tcCount === 0 ? zeroPartition.immediateRows : rows;
  const startRes = new Set<Res>(
    activeRows.flatMap((r) => r.effects.filter((e) => e.kind === 'res' && e.res !== undefined && RES_START[e.res]).map((e) => RES_START[e.res!]!)),
  );
  for (const r of RES_LIST) if (!startRes.has(r)) m.start[r] += m.grant[r];
  m.grant = zeroStock();

  // 首城有效造价与基础工期一律取 0-TC 立即行（经成对逆乘子门控，全 56 文明均为 275W/100S 与 150s）
  const mZero = tcCount === 0 ? m : baseMods();
  if (tcCount !== 0) applyRowList(mZero, zeroPartition.immediateRows);
  const firstTcEffectiveCost = calcDarkBuildingCost(eco, civ, mZero, TC_BY_AGE[0]!, scope);
  const baseTcTime = constructionTownCenterBuildTime() ?? 150;
  const firstTcBaseBuildTimeSec = Math.round(baseTcTime * (mZero.timeMul['unit:621'] ?? mZero.timeMul['unit:109'] ?? 1) * 10) / 10;

  const fullStartVils = mechanism.startingVillagers?.(scope) ?? 3;
  const fullStartBuildings = [...(mechanism.startingBuildings?.(scope) ?? [])];
  const tcPopulationPerTc = mechanism.townCenterPopulation?.(scope) ?? 5;
  const noHouses = 5 + m.popBonus >= 200;

  let villagers = fullStartVils;
  let startingBuildings = fullStartBuildings;

  if (tcCount === 0) {
    const defTechSet = new Set(zeroPartition.deferredTechIds);
    const bonusVillagers: { tech: number; count: number }[] = [];
    if (defTechSet.has(302) && fullStartVils > 3) {
      bonusVillagers.push({ tech: 302, count: fullStartVils - 3 });
      villagers = 3;
    } else if (defTechSet.has(554) && fullStartVils > 3) {
      bonusVillagers.push({ tech: 554, count: fullStartVils - 3 });
      villagers = 3;
    }
    const bonusBuildings: number[] = [];
    if (defTechSet.has(925) && fullStartBuildings.includes(1808)) {
      bonusBuildings.push(1808);
      startingBuildings = fullStartBuildings.filter((b) => b !== 1808);
    }
    const mAfter = baseMods();
    mAfter.start = cloneStock(m.start);
    const prevStart = cloneStock(m.start);
    if (zeroPartition.deferredPairedEffects.length) applyEffects(mAfter, [...zeroPartition.deferredPairedEffects]);
    applyRowList(mAfter, zeroPartition.deferredRows);
    const resourceGrant = computeDeduplicatedPostTcGrant(mAfter.start, prevStart, mAfter.grant);
    deferredOnFirstTc = {
      bonusVillagers,
      resourceGrant,
      bonusBuildings,
      deferredTechIds: zeroPartition.deferredTechIds,
    };
  }

  return {
    mods: m,
    civStockDeltas: {
      food: m.start.food - STANDARD_BASE_STOCK.food,
      wood: m.start.wood - STANDARD_BASE_STOCK.wood,
      gold: m.start.gold - STANDARD_BASE_STOCK.gold,
      stone: m.start.stone - STANDARD_BASE_STOCK.stone,
    },
    villagers,
    startingBuildings,
    tcPopulationPerTc,
    popBonus: m.popBonus,
    noHouses,
    firstTcEffectiveCost,
    firstTcBaseBuildTimeSec,
    deferredOnFirstTc,
    scope,
  };
}

function stockForPreset(preset: StartConditionPresetId, civDeltas: Readonly<Stock>, firstTcCost: Readonly<Stock>): { stock: Stock; nomadSupply: Stock } {
  const meta = START_PRESET_META_BY_ID[preset];
  if (preset === 'zero') {
    return { stock: zeroStock(), nomadSupply: zeroStock() };
  }
  if (preset === 'nomad') {
    return {
      stock: {
        food: Math.max(0, STANDARD_BASE_STOCK.food + civDeltas.food + firstTcCost.food),
        wood: Math.max(0, STANDARD_BASE_STOCK.wood + civDeltas.wood + firstTcCost.wood),
        gold: Math.max(0, STANDARD_BASE_STOCK.gold + civDeltas.gold + firstTcCost.gold),
        stone: Math.max(0, STANDARD_BASE_STOCK.stone + civDeltas.stone + firstTcCost.stone),
      },
      nomadSupply: cloneStock(firstTcCost),
    };
  }
  return {
    stock: {
      food: Math.max(0, meta.baseStock.food + civDeltas.food),
      wood: Math.max(0, meta.baseStock.wood + civDeltas.wood),
      gold: Math.max(0, meta.baseStock.gold + civDeltas.gold),
      stone: Math.max(0, meta.baseStock.stone + civDeltas.stone),
    },
    nomadSupply: zeroStock(),
  };
}

function mapNameFor(mapId: string): string {
  return MAP_CATALOG.maps.find((m) => m.id === mapId)?.name ?? mapId;
}

export function resolveOpeningState(input: {
  readonly config?: InitialSetupConfig | null;
  readonly civ: string;
  readonly effectiveMapId: string | null;
  readonly core?: Pick<Core, 'unitById'>;
  readonly eco?: EcoData;
  readonly tier?: 'min' | 'typical' | 'max';
}): ResolvedOpeningState {
  const eco = input.eco ?? (ECO as unknown as EcoData);
  const tier = input.tier ?? 'typical';
  const config = input.config ? cloneInitialSetupConfig(input.config) : DEFAULT_INITIAL_SETUP_CONFIG;
  const meta = START_PRESET_META_BY_ID[config.preset];
  const civ = input.civ === 'Generic' || civByEn(input.civ) ? input.civ : 'Generic';
  const effectiveMapId = input.effectiveMapId;

  const baseDark = deriveCivDarkState(civ, meta.baseTownCenterCount, eco);
  const baseStockPack = stockForPreset(config.preset, baseDark.civStockDeltas, baseDark.firstTcEffectiveCost);
  const scoutUnitId = input.core ? resolveStartingScoutUnitId(civ, input.core) : 448;
  const baselineScouts = meta.baseScouts > 0 && scoutUnitId === null ? 0 : meta.baseScouts;
  const civBaseline = {
    townCenterCount: meta.baseTownCenterCount,
    scouts: baselineScouts,
    villagers: baseDark.villagers,
    stock: baseStockPack.stock,
  };

  const ov = config.overrides;
  const townCenterCount: 0 | 1 = ov.townCenterCount ?? civBaseline.townCenterCount;
  const effectiveDark = townCenterCount === meta.baseTownCenterCount ? baseDark : deriveCivDarkState(civ, townCenterCount, eco);
  const effectiveStockPack = stockForPreset(config.preset, effectiveDark.civStockDeltas, effectiveDark.firstTcEffectiveCost);

  const villagers = ov.villagers ?? effectiveDark.villagers;
  const scouts = ov.scouts ?? civBaseline.scouts;
  const stock: Stock = {
    food: ov.food ?? effectiveStockPack.stock.food,
    wood: ov.wood ?? effectiveStockPack.stock.wood,
    gold: ov.gold ?? effectiveStockPack.stock.gold,
    stone: ov.stone ?? effectiveStockPack.stock.stone,
  };

  const overriddenFields = listOverriddenFields(ov);
  const isCustomized = overriddenFields.length > 0;
  const displayTitleZh = isCustomized ? `自定义开局 · 基于${meta.labelZh}` : meta.labelZh;
  const popUsed = villagers + scouts;
  const popCap = Math.min(200, townCenterCount * effectiveDark.tcPopulationPerTc + effectiveDark.popBonus);
  const overPop = popUsed > popCap && !effectiveDark.noHouses;

  const nomadSupplyIncluded: Stock =
    config.preset === 'nomad'
      ? {
          food: ov.food !== undefined ? 0 : effectiveStockPack.nomadSupply.food,
          wood: ov.wood !== undefined ? 0 : effectiveStockPack.nomadSupply.wood,
          gold: ov.gold !== undefined ? 0 : effectiveStockPack.nomadSupply.gold,
          stone: ov.stone !== undefined ? 0 : effectiveStockPack.nomadSupply.stone,
        }
      : zeroStock();

  const baseResolved: Omit<ResolvedOpeningState, 'playability'> = {
    config,
    civ,
    effectiveMapId,
    isCustomized,
    overriddenFields,
    displayTitleZh,
    presetBaseStock: meta.baseStock,
    civBaseline,
    townCenterCount,
    villagers,
    scouts,
    scoutUnitId,
    startingBuildings: effectiveDark.startingBuildings,
    stock,
    popUsed,
    popCap,
    overPop,
    noHouses: effectiveDark.noHouses,
    tcPopulationPerTc: effectiveDark.tcPopulationPerTc,
    firstTcEffectiveCost: effectiveDark.firstTcEffectiveCost,
    firstTcBaseBuildTimeSec: effectiveDark.firstTcBaseBuildTimeSec,
    nomadSupplyIncluded,
    deferredOnFirstTc: effectiveDark.deferredOnFirstTc,
    nonMineStartingDelta: {
      gold: stock.gold - STANDARD_BASE_STOCK.gold,
      stone: stock.stone - STANDARD_BASE_STOCK.stone,
    },
  };

  const evaluateNomadPlayability = (): OpeningPlayability => {
    const provider = getNomadModelProvider();
    if (!provider) {
      return {
        kind: 'restricted_nomad',
        reasonZh: '已保留标准游牧 1v1 和起始库存。散民汇合与首城建造尚未开放。',
        canViewMap: true,
        canRecoverGenericStandard: true,
      };
    }
    const probeOpening: ResolvedOpeningState = {
      ...baseResolved,
      playability: { kind: 'playable', mode: 'nomad_first_vil_trial' },
    };
    const trialRes = provider.resolveNomadTrial({ civ, opening: probeOpening, tier, eco });
    if (trialRes.supported) {
      return { kind: 'playable', mode: 'nomad_first_vil_trial' };
    }
    if (trialRes.failureCode === 'release_gated') {
      return {
        kind: 'restricted_nomad',
        reasonZh: trialRes.reasonZh,
        canViewMap: true,
        canRecoverGenericStandard: true,
      };
    }
    return {
      kind: 'missing_evidence',
      missingItemsZh: [trialRes.reasonZh],
      canManualStockFill: trialRes.canManualStockFill,
      ...(trialRes.failureCode ? { failureCode: trialRes.failureCode } : {}),
      ...(trialRes.headlineZh ? { headlineZh: trialRes.headlineZh } : {}),
      canViewFranksExample: trialRes.failureCode === 'unverified_civ_rule',
    };
  };

  let playability: OpeningPlayability;
  if (effectiveMapId === 'nomad') {
    const violatesNomad = config.preset !== 'nomad' || townCenterCount !== 0 || villagers !== 3 || scouts !== 0;
    if (violatesNomad) {
      playability = {
        kind: 'map_conflict',
        conflictKind: 'nomad_requires_3v_0s_0tc',
        mapId: 'nomad',
        mapNameZh: mapNameFor('nomad'),
        reasonZh: `标准游牧需要 3 名散民、0 斥候、无城镇中心。当前有 ${villagers} 名村民、${scouts} 名斥候和 ${townCenterCount} 座城镇中心。`,
        canConvertToGenericKeepingOverrides: true,
      };
    } else {
      playability = evaluateNomadPlayability();
    }
  } else if (effectiveMapId !== null && (config.preset === 'nomad' || townCenterCount === 0)) {
    playability = {
      kind: 'map_conflict',
      conflictKind: 'map_requires_tc',
      mapId: effectiveMapId,
      mapNameZh: mapNameFor(effectiveMapId),
      reasonZh: '这张图需要已有城镇中心。可换通用地图继续用无城起点。',
      canConvertToGenericKeepingOverrides: true,
    };
  } else if (config.preset === 'nomad') {
    playability = evaluateNomadPlayability();
  } else {
    playability = { kind: 'playable', mode: townCenterCount === 0 ? 'generic_zero_tc_full' : 'standard_full' };
  }

  return {
    ...baseResolved,
    playability,
  };
}

interface CampCandidateDef {
  readonly buildingId: number;
  readonly unlocks: readonly ('food' | 'wood' | 'stone')[];
  readonly defaultGather: 'wood' | 'stone' | 'berries' | 'hunt';
}

const DARK_DROPOFF_CANDIDATES: readonly CampCandidateDef[] = [
  { buildingId: 562, unlocks: ['wood'], defaultGather: 'wood' },
  { buildingId: 584, unlocks: ['stone'], defaultGather: 'stone' },
  { buildingId: 1808, unlocks: ['wood', 'stone', 'food'], defaultGather: 'wood' },
  { buildingId: 2556, unlocks: ['wood', 'stone', 'food'], defaultGather: 'wood' },
  { buildingId: 68, unlocks: ['food'], defaultGather: 'berries' },
  { buildingId: 1734, unlocks: ['food'], defaultGather: 'berries' },
];

function darkDropoffIdsForCiv(civ: string, trees?: Trees): number[] {
  if (civ === 'Generic' || !trees || !Object.hasOwn(trees.t, civ)) return [562, 584, 68];
  const blocks = trees.t[civ] ?? [];
  const available = new Set<number>();
  for (const block of blocks) {
    if (Math.floor(block[1] / 2) + 1 === 1) available.add(block[0]);
  }
  const list = DARK_DROPOFF_CANDIDATES.filter((c) => available.has(c.buildingId)).map((c) => c.buildingId);
  return list.length > 0 ? list : [562, 584, 68];
}

/** 56 文明通用无城（tc = 0）全资源可达性三分支判定（立即可建首城 / 有限状态 BFS 先建交存营再建城 / 无合法动作）。 */
export function evaluateZeroTcOpening(
  opening: ResolvedOpeningState,
  civ: string,
  eco: EcoData = ECO as unknown as EcoData,
  trees?: Trees,
): ZeroTcFeasibilityCheck {
  const tcCost = opening.firstTcEffectiveCost;
  const s0 = opening.stock;

  if (s0.wood >= tcCost.wood && s0.stone >= tcCost.stone && s0.food >= tcCost.food && s0.gold >= tcCost.gold) {
    return {
      kind: 'build_tc_immediately',
      tcCost,
      buildersCount: Math.min(opening.villagers, 3),
    };
  }

  const dark = deriveCivDarkState(civ, 0, eco);
  const availIds = darkDropoffIdsForCiv(civ, trees);
  const camps: ZeroTcCampStep[] = availIds
    .map((bid) => {
      const def = DARK_DROPOFF_CANDIDATES.find((c) => c.buildingId === bid)!;
      const cost = calcDarkBuildingCost(eco, civ, dark.mods, bid, dark.scope);
      const gatherTaskAfterBuilt: ZeroTcCampStep['gatherTaskAfterBuilt'] =
        bid === 1808 && s0.wood >= tcCost.wood && s0.stone < tcCost.stone ? 'stone' : def.defaultGather;
      return { buildingId: bid, cost, unlocks: def.unlocks, gatherTaskAfterBuilt };
    });

  type Unl = { food: boolean; wood: boolean; stone: boolean };
  const canAfford = (st: Stock, unl: Unl, cost: Readonly<Stock>) =>
    (unl.food || st.food >= cost.food) &&
    (unl.wood || st.wood >= cost.wood) &&
    (unl.stone || st.stone >= cost.stone) &&
    st.gold >= cost.gold;

  const initUnl: Unl = { food: false, wood: false, stone: false };
  for (const bid of opening.startingBuildings) {
    const def = DARK_DROPOFF_CANDIDATES.find((c) => c.buildingId === bid);
    if (def) for (const u of def.unlocks) initUnl[u] = true;
  }

  interface BfsNode {
    stock: Stock;
    unl: Unl;
    seq: ZeroTcCampStep[];
    built: Set<number>;
  }
  const queue: BfsNode[] = [{ stock: cloneStock(s0), unl: initUnl, seq: [], built: new Set(opening.startingBuildings) }];
  const visited = new Set<string>();

  while (queue.length > 0) {
    const cur = queue.shift()!;
    if (cur.seq.length >= 3) continue;
    for (const camp of camps) {
      if (cur.built.has(camp.buildingId)) continue;
      if (!canAfford(cur.stock, cur.unl, camp.cost)) continue;
      const nextUnl: Unl = { ...cur.unl };
      let unlocksNew = false;
      for (const u of camp.unlocks) {
        if (!nextUnl[u]) {
          nextUnl[u] = true;
          unlocksNew = true;
        }
      }
      if (!unlocksNew) continue;
      const nextStock: Stock = {
        food: cur.unl.food ? cur.stock.food : cur.stock.food - camp.cost.food,
        wood: cur.unl.wood ? cur.stock.wood : cur.stock.wood - camp.cost.wood,
        gold: cur.stock.gold - camp.cost.gold,
        stone: cur.unl.stone ? cur.stock.stone : cur.stock.stone - camp.cost.stone,
      };
      const nextSeq = [...cur.seq, camp];
      if (canAfford(nextStock, nextUnl, tcCost)) {
        return { kind: 'build_dropoff_then_tc', tcCost, campSequence: nextSeq };
      }
      const key = `${Number(nextUnl.food)}${Number(nextUnl.wood)}${Number(nextUnl.stone)}:${nextStock.food},${nextStock.wood},${nextStock.stone}`;
      if (!visited.has(key)) {
        visited.add(key);
        const nextBuilt = new Set(cur.built);
        nextBuilt.add(camp.buildingId);
        queue.push({ stock: nextStock, unl: nextUnl, seq: nextSeq, built: nextBuilt });
      }
    }
  }

  const deficits: { res: Res; need: number; have: number; shortfall: number }[] = [];
  for (const r of RES_LIST) {
    if (tcCost[r] > s0[r]) deficits.push({ res: r, need: tcCost[r], have: s0[r], shortfall: tcCost[r] - s0[r] });
  }
  const muleCamp = camps.find((c) => c.buildingId === 1808);
  const canAdjustFood = Boolean(muleCamp && s0.food < muleCamp.cost.food);
  const canAdjustWood = deficits.some((d) => d.res === 'wood');
  const canAdjustStone = deficits.some((d) => d.res === 'stone');
  const deficitStr = deficits.map((d) => `${d.shortfall} ${RES_ZH[d.res]}`).join('、');
  const muleHint =
    muleCamp && s0.food < muleCamp.cost.food
      ? `；建造骡车需要 ${muleCamp.cost.wood} 木与 ${muleCamp.cost.food} 食物`
      : '';
  const reasonZh = `首城还差 ${deficitStr}，且当前库存无法建造任何可用交存建筑${muleHint}。`;

  return {
    kind: 'no_legal_action',
    deficits,
    reasonZh,
    canAdjustFood,
    canAdjustWood,
    canAdjustStone,
  };
}
