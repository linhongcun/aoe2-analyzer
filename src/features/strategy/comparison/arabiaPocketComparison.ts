/**
 * 阿拉伯中路斥候与骑兵支援 56 国定量比较表组装器（issue 2682）。
 * 固定 4v4 中路至同侧己边路线；双时代依据恒以 age = 2 起算；
 * 同规模（4v4）失败绝不透传空目标 onRetryBaseline；B4/B5 非骑士单列无骑士差；法兰克 120 HP 持平。
 */
import { civByEn, type Core } from '../../../data';
import type { MapMatchSize, MapPhysicalModel } from '../../../domain/mapModelTypes';
import { makeSimContext } from '../../../domain/simulator';
import {
  POCKET_CHAMPI_RUNNER_ID,
  POCKET_EAGLE_SCOUT_ID,
  POCKET_KNIGHT_ID,
  POCKET_SCOUT_ID,
  POCKET_TECH_BLOODLINES,
  POCKET_TECH_CHAIN_BARDING,
  POCKET_TECH_FORGING,
  POCKET_TECH_HUSBANDRY,
  POCKET_TECH_IRON_CASTING,
  POCKET_TECH_SCALE_BARDING,
} from '../../../domain/strategyArabiaPocketCodec';
import {
  buildArabiaPocketMatrix56,
  buildArabiaPocketRowEvidence,
  type ArabiaPocketMatrixRow,
  type PocketTierCode,
} from '../../../domain/strategyArabiaPocketMatrix';
import { findSpatialRouteMetric, readKnownWalkableMetric } from '../../../domain/strategyMatrixHelpers';
import type { Cost, Trees } from '../../../domain/types';
import {
  mapLoadStatusToScopeBannerStatus,
  type StrategyCivComparisonBadge,
  type StrategyCivComparisonBaseline,
  type StrategyCivComparisonCell,
  type StrategyCivComparisonColumn,
  type StrategyCivComparisonModel,
  type StrategyCivComparisonRow,
  type StrategyCivComparisonScopeBanner,
  type StrategyEvidenceDisclosureItem,
  type StrategyLoadStatus,
} from '../strategyWorkbenchContract';
import { computeVanillaUnitStats } from './arabiaVanillaStats';

const fmt2 = (n: number): string => n.toFixed(2);
const fmt0 = (n: number): string => String(Math.round(n));
const NON_KNIGHT_STANDALONE_REASON = '非骑士兵种，不套用骑士基准差';

const TIER_ZH: Readonly<Record<PocketTierCode, string>> = {
  B1: 'B1 完整骑士线',
  B2: 'B2 缺畜牧骑士',
  B3: 'B3 无血统骑士',
  B4: 'B4 区域替代线',
  B5: 'B5 美洲兵营线',
};

const FEATURED_CIVS: ReadonlySet<string> = new Set([
  'Franks', 'Magyars', 'Huns', 'Cumans', 'Teutons', 'Vikings',
  'Varangians', 'Berbers', 'Khitans', 'Jurchens', 'Wei', 'Wu', 'Shu',
  'Bengalis', 'Dravidians', 'Gurjaras', 'Hindustanis', 'Aztecs', 'Incas', 'Mapuche',
]);

function fmtUpgradeCostShort(cost: Cost): string {
  const parts: string[] = [];
  if ((cost.Food ?? 0) > 0) parts.push(`${cost.Food} 食`);
  if ((cost.Wood ?? 0) > 0) parts.push(`${cost.Wood} 木`);
  if ((cost.Gold ?? 0) > 0) parts.push(`${cost.Gold} 金`);
  return parts.join(' ');
}

export interface ArabiaPocketStage1 {
  readonly rawRows: readonly ArabiaPocketMatrixRow[];
  readonly ally4v4Tiles: number | null;
  readonly vanillaScoutSec: number | null;
  readonly vanillaEagleSec: number | null;
  readonly vanillaChampiSec: number | null;
  readonly vanillaScoutTrainSec: number;
  readonly vanillaEagleTrainSec: number;
  readonly vanillaChampiTrainSec: number;
  readonly vanillaKnightSec: number | null;
  readonly vanillaKnightHp: number;
}

export function computeArabiaPocketStage1(
  core: Core,
  trees: Trees,
  effective4v4Model: MapPhysicalModel | null,
): ArabiaPocketStage1 {
  const rawRows = buildArabiaPocketMatrix56(core, trees, effective4v4Model);
  const simCtx = makeSimContext(core.techs, trees);
  const ally4v4Tiles = effective4v4Model
    ? (readKnownWalkableMetric(findSpatialRouteMetric(effective4v4Model, 'pocket_to_ally_same_flank_tc'))?.range.typical ?? null)
    : null;

  const vScout = computeVanillaUnitStats(core, simCtx, POCKET_SCOUT_ID, 2, []);
  const vEagle = computeVanillaUnitStats(core, simCtx, POCKET_EAGLE_SCOUT_ID, 2, []);
  const vChampi = computeVanillaUnitStats(core, simCtx, POCKET_CHAMPI_RUNNER_ID, 2, []);
  const vKnight = computeVanillaUnitStats(core, simCtx, POCKET_KNIGHT_ID, 3, [
    POCKET_TECH_BLOODLINES,
    POCKET_TECH_FORGING,
    POCKET_TECH_IRON_CASTING,
    POCKET_TECH_SCALE_BARDING,
    POCKET_TECH_CHAIN_BARDING,
    POCKET_TECH_HUSBANDRY,
  ]);

  const toSec = (spd: number): number | null => (ally4v4Tiles !== null && spd > 0 ? ally4v4Tiles / spd : null);

  return {
    rawRows,
    ally4v4Tiles,
    vanillaScoutSec: toSec(vScout.spd),
    vanillaEagleSec: toSec(vEagle.spd),
    vanillaChampiSec: toSec(vChampi.spd),
    vanillaScoutTrainSec: core.unitById[POCKET_SCOUT_ID]?.tt ?? 30,
    vanillaEagleTrainSec: core.unitById[POCKET_EAGLE_SCOUT_ID]?.tt ?? 46,
    vanillaChampiTrainSec: core.unitById[POCKET_CHAMPI_RUNNER_ID]?.tt ?? 34,
    vanillaKnightSec: toSec(vKnight.spd),
    vanillaKnightHp: vKnight.hp,
  };
}

export function assembleArabiaPocketComparisonModel(opts: {
  readonly stage1: ArabiaPocketStage1;
  readonly currentSize: MapMatchSize;
  readonly effective4v4Status: StrategyLoadStatus | undefined;
  readonly isCrossSize: boolean;
  readonly onRetryBaseline?: () => void;
  readonly evidenceByCiv: ReadonlyMap<string, readonly StrategyEvidenceDisclosureItem[]>;
}): StrategyCivComparisonModel {
  const { stage1, currentSize, effective4v4Status, isCrossSize, onRetryBaseline, evidenceByCiv } = opts;
  const bannerStatus = mapLoadStatusToScopeBannerStatus(effective4v4Status);
  const routeReady = bannerStatus === 'ready' && stage1.ally4v4Tiles !== null;

  let scopeBanner: StrategyCivComparisonScopeBanner;
  if (bannerStatus === 'loading') {
    scopeBanner = {
      status: 'loading',
      message: '正在读取 4v4 驰援样本… 保留当前方案，暂不显示横向驰援用时。',
    };
  } else if (bannerStatus === 'error') {
    // P1-3：同规模（4v4）失败绝不传空目标 onRetryBaseline，引导使用页顶主横幅重试
    scopeBanner = isCrossSize
      ? {
          status: 'error',
          message: '4v4 驰援样本暂时无法读取。保留当前方案，暂不显示横向驰援用时。',
          ...(onRetryBaseline ? { onRetry: onRetryBaseline } : {}),
        }
      : {
          status: 'error',
          message: '4v4 驰援样本暂时无法读取。请使用页顶地图加载失败横幅中的「重试」按钮恢复，暂不显示横向驰援用时。',
        };
  } else if (stage1.ally4v4Tiles === null) {
    scopeBanner = {
      status: 'ready',
      message: '缺少 4v4 同侧己边可通行距离。保留当前方案，仅展示兵种、训练与生命值。',
    };
  } else {
    scopeBanner = {
      status: 'ready',
      message: `固定按 4v4 中路至同侧己边路线横向比较。当前方案为 ${currentSize}。${currentSize === '1v1' ? '上方直攻用时不参与横向比较。' : ''}`,
    };
  }

  const baselines: StrategyCivComparisonBaseline[] = [
    {
      id: 'pocket-scout',
      label: '白板斥候（448）',
      conditionSummary: `训练 ${fmt2(stage1.vanillaScoutTrainSec)} 秒${routeReady && stage1.vanillaScoutSec !== null ? ` · 4v4 驰援 ${fmt2(stage1.vanillaScoutSec)} 秒` : ''}`,
      valuesByMetric: {
        feudalAid4v4Sec: routeReady ? stage1.vanillaScoutSec : null,
        feudalTrainSec: stage1.vanillaScoutTrainSec,
      },
      formattedByMetric: {
        feudalAid4v4Sec: routeReady && stage1.vanillaScoutSec !== null ? `${fmt2(stage1.vanillaScoutSec)} 秒` : '待定',
        feudalTrainSec: `${fmt2(stage1.vanillaScoutTrainSec)} 秒`,
      },
    },
    {
      id: 'pocket-knight',
      label: '白板骑士（38）',
      conditionSummary: `生命 ${fmt0(stage1.vanillaKnightHp)} HP${routeReady && stage1.vanillaKnightSec !== null ? ` · 4v4 驰援 ${fmt2(stage1.vanillaKnightSec)} 秒` : ''}`,
      valuesByMetric: {
        castleAid4v4Sec: routeReady ? stage1.vanillaKnightSec : null,
        castleHp: stage1.vanillaKnightHp,
      },
      formattedByMetric: {
        castleAid4v4Sec: routeReady && stage1.vanillaKnightSec !== null ? `${fmt2(stage1.vanillaKnightSec)} 秒` : '待定',
        castleHp: `${fmt0(stage1.vanillaKnightHp)} HP`,
      },
    },
    {
      id: 'pocket-eagle',
      label: '白板鹰斥候（751）',
      conditionSummary: `训练 ${fmt2(stage1.vanillaEagleTrainSec)} 秒${routeReady && stage1.vanillaEagleSec !== null ? ` · 4v4 驰援 ${fmt2(stage1.vanillaEagleSec)} 秒` : ''}`,
      valuesByMetric: {
        feudalAid4v4Sec: routeReady ? stage1.vanillaEagleSec : null,
        feudalTrainSec: stage1.vanillaEagleTrainSec,
      },
      formattedByMetric: {
        feudalAid4v4Sec: routeReady && stage1.vanillaEagleSec !== null ? `${fmt2(stage1.vanillaEagleSec)} 秒` : '待定',
        feudalTrainSec: `${fmt2(stage1.vanillaEagleTrainSec)} 秒`,
      },
    },
    {
      id: 'pocket-champi',
      label: '白板蔷琵步兵（2588）',
      conditionSummary: `训练 ${fmt2(stage1.vanillaChampiTrainSec)} 秒（须付费升级）${routeReady && stage1.vanillaChampiSec !== null ? ` · 4v4 驰援 ${fmt2(stage1.vanillaChampiSec)} 秒` : ''}`,
      valuesByMetric: {
        feudalAid4v4Sec: routeReady ? stage1.vanillaChampiSec : null,
        feudalTrainSec: stage1.vanillaChampiTrainSec,
      },
      formattedByMetric: {
        feudalAid4v4Sec: routeReady && stage1.vanillaChampiSec !== null ? `${fmt2(stage1.vanillaChampiSec)} 秒` : '待定',
        feudalTrainSec: `${fmt2(stage1.vanillaChampiTrainSec)} 秒`,
      },
    },
  ];

  const feudalCol: StrategyCivComparisonColumn = routeReady
    ? {
        key: 'feudal',
        label: '封建驰援',
        hint: '固定 4v4 同侧己边，仅计免费科技；美洲分鹰斥候与升级蔷琵步兵基准。',
        primaryKind: 'numeric',
        primaryMetricKey: 'feudalAid4v4Sec',
        unit: '秒',
        decimals: 2,
        direction: 'lower-better',
        sortable: true,
      }
    : {
        key: 'feudal',
        label: '封建训练',
        hint: '路线未就绪，保留兵种与训练周期数据。',
        primaryKind: 'numeric',
        primaryMetricKey: 'feudalTrainSec',
        unit: '秒',
        decimals: 2,
        direction: 'lower-better',
        sortable: true,
      };

  const castleCol: StrategyCivComparisonColumn = routeReady
    ? {
        key: 'castle',
        label: '城堡驰援',
        hint: '满可用科技，仅骑士线对照白板骑士；B4/B5 非骑士单列无骑士差。',
        primaryKind: 'numeric',
        primaryMetricKey: 'castleAid4v4Sec',
        unit: '秒',
        decimals: 2,
        direction: 'lower-better',
        sortable: true,
      }
    : {
        key: 'castle',
        label: '城堡生命值',
        hint: '路线未就绪，保留兵种与生命值数据。',
        primaryKind: 'numeric',
        primaryMetricKey: 'castleHp',
        unit: 'HP',
        decimals: 0,
        direction: 'higher-better',
        sortable: true,
      };

  const rows: StrategyCivComparisonRow[] = stage1.rawRows.map((r) => {
    const civObj = civByEn(r.civEn);
    const isKnightLine = r.tier === 'B1' || r.tier === 'B2' || r.tier === 'B3';
    const isEagleFeudal = r.feudalUnitId === POCKET_EAGLE_SCOUT_ID;
    const isChampiFeudal = r.feudalUnitId === POCKET_CHAMPI_RUNNER_ID;
    const feudalBaseId = isEagleFeudal ? 'pocket-eagle' : isChampiFeudal ? 'pocket-champi' : 'pocket-scout';
    const baseFeudalAid = isEagleFeudal ? stage1.vanillaEagleSec : isChampiFeudal ? stage1.vanillaChampiSec : stage1.vanillaScoutSec;
    const baseFeudalTrain = isEagleFeudal ? stage1.vanillaEagleTrainSec : isChampiFeudal ? stage1.vanillaChampiTrainSec : stage1.vanillaScoutTrainSec;

    const sideBadges: StrategyCivComparisonBadge[] = [];
    if (r.tier === 'B5') sideBadges.push({ label: '无马厩', kind: 'neutral' });
    if (r.tier === 'B4' || r.tier === 'B5') sideBadges.push({ label: r.castleUnitZh, kind: 'system' });
    if (isChampiFeudal && r.feudalUpgradeCost) {
      sideBadges.push({
        label: '须付费升级',
        detail: `${fmtUpgradeCostShort(r.feudalUpgradeCost)} · ${r.feudalUpgradeTimeSec ?? 40} 秒`,
        kind: 'unlock',
      });
    }
    if (r.civEn === 'Franks') sideBadges.push({ label: '缺血统仍 120 HP', kind: 'unlock' });
    if (r.civEn === 'Khitans') sideBadges.push({ label: '牧场代田', kind: 'side-yield' });
    if (r.civEn === 'Mayans') sideBadges.push({ label: '补种待核', kind: 'neutral' });
    if (r.civEn === 'Mapuche') sideBadges.push({ label: '缺护卫', kind: 'neutral' });

    const mechParts: string[] = [TIER_ZH[r.tier]];
    if (r.civEn === 'Franks') mechParts.push('缺血统但骑兵自带 +20% 生命，城堡骑士实算 120 HP');
    else if (isChampiFeudal && r.feudalUpgradeCost) {
      mechParts.push(`须付费升级蔷琵步兵（${fmtUpgradeCostShort(r.feudalUpgradeCost)} · ${r.feudalUpgradeTimeSec ?? 40} 秒）`);
    } else if (r.missingTags.length > 0) {
      mechParts.push(r.missingTags.join(' / '));
    }

    const feudalCell: StrategyCivComparisonCell = routeReady && r.feudalAid4v4Sec !== null && baseFeudalAid !== null
      ? {
          kind: 'numeric',
          primary: {
            key: 'feudalAid4v4Sec',
            rawValue: r.feudalAid4v4Sec,
            formattedValue: `${fmt2(r.feudalAid4v4Sec)} 秒`,
            unit: '秒',
            decimals: 2,
            direction: 'lower-better',
            baselineId: feudalBaseId,
            deltaRaw: r.feudalAid4v4Sec - baseFeudalAid,
          },
          secondary: [
            {
              key: 'feudalTrainSec',
              label: '训练',
              rawValue: r.feudalTrainSec,
              formattedValue: `${fmt2(r.feudalTrainSec)} 秒`,
              unit: '秒',
              decimals: 2,
              direction: 'lower-better',
              baselineId: feudalBaseId,
              deltaRaw: r.feudalTrainSec - baseFeudalTrain,
            },
          ],
          subNote: r.feudalUnitZh,
        }
      : {
          kind: 'numeric',
          primary: {
            key: 'feudalTrainSec',
            rawValue: r.feudalTrainSec,
            formattedValue: `${fmt2(r.feudalTrainSec)} 秒`,
            unit: '秒',
            decimals: 2,
            direction: 'lower-better',
            baselineId: feudalBaseId,
            deltaRaw: r.feudalTrainSec - baseFeudalTrain,
          },
          subNote: `${r.feudalUnitZh} · ${bannerStatus === 'error' ? '4v4 样本暂不可用' : '路线未就绪'}`,
        };

    const castleCell: StrategyCivComparisonCell = routeReady && r.castleAid4v4Sec !== null && stage1.vanillaKnightSec !== null
      ? {
          kind: 'numeric',
          primary: isKnightLine
            ? {
                key: 'castleAid4v4Sec',
                rawValue: r.castleAid4v4Sec,
                formattedValue: `${fmt2(r.castleAid4v4Sec)} 秒`,
                unit: '秒',
                decimals: 2,
                direction: 'lower-better',
                baselineId: 'pocket-knight',
                deltaRaw: r.castleAid4v4Sec - stage1.vanillaKnightSec,
              }
            : {
                key: 'castleAid4v4Sec',
                rawValue: r.castleAid4v4Sec,
                formattedValue: `${fmt2(r.castleAid4v4Sec)} 秒`,
                unit: '秒',
                decimals: 2,
                direction: 'lower-better',
                baselineId: null,
                deltaRaw: null,
                standaloneReason: NON_KNIGHT_STANDALONE_REASON,
              },
          secondary: [
            isKnightLine
              ? {
                  key: 'castleHp',
                  label: '生命',
                  rawValue: r.castleHp,
                  formattedValue: `${fmt0(r.castleHp)} HP`,
                  unit: 'HP',
                  decimals: 0,
                  direction: 'higher-better',
                  baselineId: 'pocket-knight',
                  deltaRaw: r.castleHp - stage1.vanillaKnightHp,
                }
              : {
                  key: 'castleHp',
                  label: '生命',
                  rawValue: r.castleHp,
                  formattedValue: `${fmt0(r.castleHp)} HP`,
                  unit: 'HP',
                  decimals: 0,
                  direction: 'higher-better',
                  baselineId: null,
                  deltaRaw: null,
                  standaloneReason: NON_KNIGHT_STANDALONE_REASON,
                },
          ],
          subNote: `${r.castleUnitZh} · 甲 ${r.castleMa}/${r.castlePa}`,
        }
      : {
          kind: 'numeric',
          primary: isKnightLine
            ? {
                key: 'castleHp',
                rawValue: r.castleHp,
                formattedValue: `${fmt0(r.castleHp)} HP`,
                unit: 'HP',
                decimals: 0,
                direction: 'higher-better',
                baselineId: 'pocket-knight',
                deltaRaw: r.castleHp - stage1.vanillaKnightHp,
              }
            : {
                key: 'castleHp',
                rawValue: r.castleHp,
                formattedValue: `${fmt0(r.castleHp)} HP`,
                unit: 'HP',
                decimals: 0,
                direction: 'higher-better',
                baselineId: null,
                deltaRaw: null,
                standaloneReason: NON_KNIGHT_STANDALONE_REASON,
              },
          subNote: `${r.castleUnitZh} · 甲 ${r.castleMa}/${r.castlePa}`,
        };

    const hlEv = evidenceByCiv.get(r.civEn) ?? [];
    const baseEv = buildArabiaPocketRowEvidence(r);
    const relevanceScore = (FEATURED_CIVS.has(r.civEn) ? 60 : 0)
      + (r.tier === 'B4' || r.tier === 'B5' ? 30 : 0)
      + (r.castleHp > stage1.vanillaKnightHp ? 20 : 0)
      + (r.feudalTrainSec < baseFeudalTrain ? 25 : 0);

    return {
      civEn: r.civEn,
      civZh: r.civZh,
      py: civObj?.py,
      pyi: civObj?.pyi,
      mechanism: mechParts.join('；'),
      featured: FEATURED_CIVS.has(r.civEn) || r.tier === 'B4' || r.tier === 'B5',
      groupKeys: [r.tier],
      relevanceScore,
      cells: { feudal: feudalCell, castle: castleCell },
      sideBadges,
      evidenceItems: hlEv.length > 0 ? [...hlEv, baseEv] : [baseEv],
    };
  });

  return {
    title: '换个文明会怎样',
    subtitle: '选行只换己方文明。',
    activeConditionLine: routeReady && stage1.ally4v4Tiles !== null
      ? `固定 4v4 中路至同侧己边（${fmt2(stage1.ally4v4Tiles)} 格）· 封建免费科技 / 城堡可用满科技`
      : '固定 4v4 中路至同侧己边 · 封建免费科技 / 城堡可用满科技',
    axisOrScopeLine: 'B1–B5 依次为 29 / 2 / 10 / 9 / 6 国；法兰克缺血统但实算 120 HP，非骑士单列不套用骑士基准差。',
    scopeBanner,
    baselines,
    columns: [feudalCol, castleCol],
    groupFilters: [
      { key: 'B1', label: 'B1' },
      { key: 'B2', label: 'B2' },
      { key: 'B3', label: 'B3' },
      { key: 'B4', label: 'B4' },
      { key: 'B5', label: 'B5' },
    ],
    rows,
    initialVisibleCount: 7,
  };
}
