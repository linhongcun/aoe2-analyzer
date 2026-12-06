import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { validateDocument } from '../../scripts/content-schema.mjs';
import {
  TIMELINE_IMPACTS,
  isTimelineImpact,
  type EntitiesTimelineShard,
  type TimelineEntry,
  type TimelineImpact,
  type TimelineRecord,
  type UnitsTimelineShard,
} from '../../src/data/entityTimelines';

type DeepMutable<T> = T extends readonly (infer U)[] ? DeepMutable<U>[] : T extends object ? { -readonly [K in keyof T]: DeepMutable<T[K]> } : T;

type ImpactDistribution = Record<TimelineImpact | 'total', number>;

const MAX_TOTAL_GZIP_BYTES = 150 * 1024;
const LEGACY_HISTORY_DIR = ['civ', 'history'].join('_');
const FORBIDDEN_HEAVY_KEYS = ['claims', 'effects', 'verification', 'legacyBefore', 'legacyAfter', 'sourceEntryIds', 'processing', 'layer', 'ruleId', 'reason'];

const readRaw = (path: string) => readFileSync(path);
const readJson = <T>(path: string): T => JSON.parse(readFileSync(path, 'utf8')) as T;
const sha256 = (buf: Buffer) => createHash('sha256').update(buf).digest('hex');

const civsCatalog = readJson<Array<{ en: string }>>('data/game/civs.json');
const unitsCatalog = readJson<Array<{ id: number; form?: { id: number } }>>('data/game/units.json');
const buildingsCatalog = readJson<Array<{ id: number }>>('data/game/buildings.json');
const introductions = readJson<{ releases: string[]; units: Array<{ id: number; sourceURL: string }> }>('data/sources/catalog_introductions.json');
const dataSources = readJson<{ patch: { build: number } }>('data/sources/data_sources.json');

const civsRaw = readRaw('data/content/timelines/civs.json');
const unitsRaw = readRaw('data/content/timelines/units.json');
const buildingsRaw = readRaw('data/content/timelines/buildings.json');

const civsShard = JSON.parse(civsRaw.toString('utf8')) as EntitiesTimelineShard;
const unitsShard = JSON.parse(unitsRaw.toString('utf8')) as UnitsTimelineShard;
const buildingsShard = JSON.parse(buildingsRaw.toString('utf8')) as EntitiesTimelineShard;
const report = readJson<{
  summary: {
    civs: {
      indexPageCount: number;
      mappedUniquePageCount: number;
      excludedUnlistedCount: number;
      catalogCount: number;
      noLogPages: number;
      totalEntries: number;
    };
    units: {
      catalogTopLevelCount: number;
      catalogFormCount: number;
      idToPageCount: number;
      indexPageCount: number;
      mappedUniquePageCount: number;
      oneToOnePages: number;
      manyToOnePages: number;
      excludedUnlistedCount: number;
      noLogPages: number;
      totalEntries: number;
    };
    buildings: {
      indexPageCount: number;
      mappedUniquePageCount: number;
      excludedUnlistedCount: number;
      catalogCount: number;
      noLogPages: number;
      totalEntries: number;
    };
  };
  releaseBoundary?: {
    baselinePatchBuild: number;
    patchBuildSource: string;
    filteredEntries: Array<{
      entityType: string;
      recordKey: string;
      sourceUrl: string;
      release: number;
      releaseLabel: string;
      versions: string[];
      text: string;
      reasons: string[];
    }>;
    emptiedGroupsRemoved: Array<{
      entityType: string;
      recordKey: string;
      sourceUrl: string;
      release: number;
      releaseLabel: string;
      removedEntries: number;
    }>;
    noLogConverged: Array<{ entityType: string; recordKey: string; sourceUrl: string }>;
    calibrations: Array<{
      entityType: string;
      recordKey: string;
      sourceUrl: string;
      release: number;
      releaseLabel: string;
      originalText: string;
      correctedText: string;
      fromVersion: string;
      toVersion: string;
      evidence: string;
    }>;
  };
  excludedUnlistedPages: Array<{ entityType: string; pageKey: string; url: string; reason: string }>;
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
    distribution: {
      total: ImpactDistribution;
      civs: ImpactDistribution;
      units: ImpactDistribution;
      buildings: ImpactDistribution;
    };
    sourceBreakdown: Record<'override' | 'rule' | 'fallback_rework' | 'fallback_other', { count: number; ratio: number }>;
    crossEntityConsistency: {
      duplicateReleaseTextGroups: number;
      duplicateEntriesCovered: number;
      crossShardGroups: number;
      crossShardEntriesCovered: number;
      declaredDivergentOverrides: number;
      undeclaredConflicts: number;
    };
    overridesApplied: Array<{
      entityType: string;
      recordKey: string;
      sourceUrl: string;
      release: number;
      releaseLabel: string;
      text: string;
      impact: TimelineImpact;
      reason: string;
    }>;
    ruleTrace: Array<{
      layer: string;
      ruleId: string;
      impact: TimelineImpact;
      count: number;
      examples: Array<{ entityType: string; recordKey: string; release: number; text: string }>;
    }>;
  };
}>('data/reports/entity-timelines-report.json');

describe('Issue 1642 文明、单位与建筑轻量更新日志分片', () => {
  it('三类全目录 100% 对齐且单位 253 ID 精确映射至 173 唯一页', () => {
    expect(Object.keys(civsShard.entities).sort()).toEqual(civsCatalog.map((c) => c.en).sort());
    expect(civsCatalog).toHaveLength(56);

    expect(Object.keys(buildingsShard.entities).sort((a, b) => Number(a) - Number(b))).toEqual(
      buildingsCatalog.map((b) => String(b.id)).sort((a, b) => Number(a) - Number(b)),
    );
    expect(buildingsCatalog).toHaveLength(38);

    const topIds = unitsCatalog.map((u) => String(u.id));
    const formIds = [...new Set(unitsCatalog.flatMap((u) => (u.form ? [String(u.form.id)] : [])))];
    const allUnitIds = [...topIds, ...formIds].sort((a, b) => Number(a) - Number(b));
    expect(topIds).toHaveLength(248);
    expect(formIds).toHaveLength(5);
    expect(Object.keys(unitsShard.idToPage).sort((a, b) => Number(a) - Number(b))).toEqual(allUnitIds);

    const pageKeys = Object.keys(unitsShard.pages);
    expect(pageKeys).toHaveLength(173);
    const referencedPages = new Set(Object.values(unitsShard.idToPage));
    expect([...referencedPages].sort()).toEqual([...pageKeys].sort());

    const topCounts = new Map<string, number>();
    for (const uid of topIds) {
      const pageKey = unitsShard.idToPage[uid]!;
      topCounts.set(pageKey, (topCounts.get(pageKey) ?? 0) + 1);
    }
    const oneToOne = [...topCounts.values()].filter((c) => c === 1).length;
    const manyToOne = [...topCounts.values()].filter((c) => c > 1).length;
    expect(oneToOne).toBe(107);
    expect(manyToOne).toBe(66);

    for (const uid of ['1252', '1253', '1225', '1227', '1254', '1255']) {
      expect(unitsShard.idToPage[uid]).toBe('保加利亚骑兵');
    }
    for (const uid of ['1738', '1759', '1740', '1761']) {
      expect(unitsShard.idToPage[uid]).toBe('战车');
    }
    for (const uid of ['1980', '1962']) {
      expect(unitsShard.idToPage[uid]).toBe('连弩战车');
    }
  });

  it('三份分片通过 schema 校验且非法变异被精确拒绝', () => {
    expect(validateDocument('data/content/timelines/civs.json', civsShard).valid).toBe(true);
    expect(validateDocument('data/content/timelines/units.json', unitsShard).valid).toBe(true);
    expect(validateDocument('data/content/timelines/buildings.json', buildingsShard).valid).toBe(true);

    const badExtra = structuredClone(civsShard) as unknown as Record<string, unknown>;
    badExtra.unexpectedField = true;
    expect(validateDocument('data/content/timelines/civs.json', badExtra).valid).toBe(false);

    const badNoLogWithGroups = structuredClone(civsShard) as DeepMutable<EntitiesTimelineShard>;
    badNoLogWithGroups.entities.Danes!.groups = [{ release: 14, label: '维京传奇', entries: [{ versions: [], text: '异常', impact: 'other' }] }];
    expect(validateDocument('data/content/timelines/civs.json', badNoLogWithGroups).valid).toBe(false);

    const badOkEmptyGroups = structuredClone(civsShard) as DeepMutable<EntitiesTimelineShard>;
    badOkEmptyGroups.entities.Chinese!.groups = [];
    expect(validateDocument('data/content/timelines/civs.json', badOkEmptyGroups).valid).toBe(false);

    const badCrossPrefix = structuredClone(civsShard) as DeepMutable<EntitiesTimelineShard>;
    badCrossPrefix.entities.Chinese!.sourceUrl = 'https://seicing.com/html/aoe2/unit/步弓手.html';
    expect(validateDocument('data/content/timelines/civs.json', badCrossPrefix).valid).toBe(false);

    const badIndexUrl = structuredClone(buildingsShard) as DeepMutable<EntitiesTimelineShard>;
    badIndexUrl.meta.indexUrl = 'https://seicing.com/html/aoe2/index-aoe2.html';
    expect(validateDocument('data/content/timelines/buildings.json', badIndexUrl).valid).toBe(false);

    const badReleasesOrder = structuredClone(unitsShard) as DeepMutable<UnitsTimelineShard>;
    const reordered = [...badReleasesOrder.meta.releases];
    [reordered[11], reordered[12]] = [reordered[12]!, reordered[11]!];
    badReleasesOrder.meta.releases = reordered;
    expect(validateDocument('data/content/timelines/units.json', badReleasesOrder).valid).toBe(false);

    const badVersionFormat = structuredClone(civsShard) as DeepMutable<EntitiesTimelineShard>;
    badVersionFormat.entities.Chinese!.groups[0]!.entries[0]!.versions = ['bad-version'];
    expect(validateDocument('data/content/timelines/civs.json', badVersionFormat).valid).toBe(false);

    const badMissingImpact = structuredClone(civsShard) as DeepMutable<EntitiesTimelineShard>;
    delete (badMissingImpact.entities.Chinese!.groups[0]!.entries[0] as unknown as Record<string, unknown>).impact;
    expect(validateDocument('data/content/timelines/civs.json', badMissingImpact).valid).toBe(false);

    for (const invalidImpact of ['unknown', '', null, 123]) {
      const badImpactValue = structuredClone(civsShard) as DeepMutable<EntitiesTimelineShard>;
      (badImpactValue.entities.Chinese!.groups[0]!.entries[0] as unknown as Record<string, unknown>).impact = invalidImpact;
      expect(validateDocument('data/content/timelines/civs.json', badImpactValue).valid).toBe(false);
    }

    for (const auditField of ['layer', 'ruleId', 'reason']) {
      const badAuditLeak = structuredClone(civsShard) as DeepMutable<EntitiesTimelineShard>;
      (badAuditLeak.entities.Chinese!.groups[0]!.entries[0] as unknown as Record<string, unknown>)[auditField] = 'leak';
      expect(validateDocument('data/content/timelines/civs.json', badAuditLeak).valid).toBe(false);
    }
  });

  it('资料片顺序、分组升序、无重型旧字段、无残缺断句与关键保真项全部成立', () => {
    const shards: Array<{ meta: EntitiesTimelineShard['meta'] | UnitsTimelineShard['meta']; records: Readonly<Record<string, TimelineRecord>> }> = [
      { meta: civsShard.meta, records: civsShard.entities },
      { meta: unitsShard.meta, records: unitsShard.pages },
      { meta: buildingsShard.meta, records: buildingsShard.entities },
    ];

    for (const { meta, records } of shards) {
      expect(meta.releases).toHaveLength(15);
      expect(meta.releases[10]).toBe('皇家山脉');
      expect(meta.releases[11]).toBe('成王败寇');
      expect(meta.releases[12]).toBe('三国');
      expect(meta.releases.filter((r) => r !== '成王败寇')).toEqual(introductions.releases);

      for (const record of Object.values(records)) {
        for (const forbidden of FORBIDDEN_HEAVY_KEYS) {
          expect(forbidden in record).toBe(false);
        }
        let prevRelease = -1;
        for (const group of record.groups) {
          expect(group.release).toBeGreaterThan(prevRelease);
          expect(group.label).toBe(meta.releases[group.release]);
          prevRelease = group.release;
          for (const entry of group.entries) {
            expect(entry.text.trim().length).toBeGreaterThan(0);
            expect(entry.text.endsWith(':')).toBe(false);
            expect(entry.text.endsWith('：')).toBe(false);
            for (const forbidden of FORBIDDEN_HEAVY_KEYS) {
              expect(forbidden in entry).toBe(false);
            }
          }
        }
      }
    }

    for (const navalPage of ['战舰', '爆破船', '箭船', '运输船']) {
      const texts = unitsShard.pages[navalPage]!.groups.flatMap((g) => g.entries.map((e) => e.text));
      expect(texts.some((t) => t.includes('战船在封建/城堡/帝王时代便宜10%/15%/20%'))).toBe(true);
    }

    expect(unitsShard.pages['波兰翼骑兵']!.status).toBe('no-log');
    expect(unitsShard.pages['贸易马车']!.groups.some((g) => g.label === '公爵的崛起')).toBe(true);
    expect(buildingsShard.entities['276']!.groups.map((g) => g.label)).toContain('印度王朝');

    for (const noLogCiv of ['Danes', 'Saxons']) {
      const rec = civsShard.entities[noLogCiv]!;
      expect(rec.status).toBe('no-log');
      expect(rec.groups).toEqual([]);
      expect(rec.sourceUrl).toMatch(/^https:\/\/seicing\.com\/html\/aoe2\/2\/.+\.html$/u);
    }

    const jpTexts = civsShard.entities.Japanese!.groups.flatMap((g) => g.entries.map((e) => e.text));
    expect(jpTexts.some((t) => t.includes('11%/18/33%'))).toBe(true);

    const weiTexts = civsShard.entities.Wei!.groups.flatMap((g) => g.entries.map((e) => e.text));
    expect(weiTexts.some((t) => t.includes('115/130下调到125'))).toBe(true);
  });

  it('Issue 1678 发布边界审计、no-log 收敛、188329 校准与全局零占位零超前版本', () => {
    const boundary = report.releaseBoundary!;
    expect(boundary).toBeDefined();
    expect(boundary.baselinePatchBuild).toBe(188329);
    expect(boundary.patchBuildSource).toBe('data/sources/data_sources.json');

    const filteredKeys = boundary.filteredEntries.map((item) => `${item.entityType}/${item.recordKey}`).sort();
    expect(filteredKeys).toEqual(
      [
        'civs/Dravidians',
        'civs/Varangians',
        'civs/Varangians',
        'civs/Vikings',
        'units/印度剑客',
        'units/投石手',
        'units/狂战士',
        'units/蔷琵斥候',
        'units/蔷琵步兵',
        'units/首领',
        'buildings/598',
      ].sort(),
    );
    expect(boundary.filteredEntries).toHaveLength(11);
    expect(boundary.emptiedGroupsRemoved).toHaveLength(8);
    expect(boundary.noLogConverged).toEqual([
      { entityType: 'civs', recordKey: 'Varangians', sourceUrl: 'https://seicing.com/html/aoe2/2/瓦兰吉.html' },
      { entityType: 'units', recordKey: '首领', sourceUrl: 'https://seicing.com/html/aoe2/unit/首领.html' },
    ]);
    expect(boundary.calibrations).toHaveLength(5);
    for (const calibration of boundary.calibrations) {
      expect(calibration.correctedText.startsWith('188329版本补丁后，')).toBe(true);
      expect(calibration.fromVersion).toBe('185872');
      expect(calibration.toVersion).toBe('188329');
      expect(calibration.evidence).toContain('https://www.ageofempires.com/news/age-of-empires-ii-de-update-188329/');
      expect(calibration.evidence).toContain('data/patch-notes/188329.json');
      expect(calibration.evidence).toContain('docs/patch-notes/188329.md');
    }

    expect(civsShard.entities.Varangians!.status).toBe('no-log');
    expect(civsShard.entities.Varangians!.groups).toEqual([]);
    expect(unitsShard.pages['首领']!.status).toBe('no-log');
    expect(unitsShard.pages['首领']!.groups).toEqual([]);
    expect(unitsShard.idToPage['2708']).toBe('首领');
    expect(unitsShard.idToPage['2709']).toBe('首领');

    const calibratedExpectations: Array<[string, string]> = [
      ['骑象射手', '188329版本补丁后，骑象射手的成本从60食物80黄金调整为70食物80黄金'],
      ['骑象射手', '188329版本补丁后，骑象射手的生命值从230下调到220'],
      ['精锐骑象射手', '188329版本补丁后，骑象射手的成本从60食物80黄金调整为70食物80黄金'],
      ['精锐骑象射手', '188329版本补丁后，精锐骑象射手的生命值从280下调到270'],
      ['蔷琵斥候', '188329版本补丁后，蔷琵斥候对骑兵和骆驼兵的额外伤害从+1上调到+2'],
    ];
    for (const [pageKey, text] of calibratedExpectations) {
      const entries = unitsShard.pages[pageKey]!.groups.flatMap((group) => group.entries);
      expect(entries.some((entry) => entry.text === text && entry.versions.includes('188329'))).toBe(true);
    }

    const allEntries: TimelineEntry[] = [];
    let totalGroups = 0;
    const collectEntries = (records: Readonly<Record<string, TimelineRecord>>) => {
      for (const record of Object.values(records)) {
        for (const group of record.groups) {
          totalGroups += 1;
          allEntries.push(...group.entries);
        }
      }
    };
    collectEntries(civsShard.entities);
    collectEntries(unitsShard.pages);
    collectEntries(buildingsShard.entities);
    expect(allEntries).toHaveLength(3473);
    expect(totalGroups).toBe(1399);

    const placeholderRe = /待补充|待定|TBD|PUP|预览|测试服|未实装|敬请期待/;
    let hits188329 = 0;
    let hits185872 = 0;
    for (const entry of allEntries) {
      expect(placeholderRe.test(entry.text)).toBe(false);
      for (const version of entry.versions) {
        if (/^[0-9]{5,6}$/.test(version)) expect(Number(version)).toBeLessThanOrEqual(dataSources.patch.build);
      }
      if (entry.versions.includes('188329')) hits188329 += 1;
      if (entry.versions.includes('185872')) hits185872 += 1;
    }
    expect(hits188329).toBe(7);
    expect(hits185872).toBe(100);

    expect(report.summary.civs.totalEntries).toBe(1105);
    expect(report.summary.units.totalEntries).toBe(1888);
    expect(report.summary.buildings.totalEntries).toBe(480);
    expect(report.summary.civs.noLogPages).toBe(3);
    expect(report.summary.units.noLogPages).toBe(16);
    expect(report.summary.buildings.noLogPages).toBe(0);

    const original141935 = '141935版本更新后，印度剑客攻击力从8/10上调到9/11，移动速度从1.05上调到1.1';
    const dravEntries = civsShard.entities.Dravidians!.groups.flatMap((group) => group.entries);
    const urumiEntries = unitsShard.pages['印度剑客']!.groups.flatMap((group) => group.entries);
    expect(dravEntries.some((entry) => entry.text === original141935)).toBe(true);
    expect(urumiEntries.some((entry) => entry.text === original141935)).toBe(true);

    const scoutRel14 = unitsShard.pages['蔷琵斥候']!.groups.find((group) => group.release === 14);
    expect(scoutRel14).toBeDefined();
    expect(scoutRel14!.entries).toHaveLength(1);
    expect(scoutRel14!.entries[0]!.text.endsWith('188329版本补丁后，蔷琵斥候对骑兵和骆驼兵的额外伤害从+1上调到+2')).toBe(true);
  });

  it('全量 3,473 条 impact 合法、零审计字段泄漏且离线报告校验和精确成立', () => {
    const tally = (records: Readonly<Record<string, TimelineRecord>>): ImpactDistribution => {
      const counts: ImpactDistribution = { total: 0, buff: 0, nerf: 0, rework: 0, other: 0 };
      for (const record of Object.values(records)) {
        for (const group of record.groups) {
          for (const entry of group.entries) {
            expect(isTimelineImpact(entry.impact)).toBe(true);
            expect(Object.keys(entry).sort()).toEqual(['impact', 'text', 'versions']);
            counts.total += 1;
            counts[entry.impact] += 1;
          }
        }
      }
      return counts;
    };

    const civsDist = tally(civsShard.entities);
    const unitsDist = tally(unitsShard.pages);
    const buildingsDist = tally(buildingsShard.entities);
    const totalDist: ImpactDistribution = {
      total: civsDist.total + unitsDist.total + buildingsDist.total,
      buff: civsDist.buff + unitsDist.buff + buildingsDist.buff,
      nerf: civsDist.nerf + unitsDist.nerf + buildingsDist.nerf,
      rework: civsDist.rework + unitsDist.rework + buildingsDist.rework,
      other: civsDist.other + unitsDist.other + buildingsDist.other,
    };

    expect(civsDist.total).toBe(1105);
    expect(unitsDist.total).toBe(1888);
    expect(buildingsDist.total).toBe(480);
    expect(totalDist.total).toBe(3473);

    const sc = report.semanticClassification;
    expect(sc.impacts).toEqual([...TIMELINE_IMPACTS]);
    expect(sc.distribution.civs).toEqual(civsDist);
    expect(sc.distribution.units).toEqual(unitsDist);
    expect(sc.distribution.buildings).toEqual(buildingsDist);
    expect(sc.distribution.total).toEqual(totalDist);

    const layerTotal =
      sc.sourceBreakdown.override.count + sc.sourceBreakdown.rule.count + sc.sourceBreakdown.fallback_rework.count + sc.sourceBreakdown.fallback_other.count;
    expect(layerTotal).toBe(3473);
    expect(sc.crossEntityConsistency.undeclaredConflicts).toBe(0);
    expect(sc.overridesApplied).toHaveLength(sc.sourceBreakdown.override.count);
    for (const ov of sc.overridesApplied) {
      expect(isTimelineImpact(ov.impact)).toBe(true);
      expect(ov.reason.trim().length).toBeGreaterThan(0);
    }
    const ruleTraceSum = sc.ruleTrace.reduce((acc, item) => acc + item.count, 0);
    expect(ruleTraceSum).toBe(3473);
  });

  it('总 gzip 体积严控在 150 KiB 以内、报告哈希精确一致且零外部耦合', () => {
    const totalGzip = gzipSync(civsRaw, { level: 9 }).length + gzipSync(unitsRaw, { level: 9 }).length + gzipSync(buildingsRaw, { level: 9 }).length;
    expect(totalGzip).toBeLessThanOrEqual(MAX_TOTAL_GZIP_BYTES);

    expect(report.shardSizes.civs.rawBytes).toBe(civsRaw.length);
    expect(report.shardSizes.civs.sha256).toBe(sha256(civsRaw));
    expect(report.shardSizes.units.rawBytes).toBe(unitsRaw.length);
    expect(report.shardSizes.units.sha256).toBe(sha256(unitsRaw));
    expect(report.shardSizes.buildings.rawBytes).toBe(buildingsRaw.length);
    expect(report.shardSizes.buildings.sha256).toBe(sha256(buildingsRaw));
    expect(report.shardSizes.totalRawBytes).toBe(civsRaw.length + unitsRaw.length + buildingsRaw.length);
    expect(report.shardSizes.maxTotalGzipBytes).toBe(MAX_TOTAL_GZIP_BYTES);
    expect(report.shardSizes.totalGzipBytes).toBe(report.shardSizes.civs.gzipBytes + report.shardSizes.units.gzipBytes + report.shardSizes.buildings.gzipBytes);
    expect(report.shardSizes.totalGzipBytes).toBeLessThanOrEqual(MAX_TOTAL_GZIP_BYTES);

    expect(report.summary.civs.indexPageCount).toBe(56);
    expect(report.summary.civs.indexPageCount).toBe(report.summary.civs.mappedUniquePageCount + report.summary.civs.excludedUnlistedCount);
    expect(report.summary.units.indexPageCount).toBe(174);
    expect(report.summary.units.indexPageCount).toBe(report.summary.units.mappedUniquePageCount + report.summary.units.excludedUnlistedCount);
    expect(report.summary.units.oneToOnePages).toBe(107);
    expect(report.summary.units.manyToOnePages).toBe(66);
    expect(report.summary.buildings.indexPageCount).toBe(38);
    expect(report.summary.buildings.indexPageCount).toBe(report.summary.buildings.mappedUniquePageCount + report.summary.buildings.excludedUnlistedCount);
    expect(report.excludedUnlistedPages.map((p) => p.url)).toEqual(['https://seicing.com/html/aoe2/unit/索洛托勇士.html']);

    const dataSourcesRaw = readFileSync('data/sources/data_sources.json', 'utf8');
    expect(dataSourcesRaw).not.toMatch(/seicing|entity_timelines|timelines/iu);

    const dataFamilies = readJson<{ families: Array<{ file: string; pin?: string; inputs?: string[] }> }>('data/sources/data-families.json');
    const timelineFamilies = dataFamilies.families.filter((f) => f.file.startsWith('data/content/timelines/'));
    const timelineShardFamilies = timelineFamilies.filter((f) => f.file !== 'data/content/timelines/versions.json');
    const timelineVersionFamilies = timelineFamilies.filter((f) => f.file === 'data/content/timelines/versions.json');
    expect(timelineShardFamilies).toHaveLength(3);
    expect(timelineVersionFamilies).toHaveLength(1);
    expect(timelineVersionFamilies[0]?.pin).toBe('manual');
    for (const family of timelineShardFamilies) {
      expect(JSON.stringify(family.inputs ?? [])).not.toContain(LEGACY_HISTORY_DIR);
    }
  });
});
