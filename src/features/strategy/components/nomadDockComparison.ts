/**
 * 游牧专题一「抢海渔业账」56 国定量比较表构建器（issue 2683，纯函数）。
 * 显式传入当前有效水路距离（缺样本为 null，绝不硬回退 3.71）；4 船同距离白板独立取值。
 */
import type { Core } from '../../../data';
import { getTopicContent } from '../../../data/mapStrategies';
import { evaluateFarmFoodForKnown } from '../../../domain/foodAmountFacts';
import {
  buildNomadDockMatrix56,
  buildNomadDockRowEvidence,
  computeDarkAgeDeepFishRates,
  solveDockWoodPaybackMinutes,
} from '../../../domain/strategyNomadDock';
import type { Trees } from '../../../domain/types';
import { fmt2, groupEvidenceByCiv } from '../strategyFormatHelpers';
import type {
  StrategyCivComparisonBadge,
  StrategyCivComparisonCell,
  StrategyCivComparisonModel,
  StrategyCivComparisonRow,
  StrategyEvidenceDisclosureItem,
} from '../strategyWorkbenchContract';

const NBSP = '\u00A0';
const fmtWood = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));
const bindUnits = (s: string): string =>
  s.replace(/(\d(?:[.,]\d+)?)\s+(秒|分钟|分|格|木|石|金|食|资|人|民|名|艘|条|头|件|国|台|下|座|HP)/gu, `$1${NBSP}$2`);

export interface NomadDockComparisonOptions {
  readonly core: Core;
  readonly trees: Trees;
  readonly effectiveFishDist: number | null;
  readonly distInvalid: boolean;
  readonly sizeInvalid?: boolean;
  readonly onFocusFishDist: () => void;
}

export function buildNomadDockComparisonModel({
  core,
  trees,
  effectiveFishDist,
  distInvalid,
  sizeInvalid = false,
  onFocusFishDist,
}: NomadDockComparisonOptions): StrategyCivComparisonModel {
  const topicContent = getTopicContent('nomad', 'dock-boom')!;
  const blockedDist = distInvalid || sizeInvalid;
  const queryDist = blockedDist ? null : effectiveFishDist;
  const matrix = buildNomadDockMatrix56(core, trees, queryDist);
  const evMap = groupEvidenceByCiv(topicContent.highlights, core, trees, 1);

  const baseDockWood = core.buildingById[45]?.cost.Wood ?? 150;
  const baseBoatWood = core.unitById[13]?.cost.Wood ?? 75;
  const baseTotalWood4 = baseDockWood + 4 * baseBoatWood;
  const baseTt = core.unitById[13]?.tt ?? 40;
  const farmFoodRes = evaluateFarmFoodForKnown({ core, trees }, '', new Set());
  const farmFood = farmFoodRes.value !== null && farmFoodRes.value > 0 ? farmFoodRes.value : 175;
  const farmWood = core.buildingById[50]?.cost.Wood ?? 60;

  const baseRates = queryDist !== null ? computeDarkAgeDeepFishRates('', queryDist) : null;
  const basePayback4 = baseRates
    ? solveDockWoodPaybackMinutes(4, baseTt, baseRates.foodPerShipPerMin, farmWood, farmFood, baseTotalWood4)
    : null;
  const basePaybackFmt = basePayback4 !== null ? fmt2(basePayback4) : null;

  const rows: StrategyCivComparisonRow[] = matrix.map((r) => {
    const eps = basePayback4 !== null ? Number.EPSILON * Math.max(1, Math.abs(basePayback4)) : 1e-12;
    const isFaster = r.payback4Min !== null && basePayback4 !== null && r.payback4Min < basePayback4 - eps;
    const hasGoldSide = r.goldPerShipPerMin > 0;
    const hasWoodDiscount = r.totalWood4 < baseTotalWood4 - 1e-9;
    const hasTrainBonus = r.trainTimeSec < baseTt - 1e-6;
    const hasEcoOrFish = queryDist !== null ? isFaster || hasGoldSide : hasWoodDiscount || hasTrainBonus || hasGoldSide;

    let paybackCell: StrategyCivComparisonCell;
    let tinyFastDetail: string | null = null;
    if (queryDist === null || r.payback4Min === null || basePayback4 === null) {
      paybackCell = {
        kind: 'na',
        notApplicableReason: sizeInvalid ? '规模参数待修正' : distInvalid ? '鱼距参数待修正' : '缺水路距离样本',
      };
    } else {
      const deltaRaw = r.payback4Min - basePayback4;
      const rowFmt = fmt2(r.payback4Min);
      const isTinyFast = deltaRaw < -eps && Math.abs(deltaRaw) < 0.01 && rowFmt === basePaybackFmt;
      if (isTinyFast) {
        tinyFastDetail = `未舍入四位：${r.payback4Min.toFixed(4)} 对 ${basePayback4.toFixed(4)}${NBSP}分`;
      }
      paybackCell = {
        kind: 'numeric',
        primary: {
          key: 'payback4',
          rawValue: r.payback4Min,
          formattedValue: `${rowFmt}${NBSP}分`,
          unit: '分',
          decimals: 2,
          minDisplayStep: 0.01,
          direction: 'lower-better',
          baselineId: 'dock-4-base',
          deltaRaw,
        },
        ...(isTinyFast ? { subNote: `快不到 0.01${NBSP}分` } : {}),
      };
    }

    const costCell: StrategyCivComparisonCell = {
      kind: 'numeric',
      primary: {
        key: 'totalWood4',
        rawValue: r.totalWood4,
        formattedValue: `${fmtWood(r.totalWood4)}${NBSP}木`,
        unit: '木',
        decimals: 1,
        minDisplayStep: 0.1,
        direction: 'lower-better',
        baselineId: 'dock-4-base',
        deltaRaw: r.totalWood4 - baseTotalWood4,
      },
      ...(r.foodPerShipPerMin !== null && baseRates !== null
        ? {
            secondary: [
              {
                key: 'foodPerShip',
                label: '单船产食',
                rawValue: r.foodPerShipPerMin,
                formattedValue: `${fmt2(r.foodPerShipPerMin)}${NBSP}食/分`,
                unit: '食/分',
                decimals: 2,
                minDisplayStep: 0.01,
                direction: 'higher-better' as const,
                baselineId: 'dock-4-base',
                deltaRaw: r.foodPerShipPerMin - baseRates.foodPerShipPerMin,
              },
            ],
          }
        : { subNote: '单船产食待水路距离' }),
    };

    const sideBadges: StrategyCivComparisonBadge[] = [];
    if (hasGoldSide) {
      sideBadges.push({
        label: `附产 +${fmt2(r.goldPerShipPerMin)}${NBSP}金/分/船`,
        detail: '不计入省木回本',
        kind: 'side-yield',
      });
    }
    if (!r.hasDemoRaft) {
      sideBadges.push({
        label: '无爆破筏',
        detail: r.uniqueWarships.join('、') || undefined,
        kind: 'system',
      });
    }
    if (r.civEn === 'Malay') {
      sideBadges.push({ label: '养鱼场封建起', detail: '不计入黑暗回本', kind: 'neutral' });
    }
    if (r.teamDockDiscountApplied) {
      const dockDiscountPct = baseDockWood > 0 ? Math.round((1 - r.dockWood / baseDockWood) * 100) : 0;
      sideBadges.push({
        label: `团队船坞省木 ${dockDiscountPct}%`,
        detail: `黑暗时代起生效，渔船仍为 ${fmtWood(r.boatWood)}${NBSP}木`,
        kind: 'neutral',
      });
    }

    const groupKeys: string[] = [];
    if (queryDist !== null && hasEcoOrFish) groupKeys.push('fish-bonus');
    if (hasGoldSide) groupKeys.push('gold-side');
    if (!r.hasDemoRaft) groupKeys.push('no-demo');

    const mechParts: string[] = r.teamDockDiscountApplied
      ? [`船坞 ${fmtWood(r.dockWood)}${NBSP}木 · 渔船 ${fmtWood(r.boatWood)}${NBSP}木 · 团队折扣自黑暗时代起生效`]
      : [`坞 ${fmtWood(r.dockWood)} / 船 ${fmtWood(r.boatWood)}${NBSP}木`];
    if (hasTrainBonus) mechParts.push(`训练 ${fmt2(r.trainTimeSec)}${NBSP}秒`);
    if (hasGoldSide) mechParts.push('附产金单列，不抵木耗');
    if (r.civEn === 'Malay') mechParts.push('养鱼场封建起适用');
    if (!r.hasDemoRaft && r.uniqueWarships.length > 0) {
      mechParts.push(`独舰：${r.uniqueWarships.join('、')} · 大型战舰${r.hasGalleon ? '有' : '无'}`);
    } else if (isFaster && !hasWoodDiscount && !hasTrainBonus) {
      mechParts.push(tinyFastDetail ? '渔业微幅提速（未舍入领先）' : '深海鱼采集效率更高');
    }

    const baseEv = buildNomadDockRowEvidence(r);
    const mergedEv: StrategyEvidenceDisclosureItem[] = (
      queryDist === null
        ? [baseEv]
        : [...(evMap.get(r.civEn) ?? []), baseEv]
    ).map((e) => ({ ...e, condition: bindUnits(e.condition), dataBasis: bindUnits(e.dataBasis) }));
    if (tinyFastDetail) {
      mergedEv.push({
        id: `precision:${r.civEn}`,
        subject: `${r.civZh}未舍入回本差值`,
        condition: `黑暗时代 1${NBSP}坞 4${NBSP}船，水路 ${fmt2(queryDist!)}${NBSP}格`,
        dataBasis: `${tinyFastDetail}（差值 ${(r.payback4Min! - basePayback4!).toFixed(6)}${NBSP}分）。`,
        version: 'DE Update 188329',
        sourceLabel: '游戏数据深海鱼采集倍率与分段线性求解',
        participates: 'calculated',
      });
    }

    const relevanceScore =
      (isFaster ? 80 + Math.round(((basePayback4 ?? 0) - (r.payback4Min ?? 0)) * 100) : 0) +
      (hasGoldSide ? 60 : 0) +
      (hasWoodDiscount || hasTrainBonus ? 40 : 0) +
      (!r.hasDemoRaft ? 20 : 0) +
      (r.civEn === 'Malay' ? 10 : 0);

    return {
      civEn: r.civEn,
      civZh: r.civZh,
      mechanism: mechParts.join(' · '),
      conditionNote: `训练 ${fmt2(r.trainTimeSec)}${NBSP}秒 · 大型战舰${r.hasGalleon ? '有' : '无'} · 大帆船${r.hasCarrack ? '有' : '无'}${r.hasDragonShip ? ' · 龙舟' : ''} · 造船匠${r.hasShipwright ? '有' : '无'} · 外板平接船体${r.hasCarvelHull ? '有' : '无'}${r.hasClinkerConstruction ? '' : ' · 无鱼鳞式建造法'}`,
      featured: queryDist !== null ? hasEcoOrFish : hasWoodDiscount || hasTrainBonus,
      groupKeys,
      relevanceScore,
      cells: {
        payback4: paybackCell,
        costAndRate: costCell,
      },
      ...(sideBadges.length > 0 ? { sideBadges } : {}),
      evidenceItems: mergedEv,
    };
  });

  const distLabel = sizeInvalid
    ? '规模待修正（样本不可用）'
    : distInvalid
      ? '待修正'
      : queryDist !== null
        ? `${fmt2(queryDist)}${NBSP}格`
        : '缺样本';

  const groupFilters = [
    ...(queryDist !== null ? [{ key: 'fish-bonus', label: '有渔业/经济加成' }] : []),
    ...(queryDist !== null ? [{ key: 'gold-side', label: '附产黄金' }] : []),
    { key: 'no-demo', label: '无爆破筏' },
  ];

  // scopeBanner 在参数错误时用 status='ready'，避免与顶部壳层横幅同时触发两个 role="alert"（与竞技场专题一致）。
  return {
    title: '换个文明会怎样',
    subtitle: `选行只换己方文明，比较表固定按 1${NBSP}坞 4${NBSP}船同距离结算。`,
    activeConditionLine: `黑暗时代，1${NBSP}坞 4${NBSP}船，水路 ${distLabel}。从船坞完工算起，附产金单列。`,
    axisOrScopeLine: '回本与木耗越低越好，单船产食越高越好。附产黄金不计入省木回本。',
    ...(queryDist === null
      ? {
          scopeBanner: {
            message: sizeInvalid
              ? '当前对局规模参数无效，样本鱼距不可用，已暂停 4\u00A0船回本与产食对比（保留确定木耗与训练时间）。'
              : distInvalid
                ? '当前鱼距参数无效，已暂停 4\u00A0船回本与产食对比（保留确定木耗与训练时间）。'
                : '缺少同规模鱼距样本，已暂停回本与产食对比；可保留木耗核对或手动填写水路距离。',
            status: blockedDist ? ('ready' as const) : ('loading' as const),
            ...(blockedDist ? {} : { onRetry: onFocusFishDist }),
          },
        }
      : {}),
    baselines: [
      {
        id: 'dock-4-base',
        label: '白板基准',
        conditionSummary:
          basePayback4 !== null && baseRates !== null
            ? `1${NBSP}坞 4${NBSP}船 ${fmtWood(baseTotalWood4)}${NBSP}木 / 训练 ${fmt2(baseTt)}${NBSP}秒 / 单船 ${fmt2(baseRates.foodPerShipPerMin)}${NBSP}食/分 / 回本 ${fmt2(basePayback4)}${NBSP}分`
            : `1${NBSP}坞 4${NBSP}船 ${fmtWood(baseTotalWood4)}${NBSP}木 / 训练 ${fmt2(baseTt)}${NBSP}秒（${sizeInvalid ? '规模待修正，暂不算产食与回本' : distInvalid ? '鱼距待修正' : '待水路距离'}）`,
        valuesByMetric: {
          payback4: basePayback4,
          totalWood4: baseTotalWood4,
          foodPerShip: baseRates?.foodPerShipPerMin ?? null,
        },
        formattedByMetric: {
          payback4: basePayback4 !== null ? `${fmt2(basePayback4)}${NBSP}分` : '—',
          totalWood4: `${fmtWood(baseTotalWood4)}${NBSP}木`,
          foodPerShip: baseRates !== null ? `${fmt2(baseRates.foodPerShipPerMin)}${NBSP}食/分` : '—',
        },
      },
    ],
    columns: [
      {
        key: 'payback4',
        label: `4${NBSP}船回本`,
        hint: '用时越短越好',
        primaryKind: 'numeric',
        primaryMetricKey: 'payback4',
        unit: '分',
        decimals: 2,
        direction: 'lower-better',
      },
      {
        key: 'costAndRate',
        label: '木耗与单船产食',
        hint: '木耗越低、产食越高越好',
        primaryKind: 'numeric',
        primaryMetricKey: 'totalWood4',
        unit: '木',
        decimals: 1,
        direction: 'lower-better',
      },
    ],
    groupFilters,
    rows,
    initialVisibleCount: 7,
  };
}
