import { describe, expect, it } from 'vitest';
import { formatCatalogResultText, isCatalogResultZero } from '../../src/domain/catalogResultCount';

describe('catalogResultCount', () => {
  it('formats unfiltered catalog counts as single total without slash', () => {
    expect(formatCatalogResultText({ kind: 'count', matched: 56, total: 56, unit: '个文明', filtered: false })).toBe('共 56 个文明');
    expect(formatCatalogResultText({ kind: 'count', matched: 163, total: 163, unit: '个系列', filtered: false })).toBe('共 163 个系列');
    expect(formatCatalogResultText({ kind: 'count', matched: 38, total: 38, unit: '座建筑', filtered: false })).toBe('共 38 座建筑');
    expect(formatCatalogResultText({ kind: 'count', matched: 199, total: 199, unit: '项科技', filtered: false })).toBe('共 199 项科技');
    expect(
      formatCatalogResultText({
        kind: 'count',
        matched: 281,
        total: 281,
        unit: '条',
        filtered: false,
        secondary: { count: 56, unit: '个文明' },
      }),
    ).toBe('共 281 条 · 56 个文明');
  });

  it('formats filtered counts with hit / total even when all items match', () => {
    expect(formatCatalogResultText({ kind: 'count', matched: 1, total: 56, unit: '个文明', filtered: true })).toBe('1 / 56 个文明');
    expect(formatCatalogResultText({ kind: 'count', matched: 56, total: 56, unit: '个文明', filtered: true })).toBe('56 / 56 个文明');
    expect(
      formatCatalogResultText({
        kind: 'count',
        matched: 5,
        total: 281,
        unit: '条',
        filtered: true,
        secondary: { count: 1, unit: '个文明' },
      }),
    ).toBe('5 / 281 条 · 1 个文明');
    expect(
      formatCatalogResultText({
        kind: 'count',
        matched: 56,
        total: 281,
        unit: '条',
        filtered: true,
        secondary: { count: 56, unit: '个文明' },
      }),
    ).toBe('56 / 281 条 · 56 个文明');
  });

  it('formats zero-hit counts and detects zero state accurately', () => {
    const zeroCiv = { kind: 'count' as const, matched: 0, total: 56, unit: '个文明', filtered: true };
    const zeroBonus = {
      kind: 'count' as const,
      matched: 0,
      total: 281,
      unit: '条',
      filtered: true,
      secondary: { count: 0, unit: '个文明' },
    };
    const nonZero = { kind: 'count' as const, matched: 4, total: 163, unit: '个系列', filtered: true };

    expect(formatCatalogResultText(zeroCiv)).toBe('0 / 56 个文明');
    expect(formatCatalogResultText(zeroBonus)).toBe('0 / 281 条 · 0 个文明');
    expect(isCatalogResultZero(zeroCiv)).toBe(true);
    expect(isCatalogResultZero(zeroBonus)).toBe(true);
    expect(isCatalogResultZero(nonZero)).toBe(false);
  });

  it('formats loading, invalid, and error status states without numbers or units', () => {
    const loading = { kind: 'status' as const, label: '加载中', detail: '正在核对科技树可用性' };
    const invalid = { kind: 'status' as const, label: '条件无效', detail: '存在无效条件' };
    const failed = { kind: 'status' as const, label: '加载失败', detail: '科技树加载失败' };
    const entityLoading = { kind: 'status' as const, label: '读取中' };

    expect(formatCatalogResultText(loading)).toBe('加载中 正在核对科技树可用性');
    expect(formatCatalogResultText(invalid)).toBe('条件无效 存在无效条件');
    expect(formatCatalogResultText(failed)).toBe('加载失败 科技树加载失败');
    expect(formatCatalogResultText(entityLoading)).toBe('读取中');
    expect(isCatalogResultZero(loading)).toBe(false);
    expect(isCatalogResultZero(entityLoading)).toBe(false);
  });
});
