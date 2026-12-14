import type { Sim2dStatus, Sim2dSide } from '../../../domain/sim2d/types';

export function duelOutcomeTitle(status: Sim2dStatus | 'limit', winner: Sim2dSide | 'draw' | null, winnerName: string, mixed = false): string {
  if (status === 'win' && (winner === 'a' || winner === 'b')) {
    return `${winner.toUpperCase()}${mixed ? ' 方' : ''} · ${winnerName}${mixed ? '' : ' '}获胜`;
  }
  if (status === 'draw') return '平局 · 同时全灭';
  if (status === 'timeout') return '未分 · 对局超时';
  if (status === 'disengaged') return '未分 · 脱离接战';
  return '未分 · 解析达到上限';
}
