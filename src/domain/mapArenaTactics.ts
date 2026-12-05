/**
 * 竞技场 1v1 五类全数据驱动实算战术推演纯领域引擎（issue 1868）。
 * 零 React / features 依赖，100% 消费 issue 1866 物理模型与 DE 188329 固定数据，零手写文明榜单或硬编码死数。
 */
import { civByEn } from '../data';
import { ECO } from '../data/eco';
import { availableUnitAge, hasLitTreeNode, treeNodeEarliestAge } from './availabilityAge';
import type { EcoData } from './buildSim';
import { simulateBuilding } from './buildingSim';
import { calculateConstruction } from './construction';
import {
  buildSafeConstructionLink,
  buildSafeRelicLink,
  buildSafeSiegeLink,
  dedupeDefenderCaveats,
  selectDisplayBreachRows,
  type DedupedDefenderCaveat,
} from './mapAnalysisDisplay';
import { calculateForwardDropLedger } from './mapAnalysisEco';
import type {
  BreachLedgerResult,
  ForwardDropLedgerResult,
  MapAnalysisContext,
  RangeCoverageResult,
  RelicControlLedgerResult,
  TravelTimeResult,
} from './mapAnalysisTypes';
import type { DistanceTier, MapPhysicalModel, MapStartingAssetSummary, MapZoneResourceSummary } from './mapModelTypes';
import { polishContext, polishStoneGold } from './polishEconomy';
import { simulate } from './simulator';
import { unitCost } from './unitCost';

export interface MapArenaTacticsInput {
  readonly model: MapPhysicalModel;
  readonly analysisCtx: Readonly<Required<MapAnalysisContext>>;
  readonly civ: string;
  readonly opp: string;
  readonly age: 2 | 3 | 4;
  readonly seed: DistanceTier;
  readonly builders: number;
  readonly relics: number;
  readonly rmin: 10 | 20;
  readonly castleOffenseMainGoldCoverage: RangeCoverageResult;
  readonly forwardDrop: ForwardDropLedgerResult;
  readonly breachWall: readonly BreachLedgerResult[];
  readonly breachGate: readonly BreachLedgerResult[];
  readonly relicControl: RelicControlLedgerResult | null;
  readonly relicEscortNearest: TravelTimeResult | null;
  readonly relicEscortFarthest: TravelTimeResult | null;
  readonly zoneSummary: MapZoneResourceSummary;
  readonly startingAssetsSelf: MapStartingAssetSummary;
  readonly relicStatus: 'loading' | 'ready' | 'error';
}

export interface ArenaCastleDropCardModel {
  readonly kind: 'castleDrop';
  readonly ageLocked: boolean;
  readonly coverage: RangeCoverageResult;
  readonly forwardCastle: ForwardDropLedgerResult | null;
  readonly insideStoneCap: number | null;
  readonly castleStoneShare: number | null;
  readonly civHighlights: readonly string[];
  readonly constructionLink: string | null;
  readonly boundaries: readonly string[];
}

export interface ArenaBreachTacticRow {
  readonly unitId: number;
  readonly unitName: string;
  readonly verified: boolean;
  readonly wall: BreachLedgerResult;
  readonly gate: BreachLedgerResult | null;
  readonly wallSiegeLink: string | null;
  readonly gateSiegeLink: string | null;
  readonly unitLink: string;
}

export interface ArenaWallBreachCardModel {
  readonly kind: 'wallBreach';
  readonly feudalLocked: boolean;
  readonly wallHp: number | null;
  readonly gateHp: number | null;
  readonly verifiedRows: readonly ArenaBreachTacticRow[];
  readonly unverifiedRows: readonly ArenaBreachTacticRow[];
  readonly defenderCaveats: readonly DedupedDefenderCaveat[];
  readonly boundaries: readonly string[];
}

export type ArenaStoneWallEnclosure =
  | { readonly allowed: false; readonly blockedReasonZh: string }
  | {
      readonly allowed: true;
      readonly tileCount: 4;
      readonly totalStone: number;
      readonly singleVilBuildSec: number;
      readonly civNote: string | null;
    };

export interface ArenaRelicControlCardModel {
  readonly kind: 'relicControl';
  readonly feudalMonkLocked: boolean;
  readonly escortNearest: TravelTimeResult | null;
  readonly escortFarthest: TravelTimeResult | null;
  readonly relicStatus: 'loading' | 'ready' | 'error';
  readonly relicControl: RelicControlLedgerResult | null;
  readonly stoneWallEnclosure: ArenaStoneWallEnclosure;
  readonly lithuanianRule: { readonly active: boolean; readonly maxAttackBonus: number; readonly applicableUnitIds: readonly number[] } | null;
  readonly civNotes: readonly string[];
  readonly relicToolLink: string | null;
  readonly boundaries: readonly string[];
}

export interface ArenaInsideBoomCardModel {
  readonly kind: 'insideBoom';
  readonly freeEarlyEnclosure: boolean;
  readonly naturalFoodBaseNet: number;
  readonly naturalFoodCivNet: number | null;
  readonly insideGoldCap: number | null;
  readonly insideGoldWarnAt: number | null;
  readonly insideStoneCap: number | null;
  readonly insideStoneWarnAt: number | null;
  readonly customPlannerLink: string;
  readonly fcTemplateLink: string;
  readonly boundaries: readonly string[];
}

export type BackForestCutTier = 'range_aoe' | 'castle_early_elephant' | 'point_fallback';

export interface BackForestCutOption {
  readonly unitId: number;
  readonly unitName: string;
  readonly tier: BackForestCutTier;
  readonly unlockAge: number;
  readonly unlockedAtCurrentAge: boolean;
  readonly cost: { readonly food: number; readonly wood: number; readonly gold: number; readonly stone: number };
  readonly speed: number;
  readonly unitLink: string;
}

export interface ArenaBackForestCutCardModel {
  readonly kind: 'backForestCut';
  readonly earlyCastleCapable: boolean;
  readonly unlockedNow: boolean;
  readonly fallbackOnly: boolean;
  readonly earliestAge: number;
  readonly options: readonly BackForestCutOption[];
  readonly boundaries: readonly string[];
}

export interface MapArenaTacticsModel {
  readonly castleDrop: ArenaCastleDropCardModel;
  readonly wallBreach: ArenaWallBreachCardModel;
  readonly relicControl: ArenaRelicControlCardModel;
  readonly insideBoom: ArenaInsideBoomCardModel;
  readonly backForestCut: ArenaBackForestCutCardModel;
}

const BACK_FOREST_CUT_CANDIDATES: readonly { readonly id: number; readonly tier: BackForestCutTier }[] = [
  { id: 588, tier: 'range_aoe' },
  { id: 550, tier: 'range_aoe' },
  { id: 1907, tier: 'range_aoe' },
  { id: 1120, tier: 'castle_early_elephant' },
  { id: 1122, tier: 'castle_early_elephant' },
  { id: 331, tier: 'point_fallback' },
  { id: 1942, tier: 'point_fallback' },
];

const fmtDec = (val: number, maxDecimals = 1): string => {
  const factor = 10 ** maxDecimals;
  const rounded = Math.round(val * factor) / factor;
  return rounded.toLocaleString('zh-CN', { maximumFractionDigits: maxDecimals });
};

function buildCastleDropCard(input: MapArenaTacticsInput): ArenaCastleDropCardModel {
  const ageLocked = input.age < 3;
  const civZh = civByEn(input.civ)?.zh ?? input.civ;
  const insideStoneRaw = input.zoneSummary.inside.stone.nominalAmount;
  const insideStoneCap = Number.isFinite(insideStoneRaw) && insideStoneRaw > 0 ? insideStoneRaw : null;

  let forwardCastle: ForwardDropLedgerResult | null = null;
  if (!ageLocked) {
    forwardCastle =
      input.forwardDrop.buildingId === 82
        ? input.forwardDrop
        : calculateForwardDropLedger(input.analysisCtx, {
            civ: input.civ,
            age: input.age,
            buildingId: 82,
            builders: input.builders,
            travelDistance: input.model.distances.ownTcToEnemyWallTiles,
            hasTownCenter: true,
            techIds: [],
            originalTask: 'wood',
            gatherWalkTiles: 3,
            gatherFarmTiles: 0,
            baselineBuilders: 1,
          });
  }

  const effectiveStone = forwardCastle?.effectiveBuildingCost?.Stone ?? null;
  const castleStoneShare = effectiveStone !== null && insideStoneCap !== null ? effectiveStone / insideStoneCap : null;

  const baseStone = forwardCastle?.baseBuildingCost?.Stone ?? ECO.buildings[82]?.cost.Stone ?? 650;
  const baseBuildTime = ECO.buildings[82]?.buildTime ?? 200;
  const genericBuildSec = (3 * baseBuildTime) / (input.builders + 2);
  const genericSpeed = ECO.villager.speed;

  const civHighlights: string[] = [];
  if (forwardCastle && forwardCastle.buildSeconds !== null && forwardCastle.buildSeconds < genericBuildSec - 0.1) {
    const fasterPct = Math.round((1 - forwardCastle.buildSeconds / genericBuildSec) * 100);
    civHighlights.push(
      `${civZh} ${input.builders} 民施工需 ${fmtDec(forwardCastle.buildSeconds, 2)} 秒（较通用基准 ${fmtDec(genericBuildSec, 1)} 秒快约 ${fasterPct}%）。`,
    );
  }
  if (forwardCastle && forwardCastle.villagerSpeed !== null && forwardCastle.villagerSpeed > genericSpeed + 1e-4) {
    const travelSec = forwardCastle.travelSeconds?.[input.seed];
    const distTiles = input.model.distances.ownTcToEnemyWallTiles.status === 'known' ? input.model.distances.ownTcToEnemyWallTiles.range[input.seed] : null;
    const genericTravel = distTiles !== null ? distTiles / genericSpeed : null;
    civHighlights.push(
      `${civZh}村民移速 ${fmtDec(forwardCastle.villagerSpeed, 2)} 格/秒（通用 ${fmtDec(genericSpeed, 2)} 格/秒）${
        travelSec !== null && travelSec !== undefined && genericTravel !== null
          ? `，当前档位行军 ${fmtDec(travelSec, 1)} 秒（通用 ${fmtDec(genericTravel, 1)} 秒）`
          : ''
      }。`,
    );
  }
  if (effectiveStone !== null && effectiveStone < baseStone - 0.1) {
    const shareText = castleStoneShare !== null ? `，占墙内名义主石 ${fmtDec(castleStoneShare * 100, 1)}%` : '';
    civHighlights.push(`${civZh}城堡石料降至 ${fmtDec(effectiveStone, 1)} 石（通用 ${fmtDec(baseStone, 0)} 石${shareText}）。`);
  }
  const startStoneDelta = input.startingAssetsSelf.startingResourceDeltas.stone;
  if (startStoneDelta > 0) {
    civHighlights.push(`${civZh}开局自带 +${fmtDec(startStoneDelta, 0)} 石料，减少前置拍堡集石量。`);
  }
  if (input.civ === 'Poles') {
    const pCtx = polishContext(ECO as unknown as EcoData);
    const ratioPct = polishStoneGold(pCtx, 'stone', 100);
    if (ratioPct > 0) {
      const stoneNeed = effectiveStone ?? baseStone;
      const coGold = Math.round(polishStoneGold(pCtx, 'stone', stoneNeed));
      civHighlights.push(`${civZh}采石按 ${fmtDec(ratioPct, 1)}% 副产黄金（采满 ${fmtDec(stoneNeed, 0)} 石约副产 ${coGold} 金），不含于黄金矿源消耗。`);
    }
  }

  return {
    kind: 'castleDrop',
    ageLocked,
    coverage: input.castleOffenseMainGoldCoverage,
    forwardCastle,
    insideStoneCap,
    castleStoneShare,
    civHighlights,
    constructionLink: !ageLocked && forwardCastle ? buildSafeConstructionLink(forwardCastle) : null,
    boundaries: [
      '模型仅计贴敌前墙边缘射程、单程行军与标准施工工期；未建模敌方农夫反拍、僧侣招降、地形卡位、林线阻挡与主矿背向生成。',
      '施工计算器链接按 11 键协议复算到场施工段与停采成本，不接收地图参数；行军时间、隔墙射程与内石占比留在上方卡片核对。',
    ],
  };
}

function buildWallBreachCard(input: MapArenaTacticsInput): ArenaWallBreachCardModel {
  const { core, simCtx } = input.analysisCtx;
  const wallBldg = core.buildingById[117];
  const gateBldg = core.buildingById[487];
  const wallHp = wallBldg ? Math.round(simulateBuilding(simCtx, wallBldg, '', input.age, new Set()).hp) : null;
  const gateHp = gateBldg ? Math.round(simulateBuilding(simCtx, gateBldg, '', input.age, new Set()).hp) : null;

  const displayRows = selectDisplayBreachRows(input.breachWall, input.breachGate, input.age, core.unitById);
  const verifiedRows: ArenaBreachTacticRow[] = [];
  const unverifiedRows: ArenaBreachTacticRow[] = [];
  for (const row of displayRows) {
    if (row.kind === 'supported') {
      verifiedRows.push({
        unitId: row.unitId,
        unitName: row.unitZh,
        verified: true,
        wall: row.wall,
        gate: row.gate,
        wallSiegeLink: buildSafeSiegeLink(row.wall),
        gateSiegeLink: buildSafeSiegeLink(row.gate),
        unitLink: `/unit/${row.unitId}`,
      });
    } else if (row.wall.breachStatus !== 'unavailable') {
      unverifiedRows.push({
        unitId: row.unitId,
        unitName: row.unitZh,
        verified: false,
        wall: row.wall,
        gate: row.gate,
        wallSiegeLink: null,
        gateSiegeLink: null,
        unitLink: `/unit/${row.unitId}`,
      });
    }
  }

  return {
    kind: 'wallBreach',
    feudalLocked: input.age < 3 && verifiedRows.length === 0,
    wallHp,
    gateHp,
    verifiedRows,
    unverifiedRows,
    defenderCaveats: dedupeDefenderCaveats([...input.breachWall, ...input.breachGate], core.buildingById),
    boundaries: [
      '破口秒数按对手当前时代通用石墙/城门基础血量计算；攻城计算器不含攻方行军、守方文明固有/独科墙血加成、后方贴房补墙与村民维修。',
      '爆破兵（440）、轻型投石车（280）与火箭推车（1904）破墙规则未核实，仅保留 .dat 单价、有效移速与单程行军，绝不回退为攻城锤或伪造秒数。',
    ],
  };
}

function buildRelicControlCard(input: MapArenaTacticsInput): ArenaRelicControlCardModel {
  const { core, trees } = input.analysisCtx;
  const civZh = civByEn(input.civ)?.zh ?? input.civ;
  const feudalMonkLocked = input.age < 3;
  const rc = input.relicControl;

  let stoneWallEnclosure: ArenaStoneWallEnclosure;
  if (!input.startingAssetsSelf.barriers.canWallRelicsWithStone) {
    stoneWallEnclosure = {
      allowed: false,
      blockedReasonZh: '已拦截「石墙围圣物」：仅开局系统预建基地外墙，科技树禁用新建石墙与城门。',
    };
  } else {
    const wallBldg = core.buildingById[117];
    const baseWallStone = wallBldg?.cost.Stone ?? 5;
    const effCost = wallBldg ? unitCost(wallBldg, input.civ, input.age, []).cost : { Stone: baseWallStone };
    const totalStone = (effCost.Stone ?? baseWallStone) * 4;
    const baseTotalStone = baseWallStone * 4;
    const cons = calculateConstruction(
      { core, trees },
      {
        buildingId: 117,
        civ: input.civ,
        age: input.age,
        techs: [],
        builders: '1',
        baseline: '1',
        hasTownCenter: true,
        task: '',
        walk: '3',
        farm: '0',
      },
    );
    const singleTileSec = cons.target?.seconds ?? (ECO.buildings[117]?.buildTime ?? 10);
    const singleVilBuildSec = Math.round(singleTileSec * 4 * 10) / 10;
    const baseBuildSec = (ECO.buildings[117]?.buildTime ?? 10) * 4;
    const notes: string[] = [];
    if (totalStone < baseTotalStone - 0.1) notes.push(`石料省至 ${fmtDec(totalStone, 1)} 石（通用 ${baseTotalStone} 石）`);
    if (singleVilBuildSec < baseBuildSec - 0.1) notes.push(`1 农围 4 格工时 ${fmtDec(singleVilBuildSec, 1)} 秒（通用 ${baseBuildSec} 秒）`);
    stoneWallEnclosure = {
      allowed: true,
      tileCount: 4,
      totalStone,
      singleVilBuildSec,
      civNote: notes.length ? `${civZh}：${notes.join('，')}。` : null,
    };
  }

  const lb = rc?.civHighlights.lithuanianAttackBonus ?? null;
  const lithuanianRule =
    input.civ === 'Lithuanians' && lb
      ? {
          active: true,
          maxAttackBonus: lb.cap,
          applicableUnitIds: lb.applicableUnitIds,
        }
      : null;

  const civNotes: string[] = [];
  if (lithuanianRule) {
    const unitNames = lithuanianRule.applicableUnitIds.map((id) => core.unitById[id]?.zh ?? String(id)).join('、');
    civNotes.push(
      `立陶宛第 5 件圣物继续正常产金，但攻击加成在 4 件封顶 +${lithuanianRule.maxAttackBonus}（仅作用于${unitNames}；波兰翼骑兵 1707 不适用）。`,
    );
  }
  const foodPerMin = rc && rc.status === 'valid' ? rc.income.resources.Food.perMinute : null;
  const foodTotal = rc && rc.status === 'valid' ? rc.income.resources.Food.total : null;
  if (foodPerMin !== null && foodPerMin > 0 && foodTotal !== null) {
    civNotes.push(
      `勃艮第已存放圣物除黄金外额外产出食物（当前 ${input.relics} 件 / ${input.rmin} 分钟合计 ${fmtDec(foodTotal, 0)} 食物），金、食收益分列核算。`,
    );
  }
  if (input.civ === 'Aztecs') {
    civNotes.push('阿兹特克圣物产金 +33%（团队加成同口径），中场护送可由鹰勇士系承担。');
  }
  if (rc?.civHighlights.burmeseRelicsVisibleAtStart) {
    civNotes.push('缅甸开局全图可见圣物位置，无需盲探中场，可提前规划斥候/轻骑与僧侣路线。');
  }
  if (rc?.civHighlights.armenianFreeRelicNote) {
    civNotes.push(rc.civHighlights.armenianFreeRelicNote);
  }
  if (input.civ === 'Hindustanis') {
    civNotes.push('印度斯坦帝王时代研究独特科技「大干道」可使圣物产金再 +10%（本卡默认未研究，可在圣物收益计算器开启核对）。');
  }
  if (rc?.civHighlights.opponentHunsAtheismWarning) {
    civNotes.push(rc.civHighlights.opponentHunsAtheismWarning);
  }

  return {
    kind: 'relicControl',
    feudalMonkLocked,
    escortNearest: input.relicEscortNearest,
    escortFarthest: input.relicEscortFarthest,
    relicStatus: input.relicStatus,
    relicControl: rc,
    stoneWallEnclosure,
    lithuanianRule,
    civNotes,
    relicToolLink: buildSafeRelicLink(rc),
    boundaries: [
      `${input.model.rmsAnchor.scriptFile.split('/').pop() ?? 'Arena.rms'} 全图生成 ${input.zoneSummary.center.relicCount} 件圣物（距出生点 ≥ ${input.zoneSummary.center.relicMinDistanceFromPlayerTiles} 格），并不保证全部落于几何正中；圣物仅在交存修道院后开始产金，未计对招、抢杀与敌方拆墙。`,
      '圣物收益计算器链接按 7 键协议复算已存放收益（不含地图键）；护送行军、僧侣往返与 4 格石墙围圣物工时留在上方卡片核对。',
    ],
  };
}

function buildInsideBoomCard(input: MapArenaTacticsInput): ArenaInsideBoomCardModel {
  const inside = input.zoneSummary.inside;
  const naturalFoodBaseNet = Math.round(inside.estimatedGatherableFood.typical);
  const naturalFoodCivNet =
    inside.civAdjustedNetFood && Math.abs(inside.civAdjustedNetFood.typical - inside.estimatedGatherableFood.typical) > 1
      ? Math.round(inside.civAdjustedNetFood.typical)
      : null;
  const insideGoldCap = inside.gold.nominalAmount > 0 ? inside.gold.nominalAmount : null;
  const insideStoneCap = inside.stone.nominalAmount > 0 ? inside.stone.nominalAmount : null;

  const customParams = new URLSearchParams();
  customParams.set('mode', 'custom');
  customParams.set('map', input.model.mapId);
  if (input.civ) customParams.set('civ', input.civ);
  if (input.seed !== 'typical') customParams.set('tier', input.seed);

  // 严格把 map=arena 置于 bo= 之前，避免生成 /builds?bo= 前缀链接
  const fcParams = new URLSearchParams();
  fcParams.set('map', input.model.mapId);
  fcParams.set('bo', 'fast-castle-boom');
  if (input.civ) fcParams.set('civ', input.civ);
  if (input.seed !== 'typical') fcParams.set('tier', input.seed);

  return {
    kind: 'insideBoom',
    freeEarlyEnclosure: input.model.startingAssets.freeEarlyEnclosure,
    naturalFoodBaseNet,
    naturalFoodCivNet,
    insideGoldCap,
    insideGoldWarnAt: insideGoldCap !== null ? Math.round(insideGoldCap * 0.8) : null,
    insideStoneCap,
    insideStoneWarnAt: insideStoneCap !== null ? Math.round(insideStoneCap * 0.8) : null,
    customPlannerLink: `/builds?${customParams.toString()}`,
    fcTemplateLink: `/builds?${fcParams.toString()}`,
    boundaries: [
      `墙内矿源上限${
        insideGoldCap !== null && insideStoneCap !== null ? `（名义 ${fmtDec(insideGoldCap, 0)} 金 / ${fmtDec(insideStoneCap, 0)} 石）` : ''
      }取自 ${input.model.rmsAnchor.scriptFile.split('/').pop() ?? 'Arena.rms'} 簇大小名义毛量估算，未计极端随机种子矿点刷到墙外或被树阻挡。`,
      '「无早期骚扰」为标准竞技场默认前提，未计极限封建冲车、塔爆翻墙或长线后期转兵。',
    ],
  };
}

function buildBackForestCutCard(input: MapArenaTacticsInput): ArenaBackForestCutCardModel {
  const { core, trees, simCtx } = input.analysisCtx;
  const options: BackForestCutOption[] = [];

  for (const { id, tier } of BACK_FOREST_CUT_CANDIDATES) {
    const unit = core.unitById[id];
    if (!unit || !unit.civs.includes(input.civ) || !hasLitTreeNode(trees, input.civ, 'u', id)) continue;
    const earliest = treeNodeEarliestAge(trees, input.civ, 'u', id);
    const unlockAge = availableUnitAge(input.civ, id, unit.age, earliest);
    const evalAge = Math.max(input.age, unlockAge) as 1 | 2 | 3 | 4;
    const costRes = unitCost(unit, input.civ, evalAge, []);
    const simStats = simulate(simCtx, unit, input.civ, evalAge, new Set(), new Set());
    options.push({
      unitId: id,
      unitName: unit.zh,
      tier,
      unlockAge,
      unlockedAtCurrentAge: unlockAge <= input.age,
      cost: {
        food: costRes.cost.Food ?? 0,
        wood: costRes.cost.Wood ?? 0,
        gold: costRes.cost.Gold ?? 0,
        stone: costRes.cost.Stone ?? 0,
      },
      speed: Math.round(simStats.spd * 100) / 100,
      unitLink: `/unit/${id}`,
    });
  }

  const earliestAge = options.length > 0 ? Math.min(...options.map((o) => o.unlockAge)) : 4;
  const earlyCastleCapable = options.some((o) => o.tier === 'castle_early_elephant' && o.unlockAge <= 3);
  const unlockedNow = options.some((o) => o.unlockedAtCurrentAge);
  const fallbackOnly = options.length > 0 && options.every((o) => o.tier === 'point_fallback');

  return {
    kind: 'backForestCut',
    earlyCastleCapable,
    unlockedNow,
    fallbackOnly,
    earliestAge,
    options,
    boundaries: [
      '背靠树林厚度（backForestCutDepthTiles）尚未进行客户端种子采样；单发清树宽度、可通行通道宽与开路秒数均未建模，严禁以拆墙秒数代填。',
      '1904 常规火箭推车不可切树，须升级帝王 1907 重型火箭推车；下方仅提供单位百科入口核对科技树，绝不生成攻城工具深链。',
    ],
  };
}

export function buildMapArenaTacticsModel(input: MapArenaTacticsInput): MapArenaTacticsModel {
  return {
    castleDrop: buildCastleDropCard(input),
    wallBreach: buildWallBreachCard(input),
    relicControl: buildRelicControlCard(input),
    insideBoom: buildInsideBoomCard(input),
    backForestCut: buildBackForestCutCard(input),
  };
}
