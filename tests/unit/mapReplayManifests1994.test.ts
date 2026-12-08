/**
 * Issue 1994 按图懒加载录像溯源清单（data-map-replay-manifest.json 与 mapReplayManifests.ts）单测。
 */
import { describe, expect, it, vi } from 'vitest';
import { validateDocument } from '../../scripts/content-schema.mjs';
import {
  clearMapReplayManifestCache,
  createMapReplayManifestStore,
  getMapReplayManifestUrl,
  hasMapReplayManifest,
  loadMapReplayManifest,
  parseMapReplayManifest,
  peekMapReplayManifest,
  type MapReplayManifestStore,
} from '../../src/data/mapReplayManifests';
import type { MapReplayManifest } from '../../src/domain/mapModelTypes';

describe('Issue 1994：按图懒加载录像溯源清单', () => {
  it('覆盖 Ajv strict（含 BF 1v1 0 局）、并发去重、失败清缓存重试与非法拒收', async () => {
    const manifest: MapReplayManifest = {
      schemaVersion: 1,
      mapId: 'black-forest',
      generatedAt: '2026-12-08',
      targetBuild: 188329,
      sizes: {
        '1v1': {
          sampleMatchCount: 0,
          isMultiSeedCalibrated: false,
          leaderboardSources: [],
          ratingBands: [],
          revealMapBreakdown: { normalMatchCount: 0, exploredMatchCount: 0 },
          noteZh: '黑森林 1v1 当前无同版标准样本。',
          entries: [],
        },
        '4v4': {
          sampleMatchCount: 1,
          isMultiSeedCalibrated: false,
          leaderboardSources: ['rm_team'],
          ratingBands: ['1200-1400'],
          revealMapBreakdown: { normalMatchCount: 0, exploredMatchCount: 1 },
          noteZh: '黑森林 4v4 探索视野代表样本。',
          entries: [
            {
              matchId: '526082928',
              profileId: '123456',
              guid: '00029e6a-2a86-4d48-b97b-cd7381c883c2',
              leaderboard: 'rm_team',
              ratingBand: '1200-1400',
              revealMap: 'explored',
              playedAt: '2026-12-07',
              build: 188329,
              replaySha256: 'a'.repeat(64),
              actualGridDim: 220,
              summaryMetrics: { chokeCount: 1, mainChokeWidthTiles: 6, detourRatio: 1.21 },
            },
          ],
        },
      },
    };
    expect(validateDocument('data/game/map-replay-manifests/black-forest.json', manifest).valid).toBe(true);
    expect(parseMapReplayManifest(manifest, 'black-forest').mapId).toBe('black-forest');

    const badSha = structuredClone(manifest);
    badSha.sizes['4v4'] = { ...badSha.sizes['4v4']!, entries: [{ ...badSha.sizes['4v4']!.entries[0]!, replaySha256: 'not-a-sha' }] };
    expect(validateDocument('data/game/map-replay-manifests/black-forest.json', badSha).valid).toBe(false);
    expect(() => parseMapReplayManifest(badSha, 'black-forest')).toThrow(/replaySha256/);

    const leakNote = structuredClone(manifest);
    leakNote.sizes['1v1'] = { ...leakNote.sizes['1v1']!, noteZh: '见 data/game/mapModels.json' };
    expect(validateDocument('data/game/map-replay-manifests/black-forest.json', leakNote).valid).toBe(false);

    const badReveal = structuredClone(manifest);
    badReveal.sizes['4v4'] = { ...badReveal.sizes['4v4']!, revealMapBreakdown: { normalMatchCount: 1, exploredMatchCount: 1 } };
    expect(() => parseMapReplayManifest(badReveal, 'black-forest')).toThrow(/revealMapBreakdown/);

    const earlyCal = structuredClone(manifest);
    earlyCal.sizes['4v4'] = { ...earlyCal.sizes['4v4']!, isMultiSeedCalibrated: true };
    expect(() => parseMapReplayManifest(earlyCal, 'black-forest')).toThrow(/30/);

    let calls = 0;
    const store: MapReplayManifestStore = createMapReplayManifestStore({ 'black-forest': '/assets/bf.json' });
    expect([store.has('black-forest'), store.has('unknown'), store.getUrl('black-forest'), store.peek('black-forest')]).toEqual([
      true,
      false,
      '/assets/bf.json',
      null,
    ]);
    expect(await store.load('unknown')).toBeNull();

    const failFetch = vi.fn(async () => ({ ok: false, status: 503 }) as Response);
    await expect(store.load('black-forest', { fetcher: failFetch })).rejects.toThrow(/503/);
    expect(store.peek('black-forest')).toBeNull();

    const okFetch = vi.fn(async () => {
      calls++;
      return { ok: true, status: 200, json: async () => manifest } as Response;
    });
    const [r1, r2] = await Promise.all([store.load('black-forest', { fetcher: okFetch }), store.load('black-forest', { fetcher: okFetch })]);
    expect([calls, r1?.mapId, r2?.mapId, store.peek('black-forest')?.mapId]).toEqual([1, 'black-forest', 'black-forest', 'black-forest']);
    store.clear('black-forest');
    expect(store.peek('black-forest')).toBeNull();

    expect([hasMapReplayManifest('islands'), getMapReplayManifestUrl('islands'), peekMapReplayManifest('islands')]).toEqual([
      false,
      null,
      null,
    ]);
    expect(await loadMapReplayManifest('islands')).toBeNull();
    expect(hasMapReplayManifest('arena')).toBe(true);
    expect(getMapReplayManifestUrl('arena')).toBeTruthy();
    expect(hasMapReplayManifest('black-forest')).toBe(true);
    expect(getMapReplayManifestUrl('black-forest')).toBeTruthy();
    clearMapReplayManifestCache();
  });
});
