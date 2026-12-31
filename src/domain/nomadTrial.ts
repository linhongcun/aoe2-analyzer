/**
 * 标准游牧（Nomad）1v1 无城镇中心散民汇合至首名新训村民条件试算引擎与 NomadModelProvider 实现。
 * 严格承接唯一初态 ResolvedOpeningState、成对逆乘子门控与同源 SimCashflowEvent 账本。
 */
import { ECO } from '../data/eco';
import { lookupMapModelSync } from './mapSpatial';
import { resolveDarkAgeVillagerSpeed } from './blackForestTrial';
import type { EcoData, EffectRow, Stock } from './buildSim';
import { hasUniqueMayanTree } from './buildSimCivRules';
import { simScope, techAtomicOk } from './buildSimCoverage';
import { applyEffects, applyMod, baseMods, type Mods } from './buildSimEffects';
import { civMechanism, mechanismRowAllowed, mechanismTeamRowAllowed, resolveBuilderMultiplier, rowApplication } from './buildSimMechanisms';
import { createCashflowRecorder, partitionAge1RowsForZeroTc } from './buildSimOpening';
import { isGsEcoRow, TC_BY_AGE } from './gameIds';
import type { DistanceTier, MapPhysicalModel } from './mapModelTypes';
import { AGE_SHORT_ZH } from './ratings';
import { isNomadTrialPublicEnabled } from './sandboxMapCapability';
import type { NomadModelProvider, NomadTrialResolution, NomadTrialResult, ResolvedOpeningState } from './sandboxStartTypes';
import { applyAggregatedResource } from './unitCost';
import {
  NOMAD_TIER_LABELS,
  NOMAD_WALK_TIER_QUANTILE_KEY,
  type NomadFirstVillagerTrialResult,
  type NomadProviderFactoryOptions,
  type NomadTrialDeficit,
  type NomadTrialMilestone,
  type NomadTrialOutcomeStatus,
} from './nomadTrialTypes';

export * from './nomadTrialTypes';

const cloneStock = (s: Readonly<Stock>): Stock => ({ food: s.food, wood: s.wood, gold: s.gold, stone: s.stone });
const engineTickOf = (atSec: number): number => Math.max(0, Math.ceil(atSec / 0.1 - 1e-9));

/** 确定性百分秒格式化（约 分:秒.百分秒）；判定一律基于未舍入双精度，仅展示取整。 */
export function formatNomadClockSec(sec: number): string {
  const totalCs = Math.max(0, Math.round(sec * 100 + 1e-9));
  const mins = Math.floor(totalCs / 6000);
  const remCs = totalCs % 6000;
  const secs = Math.floor(remCs / 100);
  const cs = remCs % 100;
  return `约 ${mins}:${String(secs).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

function derivePostTcDarkMods(civ: string, eco: EcoData) {
  const scope = simScope(eco, [], civ);
  const mechanism = civMechanism(civ);
  const uniqueMayanTree = hasUniqueMayanTree(eco);
  const uniqueMayanTeam = (eco.civEco.Mayans ?? []).filter((row) => row.source === 'team').length === 1;
  const rows: EffectRow[] = (eco.civEco[civ] ?? []).filter(
    (r) =>
      r.age === 1 &&
      r.source !== 'team' &&
      !isGsEcoRow(r) &&
      mechanismRowAllowed(r, scope, uniqueMayanTree) &&
      mechanismTeamRowAllowed(r, scope, uniqueMayanTeam) &&
      techAtomicOk(r, scope),
  );
  const firstTcBuilderMult = resolveBuilderMultiplier(scope, rows, 1);
  const part = partitionAge1RowsForZeroTc(rows, firstTcBuilderMult);
  const m: Mods = baseMods();
  const applyList = (list: readonly EffectRow[]) => {
    for (const r of list) {
      if (!mechanism.deferAgeTechs?.includes(r.tech ?? -1)) {
        applyEffects(m, r.effects.filter((e) => e.kind !== 'freeTech'), rowApplication(civ, r, scope, 'timeline', () => true));
      }
    }
  };
  applyList(part.immediateRows);
  if (part.deferredPairedEffects.length) applyEffects(m, [...part.deferredPairedEffects]);
  applyList(part.deferredRows);

  const tcRate = m.tcRate[`unit:${TC_BY_AGE[0]!}`] ?? 1;
  const baseVilFood = eco.units[83]?.cost?.Food ?? eco.villager?.cost?.Food ?? 50;
  const vilMul = m.costMul.villager ?? m.costMul['unit:83'];
  const vilAdd = m.costAdd.villager ?? m.costAdd['unit:83'];
  const vilFactor = vilMul ? (vilMul.all ?? 1) * (vilMul.food ?? 1) : undefined;
  const vilFoodCost = applyAggregatedResource(
    baseVilFood,
    { ...(vilAdd?.food !== undefined ? { add: vilAdd.food } : {}), ...(vilFactor !== undefined ? { factor: vilFactor } : {}) },
    false,
  );
  const baseVilTime = eco.units[83]?.trainTime ?? eco.villager?.trainTime ?? 25;
  const vilTrainSec = (baseVilTime * (m.timeMul.villager ?? m.timeMul['unit:83'] ?? 1)) / tcRate;
  const baseLoomGold = eco.techs?.[22]?.cost?.Gold ?? 50;
  const loomMod = m.techCost[22];
  const loomGoldCost = Math.round(applyMod(applyMod(baseLoomGold, loomMod?.all), loomMod?.gold) * m.techCostAll);
  const baseLoomTime = eco.techs?.[22]?.researchTime ?? 25;
  const loomDurationSec = applyMod(baseLoomTime, m.techTime[22]) / tcRate;

  return { firstTcBuilderMult, tcRate, vilFoodCost, vilTrainSec, loomGoldCost, loomDurationSec, techRewardGold: m.techReward };
}

function hasAllFourStockOverrides(opening: ResolvedOpeningState): boolean {
  const ov = opening.config.overrides;
  return ov.food !== undefined && ov.wood !== undefined && ov.gold !== undefined && ov.stone !== undefined;
}

export function createNomadModelProvider(options: NomadProviderFactoryOptions = {}): NomadModelProvider {
  return {
    version: 1,
    resolveNomadTrial({ civ, opening, tier, eco }): NomadTrialResult {
      const enabled = options.publicEnabledOverride ?? isNomadTrialPublicEnabled();
      if (!enabled) {
        return {
          supported: false,
          failureCode: 'release_gated',
          reasonZh: '已保留标准游牧 1v1 和起始库存。散民汇合与首城建造尚未开放。',
          canManualStockFill: false,
        };
      }
      const model = options.modelOverride !== undefined ? options.modelOverride : (lookupMapModelSync('nomad', '1v1') ?? null);
      const walkTiles = model?.nomadProfile?.villagerSpreadTiles?.walkToTcMax?.[NOMAD_WALK_TIER_QUANTILE_KEY[tier]];
      if (typeof walkTiles !== 'number' || !Number.isFinite(walkTiles) || walkTiles <= 0) {
        return {
          supported: false,
          failureCode: 'missing_walk_path',
          headlineZh: '无法确认汇合路径',
          reasonZh: '无法确认三名散民都能到达落城点，暂不计算开工与出民时刻。',
          canManualStockFill: false,
        };
      }
      if (options.unverifiedRuleZh) {
        return {
          supported: false,
          failureCode: 'unverified_civ_rule',
          missingRuleZh: options.unverifiedRuleZh,
          headlineZh: `${options.unverifiedRuleZh}尚未核实`,
          reasonZh: `当前文明的${options.unverifiedRuleZh}缺少依据，暂无可用时刻。`,
          canManualStockFill: false,
        };
      }
      const vilSpeed = resolveDarkAgeVillagerSpeed(civ, eco);
      const postTc = derivePostTcDarkMods(civ, eco);
      const tcCost = opening.firstTcEffectiveCost;
      const rulesOk =
        Number.isFinite(vilSpeed) && vilSpeed > 0 &&
        Number.isFinite(opening.firstTcBaseBuildTimeSec) && opening.firstTcBaseBuildTimeSec > 0 &&
        Number.isFinite(postTc.firstTcBuilderMult) && postTc.firstTcBuilderMult > 0 &&
        Number.isFinite(tcCost.wood) && tcCost.wood >= 0 &&
        Number.isFinite(tcCost.stone) && tcCost.stone >= 0 &&
        Number.isFinite(postTc.vilFoodCost) && postTc.vilFoodCost > 0 &&
        Number.isFinite(postTc.vilTrainSec) && postTc.vilTrainSec > 0;
      if (!rulesOk) {
        return {
          supported: false,
          failureCode: 'unverified_civ_rule',
          missingRuleZh: '首城建造或产民规则',
          headlineZh: '首城建造或产民规则尚未核实',
          reasonZh: '当前文明的首城建造或产民规则缺少依据，暂无可用时刻。',
          canManualStockFill: false,
        };
      }
      const supplyVerified = options.supplyVerifiedOverride ?? true;
      if (!supplyVerified && !hasAllFourStockOverrides(opening)) {
        return {
          supported: false,
          failureCode: 'unverified_supply',
          headlineZh: '首城补给尚未核实',
          reasonZh: '可以手填扣费前的四项最终库存。手填后不再加补给。',
          canManualStockFill: true,
        };
      }
      const arrivalSec = walkTiles / vilSpeed;
      const resolution: NomadTrialResolution = {
        supported: true,
        walkToTcMaxTiles: walkTiles,
        supplyVerified,
        supplyBasisZh: `按 DE 188329 黑暗时代首城有效造价（${tcCost.wood} 木、${tcCost.stone} 石）单次补给，开工落基时仅扣费一次。`,
        arrivalEvents: [0, 1, 2].map((villagerIndex) => ({ atSec: arrivalSec, villagerIndex, walkTiles })),
      };
      return resolution;
    },
  };
}

export const NOMAD_1V1_MODEL_PROVIDER: NomadModelProvider = createNomadModelProvider();

function buildReplayReference(model: MapPhysicalModel | null): NomadFirstVillagerTrialResult['replayReference'] {
  const np = model?.nomadProfile;
  if (!np) return null;
  return {
    sampleMatchCount: np.sampleMatchCount,
    observationCount: np.observedCount,
    tcDropFoundationSec: { p10: np.tcDropFoundationSec.p10, p50: np.tcDropFoundationSec.p50, p90: np.tcDropFoundationSec.p90 },
    tcFirstVillagerQueueSec: { p10: np.tcFirstVillagerQueueSec.p10, p50: np.tcFirstVillagerQueueSec.p50, p90: np.tcFirstVillagerQueueSec.p90 },
    upperBoundCaveatZh: '首次入列只能给出投产时间上界，不能据此推算工期或出民时刻。',
  };
}

function formatStockDeltaZh(s: Readonly<Stock>, sign: '-' | '+'): string {
  const parts: string[] = [];
  if (s.food > 0) parts.push(`${sign}${Math.round(s.food)} 食`);
  if (s.wood > 0) parts.push(`${sign}${Math.round(s.wood)} 木`);
  if (s.gold > 0) parts.push(`${sign}${Math.round(s.gold)} 金`);
  if (s.stone > 0) parts.push(`${sign}${Math.round(s.stone)} 石`);
  return parts.join('、');
}

export function runNomadFirstVillagerTrial(input: {
  readonly civ: string;
  readonly opening: ResolvedOpeningState;
  readonly tier: DistanceTier;
  readonly loom: 'none' | 'dark' | 'feudal';
  readonly targetAge?: 2 | 3 | 4;
  readonly eco?: EcoData;
  readonly modelOverride?: MapPhysicalModel | null;
  readonly providerOverride?: NomadModelProvider;
}): NomadFirstVillagerTrialResult {
  const eco = input.eco ?? (ECO as unknown as EcoData);
  const { opening, tier } = input;
  const civ = opening.civ;
  const targetAge = input.targetAge ?? 3;
  const preservedGoalNoteZh = `本次只算到首名新训村民。${AGE_SHORT_ZH[targetAge] ?? '城堡'}时代与持续生产目标保留在草稿中。`;
  const model = input.modelOverride !== undefined ? input.modelOverride : (lookupMapModelSync('nomad', '1v1') ?? null);
  const replayReference = buildReplayReference(model);
  const tcCost = cloneStock(opening.firstTcEffectiveCost);
  const startStock = cloneStock(opening.stock);

  const makeOutcome = (
    status: NomadTrialOutcomeStatus,
    patch: Partial<NomadFirstVillagerTrialResult> = {},
  ): NomadFirstVillagerTrialResult => ({
    kind: 'nomad_first_vil_trial',
    status,
    civ,
    tier,
    walkToTcMaxTiles: null,
    villagerSpeedTilesPerSec: null,
    opening,
    tcCost,
    tcBuildDurationSec: null,
    loomTiming: input.loom,
    loomExecuted: false,
    loomSkippedReasonZh: null,
    tcDropAtSec: null,
    tcCompleteAtSec: null,
    loomCompleteAtSec: null,
    firstVilQueueAtSec: null,
    firstVilCompleteAtSec: null,
    startVillagers: opening.villagers,
    postTcVillagers: opening.villagers,
    endVillagers: opening.villagers,
    startStock,
    afterTcDropStock: null,
    endStock: cloneStock(startStock),
    milestones: [],
    cashflowEvents: [],
    deficits: [],
    blockedReason: null,
    replayReference,
    preservedGoalNoteZh,
    ...patch,
  });

  if (opening.config.preset !== 'nomad' || opening.townCenterCount !== 0 || opening.villagers !== 3 || opening.scouts !== 0) {
    return makeOutcome('blocked', {
      blockedReason: {
        failureCode: 'map_conflict',
        headlineZh: '开局条件与地图不符',
        detailZh: `标准游牧需要 3 名散民、0 斥候、无城镇中心。当前有 ${opening.villagers} 名村民、${opening.scouts} 名斥候和 ${opening.townCenterCount} 座城镇中心。`,
        canManualStockFill: false,
        canViewFranksExample: false,
      },
    });
  }

  const provider =
    input.providerOverride ??
    (input.modelOverride !== undefined ? createNomadModelProvider({ modelOverride: input.modelOverride }) : NOMAD_1V1_MODEL_PROVIDER);
  const resolvedTrial = provider.resolveNomadTrial({ civ, opening, tier, eco });
  if (!resolvedTrial.supported) {
    const code = resolvedTrial.failureCode ?? 'release_gated';
    return makeOutcome('blocked', {
      blockedReason: {
        failureCode: code,
        headlineZh: resolvedTrial.headlineZh ?? (code === 'release_gated' ? '游牧暂不能推演' : '无法进行游牧试算'),
        detailZh: resolvedTrial.reasonZh,
        canManualStockFill: resolvedTrial.canManualStockFill,
        canViewFranksExample: code === 'unverified_civ_rule',
      },
    });
  }

  const walkTiles = resolvedTrial.walkToTcMaxTiles;
  const vilSpeed = resolveDarkAgeVillagerSpeed(civ, eco);
  const postTc = derivePostTcDarkMods(civ, eco);
  const tcBuildDurationSec = ((opening.firstTcBaseBuildTimeSec * 3) / 5) / postTc.firstTcBuilderMult;

  const stock = cloneStock(startStock);
  let villagers = opening.villagers;
  let popUsed = opening.villagers + opening.scouts;
  let popCap = opening.noHouses ? 200 : 0;
  const cashflow = createCashflowRecorder(stock, { used: popUsed, cap: popCap });
  const milestones: NomadTrialMilestone[] = [
    {
      kind: 'converge_start',
      atSec: 0,
      engineTick: 0,
      labelZh: '开始汇合',
      detailZh: `3 名散民向同一落城点移动（${NOMAD_TIER_LABELS[tier]} ${walkTiles.toFixed(2)} 格，期间不采集）`,
      cashflowSeq: null,
      afterStock: cloneStock(stock),
      popUsed,
      popCap,
    },
  ];

  const dropDeficits: NomadTrialDeficit[] = [];
  if (stock.wood < tcCost.wood) dropDeficits.push({ res: 'wood', need: tcCost.wood, have: stock.wood, shortfall: tcCost.wood - stock.wood });
  if (stock.stone < tcCost.stone) dropDeficits.push({ res: 'stone', need: tcCost.stone, have: stock.stone, shortfall: tcCost.stone - stock.stone });
  if (dropDeficits.length > 0) {
    return makeOutcome('cannot_drop_tc', {
      walkToTcMaxTiles: walkTiles,
      villagerSpeedTilesPerSec: vilSpeed,
      tcBuildDurationSec,
      milestones,
      cashflowEvents: cashflow.events(),
      deficits: dropDeficits,
    });
  }

  // tDrop：三人到齐且足额，单次扣费落基
  const tDrop = walkTiles / vilSpeed;
  const beforeDrop = cloneStock(stock);
  stock.food -= tcCost.food;
  stock.wood -= tcCost.wood;
  stock.gold -= tcCost.gold;
  stock.stone -= tcCost.stone;
  cashflow.recordSpend(tDrop, null, 'build_foundation', beforeDrop, tcCost, {
    entityKind: 'building',
    entityId: 109,
    count: 1,
    labelZh: '到齐，首城开工',
  });
  const afterTcDropStock = cloneStock(stock);
  const effectiveSingleTcBuildSec = Math.round((opening.firstTcBaseBuildTimeSec / postTc.firstTcBuilderMult) * 10) / 10;
  milestones.push({
    kind: 'tc_foundation',
    atSec: tDrop,
    engineTick: engineTickOf(tDrop),
    labelZh: '到齐，首城开工',
    detailZh: `3 人同建（单人 ${effectiveSingleTcBuildSec} 秒、3 人 ${tcBuildDurationSec.toFixed(1)} 秒），一次扣除 ${formatStockDeltaZh(tcCost, '-')}`,
    cashflowSeq: cashflow.events().at(-1)?.seq ?? null,
    afterStock: cloneStock(stock),
    popUsed,
    popCap,
  });

  // tTcDone：首城完工登记一次，释放人口上限与延迟效果
  const tTcDone = tDrop + tcBuildDurationSec;
  popCap = Math.min(200, opening.noHouses ? 200 : opening.tcPopulationPerTc + (opening.popCap > 0 ? opening.popCap : 0));
  cashflow.recordMarker(tTcDone, null, 'first_tc_complete', stock, {
    entityKind: 'building',
    entityId: 109,
    count: 1,
    labelZh: '首座城镇中心建成',
  });
  milestones.push({
    kind: 'tc_complete',
    atSec: tTcDone,
    engineTick: engineTickOf(tTcDone),
    labelZh: '首座城镇中心建成',
    detailZh: `提供 ${opening.noHouses ? 200 : opening.tcPopulationPerTc} 人口上限，可开始排产或研发`,
    cashflowSeq: cashflow.events().at(-1)?.seq ?? null,
    afterStock: cloneStock(stock),
    popUsed,
    popCap,
  });

  const grant = opening.deferredOnFirstTc.resourceGrant;
  if (grant.food > 0 || grant.wood > 0 || grant.gold > 0 || grant.stone > 0) {
    const beforeGrant = cloneStock(stock);
    stock.food += grant.food;
    stock.wood += grant.wood;
    stock.gold += grant.gold;
    stock.stone += grant.stone;
    cashflow.recordGain(tTcDone, null, 'post_tc_grant', beforeGrant, grant, { entityKind: 'resource', labelZh: '首城建成文明赠资' });
    milestones.push({
      kind: 'post_tc_grant',
      atSec: tTcDone,
      engineTick: engineTickOf(tTcDone),
      labelZh: '文明赠资到账',
      detailZh: `首城完工一次性到账 ${formatStockDeltaZh(grant, '+')}`,
      cashflowSeq: cashflow.events().at(-1)?.seq ?? null,
      afterStock: cloneStock(stock),
      popUsed,
      popCap,
    });
  }

  for (const bv of opening.deferredOnFirstTc.bonusVillagers) {
    if (bv.count <= 0) continue;
    villagers += bv.count;
    popUsed += bv.count;
    milestones.push({
      kind: 'post_tc_bonus_villagers',
      atSec: tTcDone,
      engineTick: engineTickOf(tTcDone),
      labelZh: `文明赠民 +${bv.count}`,
      detailZh: `首城完工后一次性获得 ${bv.count} 名赠送村民（不参与此前施工）`,
      cashflowSeq: null,
      afterStock: cloneStock(stock),
      popUsed,
      popCap,
    });
  }

  for (const bid of opening.deferredOnFirstTc.bonusBuildings) {
    milestones.push({
      kind: 'post_tc_bonus_building',
      atSec: tTcDone,
      engineTick: engineTickOf(tTcDone),
      labelZh: bid === 1808 ? '赠骡车 ×1' : `赠建筑 ${bid} ×1`,
      detailZh: bid === 1808 ? '首城完工后一次性获得 1 辆免费骡车（0 人口）' : `首城完工后一次性获得建筑 ${bid}`,
      cashflowSeq: null,
      afterStock: cloneStock(stock),
      popUsed,
      popCap,
    });
  }

  const postTcVillagers = villagers;
  let tQueueCheck = tTcDone;
  let loomExecuted = false;
  let loomCompleteAtSec: number | null = null;
  let loomSkippedReasonZh: string | null = null;

  if (input.loom === 'dark') {
    const loomCost: Stock = { food: 0, wood: 0, gold: postTc.loomGoldCost, stone: 0 };
    if (stock.gold >= loomCost.gold) {
      const beforeLoom = cloneStock(stock);
      stock.gold -= loomCost.gold;
      cashflow.recordSpend(tTcDone, null, 'research_start', beforeLoom, loomCost, {
        entityKind: 'tech',
        entityId: 22,
        count: 1,
        labelZh: '研究织布机',
      });
      milestones.push({
        kind: 'loom_start',
        atSec: tTcDone,
        engineTick: engineTickOf(tTcDone),
        labelZh: '研究织布机',
        detailZh: `扣除 ${loomCost.gold} 金，占用城镇中心队列 ${postTc.loomDurationSec.toFixed(1)} 秒`,
        cashflowSeq: cashflow.events().at(-1)?.seq ?? null,
        afterStock: cloneStock(stock),
        popUsed,
        popCap,
      });
      const tLoomDone = tTcDone + postTc.loomDurationSec;
      loomExecuted = true;
      loomCompleteAtSec = tLoomDone;
      if (postTc.techRewardGold > 0) {
        const beforeReward = cloneStock(stock);
        stock.gold += postTc.techRewardGold;
        cashflow.recordGain(
          tLoomDone,
          null,
          'tech_reward',
          beforeReward,
          { food: 0, wood: 0, gold: postTc.techRewardGold, stone: 0 },
          { entityKind: 'resource', labelZh: '西班牙科技返金' },
        );
      }
      milestones.push({
        kind: 'loom_complete',
        atSec: tLoomDone,
        engineTick: engineTickOf(tLoomDone),
        labelZh: '织布机完成',
        detailZh: postTc.techRewardGold > 0 ? `完成织布机研究，西班牙科技返金 +${postTc.techRewardGold} 金` : '完成织布机研究，立即检查首民入列',
        cashflowSeq: postTc.techRewardGold > 0 ? (cashflow.events().at(-1)?.seq ?? null) : null,
        afterStock: cloneStock(stock),
        popUsed,
        popCap,
      });
      tQueueCheck = tLoomDone;
    } else {
      loomSkippedReasonZh = `当前黄金不足 ${loomCost.gold}，已跳过织布机直接检查首民入列。`;
    }
  }

  const postTcCommon = {
    walkToTcMaxTiles: walkTiles,
    villagerSpeedTilesPerSec: vilSpeed,
    tcBuildDurationSec,
    loomExecuted,
    loomSkippedReasonZh,
    tcDropAtSec: tDrop,
    tcCompleteAtSec: tTcDone,
    loomCompleteAtSec,
    postTcVillagers,
    afterTcDropStock,
  };

  if (!opening.noHouses && popUsed + 1 > popCap) {
    return makeOutcome('cannot_train_pop', {
      ...postTcCommon,
      endVillagers: villagers,
      endStock: cloneStock(stock),
      milestones,
      cashflowEvents: cashflow.events(),
    });
  }

  if (stock.food < postTc.vilFoodCost) {
    return makeOutcome('cannot_train_food', {
      ...postTcCommon,
      endVillagers: villagers,
      endStock: cloneStock(stock),
      milestones,
      cashflowEvents: cashflow.events(),
      deficits: [{ res: 'food', need: postTc.vilFoodCost, have: stock.food, shortfall: postTc.vilFoodCost - stock.food }],
    });
  }

  const vilCost: Stock = { food: postTc.vilFoodCost, wood: 0, gold: 0, stone: 0 };
  const beforeTrain = cloneStock(stock);
  stock.food -= vilCost.food;
  cashflow.recordSpend(tQueueCheck, null, 'train_start', beforeTrain, vilCost, {
    entityKind: 'unit',
    entityId: 83,
    count: 1,
    labelZh: '村民入列',
  });
  cashflow.noteFirstPaidVillagerQueued(tQueueCheck);
  milestones.push({
    kind: 'first_vil_queue',
    atSec: tQueueCheck,
    engineTick: engineTickOf(tQueueCheck),
    labelZh: '村民入列',
    detailZh: `扣除 ${vilCost.food} 食，训练耗时 ${postTc.vilTrainSec.toFixed(2).replace(/\.00$/, '')} 秒`,
    cashflowSeq: cashflow.events().at(-1)?.seq ?? null,
    afterStock: cloneStock(stock),
    popUsed,
    popCap,
  });

  const tVilDone = tQueueCheck + postTc.vilTrainSec;
  villagers += 1;
  popUsed += 1;
  milestones.push({
    kind: 'first_vil_complete',
    atSec: tVilDone,
    engineTick: engineTickOf(tVilDone),
    labelZh: '首名新训村民完成',
    detailZh: `村民数 ${postTcVillagers} → ${villagers}（人口 ${popUsed}/${popCap}），试算到此结束`,
    cashflowSeq: null,
    afterStock: cloneStock(stock),
    popUsed,
    popCap,
  });

  return makeOutcome('completed', {
    ...postTcCommon,
    firstVilQueueAtSec: tQueueCheck,
    firstVilCompleteAtSec: tVilDone,
    endVillagers: villagers,
    endStock: cloneStock(stock),
    milestones,
    cashflowEvents: cashflow.events(),
  });
}
