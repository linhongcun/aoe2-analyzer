import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import { baseStats } from '../../src/domain/simulator';
import { buildUnitCorePreview, resolveUnitCoreFullTechIds } from '../../src/domain/unitCorePreview';
import { resolveUnitOrForm } from '../../src/domain/unitForm';
import { buildPeerRadarReference, type PeerRadarReferenceModel } from '../../src/domain/unitPeerRadar';
import { buildPeerPortraitViewModel } from '../../src/domain/unitPeerRadarView';
import { resolveUnitPeers } from '../../src/domain/unitPeers';
import {
  decideUnitCoreModeSelect,
  isBareFirstPickEligible,
  isPendingFirstPickValid,
  reconcilePendingCustomEmpty,
  type PendingCustomEmptyEntry,
  type PendingFirstPick,
} from '../../src/features/units/unitCoreRoute';
import { SIM_CTX } from './helpers/coreContext';

const entryById = (id: number) => {
  const found = resolveUnitOrForm(CORE.units, CORE.unitById, id);
  if (!found) throw new Error(`missing unit ${id}`);
  return found;
};

describe('首次主动选文明资格与延迟待恢复校验', () => {
  const bareInput = {
    hasUnit: true,
    hasPeerTable: true,
    isSingleCiv: false,
    invalidCombatProjection: false,
    effectiveCiv: null,
    cannotTrain: false,
    hasUnknownCivInput: false,
    hasEncodedRoute: false,
    needsCanonicalReplace: false,
    search: '',
  };

  it('仅有同类表、多文明、无显式配置的裸页允许首次主动选满', () => {
    expect(isBareFirstPickEligible(bareInput)).toBe(true);
    expect(isBareFirstPickEligible({ ...bareInput, search: '?from=units' })).toBe(true);
    expect(isBareFirstPickEligible({ ...bareInput, hasUnit: false })).toBe(false);
    expect(isBareFirstPickEligible({ ...bareInput, hasPeerTable: false })).toBe(false);
    expect(isBareFirstPickEligible({ ...bareInput, isSingleCiv: true })).toBe(false);
    expect(isBareFirstPickEligible({ ...bareInput, invalidCombatProjection: true })).toBe(false);
    expect(isBareFirstPickEligible({ ...bareInput, effectiveCiv: 'Franks' })).toBe(false);
    expect(isBareFirstPickEligible({ ...bareInput, cannotTrain: true })).toBe(false);
    expect(isBareFirstPickEligible({ ...bareInput, hasUnknownCivInput: true })).toBe(false);
    expect(isBareFirstPickEligible({ ...bareInput, hasEncodedRoute: true })).toBe(false);
    expect(isBareFirstPickEligible({ ...bareInput, needsCanonicalReplace: true })).toBe(false);
    expect(isBareFirstPickEligible({ ...bareInput, search: '?civ=Franks' })).toBe(false);
    expect(isBareFirstPickEligible({ ...bareInput, search: '?civ=' })).toBe(false);
    expect(isBareFirstPickEligible({ ...bareInput, search: '?preset=full' })).toBe(false);
  });

  it('待恢复首次选择在目标、路径、查询或历史键变化时立即失效', () => {
    const pending: PendingFirstPick = { unitId: 569, civ: 'Franks', pathname: '/unit/569', search: '', locKey: 'k1' };
    expect(isPendingFirstPickValid(pending, { unitId: 569, pathname: '/unit/569', search: '', locKey: 'k1' })).toBe(true);
    expect(isPendingFirstPickValid(null, { unitId: 569, pathname: '/unit/569', search: '', locKey: 'k1' })).toBe(false);
    expect(isPendingFirstPickValid(pending, { unitId: 1761, pathname: '/unit/569', search: '', locKey: 'k1' })).toBe(false);
    expect(isPendingFirstPickValid(pending, { unitId: 569, pathname: '/unit/569?civ=Huns', search: '', locKey: 'k1' })).toBe(false);
    expect(isPendingFirstPickValid(pending, { unitId: 569, pathname: '/unit/569', search: '?from=units', locKey: 'k1' })).toBe(false);
    expect(isPendingFirstPickValid(pending, { unitId: 569, pathname: '/unit/569', search: '', locKey: 'k2' })).toBe(false);
  });

  it('待恢复期间手动切档保留目标文明且不提前写入空满科技', () => {
    const base = {
      effectiveCiv: null as string | null,
      pendingFirstPickCiv: 'Franks' as string | null,
      isSingleCiv: false,
      ownerSingleCiv: 'Franks' as string | null,
      cannotTrain: false,
      invalidCombatProjection: false,
      treesReady: false,
    };
    expect(decideUnitCoreModeSelect({ ...base, target: 'full-tech' })).toEqual({ kind: 'full-pending', civ: 'Franks' });
    expect(decideUnitCoreModeSelect({ ...base, target: 'base' })).toEqual({ kind: 'base', civ: 'Franks' });
    expect(decideUnitCoreModeSelect({ ...base, target: 'civ-bonus' })).toEqual({ kind: 'civ-bonus', civ: 'Franks' });
    expect(decideUnitCoreModeSelect({ ...base, effectiveCiv: 'Franks', pendingFirstPickCiv: null, target: 'full-tech' })).toEqual({
      kind: 'full-pending',
      civ: 'Franks',
    });
    expect(decideUnitCoreModeSelect({ ...base, effectiveCiv: 'Franks', pendingFirstPickCiv: null, treesReady: true, target: 'full-tech' })).toEqual({
      kind: 'full-now',
      civ: 'Franks',
    });
    expect(decideUnitCoreModeSelect({ ...base, pendingFirstPickCiv: null, target: 'full-tech' })).toEqual({ kind: 'need-civ' });
    expect(decideUnitCoreModeSelect({ ...base, pendingFirstPickCiv: null, isSingleCiv: true, target: 'full-tech' })).toEqual({
      kind: 'full-pending',
      civ: 'Franks',
    });
    expect(decideUnitCoreModeSelect({ ...base, cannotTrain: true, pendingFirstPickCiv: null, target: 'full-tech' })).toEqual({ kind: 'noop' });
    expect(decideUnitCoreModeSelect({ ...base, cannotTrain: true, pendingFirstPickCiv: null, target: 'base' })).toEqual({ kind: 'base', civ: null });
    expect(decideUnitCoreModeSelect({ ...base, invalidCombatProjection: true, target: 'civ-bonus' })).toEqual({ kind: 'noop' });
  });

  it('待绑定自选空集仅绑定本次跳转 locKey，切文明或离开后立即失效（issue 2619）', () => {
    const target = { unitId: 569, civ: 'Franks', age: 4, pathname: '/unit/569/Franks/4', search: '' };
    const armed: PendingCustomEmptyEntry = {
      ...target,
      boundLocKey: null,
      originPathname: '/unit/569/Franks/4/67',
      originSearch: '',
      originLocKey: 'k1',
    };
    expect(reconcilePendingCustomEmpty(armed, null, { pathname: '/unit/569/Franks/4/67', search: '', locKey: 'k1' })).toEqual({
      action: 'none',
      next: armed,
    });
    const bound = reconcilePendingCustomEmpty(armed, target, { pathname: '/unit/569/Franks/4', search: '', locKey: 'k2' });
    expect(bound.action).toBe('bind');
    expect(bound.next?.boundLocKey).toBe('k2');
    expect(reconcilePendingCustomEmpty(bound.next, target, { pathname: '/unit/569/Franks/4', search: '', locKey: 'k2' }).action).toBe('none');
    const huns = { unitId: 569, civ: 'Huns', age: 4, pathname: '/unit/569/Huns/4', search: '' };
    expect(reconcilePendingCustomEmpty(bound.next, huns, { pathname: '/unit/569/Huns/4', search: '', locKey: 'k3' })).toEqual({
      action: 'clear',
      next: null,
    });
    expect(reconcilePendingCustomEmpty(bound.next, target, { pathname: '/unit/569/Franks/4', search: '', locKey: 'k4' })).toEqual({
      action: 'clear',
      next: null,
    });
  });
});

describe('战力画像可比条件显隐、读屏文案与异常保护', () => {
  const makeRef = (id: number): PeerRadarReferenceModel => {
    const { unit } = entryById(id);
    return buildPeerRadarReference(resolveUnitPeers(unit, CORE.units, { unitById: CORE.unitById, fam: CORE.fam }), SIM_CTX);
  };

  it('游侠 569 可比/基础/文明加成/自选两项/受限/清除后严格切换文案与差值显隐', () => {
    const { unit, owner } = entryById(569);
    const ref = makeRef(569);
    const base = baseStats(unit);
    const fullIds = resolveUnitCoreFullTechIds(SIM_CTX, unit, owner, 'Franks');
    expect(fullIds).toEqual([39, 67, 68, 75, 80, 81, 82]);

    const fullPreview = buildUnitCorePreview({ ctx: SIM_CTX, unit, owner, civ: 'Franks', mode: 'full-tech' });
    const fullVm = buildPeerPortraitViewModel({
      unit, baseStats: base, preview: fullPreview, mode: 'full-tech', civZh: '法兰克', activeAge: 4,
      selectedTechCount: fullPreview.selectedTechIds.length, reference: ref, referenceState: 'ready',
    });
    expect(fullVm.isComparable).toBe(true);
    expect(fullVm.currentConditionText).toBe('法兰克 · 帝王满科技');
    expect(fullVm.peerConditionText).toBe('帝王满科技');
    expect(fullVm.conditionHint).toBeNull();
    expect(fullVm.highAxes.map((c) => [c.key, c.pctFromMeanText])).toEqual([['los', '+45.44%']]);
    expect(fullVm.lowAxes.map((c) => [c.key, c.pctFromMeanText])).toEqual([['ma', '\u221225.49%']]);
    expect(fullVm.svgAriaLabel).toContain('较同类均值');

    const bareVm = buildPeerPortraitViewModel({
      unit, baseStats: base, preview: null, mode: 'base', civZh: null, activeAge: 4,
      selectedTechCount: 0, reference: ref, referenceState: 'ready', canAutoFullOnFirstPick: true,
    });
    expect(bareVm.isComparable).toBe(false);
    expect(bareVm.currentConditionText).toBe('未指定文明 · 基础属性 · 未计文明加成');
    expect(bareVm.conditionHint).toBe('科技条件不同。选择可训练文明后，将按帝王满科技比较。');
    expect(bareVm.highAxes).toEqual([]);
    expect(bareVm.lowAxes).toEqual([]);
    expect(bareVm.cells.every((c) => c.diffFromMeanText === null && c.pctFromMeanText === null && c.thresholdFlag === 'none')).toBe(true);
    expect(bareVm.svgAriaLabel).not.toMatch(/低于同类|高于同类|−25\.49%|−70\.20%|较同类均值/);
    expect(bareVm.liveAnnouncement).not.toMatch(/低于同类|高于同类|较同类均值|−/);

    const bonusPreview = buildUnitCorePreview({ ctx: SIM_CTX, unit, owner, civ: 'Franks', mode: 'civ-bonus', requestedAge: 4, selectedTechIds: [] });
    const bonusVm = buildPeerPortraitViewModel({
      unit, baseStats: base, preview: bonusPreview, mode: 'civ-bonus', civZh: '法兰克', activeAge: 4,
      selectedTechCount: 0, reference: ref, referenceState: 'ready',
    });
    expect(bonusVm.isComparable).toBe(false);
    expect(bonusVm.currentConditionText).toBe('法兰克 · 帝王时代 · 文明加成 · 已选 0 项');
    expect(bonusVm.conditionHint).toBe('科技条件不同。切换至「帝王满科技」可查看同类差值。');
    expect(bonusVm.cells.find((c) => c.key === 'hp')?.currentValue).toBe(192);
    expect(bonusVm.cells.find((c) => c.key === 'hp')?.selfDeltaText).toBe('+32');
    expect(bonusVm.cells.find((c) => c.key === 'hp')?.diffFromMeanText).toBeNull();

    const customPreview = buildUnitCorePreview({ ctx: SIM_CTX, unit, owner, civ: 'Franks', mode: 'custom', requestedAge: 4, selectedTechIds: [67, 81] });
    const customVm = buildPeerPortraitViewModel({
      unit, baseStats: base, preview: customPreview, mode: 'custom', civZh: '法兰克', activeAge: 4,
      selectedTechCount: 2, reference: ref, referenceState: 'ready',
    });
    expect(customVm.isComparable).toBe(false);
    expect(customVm.currentConditionText).toBe('法兰克 · 帝王时代 · 自选科技 · 已选 2 项');
    expect(customVm.cells.find((c) => c.key === 'ma')?.selfDeltaText).toBe('+1');
    expect(customVm.cells.find((c) => c.key === 'ma')?.diffFromMeanText).toBeNull();

    const restrictedVm = buildPeerPortraitViewModel({
      unit, baseStats: base, preview: null, mode: 'base', civZh: null, activeAge: 4,
      selectedTechCount: 0, reference: ref, referenceState: 'ready', cannotTrain: true,
    });
    expect(restrictedVm.currentConditionText).toBe('基础属性 · 未计文明加成');
    expect(restrictedVm.conditionHint).toBe('科技条件不同。请先切换可用文明。');

    const clearedVm = buildPeerPortraitViewModel({
      unit, baseStats: base, preview: null, mode: 'base', civZh: null, activeAge: 4,
      selectedTechCount: 0, reference: ref, referenceState: 'ready', canAutoFullOnFirstPick: false,
    });
    expect(clearedVm.conditionHint).toBe('科技条件不同。选定文明后，可切换至帝王满科技。');
  });

  it('空满集 422 负甲、非正均值、缺样与 < 3 可绘轴不画雷达保护', () => {
    const { unit, owner } = entryById(422);
    const ref = makeRef(422);
    const base = baseStats(unit);
    const fullPreview = buildUnitCorePreview({ ctx: SIM_CTX, unit, owner, civ: 'Armenians', mode: 'full-tech' });

    const baseVm = buildPeerPortraitViewModel({
      unit, baseStats: base, preview: null, mode: 'base', civZh: '亚美尼亚', activeAge: 4,
      selectedTechCount: 0, reference: ref, referenceState: 'ready',
    });
    expect(baseVm.isComparable).toBe(false);
    expect(baseVm.cells.find((c) => c.key === 'ma')).toMatchObject({ refStatus: 'signed-only', diffFromMeanText: null, pctFromMeanText: null, thresholdFlag: 'none' });

    const fullVm = buildPeerPortraitViewModel({
      unit, baseStats: base, preview: fullPreview, mode: 'full-tech', civZh: '亚美尼亚', activeAge: 4,
      selectedTechCount: 0, reference: ref, referenceState: 'ready',
    });
    expect(fullVm.isComparable).toBe(true);
    expect(fullVm.cells.find((c) => c.key === 'ma')).toMatchObject({ refStatus: 'signed-only', pctFromMeanText: null, thresholdFlag: 'none' });
    expect(fullVm.cells.find((c) => c.key === 'ma')?.diffFromMeanText).not.toBeNull();

    const nonPosRef: PeerRadarReferenceModel = {
      ...ref,
      axes: {
        ...ref.axes,
        dps: { ...ref.axes.dps, status: 'ready', mean: 0, peak: 5, minValue: 0 },
        hp: { ...ref.axes.hp, status: 'insufficient-sample', subjectCount: 2, peak: null, mean: null },
        ma: { ...ref.axes.ma, status: 'insufficient-sample', subjectCount: 1, peak: null, mean: null },
        pa: { ...ref.axes.pa, status: 'all-zero', peak: 0, mean: 0 },
        spd: { ...ref.axes.spd, status: 'insufficient-sample', subjectCount: 2, peak: null, mean: null },
      },
    };
    const degradedVm = buildPeerPortraitViewModel({
      unit, baseStats: base, preview: fullPreview, mode: 'full-tech', civZh: '亚美尼亚', activeAge: 4,
      selectedTechCount: 0, reference: nonPosRef, referenceState: 'ready',
    });
    expect(degradedVm.geometry).toMatchObject({ plottableAxisCount: 2, canRenderPolygon: false, currentSegments: [], meanSegments: [] });
    expect(degradedVm.cells.find((c) => c.key === 'dps')).toMatchObject({ pctFromMeanText: null, thresholdFlag: 'none' });
    expect(degradedVm.cells.find((c) => c.key === 'hp')).toMatchObject({ refStatus: 'insufficient-sample', subjectCount: 2, meanText: null, peakText: null, diffFromMeanText: null });
    expect(degradedVm.svgAriaLabel).toContain('2 个有效单位，不足 3 个，不作比较');
  });
});
