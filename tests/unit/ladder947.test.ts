import { expect, it } from 'vitest';
import { decodeStatsLocation, encodeStatsSearch } from '../../src/domain/ladderQuery';
import { ALL_MAPS, OLD_TEAM } from '../../src/domain/ladderStats';
import { isDrawableTrend, trendFootnote } from '../../src/domain/ladder';

it('#947 不支持的范围保留原请求，未知视图可单独提示，不改变合法条件或 pin', () => {
  for (const search of ['?mode=2v2&view=meta', '?mode=4v4&elo=unknown', '?period=7d', '?mode=arabia1v1&map=islands']) {
    expect(decodeStatsLocation(search)).toMatchObject({ kind: 'unsupported' });
  }
  const valid = decodeStatsLocation(`?mode=4v4&elo=all&view=nope&v=${OLD_TEAM.version}`);
  expect(valid).toMatchObject({
    kind: 'rolling',
    requestedKey: ALL_MAPS,
    requestedVersion: OLD_TEAM.version,
    view: 'table',
    viewNotice: expect.stringContaining('未识别的视图'),
  });
  if (valid.kind !== 'rolling') throw new Error('Expected rolling stats');
  expect(encodeStatsSearch(valid, 'tiers')).toBe(`?view=tiers&v=${OLD_TEAM.version}`);
});

it('#947 少量样本、单个点及非有限数字都不能生成走势', () => {
  const first = { period: 'm', winRate: 51 };
  const second = { period: 'n', winRate: 52 };
  expect(isDrawableTrend(300, [first, second], 300)).toBe(true);
  expect(isDrawableTrend(299, [first, second], 300)).toBe(false);
  expect(isDrawableTrend(300, [first], 300)).toBe(false);
  expect(isDrawableTrend(300, [{ ...first, winRate: Number.NaN }, second], 300)).toBe(false);
  expect(trendFootnote(false, 'Monthly trend … omitted.')).toContain('不估算');
});
