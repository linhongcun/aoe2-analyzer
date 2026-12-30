/**
 * 黑森林专题二「薄林切林路线与突入」56 国定量比较表构建器（issue 2683，纯函数）。
 * 固定以帝王时代（Age 4）统一比价：中投 50 国与重火箭 4 国分体系基准，匈奴/土耳其单点切树标 na。
 */
import type { Core } from '../../../data';
import { ARMY_RESEARCH } from '../../../data/armyResearch';
import { getTopicContent } from '../../../data/mapStrategies';
import {
  buildBfTreeCutMatrix56,
  buildBfTreeCutRowEvidence,
  computeTreeCutCoverageStats,
} from '../../../domain/strategyBlackForestTreeCut';
import type { Cost, Trees } from '../../../domain/types';
import { fmt0, fmt1, groupEvidenceByCiv } from '../strategyFormatHelpers';
import type {
  StrategyCivComparisonBadge,
  StrategyCivComparisonCell,
  StrategyCivComparisonModel,
  StrategyCivComparisonRow,
} from '../strategyWorkbenchContract';

const EPS = 1e-9;
const NBSP = '\u00A0';
const bindUnits = (s: string): string =>
  s.replace(/(\d(?:[.,]\d+)?)\s+(秒|分钟|分|格|木|石|金|食|资|人|民|名|艘|条|头|件|国|台|下|座|HP)/gu, `$1${NBSP}$2`);

function sumCost(cost: Cost): number {
  return (cost.Food ?? 0) + (cost.Wood ?? 0) + (cost.Gold ?? 0) + (cost.Stone ?? 0);
}

function sumResearchNodeCost(techId: number): number {
  const node = ARMY_RESEARCH.nodes[String(techId)];
  if (!node) return 0;
  return node.cost.reduce((acc, entry) => acc + (typeof entry[1] === 'number' ? entry[1] : 0), 0);
}

function fmtCostVal(n: number): string {
  return Number.isInteger(n) ? fmt0(n) : n.toLocaleString('zh-CN', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
}

interface SystemBaseline {
  readonly id: string;
  readonly upgTotal: number;
  readonly upgTimeSec: number;
  readonly singleTotal: number;
}

function readSystemBaseline(core: Core, id: string, techId: number, unitId: number): SystemBaseline {
  const upgTotal = sumResearchNodeCost(techId);
  const upgTimeSec = ARMY_RESEARCH.nodes[String(techId)]?.time ?? 75;
  const singleTotal = sumCost(core.unitById[unitId]?.cost ?? {});
  return { id, upgTotal, upgTimeSec, singleTotal };
}

export function buildBlackForestTreeCutComparisonModel(
  core: Core,
  trees: Trees,
): StrategyCivComparisonModel {
  const topicContent = getTopicContent('black-forest', 'tree-cut')!;
  const matrix = buildBfTreeCutMatrix56(core, trees, 4);
  const castleSet = new Set(computeTreeCutCoverageStats(core, trees, 3).unionCivs);
  const evMap = groupEvidenceByCiv(topicContent.highlights, core, trees, 4);

  const onagerBase = readSystemBaseline(core, 'onager-550', 257, 550);
  const hrcBase = readSystemBaseline(core, 'heavy-rocket-1907', 980, 1907);

  const rows: StrategyCivComparisonRow[] = matrix.map((r) => {
    const firstLabel = r.routeLabels[0] ?? '';
    const isOnager = firstLabel === '中型投石车';
    const isHrc = firstLabel === '重型火箭推车';
    const isTrebOnly = !isOnager && !isHrc;
    const isCastleAvail = castleSet.has(r.civEn);
    const hasTraction = r.routeLabels.includes('牵引抛石机');

    const upgTotal = sumCost(r.primaryUpgradeCost);
    const singleTotal = sumCost(r.primarySingleCost);

    const routeCell: StrategyCivComparisonCell = isTrebOnly
      ? {
          kind: 'category',
          categoryLabel: '帝王 · 仅巨投单点',
          categoryTone: 'muted',
          sortRank: 3,
          subNote: '仅巨投单点切树（无面切）',
        }
      : isHrc
        ? {
            kind: 'category',
            categoryLabel: '帝王 · 重型火箭推车',
            categoryTone: 'accent',
            sortRank: 2,
            subNote: r.breakthroughUnits.length > 0 ? `突入：${r.breakthroughUnits.join('、')}` : undefined,
          }
        : {
            kind: 'category',
            categoryLabel: isCastleAvail ? '城堡 · 重弩战象 / 帝王 · 中投' : '帝王 · 中投',
            categoryTone: isCastleAvail ? 'good' : 'neutral',
            sortRank: isCastleAvail ? 0 : 1,
            subNote: isCastleAvail
              ? '城堡期只有高棉能切林（无需研发）'
              : r.breakthroughUnits.length > 0
                ? `突入：${r.breakthroughUnits.join('、')}`
                : undefined,
          };

    let aoeCell: StrategyCivComparisonCell;
    let hasCostDiff = false;
    if (isTrebOnly) {
      aoeCell = {
        kind: 'na',
        notApplicableReason: '无面切',
        subNote: '仅巨投单点切树（无面切）',
      };
    } else {
      const base = isHrc ? hrcBase : onagerBase;
      const dUpg = upgTotal - base.upgTotal;
      const dTime = r.primaryUpgradeTimeSec - base.upgTimeSec;
      const dSingle = singleTotal - base.singleTotal;
      hasCostDiff = Math.abs(dUpg) > EPS || Math.abs(dTime) > 0.05 || Math.abs(dSingle) > EPS;
      aoeCell = {
        kind: 'numeric',
        primary: {
          key: 'upgTotal',
          rawValue: upgTotal,
          formattedValue: `${fmt0(upgTotal)}${NBSP}资`,
          unit: '资',
          decimals: 0,
          minDisplayStep: 1,
          direction: 'lower-better',
          baselineId: base.id,
          deltaRaw: dUpg,
        },
        secondary: [
          {
            key: 'upgTimeSec',
            label: '研发',
            rawValue: r.primaryUpgradeTimeSec,
            formattedValue: `${fmt1(r.primaryUpgradeTimeSec)}${NBSP}秒`,
            unit: '秒',
            decimals: 1,
            minDisplayStep: 0.1,
            direction: 'lower-better',
            baselineId: base.id,
            deltaRaw: dTime,
          },
          {
            key: 'singleTotal',
            label: '单台',
            rawValue: singleTotal,
            formattedValue: `${fmtCostVal(singleTotal)}${NBSP}资`,
            unit: '资',
            decimals: 1,
            minDisplayStep: 0.1,
            direction: 'lower-better',
            baselineId: base.id,
            deltaRaw: dSingle,
          },
        ],
      };
    }

    const sideBadges: StrategyCivComparisonBadge[] = [];
    if (isCastleAvail) {
      sideBadges.push({ label: '城堡唯一可切', detail: '高棉城堡重弩战象无需研发', kind: 'unlock' });
    }
    if (hasTraction) {
      sideBadges.push({ label: '牵引抛石机', detail: '替代巨型投石机（蜀/魏/吴）', kind: 'system' });
    }

    const groupKeys: string[] = [];
    if (isOnager) groupKeys.push('onager');
    if (isHrc) groupKeys.push('heavy-rocket');
    if (isTrebOnly) groupKeys.push('treb-only');
    if (hasTraction) groupKeys.push('traction-treb');

    const mechParts: string[] = [];
    if (isCastleAvail) mechParts.push('城堡重弩战象直切，帝王兼有中投/重投');
    else if (isTrebOnly) mechParts.push('无中投/重投/火箭推车，仅巨投单点切树');
    else if (isHrc) mechParts.push(`重型火箭推车体系（${hasCostDiff ? '有费用或研发加成' : '标准成本'}）`);
    else mechParts.push(hasCostDiff ? '中型投石车体系（有升级或造价加成）' : '中型投石车标准体系');

    const hl = evMap.get(r.civEn) ?? [];
    const baseEv = buildBfTreeCutRowEvidence(r);
    const featured = isCastleAvail || isHrc || isTrebOnly || hasCostDiff || hasTraction || hl.length > 0;
    const relevanceScore =
      (isCastleAvail ? 100 : 0) +
      (hasCostDiff ? 50 : 0) +
      (isTrebOnly ? 40 : 0) +
      (isHrc ? 35 : 0) +
      (hasTraction ? 20 : 0) +
      (hl.length > 0 ? 10 : 0);

    return {
      civEn: r.civEn,
      civZh: r.civZh,
      mechanism: mechParts.join('；'),
      conditionNote: `共 ${r.routeCount}${NBSP}条帝王路线：${r.routeLabels.slice(0, 3).join('、')}${r.routeLabels.length > 3 ? '等' : ''}`,
      featured,
      groupKeys,
      relevanceScore,
      cells: {
        earliestRoute: routeCell,
        aoeUpgrade: aoeCell,
      },
      ...(sideBadges.length > 0 ? { sideBadges } : {}),
      evidenceItems: [...hl, baseEv].map((e) => ({ ...e, condition: bindUnits(e.condition), dataBasis: bindUnits(e.dataBasis) })),
    };
  });

  return {
    title: '换个文明会怎样',
    subtitle: '选行只换己方文明，切时代不改变本表帝王比价档。',
    activeConditionLine: '固定比价档：帝王时代（Age 4）统一比较；城堡期仅高棉可切林。',
    axisOrScopeLine: '按帝王时代切林路线横向比较；城堡期仅高棉可切林。后林切深未知，不比开路秒数。',
    baselines: [
      {
        id: onagerBase.id,
        label: '中投基准',
        conditionSummary: `50${NBSP}国：${fmt0(onagerBase.upgTotal)}${NBSP}资 / ${fmt1(onagerBase.upgTimeSec)}${NBSP}秒 / 单台 ${fmtCostVal(onagerBase.singleTotal)}${NBSP}资`,
        valuesByMetric: { upgTotal: onagerBase.upgTotal, upgTimeSec: onagerBase.upgTimeSec, singleTotal: onagerBase.singleTotal },
        formattedByMetric: {
          upgTotal: `${fmt0(onagerBase.upgTotal)}${NBSP}资`,
          upgTimeSec: `${fmt1(onagerBase.upgTimeSec)}${NBSP}秒`,
          singleTotal: `${fmtCostVal(onagerBase.singleTotal)}${NBSP}资`,
        },
      },
      {
        id: hrcBase.id,
        label: '重火箭基准',
        conditionSummary: `4${NBSP}国：${fmt0(hrcBase.upgTotal)}${NBSP}资 / ${fmt1(hrcBase.upgTimeSec)}${NBSP}秒 / 单台 ${fmtCostVal(hrcBase.singleTotal)}${NBSP}资`,
        valuesByMetric: { upgTotal: hrcBase.upgTotal, upgTimeSec: hrcBase.upgTimeSec, singleTotal: hrcBase.singleTotal },
        formattedByMetric: {
          upgTotal: `${fmt0(hrcBase.upgTotal)}${NBSP}资`,
          upgTimeSec: `${fmt1(hrcBase.upgTimeSec)}${NBSP}秒`,
          singleTotal: `${fmtCostVal(hrcBase.singleTotal)}${NBSP}资`,
        },
      },
    ],
    columns: [
      {
        key: 'earliestRoute',
        label: '最早时代与路线',
        hint: '固定帝王比价，城堡仅高棉',
        primaryKind: 'category',
      },
      {
        key: 'aoeUpgrade',
        label: '面切升级与单价',
        hint: '分体系基准，越低越好',
        primaryKind: 'numeric',
        primaryMetricKey: 'upgTotal',
        unit: '资',
        decimals: 0,
        direction: 'lower-better',
      },
    ],
    groupFilters: [
      { key: 'onager', label: '中投' },
      { key: 'heavy-rocket', label: '重火箭' },
      { key: 'treb-only', label: '仅巨投单点' },
      { key: 'traction-treb', label: '牵引抛石机' },
    ],
    rows,
    initialVisibleCount: 7,
  };
}
