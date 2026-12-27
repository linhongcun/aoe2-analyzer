/**
 * 战略模块共享混编 2D PK 深链构造器（issue 2659 / issue 2666）。
 * 零 sim2d 引擎、零 MixedDuel 组件、零 React 依赖，仅复用 mixedDuelParams 纯编解码校验。
 */
import {
  decodeMixedDuel,
  encodeMixedDuel,
  encodeMixedDuelPendingB,
  mixedDataVersion,
  type MixedDuelInput,
} from './mixedDuelParams';

/** 构造经 decodeMixedDuel 0 错往返验证的混编对战链接；失败时抛错以触发上层 fail-closed。 */
export function buildStrategyMixedDuelHref(
  input: Omit<MixedDuelInput, 'data'>,
  sources: Parameters<typeof mixedDataVersion>[0],
): string {
  const version = mixedDataVersion(sources);
  const sp = encodeMixedDuel({ ...input, data: version });
  const decoded = decodeMixedDuel(sp);
  if (decoded.errors.length > 0) {
    throw new Error(`混编对战链接编码校验失败：${decoded.errors.join('；')}`);
  }
  return `/duel?${sp.toString()}`;
}

/** 构造仅带入 A 方、B 方待定的混编窄口对战链接（省略 mb，issue 2666）。 */
export function buildStrategyMixedDuelPendingBHref(
  input: Omit<MixedDuelInput, 'data' | 'b'>,
  sources: Parameters<typeof mixedDataVersion>[0],
): string {
  const version = mixedDataVersion(sources);
  const sp = encodeMixedDuelPendingB({ ...input, data: version });
  const decoded = decodeMixedDuel(sp);
  if (decoded.errors.length > 0 || !decoded.bPending || decoded.input.terrain !== input.terrain) {
    throw new Error(`混编待定对手链接编码校验失败：${decoded.errors.join('；') || 'bPending 或 terrain 不一致'}`);
  }
  return `/duel?${sp.toString()}`;
}
