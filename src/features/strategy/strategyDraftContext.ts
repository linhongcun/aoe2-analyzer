/** 战略工作台局部输入草稿错误上报上下文（零修改冻结契约，issue 2644 R3 P2）。 */
import { createContext } from 'react';
import type { StrategyInvalidField } from '../../domain/strategyRoute';

export interface StrategyDraftContextValue {
  readonly resetSeq: number;
  readonly reportDraftError: (key: string, field: StrategyInvalidField | null) => void;
}

export const StrategyDraftContext = createContext<StrategyDraftContextValue>({
  resetSeq: 0,
  reportDraftError: () => {},
});
