/**
 * 阿拉伯开放快攻转金 56 国定量比较表组装器（issue 2682）。
 * 固定 1v1 · 4 人 · 30 秒 · 仅免费经济科；停采/转矿金损强制项级 neutral: true 且无差值；
 * 同规模（1v1）失败绝不透传空目标 onRetryBaseline。
 */
import { civByEn, type Core } from '../../../data';
import type { MapMatchSize, MapPhysicalModel } from '../../../domain/mapModelTypes';
import { calculateTravelTime, createMapAnalysisContext } from '../../../domain/mapTravelCore';
import { gatherModel } from '../../../domain/realCost';
import {
  buildArabiaFeudalMatrix56,
  buildArabiaFeudalRowEvidence,
  type ArabiaFeudalMatrixRow,
} from '../../../domain/strategyArabiaFeudal';
import { toWalkableOnlyDistance } from '../../../domain/strategyMatrixHelpers';
import type { Trees } from '../../../domain/types';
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

const fmt2 = (n: number): string => n.toFixed(2);
const NEUTRAL_GOLD_LOSS_REASON = '采金越快，同样停工时间少采的金越多，不作优劣比较。';

const FEATURED_CIVS: ReadonlySet<string> = new Set([
  'Turks', 'Bohemians', 'Malians', 'Vikings', 'Aztecs', 'Romans',
  'Berbers', 'Mayans', 'Cumans', 'Franks', 'Incas', 'Tupi',
]);

export interface ArabiaFeudalStage1 {
  readonly rawRows: readonly ArabiaFeudalMatrixRow[];
  readonly vanillaGoldPerMin: number;
  readonly vanillaRelocSec: number | null;
  readonly vanillaScoutSecByUnit: Readonly<Record<448 | 751 | 2550, number | null>>;
  readonly hasMarchDist: boolean;
  readonly hasRelocDist: boolean;
}

export function computeArabiaFeudalStage1(
  core: Core,
  trees: Trees,
  effective1v1Model: MapPhysicalModel | null,
): ArabiaFeudalStage1 {
  const rawRows = buildArabiaFeudalMatrix56(core, trees, effective1v1Model);
  const ctx = createMapAnalysisContext(core, trees);
  const marchDist = toWalkableOnlyDistance(effective1v1Model?.distances.ownTcToEnemyTcTiles);
  const relocDist = toWalkableOnlyDistance(effective1v1Model?.distances.mainGoldToSecondaryGoldTiles);

  const scoutSec = (unitId: 448 | 751 | 2550): number | null => {
    if (!marchDist) return null;
    const tr = calculateTravelTime(ctx, {
      mode: 'one_way',
      outbound: { unitId, civ: '', age: 2, distance: marchDist, techIds: [] },
    });
    return tr.status === 'known' ? tr.gameSeconds?.typical ?? null : null;
  };

  const vanillaScoutSecByUnit: Record<448 | 751 | 2550, number | null> = {
    448: scoutSec(448),
    751: scoutSec(751),
    2550: scoutSec(2550),
  };

  const vanillaGoldPerMin = gatherModel(2, '', { techIds: new Set(), walkTiles: 3 }).rate.gold * 60;
  const vanillaRelocSec = relocDist
    ? (calculateTravelTime(ctx, {
        mode: 'one_way',
        outbound: { unitId: 83, civ: '', age: 2, distance: relocDist, techIds: [] },
      }).gameSeconds?.typical ?? null)
    : null;

  return {
    rawRows,
    vanillaGoldPerMin,
    vanillaRelocSec,
    vanillaScoutSecByUnit,
    hasMarchDist: marchDist !== null,
    hasRelocDist: relocDist !== null,
  };
}

export function assembleArabiaFeudalComparisonModel(opts: {
  readonly stage1: ArabiaFeudalStage1;
  readonly currentSize: MapMatchSize;
  readonly effective1v1Status: StrategyLoadStatus | undefined;
  readonly isCrossSize: boolean;
  readonly onRetryBaseline?: () => void;
  readonly evidenceByCiv: ReadonlyMap<string, readonly StrategyEvidenceDisclosureItem[]>;
}): StrategyCivComparisonModel {
  const { stage1, currentSize, effective1v1Status, isCrossSize, onRetryBaseline, evidenceByCiv } = opts;
  const bannerStatus = mapLoadStatusToScopeBannerStatus(effective1v1Status);
  const routeReady = bannerStatus === 'ready' && stage1.hasMarchDist;
  const relocReady = bannerStatus === 'ready' && stage1.hasRelocDist;

  let scopeBanner: StrategyCivComparisonScopeBanner | undefined;
  if (bannerStatus === 'loading') {
    scopeBanner = {
      status: 'loading',
      message: '正在读取 1v1 路线样本… 保留当前方案，暂不显示横向接敌与转矿秒数。',
    };
  } else if (bannerStatus === 'error') {
    // P1-3：同规模失败绝不传空目标 onRetryBaseline，引导使用页顶主横幅重试
    scopeBanner = isCrossSize
      ? {
          status: 'error',
          message: '1v1 路线样本暂时无法读取。保留当前方案，暂不显示横向接敌与转矿秒数。',
          ...(onRetryBaseline ? { onRetry: onRetryBaseline } : {}),
        }
      : {
          status: 'error',
          message: '1v1 路线样本暂时无法读取。请使用页顶地图加载失败横幅中的「重试」按钮恢复，暂不显示横向接敌与转矿秒数。',
        };
  } else if (!stage1.hasMarchDist || !stage1.hasRelocDist) {
    scopeBanner = {
      status: 'ready',
      message: '缺少部分 1v1 可通行路线。保留当前方案与采金率，缺项暂不显示秒数。',
    };
  } else if (isCrossSize) {
    scopeBanner = {
      status: 'ready',
      message: `固定按 1v1 中位路线横向比较。当前方案为 ${currentSize}。`,
    };
  }

  const baselines: StrategyCivComparisonBaseline[] = [
    {
      id: 'feudal-scout',
      label: '白板斥候（448）',
      conditionSummary: `1v1 中位${stage1.vanillaScoutSecByUnit[448] !== null ? ` ${fmt2(stage1.vanillaScoutSecByUnit[448])} 秒` : '待加载'}`,
      valuesByMetric: { marchP50Sec: routeReady ? stage1.vanillaScoutSecByUnit[448] : null },
      formattedByMetric: { marchP50Sec: routeReady && stage1.vanillaScoutSecByUnit[448] !== null ? `${fmt2(stage1.vanillaScoutSecByUnit[448])} 秒` : '待加载' },
    },
    {
      id: 'feudal-eagle',
      label: '白板鹰斥候（751）',
      conditionSummary: `1v1 中位${stage1.vanillaScoutSecByUnit[751] !== null ? ` ${fmt2(stage1.vanillaScoutSecByUnit[751])} 秒` : '待加载'}`,
      valuesByMetric: { marchP50Sec: routeReady ? stage1.vanillaScoutSecByUnit[751] : null },
      formattedByMetric: { marchP50Sec: routeReady && stage1.vanillaScoutSecByUnit[751] !== null ? `${fmt2(stage1.vanillaScoutSecByUnit[751])} 秒` : '待加载' },
    },
    {
      id: 'feudal-champi',
      label: '白板蔷琵斥候（2550）',
      conditionSummary: `1v1 中位${stage1.vanillaScoutSecByUnit[2550] !== null ? ` ${fmt2(stage1.vanillaScoutSecByUnit[2550])} 秒` : '待加载'}`,
      valuesByMetric: { marchP50Sec: routeReady ? stage1.vanillaScoutSecByUnit[2550] : null },
      formattedByMetric: { marchP50Sec: routeReady && stage1.vanillaScoutSecByUnit[2550] !== null ? `${fmt2(stage1.vanillaScoutSecByUnit[2550])} 秒` : '待加载' },
    },
    {
      id: 'feudal-eco',
      label: '白板采金与转矿',
      conditionSummary: `采金 ${fmt2(stage1.vanillaGoldPerMin)} 金/分${relocReady && stage1.vanillaRelocSec !== null ? ` · 转矿 ${fmt2(stage1.vanillaRelocSec)} 秒` : ''}`,
      valuesByMetric: {
        goldPerMin: stage1.vanillaGoldPerMin,
        relocSec: relocReady ? stage1.vanillaRelocSec : null,
      },
      formattedByMetric: {
        goldPerMin: `${fmt2(stage1.vanillaGoldPerMin)} 金/分`,
        relocSec: relocReady && stage1.vanillaRelocSec !== null ? `${fmt2(stage1.vanillaRelocSec)} 秒` : '待加载',
      },
    },
  ];

  const marchCol: StrategyCivComparisonColumn = {
    key: 'march',
    label: '侦察接敌',
    hint: '分斥候、鹰斥候、蔷琵斥候三套同系基准，越短越快。',
    primaryKind: 'numeric',
    primaryMetricKey: 'marchP50Sec',
    unit: '秒',
    decimals: 2,
    direction: 'lower-better',
    sortable: routeReady,
  };

  const ecoCol: StrategyCivComparisonColumn = {
    key: 'eco',
    label: '采金与转矿',
    hint: '采金率越高越快；少采金损（躲城/转矿）强制中性。',
    primaryKind: 'numeric',
    primaryMetricKey: 'goldPerMin',
    unit: '金/分',
    decimals: 2,
    direction: 'higher-better',
    sortable: true,
  };

  const rows: StrategyCivComparisonRow[] = stage1.rawRows.map((r) => {
    const civObj = civByEn(r.civEn);
    const scoutKey = r.scoutUnitId === 751 ? 'eagle' : r.scoutUnitId === 2550 ? 'champi' : 'scout';
    const baselineId = r.scoutUnitId === 751 ? 'feudal-eagle' : r.scoutUnitId === 2550 ? 'feudal-champi' : 'feudal-scout';
    const baseMarch = stage1.vanillaScoutSecByUnit[r.scoutUnitId];
    const fasterGold = r.goldPerMin - stage1.vanillaGoldPerMin > 1e-4;

    const groupKeys: string[] = [scoutKey];
    if (scoutKey !== 'scout') groupKeys.push('americas');
    if (!r.hasMenAtArms) groupKeys.push('no-maa');
    if (fasterGold) groupKeys.push('fast-gold');

    const sideBadges: StrategyCivComparisonBadge[] = [];
    if (scoutKey === 'eagle') sideBadges.push({ label: '鹰斥候', kind: 'system' });
    if (scoutKey === 'champi') sideBadges.push({ label: '蔷琵斥候', kind: 'system' });
    if (!r.hasMenAtArms) sideBadges.push({ label: '无武士', kind: 'neutral' });
    if (r.hasFreeGoldMining) sideBadges.push({ label: '免费采金术', kind: 'unlock' });
    if (r.hasFreeWheelbarrow) sideBadges.push({ label: '免费独轮推车', kind: 'unlock' });

    const mechParts: string[] = [];
    if (r.hasFreeGoldMining) mechParts.push('采金术免费生效');
    if (r.hasFreeWheelbarrow) mechParts.push('独轮推车免费生效，村民更快');
    if (r.civEn === 'Turks') mechParts.push('采金效率显著高于白板');
    if (r.civEn === 'Cumans') mechParts.push('斥候移速更快');
    if (r.civEn === 'Berbers') mechParts.push('村民移速更高，转矿更省时');
    if (mechParts.length === 0) {
      mechParts.push(`${r.scoutUnitZh} · ${r.hasMenAtArms ? '封建可出武士' : '无武士'}`);
    }

    const marchCell: StrategyCivComparisonCell = routeReady && r.marchP50Sec !== null && baseMarch !== null
      ? {
          kind: 'numeric',
          primary: {
            key: 'marchP50Sec',
            rawValue: r.marchP50Sec,
            formattedValue: `${fmt2(r.marchP50Sec)} 秒`,
            unit: '秒',
            decimals: 2,
            direction: 'lower-better',
            baselineId,
            deltaRaw: r.marchP50Sec - baseMarch,
          },
          subNote: `按${r.scoutUnitZh}同系基准`,
        }
      : {
          kind: 'na',
          notApplicableReason: bannerStatus === 'loading'
            ? '正在读取 1v1 样本'
            : bannerStatus === 'error'
              ? '1v1 样本暂不可用'
              : '缺少 1v1 可通行距离',
        };

    const ecoSecondary = [
      ...(relocReady && r.relocSec !== null && stage1.vanillaRelocSec !== null
        ? [{
            key: 'relocSec',
            label: '转矿单程',
            rawValue: r.relocSec,
            formattedValue: `${fmt2(r.relocSec)} 秒`,
            unit: '秒',
            decimals: 2 as const,
            direction: 'lower-better' as const,
            baselineId: 'feudal-eco',
            deltaRaw: r.relocSec - stage1.vanillaRelocSec,
          }]
        : []),
      {
        key: 'hide30Loss',
        label: '躲 30 秒少采',
        rawValue: r.hide30LossGold,
        formattedValue: `${fmt2(r.hide30LossGold)} 金`,
        unit: '金',
        decimals: 2 as const,
        direction: 'neutral' as const,
        baselineId: null,
        deltaRaw: null,
        neutral: true,
        neutralReason: NEUTRAL_GOLD_LOSS_REASON,
      },
      ...(relocReady && r.relocLossGold !== null
        ? [{
            key: 'relocLoss',
            label: '转矿少采',
            rawValue: r.relocLossGold,
            formattedValue: `${fmt2(r.relocLossGold)} 金`,
            unit: '金',
            decimals: 2 as const,
            direction: 'neutral' as const,
            baselineId: null,
            deltaRaw: null,
            neutral: true,
            neutralReason: NEUTRAL_GOLD_LOSS_REASON,
          }]
        : []),
    ];

    const ecoCell: StrategyCivComparisonCell = {
      kind: 'numeric',
      primary: {
        key: 'goldPerMin',
        rawValue: r.goldPerMin,
        formattedValue: `${fmt2(r.goldPerMin)} 金/分`,
        unit: '金/分',
        decimals: 2,
        minDisplayStep: 0.01,
        direction: 'higher-better',
        baselineId: 'feudal-eco',
        deltaRaw: r.goldPerMin - stage1.vanillaGoldPerMin,
      },
      secondary: ecoSecondary,
    };

    const hlEv = evidenceByCiv.get(r.civEn) ?? [];
    const baseEv = buildArabiaFeudalRowEvidence(r);
    const fastMarch = routeReady && r.marchP50Sec !== null && baseMarch !== null && baseMarch - r.marchP50Sec > 0.05;
    const relevanceScore = (fasterGold ? 80 : 0) + (fastMarch ? 70 : 0) + (FEATURED_CIVS.has(r.civEn) ? 40 : 0);

    return {
      civEn: r.civEn,
      civZh: r.civZh,
      py: civObj?.py,
      pyi: civObj?.pyi,
      mechanism: mechParts.join('；'),
      featured: fasterGold || fastMarch || FEATURED_CIVS.has(r.civEn),
      groupKeys,
      relevanceScore,
      cells: { march: marchCell, eco: ecoCell },
      sideBadges,
      evidenceItems: hlEv.length > 0 ? [...hlEv, baseEv] : [baseEv],
    };
  });

  return {
    title: '换个文明会怎样',
    subtitle: '选行只换己方文明。',
    activeConditionLine: '固定 1v1 中位路程 · 4 人停工 30 秒 · 仅免费经济科（不随上方兵种与停工时长改变）',
    axisOrScopeLine: '少采依次为躲城、转矿。采金越快，同样时间少采的金越多，故两项金损仅作中性展示、无优劣差值。',
    ...(scopeBanner ? { scopeBanner } : {}),
    baselines,
    columns: [marchCol, ecoCol],
    groupFilters: [
      { key: 'fast-gold', label: '采金更快' },
      { key: 'scout', label: '斥候骑兵' },
      { key: 'eagle', label: '鹰斥候' },
      { key: 'champi', label: '蔷琵斥候' },
      { key: 'americas', label: '美洲' },
      { key: 'no-maa', label: '无武士' },
    ],
    rows,
    initialVisibleCount: 7,
  };
}
