import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { validateDocument } from '../../scripts/content-schema.mjs';
// @ts-expect-error build plugin mjs helper without .d.ts
import { buildCompactMapModelsIndex } from '../../scripts/vite-data-slices.mjs';
import { MAP_MODELS_DATA, getMapPhysicalModel, parseMapModelsData } from '../../src/data/mapModels';
import {
  formatBfStatsLineZh,
  formatBfTierLabelZh,
  formatMapSampleSourceZh,
  formatRevealBreakdownZh,
  resolveMapCalibrationSummary,
} from '../../src/domain/mapCalibrationSummary';
import type { MapPhysicalModel } from '../../src/domain/mapModelTypes';
import { resolveSandboxMapCapability, resolveSandboxWaterEvidence } from '../../src/domain/sandboxMapCapability';
import { makeBf1v1Fixture } from './helpers/maps';

type MutableObj = Record<string, unknown>;

function cloneBfDoc(override?: (m: MutableObj) => void) {
  const doc = structuredClone(MAP_MODELS_DATA) as unknown as { meta: unknown; maps: MutableObj[] };
  const bf = doc.maps.find((m) => m.mapId === 'black-forest' && m.matchSize === '1v1')!;
  if (override) override(bf);
  return { doc, bf };
}

function makeMatrixModel(opts: {
  n: number;
  cal: boolean;
  normal: number;
  explored: number;
  leaderboards?: string[];
  pond?: { count: number; total: number; ratio: number } | null;
  omitReveal?: boolean;
}): MapPhysicalModel {
  const m = makeBf1v1Fixture(opts.n === 0 ? 'stateC' : opts.cal ? 'stateA' : 'stateB') as unknown as MutableObj;
  if (opts.n === 0) return m as unknown as MapPhysicalModel;
  const setSamples = (metric: MutableObj | undefined) => {
    if (!metric || metric.status !== 'known' || !metric.samples) return;
    const samples = metric.samples as MutableObj;
    samples.sampleMatchCount = opts.n;
    samples.isMultiSeedCalibrated = opts.cal;
    if (opts.leaderboards !== undefined) {
      samples.manifestSummary = { build: 188329, leaderboardSources: opts.leaderboards };
    }
    if (!opts.cal && metric.provenance) {
      const prov = metric.provenance as MutableObj;
      prov.kind = 'modeled_estimate';
      prov.assumptions = ['未满校准门槛夹具'];
    }
  };
  for (const r of (m.spatialRoutes as MutableObj[] | undefined) ?? []) setSamples(r.metric as MutableObj);
  for (const d of Object.values(m.distances as Record<string, MutableObj>)) setSamples(d);
  if (m.chokepointProfile) {
    const cp = m.chokepointProfile as MutableObj;
    cp.sampleMatchCount = opts.n;
    cp.isMultiSeedCalibrated = opts.cal;
    if (opts.omitReveal) delete cp.revealMapBreakdown;
    else cp.revealMapBreakdown = { normalMatchCount: opts.normal, exploredMatchCount: opts.explored };
    if (opts.pond === null) delete cp.homePondPresenceRatio;
    else if (opts.pond !== undefined) cp.homePondPresenceRatio = opts.pond;
  }
  if (m.goldExposureStats) {
    const ge = m.goldExposureStats as MutableObj;
    ge.sampleMatchCount = opts.n;
    ge.isMultiSeedCalibrated = opts.cal;
  }
  if (m.elevationProfile) {
    const el = m.elevationProfile as MutableObj;
    el.sampleMatchCount = opts.n;
    el.isMultiSeedCalibrated = opts.cal;
  }
  return m as unknown as MapPhysicalModel;
}

describe('黑森林 1v1 多状态校准、混合生态分支、轻索引 w 与家池矩阵（issue 2629）', () => {
  it('覆盖 0 / 1 / 29 / 30(标志关) / 31 / 32+ 全常规、视野缺项/失配、来源缺失/混杂矩阵', () => {
    const m0 = makeMatrixModel({ n: 0, cal: false, normal: 0, explored: 0 });
    expect(resolveSandboxMapCapability('black-forest', '1v1', { modelOverride: m0 })).toMatchObject({ kind: 'reference_only', canSolveDirectly: false, supportsTierChoice: false });

    for (const n of [1, 29]) {
      const m = makeMatrixModel({ n, cal: false, normal: n, explored: 0, leaderboards: ['unranked'] });
      const cal = resolveMapCalibrationSummary(m);
      expect([cal.state, cal.evidenceIntegrity, cal.canUseMultiSeedTiers]).toEqual(['small_sample', 'unranked_standard_2p', false]);
      expect(formatMapSampleSourceZh(cal)).toBe(`${n} 局 DE 188329 非排位标准 2 人局录像`);
      expect(formatRevealBreakdownZh(cal)).toBe(`常规视野 ${n} 局\u3000探索视野 0 局`);
      expect(formatBfTierLabelZh('max', cal.canUseMultiSeedTiers)).toBe('样本中位');
      expect(resolveSandboxMapCapability('black-forest', '1v1', { modelOverride: m })).toMatchObject({ kind: 'forest_choke_trial', supportsTierChoice: false });
    }

    const m30Off = makeMatrixModel({ n: 30, cal: false, normal: 20, explored: 10, leaderboards: ['unranked'] });
    const cal30Off = resolveMapCalibrationSummary(m30Off);
    expect([cal30Off.isFlagOffWithEnoughSamples, cal30Off.canUseMultiSeedTiers]).toEqual([true, false]);

    for (const n of [31, 32]) {
      const m = makeMatrixModel({ n, cal: true, normal: n, explored: 0, leaderboards: ['unranked'] });
      const cal = resolveMapCalibrationSummary(m);
      expect([cal.state, cal.evidenceIntegrity, cal.canUseMultiSeedTiers]).toEqual(['calibrated', 'unranked_standard_2p', true]);
      expect(resolveSandboxMapCapability('black-forest', '1v1', { modelOverride: m })).toMatchObject({ kind: 'forest_choke_trial', supportsTierChoice: true });
    }

    for (const m of [
      makeMatrixModel({ n: 32, cal: true, normal: 20, explored: 10, omitReveal: true }),
      makeMatrixModel({ n: 32, cal: true, normal: 20, explored: 10 }),
      makeMatrixModel({ n: 32, cal: true, normal: 26, explored: 6, leaderboards: [] }),
      makeMatrixModel({ n: 32, cal: true, normal: 26, explored: 6, leaderboards: ['rm_1v1', 'unranked'] }),
    ]) {
      const cal = resolveMapCalibrationSummary(m);
      expect(cal.evidenceIntegrity).toBe('unverified');
      expect(cal.canUseMultiSeedTiers).toBe(false);
    }
  });

  it('家池 4 态（正 / 零 / 缺 / 比例冲突）与统计文案 formatter', () => {
    const pos = makeMatrixModel({ n: 32, cal: true, normal: 26, explored: 6, pond: { count: 32, total: 64, ratio: 0.5 } });
    const zero = makeMatrixModel({ n: 32, cal: true, normal: 26, explored: 6, pond: { count: 0, total: 64, ratio: 0 } });
    const missing = makeMatrixModel({ n: 32, cal: true, normal: 26, explored: 6, pond: null });
    const conflict = makeMatrixModel({ n: 32, cal: true, normal: 26, explored: 6, pond: { count: 32, total: 64, ratio: 0.9 } });

    expect(resolveSandboxWaterEvidence(pos)).toEqual({ kind: 'assumed_available' });
    expect(resolveSandboxWaterEvidence(zero)).toMatchObject({ kind: 'unverified_in_sample', observedCount: 0, totalSpawns: 64 });
    expect(resolveSandboxWaterEvidence(missing)).toMatchObject({ kind: 'unverified_in_sample', observedCount: null, totalSpawns: null });
    expect(resolveSandboxWaterEvidence(conflict)).toMatchObject({ kind: 'unverified_in_sample', observedCount: null, totalSpawns: null });

    expect(formatBfStatsLineZh(missing.chokepointProfile, 'typical')).toContain('家池出现率 未确认');
    expect(formatBfStatsLineZh(conflict.chokepointProfile, 'typical')).toContain('家池出现率 未确认');
    expect(formatBfStatsLineZh(zero.chokepointProfile, 'typical')).toContain('0.0%（0/64）');
  });

  it('混合分支：鹿距 <30 局保留 modeled_estimate 与 min/p50/max（区分 P10），强开校准或 sideChokeWidthTiles=null 拒收', () => {
    const { doc, bf } = cloneBfDoc((m) => {
      (m.distances as MutableObj).siteDeerFromTcTiles = {
        status: 'known',
        range: { min: 14.5, typical: 16.0, max: 19.0 },
        unit: 'tiles',
        fromZh: '己方城镇中心边缘',
        toZh: '鹿群生态分支中心',
        measurementBasis: 'straight_line_lower_bound',
        samples: {
          version: 'DE Update 188329', matchIds: [], manifestMapId: 'black-forest', sampleMatchCount: 17, observedCount: 34,
          isMultiSeedCalibrated: false, directions: [],
          quantiles: { min: 14.5, p10: 14.9, p50: 16.0, p90: 18.2, max: 19.0 },
          manifestSummary: { build: 188329, leaderboardSources: ['unranked'] },
        },
        provenance: { kind: 'modeled_estimate', version: 'DE Update 188329', sourceRef: 'bf N=17', unit: 'tiles', conditions: '鹿分支', summary: '鹿分支', assumptions: ['未满 30 局按最小/中位/最大呈现。'] },
        walkableCompanion: {
          range: { min: 16.0, typical: 17.07, max: 20.11 },
          quantiles: { min: 16.0, p10: 16.14, p50: 17.07, p90: 19.4, max: 20.11 },
          algorithm: 'weighted_8dir_no_squeeze',
          detourRatio: { min: 1.02, p10: 1.04, p50: 1.07, p90: 1.12, max: 1.18 },
          provenance: { kind: 'modeled_estimate', version: 'DE Update 188329', sourceRef: 'bf N=17', unit: 'tiles', conditions: '鹿分支', summary: '鹿分支', assumptions: ['未满 30 局按最小/中位/最大呈现。'] },
        },
      };
    });
    expect(validateDocument('data/game/mapModels.json', doc).valid).toBe(true);
    expect(() => parseMapModelsData(doc)).not.toThrow();
    const deer = (bf.distances as Record<string, MutableObj>).siteDeerFromTcTiles!;
    const wk = deer.walkableCompanion as { range: { min: number }; quantiles: { p10: number } };
    expect(wk.range.min).toBe(16.0);
    expect(wk.range.min).not.toBe(wk.quantiles.p10);

    const forcedCal = structuredClone(doc);
    const fd = (forcedCal.maps.find((m) => m.mapId === 'black-forest' && m.matchSize === '1v1')!.distances as Record<string, MutableObj>).siteDeerFromTcTiles!;
    (fd.samples as MutableObj).isMultiSeedCalibrated = true;
    expect(() => parseMapModelsData(forcedCal)).toThrow(/30/);

    const forcedKind = structuredClone(doc);
    const fk = (forcedKind.maps.find((m) => m.mapId === 'black-forest' && m.matchSize === '1v1')!.distances as Record<string, MutableObj>).siteDeerFromTcTiles!;
    (fk.provenance as MutableObj).kind = 'seed_measured';
    delete (fk.provenance as MutableObj).assumptions;
    expect(() => parseMapModelsData(forcedKind)).toThrow(/seed_measured/);

    const nullSide = structuredClone(doc);
    (nullSide.maps.find((m) => m.mapId === 'black-forest' && m.matchSize === '1v1')!.chokepointProfile as MutableObj).sideChokeWidthTiles = null;
    expect(validateDocument('data/game/mapModels.json', nullSide).valid).toBe(false);
  });

  it('R2 P2-1 轻索引 w 判据对齐：仅圣物保留 walkableCompanion 时 w 不得置 1，且与完整模型一致', () => {
    const tmpRoot = mkdtempSync(join(tmpdir(), 'bf-idx-relic-'));
    try {
      mkdirSync(join(tmpRoot, 'data/game'), { recursive: true });
      const raw = JSON.parse(readFileSync('data/game/mapModels.json', 'utf8')) as { meta: unknown; maps: MutableObj[] };
      const bf1 = raw.maps.find((m) => m.mapId === 'black-forest' && m.matchSize === '1v1')!;
      for (const r of (bf1.spatialRoutes as MutableObj[] | undefined) ?? []) {
        const met = r.metric as MutableObj;
        if (r.routeId === 'solo_to_enemy_choke' && met.status === 'known') delete met.walkableCompanion;
      }
      for (const d of Object.values(bf1.distances as Record<string, MutableObj>)) {
        if (d.status === 'known') delete d.walkableCompanion;
      }
      writeFileSync(join(tmpRoot, 'data/game/mapModels.json'), JSON.stringify(raw), 'utf8');
      const idx = buildCompactMapModelsIndex(tmpRoot) as { m: Record<string, unknown[]> };
      const bf1Tuple = (idx.m['black-forest']![6] as unknown[])[0] as unknown[];
      const extra = bf1Tuple[6] as { w?: number } | undefined;
      expect(extra?.w).toBeUndefined();
      expect(resolveMapCalibrationSummary(bf1 as unknown as MapPhysicalModel).hasVerifiedWalkableMedian).toBe(false);
      expect(resolveMapCalibrationSummary(getMapPhysicalModel('black-forest', '1v1')!).hasVerifiedWalkableMedian).toBe(true);
    } finally {
      rmSync(tmpRoot, { recursive: true, force: true });
    }
  });
});
