import { fmtSide } from '../../../domain/duelState';
import { decodeDuelEnv, decodeDuelRelics, type DuelParams } from '../../../domain/duelParams';
import type { MixedDuelInput } from '../../../domain/mixedDuelParams';
import type { SideState } from './duelSide';

/**
 * issue 1279 / issue 2016：单兵 PK 一键互换 A / B 双方。
 * 对调 a/b（含不可用方保留所选文明）与数量 na/nb；保留模式、预算、seed、来源上下文与 be（沿用 BreakEven stale 契约）。
 */
export function swapSingleDuelParams(sp: URLSearchParams, a: SideState, b: SideState, params: DuelParams): URLSearchParams {
  const next = new URLSearchParams(sp);
  next.set('a', fmtSide({ ...b.spec, civ: b.civ }));
  next.set('b', fmtSide({ ...a.spec, civ: a.civ }));
  if (params.mode === 'n') {
    next.set('na', String(params.nb));
    next.set('nb', String(params.na));
  } else {
    const rawNa = sp.get('na');
    const rawNb = sp.get('nb');
    if (rawNb !== null) next.set('na', rawNb);
    else next.delete('na');
    if (rawNa !== null) next.set('nb', rawNa);
    else next.delete('nb');
  }
  const rawKa = sp.get('ka');
  const rawKb = sp.get('kb');
  if (rawKb === '1') next.set('ka', '1');
  else next.delete('ka');
  if (rawKa === '1') next.set('kb', '1');
  else next.delete('kb');
  const relics = decodeDuelRelics(sp);
  if (relics.b > 0) next.set('ra', String(relics.b));
  else next.delete('ra');
  if (relics.a > 0) next.set('rb', String(relics.a));
  else next.delete('rb');
  const env = decodeDuelEnv(sp);
  if (env.elevation === 'a') next.set('el', 'b');
  else if (env.elevation === 'b') next.set('el', 'a');
  else next.delete('el');
  if (env.terrain === 'chokepoint') next.set('tf', 'c');
  else next.delete('tf');
  if (env.staggered === 'a') next.set('sf', 'b');
  else if (env.staggered === 'b') next.set('sf', 'a');
  else if (env.staggered === 'ab') next.set('sf', 'ab');
  else next.delete('sf');
  return next;
}

/** issue 1279 / issue 2047 / issue 2586：混编对战一键互换 A / B 双方（文明、时代、科技、兵种行、高地方位与单侧散阵）。 */
export function swapMixedDuelInput(input: MixedDuelInput): MixedDuelInput {
  const nextEl = input.elevation === 'a' ? 'b' : input.elevation === 'b' ? 'a' : undefined;
  const nextSf = input.staggered === 'a' ? 'b' : input.staggered === 'b' ? 'a' : input.staggered === 'ab' ? 'ab' : undefined;
  const out: MixedDuelInput = { ...input, a: input.b, b: input.a };
  if (nextEl) out.elevation = nextEl;
  else delete out.elevation;
  if (nextSf) out.staggered = nextSf;
  else delete out.staggered;
  return out;
}
