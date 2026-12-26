/**
 * 战略模块共享混编 2D PK 深链构造器（issue 2659，自 strategyBlackForestChoke 抽离）。
 * 零 sim2d 引擎、零 MixedDuel 组件、零 React 依赖，仅复用 mixedDuelParams 纯编解码校验。
 */
import { decodeMixedDuel, encodeMixedDuel, mixedDataVersion, type MixedDuelInput } from './mixedDuelParams';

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
