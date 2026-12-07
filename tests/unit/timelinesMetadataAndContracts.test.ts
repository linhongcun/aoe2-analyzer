/**
 * Consolidated build timeline model/followups/shareCard, entity timeline impacts,
 * DLC/introductions & mapping tables, projectile pass-through contract,
 * teaching compatibility & artifact/site info tests
 * (#45 / #190 / #195 / #486 / #818 / #837 / #1153 / #1876 / #1919).
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import effectsRaw from '../../data/game/effects.json';
import { validateDocument } from '../../scripts/content-schema.mjs';
// @ts-expect-error 纯 JS 产物脚本
import { createArtifactManifest } from '../../scripts/site-artifact.mjs';
import { buildOrders } from '../../src/data/buildOrders';
import { CORE } from '../../src/data/core';
import { ECO } from '../../src/data/eco';
import { TIMELINE_IMPACTS, assertTimelineShard, type TimelineGroup } from '../../src/data/entityTimelines';
import { AUDITED_ECO_UNIT_IDS, TEACHING_COMPATIBILITY_188329 } from '../../src/data/teachingCompatibility188329';
import { availableUnitAge, displayUnitAge, EARLY_UNIT_AGES, trainingUnitAge } from '../../src/domain/availabilityAge';
import { simulateBuild, WALK, type Anomaly, type EcoData, type UpgradeData } from '../../src/domain/buildSim';
import { buildingType, EXPLICIT_OTHER_BUILDINGS, TYPE_BY_EN } from '../../src/domain/buildings';
import { DAT } from '../../src/domain/datEffects';
import { DLCS } from '../../src/domain/dlc';
import { mainAttackType } from '../../src/domain/duel';
import { modeledFullProjectiles } from '../../src/domain/duelFighter';
import { detectUnitUnmodeled } from '../../src/domain/duelUnmodeled';
import { buildingDlc, techDlc, techReleaseMatches, techUpdate, unitDlc } from '../../src/domain/introductions';
import {
  TIMELINE_IMPACT_ORDER,
  countTimelineImpacts,
  filterTimelineGroupsByImpact,
  orderTimelineGroups,
  splitDefaultTimelineGroups,
  versionSortScore,
} from '../../src/domain/timelineText';
import { buildShareCard, SHARE_SITE, shortBoName } from '../../src/features/builds/shareCard';
import { followupHint, stepEntities, villagerGroups } from '../../src/features/builds/timelineFollowups';
import {
  bottleneckLabel,
  buildView,
  parseQuery,
  pickReason,
  pickSummaryBottleneck,
  prereqDetail,
  rangeLabel,
  rangeText,
  rowSegments,
  rowTime,
  segLabel,
  summaryParts,
  summaryText,
} from '../../src/features/builds/timelineModel';
import { FEEDBACK_NOTE } from '../../src/shared/ui/SiteInfo';
import { DATA_SOURCES, versionLabel } from '../../src/shared/utils/dataInfo';
import { appVersion } from '../../src/shared/utils/feedback';

const ups = Object.fromEntries(CORE.units.filter((u) => u.up).map((u) => [u.id, u.up])) as UpgradeData;

describe('Build timeline model, followups & shareCard (#45 / #818)', () => {
  it('computes timeline views, anomaly segments, followups, query parsing & share card summaries', () => {
    const bo = buildOrders[0]!;
    const tl = simulateBuild(bo, 'Franks', ECO as unknown as EcoData, ups);
    const view = buildView(tl, (id) => CORE.unitById[Number(id)]?.zh ?? id);
    expect(Object.keys(view.rows).length).toBeGreaterThan(0);

    const anoms: Anomaly[] = [
      { type: 'resource_short', from: 10, to: 20, waitSec: 10, resource: 'food', reasonZh: '缺食物' },
      { type: 'idle_tc', from: 25, to: 30, waitSec: 5, reasonZh: 'TC 空转' },
    ];
    const picked = pickReason(anoms);
    expect(picked?.type).toBe('idle_tc');
    const segs = rowSegments(anoms);
    expect(segs.length).toBeGreaterThan(0);
    expect([
      segLabel(segs[0]!).length > 0,
      bottleneckLabel(anoms[0]!).length > 0,
      prereqDetail({ age: 3, need: 2, missing: ['铁匠铺'] }).includes('铁匠铺'),
      rowTime({ startAt: 10, researchAt: 15 }),
      (rangeText(60, { early: 5, late: 5 }) ?? '').length > 0,
      (rangeLabel(60, { early: 5, late: 5 }) ?? '').length > 0,
    ]).toEqual([true, true, true, 15, true, true]);
    const sumBn = pickSummaryBottleneck(view.bottlenecks);
    expect([summaryParts(sumBn, '封建').reason.length > 0, summaryText(sumBn, '封建').main.length > 0]).toEqual([true, true]);

    const parsed = parseQuery(new URLSearchParams(`bo=${bo.id}&civ=Franks`), buildOrders.map((b) => b.id), ['Franks']);
    expect([parsed.bo, parsed.civ]).toEqual([bo.id, 'Franks']);
    expect(villagerGroups(tl).length).toBeGreaterThan(0);
    expect(bo.steps.some((s) => stepEntities(s).length > 0)).toBe(true);
    expect(followupHint(tl.steps[0]!, false)).toContain('房子');

    const card = buildShareCard({
      view,
      target: view.ages[0],
      boId: bo.id,
      boNameZh: bo.name.zh,
      civEn: 'Franks',
      civZh: '法兰克',
      targetZh: '封建',
      dist: WALK.default,
      defaultDist: WALK.default,
      house: true,
      patchBuild: 188329,
      siteRoot: 'linhongcun.github.io/aoe2-analyzer/',
    });
    expect([SHARE_SITE.length > 0, shortBoName('21P 斥候（通用）'), card.url.includes(bo.id)]).toEqual([true, '21P 斥候', true]);
  });
});

describe('Entity timeline impacts, DLC introductions & catalog mappings (#190 / #195 / #837 / #1876)', () => {
  it('orders/filters entity timeline impact buckets, validates DLC/update introductions & age/building mappings', () => {
    expect(TIMELINE_IMPACTS).toEqual(TIMELINE_IMPACT_ORDER);
    const sampleGroups: TimelineGroup[] = [
      { release: 10, label: '旧版', entries: [{ versions: ['107882'], text: 'buff', impact: 'buff' }] },
      { release: 12, label: '新版', entries: [{ versions: ['188329'], text: 'nerf', impact: 'nerf' }] },
    ];
    const ordered = orderTimelineGroups(sampleGroups);
    expect(versionSortScore(['188329'])).toBeGreaterThan(versionSortScore(['107882']));
    expect(ordered[0]!.release).toBe(12);
    expect(countTimelineImpacts(ordered)).toMatchObject({ buff: 1, nerf: 1 });
    expect(filterTimelineGroupsByImpact(ordered, 'buff')).toHaveLength(1);
    expect(splitDefaultTimelineGroups(ordered).visibleGroups.length).toBeGreaterThan(0);
    expect(() => assertTimelineShard('buildings', { meta: { schemaVersion: 1, entityType: 'buildings', releases: [] }, entities: {} })).not.toThrow();

    // DLC introductions & mappings (#190 / #195 / #837)
    expect(DLCS.length).toBeGreaterThan(5);
    expect([
      unitDlc(CORE.unitById[569]!),
      buildingDlc(CORE.buildingById[1665]!),
      techDlc(CORE.techById[437]!),
      techUpdate(CORE.techById[437]!),
      techReleaseMatches(CORE.techById[437]!, '1'),
    ]).toEqual([0, 6, 1, undefined, true]);
    expect([
      EARLY_UNIT_AGES.Armenians?.[93] ?? displayUnitAge(93, 2, 'Armenians'),
      availableUnitAge('Armenians', 93, CORE.unitById[93]!.age, 1),
      trainingUnitAge('Armenians', 93, CORE.unitById[93]!.age),
      buildingType(CORE.buildingById[82]!.en),
      Object.keys(TYPE_BY_EN).length > 0,
      Object.keys(EXPLICIT_OTHER_BUILDINGS).length > 0,
      mainAttackType(CORE.unitById[569]!),
    ]).toEqual([1, 1, 1, 'military', true, true, '近战']);
  });
});

describe('Pass-through contract, teaching compatibility, site info & artifact manifest (#486 / #1153 / #1919)', () => {
  it('enforces effects schema + pass-through unit contract, teaching compatibility audit & site/artifact metadata', () => {
    expect(validateDocument('data/game/effects.json', effectsRaw).valid).toBe(true);
    const pt = DAT.projectilePassThrough ?? {};
    expect(Object.keys(pt).length).toBeGreaterThan(0);
    // Projectile pass-through & modeledFullProjectiles exact checks (250 Longship = 4, 2626 Hulk = 3, 4 Archer = 1)
    expect([modeledFullProjectiles(CORE.unitById[250]!), modeledFullProjectiles(CORE.unitById[2626]!), modeledFullProjectiles(CORE.unitById[4]!)]).toEqual([4, 3, 1]);
    expect(detectUnitUnmodeled({ unit: CORE.unitById[279]!, civ: 'Franks', age: 4, selectedTechs: [] }).length).toBeGreaterThan(0);
    expect(detectUnitUnmodeled({ unit: CORE.unitById[4]!, civ: 'Franks', age: 4, selectedTechs: [] })).toEqual([]);
    for (const u of CORE.units) {
      const modeled = modeledFullProjectiles(u);
      expect(Number.isInteger(modeled) && modeled >= 1, `unit=${u.id}`).toBe(true);
    }

    // Teaching compatibility & site/artifact info
    const artDir = mkdtempSync(join(tmpdir(), 'site-art-'));
    try {
      writeFileSync(join(artDir, 'index.html'), '<!doctype html><title>ok</title>');
      const manifest = createArtifactManifest({
        directory: artDir,
        commit: 'a'.repeat(40),
        tree: 'b'.repeat(40),
        version: 'v0.183.1',
        repository: 'linhongcun/aoe2-analyzer',
        runId: 12345,
        plan: { features: [] },
      });
      expect([manifest.schema, manifest.commit, Object.keys(manifest.files)]).toEqual([1, 'a'.repeat(40), ['index.html']]);
    } finally {
      rmSync(artDir, { recursive: true, force: true });
    }
    expect([
      AUDITED_ECO_UNIT_IDS.length > 0,
      TEACHING_COMPATIBILITY_188329.approvedPatch,
      Object.keys(DATA_SOURCES.sources ?? {}).length > 0,
      versionLabel(DATA_SOURCES).length > 0,
      /^v\d+\.\d+\.\d+/.test(appVersion()),
      FEEDBACK_NOTE.length > 0,
    ]).toEqual([true, 188329, true, true, true, true]);
  });
});
