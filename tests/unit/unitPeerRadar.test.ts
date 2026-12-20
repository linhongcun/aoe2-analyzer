import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import { baseStats } from '../../src/domain/simulator';
import type { Unit } from '../../src/domain/types';
import { buildUnitCorePreview, resolveUnitCoreFullTechIds } from '../../src/domain/unitCorePreview';
import { buildUnitTargetTransition, resolveUnitCoreRouteState } from '../../src/domain/unitCoreTransition';
import { withUnitTab } from '../../src/domain/unitDetailView';
import { resolveUnitOrForm } from '../../src/domain/unitForm';
import { buildPeerDuelSpec, resolveDefaultPeerPkCandidate, resolveUnitPeers } from '../../src/domain/unitPeers';
import { buildPeerRadarReference, evaluatePeerThreshold, PEER_ALL_AXIS_ORDER, type PeerRadarReferenceModel } from '../../src/domain/unitPeerRadar';
import { buildPeerPortraitViewModel, buildRingRadarSegments, formatPeerPctText } from '../../src/domain/unitPeerRadarView';
import { computeUnitSustainedPreview } from '../../src/domain/unitSustainedPreview';
import {
  advanceUnitSimReturnState,
  createUnitSimReturnState,
  omitSimReturnProvenance,
  readUnitSimReturnSource,
} from '../../src/features/units/unitSimReturnProvenance';
import { SIM_CTX, TREES } from './helpers/coreContext';

const entryById = (id: number) => {
  const found = resolveUnitOrForm(CORE.units, CORE.unitById, id);
  if (!found) throw new Error(`missing unit ${id}`);
  return found;
};

const allEntries: { id: number; unit: Unit; owner: Unit; isSubform: boolean }[] = (() => {
  const seen = new Set<number>();
  const out: { id: number; unit: Unit; owner: Unit; isSubform: boolean }[] = [];
  for (const u of CORE.units) {
    if (!seen.has(u.id)) {
      seen.add(u.id);
      out.push({ id: u.id, unit: u, owner: u, isSubform: false });
    }
    if (u.form && !seen.has(u.form.id)) {
      const r = resolveUnitOrForm(CORE.units, CORE.unitById, u.form.id)!;
      seen.add(u.form.id);
      out.push({ id: u.form.id, unit: r.unit, owner: r.owner, isSubform: true });
    }
  }
  return out;
})();

const makePortraitVm = (id: number, civ: string | null, mode: 'base' | 'full-tech' = 'base', statsOverride?: ReturnType<typeof baseStats>, refOverride?: PeerRadarReferenceModel) => {
  const { unit, owner } = entryById(id);
  const peer = resolveUnitPeers(unit, CORE.units, { unitById: CORE.unitById, fam: CORE.fam });
  const ref = refOverride ?? buildPeerRadarReference(peer, SIM_CTX);
  const preview = mode === 'full-tech' && civ ? buildUnitCorePreview({ ctx: SIM_CTX, unit, owner, civ, mode: 'full-tech' }) : null;
  const vm = buildPeerPortraitViewModel({
    unit,
    baseStats: statsOverride ?? preview?.baseStats ?? baseStats(unit),
    preview,
    mode,
    civZh: civ,
    activeAge: mode === 'full-tech' ? 4 : unit.age,
    selectedTechCount: preview?.selectedTechIds.length ?? 0,
    reference: ref,
    referenceState: peer ? 'ready' : 'no-table',
  });
  return { peer, ref, preview, vm };
};

describe('同类雷达全库 253 入口聚合与标杆复算', () => {
  it('全库 253 入口去重分布与 2,024 项轴状态精确守恒', () => {
    expect(allEntries).toHaveLength(253);
    let pre4 = 0, pre3 = 0, pre0 = 0, post4 = 0, post3 = 0, post0 = 0;
    let ready = 0, insuff = 0, noTable = 0, signed = 0, allZero = 0, tiedPeak = 0, curMissing = 0, lowPlot = 0, exceeds = 0;
    for (const entry of allEntries) {
      const { peer, ref, vm } = makePortraitVm(entry.id, entry.owner.civs[0]!, 'full-tech');
      if (!peer) {
        pre0 += 1;
        post0 += 1;
      } else {
        if (peer.columns.length === 4) pre4 += 1;
        else if (peer.columns.length === 3) pre3 += 1;
        if (ref.keptSubjectCount === 4) post4 += 1;
        else if (ref.keptSubjectCount === 3) post3 += 1;
      }
      if (vm.geometry && !vm.geometry.canRenderPolygon) lowPlot += 1;
      for (const key of PEER_ALL_AXIS_ORDER) {
        const agg = ref.axes[key];
        const cell = vm.cells.find((c) => c.key === key)!;
        if (agg.status === 'no-table') noTable += 1;
        else if (agg.status === 'insufficient-sample') insuff += 1;
        else {
          ready += 1;
          if (agg.status === 'signed-only') signed += 1;
          if (agg.status === 'all-zero') allZero += 1;
          if (agg.peakHolders.length > 1) tiedPeak += 1;
          if (cell.currentValue === null) curMissing += 1;
          if (cell.exceedsPeak) exceeds += 1;
        }
      }
    }
    expect([pre4, pre3, pre0, post4, post3, post0]).toEqual([226, 21, 6, 214, 33, 6]);
    expect([ready + insuff + noTable, ready, insuff, noTable]).toEqual([2024, 1966, 10, 48]);
    expect([signed, allZero, tiedPeak, curMissing, lowPlot, exceeds]).toEqual([7, 118, 521, 1, 0, 0]);
  });

  it.each([
    [38, 'Franks', [38, 283, 1944, 1234], 4, 84, 8, 5.545654, 6, '+8.19%'],
    [1759, 'Bengalis', [1759, 39, 873], 3, 35, 7, 4.949821, 5, '+1.01%'],
    [1738, 'Bengalis', [1738, 38, 1944], 3, 45, 8, 5.590786, 5, '\u221210.57%'],
    [1740, 'Bengalis', [1740, 569, 1946], 3, 14, 7, 6.711111, 7, '+4.30%'],
    [1761, 'Bengalis', [1761, 474, 875], 3, 31, 7, 5.666667, 7, '+23.53%'],
    [531, 'Franks', [531, 567, 1015, 1743], 4, 42, 8, 677 / 156, 4, '\u22127.83%'],
  ] as const)('标杆穿刺护甲复算 u%i (%s)', (id, civ, keptIds, n, k, u, m, x, pct) => {
    const { ref, vm } = makePortraitVm(id, civ, 'full-tech');
    expect(ref.dedupColumns.filter((d) => d.included).map((d) => d.column.id)).toEqual([...keptIds]);
    expect([ref.axes.pa.subjectCount, ref.axes.pa.comboCount, ref.axes.pa.peak]).toEqual([n, k, u]);
    expect(ref.axes.pa.mean!).toBeCloseTo(m, 5);
    const cell = vm.cells.find((c) => c.key === 'pa')!;
    expect([cell.currentValue, cell.pctFromMeanText, cell.thresholdFlag]).toEqual([x, pct, 'normal']);
  });

  it('精锐掷斧兵真零图心、法兰克城堡锻造 +0.56、战车四形态与保加利亚别名去重', () => {
    const { ref: ref531, vm: base531 } = makePortraitVm(531, '法兰克', 'base');
    expect(Math.abs(ref531.axes.pa.mean! - 677 / 156)).toBeLessThan(1e-12);
    expect(ref531.axes.pa.peakHolders.map((h) => `${h.unitId}@${h.civ}`)).toEqual(['567@Malians']);
    const paBase = base531.cells.find((c) => c.key === 'pa')!;
    expect([paBase.currentValue, paBase.currentRatio, paBase.diffFromMeanText, paBase.pctFromMeanText, paBase.thresholdFlag]).toEqual([0, 0, null, null, 'none']);
    expect(base531.isComparable).toBe(false);
    expect(base531.geometry!.points.find((p) => p.key === 'pa')).toMatchObject({ isZero: true, currentPoint: [120, 112] });

    const knight = entryById(38);
    const forging = buildUnitCorePreview({ ctx: SIM_CTX, unit: knight.unit, owner: knight.owner, civ: 'Franks', mode: 'custom', requestedAge: 3, selectedTechIds: [67] });
    expect([forging.dps.valueText, forging.dps.delta?.delta, forging.dps.delta?.deltaText, forging.dps.delta?.parts[0]?.source]).toEqual(['6.11', 0.56, '+0.56', 'tech']);

    for (const [id, dps, opp] of [[1759, '5.40', 39], [1738, '8.40', 38], [1740, '9.60', 569], [1761, '6.00', 474]] as const) {
      const { peer, preview } = makePortraitVm(id, 'Bengalis', 'full-tech');
      expect(preview!.dps.valueText).toBe(dps);
      const candidates = peer!.columns.slice(1).filter((col) => buildPeerDuelSpec(peer!.columns[0]!, col, CORE.unitById, 'Bengalis'));
      expect(resolveDefaultPeerPkCandidate(candidates, peer!.isMultiform)?.id).toBe(opp);
    }
    const { ref: konnikRef } = makePortraitVm(1254, null, 'base');
    expect(konnikRef.dedupColumns.filter((c) => !c.included).map((c) => c.column.id)).toEqual([1252]);
  });
});

describe('六轴环形分段、阈值精度与路由状态清洗', () => {
  it('环形连通 5->0、孤立单顶点、双线不对称、阈值临界与极端边界', () => {
    for (const id of [1258, 422, 548, 1744, 1746]) {
      const g = makePortraitVm(id, null, 'base').vm.geometry!;
      expect([g.plottableAxisCount, g.canRenderPolygon, g.currentFillable, g.meanSegments[0]!.axisIndices, g.meanSegments[0]!.closed]).toEqual([5, true, false, [3, 4, 5, 0, 1], false]);
    }
    for (const id of [440, 1263]) {
      const g = makePortraitVm(id, null, 'base').vm.geometry!;
      expect([g.plottableAxisCount, g.meanSegments[0]!.axisIndices, g.points[1]!.key, Boolean(g.points[1]!.meanPoint)]).toEqual([4, [3, 4, 5], 'hp', true]);
    }
    const g528 = makePortraitVm(528, null, 'base').vm.geometry!;
    expect([g528.plottableAxisCount, g528.meanSegments[0]!.closed, g528.currentSegments[0]!.axisIndices, g528.currentFillable]).toEqual([6, true, [1, 2, 3, 4, 5], false]);

    expect([
      evaluatePeerThreshold(125, 100, false, true), evaluatePeerThreshold(80, 100, false, true),
      evaluatePeerThreshold(124.999, 100, false, true), evaluatePeerThreshold(80.001, 100, false, true),
      evaluatePeerThreshold(125, 100, true, true), evaluatePeerThreshold(125, 100, false, false),
    ]).toEqual(['high', 'low', 'normal', 'normal', 'none', 'none']);
    expect([
      formatPeerPctText(124.999, 100, 'normal'), formatPeerPctText(80.001, 100, 'normal'),
      formatPeerPctText(133.3333, 100, 'none'), formatPeerPctText(100.001, 100, 'normal'),
      formatPeerPctText(99.999, 100, 'normal'), formatPeerPctText(100, 100, 'normal'),
    ]).toEqual(['<+25.00%', '>\u221220.00%', '+33.33%', '<+0.01%', '>\u22120.01%', '0%']);

    const { ref } = makePortraitVm(38, null, 'base');
    const lowRef: PeerRadarReferenceModel = {
      ...ref,
      axes: {
        ...ref.axes,
        dps: { ...ref.axes.dps, status: 'insufficient-sample', subjectCount: 2, peak: null, mean: null },
        hp: { ...ref.axes.hp, status: 'insufficient-sample', subjectCount: 2, peak: null, mean: null },
        ma: { ...ref.axes.ma, status: 'signed-only' },
        pa: { ...ref.axes.pa, status: 'all-zero', peak: 0, mean: 0 },
      },
    };
    expect(makePortraitVm(38, null, 'base', undefined, lowRef).vm.geometry).toMatchObject({ plottableAxisCount: 2, canRenderPolygon: false });
    const overBaseVm = makePortraitVm(38, 'Franks', 'base', { ...baseStats(entryById(38).unit), hp: 500, spd: 1e-4 }).vm;
    expect(overBaseVm.isComparable).toBe(false);
    expect(overBaseVm.cells.find((c) => c.key === 'hp')).toMatchObject({ exceedsPeak: false, currentRatio: 1, thresholdFlag: 'none', diffFromMeanText: null, pctFromMeanText: null });
    expect(overBaseVm.cells.find((c) => c.key === 'spd')!.currentRatio!).toBeLessThan(0.001);
    const overFullEntry = entryById(38);
    const overFullPreview = buildUnitCorePreview({ ctx: SIM_CTX, unit: overFullEntry.unit, owner: overFullEntry.owner, civ: 'Franks', mode: 'full-tech' });
    const overFullVm = buildPeerPortraitViewModel({
      unit: overFullEntry.unit,
      baseStats: overFullPreview.baseStats,
      preview: { ...overFullPreview, simStats: { ...overFullPreview.simStats, hp: 500 } },
      mode: 'full-tech',
      civZh: '法兰克',
      activeAge: 4,
      selectedTechCount: overFullPreview.selectedTechIds.length,
      reference: ref,
      referenceState: 'ready',
    });
    expect(overFullVm.isComparable).toBe(true);
    expect(overFullVm.cells.find((c) => c.key === 'hp')).toMatchObject({ exceedsPeak: true, currentRatio: 1, thresholdFlag: 'high' });
    expect([buildRingRadarSegments([]), buildRingRadarSegments([[1, 1], null, [2, 2], null, null, null])]).toEqual([[], []]);
  });

  it('空满科技集 preset=full、provenance 往返、非法文明/过期科技 fail-closed 与持续生产预览', () => {
    const ram = entryById(548);
    expect(resolveUnitCoreFullTechIds(SIM_CTX, ram.unit, ram.owner, 'Armenians')).toEqual([]);
    const baseRoute = (id: number, pathname: string, search = '') => {
      const e = entryById(id);
      return resolveUnitCoreRouteState({ pathname, search, unit: e.unit, owner: e.owner, isSubform: false, simCtx: SIM_CTX, treesReady: true, techById: CORE.techById });
    };
    expect(baseRoute(548, '/unit/548/Armenians/4/', '?preset=full')).toMatchObject({ mode: 'full-tech', needsCanonicalReplace: false });
    expect(baseRoute(548, '/unit/548/Armenians/4/', '')).toMatchObject({ mode: 'civ-bonus', needsCanonicalReplace: false });
    expect(withUnitTab('?preset=full', 'sim')).toBe('?tab=sim');

    const src = { pathname: '/unit/548/Armenians/4/', search: '?preset=full', hash: '' };
    const dst = { pathname: '/unit/548/Armenians/4/', search: '?tab=sim', hash: '' };
    const simState = createUnitSimReturnState(src, dst, 548, ram.owner.civs, 'Armenians', { fromUnitsCatalog: { scrollY: 420 } });
    expect(readUnitSimReturnSource(simState, dst, 548, ram.owner.civs, 'Armenians')).toEqual(src);
    expect(advanceUnitSimReturnState(simState, dst, { pathname: '/unit/548/Franks/4/', search: '?tab=sim', hash: '' }, 548, ram.owner.civs, 'Franks')).toEqual({ fromUnitsCatalog: { scrollY: 420 } });
    expect(omitSimReturnProvenance({ unitSimReturnProvenance: { version: 1 } })).toBeUndefined();

    expect(baseRoute(38, '/unit/38/UnknownCiv/4/67')).toMatchObject({ effectiveCiv: null, mode: 'base', canonicalTarget: { pathname: '/unit/38', search: '' } });
    expect(baseRoute(38, '/unit/38/UnknownCiv/4/67', '?civ=Franks')).toMatchObject({ effectiveCiv: 'Franks', canonicalTarget: { pathname: '/unit/38', search: '?civ=Franks' } });
    expect(baseRoute(531, '/unit/531/Foo/4/', '?civ=Aztecs')).toMatchObject({ cannotTrain: true, invalidCivEn: 'Aztecs', canonicalTarget: { pathname: '/unit/531', search: '?civ=Aztecs' } });
    expect(baseRoute(531, '/unit/531', '?civ=NotACiv&from=units')).toMatchObject({ mode: 'base', canonicalTarget: { pathname: '/unit/531', search: '?from=units' } });
    expect(baseRoute(38, '/unit/38/Franks/3/67,75', '?from=units')).toMatchObject({ activeSelIds: [67], removedTechNames: ['鼓风炉'], canonicalTarget: { pathname: '/unit/38/Franks/3/67', search: '?from=units' } });

    const paladin = entryById(569);
    expect(buildUnitTargetTransition({
      loc: { pathname: '/unit/283/Persians/4/', search: '?from=units' }, simCtx: SIM_CTX, currentMode: 'full-tech', currentCiv: 'Persians',
      currentAge: 4, currentSelIds: [], targetUnit: paladin.unit, targetOwner: paladin.owner, techById: CORE.techById,
    })).toMatchObject({ pathname: '/unit/569', search: '?from=units', notice: expect.stringContaining('波斯无法训练游侠') });

    const sustained = computeUnitSustainedPreview({ u: entryById(38).unit, core: CORE, trees: TREES, context: { en: 'Franks', zh: '法兰克' }, canTrain: true, isAlternateForm: false, routeAge: 4 });
    expect(sustained).toMatchObject({ kind: 'ready', total: 14, productionHref: '/production?civ=Franks&age=4&walk=3&farm=1&techs=&rows=38%3A101%3A1', trainTotalHref: '/production?mode=train-total&civ=Franks&age=4&units=38%3A' });
  });
});
