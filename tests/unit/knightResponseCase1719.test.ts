import { describe, expect, it } from 'vitest';
import { formatKnightCaseValue } from '../../src/features/units/components/KnightResponseCase';

describe('#1719 普通骑士固定案例数值', () => {
  it('只格式化已知有限数字，缺失或异常字段不会补成零', () => {
    expect(formatKnightCaseValue(15)).toBe('15');
    expect(formatKnightCaseValue(15, true)).toBe('+15');
    expect(formatKnightCaseValue(0, true)).toBe('0');
    expect(formatKnightCaseValue(undefined)).toBe('暂无数据');
    expect(formatKnightCaseValue(Number.NaN)).toBe('暂无数据');
  });
});
