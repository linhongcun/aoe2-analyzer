/**
 * issue 2586：20 项二期特色机制贡献账本视图模型（零 React / 零 DOM / 零静态 CORE）。
 * 严守 issue 2580 冻结口径：46 侧级标量五类分账（仅 31 累计类允许求非野战正差额），
 * 严禁复用缺行回退，支持纯驻军独立侧级明细行、无数据阻断与 5 态分流。
 */
import { civByEn } from '../../../data';
import type { DuelUnmodeledEntry, DuelUnmodeledInput } from '../../../domain/duelUnmodeled';
import { collectDuelUnmodeledWithCivGuidance } from './duelModeledStatusCopy';
import { partitionDuelSpecialMechanisms } from '../../../domain/duelUnmodeledPartition';
import type {
  Sim2dSide,
  Sim2dSpecialMechId,
  Sim2dSpecialTelemetry,
  Sim2dSummary,
} from '../../../domain/sim2d/types';
import type { Unit } from '../../../domain/types';
import { buildCombatBreakdownAndRamRows, isCoveredByCombatBreakdown } from './duelMechLedgerRam';
import { buildModeledMechanismView, collectUniqueHeroLimitNotices, modeledBasePillLabel, type UniqueHeroLimitNotice } from './duelModeledCopy';
import { buildStaticSecondaryRows } from './duelMechLedgerStatic';
import {
  buildArmorStripReceivedRows,
  buildGarrisonSideRows,
  buildNonFieldDeltaRows,
} from './duelMechLedgerSideRows';
import {
  isTriggeredZeroOutput,
  resolveStrictRowTelemetry,
  statusLabelOf,
  summarizeContribution,
  type LedgerRowStatus,
} from './duelMechLedgerTelemetry';
import type { DuelEngineKind } from './sim2dAdapter';

export {
  LEDGER_CUMULATIVE_KEYS,
  LEDGER_INSTANT_KEYS,
  LEDGER_NULLABLE_TIME_KEYS,
  LEDGER_PEAK_KEYS,
  LEDGER_UNIQUE_KEYS,
  NON_FIELD_CUMULATIVE_LABEL,
  resolveStrictRowTelemetry,
  type LedgerRowStatus,
} from './duelMechLedgerTelemetry';

export interface LedgerSummaryChip {
  readonly key: string;
  readonly side: Sim2dSide;
  readonly label: string;
  readonly tone: 'good' | 'warn' | 'link' | 'neutral';
  readonly unitId?: number;
  readonly mechId?: Sim2dSpecialMechId;
  readonly active: boolean;
  readonly neutralInfo?: boolean;
}

export interface LedgerTableRow {
  readonly key: string;
  readonly side: Sim2dSide;
  readonly sideBadge: string;
  readonly kind: 'field' | 'garrison-side' | 'non-field-delta' | 'static-modeled';
  readonly unit?: Unit;
  readonly unitTitle: string;
  readonly mechLabel: string;
  readonly rowNote: string;
  readonly contribution: string;
  readonly detail?: string;
  readonly status: LedgerRowStatus;
  readonly statusLabel: string;
  readonly mechId?: Sim2dSpecialMechId;
}

export interface DuelMechLedgerModel {
  readonly hasContent: boolean;
  readonly isFallback: boolean;
  readonly hasAnyInactive: boolean;
  readonly chipsA: readonly LedgerSummaryChip[];
  readonly chipsB: readonly LedgerSummaryChip[];
  readonly tableRows: readonly LedgerTableRow[];
  readonly heroNotices: readonly UniqueHeroLimitNotice[];
  readonly modeledEntries: readonly DuelUnmodeledEntry[];
  readonly fallbackNotice?: string;
}

export interface LedgerGarrisonEntry {
  readonly side: Sim2dSide;
  readonly name: string;
  readonly unit?: Unit;
  readonly count: number;
  readonly ejected: number;
  readonly buildingIndex?: number;
  readonly placementLabel?: string;
  readonly mechs?: readonly { readonly mechId: Sim2dSpecialMechId; readonly label: string; readonly techId?: number }[];
}

export function buildDuelMechLedgerModel(params: {
  readonly entries: readonly DuelUnmodeledInput[];
  readonly garrisonEntries?: readonly LedgerGarrisonEntry[];
  readonly group?: boolean;
  readonly mixed?: boolean;
  readonly engineKind?: DuelEngineKind;
  readonly activeSim2dMechs?: ReadonlySet<Sim2dSpecialMechId>;
  readonly specialTelemetry?: Sim2dSpecialTelemetry;
  readonly simSummary?: Sim2dSummary;
}): DuelMechLedgerModel {
  const { entries, garrisonEntries = [], group = false, mixed = false, engineKind, activeSim2dMechs, specialTelemetry, simSummary } = params;
  const allItems = collectDuelUnmodeledWithCivGuidance(entries, { omitModeledMeleeTrample: true, omitModeledRangedSplash: true, omitModeledPassThrough: true });
  const engineMode = engineKind === 'sim2d' ? 'sim2d' : engineKind === 'analytic-fallback' ? 'analytic' : 'static';
  const { modeled, staticModeled } = partitionDuelSpecialMechanisms(allItems, { engineMode, activeSim2dMechs });
  const isFallback = engineMode !== 'sim2d';

  const chipsA: LedgerSummaryChip[] = [];
  const chipsB: LedgerSummaryChip[] = [];
  const tableRows: LedgerTableRow[] = [];
  let hasAnyInactive = false;

  const missingRowBySide: Record<Sim2dSide, boolean> = { a: false, b: false };
  const fieldMechsBySide: Record<Sim2dSide, Set<Sim2dSpecialMechId>> = { a: new Set(), b: new Set() };

  for (const item of modeled) {
    const sideTel = specialTelemetry?.[item.side];
    const hasRowIndex = item.rowIndex !== undefined;
    const rowTel = isFallback ? undefined : hasRowIndex ? resolveStrictRowTelemetry(sideTel, item.rowIndex) : sideTel;
    if (!isFallback && hasRowIndex && !rowTel) missingRowBySide[item.side] = true;

    const rowSummary = item.rowIndex !== undefined ? simSummary?.[item.side].rows[item.rowIndex] : undefined;
    const rowShots = rowSummary ? { shotsFired: rowSummary.shotsFired, shotsHit: rowSummary.shotsHit } : undefined;
    const civZh = civByEn(item.civ)?.zh ?? item.civ;

    for (let i = 0; i < item.mechanisms.length; i++) {
      const m = item.mechanisms[i]!;
      if (m.sim2dMechId) fieldMechsBySide[item.side].add(m.sim2dMechId);
      if (!isFallback && rowTel && isCoveredByCombatBreakdown(item.unit.id, m.sim2dMechId, rowSummary?.combatBreakdown)) {
        continue;
      }
      const baseLabel = modeledBasePillLabel(m, item.unit);
      if (isFallback) {
        hasAnyInactive = true;
        tableRows.push({
          key: `${item.side}-${item.rowIndex ?? 's'}-${item.unit.id}-${m.kind}-${m.techId ?? 'b'}-${i}`,
          side: item.side,
          sideBadge: item.badge,
          kind: 'field',
          unit: item.unit,
          unitTitle: `${civZh} · ${item.unit.zh}`,
          mechLabel: baseLabel,
          rowNote: '野战行',
          contribution: '回落无数据',
          status: 'fallback-no-data',
          statusLabel: statusLabelOf('fallback-no-data'),
          mechId: m.sim2dMechId,
        });
        continue;
      }

      if (!rowTel) {
        hasAnyInactive = true;
        tableRows.push({
          key: `${item.side}-${item.rowIndex ?? 's'}-${item.unit.id}-${m.kind}-${m.techId ?? 'b'}-${i}`,
          side: item.side,
          sideBadge: item.badge,
          kind: 'field',
          unit: item.unit,
          unitTitle: `${civZh} · ${item.unit.zh}`,
          mechLabel: baseLabel,
          rowNote: '野战行（缺行遥测）',
          contribution: '无数据',
          status: 'no-data',
          statusLabel: statusLabelOf('no-data'),
          mechId: m.sim2dMechId,
        });
        continue;
      }

      const view = buildModeledMechanismView(item, m, entries, rowTel, { simSummary, group, mixed });
      if (!view.active) hasAnyInactive = true;
      const contrib = summarizeContribution(m.sim2dMechId, item.unit, rowTel, view.active, rowShots, m.techId, sideTel?.auraSourceState);
      const zeroOut = view.active && isTriggeredZeroOutput(m.sim2dMechId, rowTel, m.techId);
      const status: LedgerRowStatus = view.active ? (zeroOut ? 'triggered-zero' : 'triggered') : 'idle';
      const chip: LedgerSummaryChip = {
        key: `${item.side}-${item.rowIndex ?? 's'}-${item.unit.id}-${m.kind}-${m.techId ?? 'b'}-${i}`,
        side: item.side,
        label: view.active ? `${baseLabel} · ${contrib}` : `${baseLabel} · 未触发`,
        tone: !view.active || zeroOut ? 'neutral' : m.sim2dMechId === 'unit-aura' || m.sim2dMechId === 'formation-aura' || m.sim2dMechId === 'regen' ? 'good' : 'warn',
        unitId: item.unit.id,
        mechId: m.sim2dMechId,
        active: view.active,
      };
      if (item.side === 'a') chipsA.push(chip);
      else chipsB.push(chip);

      tableRows.push({
        key: chip.key,
        side: item.side,
        sideBadge: item.badge,
        kind: 'field',
        unit: item.unit,
        unitTitle: `${civZh} · ${item.unit.zh}`,
        mechLabel: baseLabel,
        rowNote: hasRowIndex ? `野战第 ${item.rowIndex! + 1} 行` : '野战',
        contribution: contrib,
        detail: view.detail,
        status,
        statusLabel: statusLabelOf(status),
        mechId: m.sim2dMechId,
      });
    }
  }

  // 非野战侧级驻军明细行、承受撕裂护甲行 & 38 项累计类非野战正差额行（缺行严格阻断）
  if (!isFallback) {
    const bdRes = buildCombatBreakdownAndRamRows({ simSummary, specialTelemetry, entries });
    tableRows.push(...bdRes.rows);
    chipsA.push(...bdRes.chipsA);
    chipsB.push(...bdRes.chipsB);
    for (const side of ['a', 'b'] as const) {
      const recvRes = buildArmorStripReceivedRows(side, specialTelemetry?.[side], simSummary, entries);
      tableRows.push(...recvRes.rows);
      if (side === 'a') chipsA.push(...recvRes.chips);
      else chipsB.push(...recvRes.chips);

      const garRes = buildGarrisonSideRows(side, specialTelemetry?.[side], simSummary, garrisonEntries, fieldMechsBySide[side]);
      tableRows.push(...garRes.rows);
      if (side === 'a') chipsA.push(...garRes.chips);
      else chipsB.push(...garRes.chips);

      const deltaRows = buildNonFieldDeltaRows(side, specialTelemetry?.[side], missingRowBySide[side]);
      tableRows.push(...deltaRows);
      for (const dr of deltaRows) {
        const chip: LedgerSummaryChip = {
          key: dr.key,
          side,
          label: `${dr.mechLabel} ${dr.contribution}`,
          tone: 'link',
          active: true,
        };
        if (side === 'a') chipsA.push(chip);
        else chipsB.push(chip);
      }
    }
  }

  if (isFallback && staticModeled.length) {
    const staticRes = buildStaticSecondaryRows({ entries, staticModeled, engineMode: engineMode === 'analytic' ? 'analytic' : 'static' });
    tableRows.push(...staticRes.rows);
    chipsA.push(...staticRes.chipsA);
    chipsB.push(...staticRes.chipsB);
  }

  const heroNotices = modeled.length > 0 ? collectUniqueHeroLimitNotices(entries) : [];
  const hasContent = tableRows.length > 0;
  return {
    hasContent,
    isFallback,
    hasAnyInactive,
    chipsA,
    chipsB,
    tableRows,
    heroNotices,
    modeledEntries: modeled,
  };
}
