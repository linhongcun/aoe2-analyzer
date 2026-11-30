import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  formatWinDelta,
  isBalanceAligned,
  isPatchMismatch,
  isPlayerSample,
  metaQuadrant,
  snapshotCutoff,
  snapshotPatchBuild,
  visibleSourceLabel,
  winBand,
  type LadderSnapshot,
} from '../../src/domain/ladder';
import { decodeStatsLocation, encodeStatsSearch } from '../../src/domain/ladderQuery';
import { ALL_MAPS } from '../../src/domain/ladderStats';

const arabia = JSON.parse(readFileSync('data/game/ladder-arabia-p185872.json', 'utf8')) as LadderSnapshot;
const team = JSON.parse(readFileSync('data/game/ladder-4v4-rm-e1200-1400-90d.json', 'utf8')) as LadderSnapshot;

describe('天梯默认切片地址与平衡口径 #577', () => {
  it('补丁号缺失时不算当前平衡，即使 isPatchMismatch 为 false', () => {
    expect(snapshotPatchBuild(team.patchNote)).toBeNull();
    expect(isPatchMismatch(team.patchNote, 188329)).toBe(false);
    expect(isBalanceAligned(team.patchNote, 188329)).toBe(false);
    expect(isBalanceAligned('DE 188329', 188329)).toBe(true);
    expect(isBalanceAligned('patch 162286', 188329)).toBe(false);
  });

  it('玩家看到的截止日是窗口终点，不是取回日', () => {
    expect(snapshotCutoff(team)).toBe('2026-10-30');
    expect(team.fetchedAt).toBe('2026-11-01');
    expect(snapshotCutoff(arabia)).toBe(arabia.period?.to);
    expect(arabia.period?.to).toBe('2026-11-01');
  });

  it('两份口径都以玩家出场人次计数；归档保留来源名', () => {
    expect(isPlayerSample(team.sample?.unit)).toBe(true);
    expect(isPlayerSample(arabia.sample?.unit)).toBe(true);
    expect(visibleSourceLabel(arabia.source)).toBe('Age of Notes');
    expect(visibleSourceLabel(arabia.source).toLowerCase()).not.toContain('aoe2scout');
  });

  it('分层档界和分布象限按锁定边界', () => {
    expect(winBand(52)).toBe('S');
    expect(winBand(51.999)).toBe('A');
    expect(winBand(51)).toBe('A');
    expect(winBand(50.999)).toBe('B');
    expect(winBand(50)).toBe('B');
    expect(winBand(48)).toBe('C');
    expect(winBand(47.999)).toBe('D');
    expect([metaQuadrant(50, 2, 2), metaQuadrant(50, 1.99, 2), metaQuadrant(49.99, 2, 2), metaQuadrant(49.99, 1.99, 2)]).toEqual([
      '强且常见',
      '强且少见',
      '弱且常见',
      '弱且少见',
    ]);
  });

  it('相对 50% 用百分点，零不带正负号', () => {
    expect(formatWinDelta(51.4)).toEqual({ text: '+1.40', tone: 'good' });
    expect(formatWinDelta(49.5)).toEqual({ text: '−0.50', tone: 'bad' });
    expect(formatWinDelta(50)).toEqual({ text: '0.00', tone: 'muted' });
  });

  it('裸和仅视图深链保留默认全图，旧仅 Elo 独立归档', () => {
    expect(decodeStatsLocation('')).toMatchObject({ kind: 'rolling', requestedKey: ALL_MAPS, view: 'table' });
    expect(decodeStatsLocation('?view=meta')).toMatchObject({ kind: 'rolling', requestedKey: ALL_MAPS, view: 'meta' });
    const selected = decodeStatsLocation('?elo=lt850&view=tiers');
    expect(selected).toMatchObject({ kind: 'archive', archive: '185872', elo: 'lt850', view: 'tiers' });
    if (selected.kind !== 'archive') throw new Error('Expected archive');
    expect(encodeStatsSearch(selected, selected.view)).toBe('?mode=arabia1v1&archive=185872&elo=lt850&view=tiers');
  });
});
