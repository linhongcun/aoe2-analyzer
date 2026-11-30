import { readFileSync } from 'node:fs';
import { webcrypto } from 'node:crypto';
import { afterEach, expect, it, vi } from 'vitest';
import { civByEn } from '../../src/data';
import { createStatsReader, decodeOldTeam } from '../../src/data/ladderStats';
import { decodeMapStats, decodeStatsLocation, encodeMapStats, encodeStatsSearch } from '../../src/domain/ladderQuery';
import { ALL_MAPS, ARABIA_SOLO, ARABIA_TEAM, OLD_TEAM, rankedStats, validateOldTeam } from '../../src/domain/ladderStats';

const asset = readFileSync('data/game/ladder-4v4-rm-e1200-1400-90d.json');
const pin = OLD_TEAM.version;
const query = { requestedKey: ALL_MAPS, requestedVersion: null } as const;
const fake = { effectiveVersion: pin, provenance: OLD_TEAM, sample: OLD_TEAM.sample, rows: [] };
const known = (en: string) => Boolean(civByEn(en));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it('verifies the exact asset, each row, and each Wilson endpoint independently', async () => {
  vi.stubGlobal('crypto', webcrypto);
  const bytes = Uint8Array.from(asset);
  const data = await decodeOldTeam(bytes);
  expect(data.sample).toEqual({ unit: 'player', appearances: 867358, civilizations: 56 });
  expect(data.provenance).toMatchObject({ from: '2026-08-02', to: '2026-10-30', fetchedAt: '2026-11-01', patch: null });
  for (const { wins, games, playRate, winRate, ci95Low, ci95High } of data.rows) {
    const p = wins / games;
    const z2 = 3.8416;
    const center = (wins + z2 / 2) / (games + z2);
    const spread = (1.96 * Math.sqrt(p * (1 - p) * games + z2 / 4)) / (games + z2);
    expect(winRate).toBeCloseTo(100 * p, 10);
    expect(playRate).toBeCloseTo((100 * games) / 867358, 10);
    expect(ci95Low).toBeCloseTo(100 * (center - spread), 10);
    expect(ci95High).toBeCloseTo(100 * (center + spread), 10);
  }
  await expect(decodeOldTeam(bytes.slice(1))).rejects.toThrow('length');
  // Different whitespace still decodes to the same data and has the same length.
  bytes[2] = 9;
  expect(JSON.parse(new TextDecoder().decode(bytes))).toEqual(JSON.parse(asset.toString()));
  await expect(decodeOldTeam(bytes)).rejects.toThrow('digest');
});

it('rejects same-shape wrong cut, source and one wrong Wilson endpoint', () => {
  const mutate = (fn: (data: ReturnType<typeof JSON.parse>) => void) => {
    const data = JSON.parse(asset.toString());
    fn(data);
    expect(() => validateOldTeam(data, known)).toThrow();
  };
  mutate((data) => {
    data.map = 'arabia';
  });
  mutate((data) => {
    data.period.to = data.fetchedAt;
  });
  mutate((data) => {
    data.patch = 188329;
  });
  mutate((data) => {
    data.sourceSha256 = pin;
  });
  mutate((data) => {
    data.brackets[0].civs[0].ci95Low = 0;
  });
  mutate((data) => {
    data.brackets[0].civs[0].ci95High = 100;
  });
  mutate((data) => {
    data.brackets[0].civs[0].en = data.brackets[0].civs[1].en;
  });
});

it('orders by unrounded win rates, appearances and ID; only ranks eligible rows', () => {
  const row = (en: string, games: number, winRate: number) => ({ en, games, wins: 0, winRate, playRate: 1, ci95Low: 0, ci95High: 100 });
  const rows = [row('D', 49, 80), row('C', 50, 51.02), row('B', 51, 51.02), row('A', 51, 51.02), row('Z', 50, 51.03)];
  expect(
    rankedStats(rows, true)
      .slice(0, 3)
      .map((r) => r.en),
  ).toEqual(['Z', 'A', 'B']);
  expect(rankedStats(rows, false).map((r) => r.en)).toEqual(['D', 'Z', 'A', 'B', 'C']);
  expect(rankedStats(rows.slice(0, 3), true).map((r) => r.en)).toEqual(['B', 'C']);
  expect(rankedStats(rows.slice(0, 1), true)).toEqual([]);
  expect(rows.every(({ playRate }) => playRate === 1)).toBe(true);
});

it('round trips exactly three rolling conditions with view and pin; preserves independent map keys', () => {
  for (const requestedKey of [ALL_MAPS, ARABIA_TEAM, ARABIA_SOLO] as const) {
    const input = { kind: 'rolling', requestedKey, requestedVersion: pin } as const;
    expect(decodeStatsLocation(encodeStatsSearch(input, 'meta', '', true))).toMatchObject({ ...input, view: 'meta' });
    if (requestedKey !== ALL_MAPS) {
      const params = encodeMapStats(new URLSearchParams('map=arabia&tier=trick&note=a&note=b'), input);
      expect(decodeMapStats(params)).toEqual(input);
      expect(params.getAll('note')).toEqual(['a', 'b']);
      expect(params.get('tier')).toBe('trick');
    }
  }
  expect(decodeStatsLocation(`?view=meta&v=${pin}`)).toMatchObject({ ...query, requestedVersion: pin, view: 'meta' });
  expect(decodeStatsLocation('?mode=4v4&elo=all')).toMatchObject(query);
  expect(decodeStatsLocation('?mode=4v4&elo=1200-1400&view=tiers')).toMatchObject({ ...query, view: 'tiers' });
  for (const search of ['?elo=', '?elo=all', '?mode=arabia1v1', '?archive=185872', '?mode=arabia1v1&period=185872']) {
    expect(decodeStatsLocation(search)).toMatchObject({ kind: 'archive', archive: '185872', elo: 'all' });
  }
  expect(decodeStatsLocation('?elo=1900%2B')).toMatchObject({ kind: 'archive', elo: '1900+' });
  expect(decodeStatsLocation(`?archive=162286&v=${pin}`)).toMatchObject({ kind: 'archive', archive: '162286', requestedVersion: pin });
});

it.each([
  '?mode=4v4&map=all&elo=all&period=90d',
  '?map=all&elo=all&period=90d',
  '?mode=2v2',
  '?period=7d',
  '?map=arena',
  '?elo=bad',
  '?mode=4v4&elo=lt850',
  '?v=invalid',
  `?v=${pin}&v=${pin}`,
  '?archive=185872&period=162286',
  '?archive=185872&period=90d',
  '?mode=1v1&archive=185872',
  '?mode=4v4&mode=4v4',
])('rejects %s before any resource selection', (search) => {
  expect(decodeStatsLocation(search).kind).toBe('unsupported');
});

it('rejects partial and repeated map stats groups without altering tactic filters', () => {
  for (const search of [`statsV=${pin}`, 'statsMode=4v4&statsPeriod=90d', 'statsMode=1v1&statsElo=all&statsPeriod=90d&statsPeriod=90d']) {
    expect(decodeMapStats(new URLSearchParams(search)).kind).toBe('unsupported');
  }
  expect(decodeMapStats(new URLSearchParams('civ=Franks&tier=trick'))).toMatchObject({ kind: 'rolling', requestedKey: ARABIA_TEAM, requestedVersion: null });
});

it('keeps no-public-version, never-published and pin failures terminal with no requests', () => {
  const read = vi.fn();
  const absent = createStatsReader({ versions: {}, read });
  expect(absent.snapshot(query).status).toBe('no-public-version');
  expect(absent.snapshot({ ...query, requestedVersion: pin }).status).toBe('version-unavailable');
  const reader = createStatsReader({ read });
  const notify = vi.fn();
  reader.subscribe({ requestedKey: ARABIA_SOLO, requestedVersion: null }, false, notify);
  expect(notify).toHaveBeenLastCalledWith({ requestedKey: ARABIA_SOLO, requestedVersion: null, status: 'never-published' });
  reader.subscribe({ requestedKey: ARABIA_TEAM, requestedVersion: pin }, false, notify);
  expect(notify).toHaveBeenLastCalledWith({ requestedKey: ARABIA_TEAM, requestedVersion: pin, status: 'version-unavailable' });
  reader.subscribe({ ...query, requestedVersion: '1'.repeat(64) }, false, notify);
  expect(notify).toHaveBeenLastCalledWith({ ...query, requestedVersion: '1'.repeat(64), status: 'version-unavailable' });
  expect(read).not.toHaveBeenCalled();
});

function deferredReads() {
  const pending: { signal: AbortSignal; reload: boolean; resolve: (data: typeof fake) => void; reject: (error: Error) => void }[] = [];
  const read = vi.fn(
    (_url: string, signal: AbortSignal, reload: boolean) =>
      new Promise<typeof fake>((resolve, reject) => {
        pending.push({ signal, reload, resolve, reject });
      }),
  );
  return { ...createStatsReader({ read }), pending, read };
}

it('detaches before abort; late settlement does not evict a replacement shared by two consumers', async () => {
  const reader = deferredReads();
  const retired = vi.fn();
  const second = vi.fn();
  const third = vi.fn();
  reader.subscribe(query, false, retired)();
  expect(reader.pending[0]?.signal.aborted).toBe(true);
  const stop = reader.subscribe(query, false, second);
  reader.pending[0]?.reject(new Error('late abort rejection'));
  await Promise.resolve();
  reader.subscribe({ ...query, requestedVersion: pin }, false, third);
  expect(reader.read).toHaveBeenCalledTimes(2);
  stop();
  expect(reader.pending[1]?.signal.aborted).toBe(false);
  reader.pending[1]?.resolve(fake);
  await Promise.resolve();
  expect(retired).not.toHaveBeenCalled();
  expect(second).not.toHaveBeenCalled();
  expect(third).toHaveBeenCalledWith({ ...fake, ...query, requestedVersion: pin, status: 'ready' });
});

it('a forced retry waits for an active ordinary reader, then coalesces only forced reads', async () => {
  const reader = deferredReads();
  const ordinary = vi.fn();
  const force1 = vi.fn();
  const force2 = vi.fn();
  reader.subscribe(query, false, ordinary);
  reader.subscribe(query, true, force1);
  reader.subscribe(query, true, force2);
  expect(reader.read).toHaveBeenCalledTimes(1);
  reader.pending[0]?.reject(new Error('bad asset'));
  await Promise.resolve();
  expect(ordinary).toHaveBeenCalledWith({ ...query, status: 'static-read-error' });
  expect(reader.pending.map((p) => p.reload)).toEqual([false, true]);
  expect(reader.read.mock.calls[0]?.[0]).toBe(reader.read.mock.calls[1]?.[0]);
  reader.pending[1]?.resolve(fake);
  await Promise.resolve();
  expect(force1).toHaveBeenCalledWith({ ...fake, ...query, status: 'ready' });
  expect(force2).toHaveBeenCalledWith({ ...fake, ...query, status: 'ready' });
});

it('times out even if the read is stuck, and ignores a late success', async () => {
  vi.useFakeTimers();
  const reader = deferredReads();
  const notify = vi.fn();
  reader.subscribe(query, false, notify);
  await vi.advanceTimersByTimeAsync(8000);
  expect(reader.pending[0]?.signal.aborted).toBe(true);
  expect(notify).toHaveBeenCalledWith({ ...query, status: 'static-read-error' });
  reader.pending[0]?.resolve(fake);
  await Promise.resolve();
  expect(notify).toHaveBeenCalledTimes(1);
  expect(reader.snapshot(query)).toEqual({ ...query, status: 'loading' });
});

it('an active or failed forced read is not masked by an older successful cache entry', async () => {
  const reader = deferredReads();
  const notify = vi.fn();
  reader.subscribe(query, false, notify);
  reader.pending[0]?.resolve(fake);
  await Promise.resolve();
  expect(reader.snapshot(query).status).toBe('ready');
  reader.subscribe(query, true, notify);
  expect(reader.snapshot(query).status).toBe('loading');
  reader.pending[1]?.reject(new Error('new exact read failed'));
  await Promise.resolve();
  expect(notify).toHaveBeenLastCalledWith({ ...query, status: 'static-read-error' });
  expect(reader.snapshot(query).status).toBe('loading');
});
