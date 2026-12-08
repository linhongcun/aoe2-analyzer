/** 双方案 7 组指标对照引擎：统一 B − A 中文方向，第 7 组分民跨口径绝不硬减。 */
import { getSandboxMapPhysicalModel } from '../../../domain/buildMapEnv';
import type { BuildMineDepletionReport, MineResourceEvaluation } from '../../../domain/buildMineDepletion';
import type { Res, Stock } from '../../../domain/buildSim';
import type { PopSnapshot } from '../../../domain/customBuildPlanner';
import { mmss } from '../timelineModel';
import {
  COMPARE_RES4,
  COMPARE_RES_ZH,
  resolveCompareSlot,
  type BuildComparisonReport,
  type BuiltinCompareMetricGroupId,
  type ComparableConditions,
  type CompareMetricGroup,
  type CompareMetricGroupId,
  type CompareMetricRow,
  type CompareSlotSnapshot,
  type CompareSlotSource,
  type CompareTone,
} from './buildCompareSlots';
import type { SandboxInputDiffItem } from './sandboxAbTypes';

export { resolveCompareSlot };
export type {
  BuildComparisonReport,
  BuiltinCompareMetricGroupId,
  ComparableConditions,
  CompareMetricGroup,
  CompareMetricGroupId,
  CompareMetricRow,
  CompareSlotSnapshot,
  CompareSlotSource,
  CompareTone,
};

const fmtTime = (sec: number | null, empty = '未达到') => (sec === null ? empty : `约 ${mmss(sec)}`);
const fmtPop = (p: PopSnapshot | null) => (p === null ? '未达到' : `${p.villagers} 民 / ${p.totalPop} 人口`);
const fmtSplit = (s: Record<Res, number>) => COMPARE_RES4.map((r) => `${s[r]}${COMPARE_RES_ZH[r]}`).join(' / ');
const fmtStock = (s: Stock) => COMPARE_RES4.map((r) => `${Math.round(s[r])}${COMPARE_RES_ZH[r]}`).join(' · ');

export function formatTimeDiff(a: number | null, b: number | null): { text: string; tone: CompareTone } {
  if (a === null || b === null) return { text: '—', tone: 'neutral' };
  const d = Math.round(b - a);
  if (d === 0) return { text: '持平', tone: 'neutral' };
  return d < 0 ? { text: `B 早 ${mmss(Math.abs(d))}`, tone: 'good' } : { text: `B 晚 ${mmss(d)}`, tone: 'warn' };
}

export function formatIdleDiff(a: number, b: number): { text: string; tone: CompareTone } {
  const d = Math.round(b - a);
  if (d === 0) return { text: '持平', tone: 'neutral' };
  return d < 0 ? { text: `B 少 ${mmss(Math.abs(d))}`, tone: 'good' } : { text: `B 多 ${mmss(d)}`, tone: 'warn' };
}

export function formatCountDiff(a: number | null, b: number | null, unit: string, lowerIsBetter = false): { text: string; tone: CompareTone } {
  if (a === null || b === null) return { text: '—', tone: 'neutral' };
  const d = Math.round(b - a);
  if (d === 0) return { text: '持平', tone: 'neutral' };
  if (lowerIsBetter) {
    return d < 0 ? { text: `B 少 ${Math.abs(d)} ${unit}`, tone: 'good' } : { text: `B 多 ${d} ${unit}`, tone: 'warn' };
  }
  return { text: `B ${d > 0 ? `+${d}` : d} ${unit}`, tone: 'neutral' };
}

function marketSummaryText(m: CompareSlotSnapshot['market']): string {
  if (!m.enabled && m.executedLots === 0) return '未交易';
  const feeText = m.fee !== null ? `费率 ${Math.round(m.fee * 100)}%` : '';
  const deltas = COMPARE_RES4.filter((r) => m.netDelta[r] !== 0)
    .map((r) => `${m.netDelta[r] > 0 ? `+${m.netDelta[r]}` : m.netDelta[r]} ${COMPARE_RES_ZH[r]}`)
    .join(' / ');
  return [`${m.executedLots} 手`, feeText, deltas].filter(Boolean).join(' · ');
}

const fmtMineCell = (ev: MineResourceEvaluation | undefined, unit: '金' | '石', emptyLabel = '不适用（无墙内上限）'): string => {
  if (!ev) return emptyLabel;
  if (ev.status === 'insufficient_evidence' || ev.cap === null || ev.ratio === null) return '证据不足';
  return `${Math.round(ev.minedGross).toLocaleString('en-US')} / ${Math.round(ev.cap).toLocaleString('en-US')} ${unit}（${(ev.ratio * 100).toFixed(1)}%）`;
};

const fmtMineInflection = (report: BuildMineDepletionReport | null, emptyLabel = '不适用（无墙内上限）'): string => {
  if (!report) return emptyLabel;
  const parts: string[] = [];
  for (const [label, ev] of [
    ['金', report.gold],
    ['石', report.stone],
  ] as const) {
    if (ev.status === 'depleted') parts.push(`${label}矿${ev.depletedAt !== null ? `约 ${mmss(ev.depletedAt)} ` : ''}触顶`);
    else if (ev.extrapolation?.kind === 'depletes_within_60m') parts.push(`${label}矿约 ${mmss(ev.extrapolation.estimatedDepletedAt)} 外推耗尽`);
    else if (ev.status === 'approaching') parts.push(`${label}矿接近上限`);
  }
  return parts.length ? parts.join(' · ') : '60 分钟内未触顶';
};

export interface CompareBuildsOptions {
  readonly inputDiffs?: readonly SandboxInputDiffItem[];
  readonly prependGroups?: readonly CompareMetricGroup[];
  readonly extraGroups?: readonly CompareMetricGroup[];
}

export function compareBuilds(slotA: CompareSlotSnapshot, slotB: CompareSlotSnapshot, options?: CompareBuildsOptions): BuildComparisonReport {
  const conditionDiffs: string[] = [];
  if (options?.inputDiffs) {
    for (const item of options.inputDiffs) {
      conditionDiffs.push(`${item.labelZh}（A：${item.valueA} / B：${item.valueB}）`);
    }
  } else {
    if (slotA.conditions.mapLabel !== slotB.conditions.mapLabel)
      conditionDiffs.push(`地图环境（${slotA.conditions.mapLabel} vs ${slotB.conditions.mapLabel}）`);
    if (slotA.conditions.civ !== slotB.conditions.civ) conditionDiffs.push(`文明不同（${slotA.conditions.civZh} / ${slotB.conditions.civZh}）`);
    if (slotA.conditions.walkTiles !== slotB.conditions.walkTiles)
      conditionDiffs.push(`走距不同（${slotA.conditions.walkTiles} 格 / ${slotB.conditions.walkTiles} 格）`);
    if (slotA.conditions.naturalFood !== slotB.conditions.naturalFood) {
      if (
        slotA.conditions.naturalFoodBaseKey !== undefined &&
        slotA.conditions.naturalFoodBaseKey === slotB.conditions.naturalFoodBaseKey &&
        slotA.conditions.herd !== slotB.conditions.herd &&
        slotA.conditions.herdDisplay &&
        slotB.conditions.herdDisplay
      ) {
        conditionDiffs.push(`起始牲畜不同（${slotA.conditions.herdDisplay} / ${slotB.conditions.herdDisplay}）`);
      } else {
        conditionDiffs.push('自然食物/模板口径不同');
      }
    }
    if (slotA.conditions.autoHouses !== slotB.conditions.autoHouses) conditionDiffs.push('自动补房设置不同');
    if (slotA.conditions.marketStrategy !== slotB.conditions.marketStrategy)
      conditionDiffs.push(`市场策略不同（${slotA.conditions.marketStrategy} / ${slotB.conditions.marketStrategy}）`);
  }

  const fDiff = formatTimeDiff(slotA.ages.feudal, slotB.ages.feudal);
  const cDiff = formatTimeDiff(slotA.ages.castle, slotB.ages.castle);
  const iDiff = formatTimeDiff(slotA.ages.imperial, slotB.ages.imperial);
  const primaryAgeDiff = iDiff.text !== '—' ? iDiff : cDiff.text !== '—' ? cDiff : fDiff;

  const fPopDiff = formatCountDiff(slotA.clickPops.feudal?.villagers ?? null, slotB.clickPops.feudal?.villagers ?? null, '民');
  const cPopDiff = formatCountDiff(slotA.clickPops.castle?.villagers ?? null, slotB.clickPops.castle?.villagers ?? null, '民');
  const iPopDiff = formatCountDiff(slotA.clickPops.imperial?.villagers ?? null, slotB.clickPops.imperial?.villagers ?? null, '民');
  const primaryPopDiff = iPopDiff.text !== '—' ? iPopDiff : cPopDiff.text !== '—' ? cPopDiff : fPopDiff;

  const bStartDiff = formatTimeDiff(slotA.milestones.buildingStartAt, slotB.milestones.buildingStartAt);
  const bDoneDiff = formatTimeDiff(slotA.milestones.buildingDoneAt, slotB.milestones.buildingDoneAt);
  const ftDiff = formatTimeDiff(slotA.milestones.feudalLastUnitDoneAt, slotB.milestones.feudalLastUnitDoneAt);
  const impUnitDiff = formatTimeDiff(slotA.milestones.imperialFirstUnitDoneAt, slotB.milestones.imperialFirstUnitDoneAt);
  const primaryMileDiff = impUnitDiff.text !== '—' ? impUnitDiff : bDoneDiff.text !== '—' ? bDoneDiff : ftDiff;

  const idleDiff = formatIdleDiff(slotA.tcIdleSec, slotB.tcIdleSec);
  const bottleneckDiff = formatCountDiff(slotA.bottleneckCount, slotB.bottleneckCount, '处', true);

  const mktLotsDiff =
    slotA.market.executedLots === 0 && slotB.market.executedLots === 0
      ? { text: '均未交易', tone: 'neutral' as const }
      : formatCountDiff(slotA.market.executedLots, slotB.market.executedLots, '手');
  const mktGoldDiff =
    slotA.market.executedLots === 0 && slotB.market.executedLots === 0
      ? '—'
      : `B ${slotB.market.netDelta.gold - slotA.market.netDelta.gold >= 0 ? '+' : ''}${slotB.market.netDelta.gold - slotA.market.netDelta.gold} 金`;

  const stockRows: CompareMetricRow[] = COMPARE_RES4.map((r) => {
    const aVal = slotA.stockAtTarget?.values[r] ?? null;
    const bVal = slotB.stockAtTarget?.values[r] ?? null;
    const d = aVal !== null && bVal !== null ? Math.round(bVal - aVal) : null;
    return {
      id: `stock-${r}`,
      label: `${COMPARE_RES_ZH[r]}库存`,
      valueA: aVal === null ? '未达到' : `${Math.round(aVal)} ${COMPARE_RES_ZH[r]}`,
      valueB: bVal === null ? '未达到' : `${Math.round(bVal)} ${COMPARE_RES_ZH[r]}`,
      diff: d === null ? '—' : d === 0 ? '持平' : `B ${d > 0 ? `+${d}` : d} ${COMPARE_RES_ZH[r]}`,
      tone: 'neutral',
    };
  });
  const stockPointNote = `A 取值：${slotA.stockAtTarget?.pointLabel ?? '未达到'}；B 取值：${slotB.stockAtTarget?.pointLabel ?? '未达到'}`;

  const basisMismatch = slotA.villagers.basis !== slotB.villagers.basis;
  const bothTemplates = slotA.villagers.basis === 'template-step' && slotB.villagers.basis === 'template-step';
  const vilRows: CompareMetricRow[] = basisMismatch
    ? [
        {
          id: 'vil-basis-a',
          label: `方案 A · ${slotA.villagers.basisLabel}`,
          valueA: fmtSplit(slotA.villagers.split),
          valueB: '不适用',
          diff: '口径不同不硬减',
          tone: 'neutral',
        },
        {
          id: 'vil-basis-b',
          label: `方案 B · ${slotB.villagers.basisLabel}`,
          valueA: '不适用',
          valueB: fmtSplit(slotB.villagers.split),
          diff: '口径不同不硬减',
          tone: 'neutral',
        },
      ]
    : COMPARE_RES4.map((r) => {
        const d = slotB.villagers.split[r] - slotA.villagers.split[r];
        return {
          id: `vil-${r}`,
          label: `${COMPARE_RES_ZH[r]}${bothTemplates ? '实际分民' : '稳态分民'}`,
          valueA: `${slotA.villagers.split[r]} 人`,
          valueB: `${slotB.villagers.split[r]} 人`,
          diff: d === 0 ? '持平' : `B ${d > 0 ? `+${d}` : d} 人`,
          tone: 'neutral',
        };
      });

  const mkRow = (id: string, label: string, valueA: string, valueB: string, d: { text: string; tone: CompareTone }): CompareMetricRow => ({
    id,
    label,
    valueA,
    valueB,
    diff: d.text,
    tone: d.tone,
  });

  const isOpenMapId = (mapId: string | null) => Boolean(mapId && getSandboxMapPhysicalModel(mapId)?.topology.enclosedKind === 'open');
  const openA = isOpenMapId(slotA.conditions.mapId);
  const openB = isOpenMapId(slotB.conditions.mapId);
  const closedA = Boolean(slotA.conditions.mapId && !openA);
  const closedB = Boolean(slotB.conditions.mapId && !openB);
  const hasOpen = openA || openB;
  const hasClosed = closedA || closedB;
  const isMixedOpenClosed = hasOpen && hasClosed;
  const isPureOpen = hasOpen && !hasClosed;
  const mineEmptyLabel = isPureOpen ? '不适用（无地图主矿上限）' : '不适用（无墙内上限）';
  const fmtCapPair = (rep: BuildMineDepletionReport | null, isOpen: boolean) => {
    if (!rep) return '通用陆图无上限';
    const g = rep.gold.cap !== null ? `${Math.round(rep.gold.cap).toLocaleString('en-US')} 金` : '待核验';
    const s = rep.stone.cap !== null ? `${Math.round(rep.stone.cap).toLocaleString('en-US')} 石` : '待核验';
    return `${rep.mapName}（${isOpen ? '开放图主矿' : '封闭图墙内矿'} ${g} / ${s}）`;
  };

  const mineCapGroup: CompareMetricGroup | null =
    slotA.conditions.mapId !== null || slotB.conditions.mapId !== null
      ? {
          id: 'mineCap',
          title: isMixedOpenClosed ? '主矿 / 墙内矿名义容量核对（开放图 vs 封闭图）' : isPureOpen ? '主矿名义容量核对（开放图无围墙）' : '墙内安全矿上限核对',
          summaryDiff: isMixedOpenClosed
            ? '双侧口径分列（开放图 vs 封闭图）'
            : isPureOpen
              ? slotA.mineReport && slotB.mineReport
                ? '双侧均含开放图主矿上限'
                : '单侧无地图主矿上限'
              : slotA.mineReport && slotB.mineReport
                ? '双侧均含墙内上限'
                : '单侧无墙内上限',
          summaryTone:
            slotA.mineReport?.gold.status === 'depleted' ||
            slotA.mineReport?.stone.status === 'depleted' ||
            slotB.mineReport?.gold.status === 'depleted' ||
            slotB.mineReport?.stone.status === 'depleted'
              ? 'warn'
              : 'neutral',
          basisNote: isMixedOpenClosed
            ? `A 侧 ${fmtCapPair(slotA.mineReport, openA)} 与 B 侧 ${fmtCapPair(slotB.mineReport, openB)} 口径分列，仅统计村民矿源毛实采，不以同一围墙安全口径硬判。`
            : isPureOpen
              ? '按开放图主矿名义毛量估算（无预置围墙），仅统计村民矿源毛实采，不含初始库存/市场/副产金/赠资。'
              : '按 RMS 名义毛量估算，仅统计村民矿源毛实采，不含初始库存/市场/副产金/赠资。',
          rows: [
            mkRow(
              'mine-gold',
              isMixedOpenClosed ? '主金 / 墙内金实采' : isPureOpen ? '主金实采（开放暴露）' : '墙内黄金实采',
              fmtMineCell(slotA.mineReport?.gold, '金', mineEmptyLabel),
              fmtMineCell(slotB.mineReport?.gold, '金', mineEmptyLabel),
              isMixedOpenClosed
                ? { text: '双侧口径分列（开放图 vs 封闭图）', tone: 'neutral' }
                : slotA.mineReport && slotB.mineReport
                  ? formatCountDiff(slotA.mineReport.gold.minedGross, slotB.mineReport.gold.minedGross, '金')
                  : { text: '单侧无上限', tone: 'neutral' },
            ),
            mkRow(
              'mine-stone',
              isMixedOpenClosed ? '主石 / 墙内石实采' : isPureOpen ? '主石实采（开放暴露）' : '墙内石料实采',
              fmtMineCell(slotA.mineReport?.stone, '石', mineEmptyLabel),
              fmtMineCell(slotB.mineReport?.stone, '石', mineEmptyLabel),
              isMixedOpenClosed
                ? { text: '双侧口径分列（开放图 vs 封闭图）', tone: 'neutral' }
                : slotA.mineReport && slotB.mineReport
                  ? formatCountDiff(slotA.mineReport.stone.minedGross, slotB.mineReport.stone.minedGross, '石')
                  : { text: '单侧无上限', tone: 'neutral' },
            ),
            mkRow('mine-turn', '触顶与外推拐点', fmtMineInflection(slotA.mineReport, mineEmptyLabel), fmtMineInflection(slotB.mineReport, mineEmptyLabel), {
              text: isMixedOpenClosed ? '双侧口径分列（开放图 vs 封闭图）' : '按各图上限独立判定',
              tone: 'neutral',
            }),
          ],
        }
      : null;

  const groups: CompareMetricGroup[] = [
    ...(options?.prependGroups ?? []),
    ...(mineCapGroup ? [mineCapGroup] : []),
    {
      id: 'ages',
      title: '1. 各时代到达时间',
      summaryDiff: primaryAgeDiff.text,
      summaryTone: primaryAgeDiff.tone,
      rows: [
        mkRow('age-2', '到达封建', fmtTime(slotA.ages.feudal), fmtTime(slotB.ages.feudal), fDiff),
        mkRow('age-3', '到达城堡', fmtTime(slotA.ages.castle), fmtTime(slotB.ages.castle), cDiff),
        mkRow('age-4', '到达帝王', fmtTime(slotA.ages.imperial), fmtTime(slotB.ages.imperial), iDiff),
      ],
    },
    {
      id: 'clickPop',
      title: '2. 点时代人口',
      summaryDiff: primaryPopDiff.text,
      summaryTone: 'neutral',
      rows: [
        mkRow('pop-2', '点封建人口', fmtPop(slotA.clickPops.feudal), fmtPop(slotB.clickPops.feudal), { text: fPopDiff.text, tone: 'neutral' }),
        mkRow('pop-3', '点城堡人口', fmtPop(slotA.clickPops.castle), fmtPop(slotB.clickPops.castle), { text: cPopDiff.text, tone: 'neutral' }),
        mkRow('pop-4', '点帝王人口', fmtPop(slotA.clickPops.imperial), fmtPop(slotB.clickPops.imperial), { text: iPopDiff.text, tone: 'neutral' }),
      ],
    },
    {
      id: 'milestones',
      title: '3. 落地与军事里程碑',
      summaryDiff: primaryMileDiff.text,
      summaryTone: primaryMileDiff.tone,
      rows: [
        mkRow('m-start', '目标建筑开工', fmtTime(slotA.milestones.buildingStartAt, '不适用'), fmtTime(slotB.milestones.buildingStartAt, '不适用'), bStartDiff),
        mkRow('m-done', '目标建筑完工', fmtTime(slotA.milestones.buildingDoneAt, '不适用'), fmtTime(slotB.milestones.buildingDoneAt, '不适用'), bDoneDiff),
        mkRow(
          'm-ft',
          '封建末兵出营',
          fmtTime(slotA.milestones.feudalLastUnitDoneAt, '不适用'),
          fmtTime(slotB.milestones.feudalLastUnitDoneAt, '不适用'),
          ftDiff,
        ),
        mkRow(
          'm-imp',
          '直帝首兵出营',
          fmtTime(slotA.milestones.imperialFirstUnitDoneAt, '不适用'),
          fmtTime(slotB.milestones.imperialFirstUnitDoneAt, '不适用'),
          impUnitDiff,
        ),
      ],
    },
    {
      id: 'idle',
      title: '4. TC 闲置与卡点',
      summaryDiff: idleDiff.text,
      summaryTone: idleDiff.tone,
      rows: [
        mkRow('idle-sec', '城镇中心总闲置', `约 ${mmss(slotA.tcIdleSec)}`, `约 ${mmss(slotB.tcIdleSec)}`, idleDiff),
        mkRow('idle-cnt', '流程卡点数', `${slotA.bottleneckCount} 处`, `${slotB.bottleneckCount} 处`, bottleneckDiff),
      ],
    },
    {
      id: 'market',
      title: '5. 市场交易摘要',
      summaryDiff: mktLotsDiff.text,
      summaryTone: 'neutral',
      rows: [mkRow('mkt-sum', '已成交与净变动', marketSummaryText(slotA.market), marketSummaryText(slotB.market), { text: mktGoldDiff, tone: 'neutral' })],
    },
    {
      id: 'stock',
      title: '6. 到达目标时代四资源库存',
      summaryDiff: slotA.stockAtTarget && slotB.stockAtTarget ? '已按节点取值' : '—',
      summaryTone: 'neutral',
      basisNote: stockPointNote,
      rows: [
        mkRow(
          'stock-summary',
          '总览',
          slotA.stockAtTarget ? `${slotA.stockAtTarget.pointLabel} · ${fmtStock(slotA.stockAtTarget.values)}` : '未达到',
          slotB.stockAtTarget ? `${slotB.stockAtTarget.pointLabel} · ${fmtStock(slotB.stockAtTarget.values)}` : '未达到',
          { text: '客观数值差见下', tone: 'neutral' },
        ),
        ...stockRows,
      ],
    },
    {
      id: 'villagers',
      title: '7. 落地分民配比',
      summaryDiff: basisMismatch ? '口径不同不硬减' : bothTemplates ? '双模板实际分民' : '同口径稳态对比',
      summaryTone: 'neutral',
      basisMismatch,
      basisNote: basisMismatch
        ? '自定义方案展示稳态目标分民，社区模板展示到达目标时代对应步骤的实际分民，两口径独立分列不硬减。'
        : bothTemplates
          ? `A 取值：${slotA.villagers.basisLabel}；B 取值：${slotB.villagers.basisLabel}（食/木/金/石）。`
          : `两套方案均为${slotA.villagers.basisLabel}（食/木/金/石）。`,
      rows: vilRows,
    },
    ...(options?.extraGroups ?? []),
  ];

  return {
    slotA,
    slotB,
    hasConditionDiff: conditionDiffs.length > 0,
    conditionDiffs,
    groups,
  };
}
