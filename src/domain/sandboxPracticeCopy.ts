import type { SandboxPracticePauseReason, SandboxPracticeStepRecord, SandboxPracticeStatus } from './sandboxPracticeContract';
import { formatDeltaSecZh } from './sandboxPracticeEngine';
import type { SandboxOrderedStepItem } from './sandboxTimelineContract';

export type SandboxPracticeClearKind = 'reset' | 'exit' | 'edit_param' | 'recompute' | 'leave';

export function formatPracticeClockTenth(tenth: number): string {
  const safe = Number.isFinite(tenth) ? Math.max(0, Math.round(tenth)) : 0;
  const wholeSec = Math.floor(safe / 10);
  const frac = safe % 10;
  const mins = Math.floor(wholeSec / 60);
  const remSec = wholeSec % 60;
  const base = `${mins}:${String(remSec).padStart(2, '0')}`;
  return frac === 0 ? base : `${base}.${frac}`;
}

export function practiceStatusLabel(status: SandboxPracticeStatus): string {
  if (status === 'running') return '计时中';
  if (status === 'paused') return '已暂停';
  if (status === 'completed') return '本轮完成';
  if (status === 'idle') return '待开始';
  return '本轮已结束';
}

export function deviationLongText(record: SandboxPracticeStepRecord): string {
  const amount = formatDeltaSecZh(Math.abs(record.deltaTenth ?? 0));
  if (record.deviationKind === 'early') return `较步骤开始早记 ${amount} 秒`;
  if (record.deviationKind === 'late') return `较步骤开始晚记 ${amount} 秒`;
  if (record.deviationKind === 'on_time') return '与计划同刻';
  return '约时不比较早晚';
}

export function deviationShortText(record: SandboxPracticeStepRecord): string {
  const amount = formatDeltaSecZh(Math.abs(record.deltaTenth ?? 0));
  if (record.deviationKind === 'early') return `早记 ${amount} 秒`;
  if (record.deviationKind === 'late') return `晚记 ${amount} 秒`;
  if (record.deviationKind === 'on_time') return '与计划同刻';
  return '约时不比较早晚';
}

export function distanceText(step: SandboxOrderedStepItem, currentElapsedTenth: number): string | null {
  if (step.timePrecision !== 'exact_0_1s') return null;
  const distance = step.startAtTenth - currentElapsedTenth;
  if (distance > 0) return `还有 ${formatDeltaSecZh(distance)} 秒`;
  if (distance === 0) return '现在到点';
  return `已过 ${formatDeltaSecZh(distance)} 秒`;
}

export function pauseReasonText(reason: SandboxPracticePauseReason | null): string {
  if (reason === 'preview_play') return '播放预览时已暂停跟练。继续跟练会停下预览。';
  if (reason === 'duel_modal') return '验算期间已暂停。返回后请手动继续。';
  if (reason === 'editing') return '跟练已暂停。修改后将清空本轮记录。';
  if (reason === 'clear_canceled') return '已取消，保留本轮记录。请手动继续。';
  if (reason === 'all_views_hidden') return '跟练页面均已隐藏。计时暂停，请手动继续。';
  if (reason === 'continuity_lost') return '计时中断，已停在最后一次可信记录。请手动继续。';
  if (reason === 'undo_from_completed') return '已撤销记录。继续后才能补记。';
  return '已暂停。继续后才能确认。';
}

export interface SandboxPracticeActionFacts {
  readonly costLineZh: string | null;
  readonly eventLineZh: string | null;
}

const STOCK_ZH = { food: '食物', wood: '木材', gold: '黄金', stone: '石料' } as const;
type StockKey = keyof typeof STOCK_ZH;
const STOCK_KEYS = Object.keys(STOCK_ZH) as readonly StockKey[];

function stockAmountText(value: number): string {
  const rounded = Math.round(value);
  if (Math.abs(value - rounded) < 0.05) return String(rounded);
  return (Math.round(value * 10) / 10).toFixed(1).replace(/\.0$/, '');
}

function negativeStockKeys(delta: Readonly<Record<StockKey, number>>): readonly StockKey[] {
  return STOCK_KEYS.filter((key) => (delta[key] ?? 0) < -1e-7);
}

/** 当前任务的适用扣费、点击与完工事实（由本步动作账本推导，绝不把子事件误作确认依据）。 */
export function actionFactLines(
  step: SandboxOrderedStepItem,
  resolveEntityLabel?: (entityKind: string | undefined, entityId: number | undefined, fallback: string) => string,
): SandboxPracticeActionFacts {
  const spendEvents = step.cashflowEvents
    .filter((ev) => negativeStockKeys(ev.delta).length > 0)
    .slice()
    .sort((a, b) => a.seq - b.seq);

  const groups = new Map<string, typeof spendEvents>();
  for (const ev of spendEvents) {
    const key = `${ev.kind}:${ev.entityKind ?? 'none'}:${ev.entityId ?? ev.labelZh}`;
    const list = groups.get(key);
    if (list) list.push(ev);
    else groups.set(key, [ev]);
  }

  const firstSpend = spendEvents[0] ?? null;
  const paymentTenth = firstSpend ? Math.max(0, Math.round(firstSpend.atSec * 10)) : null;
  let costLineZh: string | null = null;
  const eventTokens: Array<{ readonly atTenth: number; readonly text: string }> = [];

  if (firstSpend && paymentTenth !== null) {
    if (groups.size > 1) {
      const groupedPayments = [...groups.values()].map((list) => {
        const first = list[0]!;
        return { list, first, atTenth: Math.max(0, Math.round(first.atSec * 10)) };
      });
      const sameTenth = groupedPayments.every((item) => item.atTenth === paymentTenth);
      if (sameTenth) {
        eventTokens.push({ atTenth: paymentTenth, text: `${groups.size} 项扣费 ${formatPracticeClockTenth(paymentTenth)}` });
      } else {
        for (const item of groupedPayments) {
          const fallbackLabel = item.first.labelZh.replace(/\s*×\s*\d+$/, '');
          const baseLabel = resolveEntityLabel?.(item.first.entityKind, item.first.entityId, fallbackLabel) ?? fallbackLabel;
          eventTokens.push({ atTenth: item.atTenth, text: `${baseLabel}扣费 ${formatPracticeClockTenth(item.atTenth)}` });
        }
      }
    } else {
      const grouped = [...groups.values()][0] ?? [];
      const negativeKeys = [...new Set(grouped.flatMap((ev) => negativeStockKeys(ev.delta)))];
      const usesPayVerb = step.actions.some((action) => action.kind === 'build' || action.kind === 'train');
      eventTokens.push({ atTenth: paymentTenth, text: `${usesPayVerb ? '实付' : '扣费'} ${formatPracticeClockTenth(paymentTenth)}` });
      if (negativeKeys.length === 1) {
        const key = negativeKeys[0]!;
        const before = grouped[0]?.before[key];
        const after = grouped[grouped.length - 1]?.after[key];
        if (typeof before === 'number' && typeof after === 'number') {
          const parts = [`起始${STOCK_ZH[key]} ${stockAmountText(step.preStock[key])}`];
          if (paymentTenth !== step.startAtTenth) parts.push(`扣费前 ${stockAmountText(before)}`);
          parts.push(`扣费后 ${stockAmountText(after)}`);
          costLineZh = parts.join(' · ');
        }
      }
    }
  }

  for (const ev of step.subEvents) {
    if (ev.kind === 'click') eventTokens.push({ atTenth: ev.atTenth, text: `${ev.labelZh} ${formatPracticeClockTenth(ev.atTenth)}` });
    if (ev.kind === 'reach') eventTokens.push({ atTenth: ev.atTenth, text: `到达 ${formatPracticeClockTenth(ev.atTenth)}` });
    if (ev.kind === 'done') eventTokens.push({ atTenth: ev.atTenth, text: `完工 ${formatPracticeClockTenth(ev.atTenth)}` });
  }
  const seen = new Set<string>();
  const orderedTokens = eventTokens
    .sort((a, b) => a.atTenth - b.atTenth)
    .filter((token) => {
      if (seen.has(token.text)) return false;
      seen.add(token.text);
      return true;
    });
  return { costLineZh, eventLineZh: orderedTokens.length > 0 ? orderedTokens.map((x) => x.text).join(' · ') : null };
}

export function actionGuidanceLines(step: SandboxOrderedStepItem): readonly string[] {
  const out: string[] = [];
  const kinds = new Set(step.actions.map((action) => action.kind));
  if (kinds.has('ageUp') && kinds.has('research')) out.push('先研究织布机，城镇中心空出后再点升级。');
  const farmBuild = step.actions.find((action) => action.kind === 'build' && action.entityId === 50);
  if (farmBuild) {
    const delta = step.deltaFromPrevStep;
    const moved = delta && delta.wood < 0 && delta.food > 0 ? Math.min(-delta.wood, delta.food) : null;
    if (moved && moved > 0) out.push(`${moved} 人从伐木转去种田。每块用木材 ${Math.round(farmBuild.cost.wood)}。`);
    const waitsForWood = step.preStock.wood + 1e-6 < farmBuild.cost.wood && (farmBuild.paidAt ?? 0) > step.startAtSec + 0.05;
    if (waitsForWood) out.push('等木材到位再铺田。');
  }
  if (kinds.has('train')) out.push('现在安排产线，成军时刻另看方案预览。');
  return out;
}

export function clearDialogCopy(kind: SandboxPracticeClearKind): { readonly title: string; readonly confirm: string; readonly keepPlan: boolean } {
  if (kind === 'reset') return { title: '重置本轮跟练？', confirm: '清空并重置', keepPlan: true };
  if (kind === 'exit') return { title: '退出跟练？', confirm: '清空并退出', keepPlan: true };
  if (kind === 'edit_param') return { title: '修改配置并结束跟练？', confirm: '清空并修改', keepPlan: false };
  if (kind === 'recompute') return { title: '重新生成并结束跟练？', confirm: '清空并重算', keepPlan: false };
  return { title: '离开沙盘并结束跟练？', confirm: '清空并离开', keepPlan: false };
}

export function clearDialogBody(elapsedTenth: number, confirmed: number, total: number, keepPlan: boolean): string {
  return `用时 ${formatPracticeClockTenth(elapsedTenth)}，已确认 ${confirmed} / ${total} 步。本轮用时、记录和偏差都会清空，无法恢复。${keepPlan ? '当前方案保留。' : ''}`;
}
