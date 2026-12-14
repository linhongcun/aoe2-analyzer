/** 同类雷达全库 253 入口聚合、标杆对账、六轴环形分段、精度守恒与路由清洗领域单测。 */
import { beforeAll, describe, expect, it } from 'vitest';
import { loadCore, loadTrees, type Core } from '../../src/data';
import { baseStats, makeSimContext, type SimContext } from '../../src/domain/simulator';
import type { Trees, Unit } from '../../src/domain/types';
import { buildUnitCorePreview, resolveUnitCoreFullTechIds } from '../../src/domain/unitCorePreview';
import { buildUnitTargetTransition, resolveUnitCoreRouteState } from '../../src/domain/unitCoreTransition';
import { withUnitTab } from '../../src/domain/unitDetailView';
import { resolveUnitOrForm } from '../../src/domain/unitForm';
import { buildPeerDuelSpec, resolveDefaultPeerPkCandidate, resolveUnitPeers } from '../../src/domain/unitPeers';
import {
  buildPeerRadarReference,
  evaluatePeerThreshold,
  PEER_ALL_AXIS_ORDER,
  type PeerRadarReferenceModel,
} from '../../src/domain/unitPeerRadar';
import {
  buildPeerPortraitViewModel,
  buildRingRadarSegments,
  formatPeerPctText,
} from '../../src/domain/unitPeerRadarView';
import { computeUnitSustainedPreview } from '../../src/domain/unitSustainedPreview';
import {
  advanceUnitSimReturnState,
  createUnitSimReturnState,
  omitSimReturnProvenance,
  readUnitSimReturnSource,
} from '../../src/features/units/unitSimReturnProvenance';

let core: Core;
let trees: Trees;
let ctx: SimContext;
let allEntries: { id: number; unit: Unit; owner: Unit; isSubform: boolean }[];

beforeAll(async () => {
  core = await loadCore();
  trees = await loadTrees();
  ctx = makeSimContext(core.techs, trees);
  const seen = new Set<number>();
  allEntries = [];
  for (const u of core.units) {
    if (!seen.has(u.id)) {
      seen.add(u.id);
      allEntries.push({ id: u.id, unit: u, owner: u, isSubform: false });
    }
    if (u.form && !seen.has(u.form.id)) {
      const resolved = resolveUnitOrForm(core.units, core.unitById, u.form.id)!;
      seen.add(u.form.id);
      allEntries.push({ id: u.form.id, unit: resolved.unit, owner: resolved.owner, isSubform: true });
    }
  }
});

function entryById(id: number) {
  const found = resolveUnitOrForm(core.units, core.unitById, id);
  if (!found) throw new Error(`missing unit ${id}`);
  return found;
}

describe('同类雷达全库 253 入口与 2,024 项聚合守恒', () => {
  it('全库 253 入口去重前后分布与 2,024 项轴状态精确守恒', () => {
    expect(allEntries.length).toBe(253);

    let pre4 = 0;
    let pre3 = 0;
    let pre0 = 0;
    let post4 = 0;
    let post3 = 0;
    let post0 = 0;

    let readyTotal = 0;
    let insuffTotal = 0;
    let noTableTotal = 0;
    let signedCount = 0;
    let allZeroCount = 0;
    let tiedPeakCount = 0;
    let currentMissingReadyRef = 0;
    let lowPlottableCount = 0;
    let exceedsPeakCount = 0;

    for (const entry of allEntries) {
      const peer = resolveUnitPeers(entry.unit, core.units, { unitById: core.unitById, fam: core.fam });
      const ref = buildPeerRadarReference(peer, ctx);
      if (!peer) {
        pre0 += 1;
        post0 += 1;
      } else {
        if (peer.columns.length === 4) pre4 += 1;
        else if (peer.columns.length === 3) pre3 += 1;
        if (ref.keptSubjectCount === 4) post4 += 1;
        else if (ref.keptSubjectCount === 3) post3 += 1;
      }

      const firstCiv = entry.owner.civs[0]!;
      const preview = buildUnitCorePreview({ ctx, unit: entry.unit, owner: entry.owner, civ: firstCiv, mode: 'full-tech' });
      const vm = buildPeerPortraitViewModel({
        unit: entry.unit,
        baseStats: preview.baseStats,
        preview,
        mode: 'full-tech',
        civZh: firstCiv,
        activeAge: 4,
        selectedTechCount: preview.selectedTechIds.length,
        reference: ref,
        referenceState: peer ? 'ready' : 'no-table',
      });

      if (vm.geometry && !vm.geometry.canRenderPolygon) lowPlottableCount += 1;

      for (const key of PEER_ALL_AXIS_ORDER) {
        const agg = ref.axes[key];
        const cell = vm.cells.find((c) => c.key === key)!;
        if (agg.status === 'no-table') {
          noTableTotal += 1;
        } else if (agg.status === 'insufficient-sample') {
          insuffTotal += 1;
        } else {
          readyTotal += 1;
          if (agg.status === 'signed-only') signedCount += 1;
          if (agg.status === 'all-zero') allZeroCount += 1;
          if (agg.peakHolders.length > 1) tiedPeakCount += 1;
          if (cell.currentValue === null) currentMissingReadyRef += 1;
          if (cell.exceedsPeak) exceedsPeakCount += 1;
        }
      }
    }

    expect([pre4, pre3, pre0]).toEqual([226, 21, 6]);
    expect([post4, post3, post0]).toEqual([214, 33, 6]);
    expect(readyTotal + insuffTotal + noTableTotal).toBe(2024);
    expect([readyTotal, insuffTotal, noTableTotal]).toEqual([1966, 10, 48]);
    expect(signedCount).toBe(7);
    expect(allZeroCount).toBe(118);
    expect(tiedPeakCount).toBe(521);
    expect(currentMissingReadyRef).toBe(1);
    expect(lowPlottableCount).toBe(0);
    expect(exceedsPeakCount).toBe(0);
  });

  it('六大标杆穿刺护甲逐项复算与精锐掷斧兵真零图心校验', () => {
    const cases: readonly {
      id: number;
      civ: string;
      keptIds: number[];
      n: number;
      k: number;
      u: number;
      m: number;
      x: number;
      pct: string;
    }[] = [
      { id: 38, civ: 'Franks', keptIds: [38, 283, 1944, 1234], n: 4, k: 84, u: 8, m: 5.545654, x: 6, pct: '+8.19%' },
      { id: 1759, civ: 'Bengalis', keptIds: [1759, 39, 873], n: 3, k: 35, u: 7, m: 4.949821, x: 5, pct: '+1.01%' },
      { id: 1738, civ: 'Bengalis', keptIds: [1738, 38, 1944], n: 3, k: 45, u: 8, m: 5.590786, x: 5, pct: '\u221210.57%' },
      { id: 1740, civ: 'Bengalis', keptIds: [1740, 569, 1946], n: 3, k: 14, u: 7, m: 6.711111, x: 7, pct: '+4.30%' },
      { id: 1761, civ: 'Bengalis', keptIds: [1761, 474, 875], n: 3, k: 31, u: 7, m: 5.666667, x: 7, pct: '+23.53%' },
      { id: 531, civ: 'Franks', keptIds: [531, 567, 1015, 1743], n: 4, k: 42, u: 8, m: 677 / 156, x: 4, pct: '\u22127.83%' },
    ];

    for (const item of cases) {
      const { unit, owner } = entryById(item.id);
      const peer = resolveUnitPeers(unit, core.units, { unitById: core.unitById, fam: core.fam })!;
      const ref = buildPeerRadarReference(peer, ctx);
      const keptIds = ref.dedupColumns.filter((d) => d.included).map((d) => d.column.id);
      expect(keptIds).toEqual(item.keptIds);

      const pa = ref.axes.pa;
      expect(pa.subjectCount).toBe(item.n);
      expect(pa.comboCount).toBe(item.k);
      expect(pa.peak).toBe(item.u);
      expect(pa.mean!).toBeCloseTo(item.m, 5);

      const preview = buildUnitCorePreview({ ctx, unit, owner, civ: item.civ, mode: 'full-tech' });
      const vm = buildPeerPortraitViewModel({
        unit,
        baseStats: preview.baseStats,
        preview,
        mode: 'full-tech',
        civZh: item.civ,
        activeAge: 4,
        selectedTechCount: preview.selectedTechIds.length,
        reference: ref,
        referenceState: 'ready',
      });
      const cell = vm.cells.find((c) => c.key === 'pa')!;
      expect(cell.currentValue).toBe(item.x);
      expect(cell.pctFromMeanText).toBe(item.pct);
      expect(cell.thresholdFlag).toBe('normal');
    }

    // 精锐掷斧兵 531 精确分数与基础 0 落图心 (120, 112)
    const axeman = entryById(531);
    const peer531 = resolveUnitPeers(axeman.unit, core.units, { unitById: core.unitById, fam: core.fam })!;
    const ref531 = buildPeerRadarReference(peer531, ctx);
    expect(Math.abs(ref531.axes.pa.mean! - 677 / 156)).toBeLessThan(1e-12);
    expect(ref531.axes.pa.peakHolders.map((h) => `${h.unitId}@${h.civ}`)).toEqual(['567@Malians']);

    const baseVm = buildPeerPortraitViewModel({
      unit: axeman.unit,
      baseStats: baseStats(axeman.unit),
      preview: null,
      mode: 'base',
      civZh: '法兰克',
      activeAge: 4,
      selectedTechCount: 0,
      reference: ref531,
      referenceState: 'ready',
    });
    const paBase = baseVm.cells.find((c) => c.key === 'pa')!;
    expect(paBase.currentValue).toBe(0);
    expect(paBase.currentRatio).toBe(0);
    expect(paBase.pctFromMeanText).toBe('\u2212100.00%');
    expect(paBase.thresholdFlag).toBe('low');
    const paVertex = baseVm.geometry!.points.find((p) => p.key === 'pa')!;
    expect(paVertex.isZero).toBe(true);
    expect(paVertex.currentPoint).toEqual([120, 112]);
  });

  it('骑士法兰克城堡仅锻造一次舍入差值 +0.56 与孟加拉战车四形态标杆', () => {
    const knight = entryById(38);
    const forgingPreview = buildUnitCorePreview({
      ctx,
      unit: knight.unit,
      owner: knight.owner,
      civ: 'Franks',
      mode: 'custom',
      requestedAge: 3,
      selectedTechIds: [67],
    });
    expect(forgingPreview.dps.valueText).toBe('6.11');
    expect(forgingPreview.dps.delta?.delta).toBe(0.56);
    expect(forgingPreview.dps.delta?.deltaText).toBe('+0.56');
    expect(forgingPreview.dps.delta?.parts).toHaveLength(1);
    expect(forgingPreview.dps.delta?.parts[0]?.source).toBe('tech');
    expect(forgingPreview.dps.delta?.parts[0]?.delta).toBe(0.56);

    const rathaCases: readonly [number, string, number][] = [
      [1759, '5.40', 39],
      [1738, '8.40', 38],
      [1740, '9.60', 569],
      [1761, '6.00', 474],
    ];
    for (const [id, expectedDps, expectedOpp] of rathaCases) {
      const entry = entryById(id);
      const preview = buildUnitCorePreview({ ctx, unit: entry.unit, owner: entry.owner, civ: 'Bengalis', mode: 'full-tech' });
      expect(preview.dps.valueText).toBe(expectedDps);
      const peer = resolveUnitPeers(entry.unit, core.units, { unitById: core.unitById, fam: core.fam })!;
      const candidates = peer.columns.slice(1).filter((col) => buildPeerDuelSpec(peer.columns[0]!, col, core.unitById, 'Bengalis'));
      const def = resolveDefaultPeerPkCandidate(candidates, peer.isMultiform);
      expect(def?.id).toBe(expectedOpp);
    }

    // 蜀战车与保加利亚骑兵别名去重校验
    const konnikAlias = entryById(1254);
    const konnikPeer = resolveUnitPeers(konnikAlias.unit, core.units, { unitById: core.unitById, fam: core.fam })!;
    const konnikRef = buildPeerRadarReference(konnikPeer, ctx);
    expect(konnikRef.dedupColumns.filter((c) => !c.included).map((c) => c.column.id)).toEqual([1252]);
  });
});

describe('六轴环形分段、孤立单顶点、阈值临界与合成极端边界', () => {
  it('1258 攻城锤环绕 5->0 连通、440/1263 孤立单顶点、528 双线不对称', () => {
    for (const id of [1258, 422, 548, 1744, 1746]) {
      const entry = entryById(id);
      const peer = resolveUnitPeers(entry.unit, core.units, { unitById: core.unitById, fam: core.fam })!;
      const ref = buildPeerRadarReference(peer, ctx);
      const vm = buildPeerPortraitViewModel({
        unit: entry.unit,
        baseStats: baseStats(entry.unit),
        preview: null,
        mode: 'base',
        civZh: null,
        activeAge: entry.unit.age,
        selectedTechCount: 0,
        reference: ref,
        referenceState: 'ready',
      });
      expect(vm.geometry!.plottableAxisCount).toBe(5);
      expect(vm.geometry!.canRenderPolygon).toBe(true);
      expect(vm.geometry!.currentFillable).toBe(false);
      expect(vm.geometry!.meanSegments).toHaveLength(1);
      expect(vm.geometry!.meanSegments[0]!.axisIndices).toEqual([3, 4, 5, 0, 1]);
      expect(vm.geometry!.meanSegments[0]!.closed).toBe(false);
      expect(vm.geometry!.currentSegments[0]!.axisIndices).toEqual([3, 4, 5, 0, 1]);
    }

    for (const id of [440, 1263]) {
      const entry = entryById(id);
      const peer = resolveUnitPeers(entry.unit, core.units, { unitById: core.unitById, fam: core.fam })!;
      const ref = buildPeerRadarReference(peer, ctx);
      const vm = buildPeerPortraitViewModel({
        unit: entry.unit,
        baseStats: baseStats(entry.unit),
        preview: null,
        mode: 'base',
        civZh: null,
        activeAge: entry.unit.age,
        selectedTechCount: 0,
        reference: ref,
        referenceState: 'ready',
      });
      expect(vm.geometry!.plottableAxisCount).toBe(4);
      expect(vm.geometry!.meanSegments).toHaveLength(1);
      expect(vm.geometry!.meanSegments[0]!.axisIndices).toEqual([3, 4, 5]);
      expect(vm.geometry!.currentSegments).toHaveLength(1);
      expect(vm.geometry!.currentSegments[0]!.axisIndices).toEqual([3, 4, 5]);
      expect(vm.geometry!.points[1]!.key).toBe('hp');
      expect(vm.geometry!.points[1]!.meanPoint).not.toBeNull();
      expect(vm.geometry!.points[1]!.currentPoint).not.toBeNull();
    }

    const demo528 = entryById(528);
    const peer528 = resolveUnitPeers(demo528.unit, core.units, { unitById: core.unitById, fam: core.fam })!;
    const ref528 = buildPeerRadarReference(peer528, ctx);
    const vm528 = buildPeerPortraitViewModel({
      unit: demo528.unit,
      baseStats: baseStats(demo528.unit),
      preview: null,
      mode: 'base',
      civZh: null,
      activeAge: demo528.unit.age,
      selectedTechCount: 0,
      reference: ref528,
      referenceState: 'ready',
    });
    expect(vm528.geometry!.plottableAxisCount).toBe(6);
    expect(vm528.geometry!.meanSegments).toHaveLength(1);
    expect(vm528.geometry!.meanSegments[0]!.closed).toBe(true);
    expect(vm528.geometry!.currentSegments).toHaveLength(1);
    expect(vm528.geometry!.currentSegments[0]!.axisIndices).toEqual([1, 2, 3, 4, 5]);
    expect(vm528.geometry!.currentSegments[0]!.closed).toBe(false);
    expect(vm528.geometry!.currentFillable).toBe(false);
  });

  it('阈值临界精度、不等号防误读、极小正值、越界封顶与少于 3 可绘轴降级', () => {
    expect(evaluatePeerThreshold(125, 100, false, true)).toBe('high');
    expect(evaluatePeerThreshold(80, 100, false, true)).toBe('low');
    expect(evaluatePeerThreshold(124.99, 100, false, true)).toBe('normal');
    expect(evaluatePeerThreshold(80.01, 100, false, true)).toBe('normal');
    expect(evaluatePeerThreshold(124.999, 100, false, true)).toBe('normal');
    expect(evaluatePeerThreshold(80.001, 100, false, true)).toBe('normal');
    expect(evaluatePeerThreshold(125, 100, true, true)).toBe('none');
    expect(evaluatePeerThreshold(125, 100, false, false)).toBe('none');

    expect(formatPeerPctText(124.999, 100, 'normal')).toBe('<+25.00%');
    expect(formatPeerPctText(80.001, 100, 'normal')).toBe('>\u221220.00%');
    expect(formatPeerPctText(133.3333, 100, 'none')).toBe('+33.33%');
    expect(formatPeerPctText(74.19, 100, 'none')).toBe('\u221225.81%');
    expect(formatPeerPctText(100.001, 100, 'normal')).toBe('<+0.01%');
    expect(formatPeerPctText(99.999, 100, 'normal')).toBe('>\u22120.01%');
    expect(formatPeerPctText(100, 100, 'normal')).toBe('0%');

    // 合成极端边界：越界 X > U、极小正值、少于 3 可绘轴
    const knight = entryById(38);
    const peer = resolveUnitPeers(knight.unit, core.units, { unitById: core.unitById, fam: core.fam })!;
    const ref = buildPeerRadarReference(peer, ctx);
    const syntheticLowRef: PeerRadarReferenceModel = {
      ...ref,
      axes: {
        ...ref.axes,
        dps: { ...ref.axes.dps, status: 'insufficient-sample', subjectCount: 2, peak: null, mean: null },
        hp: { ...ref.axes.hp, status: 'insufficient-sample', subjectCount: 2, peak: null, mean: null },
        ma: { ...ref.axes.ma, status: 'signed-only' },
        pa: { ...ref.axes.pa, status: 'all-zero', peak: 0, mean: 0 },
      },
    };
    const lowVm = buildPeerPortraitViewModel({
      unit: knight.unit,
      baseStats: baseStats(knight.unit),
      preview: null,
      mode: 'base',
      civZh: null,
      activeAge: 3,
      selectedTechCount: 0,
      reference: syntheticLowRef,
      referenceState: 'ready',
    });
    expect(lowVm.geometry!.plottableAxisCount).toBe(2);
    expect(lowVm.geometry!.canRenderPolygon).toBe(false);

    // 越界 X > U 与极小正值不抬升至 0.05
    const boostedStats = { ...baseStats(knight.unit), hp: 500, spd: 1e-4 };
    const overVm = buildPeerPortraitViewModel({
      unit: knight.unit,
      baseStats: boostedStats,
      preview: null,
      mode: 'base',
      civZh: null,
      activeAge: 3,
      selectedTechCount: 0,
      reference: ref,
      referenceState: 'ready',
    });
    const hpCell = overVm.cells.find((c) => c.key === 'hp')!;
    const spdCell = overVm.cells.find((c) => c.key === 'spd')!;
    expect(hpCell.exceedsPeak).toBe(true);
    expect(hpCell.currentRatio).toBe(1);
    expect(hpCell.thresholdFlag).toBe('high');
    expect(spdCell.currentRatio!).toBeGreaterThan(0);
    expect(spdCell.currentRatio!).toBeLessThan(0.001);

    // buildRingRadarSegments 对空数组与全有效数组稳定
    expect(buildRingRadarSegments([])).toEqual([]);
    expect(buildRingRadarSegments([[1, 1], null, [2, 2], null, null, null])).toEqual([]);
  });
});

describe('路由还原、未知文明兜底、空满科技集与跨状态协作', () => {
  it('空满科技集 preset=full 区分与 withUnitTab 剥离 preset 且 provenance 无损还原', () => {
    const ram = entryById(548);
    expect(resolveUnitCoreFullTechIds(ctx, ram.unit, ram.owner, 'Armenians')).toEqual([]);

    const fullResolved = resolveUnitCoreRouteState({
      pathname: '/unit/548/Armenians/4/',
      search: '?preset=full',
      unit: ram.unit,
      owner: ram.owner,
      isSubform: false,
      simCtx: ctx,
      treesReady: true,
      techById: core.techById,
    });
    expect(fullResolved.mode).toBe('full-tech');
    expect(fullResolved.needsCanonicalReplace).toBe(false);

    const civResolved = resolveUnitCoreRouteState({
      pathname: '/unit/548/Armenians/4/',
      search: '',
      unit: ram.unit,
      owner: ram.owner,
      isSubform: false,
      simCtx: ctx,
      treesReady: true,
      techById: core.techById,
    });
    expect(civResolved.mode).toBe('civ-bonus');
    expect(civResolved.needsCanonicalReplace).toBe(false);

    expect(withUnitTab('?preset=full', 'sim')).toBe('?tab=sim');
    const source = { pathname: '/unit/548/Armenians/4/', search: '?preset=full', hash: '' };
    const dest = { pathname: '/unit/548/Armenians/4/', search: withUnitTab('?preset=full', 'sim'), hash: '' };
    const catalogState = { fromUnitsCatalog: { scrollY: 420 } };
    const simState = createUnitSimReturnState(source, dest, 548, ram.owner.civs, 'Armenians', catalogState);
    expect(readUnitSimReturnSource(simState, dest, 548, ram.owner.civs, 'Armenians')).toEqual(source);
    expect((simState as Record<string, unknown>).fromUnitsCatalog).toEqual({ scrollY: 420 });

    // 模拟器内换文明使 provenance 失效时保留非 provenance 路由状态
    const switched = advanceUnitSimReturnState(
      simState,
      dest,
      { pathname: '/unit/548/Franks/4/', search: '?tab=sim', hash: '' },
      548,
      ram.owner.civs,
      'Franks',
    );
    expect(switched).toEqual({ fromUnitsCatalog: { scrollY: 420 } });
    expect(omitSimReturnProvenance(simState)).toEqual({ fromUnitsCatalog: { scrollY: 420 } });
    expect(omitSimReturnProvenance({ unitSimReturnProvenance: { version: 1 } })).toBeUndefined();
  });

  it('未知文明串、双非法文明、过期科技与升级跨文明降级全部 fail-closed 清理', () => {
    const knight = entryById(38);
    const axeman = entryById(531);

    const unknownPath = resolveUnitCoreRouteState({
      pathname: '/unit/38/UnknownCiv/4/67',
      search: '',
      unit: knight.unit,
      owner: knight.owner,
      isSubform: false,
      simCtx: ctx,
      treesReady: true,
      techById: core.techById,
    });
    expect(unknownPath.effectiveCiv).toBeNull();
    expect(unknownPath.hasEncodedRoute).toBe(false);
    expect(unknownPath.waitingTrees).toBe(false);
    expect(unknownPath.mode).toBe('base');
    expect(unknownPath.canonicalTarget).toEqual({ pathname: '/unit/38', search: '' });

    const unknownPathValidQuery = resolveUnitCoreRouteState({
      pathname: '/unit/38/UnknownCiv/4/67',
      search: '?civ=Franks',
      unit: knight.unit,
      owner: knight.owner,
      isSubform: false,
      simCtx: ctx,
      treesReady: true,
      techById: core.techById,
    });
    expect(unknownPathValidQuery.effectiveCiv).toBe('Franks');
    expect(unknownPathValidQuery.canonicalTarget).toEqual({ pathname: '/unit/38', search: '?civ=Franks' });

    const unknownPathBadQuery = resolveUnitCoreRouteState({
      pathname: '/unit/531/Foo/4/',
      search: '?civ=Aztecs',
      unit: axeman.unit,
      owner: axeman.owner,
      isSubform: false,
      simCtx: ctx,
      treesReady: true,
      techById: core.techById,
    });
    expect(unknownPathBadQuery.cannotTrain).toBe(true);
    expect(unknownPathBadQuery.invalidCivEn).toBe('Aztecs');
    expect(unknownPathBadQuery.canonicalTarget).toEqual({ pathname: '/unit/531', search: '?civ=Aztecs' });

    const unknownQuery = resolveUnitCoreRouteState({
      pathname: '/unit/531',
      search: '?civ=NotACiv&from=units',
      unit: axeman.unit,
      owner: axeman.owner,
      isSubform: false,
      simCtx: ctx,
      treesReady: true,
      techById: core.techById,
    });
    expect(unknownQuery.mode).toBe('base');
    expect(unknownQuery.canonicalTarget).toEqual({ pathname: '/unit/531', search: '?from=units' });

    const cleanedTech = resolveUnitCoreRouteState({
      pathname: '/unit/38/Franks/3/67,75',
      search: '?from=units',
      unit: knight.unit,
      owner: knight.owner,
      isSubform: false,
      simCtx: ctx,
      treesReady: true,
      techById: core.techById,
    });
    expect(cleanedTech.activeSelIds).toEqual([67]);
    expect(cleanedTech.removedTechNames).toEqual(['鼓风炉']);
    expect(cleanedTech.canonicalTarget).toEqual({ pathname: '/unit/38/Franks/3/67', search: '?from=units' });

    // 波斯重装骑士切游侠回基础
    const paladin = entryById(569);
    const trans = buildUnitTargetTransition({
      loc: { pathname: '/unit/283/Persians/4/', search: '?from=units' },
      simCtx: ctx,
      currentMode: 'full-tech',
      currentCiv: 'Persians',
      currentAge: 4,
      currentSelIds: [],
      targetUnit: paladin.unit,
      targetOwner: paladin.owner,
      techById: core.techById,
    });
    expect(trans.pathname).toBe('/unit/569');
    expect(trans.search).toBe('?from=units');
    expect(trans.notice).toContain('波斯无法训练游侠');

    // 法兰克满科技骑士持续生产与训练总价链接同源
    const sustained = computeUnitSustainedPreview({
      u: knight.unit,
      core,
      trees,
      context: { en: 'Franks', zh: '法兰克' },
      canTrain: true,
      isAlternateForm: false,
      routeAge: 4,
    });
    expect(sustained?.kind).toBe('ready');
    if (sustained?.kind === 'ready') {
      expect(sustained.productionHref).toBe('/production?civ=Franks&age=4&walk=3&farm=1&techs=&rows=38%3A101%3A1');
      expect(sustained.trainTotalHref).toBe('/production?mode=train-total&civ=Franks&age=4&units=38%3A');
      expect(sustained.total).toBe(14);
    }
  });
});
