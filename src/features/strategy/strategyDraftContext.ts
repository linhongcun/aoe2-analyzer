/** 战略工作台局部输入草稿错误上报上下文（按路由作用域隔离，零修改冻结契约，issue 2644 / issue 2645 R2 P1-2）。 */
import { createContext } from 'react';
import type { StrategyInvalidField } from '../../domain/strategyRoute';

export interface StrategyDraftContextValue {
  readonly scopeKey: string;
  readonly resetSeq: number;
  readonly reportDraftError: (key: string, field: StrategyInvalidField | null, scopeKey?: string) => void;
}

export const StrategyDraftContext = createContext<StrategyDraftContextValue>({
  scopeKey: '',
  resetSeq: 0,
  reportDraftError: () => {},
});
