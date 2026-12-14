import { formatHp } from '../../../domain/hpFormat';

/** 对局内推算时长（游戏秒）：百分位四舍五入并去掉尾零；绝不混入设备毫秒。 */
export function formatGameSeconds(value: number): string {
  if (!Number.isFinite(value)) return '—';
  const negative = value < 0;
  const scaled = Math.round(Math.abs(value) * 100);
  if (scaled === 0) return '0';
  const whole = Math.floor(scaled / 100);
  const frac = scaled % 100;
  const body = frac === 0 ? String(whole) : frac % 10 === 0 ? `${whole}.${Math.floor(frac / 10)}` : `${whole}.${String(frac).padStart(2, '0')}`;
  return negative ? `-${body}` : body;
}

/** 设备诊断耗时只在一处明示单位，不参与战报、分享图或批次均值。 */
export function formatComputeMs(value: number): string {
  return formatHp(value);
}
