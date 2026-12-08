/** 双方案精简 6-8 行指标对照引擎：统一 B − A 中文方向、全行 symmetricRound 反对称与跨口径不硬减保护（issue 2005）。 */
import type { Core } from '../../../data';
import type { Res, Stock } from '../../../domain/buildSim';
import type { PopSnapshot } from '../../../domain/customBuildPlanner';
import { AGE_SHORT_ZH } from '../../../domain/ratings';
import { netEcoSurplusOf, total4Stock, type SandboxTimeSnapshot } from '../../../domain/sandboxSnapshot';
import { mmss } from '../timelineModel';
import { COMPARE_RES4, COMPARE_RES_ZH, type CompareSlotSnapshot, type CompareTone } from './buildCompareSlots';

export interface CompareMetricRow {
  readonly id: string;
  readonly label: string;
  readonly valueA: string;
  readonly valueB: string;
  readonly diff: string;
  readonly tone: CompareTone;
}

export interface CompactComparisonReport {
  readonly mode: 'macro' | 'standard';
  readonly syncClockSec: number | null;
  readonly slotA: CompareSlotSnapshot;
  readonly slotB: CompareSlotSnapshot;
  readonly basisMismatch: boolean;
  readonly rows: readonly CompareMetricRow[];
}

/** 严格反对称舍入：symmetricRound(-x, d) === -symmetricRound(x, d) 且不产出 -0，本文件内所有差值禁用 Math.round(b - a)。 */
export function symmetricRound(delta: number, decimals = 0): number {
  const factor = 10 ** decimals;
  const sign = delta < 0 ? -1 : 1;
  const mag = Math.round(Math.abs(delta) * factor + 1e-9) / factor;
  return mag === 0 ? 0 : sign * mag;
}

const fmtTime = (sec: number | null, empty = '未达到') => (sec === null ? empty : `约 ${mmss(sec)}`);
const fmtPop = (p: PopSnapshot | null) => (p === null ? '未达到' : `${p.villagers} 民 / ${p.totalPop} 人口`);
const fmtSplit = (s: Record<Res, number>) => COMPARE_RES4.map((r) => `${s[r]}${COMPARE_RES_ZH[r]}`).join(' / ');
const fmtInt = (n: number) => symmetricRound(n, 0).toLocaleString('en-US');

function fmtVilSec(v: number): string {
  const r = symmetricRound(v, 1);
  return Number.isInteger(r) ? String(r) : r.toFixed(1);
}

function fmtStockTotalAndParts(s: Readonly<Stock>): string {
  const total = fmtInt(total4Stock(s));
  const parts = COMPARE_RES4.filter((r) => symmetricRound(s[r], 0) !== 0)
    .map((r) => `${fmtInt(s[r])}${COMPARE_RES_ZH[r]}`)
    .join(' · ');
  return parts ? `${total}（${parts}）` : '0';
}

function fmtSignedIntDiff(a: number, b: number, unit = '', toneMode: 'higher_good' | 'neutral' = 'neutral'): { text: string; tone: CompareTone } {
  const d = symmetricRound(b - a, 0);
  if (d === 0) return { text: '持平', tone: 'neutral' };
  const numStr = Math.abs(d).toLocaleString('en-US');
  const suffix = unit ? ` ${unit}` : '';
  const text = `B ${d > 0 ? '+' : '-'}${numStr}${suffix}`;
  const tone: CompareTone = toneMode === 'higher_good' ? (d > 0 ? 'good' : 'warn') : 'neutral';
  return { text, tone };
}

export function formatTimeDiff(a: number | null, b: number | null): { text: string; tone: CompareTone } {
  if (a === null || b === null) return { text: '—', tone: 'neutral' };
  const d = symmetricRound(b - a, 0);
  if (d === 0) return { text: '持平', tone: 'neutral' };
  return d < 0 ? { text: `B 早 ${mmss(Math.abs(d))}`, tone: 'good' } : { text: `B 晚 ${mmss(d)}`, tone: 'warn' };
}

export function formatIdleDiff(a: number, b: number): { text: string; tone: CompareTone } {
  const d = symmetricRound(b - a, 0);
  if (d === 0) return { text: '持平', tone: 'neutral' };
  return d < 0 ? { text: `B 少 ${mmss(Math.abs(d))}`, tone: 'good' } : { text: `B 多 ${mmss(d)}`, tone: 'warn' };
}

export function formatCountDiff(a: number | null, b: number | null, unit: string, lowerIsBetter = false): { text: string; tone: CompareTone } {
  if (a === null || b === null) return { text: '—', tone: 'neutral' };
  const d = symmetricRound(b - a, 0);
  if (d === 0) return { text: '持平', tone: 'neutral' };
  if (lowerIsBetter) {
    return d < 0 ? { text: `B 少 ${Math.abs(d)} ${unit}`, tone: 'good' } : { text: `B 多 ${d} ${unit}`, tone: 'warn' };
  }
  return { text: `B ${d > 0 ? `+${d}` : d} ${unit}`, tone: 'neutral' };
}

function marketSummaryText(m: CompareSlotSnapshot['market']): string {
  if (!m.enabled && m.executedLots === 0) return '未交易';
  const feeText = m.fee !== null ? `费率 ${symmetricRound(m.fee * 100, 0)}%` : '';
  const deltas = COMPARE_RES4.filter((r) => m.netDelta[r] !== 0)
    .map((r) => `${m.netDelta[r] > 0 ? `+${m.netDelta[r]}` : m.netDelta[r]} ${COMPARE_RES_ZH[r]}`)
    .join(' / ');
  return [`${m.executedLots} 手`, feeText, deltas].filter(Boolean).join(' · ');
}

function ageSecOfSlot(slot: CompareSlotSnapshot, age: 2 | 3 | 4): number | null {
  return age === 2 ? slot.ages.feudal : age === 4 ? slot.ages.imperial : slot.ages.castle;
}

function fmtArmyList(snap: SandboxTimeSnapshot | null, core: Core): string {
  if (!snap) return '未达到';
  if (!snap.army.length) return '无';
  return snap.army.map((row) => `${core.unitById[row.unitId]?.zh ?? `单位 ${row.unitId}`} ×${row.count}`).join('、');
}

function armyTotalCount(snap: SandboxTimeSnapshot | null): number | null {
  if (!snap) return null;
  return snap.army.reduce((acc, row) => acc + row.count, 0);
}

function makeHarassmentRow(slotA: CompareSlotSnapshot, slotB: CompareSlotSnapshot): CompareMetricRow {
  const vA = slotA.harassmentReport?.workerSeconds.total ?? 0;
  const vB = slotB.harassmentReport?.workerSeconds.total ?? 0;
  const d = symmetricRound(vB - vA, 1);
  const diff = d === 0 ? '持平' : d > 0 ? `B 多 ${fmtVilSec(d)} 村民秒` : `B 少 ${fmtVilSec(Math.abs(d))} 村民秒`;
  const tone: CompareTone = d === 0 ? 'neutral' : d > 0 ? 'warn' : 'good';
  return {
    id: 'harassment',
    label: '外部骚扰停工',
    valueA: `${fmtVilSec(vA)} 村民秒`,
    valueB: `${fmtVilSec(vB)} 村民秒`,
    diff,
    tone,
  };
}

const mkRow = (id: string, label: string, valueA: string, valueB: string, d: { text: string; tone: CompareTone }): CompareMetricRow => ({
  id,
  label,
  valueA,
  valueB,
  diff: d.text,
  tone: d.tone,
});

export function compareCompactBuilds(input: {
  readonly slotA: CompareSlotSnapshot;
  readonly slotB: CompareSlotSnapshot;
  readonly snapA: SandboxTimeSnapshot | null;
  readonly snapB: SandboxTimeSnapshot | null;
  readonly core: Core;
  readonly syncClockSec: number | null;
}): CompactComparisonReport {
  const { slotA, slotB, snapA, snapB, core, syncClockSec } = input;
  const basisMismatch = slotA.villagers.basis !== slotB.villagers.basis;
  const hasHarassmentEither = (slotA.harassmentEvents?.length ?? 0) > 0 || (slotB.harassmentEvents?.length ?? 0) > 0;
  const idleDiff = formatIdleDiff(slotA.tcIdleSec, slotB.tcIdleSec);

  if (syncClockSec !== null && snapA && snapB) {
    const sameAge = slotA.targetAge === slotB.targetAge;
    const tA = ageSecOfSlot(slotA, slotA.targetAge);
    const tB = ageSecOfSlot(slotB, slotB.targetAge);
    const targetAgeRow = sameAge
      ? mkRow('target-age', '到达目标时代', fmtTime(tA), fmtTime(tB), formatTimeDiff(tA, tB))
      : mkRow(
          'target-age',
          '到达目标时代',
          `${AGE_SHORT_ZH[slotA.targetAge]} ${fmtTime(tA)}`,
          `${AGE_SHORT_ZH[slotB.targetAge]} ${fmtTime(tB)}`,
          { text: '目标时代不同', tone: 'neutral' },
        );

    const netA = netEcoSurplusOf(snapA.economy);
    const netB = netEcoSurplusOf(snapB.economy);
    const rows: CompareMetricRow[] = [
      targetAgeRow,
      mkRow('tc-idle', '城镇中心闲置', `约 ${mmss(slotA.tcIdleSec)}`, `约 ${mmss(slotB.tcIdleSec)}`, idleDiff),
      mkRow(
        'vils-tc',
        '活村民与城镇中心',
        `${snapA.villagers.alive} 民 · ${snapA.activeTcCount} TC（${AGE_SHORT_ZH[snapA.reachedAge]}）`,
        `${snapB.villagers.alive} 民 · ${snapB.activeTcCount} TC（${AGE_SHORT_ZH[snapB.reachedAge]}）`,
        fmtSignedIntDiff(snapA.villagers.alive, snapB.villagers.alive, '民', 'higher_good'),
      ),
      mkRow(
        'gross-gathered',
        '累计总采集',
        fmtStockTotalAndParts(snapA.economy.cumulativeGathered),
        fmtStockTotalAndParts(snapB.economy.cumulativeGathered),
        fmtSignedIntDiff(total4Stock(snapA.economy.cumulativeGathered), total4Stock(snapB.economy.cumulativeGathered), '', 'higher_good'),
      ),
      mkRow('net-eco', '扣除经济投入净余', fmtInt(netA), fmtInt(netB), fmtSignedIntDiff(netA, netB, '', 'higher_good')),
      mkRow(
        'stock-now',
        '当前可用库存',
        fmtStockTotalAndParts(snapA.economy.stock),
        fmtStockTotalAndParts(snapB.economy.stock),
        fmtSignedIntDiff(total4Stock(snapA.economy.stock), total4Stock(snapB.economy.stock), '', 'neutral'),
      ),
      mkRow(
        'army-now',
        '已成军部队',
        fmtArmyList(snapA, core),
        fmtArmyList(snapB, core),
        fmtSignedIntDiff(armyTotalCount(snapA)!, armyTotalCount(snapB)!, '兵', 'higher_good'),
      ),
    ];
    if (hasHarassmentEither) rows.push(makeHarassmentRow(slotA, slotB));

    return { mode: 'macro', syncClockSec, slotA, slotB, basisMismatch, rows };
  }

  const rows: CompareMetricRow[] = [
    mkRow('age-2', '到达封建', fmtTime(slotA.ages.feudal), fmtTime(slotB.ages.feudal), formatTimeDiff(slotA.ages.feudal, slotB.ages.feudal)),
  ];

  if (slotA.targetAge === 2 && slotB.targetAge === 2) {
    rows.push(
      mkRow(
        'pop-2',
        '点封建人口',
        fmtPop(slotA.clickPops.feudal),
        fmtPop(slotB.clickPops.feudal),
        formatCountDiff(slotA.clickPops.feudal?.villagers ?? null, slotB.clickPops.feudal?.villagers ?? null, '民'),
      ),
    );
  } else {
    rows.push(mkRow('age-3', '到达城堡', fmtTime(slotA.ages.castle), fmtTime(slotB.ages.castle), formatTimeDiff(slotA.ages.castle, slotB.ages.castle)));
  }

  if (slotA.targetAge === 4 || slotB.targetAge === 4) {
    rows.push(mkRow('age-4', '到达帝王', fmtTime(slotA.ages.imperial), fmtTime(slotB.ages.imperial), formatTimeDiff(slotA.ages.imperial, slotB.ages.imperial)));
  } else if (slotA.milestones.buildingDoneAt !== null || slotB.milestones.buildingDoneAt !== null) {
    rows.push(
      mkRow(
        'bld-done',
        '关键建筑完工',
        fmtTime(slotA.milestones.buildingDoneAt, '不适用'),
        fmtTime(slotB.milestones.buildingDoneAt, '不适用'),
        formatTimeDiff(slotA.milestones.buildingDoneAt, slotB.milestones.buildingDoneAt),
      ),
    );
  }

  rows.push(mkRow('tc-idle', '城镇中心闲置', `约 ${mmss(slotA.tcIdleSec)}`, `约 ${mmss(slotB.tcIdleSec)}`, idleDiff));
  if (hasHarassmentEither) rows.push(makeHarassmentRow(slotA, slotB));

  const stockDiff =
    slotA.targetAge !== slotB.targetAge
      ? { text: '目标时代不同', tone: 'neutral' as CompareTone }
      : slotA.stockAtTarget && slotB.stockAtTarget
        ? fmtSignedIntDiff(total4Stock(slotA.stockAtTarget.values), total4Stock(slotB.stockAtTarget.values), '', 'neutral')
        : { text: '—', tone: 'neutral' as CompareTone };
  rows.push(
    mkRow(
      'stock-target',
      '到达目标库存',
      slotA.stockAtTarget ? fmtStockTotalAndParts(slotA.stockAtTarget.values) : '未达到',
      slotB.stockAtTarget ? fmtStockTotalAndParts(slotB.stockAtTarget.values) : '未达到',
      stockDiff,
    ),
  );

  const vilDiff = basisMismatch
    ? { text: '口径不同不硬减', tone: 'neutral' as CompareTone }
    : fmtSignedIntDiff(total4Stock(slotA.villagers.split), total4Stock(slotB.villagers.split), '人', 'neutral');
  rows.push(mkRow('villagers-split', '落地分民配比', fmtSplit(slotA.villagers.split), fmtSplit(slotB.villagers.split), vilDiff));

  const armyCntA = armyTotalCount(snapA);
  const armyCntB = armyTotalCount(snapB);
  const armyDiff = armyCntA !== null && armyCntB !== null ? fmtSignedIntDiff(armyCntA, armyCntB, '兵', 'higher_good') : { text: '—', tone: 'neutral' as CompareTone };
  rows.push(mkRow('army-end', '已成军部队', fmtArmyList(snapA, core), fmtArmyList(snapB, core), armyDiff));

  const hasMarket = slotA.market.enabled || slotB.market.enabled || slotA.market.executedLots > 0 || slotB.market.executedLots > 0;
  if (rows.length < 8 && hasMarket) {
    rows.push(
      mkRow(
        'market',
        '市场交易',
        marketSummaryText(slotA.market),
        marketSummaryText(slotB.market),
        formatCountDiff(slotA.market.executedLots, slotB.market.executedLots, '手'),
      ),
    );
  }

  return { mode: 'standard', syncClockSec: null, slotA, slotB, basisMismatch, rows };
}
