/** issue 2726：快速解析/静态对照中的独立副弹丸中性已计入摘要（零 React/DOM）。 */
import { expectedHit, fighterCycleRof, primaryExpectedHit, type Fighter } from '../../../domain/duel';
import { fmtTrim } from '../../../domain/shared/formatNumbers';
import type { DuelUnmodeledEntry, DuelUnmodeledInput } from '../../../domain/duelUnmodeled';
import { modeledBasePillLabel } from './duelModeledCopy';
import type { LedgerSummaryChip, LedgerTableRow } from './duelMechLedgerView';

const fmtVal = (v: number) => fmtTrim(v, 3);

function soleOpponentFighter(item: DuelUnmodeledEntry, entries: readonly DuelUnmodeledInput[]): Fighter | undefined {
  const rows = new Map<string, Fighter>();
  for (const entry of entries) {
    if (entry.side === item.side || !entry.fighter) continue;
    rows.set(`${entry.side}:${entry.rowIndex ?? 'single'}:${entry.unit.id}`, entry.fighter);
  }
  return rows.size === 1 ? [...rows.values()][0] : undefined;
}

/** 生成「已计入」中性摘要；绝不伪造逐发命中、实际贡献或 0 值。 */
export function buildStaticSecondaryRows(params: {
  readonly entries: readonly DuelUnmodeledInput[];
  readonly staticModeled: readonly DuelUnmodeledEntry[];
  readonly engineMode: 'analytic' | 'static';
}): { readonly rows: LedgerTableRow[]; readonly chipsA: LedgerSummaryChip[]; readonly chipsB: LedgerSummaryChip[] } {
  const { entries, staticModeled, engineMode } = params;
  const rows: LedgerTableRow[] = [];
  const chipsA: LedgerSummaryChip[] = [];
  const chipsB: LedgerSummaryChip[] = [];
  const engineLabel = engineMode === 'analytic' ? '快速解析' : '静态对照';

  for (const item of staticModeled) {
    const selfF = item.fighter;
    const sec = selfF?.secondaryVolley;
    const oppF = selfF ? soleOpponentFighter(item, entries) : undefined;
    const cycle = selfF ? fighterCycleRof(selfF) : 0;
    const canComputeSingle = Boolean(selfF && sec && oppF && cycle > 0);
    const chips = item.side === 'a' ? chipsA : chipsB;

    for (let i = 0; i < item.mechanisms.length; i++) {
      const m = item.mechanisms[i]!;
      const pillLabel = modeledBasePillLabel(m, item.unit);
      const key = `${item.side}-${item.rowIndex ?? 's'}-${item.unit.id}-static-secondary-${m.techId ?? 'b'}-${i}`;
      const count = sec?.count ?? 0;
      const burstPrefix = sec
        ? sec.isBurstSequential
          ? `每轮最多依次发射 ${count} 支副箭。`
          : `每轮随主弹齐射 ${count} 枚独立副弹丸，周期仍为 ${fmtVal(cycle)} 秒。`
        : '';
      const contribution = canComputeSingle && selfF && sec && oppF
        ? (() => {
            const total = expectedHit(selfF, oppF);
            const primary = primaryExpectedHit(selfF, oppF);
            const secondary = Math.max(0, total - primary);
            return `主弹期望 ${fmtVal(primary)} 点 · 副弹期望 ${fmtVal(secondary)} 点`;
          })()
        : count > 0 && cycle > 0
          ? `每轮 ${count} 枚 · 周期 ${fmtVal(cycle)} 秒`
          : '独立副弹丸已计入';
      const detail = canComputeSingle && selfF && oppF
        ? `${burstPrefix}已计入每轮期望 ${fmtVal(expectedHit(selfF, oppF))} 点，周期 ${fmtVal(cycle)} 秒。${engineLabel}不记录逐发命中和实际贡献。`
        : `${burstPrefix}已计入独立副弹丸，伤害随目标护甲变化。`;
      rows.push({
        key,
        side: item.side,
        sideBadge: item.badge,
        kind: 'static-modeled',
        unit: item.unit,
        unitTitle: item.unit.zh,
        mechLabel: pillLabel,
        rowNote: `${engineLabel}单目标口径`,
        contribution,
        detail,
        status: 'static-modeled',
        statusLabel: '已计入',
        ...(m.sim2dMechId ? { mechId: m.sim2dMechId } : {}),
      });
      const chipLabel = canComputeSingle
        ? contribution.replace('主弹期望 ', '主 ').replace(' 点 · 副弹期望 ', ' / 副 ').replace(/ 点$/, '')
        : `${pillLabel} · 已计入`;
      chips.push({
        key: `${key}-chip`,
        side: item.side,
        label: canComputeSingle ? `${pillLabel} · ${chipLabel}` : chipLabel,
        tone: 'neutral',
        unitId: item.unit.id,
        ...(m.sim2dMechId ? { mechId: m.sim2dMechId } : {}),
        active: true,
        neutralInfo: true,
      });
    }
  }
  return { rows, chipsA, chipsB };
}
