/**
 * 沙盘 A/B「外部骚扰影响（同刻口径）」12 行对照专组与严格交换变号数学工具（issue 1954）。
 * 零 React 依赖，纯函数可独立单测。
 */
import type { HarassmentLedgerSnapshot } from '../../../domain/buildHarassmentTypes';
import type { Res, Stock } from '../../../domain/buildSim';
import { AGE_SHORT_ZH } from '../../../domain/ratings';
import { mmss } from '../timelineModel';
import {
  COMPARE_RES4,
  COMPARE_RES_ZH,
  type CompareMetricGroup,
  type CompareMetricRow,
  type CompareMilestoneBadgeKind,
  type CompareMilestoneState,
  type CompareSlotSnapshot,
  type CompareTone,
} from './buildCompareSlots';

export type SymmetricCompareBasisKind = 'earliest_target_reach' | 'single_side_reach' | 'earliest_observation_end';

export interface SymmetricCompareRefInfo {
  readonly refSec: number;
  readonly basisKind: SymmetricCompareBasisKind;
}

/**
 * 双侧对称同刻基准刻（防坑 1）：
 * 对 (A, B) 严格对称，交换 A/B 前后 refSec 与 basisKind 逐位恒等。
 */
export function resolveSymmetricCompareRefSec(
  reachA: number | null,
  reachB: number | null,
  obsEndA: number,
  obsEndB: number,
): SymmetricCompareRefInfo {
  const commonObsEnd = Math.min(obsEndA, obsEndB);
  if (reachA !== null && reachB !== null) {
    return { refSec: Math.min(reachA, reachB, commonObsEnd), basisKind: 'earliest_target_reach' };
  }
  if (reachA !== null) return { refSec: Math.min(reachA, commonObsEnd), basisKind: 'single_side_reach' };
  if (reachB !== null) return { refSec: Math.min(reachB, commonObsEnd), basisKind: 'single_side_reach' };
  return { refSec: commonObsEnd, basisKind: 'earliest_observation_end' };
}

/**
 * 反对称四舍五入：消除 JS Math.round(-0.5) === 0 的半整数非对称问题，
 * 确保任意实数满足 symmetricRound(-x, d) === -symmetricRound(x, d)。
 */
export function symmetricRound(delta: number, decimals = 0): number {
  const factor = 10 ** decimals;
  const sign = delta < 0 ? -1 : 1;
  const mag = Math.round(Math.abs(delta) * factor + 1e-9) / factor;
  return mag === 0 ? 0 : sign * mag;
}

const fmtNum1 = (v: number): string => {
  const r = symmetricRound(v, 1);
  return Number.isInteger(r) ? String(r) : r.toFixed(1);
};

const sum4 = (s: Stock): number => s.food + s.wood + s.gold + s.stone;

function fmtStockCell(s: Stock | null, showSigned = false): string {
  if (!s) return '—';
  const total = symmetricRound(sum4(s), 0);
  const parts = COMPARE_RES4.filter((r) => Math.abs(symmetricRound(s[r], 0)) > 0).map((r) => {
    const val = symmetricRound(s[r], 0);
    const numStr = showSigned && val > 0 ? `+${val}` : String(val);
    return `${numStr} ${COMPARE_RES_ZH[r]}`;
  });
  const totalStr = showSigned && total > 0 ? `+${total}` : String(total);
  if (parts.length === 0) return '0';
  return `${totalStr}（${parts.join(' · ')}）`;
}

function formatSymmetricTimeDiff(a: number | null, b: number | null): { text: string; tone: CompareTone } {
  if (a === null || b === null) return { text: '—', tone: 'neutral' };
  const d = symmetricRound(b - a, 0);
  if (d === 0) return { text: '持平', tone: 'neutral' };
  return d < 0 ? { text: `B 早 ${mmss(Math.abs(d))}`, tone: 'good' } : { text: `B 晚 ${mmss(d)}`, tone: 'warn' };
}

function formatSymmetricAmountDiff(
  a: Stock | null,
  b: Stock | null,
  direction: 'higher_better' | 'lower_better' | 'neutral',
): { text: string; tone: CompareTone } {
  if (!a || !b) return { text: '—', tone: 'neutral' };
  const dTotal = symmetricRound(sum4(b) - sum4(a), 0);
  const resParts: string[] = [];
  for (const r of COMPARE_RES4 as readonly Res[]) {
    const dr = symmetricRound(b[r] - a[r], 0);
    if (dr !== 0) {
      resParts.push(`${dr > 0 ? `+${dr}` : String(dr)} ${COMPARE_RES_ZH[r]}`);
    }
  }
  if (dTotal === 0 && resParts.length === 0) return { text: '持平', tone: 'neutral' };
  const tone: CompareTone =
    direction === 'neutral' || dTotal === 0
      ? 'neutral'
      : direction === 'higher_better'
        ? dTotal > 0
          ? 'good'
          : 'warn'
        : dTotal < 0
          ? 'good'
          : 'warn';
  const head =
    direction === 'lower_better'
      ? dTotal > 0
        ? `B 多 ${dTotal}`
        : dTotal < 0
          ? `B 少 ${Math.abs(dTotal)}`
          : 'B 0'
      : dTotal > 0
        ? `B +${dTotal}`
        : dTotal < 0
          ? `B ${dTotal}`
          : 'B 0';
  const detail = resParts.length > 0 ? `（${resParts.join(' · ')}）` : '';
  return { text: `${head}${detail}`, tone };
}

export function formatMilestoneStateCell(
  state: CompareMilestoneState | undefined,
  isTemplate: boolean,
): { text: string; badge?: CompareMilestoneBadgeKind } {
  if (!state || state.state === 'not_applicable') {
    return { text: isTemplate ? '模板无此节点' : '不适用', badge: 'not_applicable' };
  }
  if (state.state === 'reached') {
    return { text: `约 ${mmss(state.atSec)}` };
  }
  if (state.state === 'not_reached') {
    return { text: '未达到', badge: 'not_reached' };
  }
  return { text: `超出观察窗（>${mmss(state.windowEndSec)}）`, badge: 'beyond_window' };
}

function summarizeEventsCell(slot: CompareSlotSnapshot): { text: string; count: number } {
  const events = slot.harassmentEvents ?? [];
  const report = slot.harassmentReport;
  if (events.length === 0) return { text: '无骚扰（0 条）', count: 0 };
  const affected = report
    ? report.receipts.reduce((s, r) => s + (r.type === 'raid_shelter' ? r.actualCount : r.relocatedMiners), 0)
    : 0;
  const clampedAny = report ? report.receipts.some((r) => r.type === 'raid_shelter' && r.clamped) : false;
  return {
    text: `${events.length} 条 · 受扰 ${affected} 人${clampedAny ? '（含夹紧）' : ''}`,
    count: events.length,
  };
}

function ageValueOf(slot: CompareSlotSnapshot, targetAge: 2 | 3 | 4): { click: number | null; reach: number | null } {
  const key = targetAge === 2 ? 'feudal' : targetAge === 4 ? 'imperial' : 'castle';
  return {
    click: slot.ageClicks?.[key] ?? null,
    reach: slot.ages[key] ?? null,
  };
}

export function buildHarassmentCompareGroup(
  slotA: CompareSlotSnapshot,
  slotB: CompareSlotSnapshot,
  ledgerA: HarassmentLedgerSnapshot | null,
  ledgerB: HarassmentLedgerSnapshot | null,
  refInfo: SymmetricCompareRefInfo,
): CompareMetricGroup {
  const targetAge = Math.max(slotA.targetAge, slotB.targetAge) as 2 | 3 | 4;
  const targetZh = AGE_SHORT_ZH[targetAge] ?? '城堡';

  const vilSecA = slotA.harassmentReport?.workerSeconds.total ?? 0;
  const vilSecB = slotB.harassmentReport?.workerSeconds.total ?? 0;
  const vilSecDiffVal = symmetricRound(vilSecB - vilSecA, 1);
  const vilSecDiff: { text: string; tone: CompareTone } =
    vilSecDiffVal === 0
      ? { text: '持平', tone: 'neutral' }
      : vilSecDiffVal > 0
        ? { text: `B 多 ${fmtNum1(vilSecDiffVal)} 村民秒`, tone: 'warn' }
        : { text: `B 少 ${fmtNum1(Math.abs(vilSecDiffVal))} 村民秒`, tone: 'good' };

  const evCellA = summarizeEventsCell(slotA);
  const evCellB = summarizeEventsCell(slotB);
  const evCountDiff = symmetricRound(evCellB.count - evCellA.count, 0);
  const evDiff: { text: string; tone: CompareTone } =
    evCountDiff === 0
      ? { text: '持平', tone: 'neutral' }
      : evCountDiff > 0
        ? { text: `B 多 ${evCountDiff} 条`, tone: 'neutral' }
        : { text: `B 少 ${Math.abs(evCountDiff)} 条`, tone: 'neutral' };

  const ageA = ageValueOf(slotA, targetAge);
  const ageB = ageValueOf(slotB, targetAge);
  const clickDiff = formatSymmetricTimeDiff(ageA.click, ageB.click);
  const reachDiff = formatSymmetricTimeDiff(ageA.reach, ageB.reach);

  const bldStateA = slotA.milestoneStates?.buildingDone;
  const bldStateB = slotB.milestoneStates?.buildingDone;
  const bldCellA = formatMilestoneStateCell(bldStateA, slotA.kind === 'template');
  const bldCellB = formatMilestoneStateCell(bldStateB, slotB.kind === 'template');
  const bldDiff =
    bldStateA?.state === 'reached' && bldStateB?.state === 'reached'
      ? formatSymmetricTimeDiff(bldStateA.atSec, bldStateB.atSec)
      : { text: '—', tone: 'neutral' as CompareTone };

  const unitStateA = slotA.milestoneStates?.firstUnitDone;
  const unitStateB = slotB.milestoneStates?.firstUnitDone;
  const unitCellA = formatMilestoneStateCell(unitStateA, slotA.kind === 'template');
  const unitCellB = formatMilestoneStateCell(unitStateB, slotB.kind === 'template');
  const unitDiff =
    unitStateA?.state === 'reached' && unitStateB?.state === 'reached'
      ? formatSymmetricTimeDiff(unitStateA.atSec, unitStateB.atSec)
      : { text: '—', tone: 'neutral' as CompareTone };

  const gatheredDiff = formatSymmetricAmountDiff(ledgerA?.gatheredTotal ?? null, ledgerB?.gatheredTotal ?? null, 'higher_better');
  const depositedDiff = formatSymmetricAmountDiff(ledgerA?.deposited ?? null, ledgerB?.deposited ?? null, 'higher_better');
  const inHandDiff = formatSymmetricAmountDiff(ledgerA?.inHand ?? null, ledgerB?.inHand ?? null, 'neutral');
  const campSpendDiff = formatSymmetricAmountDiff(
    ledgerA?.spentSecondaryCamp ?? null,
    ledgerB?.spentSecondaryCamp ?? null,
    'lower_better',
  );
  const marketNetDiff = formatSymmetricAmountDiff(ledgerA?.marketNet ?? null, ledgerB?.marketNet ?? null, 'neutral');
  const stockDiff = formatSymmetricAmountDiff(ledgerA?.stock ?? null, ledgerB?.stock ?? null, 'higher_better');

  const marketCell = (ledger: HarassmentLedgerSnapshot | null, missingReason: string | null | undefined): string => {
    const base = fmtStockCell(ledger?.marketNet ?? null, true);
    return missingReason ? `${base}（无市场门控：${missingReason}）` : base;
  };

  const basisDesc =
    refInfo.basisKind === 'earliest_target_reach'
      ? `取双侧最早到达${targetZh}时代时刻`
      : refInfo.basisKind === 'single_side_reach'
        ? `仅单侧到达${targetZh}时代，取可达侧到达时刻与双侧共同观察终点之较小值`
        : `双侧均未到达${targetZh}时代，取双侧共同观察终点`;

  const basisNote = `同刻账本取值：约 ${mmss(refInfo.refSec)}（双侧对称基准刻，${basisDesc}；严格满足 实际采出 = 已交仓 + 袋中在途；交换 A/B 后全部差值精确变号）。`;

  const rows: CompareMetricRow[] = [
    {
      id: 'harass-vil-sec',
      label: '骚扰停工总工时',
      valueA: `${fmtNum1(vilSecA)} 村民秒`,
      valueB: `${fmtNum1(vilSecB)} 村民秒`,
      diff: vilSecDiff.text,
      tone: vilSecDiff.tone,
    },
    {
      id: 'harass-events',
      label: '受扰事件与人数核对',
      valueA: evCellA.text,
      valueB: evCellB.text,
      diff: evDiff.text,
      tone: evDiff.tone,
    },
    {
      id: 'harass-age-click',
      label: `点${targetZh}时代时刻`,
      valueA: ageA.click === null ? '未达到' : `约 ${mmss(ageA.click)}`,
      valueB: ageB.click === null ? '未达到' : `约 ${mmss(ageB.click)}`,
      diff: clickDiff.text,
      tone: clickDiff.tone,
    },
    {
      id: 'harass-age-reach',
      label: `到达${targetZh}时代时刻`,
      valueA: ageA.reach === null ? '未达到' : `约 ${mmss(ageA.reach)}`,
      valueB: ageB.reach === null ? '未达到' : `约 ${mmss(ageB.reach)}`,
      diff: reachDiff.text,
      tone: reachDiff.tone,
    },
    {
      id: 'harass-bld-done',
      label: '目标建筑完工（三态）',
      valueA: bldCellA.text,
      valueB: bldCellB.text,
      badgeA: bldCellA.badge,
      badgeB: bldCellB.badge,
      diff: bldDiff.text,
      tone: bldDiff.tone,
    },
    {
      id: 'harass-unit-done',
      label: '首兵出营（三态）',
      valueA: unitCellA.text,
      valueB: unitCellB.text,
      badgeA: unitCellA.badge,
      badgeB: unitCellB.badge,
      diff: unitDiff.text,
      tone: unitDiff.tone,
    },
    {
      id: 'harass-gathered',
      label: '同刻累计实际采出',
      valueA: fmtStockCell(ledgerA?.gatheredTotal ?? null),
      valueB: fmtStockCell(ledgerB?.gatheredTotal ?? null),
      diff: gatheredDiff.text,
      tone: gatheredDiff.tone,
    },
    {
      id: 'harass-deposited',
      label: '同刻已交仓入库',
      valueA: fmtStockCell(ledgerA?.deposited ?? null),
      valueB: fmtStockCell(ledgerB?.deposited ?? null),
      diff: depositedDiff.text,
      tone: depositedDiff.tone,
    },
    {
      id: 'harass-inhand',
      label: '同刻袋中在途',
      valueA: fmtStockCell(ledgerA?.inHand ?? null),
      valueB: fmtStockCell(ledgerB?.inHand ?? null),
      diff: inHandDiff.text,
      tone: inHandDiff.tone,
    },
    {
      id: 'harass-camp-spend',
      label: '同刻补营额外支出',
      valueA: fmtStockCell(ledgerA?.spentSecondaryCamp ?? null),
      valueB: fmtStockCell(ledgerB?.spentSecondaryCamp ?? null),
      diff: campSpendDiff.text,
      tone: campSpendDiff.tone,
    },
    {
      id: 'harass-market-net',
      label: '同刻市场净收入',
      valueA: marketCell(ledgerA, slotA.marketMissingReason),
      valueB: marketCell(ledgerB, slotB.marketMissingReason),
      diff: marketNetDiff.text,
      tone: marketNetDiff.tone,
    },
    {
      id: 'harass-stock',
      label: '同刻可用库存',
      valueA: fmtStockCell(ledgerA?.stock ?? null),
      valueB: fmtStockCell(ledgerB?.stock ?? null),
      diff: stockDiff.text,
      tone: stockDiff.tone,
    },
  ];

  const summary = reachDiff.text !== '—' && reachDiff.text !== '持平' ? reachDiff : vilSecDiff;

  return {
    id: 'harassment',
    title: '外部骚扰影响（同刻口径）',
    summaryDiff: summary.text,
    summaryTone: summary.tone,
    basisNote,
    rows,
  };
}
