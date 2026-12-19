import { civByEn } from '../../../data';
import type { DuelResult, GroupResult, OneVOneResult } from '../../../domain/duel';
import { formatHp } from '../../../domain/hpFormat';
import type { MixedDuelInput } from '../../../domain/mixedDuelParams';
import type { MixedFightResult } from '../../../domain/mixedFight';
import type { Sim2dSummary } from '../../../domain/sim2d/types';
import { effectiveOneMaxHp, formatMixedDismountTag, formatMountedCompactTag } from './dismountFormat';
import type { Resolved } from './duelSide';
import { formatGameSeconds } from './duelTime';

export const GROUP_STOP_LABELS = { timeout: '未分 · 对局超时', limit: '未分 · 解析达到上限', disengaged: '未分 · 脱离接战' } as const;
export type DuelSummaryWinner = 'a' | 'b' | 'draw' | 'warn';
export type DuelSummaryIcon = 'trophy' | 'info' | 'rotate-ccw' | 'calculator';
export interface DuelSummaryMetric { prefix: string; value: string }
export interface DuelSummary { winner: DuelSummaryWinner; icon: DuelSummaryIcon; headline: string; metrics: DuelSummaryMetric[]; modelLabel?: '快速解析' | '静态对照' }

const secMetric = (duration: number): DuelSummaryMetric => ({ prefix: '用时 ', value: `${formatGameSeconds(duration)} 游戏秒` });
const drawSummary = (duration: number, extra: DuelSummaryMetric[] = []): DuelSummary => ({ winner: 'draw', icon: 'trophy', headline: '平局 · 同时全灭', metrics: [secMetric(duration), ...extra] });
const stopSummary = (status: keyof typeof GROUP_STOP_LABELS, duration: number, extra: DuelSummaryMetric[] = []): DuelSummary => ({ winner: 'draw', icon: 'info', headline: GROUP_STOP_LABELS[status], metrics: [secMetric(duration), ...extra] });
const unitWinHeadline = (w: 'a' | 'b', a: Resolved, b: Resolved) => `${w === 'a' ? 'A' : 'B'} · ${(w === 'a' ? a : b).u.zh} 获胜`;

export function summarizeOneVOne(a: Resolved, b: Resolved, r: DuelResult | OneVOneResult): DuelSummary {
  if (('outcome' in r && r.outcome === 'both-no-attack') || (!r.ab.canAttack && !r.ba.canAttack)) {
    return { winner: 'draw', icon: 'info', headline: '双方均无普通攻击', metrics: [{ prefix: '无法通过普通攻击分出胜负', value: '' }] };
  }
  if ('outcome' in r && r.outcome === 'no-kill') return { winner: 'draw', icon: 'info', headline: '无法通过普通攻击击杀', metrics: [] };
  if ('mode' in r && r.mode === 'contact') {
    if (r.status === 'disengaged') return stopSummary('disengaged', r.duration, [{ prefix: 'A 剩余 ', value: `${r.aHp > 0 ? 1 : 0} / 1` }, { prefix: 'B 剩余 ', value: `${r.bHp > 0 ? 1 : 0} / 1` }]);
    if (r.status === 'timeout' || r.status === 'limit') return stopSummary(r.status, r.duration);
    if (r.status === 'draw' || r.winner === 'draw' || r.winner === null) return drawSummary(r.duration);
  } else if (r.winner === 'draw') {
    return drawSummary(r.duration);
  }
  const w = r.winner as 'a' | 'b';
  const side = w === 'a' ? a : b;
  return { winner: w, icon: 'trophy', headline: unitWinHeadline(w, a, b), metrics: [secMetric(r.duration), { prefix: '剩余生命 ', value: `${formatHp(r.remaining)} / ${formatHp(side.F.hp)}` }] };
}

export function summarizeGroup(a: Resolved, b: Resolved, g: GroupResult, counts?: { na: number; nb: number }): DuelSummary | null {
  if (g.status === 'error') return null;
  if (g.status === 'disengaged') {
    return stopSummary('disengaged', g.duration, [
      { prefix: 'A 剩余 ', value: counts ? `${g.aAlive} / ${counts.na}` : String(g.aAlive) },
      { prefix: 'B 剩余 ', value: counts ? `${g.bAlive} / ${counts.nb}` : String(g.bAlive) },
    ]);
  }
  if (g.status === 'timeout' || g.status === 'limit') return stopSummary(g.status, g.duration);
  if (g.winner === 'draw' || !g.winner) return drawSummary(g.duration);
  return {
    winner: g.winner, icon: 'trophy', headline: unitWinHeadline(g.winner, a, b),
    metrics: [secMetric(g.duration), { prefix: '剩余 ', value: `${g.winner === 'b' ? g.bAlive : g.aAlive} 个单位` }, { prefix: '总生命 ', value: formatHp(g.hpLeft) }],
  };
}

export function summarizeMixed(result: MixedFightResult, input: MixedDuelInput): DuelSummary | null {
  if (result.status === 'error') return null;
  if (result.status === 'win') {
    const s = result.winner;
    const army = result[s];
    return {
      winner: s, icon: 'trophy', headline: `${s.toUpperCase()} 方 · ${civByEn(input[s].civ)?.zh ?? input[s].civ}获胜`,
      metrics: [secMetric(result.duration), { prefix: '剩余 ', value: `${army.total.alive} / ${army.total.initial} 个` }],
    };
  }
  if (result.status === 'draw') return drawSummary(result.duration, [{ prefix: '双方均无存活', value: '' }]);
  return stopSummary(result.status, result.duration, [
    { prefix: 'A 剩 ', value: `${result.a.total.alive} / ${result.a.total.initial}` },
    { prefix: 'B 剩 ', value: `${result.b.total.alive} / ${result.b.total.initial}` },
  ]);
}

export const MIXED_STALE_SUMMARY: DuelSummary = { winner: 'warn', icon: 'rotate-ccw', headline: '配置已变化', metrics: [{ prefix: '旧结果已失效，请重新计算', value: '' }] };
export const MIXED_READY_SUMMARY: DuelSummary = { winner: 'draw', icon: 'calculator', headline: '双方配置已就绪', metrics: [{ prefix: '点右侧按钮生成战果', value: '' }] };

export function summarizeSim2dOneVOne(a: Resolved, b: Resolved, s: Sim2dSummary): DuelSummary {
  if (s.status === 'disengaged') {
    return stopSummary('disengaged', s.duration, [
      { prefix: 'A 剩余 ', value: `${s.a.total.alive} / 1${s.a.total.dismountedAlive > 0 ? '（下马）' : ''}` },
      { prefix: 'B 剩余 ', value: `${s.b.total.alive} / 1${s.b.total.dismountedAlive > 0 ? '（下马）' : ''}` },
    ]);
  }
  if (s.status === 'timeout') {
    const extra = s.a.total.dismountedAlive > 0 || s.b.total.dismountedAlive > 0
      ? [{ prefix: 'A 剩余 ', value: `${formatHp(s.a.total.hp)}${s.a.total.dismountedAlive > 0 ? '（下马）' : ''}` }, { prefix: 'B 剩余 ', value: `${formatHp(s.b.total.hp)}${s.b.total.dismountedAlive > 0 ? '（下马）' : ''}` }]
      : [];
    return stopSummary('timeout', s.duration, extra);
  }
  if (s.status === 'draw' || s.winner === 'draw' || s.winner === null) return drawSummary(s.duration);
  const side = s.winner === 'a' ? a : b, tot = s.winner === 'a' ? s.a.total : s.b.total;
  const maxHp = effectiveOneMaxHp(tot.aliveMaxHpTotal, side.F.hp, tot.dismountedAlive);
  const metrics = [secMetric(s.duration), ...(tot.dismountedAlive > 0 ? [{ prefix: '', value: '下马存活' }] : []), { prefix: '剩余生命 ', value: `${formatHp(tot.hp)} / ${formatHp(maxHp)}` }];
  return { winner: s.winner, icon: 'trophy', headline: unitWinHeadline(s.winner, a, b), metrics };
}

export function summarizeSim2dGroup(a: Resolved, b: Resolved, s: Sim2dSummary): DuelSummary {
  const ratio = (tot: Sim2dSummary['a']['total']) => `${tot.alive} / ${tot.initial}${tot.dismountedAlive > 0 ? `（${formatMountedCompactTag(tot.alive, tot.dismountedAlive)}）` : ''}`;
  if (s.status === 'disengaged') return stopSummary('disengaged', s.duration, [{ prefix: 'A 剩余 ', value: ratio(s.a.total) }, { prefix: 'B 剩余 ', value: ratio(s.b.total) }]);
  if (s.status === 'timeout') {
    return stopSummary('timeout', s.duration, s.a.total.dismountedAlive > 0 || s.b.total.dismountedAlive > 0 ? [{ prefix: 'A 剩余 ', value: ratio(s.a.total) }, { prefix: 'B 剩余 ', value: ratio(s.b.total) }] : []);
  }
  if (s.status === 'draw' || s.winner === 'draw' || s.winner === null) return drawSummary(s.duration);
  const tot = s.winner === 'a' ? s.a.total : s.b.total;
  const aliveLabel = tot.dismountedAlive > 0 ? `${tot.alive} 个（${formatMountedCompactTag(tot.alive, tot.dismountedAlive)}）` : `${tot.alive} 个单位`;
  return { winner: s.winner, icon: 'trophy', headline: unitWinHeadline(s.winner, a, b), metrics: [secMetric(s.duration), { prefix: '剩余 ', value: aliveLabel }, { prefix: '总生命 ', value: formatHp(tot.hp) }] };
}

export function summarizeSim2dMixed(s: Sim2dSummary, input: MixedDuelInput): DuelSummary {
  const ratio = (sideSummary: Sim2dSummary['a']) => {
    const tot = sideSummary.total, bList = sideSummary.buildings;
    return `${tot.alive} / ${tot.initial}${bList?.length ? `（含建筑 ${bList.filter((b) => b.alive).length}/${bList.length}）` : ''}${tot.dismountedAlive > 0 ? `（${formatMixedDismountTag(tot.dismountedAlive)}）` : ''}`;
  };
  if (s.status === 'win' && (s.winner === 'a' || s.winner === 'b')) {
    const side = s.winner, sideSummary = s[side], tot = sideSummary.total, bList = sideSummary.buildings;
    const aliveVal = bList?.length
      ? `${tot.alive} / ${tot.initial}（建筑 ${bList.filter((b) => b.alive).length}/${bList.length}${tot.dismountedAlive > 0 ? ` · ${formatMixedDismountTag(tot.dismountedAlive)}` : ''}）`
      : tot.dismountedAlive > 0 ? `${tot.alive} / ${tot.initial}（${formatMixedDismountTag(tot.dismountedAlive)}）` : `${tot.alive} / ${tot.initial} 个`;
    return { winner: side, icon: 'trophy', headline: `${side.toUpperCase()} 方 · ${civByEn(input[side].civ)?.zh ?? input[side].civ}获胜`, metrics: [secMetric(s.duration), { prefix: '剩余 ', value: aliveVal }] };
  }
  if (s.status === 'draw') return drawSummary(s.duration, [{ prefix: '双方均无存活', value: '' }]);
  return stopSummary(s.status === 'disengaged' ? 'disengaged' : 'timeout', s.duration, [{ prefix: 'A 剩 ', value: ratio(s.a) }, { prefix: 'B 剩 ', value: ratio(s.b) }]);
}
