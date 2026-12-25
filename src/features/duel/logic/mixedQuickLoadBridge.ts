/**
 * issue 2586：混编页顶部共用快捷载入条与 issue 2584 稳态来源会话的最小只读桥接接口。
 * 严格对齐 PR 2606（mixedSteadyLoad / MixedDuelInteraction）的来源会话类型与 encodeMixedDuel 完整签名。
 */
import { encodeMixedDuel, type MixedDuelInput, type MixedSideInput } from '../../../domain/mixedDuelParams';
import { MIXED_RULE } from '../../../domain/mixedFight';

export interface MixedSteadyOriginSession {
  readonly sessionId: number;
  readonly mode: 'co-scaled-2d' | 'unscaled-analytic' | 'unscaled-2d';
  readonly boundSideSig: string;
  readonly paceMinutes: 4.5 | 3 | 2;
  readonly closeFarmReseed: boolean;
  readonly aCivZh: string;
  readonly bCivZh: string;
  readonly aTitle: string;
  readonly bTitle: string;
  readonly aTechCount: number;
  readonly bTechCount: number;
  readonly aTrebExcluded: boolean;
  readonly bTrebExcluded: boolean;
  readonly scaled: boolean;
  readonly scaleFactor: number;
  readonly aOrigTotal: number;
  readonly bOrigTotal: number;
  readonly aScaledTotal: number;
  readonly bScaledTotal: number;
  readonly origRatio: string;
  readonly scaledRatio: string;
  readonly coScaledSides: { readonly a: MixedSideInput; readonly b: MixedSideInput };
  readonly unscaledSides: { readonly a: MixedSideInput; readonly b: MixedSideInput };
}

export interface MixedSteadyBridgeAdapter {
  readonly currentOrigin: MixedSteadyOriginSession | null;
  readonly clearOrigin: () => void;
  readonly restoreOrigin: (origin: MixedSteadyOriginSession, allowedRaw: string) => void;
  readonly button?: React.ReactNode;
}

/** 严格对齐 PR 2606 mixedSteadyLoad.ts：保留 rule 与 data 的完整 encodeMixedDuel 规范签名。 */
export function canonicalMixedSidesSig(input: Pick<MixedDuelInput, 'a' | 'b'>, dataVersion: string): string {
  return encodeMixedDuel({ rule: MIXED_RULE, data: dataVersion, a: input.a, b: input.b }).toString();
}

export function matchesMixedSteadyOrigin(
  origin: MixedSteadyOriginSession,
  input: Pick<MixedDuelInput, 'a' | 'b'>,
  dataVersion: string,
): boolean {
  return origin.boundSideSig === canonicalMixedSidesSig(input, dataVersion);
}
