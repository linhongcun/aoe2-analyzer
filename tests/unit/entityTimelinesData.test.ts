import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { validateDocument } from '../../scripts/content-schema.mjs';
import {
  assertTimelineShard,
  assertTimelineVersions,
  isTimelineImpact,
  loadEntityTimeline,
  loadTimelineVersions,
  lookupTimelineReleaseDate,
  lookupTimelineVersion,
  resolveTimelineTarget,
  safeOfficialPatchUrl,
  safeTimelineSourceUrl,
  TIMELINE_IMPACTS,
  type EntitiesTimelineShard,
  type TimelineEntry,
  type TimelineImpact,
  type TimelineRecord,
  type TimelineVersionsMeta,
  type UnitsTimelineShard,
} from '../../src/data/entityTimelines';

type DeepMutable<T> = T extends readonly (infer U)[] ? DeepMutable<U>[] : T extends object ? { -readonly [K in keyof T]: DeepMutable<T[K]> } : T;
type ImpactDist = Record<TimelineImpact | 'total', number>;

const MAX_GZIP_BYTES = 150 * 1024;
const FORBIDDEN_HEAVY_KEYS = ['claims', 'effects', 'verification', 'legacyBefore', 'legacyAfter', 'sourceEntryIds', 'processing', 'layer', 'ruleId', 'reason'];
const VERSIONS_PATH = 'data/content/timelines/versions.json';

const readJson = <T>(path: string): T => JSON.parse(readFileSync(path, 'utf8')) as T;
const sha256 = (buf: Buffer) => createHash('sha256').update(buf).digest('hex');
const okJsonResponse = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });

const civsRaw = readFileSync('data/content/timelines/civs.json');
const unitsRaw = readFileSync('data/content/timelines/units.json');
const buildingsRaw = readFileSync('data/content/timelines/buildings.json');
const civsShard = JSON.parse(civsRaw.toString('utf8')) as EntitiesTimelineShard;
const unitsShard = JSON.parse(unitsRaw.toString('utf8')) as UnitsTimelineShard;
const buildingsShard = JSON.parse(buildingsRaw.toString('utf8')) as EntitiesTimelineShard;
const versionsData = readJson<TimelineVersionsMeta>(VERSIONS_PATH);

const civsCatalog = readJson<Array<{ en: string }>>('data/game/civs.json');
const unitsCatalog = readJson<Array<{ id: number; form?: { id: number } }>>('data/game/units.json');
const buildingsCatalog = readJson<Array<{ id: number }>>('data/game/buildings.json');
const introductions = readJson<{ releases: string[] }>('data/sources/catalog_introductions.json');
const dataSources = readJson<{ patch: { build: number } }>('data/sources/data_sources.json');
const report = readJson<{
  summary: {
    civs: { indexPageCount: number; mappedUniquePageCount: number; excludedUnlistedCount: number; noLogPages: number; totalEntries: number };
    units: { indexPageCount: number; mappedUniquePageCount: number; oneToOnePages: number; manyToOnePages: number; excludedUnlistedCount: number; noLogPages: number; totalEntries: number };
    buildings: { indexPageCount: number; mappedUniquePageCount: number; excludedUnlistedCount: number; noLogPages: number; totalEntries: number };
  };
  releaseBoundary?: {
    baselinePatchBuild: number;
    patchBuildSource: string;
    filteredEntries: Array<{ entityType: string; recordKey: string }>;
    emptiedGroupsRemoved: unknown[];
    noLogConverged: Array<{ entityType: string; recordKey: string; sourceUrl: string }>;
    calibrations: Array<{ correctedText: string; fromVersion: string; toVersion: string; evidence: string }>;
  };
  excludedUnlistedPages: Array<{ url: string }>;
  shardSizes: {
    civs: { rawBytes: number; gzipBytes: number; sha256: string };
    units: { rawBytes: number; gzipBytes: number; sha256: string };
    buildings: { rawBytes: number; gzipBytes: number; sha256: string };
    totalRawBytes: number;
    totalGzipBytes: number;
    maxTotalGzipBytes: number;
  };
  semanticClassification: {
    impacts: TimelineImpact[];
    distribution: { total: ImpactDist; civs: ImpactDist; units: ImpactDist; buildings: ImpactDist };
    sourceBreakdown: Record<'override' | 'rule' | 'fallback_rework' | 'fallback_other', { count: number }>;
    crossEntityConsistency: { undeclaredConflicts: number };
    overridesApplied: Array<{ impact: TimelineImpact; reason: string }>;
    ruleTrace: Array<{ count: number }>;
  };
}>('data/reports/entity-timelines-report.json');

afterEach(() => {
  vi.restoreAllMocks();
});

function compareVersionKeys(a: string, b: string): number {
  const keyOf = (ver: string): readonly [number, number, number, number] => {
    if (/^[0-9]{5,6}$/.test(ver)) return [0, -Number(ver), 0, 0];
    const m = /^([0-9]+)\.([0-9]+)([a-z])?$/.exec(ver);
    if (!m) throw new Error(`invalid version ${ver}`);
    return [1, -Number(m[1]), -Number(m[2]), -(m[3] ? m[3].charCodeAt(0) : 0)];
  };
  const ka = keyOf(a);
  const kb = keyOf(b);
  for (let i = 0; i < 4; i += 1) if (ka[i]! !== kb[i]!) return ka[i]! - kb[i]!;
  return 0;
}

describe('实体更新日志分片：全目录映射、Schema 守卫、发布边界与报告对账', () => {
  it('56 文明 / 38 建筑 / 253 单位 ID -> 173 页映射、共享页判定与关键保真项成立', () => {
    expect(Object.keys(civsShard.entities).sort()).toEqual(civsCatalog.map((c) => c.en).sort());
    expect(Object.keys(buildingsShard.entities).sort((a, b) => Number(a) - Number(b))).toEqual(buildingsCatalog.map((b) => String(b.id)).sort((a, b) => Number(a) - Number(b)));
    const topIds = unitsCatalog.map((u) => String(u.id));
    const formIds = [...new Set(unitsCatalog.flatMap((u) => (u.form ? [String(u.form.id)] : [])))];
    expect([civsCatalog.length, buildingsCatalog.length, topIds.length, formIds.length, Object.keys(unitsShard.pages).length]).toEqual([56, 38, 248, 5, 173]);
    expect(Object.keys(unitsShard.idToPage).sort((a, b) => Number(a) - Number(b))).toEqual([...topIds, ...formIds].sort((a, b) => Number(a) - Number(b)));
    expect([...new Set(Object.values(unitsShard.idToPage))].sort()).toEqual(Object.keys(unitsShard.pages).sort());

    const topCounts = new Map<string, number>();
    for (const uid of topIds) topCounts.set(unitsShard.idToPage[uid]!, (topCounts.get(unitsShard.idToPage[uid]!) ?? 0) + 1);
    expect([[...topCounts.values()].filter((c) => c === 1).length, [...topCounts.values()].filter((c) => c > 1).length]).toEqual([107, 66]);
    for (const [uid, page] of [['1252', '保加利亚骑兵'], ['1255', '保加利亚骑兵'], ['1738', '战车'], ['1761', '战车'], ['1980', '连弩战车'], ['1962', '连弩战车']] as const) {
      expect(unitsShard.idToPage[uid]).toBe(page);
    }

    expect([resolveTimelineTarget('civs', civsShard, 'Chinese')?.isSharedPage, resolveTimelineTarget('buildings', buildingsShard, '79')?.isSharedPage, resolveTimelineTarget('units', unitsShard, '38')?.isSharedPage, resolveTimelineTarget('units', unitsShard, '1231')?.isSharedPage]).toEqual([false, false, false, true]);
    for (const sub of ['1252', '1253', '1738', '1740', '1980']) expect(resolveTimelineTarget('units', unitsShard, sub)?.isSharedPage).toBe(true);
    expect(new Set(Object.entries(unitsShard.idToPage).filter(([id]) => resolveTimelineTarget('units', unitsShard, id)?.isSharedPage).map(([, p]) => p)).size).toBe(67);

    for (const naval of ['战舰', '爆破船', '箭船', '运输船']) {
      expect(unitsShard.pages[naval]!.groups.flatMap((g) => g.entries.map((e) => e.text)).some((t) => t.includes('战船在封建/城堡/帝王时代便宜10%/15%/20%'))).toBe(true);
    }
    expect([unitsShard.pages['波兰翼骑兵']!.status, civsShard.entities.Danes!.status, civsShard.entities.Saxons!.status]).toEqual(['no-log', 'no-log', 'no-log']);
    expect(unitsShard.pages['贸易马车']!.groups.some((g) => g.label === '公爵的崛起')).toBe(true);
    expect(buildingsShard.entities['276']!.groups.map((g) => g.label)).toContain('印度王朝');
    expect(civsShard.entities.Japanese!.groups.flatMap((g) => g.entries.map((e) => e.text)).some((t) => t.includes('11%/18/33%'))).toBe(true);
    expect(civsShard.entities.Wei!.groups.flatMap((g) => g.entries.map((e) => e.text)).some((t) => t.includes('115/130下调到125'))).toBe(true);
  });

  it('三份分片与 versions.json Schema 校验及负向变异全拒收', () => {
    expect([
      validateDocument('data/content/timelines/civs.json', civsShard).valid,
      validateDocument('data/content/timelines/units.json', unitsShard).valid,
      validateDocument('data/content/timelines/buildings.json', buildingsShard).valid,
      validateDocument(VERSIONS_PATH, versionsData).valid,
    ]).toEqual([true, true, true, true]);

    const civMut: Array<[string, (s: DeepMutable<EntitiesTimelineShard>) => void]> = [
      ['extra', (s) => ((s as unknown as Record<string, unknown>).extra = true)],
      ['no-log with groups', (s) => (s.entities.Danes!.groups = [{ release: 14, label: '维京传奇', entries: [{ versions: [], text: 'x', impact: 'other' }] }])],
      ['ok empty groups', (s) => (s.entities.Chinese!.groups = [])],
      ['cross prefix', (s) => (s.entities.Chinese!.sourceUrl = 'https://seicing.com/html/aoe2/unit/步弓手.html')],
      ['bad version', (s) => (s.entities.Chinese!.groups[0]!.entries[0]!.versions = ['bad-version'])],
      ['missing impact', (s) => delete (s.entities.Chinese!.groups[0]!.entries[0] as unknown as Record<string, unknown>).impact],
      ['bad impact', (s) => ((s.entities.Chinese!.groups[0]!.entries[0] as unknown as Record<string, unknown>).impact = 'unknown')],
      ['audit leak', (s) => ((s.entities.Chinese!.groups[0]!.entries[0] as unknown as Record<string, unknown>).ruleId = 'leak')],
    ];
    for (const [label, fn] of civMut) {
      const c = structuredClone(civsShard) as DeepMutable<EntitiesTimelineShard>;
      fn(c);
      expect(validateDocument('data/content/timelines/civs.json', c).valid, label).toBe(false);
    }
    const badIdx = structuredClone(buildingsShard) as DeepMutable<EntitiesTimelineShard>;
    badIdx.meta.indexUrl = 'https://seicing.com/html/aoe2/index-aoe2.html';
    expect(validateDocument('data/content/timelines/buildings.json', badIdx).valid).toBe(false);
    const badOrder = structuredClone(unitsShard) as DeepMutable<UnitsTimelineShard>;
    [badOrder.meta.releases[11], badOrder.meta.releases[12]] = [badOrder.meta.releases[12]!, badOrder.meta.releases[11]!];
    expect(validateDocument('data/content/timelines/units.json', badOrder).valid).toBe(false);

    const verMut: Array<[string, (d: Record<string, unknown>) => void]> = [
      ['schemaVersion=2', (d) => ((d.meta as Record<string, unknown>).schemaVersion = 2)],
      ['schemaVersion=true', (d) => ((d.meta as Record<string, unknown>).schemaVersion = true)],
      ['meta extra', (d) => ((d.meta as Record<string, unknown>).generatedBy = 'x')],
      ['api url', (d) => ((d.meta as Record<string, unknown>).officialApiUrl = 'https://example.com')],
      ['releases pop', (d) => (d.releases as unknown[]).pop()],
      ['release label', (d) => ((d.releases as Record<string, unknown>[])[0]!.label = '征服者')],
      ['release date', (d) => ((d.releases as Record<string, unknown>[])[0]!.date = '2025-13')],
      ['top extra', (d) => (d.extra = true)],
      ['bad key', (d) => ((d.versions as Record<string, unknown>)['bad-ver'] = { date: null, officialUrl: null })],
      ['entry extra', (d) => ((d.versions as Record<string, Record<string, unknown>>)['188329']!.extra = 'x')],
      ['bad date', (d) => ((d.versions as Record<string, Record<string, unknown>>)['188329']!.date = '2026/10/27')],
      ['resolved no note', (d) => delete (d.versions as Record<string, Record<string, unknown>>)['151401']!.note],
      ['resolved null url', (d) => ((d.versions as Record<string, Record<string, unknown>>)['151401']!.officialUrl = null)],
      ['http url', (d) => ((d.versions as Record<string, Record<string, unknown>>)['188329']!.officialUrl = 'http://www.ageofempires.com/news/foo/')],
      ['uppercase host', (d) => ((d.versions as Record<string, Record<string, unknown>>)['188329']!.officialUrl = 'https://WWW.AGEOFEMPIRES.COM/news//')],
      ['bare query', (d) => ((d.versions as Record<string, Record<string, unknown>>)['188329']!.officialUrl = 'https://www.ageofempires.com/news/foo/?')],
    ];
    for (const [label, fn] of verMut) {
      const c = JSON.parse(JSON.stringify(versionsData)) as Record<string, unknown>;
      fn(c);
      expect(validateDocument(VERSIONS_PATH, c).valid, label).toBe(false);
    }
  });

  it('3,473 条目、188329 发布边界、impact 分类统计、150 KiB gzip 与 versions 55 键序全部精确成立', () => {
    const allEntries: TimelineEntry[] = [];
    const shardVersions = new Set<string>();
    let totalGroups = 0;
    const tally = (meta: { releases: readonly string[] }, records: Readonly<Record<string, TimelineRecord>>): ImpactDist => {
      expect(meta.releases).toHaveLength(15);
      expect(meta.releases.filter((r) => r !== '成王败寇')).toEqual(introductions.releases);
      const dist: ImpactDist = { total: 0, buff: 0, nerf: 0, rework: 0, other: 0 };
      for (const rec of Object.values(records)) {
        for (const k of FORBIDDEN_HEAVY_KEYS) expect(k in rec).toBe(false);
        let prev = -1;
        for (const g of rec.groups) {
          expect(g.release > prev && g.label === meta.releases[g.release]).toBe(true);
          prev = g.release;
          totalGroups += 1;
          for (const e of g.entries) {
            expect(isTimelineImpact(e.impact) && Object.keys(e).sort().join(',') === 'impact,text,versions').toBe(true);
            expect(e.text.trim().length > 0 && !/[:：]$/.test(e.text)).toBe(true);
            for (const v of e.versions) {
              shardVersions.add(v);
              if (/^[0-9]{5,6}$/.test(v)) expect(Number(v)).toBeLessThanOrEqual(dataSources.patch.build);
            }
            allEntries.push(e);
            dist.total += 1;
            dist[e.impact] += 1;
          }
        }
      }
      return dist;
    };

    const civsDist = tally(civsShard.meta, civsShard.entities);
    const unitsDist = tally(unitsShard.meta, unitsShard.pages);
    const buildingsDist = tally(buildingsShard.meta, buildingsShard.entities);
    expect([civsDist.total, unitsDist.total, buildingsDist.total, allEntries.length, totalGroups]).toEqual([1105, 1888, 480, 3473, 1399]);
    expect(allEntries.some((e) => /待补充|待定|TBD|PUP|预览|测试服|未实装|敬请期待/.test(e.text))).toBe(false);
    expect([allEntries.filter((e) => e.versions.includes('188329')).length, allEntries.filter((e) => e.versions.includes('185872')).length]).toEqual([7, 100]);

    const sc = report.semanticClassification;
    expect([sc.impacts, sc.distribution.civs, sc.distribution.units, sc.distribution.buildings, sc.crossEntityConsistency.undeclaredConflicts]).toEqual([
      [...TIMELINE_IMPACTS], civsDist, unitsDist, buildingsDist, 0,
    ]);
    expect(sc.sourceBreakdown.override.count + sc.sourceBreakdown.rule.count + sc.sourceBreakdown.fallback_rework.count + sc.sourceBreakdown.fallback_other.count).toBe(3473);
    expect(sc.ruleTrace.reduce((a, b) => a + b.count, 0)).toBe(3473);
    expect(sc.overridesApplied).toHaveLength(sc.sourceBreakdown.override.count);

    const b = report.releaseBoundary!;
    expect([b.baselinePatchBuild, b.filteredEntries.length, b.emptiedGroupsRemoved.length, b.calibrations.length, b.noLogConverged.length]).toEqual([188329, 11, 8, 5, 2]);
    expect([civsShard.entities.Varangians!.status, unitsShard.pages['首领']!.status, unitsShard.idToPage['2708'], unitsShard.idToPage['2709']]).toEqual(['no-log', 'no-log', '首领', '首领']);
    // 瓦兰吉人译名规范化（issue 2745）：三份分片与过滤审计报告均不含旧译名
    for (const raw of [civsRaw, unitsRaw, buildingsRaw]) {
      expect(raw.toString('utf8')).not.toContain('文德尔之遗');
    }
    const reportRaw = readFileSync('data/reports/entity-timelines-report.json', 'utf8');
    expect(reportRaw).not.toContain('文德尔之遗');
    expect(reportRaw).toContain('文德尔传承');

    const totalGzip = gzipSync(civsRaw, { level: 9 }).length + gzipSync(unitsRaw, { level: 9 }).length + gzipSync(buildingsRaw, { level: 9 }).length;
    expect(totalGzip).toBeLessThanOrEqual(MAX_GZIP_BYTES);
    expect([report.shardSizes.civs.sha256, report.shardSizes.units.sha256, report.shardSizes.buildings.sha256]).toEqual([sha256(civsRaw), sha256(unitsRaw), sha256(buildingsRaw)]);
    expect(report.excludedUnlistedPages.map((p) => p.url)).toEqual(['https://seicing.com/html/aoe2/unit/索洛托勇士.html']);
    expect(readFileSync('data/sources/data_sources.json', 'utf8')).not.toMatch(/seicing|entity_timelines|timelines/iu);

    const rawText = readFileSync(VERSIONS_PATH, 'utf8');
    const versionsIdx = rawText.search(/"versions"\s*:\s*\{/);
    expect(versionsIdx).toBeGreaterThan(-1);
    const versionsSection = rawText.slice(rawText.indexOf('{', versionsIdx) + 1);
    const rawFileKeys = [...versionsSection.matchAll(/"([^"]+)"\s*:\s*\{/g)].map((m) => m[1]!);
    expect([shardVersions.size, Object.keys(versionsData.versions).length, rawFileKeys.length]).toEqual([55, 55, 55]);
    expect(new Set(rawFileKeys)).toEqual(shardVersions);
    expect(rawFileKeys).toEqual([...rawFileKeys].sort(compareVersionKeys));
    expect(versionsData.releases.map((r) => r.label)).toEqual(civsShard.meta.releases);
  });
});

describe('运行时加载器、URL 守卫、assert 校验与竞态缓存韧性', () => {
  it('safeTimelineSourceUrl、safeOfficialPatchUrl 与 assertTimelineShard/Versions 精确拦截非法输入', () => {
    expect([TIMELINE_IMPACTS, isTimelineImpact('buff'), isTimelineImpact('BUFF'), isTimelineImpact(null)]).toEqual([['buff', 'nerf', 'rework', 'other'], true, false, false]);
    expect(safeTimelineSourceUrl('https://seicing.com/html/aoe2/index-aoe2.html')).toBe('https://seicing.com/html/aoe2/index-aoe2.html');
    for (const bad of ['http://seicing.com/html/aoe2/x.html', 'https://example.com/html/aoe2/x.html', 'https://u:p@seicing.com/html/aoe2/x.html', 'https://seicing.com/other', 'not-a-url']) {
      expect(safeTimelineSourceUrl(bad), bad).toBeNull();
    }
    const realUrls = Object.values(versionsData.versions).map((e) => e.officialUrl).filter((u): u is string => typeof u === 'string');
    expect(realUrls).toHaveLength(50);
    expect(versionsData.versions['158894']?.resolvedVersion).toBe('169123');
    expect(versionsData.versions['158894']?.date).toBe(versionsData.versions['169123']?.date);
    expect(versionsData.versions['158894']?.officialUrl).toBe(versionsData.versions['169123']?.officialUrl);
    for (const u of realUrls) expect(safeOfficialPatchUrl(u)).toBe(u);
    for (const bad of [
      '', 'http://www.ageofempires.com/news/x/', 'https://ageofempires.com/news/x/', 'https://WWW.AGEOFEMPIRES.COM/news/x/',
      'https://www.ageofempires.com:443/news/x/', 'https://u:p@www.ageofempires.com/news/x/', 'https://www.ageofempires.com/news/',
      'https://www.ageofempires.com/news//', 'https://www.ageofempires.com/news/x/?', 'https://www.ageofempires.com/news/x/#s',
      'https://www.ageofempires.com/news/%2e%2e/x', 'https://www.ageofempires.com/news/foo bar/', `https://www.ageofempires.com/news/a${String.fromCharCode(0)}/`,
    ]) {
      expect(safeOfficialPatchUrl(bad), bad).toBeNull();
    }

    expect([assertTimelineShard('civs', civsShard), assertTimelineShard('units', unitsShard), assertTimelineShard('buildings', buildingsShard), assertTimelineVersions(versionsData)]).toEqual([civsShard, unitsShard, buildingsShard, versionsData]);
    expect(() => assertTimelineShard('civs', null)).toThrow('更新日志格式无效');
    expect(() => assertTimelineShard('units', { meta: { schemaVersion: 1, entityType: 'civs', releases: [] }, idToPage: {}, pages: {} })).toThrow('更新日志格式无效');
    expect(() => assertTimelineShard('civs', { meta: { schemaVersion: 1, entityType: 'civs', releases: ['国王时代'] }, entities: { Chinese: { sourceUrl: 'https://seicing.com/html/aoe2/2/中国.html', status: 'ok', groups: [{ release: 0, label: '国王时代', entries: [{ versions: [], text: 'x', impact: 'bad' }] }] } } })).toThrow('更新日志格式无效');
    expect(() => assertTimelineVersions({ meta: versionsData.meta, releases: [{ label: '国王时代', date: '1999-13' }], versions: {} })).toThrow('更新日志版本元数据格式无效');
    expect([lookupTimelineReleaseDate(versionsData, 0), lookupTimelineReleaseDate(versionsData, 14), lookupTimelineReleaseDate(versionsData, -1), lookupTimelineReleaseDate(null, 0)]).toEqual(['1999-09', '2026-09', null, null]);
    expect([lookupTimelineVersion(versionsData, '188329')?.date, lookupTimelineVersion(versionsData, 'toString'), lookupTimelineVersion(versionsData, '__proto__'), lookupTimelineVersion(undefined, '188329')]).toEqual(['2026-10-27', null, null, null]);
  });

  it('loadEntityTimeline 与 loadTimelineVersions 并发去重、失败恢复且旧失败不淘汰新重试', async () => {
    let rejB!: (r?: unknown) => void;
    let resB!: (r: Response) => void;
    const f1 = vi.spyOn(globalThis, 'fetch').mockReturnValueOnce(new Promise((_, r) => (rejB = r))).mockReturnValueOnce(new Promise((r) => (resB = r)));
    const p1 = loadEntityTimeline('buildings', true);
    const p2 = loadEntityTimeline('buildings', true);
    rejB(new Error('stale'));
    await expect(p1).rejects.toThrow('stale');
    resB(okJsonResponse(buildingsShard));
    const loaded = await p2;
    expect(await loadEntityTimeline('buildings')).toBe(loaded);
    expect(f1).toHaveBeenCalledTimes(2);
    vi.restoreAllMocks();

    const f2 = vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response('err', { status: 500 }))
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(okJsonResponse({ broken: true }))
      .mockResolvedValueOnce(okJsonResponse(versionsData));
    expect([await loadTimelineVersions(true), await loadTimelineVersions(), await loadTimelineVersions()]).toEqual([null, null, null]);
    const rec = await loadTimelineVersions();
    expect([rec?.releases.length, await loadTimelineVersions(), f2.mock.calls.length]).toEqual([15, rec, 4]);
    vi.restoreAllMocks();

    let rejV!: (e: unknown) => void;
    let resV!: (r: Response) => void;
    vi.spyOn(globalThis, 'fetch').mockReturnValueOnce(new Promise((_, r) => (rejV = r))).mockReturnValueOnce(new Promise((r) => (resV = r)));
    const v1 = loadTimelineVersions(true);
    const v2 = loadTimelineVersions(true);
    rejV(new Error('stale'));
    expect(await v1).toBeNull();
    resV(okJsonResponse(versionsData));
    const vLoaded = await v2;
    expect(await loadTimelineVersions()).toBe(vLoaded);
  });
});
