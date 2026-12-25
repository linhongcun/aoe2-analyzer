/**
 * issue 2586：混编页顶部共用快捷载入条与 issue 2584 稳态来源会话的最小只读桥接接口。
 * 统一使用含 a/b 的双方输入与 encodeMixedDuel 规范签名，双向兼容零冲突。
 */
import { encodeMixedDuel, type MixedDuelInput, type MixedSideInput } from '../../../domain/mixedDuelParams';
import { MIXED_RULE } from '../../../domain/mixedFight';

export interface MixedSteadyOriginSession {
  readonly boundSideSig: string;
  readonly sides: { readonly a: MixedSideInput; readonly b: MixedSideInput };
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

function normalizeMixedSideForSig(s: MixedSideInput): MixedSideInput {
  const buildings = s.buildings?.length
    ? s.buildings.map((b) => ({
        bid: b.bid,
        pos: b.pos,
        ...(b.garrison?.length ? { garrison: b.garrison.map((g) => ({ uid: g.uid, qty: g.qty, ...(g.entry ? { entry: g.entry } : {}) })) } : {}),
      }))
    : undefined;
  return {
    civ: s.civ,
    age: s.age,
    techs: [...s.techs].sort(),
    rows: s.rows.map((r) => ({ uid: r.uid, qty: r.qty })),
    ...(buildings ? { buildings } : {}),
    ...(s.kite === true ? { kite: true } : {}),
    ...(s.relics ? { relics: s.relics } : {}),
  };
}

/** 规范化双侧兵力/文明/时代/科技/建筑/驻军签名（不含 env/seed/ff），基于 encodeMixedDuel 生成。 */
export function canonicalMixedSidesSig(
  input: MixedDuelInput | Pick<MixedDuelInput, 'a' | 'b'>,
  opts?: { readonly omitB?: boolean },
): string {
  const full = input as Partial<MixedDuelInput>;
  const encoded = encodeMixedDuel(
    {
      rule: full.rule ?? MIXED_RULE,
      data: full.data ?? '',
      a: normalizeMixedSideForSig(input.a),
      b: normalizeMixedSideForSig(input.b),
    },
    opts,
  );
  encoded.delete('rule');
  encoded.delete('data');
  return encoded.toString();
}

export function matchesMixedSteadyOrigin(
  origin: MixedSteadyOriginSession,
  input: MixedDuelInput,
  opts?: { readonly omitB?: boolean },
): boolean {
  const curSig = canonicalMixedSidesSig(input, opts);
  if (origin.boundSideSig === curSig) return true;
  if (origin.sides) {
    return canonicalMixedSidesSig(origin.sides, opts) === curSig;
  }
  return false;
}
