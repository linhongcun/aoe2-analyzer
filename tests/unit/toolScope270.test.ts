import { describe, expect, it } from 'vitest';
import matchReview from '../../data/content/match-review.json';

describe('#270 手填复盘来源说明', () => {
  it('用正常中文写出帖子发布日期，不再写页面日期导航', () => {
    expect(matchReview.sources.map((source) => source.note)).toEqual([
      expect.stringMatching(/^Reddit 帖子，发布于 2025-10-20/),
      expect.stringMatching(/^Reddit 帖子，发布于 2024-11-20/),
      expect.stringMatching(/^Reddit 帖子，发布于 2023-05-02/),
    ]);
    expect(JSON.stringify(matchReview)).not.toContain('页面日期导航');
  });
});
