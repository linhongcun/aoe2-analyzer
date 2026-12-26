/** 驻军回血页面的时长格式化（含极小正时长下限）、相对差、来源提示、状态文案与分享分治纯函数（issue 2626）。 */
import type { GarrisonEntry } from '../../../domain/garrisonGeneral';
import type { HealingComparison, HealingConfig, HealingResult, HealingStatus } from '../../../domain/garrisonHealing';

export function formatHealingNumber(value: number, maxFractionDigits = 2): string {
  return value.toLocaleString('zh-CN', { maximumFractionDigits: maxFractionDigits });
}

export function formatHealingExact(value: number): string {
  if (Number.isInteger(value)) return String(value);
  const digits = Math.abs(value) < 0.1 ? 6 : 4;
  return String(Number(value.toFixed(digits)));
}

/** 仅合法已达目标输出 0 游戏秒；正时长舍入为零时输出「不足 0.01 游戏秒」。 */
export function formatHealingSeconds(seconds: number | null, status: HealingStatus): string {
  if (seconds === null || !Number.isFinite(seconds)) return '待核实';
  if (status === 'complete' || seconds === 0) return '0 游戏秒';
  if (seconds > 0 && Number(seconds.toFixed(2)) === 0) return '不足 0.01 游戏秒';
  return `${formatHealingNumber(seconds)} 游戏秒`;
}

export interface HealingTimeDelta {
  readonly kind: 'faster' | 'same' | 'slower';
  readonly text: string;
}

const isComputable = (status: HealingStatus) => status === 'valid' || status === 'complete';

/** 两侧均可算时按原始值计算游戏秒差，保留极小正差下限文案。 */
export function healingTimeDelta(side: HealingComparison, ref: HealingComparison): HealingTimeDelta | null {
  if (!isComputable(side.status) || !isComputable(ref.status)) return null;
  if (side.seconds === null || ref.seconds === null || !Number.isFinite(side.seconds) || !Number.isFinite(ref.seconds)) return null;
  const diff = side.seconds - ref.seconds;
  if (Math.abs(diff) < 1e-9) return { kind: 'same', text: '用时相同' };
  const abs = Math.abs(diff);
  const amountText = Number(abs.toFixed(2)) === 0 ? '不足 0.01' : formatHealingNumber(abs);
  if (diff < 0) return { kind: 'faster', text: `快 ${amountText} 秒` };
  return { kind: 'slower', text: `慢 ${amountText} 秒` };
}

export function healingBarPercent(seconds: number | null, maxSeconds: number): number {
  if (seconds === null || !Number.isFinite(seconds) || !Number.isFinite(maxSeconds) || seconds <= 0 || maxSeconds <= 0) return 0;
  return Math.max(4, Math.min(100, (seconds / maxSeconds) * 100));
}

export function describeHealingIncomingSource(rawSearch: string): string {
  const trimmed = rawSearch.startsWith('?') ? rawSearch.slice(1) : rawSearch;
  if (!trimmed) return '默认条件 · 只算 1 名村民';
  const params = new URLSearchParams(trimmed);
  if (!params.has('hv') && params.get('from') === 'building') {
    return '带入建筑与文明，默认从 1 HP 恢复到上限';
  }
  return '按链接带入条件 · 仅算 1 个驻留对象';
}

export interface HealingSharePolicy {
  readonly mode: 'locked' | 'disabled' | 'plan' | 'conditions';
  readonly buttonLabel: string;
  readonly manualLabel: string;
  readonly hint: string | null;
}

export function healingSharePolicy(input: {
  locked: boolean;
  result: HealingResult;
  config: HealingConfig;
  hasCandidates: boolean;
  ready: boolean;
}): HealingSharePolicy {
  if (input.locked) {
    return { mode: 'locked', buttonLabel: '复制回血方案', manualLabel: '回血方案链接', hint: null };
  }
  if (!input.ready) {
    return { mode: 'disabled', buttonLabel: '复制回血方案', manualLabel: '回血方案链接', hint: '已保留当前条件。重新加载后再计算和分享。' };
  }
  if (input.result.status === 'invalid' || !input.hasCandidates || (input.result.status === 'ineligible' && input.config.entry !== 'deposit')) {
    return { mode: 'disabled', buttonLabel: '复制回血方案', manualLabel: '回血方案链接', hint: '地址仅保留上次有效值，修正后再分享。' };
  }
  if (input.result.status === 'valid' || input.result.status === 'complete') {
    return { mode: 'plan', buttonLabel: '复制回血方案', manualLabel: '回血方案链接', hint: null };
  }
  return { mode: 'conditions', buttonLabel: '复制条件', manualLabel: '条件链接', hint: '仅分享条件，重开后仍显示原因。' };
}

export function healingPausedHeadline(status: HealingStatus, entry: GarrisonEntry, hasCandidates: boolean): string {
  if (!hasCandidates) return '当前建筑没有可用驻留单位，请更换建筑。';
  if (status === 'zero-rate') return '能留驻，但建筑治疗速率为零。';
  if (status === 'unverified') return '资格待核实，已暂停估算。';
  if (status === 'ineligible') {
    return entry === 'deposit' ? '圣物只能存放，没有生命值，无法测算回血。' : '当前驻留方式不适用，已暂停计算。';
  }
  return '主结果与草药对照已暂停。';
}
