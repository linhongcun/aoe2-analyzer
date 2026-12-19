import { formatHp } from '../../../domain/hpFormat';
import type { Sim2dStatus, Sim2dSide } from '../../../domain/sim2d/types';

export function duelOutcomeTitle(status: Sim2dStatus | 'limit', winner: Sim2dSide | 'draw' | null, winnerName: string, mixed = false): string {
  if (status === 'win' && (winner === 'a' || winner === 'b')) {
    return `${winner.toUpperCase()}${mixed ? ' 方' : ''} · ${winnerName} 获胜`;
  }
  if (status === 'draw') return '平局 · 同时全灭';
  if (status === 'timeout') return '未分 · 超时';
  if (status === 'disengaged') return '未分 · 双方脱离';
  return '未分 · 达到解析上限';
}

export type FinalReading = { hp: number; dismountedAlive?: number } & (
  | { kind: 'one'; maxHpTotal: number; aliveMaxHpTotal?: number }
  | { kind: 'group'; alive: number; initial: number; entities?: boolean }
);

function percentLabel(value: number, max: number) {
  const rounded = Math.round((value * 100) / max);
  if (rounded === 0 && value > 0) return '不足 1%';
  if (rounded === 100 && value < max) return '超过 99%';
  return `${value * 100 === rounded * max ? '' : '约 '}${rounded}%`;
}

/** 只消费胜方结算。单挑下马后的步行上限缺失时，骑乘生命没有可比性。 */
export function finalReading(result: FinalReading) {
  const one = result.kind === 'one';
  const dis = result.dismountedAlive;
  const down = dis !== undefined && Number.isInteger(dis) && dis > 0;
  const value = one ? result.hp : result.alive;
  const max = one ? (down ? result.aliveMaxHpTotal : result.maxHpTotal) : result.initial;
  const valid = (n: number | undefined): n is number => n !== undefined && Number.isFinite(n) && n >= 0 && (one || Number.isInteger(n));
  const ratio = valid(value) && valid(max) && max > 0 && value <= max
    ? { percent: (value / max) * 100, max }
    : null;
  const label = one ? '终局剩余生命' : '终局存活';
  const unit = one ? '' : result.entities ? ' 个实体' : ' 名';
  const fraction = ratio ? ` / ${formatHp(ratio.max)}` : '';
  return {
    primary: valid(value) ? `${label} ${formatHp(value)}${fraction}${unit}` : '终局余量暂无数据',
    percent: ratio?.percent,
    percentText: ratio && percentLabel(value, ratio.max),
    health: !one && Number.isFinite(result.hp) && result.hp >= 0 ? `终局生命 ${formatHp(result.hp)}` : null,
    form: down ? (one ? '已下马' : `下马 ${dis}`) : null,
  };
}
