/**
 * issue 2586：混编页顶部共用快捷载入条与 issue 2584 稳态来源会话的最小只读桥接接口。
 * 先合方建容器、后合方直接复用，双向兼容零冲突。
 */
import type { MixedDuelInput } from '../../../domain/mixedDuelParams';

export interface MixedSteadyOriginSession {
  readonly boundSideSig: string;
  readonly coScaledSides?: readonly ('a' | 'b')[];
  readonly unscaledSides?: readonly ('a' | 'b')[];
  readonly label?: string;
  readonly detail?: string;
}

export interface MixedSteadyBridgeAdapter {
  readonly currentOrigin: MixedSteadyOriginSession | null;
  readonly clearOrigin: () => void;
  readonly restoreOrigin: (origin: MixedSteadyOriginSession, allowedRaw: string) => void;
  readonly button?: React.ReactNode;
}

/** 规范化双侧兵力/文明/时代/科技/建筑/驻军签名（不含 env/seed/ff），用于受控恢复来源核验。 */
export function canonicalMixedSidesSig(input: MixedDuelInput): string {
  const normSide = (s: MixedDuelInput['a']) => ({
    civ: s.civ,
    age: s.age,
    techs: [...s.techs].sort(),
    rows: s.rows.map((r) => ({ uid: r.uid, qty: r.qty })),
    buildings: (s.buildings ?? []).map((b) => ({
      bid: b.bid,
      pos: b.pos,
      garrison: (b.garrison ?? []).map((g) => ({ uid: g.uid, qty: g.qty, ...(g.entry ? { entry: g.entry } : {}) })),
    })),
    kite: Boolean(s.kite),
    relics: s.relics ?? '',
  });
  return JSON.stringify({ a: normSide(input.a), b: normSide(input.b) });
}
