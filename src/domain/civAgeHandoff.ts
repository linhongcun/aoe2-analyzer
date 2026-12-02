/** 持续生产与经济科技收益双向轻量上下文透传（仅共享且语义一致的 civ + age；issue 1760）。 */
import { civByEn } from '../data';
import { AGE_ZH } from './ratings';

interface CivAgeHandoffLink {
  to?: string;
  label: string;
}

export function civAgeRelatedItems(pathname: '/eco-payoff' | '/production', label: string, civ: string, age: number, valid: boolean): CivAgeHandoffLink[] {
  const matched = valid && [1, 2, 3, 4].includes(age) ? civByEn(civ) : undefined;
  if (!matched) return [{ to: pathname, label }];
  return [
    { to: `${pathname}?${new URLSearchParams({ civ: matched.en, age: String(age) })}`, label },
    { label: `沿用当前文明与时代（${matched.zh} · ${AGE_ZH[age]}），不迁移科技与采集距离` },
  ];
}
