// 自定义开局目录、适配器、URL 编解码、本地收藏与 7 组方案对照（合并原 4 份 customBuildCatalog/Codec/Adapter/SavedCompare 测试）。
import { describe, expect, it } from 'vitest';
import { buildOrders } from '../../src/data/buildOrders';
import { CORE } from '../../src/data/core';
import { ECO } from '../../src/data/eco';
import { MODEL_VERSION, simulateBuild } from '../../src/domain/buildSim';
import { CUSTOM_BUILD_SCHEMA_VERSION, validateCustomBuildGoal, type CustomBuildGoal } from '../../src/domain/customBuildPlanner';
import { compareBuilds, resolveCompareSlot } from '../../src/features/builds/custom/buildCompare';
import {
  buildingShortfalls, createCustomBuildCatalog, CUSTOM_BUILD_PRESETS, fillBuildingShortfall,
  isProductionAllowed, reconcileDraftForCivAge, resolvePresetDraft, rulesForCustomBuild,
} from '../../src/features/builds/custom/customBuildCatalog';
import {
  cloneCustomBuildDraft, customBuildConfigKey, customBuildShareUrl, decodeCustomBuildQuery,
  DEFAULT_CUSTOM_BUILD_DRAFT, encodeCustomBuildQuery, hasCustomOverrides,
} from '../../src/features/builds/custom/customBuildCodec';
import {
  goalFromDraft, planDraft, previewSteadyState, pureTrainingVillagersCeil, recommendationsFromResult, targetAgeTiming,
} from '../../src/features/builds/custom/plannerAdapter';
import {
  createSavedBuildsStore, isSavedBuildVersionMismatch, SAVED_BUILD_MODEL_VERSION, SAVED_BUILDS_MAX, SAVED_BUILDS_STORAGE_KEY,
} from '../../src/features/builds/custom/savedBuildsStore';
import { buildView } from '../../src/features/builds/timelineModel';
import { trees } from './helpers';

const ctx = { core: CORE, trees, eco: ECO };
const rules = rulesForCustomBuild({ core: CORE, trees });
const draft = () => cloneCustomBuildDraft(DEFAULT_CUSTOM_BUILD_DRAFT);
const decode = (q: string) => decodeCustomBuildQuery(new URLSearchParams(q), rules);
const bengalisDraft = () => ({ ...draft(), civ: 'Bengalis', buildings: [{ buildingId: 82, count: 1 }], militaryProduction: [{ unitId: 1759, buildingId: 82, count: 1 }] });

function mockStorage(init: Record<string, string> = {}, opts: { throwOnGet?: boolean; throwOnSet?: boolean } = {}): Storage {
  const map = new Map<string, string>(Object.entries(init));
  return {
    get length() { return map.size; },
    clear: () => map.clear(),
    key: (i: number) => [...map.keys()][i] ?? null,
    getItem(k: string) { if (opts.throwOnGet) throw new DOMException('Blocked', 'SecurityError'); return map.get(k) ?? null; },
    setItem(k: string, v: string) { if (opts.throwOnSet) throw new DOMException('Quota', 'QuotaExceededError'); map.set(k, v); },
    removeItem(k: string) { map.delete(k); },
  };
}

describe('自定义开局目录、适配器与石料轨', () => {
  it('4 条预设、文明产地过滤、Generic 目录全项可校验、切文明/时代清理与防漏配 6 座上限', () => {
    expect(CUSTOM_BUILD_PRESETS.map((x) => x.id)).toEqual(['bengalis-ratha', 'fc-knights', 'khmer-ballista', 'huns-scouts']);
    const knights = CUSTOM_BUILD_PRESETS.find((x) => x.id === 'fc-knights')!;
    expect([resolvePresetDraft(ctx, knights, 'Franks').civ, resolvePresetDraft(ctx, knights, 'Bengalis').civ]).toEqual(['Franks', 'Generic']);

    const beng = createCustomBuildCatalog(ctx, 'Bengalis', 3);
    expect([beng.units.some((x) => x.unitId === 38), isProductionAllowed(ctx, 'Bengalis', 3, 1759, 82), isProductionAllowed(ctx, 'Khmer', 3, 1120, 101)]).toEqual([false, true, false]);
    expect(createCustomBuildCatalog(ctx, 'Bulgarians', 3).units.find((x) => x.unitId === 1254)?.sites).toEqual([1251]);
    expect(createCustomBuildCatalog(ctx, 'Armenians', 3).buildings.some((x) => x.buildingId === 1806)).toBe(true);

    for (const age of [2, 3] as const) {
      const cat = createCustomBuildCatalog(ctx, 'Generic', age);
      for (const b of cat.buildings) expect(validateCustomBuildGoal(ctx, goalFromDraft({ ...draft(), targetAge: age, buildings: [{ buildingId: b.buildingId, count: 1 }] })).ok).toBe(true);
      for (const t of cat.techs.filter((x) => x.available)) expect(validateCustomBuildGoal(ctx, goalFromDraft({ ...draft(), targetAge: age, ecoTechs: [t.techId] })).ok).toBe(true);
      for (const u of cat.units) for (const s of u.sites) expect(validateCustomBuildGoal(ctx, goalFromDraft({ ...draft(), targetAge: age, militaryProduction: [{ unitId: u.unitId, buildingId: s, count: 1 }] })).ok).toBe(true);
    }

    const rAge = reconcileDraftForCivAge(ctx, { ...bengalisDraft(), ecoTechs: [202, 203], targetAge: 2, overrides: { feudalClickVils: 22, feudalAddedVils: 6, phaseSplits: { dark: { food: 12, wood: 8, gold: 2, stone: 0 }, castle: { food: 14, wood: 14, gold: 8, stone: 0 } } } });
    expect([rAge.draft.buildings, rAge.draft.ecoTechs, rAge.draft.militaryProduction, rAge.draft.overrides.feudalAddedVils, rAge.draft.overrides.phaseSplits?.castle]).toEqual([[], [202], [], undefined, undefined]);
    expect(reconcileDraftForCivAge(ctx, { ...draft(), civ: 'Armenians', buildings: [{ buildingId: 104, count: 1 }, { buildingId: 1806, count: 1 }] }).draft.buildings).toEqual([{ buildingId: 1806, count: 2 }]);

    const shortD = { ...draft(), militaryProduction: [{ unitId: 6, buildingId: 87, count: 1 }, { unitId: 7, buildingId: 87, count: 1 }] };
    expect(buildingShortfalls(shortD)).toEqual([{ buildingId: 87, needed: 2, selected: 0, missing: 2 }]);
    expect(fillBuildingShortfall(shortD, 87, '靶场').draft?.buildings).toEqual([{ buildingId: 87, count: 2 }]);
    expect(fillBuildingShortfall({ ...draft(), militaryProduction: [{ unitId: 6, buildingId: 87, count: 2 }, { unitId: 7, buildingId: 87, count: 2 }] }, 87, '靶场').draft).toBeNull();
    expect(fillBuildingShortfall({ ...draft(), buildings: [{ buildingId: 82, count: 2 }, { buildingId: 101, count: 3 }], militaryProduction: [{ unitId: 6, buildingId: 87, count: 2 }] }, 87, '靶场').draft).toBeNull();
  });

  it('plannerAdapter 稳态预览、纯训练分列、双人口推荐值、无石料轨模板与自定义石料轨合并', () => {
    const d0 = { ...bengalisDraft(), ecoTechs: [], maintenance: false };
    expect(goalFromDraft(d0)).toMatchObject({ schemaVersion: CUSTOM_BUILD_SCHEMA_VERSION, techs: { loom: 'dark', ecoTechs: [] }, maintenance: { includeHouses: false, includeFarmReseed: false } });
    expect(goalFromDraft({ ...bengalisDraft(), tcVillagers: 0 }).steadyProduction!.some((x) => x.unitId === 83)).toBe(false);

    const pOff = previewSteadyState(ctx, d0);
    expect(pOff.ok && pOff.steady.requiredVillagersCeil).toEqual({ food: 6, wood: 9, gold: 10, stone: 0 });
    if (pOff.ok) expect(pureTrainingVillagersCeil(pOff.steady)).toEqual({ food: 6, wood: 9, gold: 10, stone: 0 });

    const pOn = previewSteadyState(ctx, bengalisDraft());
    expect(pOn.ok && pOn.steady.requiredVillagersCeil.wood > pureTrainingVillagersCeil(pOn.steady).wood).toBe(true);

    const plan = planDraft(ctx, bengalisDraft());
    expect([plan.status, plan.milestones?.steadyWindowVerified]).toEqual(['feasible', true]);
    expect(recommendationsFromResult(plan).feudalClickVils).toBe(plan.iterationTrace?.at(-1)?.feudalClickVils);
    const timing = targetAgeTiming(plan);
    expect(timing.clickPop?.totalPop).toBe((timing.clickPop?.villagers ?? 0) + 1);

    for (const bo of buildOrders) expect(buildView(simulateBuild(bo, 'Generic', ECO, {}, { walkTiles: 4, autoHouses: true }), (id) => id).rows.stone).toEqual([]);
    const stoneRows = buildView(plan.timeline!, (id) => CORE.unitById[Number(id)]?.zh ?? id).rows.stone;
    expect(stoneRows.length).toBeGreaterThan(0);
    expect(stoneRows.every((s) => /^\d+ 人采石$/.test(s.label))).toBe(true);
  });
});

describe('自定义 URL 编解码、本地收藏持久化与 7 组方案对照', () => {
  it('v=1 紧凑幂等编解码、loom=0、ft/mkt/age=4/ov/sp 扩展、未知参数透传与越界截断容错', () => {
    const q = encodeCustomBuildQuery(bengalisDraft(), { generated: true });
    expect(q).toBe('mode=custom&v=1&civ=Bengalis&bld=82%3A1&prod=83%3A109%3A1%2C1759%3A82%3A1');
    expect(customBuildShareUrl(q, 'https://example.com/aoe2-analyzer/')).toBe(`https://example.com/aoe2-analyzer/#/sandbox?${q}`);
    expect(encodeCustomBuildQuery(decode(q).draft, { generated: true })).toBe(q);

    expect([decode(encodeCustomBuildQuery({ ...draft(), loom: 'none' }, { generated: true })).draft.loom, decode('mode=custom&v=1&loom=none').draft.loom]).toEqual(['none', 'none']);

    const full = {
      ...draft(), ecoTechs: [], maintenance: false, deer: 3 as const, dist: 7, house: false, step: 4,
      feudalTransition: { unitId: 448, buildingId: 101, buildingCount: 1, count: 4 },
      market: { strategy: 'sell-stone-fast-castle' as const, sellStoneLots: 2, buyFoodLots: 1 },
      overrides: { feudalClickVils: 23, feudalAddedVils: 4, stoneStartVil: 17, goldStartVil: 21, heavyBuilders: 5, phaseSplits: { dark: { food: 15, wood: 6, gold: 1, stone: 1 }, castle: { food: 12, wood: 12, gold: 9, stone: 0 } } },
    };
    const fq = encodeCustomBuildQuery(full as never, { generated: true, unknown: [['ref', 'x y']] });
    const fb = decode(fq);
    expect([fb.draft.ecoTechs, fb.draft.overrides, fb.unknown, hasCustomOverrides(fb.draft.overrides)]).toEqual([[], full.overrides, [['ref', 'x y']], true]);
    expect(customBuildConfigKey({ ...fb.draft, overrides: {}, step: null })).toBe(customBuildConfigKey(fb.draft));

    const dirty = decode('mode=custom&v=99&civ=Bengalis&age=5&bld=82:3&tech=999,203&loom=bad&prod=38:101:2,1759:82:3,83:109:3&ov=fv:99,st:17');
    expect([dirty.versionFallback, dirty.draft.targetAge, dirty.draft.buildings, dirty.draft.tcVillagers, dirty.draft.overrides]).toEqual([true, 3, [{ buildingId: 82, count: 2 }], 1, { stoneStartVil: 17 }]);

    const trunc = decode('mode=custom&v=1&civ=Generic&bld=12:2,49:2,82:2,109:2&prod=83:109:3');
    expect([trunc.draft.buildings.reduce((s, x) => s + x.count, 0), trunc.draft.tcVillagers]).toEqual([6, 1]);
    expect(decode('civ=Armenians&bld=104:1&prod=999999:82:1').draft).toMatchObject({ buildings: [{ buildingId: 1806, count: 1 }], tcVillagers: 1, militaryProduction: [] });
    expect([decode('prod=83:109:0').draft.tcVillagers, decode('mode=custom&civ=Bengalis').hasPlanKeys]).toEqual([1, false]);

    const imp = decode('mode=custom&v=1&civ=Turks&age=4&bld=87:1,49:1&prod=83:109:1,5:87:1,36:49:1&mkt=c:fm.s.s.5,cr.b.f.4,ca.b.w.3&ov=cav:6,sp:imperial.10-16-20-0');
    expect([imp.draft.targetAge, imp.draft.overrides.castleAddedVils, imp.draft.market.orders?.reduce((s, o) => s + o.lots, 0)]).toEqual([4, 6, 10]);
    const clamped = decode('mode=custom&v=1&civ=Saracens&bld=101:2&prod=83:109:1,38:101:2&mkt=sell-stone:2:2');
    expect([clamped.draft.market, validateCustomBuildGoal(ctx, goalFromDraft(clamped.draft)).ok]).toEqual([{ strategy: 'sell-stone-fast-castle', sellStoneLots: 2, buyFoodLots: 1 }, true]);
    const recMkt = reconcileDraftForCivAge(ctx, { ...draft(), civ: 'Saracens', targetAge: 2, buildings: [{ buildingId: 101, count: 1 }], militaryProduction: [{ unitId: 448, buildingId: 101, count: 1 }], market: { strategy: 'custom', orders: [{ timing: 'castle-research', resource: 'Stone', direction: 'sell', lots: 1 }] } });
    expect(recMkt.draft.market.orders?.every((o) => o.timing === 'feudal-market')).toBe(true);
  });

  it('本地收藏 CRUD、20 套上限、坏 JSON 隔离、回退内存态与双方案 7 组对称对照', () => {
    expect(SAVED_BUILD_MODEL_VERSION).toBe(MODEL_VERSION);
    const goal = (civ = 'Bengalis'): CustomBuildGoal => goalFromDraft({ ...bengalisDraft(), civ });
    const backing = mockStorage();
    const store = createSavedBuildsStore(() => backing);
    expect(store.save({ name: '   ', goal: goal() }).ok).toBe(false);
    const a = store.save({ name: '方案A', goal: goal('Bengalis') });
    expect(a.ok).toBe(true);
    expect(store.save({ name: '方案A', goal: goal('Saracens') }, { onDuplicate: 'ask' })).toMatchObject({ ok: false, reason: 'duplicate_name', suggestedName: '方案A (2)' });
    expect(store.save({ name: '方案A', goal: goal('Saracens') }, { onDuplicate: 'rename' })).toMatchObject({ ok: true });
    const aId = a.ok ? a.item.id : '';
    expect(store.save({ name: '方案A', goal: goal('Franks') }, { onDuplicate: 'overwrite' })).toMatchObject({ ok: true, overwritten: true });
    const dup = store.duplicate(aId);
    expect(dup.ok).toBe(true);
    if (dup.ok) { dup.item.goal.civ = 'Turks'; expect(store.read().items.find((x) => x.id === aId)!.goal.civ).toBe('Franks'); }
    expect(store.rename(aId, '新名').ok && store.remove(aId).items.every((x) => x.id !== aId)).toBe(true);

    const capMem = mockStorage();
    const capStore = createSavedBuildsStore(() => capMem);
    for (let i = 1; i <= SAVED_BUILDS_MAX; i++) expect(capStore.save({ name: `S${i}`, goal: goal() }).ok).toBe(true);
    expect(capStore.save({ name: 'S21', goal: goal() })).toMatchObject({ ok: false, reason: 'limit_reached' });

    const mixed = createSavedBuildsStore(() => mockStorage({ [SAVED_BUILDS_STORAGE_KEY]: JSON.stringify({ v: 1, items: [{ id: 'g1', name: '好', goal: goal(), simParams: { walkTiles: 4, autoHouses: true }, savedAt: 1, updatedAt: 1, savedModelVersion: 'old', savedDataPatch: 'DE 170000' }, { id: 'b1', name: '', goal: null }, 'bad'] }) }));
    expect([mixed.read().items.length, mixed.read().corruptedCount, isSavedBuildVersionMismatch(mixed.read().items[0]!, MODEL_VERSION, 'DE 188329')]).toEqual([1, 2, true]);
    const blocked = createSavedBuildsStore(() => mockStorage({}, { throwOnGet: true, throwOnSet: true }));
    expect([blocked.read().memoryFallback, blocked.save({ name: 'M', goal: goal() }).ok, blocked.isMemoryFallback()]).toEqual([true, true, true]);

    const sarRes = planDraft(ctx, { ...draft(), civ: 'Saracens', targetAge: 3, buildings: [{ buildingId: 101, count: 2 }], militaryProduction: [{ unitId: 38, buildingId: 101, count: 2 }], market: { strategy: 'sell-stone-fast-castle', sellStoneLots: 2, buyFoodLots: 1 } });
    const slotA = resolveCompareSlot({ ctx, source: { kind: 'current' }, currentResult: sarRes, currentLabel: 'A', savedItems: [] })!;
    const slotB = resolveCompareSlot({ ctx, source: { kind: 'template', boId: 'fast-castle-knights', civ: 'Saracens' }, currentResult: null, savedItems: [] })!;
    const slotC = resolveCompareSlot({ ctx, source: { kind: 'template', boId: 'scouts-18', civ: 'Franks' }, currentResult: null, savedItems: [] })!;
    expect([slotB.clickPops.castle!.villagers > 20, slotB.stockAtTarget!.stepNumber]).toEqual([true, 13]);
    expect(compareBuilds(slotB, slotC).groups.find((g) => g.id === 'villagers')!.summaryDiff).toBe('双模板实际分民');

    const rep = compareBuilds(slotA, slotB);
    expect([rep.groups.length, rep.hasConditionDiff, rep.groups.find((g) => g.id === 'villagers')!.basisMismatch]).toEqual([7, true, true]);
    const cRow = rep.groups.find((g) => g.id === 'ages')!.rows.find((r) => r.id === 'age-3')!;
    const sRow = compareBuilds(slotB, slotA).groups.find((g) => g.id === 'ages')!.rows.find((r) => r.id === 'age-3')!;
    if (cRow.diff.startsWith('B 晚')) expect(sRow.diff).toBe(cRow.diff.replace('B 晚', 'B 早'));
    else if (cRow.diff.startsWith('B 早')) expect(sRow.diff).toBe(cRow.diff.replace('B 早', 'B 晚'));
    else expect(sRow.diff).toBe('持平');
  });
});
