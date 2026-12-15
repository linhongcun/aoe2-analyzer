import { civByEn } from '../../../data';
import type { DuelResult, GroupResult, OneVOneResult } from '../../../domain/duel';
import { formatHp } from '../../../domain/hpFormat';
import type { MixedDuelInput } from '../../../domain/mixedDuelParams';
import type { MixedFightResult } from '../../../domain/mixedFight';
import type { Sim2dSummary } from '../../../domain/sim2d/types';
import { effectiveOneMaxHp, formatMixedDismountTag, formatMountedCompactTag } from './dismountFormat';
import { formatGameSeconds } from './duelTime';
import type { Resolved } from './duelSide';

export const GROUP_STOP_LABELS = {
  timeout: '未分 · 对局超时',
  limit: '未分 · 解析达到上限',
  disengaged: '未分 · 脱离接战',
} as const;

export type DuelSummaryWinner = 'a' | 'b' | 'draw' | 'warn';
export type DuelSummaryIcon = 'trophy' | 'info' | 'rotate-ccw' | 'calculator';

export interface DuelSummaryMetric {
  prefix: string;
  value: string;
}

export interface DuelSummary {
  winner: DuelSummaryWinner;
  icon: DuelSummaryIcon;
  headline: string;
  metrics: DuelSummaryMetric[];
  /** issue 2154：仅非 2D 回落摘要附带的紧凑模型徽标文字。 */
  modelLabel?: '快速解析' | '静态对照';
}

/** issue 1279 / 1294 / 1322：1v1 胜负结论与简明指标单一真源，供结果卡与窄屏定位条共用。 */
export function summarizeOneVOne(a: Resolved, b: Resolved, r: DuelResult | OneVOneResult): DuelSummary {
  if (('outcome' in r && r.outcome === 'both-no-attack') || (!r.ab.canAttack && !r.ba.canAttack)) {
    return {
      winner: 'draw',
      icon: 'info',
      headline: '双方均无普通攻击',
      metrics: [{ prefix: '无法通过普通攻击分出胜负', value: '' }],
    };
  }
  if ('outcome' in r && r.outcome === 'no-kill') {
    return {
      winner: 'draw',
      icon: 'info',
      headline: '无法通过普通攻击击杀',
      metrics: [],
    };
  }
  if ('mode' in r && r.mode === 'contact') {
    if (r.status === 'disengaged') {
      return {
        winner: 'draw',
        icon: 'info',
        headline: GROUP_STOP_LABELS.disengaged,
        metrics: [
          { prefix: '用时 ', value: `${formatGameSeconds(r.duration)} 游戏秒` },
          { prefix: 'A 剩余 ', value: `${r.aHp > 0 ? 1 : 0} / 1` },
          { prefix: 'B 剩余 ', value: `${r.bHp > 0 ? 1 : 0} / 1` },
        ],
      };
    }
    if (r.status === 'timeout' || r.status === 'limit') {
      return {
        winner: 'draw',
        icon: 'info',
        headline: GROUP_STOP_LABELS[r.status],
        metrics: [{ prefix: '用时 ', value: `${formatGameSeconds(r.duration)} 游戏秒` }],
      };
    }
    if (r.status === 'draw' || r.winner === 'draw' || r.winner === null) {
      return {
        winner: 'draw',
        icon: 'trophy',
        headline: '平局 · 同时全灭',
        metrics: [{ prefix: '用时 ', value: `${formatGameSeconds(r.duration)} 游戏秒` }],
      };
    }
    const winnerSide = r.winner === 'a' ? a : b;
    return {
      winner: r.winner,
      icon: 'trophy',
      headline: `${r.winner === 'a' ? 'A' : 'B'} · ${winnerSide.u.zh} 获胜`,
      metrics: [
        { prefix: '用时 ', value: `${formatGameSeconds(r.duration)} 游戏秒` },
        { prefix: '剩余生命 ', value: `${formatHp(r.remaining)} / ${formatHp(winnerSide.F.hp)}` },
      ],
    };
  }
  const winnerSide = r.winner === 'a' ? a : b;
  const headline = r.winner === 'draw' ? '平局 · 同时全灭' : `${r.winner === 'a' ? 'A' : 'B'} · ${winnerSide.u.zh} 获胜`;
  const metrics: DuelSummaryMetric[] =
    r.winner === 'draw'
      ? [{ prefix: '用时 ', value: `${formatGameSeconds(r.duration)} 游戏秒` }]
      : [
          { prefix: '用时 ', value: `${formatGameSeconds(r.duration)} 游戏秒` },
          { prefix: '剩余生命 ', value: `${formatHp(r.remaining)} / ${formatHp(winnerSide.F.hp)}` },
        ];
  return { winner: r.winner, icon: 'trophy', headline, metrics };
}

/** issue 1279 / 1295：群战/等资源胜负结论与简明指标单一真源，供结果卡与窄屏定位条共用（兼容 3/4 参调用）。 */
export function summarizeGroup(a: Resolved, b: Resolved, g: GroupResult, counts?: { na: number; nb: number }): DuelSummary | null {
  if (g.status === 'error') return null;
  const winnerSide = g.winner === 'a' ? a : b;
  const headline =
    g.status === 'timeout' || g.status === 'limit' || g.status === 'disengaged'
      ? GROUP_STOP_LABELS[g.status]
      : g.winner === 'draw'
        ? '平局 · 同时全灭'
        : `${g.winner === 'a' ? 'A' : 'B'} · ${winnerSide.u.zh} 获胜`;
  const metrics: DuelSummaryMetric[] = [{ prefix: '用时 ', value: `${formatGameSeconds(g.duration)} 游戏秒` }];
  if (g.status === 'win') {
    metrics.push({ prefix: '剩余 ', value: `${g.winner === 'b' ? g.bAlive : g.aAlive} 个单位` });
    metrics.push({ prefix: '总生命 ', value: formatHp(g.hpLeft) });
  } else if (g.status === 'disengaged') {
    metrics.push({ prefix: 'A 剩余 ', value: counts ? `${g.aAlive} / ${counts.na}` : String(g.aAlive) });
    metrics.push({ prefix: 'B 剩余 ', value: counts ? `${g.bAlive} / ${counts.nb}` : String(g.bAlive) });
  }
  return { winner: g.winner ?? 'draw', icon: g.status === 'win' ? 'trophy' : 'info', headline, metrics };
}

/** issue 1635：混编对战结果摘要，供移动端窄屏浮底定位条复用。 */
export function summarizeMixed(result: MixedFightResult, input: MixedDuelInput): DuelSummary | null {
  if (result.status === 'error') return null;
  if (result.status === 'win') {
    const side = result.winner;
    const civZh = civByEn(input[side].civ)?.zh ?? input[side].civ;
    const army = result[side];
    return {
      winner: side,
      icon: 'trophy',
      headline: `${side.toUpperCase()} 方 · ${civZh}获胜`,
      metrics: [
        { prefix: '用时 ', value: `${formatGameSeconds(result.duration)} 游戏秒` },
        { prefix: '剩余 ', value: `${army.total.alive} / ${army.total.initial} 个` },
      ],
    };
  }
  if (result.status === 'draw') {
    return {
      winner: 'draw',
      icon: 'trophy',
      headline: '平局 · 同时全灭',
      metrics: [
        { prefix: '用时 ', value: `${formatGameSeconds(result.duration)} 游戏秒` },
        { prefix: '双方均无存活', value: '' },
      ],
    };
  }
  return {
    winner: 'draw',
    icon: 'info',
    headline: GROUP_STOP_LABELS[result.status],
    metrics: [
      { prefix: '用时 ', value: `${formatGameSeconds(result.duration)} 游戏秒` },
      { prefix: 'A 剩 ', value: `${result.a.total.alive} / ${result.a.total.initial}` },
      { prefix: 'B 剩 ', value: `${result.b.total.alive} / ${result.b.total.initial}` },
    ],
  };
}

export const MIXED_STALE_SUMMARY: DuelSummary = {
  winner: 'warn',
  icon: 'rotate-ccw',
  headline: '配置已变化',
  metrics: [{ prefix: '旧结果已失效，请重新计算', value: '' }],
};

export const MIXED_READY_SUMMARY: DuelSummary = {
  winner: 'draw',
  icon: 'calculator',
  headline: '双方配置已就绪',
  metrics: [{ prefix: '点右侧按钮生成战果', value: '' }],
};

/** issue 2016 / issue 2027：2D 1v1 胜负结论与指标单一真源，供结果卡与窄屏吸顶条共用。 */
export function summarizeSim2dOneVOne(a: Resolved, b: Resolved, s: Sim2dSummary): DuelSummary {
  if (s.status === 'disengaged') {
    return {
      winner: 'draw',
      icon: 'info',
      headline: GROUP_STOP_LABELS.disengaged,
      metrics: [
        { prefix: '用时 ', value: `${formatGameSeconds(s.duration)} 游戏秒` },
        { prefix: 'A 剩余 ', value: `${s.a.total.alive} / 1${s.a.total.dismountedAlive > 0 ? '（下马）' : ''}` },
        { prefix: 'B 剩余 ', value: `${s.b.total.alive} / 1${s.b.total.dismountedAlive > 0 ? '（下马）' : ''}` },
      ],
    };
  }
  if (s.status === 'timeout') {
    const metrics: DuelSummaryMetric[] = [{ prefix: '用时 ', value: `${formatGameSeconds(s.duration)} 游戏秒` }];
    if (s.a.total.dismountedAlive > 0 || s.b.total.dismountedAlive > 0) {
      metrics.push({ prefix: 'A 剩余 ', value: `${formatHp(s.a.total.hp)}${s.a.total.dismountedAlive > 0 ? '（下马）' : ''}` });
      metrics.push({ prefix: 'B 剩余 ', value: `${formatHp(s.b.total.hp)}${s.b.total.dismountedAlive > 0 ? '（下马）' : ''}` });
    }
    return { winner: 'draw', icon: 'info', headline: GROUP_STOP_LABELS.timeout, metrics };
  }
  if (s.status === 'draw' || s.winner === 'draw' || s.winner === null) {
    return {
      winner: 'draw',
      icon: 'trophy',
      headline: '平局 · 同时全灭',
      metrics: [{ prefix: '用时 ', value: `${formatGameSeconds(s.duration)} 游戏秒` }],
    };
  }
  const winnerSide = s.winner === 'a' ? a : b;
  const winnerTotals = s.winner === 'a' ? s.a.total : s.b.total;
  const maxHp = effectiveOneMaxHp(winnerTotals.aliveMaxHpTotal, winnerSide.F.hp, winnerTotals.dismountedAlive);
  const metrics: DuelSummaryMetric[] = [{ prefix: '用时 ', value: `${formatGameSeconds(s.duration)} 游戏秒` }];
  if (winnerTotals.dismountedAlive > 0) metrics.push({ prefix: '', value: '下马存活' });
  metrics.push({ prefix: '剩余生命 ', value: `${formatHp(winnerTotals.hp)} / ${formatHp(maxHp)}` });
  return {
    winner: s.winner,
    icon: 'trophy',
    headline: `${s.winner === 'a' ? 'A' : 'B'} · ${winnerSide.u.zh} 获胜`,
    metrics,
  };
}

/** issue 2016 / issue 2027：2D 群战 / 等资源 / 等采集时间 胜负结论与指标单一真源。 */
export function summarizeSim2dGroup(a: Resolved, b: Resolved, s: Sim2dSummary): DuelSummary {
  const sideRatio = (tot: Sim2dSummary['a']['total']) =>
    `${tot.alive} / ${tot.initial}${tot.dismountedAlive > 0 ? `（${formatMountedCompactTag(tot.alive, tot.dismountedAlive)}）` : ''}`;
  if (s.status === 'disengaged') {
    return {
      winner: 'draw',
      icon: 'info',
      headline: GROUP_STOP_LABELS.disengaged,
      metrics: [
        { prefix: '用时 ', value: `${formatGameSeconds(s.duration)} 游戏秒` },
        { prefix: 'A 剩余 ', value: sideRatio(s.a.total) },
        { prefix: 'B 剩余 ', value: sideRatio(s.b.total) },
      ],
    };
  }
  if (s.status === 'timeout') {
    const metrics: DuelSummaryMetric[] = [{ prefix: '用时 ', value: `${formatGameSeconds(s.duration)} 游戏秒` }];
    if (s.a.total.dismountedAlive > 0 || s.b.total.dismountedAlive > 0) {
      metrics.push({ prefix: 'A 剩余 ', value: sideRatio(s.a.total) });
      metrics.push({ prefix: 'B 剩余 ', value: sideRatio(s.b.total) });
    }
    return { winner: 'draw', icon: 'info', headline: GROUP_STOP_LABELS.timeout, metrics };
  }
  if (s.status === 'draw' || s.winner === 'draw' || s.winner === null) {
    return {
      winner: 'draw',
      icon: 'trophy',
      headline: '平局 · 同时全灭',
      metrics: [{ prefix: '用时 ', value: `${formatGameSeconds(s.duration)} 游戏秒` }],
    };
  }
  const winnerSide = s.winner === 'a' ? a : b;
  const winnerTotals = s.winner === 'a' ? s.a.total : s.b.total;
  const aliveLabel =
    winnerTotals.dismountedAlive > 0
      ? `${winnerTotals.alive} 个（${formatMountedCompactTag(winnerTotals.alive, winnerTotals.dismountedAlive)}）`
      : `${winnerTotals.alive} 个单位`;
  return {
    winner: s.winner,
    icon: 'trophy',
    headline: `${s.winner === 'a' ? 'A' : 'B'} · ${winnerSide.u.zh} 获胜`,
    metrics: [
      { prefix: '用时 ', value: `${formatGameSeconds(s.duration)} 游戏秒` },
      { prefix: '剩余 ', value: aliveLabel },
      { prefix: '总生命 ', value: formatHp(winnerTotals.hp) },
    ],
  };
}

/** issue 2016 / issue 2027 / issue 2075：2D 混编胜负结论与指标单一真源（总计级一律写「含 Y 下马」防误标；含建筑时附建筑存活）。 */
export function summarizeSim2dMixed(s: Sim2dSummary, input: MixedDuelInput): DuelSummary {
  const mixedRatio = (sideSummary: Sim2dSummary['a']) => {
    const tot = sideSummary.total;
    const bList = sideSummary.buildings;
    const bTag = bList?.length ? `（含建筑 ${bList.filter((b) => b.alive).length}/${bList.length}）` : '';
    const dTag = tot.dismountedAlive > 0 ? `（${formatMixedDismountTag(tot.dismountedAlive)}）` : '';
    return `${tot.alive} / ${tot.initial}${bTag}${dTag}`;
  };
  if (s.status === 'win' && (s.winner === 'a' || s.winner === 'b')) {
    const side = s.winner;
    const civZh = civByEn(input[side].civ)?.zh ?? input[side].civ;
    const sideSummary = s[side];
    const tot = sideSummary.total;
    const bList = sideSummary.buildings;
    const bAlive = bList?.filter((b) => b.alive).length ?? 0;
    const aliveVal = bList?.length
      ? `${tot.alive} / ${tot.initial}（建筑 ${bAlive}/${bList.length}${tot.dismountedAlive > 0 ? ` · ${formatMixedDismountTag(tot.dismountedAlive)}` : ''}）`
      : tot.dismountedAlive > 0
        ? `${tot.alive} / ${tot.initial}（${formatMixedDismountTag(tot.dismountedAlive)}）`
        : `${tot.alive} / ${tot.initial} 个`;
    return {
      winner: side,
      icon: 'trophy',
      headline: `${side.toUpperCase()} 方 · ${civZh}获胜`,
      metrics: [
        { prefix: '用时 ', value: `${formatGameSeconds(s.duration)} 游戏秒` },
        { prefix: '剩余 ', value: aliveVal },
      ],
    };
  }
  if (s.status === 'draw') {
    return {
      winner: 'draw',
      icon: 'trophy',
      headline: '平局 · 同时全灭',
      metrics: [
        { prefix: '用时 ', value: `${formatGameSeconds(s.duration)} 游戏秒` },
        { prefix: '双方均无存活', value: '' },
      ],
    };
  }
  const stopLabel = s.status === 'disengaged' ? GROUP_STOP_LABELS.disengaged : GROUP_STOP_LABELS.timeout;
  return {
    winner: 'draw',
    icon: 'info',
    headline: stopLabel,
    metrics: [
      { prefix: '用时 ', value: `${formatGameSeconds(s.duration)} 游戏秒` },
      { prefix: 'A 剩 ', value: mixedRatio(s.a) },
      { prefix: 'B 剩 ', value: mixedRatio(s.b) },
    ],
  };
}
