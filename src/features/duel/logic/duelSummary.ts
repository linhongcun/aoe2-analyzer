import { civByEn } from '../../../data';
import type { DuelResult, GroupResult, OneVOneResult } from '../../../domain/duel';
import { formatHp } from '../../../domain/hpFormat';
import type { MixedDuelInput } from '../../../domain/mixedDuelParams';
import type { MixedFightResult } from '../../../domain/mixedFight';
import { r1, type Resolved } from './duelSide';

export const GROUP_STOP_LABELS = {
  timeout: '达到模拟时限，暂无胜者',
  limit: '达到计算上限，暂无胜者',
  disengaged: '双方脱离接战，暂无胜者',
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
      headline: '暂无法分出胜负',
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
          { prefix: '用时 ', value: `${r1(r.duration)} 秒` },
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
        metrics: [{ prefix: '用时 ', value: `${r1(r.duration)} 秒` }],
      };
    }
    if (r.status === 'draw' || r.winner === 'draw' || r.winner === null) {
      return {
        winner: 'draw',
        icon: 'trophy',
        headline: '平局（同时击杀）',
        metrics: [{ prefix: '用时 ', value: `${r1(r.duration)} 秒` }],
      };
    }
    const winnerSide = r.winner === 'a' ? a : b;
    return {
      winner: r.winner,
      icon: 'trophy',
      headline: `${r.winner === 'a' ? 'A' : 'B'} · ${winnerSide.u.zh} 获胜`,
      metrics: [
        { prefix: '用时 ', value: `${r1(r.duration)} 秒` },
        { prefix: '剩余生命 ', value: `${formatHp(r.remaining)} / ${formatHp(winnerSide.F.hp)}` },
      ],
    };
  }
  const winnerSide = r.winner === 'a' ? a : b;
  const headline = r.winner === 'draw' ? '平局（同时击杀）' : `${r.winner === 'a' ? 'A' : 'B'} · ${winnerSide.u.zh} 获胜`;
  const metrics: DuelSummaryMetric[] =
    r.winner === 'draw'
      ? [{ prefix: '用时 ', value: `${r1(r.duration)}s` }]
      : [
          { prefix: '用时 ', value: `${r1(r.duration)}s` },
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
        ? '平局 / 同归于尽'
        : `${g.winner === 'a' ? 'A' : 'B'} · ${winnerSide.u.zh} 获胜`;
  const metrics: DuelSummaryMetric[] = [{ prefix: '用时 ', value: `${r1(g.duration)} 秒` }];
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
        { prefix: '用时 ', value: `${formatHp(result.duration)} 游戏秒` },
        { prefix: '剩余 ', value: `${army.total.alive} / ${army.total.initial} 个` },
      ],
    };
  }
  if (result.status === 'draw') {
    return {
      winner: 'draw',
      icon: 'trophy',
      headline: '双方同刻全灭',
      metrics: [
        { prefix: '用时 ', value: `${formatHp(result.duration)} 游戏秒` },
        { prefix: '双方均无存活', value: '' },
      ],
    };
  }
  return {
    winner: 'draw',
    icon: 'info',
    headline: GROUP_STOP_LABELS[result.status],
    metrics: [
      { prefix: '用时 ', value: `${formatHp(result.duration)} 游戏秒` },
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
