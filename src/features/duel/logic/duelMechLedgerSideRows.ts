/** issue 2586：机制账本非野战差额、驻军侧级与承受撕裂护甲明细行（零 React/DOM）。 */
import { civByEn } from '../../../data';
import type { DuelUnmodeledInput } from '../../../domain/duelUnmodeled';
import type { Sim2dSide, Sim2dSideSpecialTelemetry, Sim2dSpecialMechId, Sim2dSummary } from '../../../domain/sim2d/types';
import type { Unit } from '../../../domain/types';
import type { LedgerRowStatus, LedgerSummaryChip, LedgerTableRow, LedgerGarrisonEntry } from './duelMechLedgerView';
import {
  CUMULATIVE_LABELS,
  EPS,
  fmtNum,
  fmtSec,
  isTriggeredZeroOutput,
  LEDGER_CUMULATIVE_KEYS,
  mechActiveFromTel,
  NON_FIELD_CUMULATIVE_LABEL,
  statusLabelOf,
  summarizeContribution,
} from './duelMechLedgerTelemetry';

export function buildNonFieldDeltaRows(
  side: Sim2dSide,
  sideTel: Sim2dSideSpecialTelemetry | undefined,
  hasMissingFieldRowTel: boolean,
): LedgerTableRow[] {
  if (!sideTel || hasMissingFieldRowTel) return [];
  const rows: LedgerTableRow[] = [];
  const sideBadge = side.toUpperCase();
  for (const key of LEDGER_CUMULATIVE_KEYS) {
    const sideVal = sideTel[key];
    if (!(sideVal > EPS)) continue;
    let fieldSum = 0;
    for (let i = 0; i < sideTel.rows.length; i++) {
      fieldSum += sideTel.rows[i]![key];
    }
    const diff = sideVal - fieldSum;
    if (diff > EPS) {
      const meta = CUMULATIVE_LABELS[key];
      rows.push({
        key: `${side}-delta-${key}`,
        side,
        sideBadge,
        kind: 'non-field-delta',
        unitTitle: NON_FIELD_CUMULATIVE_LABEL,
        mechLabel: meta.mech,
        rowNote: '累计差额（不可拆源）',
        contribution: `${fmtNum(diff)} ${meta.unit}`,
        status: 'triggered',
        statusLabel: statusLabelOf('triggered'),
      });
    }
  }
  return rows;
}

export function buildGarrisonSideRows(
  side: Sim2dSide,
  sideTel: Sim2dSideSpecialTelemetry | undefined,
  simSummary: Sim2dSummary | undefined,
  garrisonEntries: readonly LedgerGarrisonEntry[],
  fieldMechsOnSide: ReadonlySet<Sim2dSpecialMechId>,
): { rows: LedgerTableRow[]; chips: LedgerSummaryChip[] } {
  const rows: LedgerTableRow[] = [];
  const chips: LedgerSummaryChip[] = [];
  if (!sideTel) return { rows, chips };
  const sideBadge = side.toUpperCase();
  const sideGarrisons = garrisonEntries.filter((g) => g.side === side);
  const bldGarrisons = simSummary?.[side].garrison ?? [];
  const hasFieldRows = (simSummary?.[side].rows.length ?? 0) > 0;
  const sideGarrisonLabel = sideGarrisons.length
    ? sideGarrisons.map((g) => `${g.name}×${g.count}`).join('、')
    : bldGarrisons.map((g) => `${g.name}×${g.initial}`).join('、');

  if (!sideGarrisonLabel) return { rows, chips };

  // 未弹出驻军（ejected === 0）绝不借用野战遥测；同机制野战与弹出驻军共存时标注全侧粒度
  const handledMechs = new Set<Sim2dSpecialMechId>();
  const emittedSideMechs = new Set<Sim2dSpecialMechId>();
  const pushSideMech = (gKey: string, unitName: string, unit: Unit | undefined, mechId: Sim2dSpecialMechId, mechLabel: string, contribution: string, status: LedgerRowStatus, ejected: number, prefix: string, sharedWithField = false, duplicateOfFirst = false) => {
    const note = ejected <= 0 ? `${prefix} · 庇护休眠（未弹出）` : duplicateOfFirst ? `${prefix} · 已弹出（全侧合计见首行，不可拆）` : sharedWithField ? `${prefix} · 全侧粒度（含野战与弹出驻军）` : `${prefix} · 侧级实算（已弹出）`;
    const key = `${side}-gar-${gKey}-${mechId}-${unitName}`;
    rows.push({ key, side, sideBadge, kind: 'garrison-side', ...(unit ? { unit } : {}), unitTitle: unitName, mechLabel, rowNote: note, contribution, status, statusLabel: statusLabelOf(status), mechId });
    if ((status === 'triggered' || status === 'triggered-zero') && !duplicateOfFirst) {
      chips.push({ key: `${key}-chip`, side, label: `${mechLabel}：${contribution}`, tone: mechId === 'unit-aura' ? 'good' : 'link', mechId, active: true });
    }
    handledMechs.add(mechId);
  };

  for (let gIdx = 0; gIdx < sideGarrisons.length; gIdx++) {
    const g = sideGarrisons[gIdx]!;
    const gSum = g.buildingIndex !== undefined
      ? bldGarrisons.find((bg) => bg.buildingIndex === g.buildingIndex && (g.unit ? bg.uid === g.unit.id : bg.name === g.name))
      : bldGarrisons.find((bg) => (g.unit ? bg.uid === g.unit.id : bg.name === g.name));
    const ejected = gSum?.ejected ?? g.ejected;
    const gKey = g.buildingIndex !== undefined ? `b${g.buildingIndex}-${gIdx}` : `i${gIdx}`;
    const prefix = g.placementLabel ? `驻军（${g.placementLabel}）` : '驻军';
    for (const m of g.mechs ?? []) {
      const shared = hasFieldRows && fieldMechsOnSide.has(m.mechId);
      if (ejected <= 0) {
        pushSideMech(gKey, g.name, g.unit, m.mechId, m.label, '未弹出（庇护休眠）', 'idle', 0, prefix, false);
        continue;
      }
      if (emittedSideMechs.has(m.mechId)) {
        const active = mechActiveFromTel(m.mechId, sideTel, m.techId);
        const zeroOut = active && isTriggeredZeroOutput(m.mechId, sideTel, m.techId);
        pushSideMech(gKey, g.name, g.unit, m.mechId, m.label, '见上方同机制全侧合计', active ? (zeroOut ? 'triggered-zero' : 'triggered') : 'idle', ejected, prefix, shared, true);
        continue;
      }
      emittedSideMechs.add(m.mechId);
      if (m.mechId === 'unit-aura') {
        const peak = Math.round(sideTel.auraPeakCovered), active = peak > 0;
        const lost = sideTel.auraLostAt != null ? ` · ${fmtSec(sideTel.auraLostAt)} 秒撤销` : '';
        const dead = sideTel.auraSourceState === 2 ? ' · 光环源已全灭' : '';
        const healed = sideTel.auraHealed > EPS ? ` · 回复 ${fmtNum(sideTel.auraHealed)} 点` : '';
        pushSideMech(gKey, g.name, g.unit, 'unit-aura', m.label, `${active ? `最高覆盖 ${peak} 名${healed}` : '覆盖 0 名'}${lost}${dead}`, active ? 'triggered' : 'idle', ejected, prefix, shared);
      } else if (m.mechId === 'kill-scaling') {
        const peak = Math.round(sideTel.maxKillStacks), total = Math.round(sideTel.totalKillStacksGained), active = total > 0 || peak > 0;
        pushSideMech(gKey, g.name, g.unit, 'kill-scaling', m.label, shared ? `全侧峰值 +${peak} 层（不可拆）` : `峰值 +${peak} 层 · 累计 ${total} 层`, active ? 'triggered' : 'idle', ejected, prefix, shared);
      } else if (m.mechId === 'formation-aura') {
        const active = sideTel.formationPeakValue > EPS;
        pushSideMech(gKey, g.name, g.unit, 'formation-aura', m.label, active ? `全侧峰值 +${fmtNum(sideTel.formationPeakValue)}` : '0', active ? 'triggered' : 'idle', ejected, prefix, shared);
      } else {
        const active = mechActiveFromTel(m.mechId, sideTel, m.techId);
        const zeroOut = active && isTriggeredZeroOutput(m.mechId, sideTel, m.techId);
        const baseContrib = g.unit ? summarizeContribution(m.mechId, g.unit, sideTel, active, undefined, m.techId, sideTel.auraSourceState) : '驻军侧级实算';
        pushSideMech(gKey, g.name, g.unit, m.mechId, m.label, shared ? `全侧 ${baseContrib}（不可拆）` : baseContrib, active ? (zeroOut ? 'triggered-zero' : 'triggered') : 'idle', ejected, prefix, shared);
      }
    }
  }

  if (!hasFieldRows) {
    const totEj = bldGarrisons.reduce((s, x) => s + x.ejected, 0);
    if (!handledMechs.has('unit-aura') && (sideTel.auraPeakCovered > 0 || sideTel.auraSourceState === 2)) {
      const lost = sideTel.auraLostAt != null ? ` · ${fmtSec(sideTel.auraLostAt)} 秒撤销` : '';
      const dead = sideTel.auraSourceState === 2 ? ' · 光环源已全灭' : '';
      const active = sideTel.auraPeakCovered > 0;
      pushSideMech('fb', sideGarrisonLabel, undefined, 'unit-aura', '友军光环', `${active ? `最高覆盖 ${Math.round(sideTel.auraPeakCovered)} 名` : '覆盖 0 名'}${lost}${dead}`, active ? 'triggered' : 'idle', totEj, '驻军');
    }
    if (!handledMechs.has('kill-scaling') && (sideTel.maxKillStacks > 0 || sideTel.totalKillStacksGained > 0)) {
      pushSideMech('fb', sideGarrisonLabel, undefined, 'kill-scaling', '击杀成长', `峰值 +${Math.round(sideTel.maxKillStacks)} 层 · 累计 ${Math.round(sideTel.totalKillStacksGained)} 层`, 'triggered', totEj, '驻军');
    }
  }
  return { rows, chips };
}

export function buildArmorStripReceivedRows(
  side: Sim2dSide,
  sideTel: Sim2dSideSpecialTelemetry | undefined,
  simSummary: Sim2dSummary | undefined,
  entries: readonly DuelUnmodeledInput[],
): { rows: LedgerTableRow[]; chips: LedgerSummaryChip[] } {
  const rows: LedgerTableRow[] = [];
  const chips: LedgerSummaryChip[] = [];
  if (!sideTel || !(sideTel.maxArmorStrippedReceived > 0)) return { rows, chips };
  const sideBadge = side.toUpperCase();
  const sideEntries = entries.filter((e) => e.side === side);
  let matchedRow = false;
  for (let i = 0; i < sideTel.rows.length; i++) {
    const rt = sideTel.rows[i]!;
    if (!(rt.maxArmorStrippedReceived > 0)) continue;
    matchedRow = true;
    const entry = sideEntries.find((e) => e.rowIndex === i);
    const civZh = entry ? (civByEn(entry.civ)?.zh ?? entry.civ) : sideBadge;
    const unitTitle = entry ? `${civZh} · ${entry.unit.zh}` : (simSummary?.[side].rows[i]?.name ?? `${sideBadge} 第 ${i + 1} 行`);
    const peak = Math.round(rt.maxArmorStrippedReceived);
    const key = `${side}-armor-recv-${i}`;
    rows.push({
      key, side, sideBadge, kind: 'field', ...(entry ? { unit: entry.unit } : {}),
      unitTitle, mechLabel: '承受撕裂护甲', rowNote: `野战第 ${i + 1} 行（受削甲）`,
      contribution: `承受削甲峰值 -${peak}`, status: 'triggered', statusLabel: statusLabelOf('triggered'), mechId: 'armor-strip',
    });
    chips.push({ key: `${key}-chip`, side, label: `承受削甲峰值 -${peak}`, tone: 'warn', ...(entry ? { unitId: entry.unit.id } : {}), mechId: 'armor-strip', active: true });
  }
  if (!matchedRow) {
    const peak = Math.round(sideTel.maxArmorStrippedReceived);
    const key = `${side}-armor-recv-side`;
    rows.push({
      key, side, sideBadge, kind: 'garrison-side', unitTitle: `${sideBadge} 侧`,
      mechLabel: '承受撕裂护甲', rowNote: '侧级承受峰值',
      contribution: `承受削甲峰值 -${peak}`, status: 'triggered', statusLabel: statusLabelOf('triggered'), mechId: 'armor-strip',
    });
    chips.push({ key: `${key}-chip`, side, label: `承受削甲峰值 -${peak}`, tone: 'warn', mechId: 'armor-strip', active: true });
  }
  return { rows, chips };
}
