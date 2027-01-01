// 自定义开局目录、适配器、URL 编解码与已退役参数降级（issue 2004 / issue 2014）。
import { describe, expect, it } from 'vitest';
import { buildOrders } from '../../src/data/buildOrders';
import { CORE } from '../../src/data/core';
import { ECO } from '../../src/data/eco';
import { simulateBuild } from '../../src/domain/buildSim';
import { CUSTOM_BUILD_SCHEMA_VERSION, validateCustomBuildGoal } from '../../src/domain/customBuildPlanner';
import { pageKey } from '../../src/domain/sharePage';
import {
  buildingShortfalls, createCustomBuildCatalog, fillBuildingShortfall,
  isProductionAllowed, reconcileDraftForCivAge, rulesForCustomBuild,
} from '../../src/features/builds/custom/customBuildCatalog';
import {
  cloneCustomBuildDraft, countDraftOverrides, customBuildConfigKey, customBuildShareUrl, decodeCustomBuildQuery,
  DEFAULT_CUSTOM_BUILD_DRAFT, encodeCustomBuildQuery, hasCustomOverrides,
} from '../../src/features/builds/custom/customBuildCodec';
import {
  buildCleanedSandboxSearchParams,
  hasPendingSandboxLegacyClean,
  SANDBOX_CUSTOM_TARGET_KEYS,
  SANDBOX_FUTURE_EXTENSION_KEYS,
  SANDBOX_LEGACY_AB_B_KEYS,
  SANDBOX_LEGACY_CLASSIC_KEYS,
  SANDBOX_SILENT_STRIP_KEYS,
} from '../../src/features/builds/sandboxLegacyKeys';
import {
  goalFromDraft, planDraft, previewSteadyState, recommendationsFromResult, targetAgeTiming,
} from '../../src/features/builds/custom/plannerAdapter';
import {
  activeHarassmentPresetIds,
  decodePresetHarassmentParam,
  filterHarassmentToPresets,
  LEGACY_HARASSMENT_NOTICE,
  matchHarassmentPresetId,
  summarizeActiveHarassmentPills,
  toggleHarassmentPreset,
} from '../../src/features/builds/harassmentPresets';
import { buildAdvancedSummaryPills } from '../../src/features/builds/custom/CustomBuildAdvancedSection';
import { LEGACY_MARKET_CUSTOM_NOTICE } from '../../src/features/builds/custom/customBuildCodecAdvanced';
import { buildView } from '../../src/features/builds/timelineModel';
import { resolveSandboxProductionHandoff } from '../../src/features/builds/custom/sandboxProductionHandoff';
import { trees } from './helpers';

const ctx = { core: CORE, trees, eco: ECO };
const rules = rulesForCustomBuild({ core: CORE, trees });
const draft = () => cloneCustomBuildDraft(DEFAULT_CUSTOM_BUILD_DRAFT);
const decode = (q: string) => decodeCustomBuildQuery(new URLSearchParams(q), rules);
const bengalisDraft = () => ({ ...draft(), civ: 'Bengalis', buildings: [{ buildingId: 82, count: 1 }], militaryProduction: [{ unitId: 1759, buildingId: 82, count: 1 }] });

describe('自定义开局目录、适配器与石料轨', () => {
  it('文明产地过滤、Generic 目录全项可校验、切文明/时代清理与防漏配 6 座上限', () => {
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

    const rAge = reconcileDraftForCivAge(ctx, { ...bengalisDraft(), ecoTechs: [202, 203], targetAge: 2, overrides: { feudalClickVils: 22, feudalAddedVils: 6, heavyBuilders: 5, phaseSplits: { dark: { food: 12, wood: 8, gold: 2, stone: 0 }, castle: { food: 14, wood: 14, gold: 8, stone: 0 } } } });
    expect([rAge.draft.buildings, rAge.draft.ecoTechs, rAge.draft.militaryProduction, rAge.draft.overrides.feudalAddedVils, rAge.draft.overrides.heavyBuilders, rAge.draft.overrides.phaseSplits]).toEqual([[], [202], [], undefined, undefined, undefined]);
    expect(rAge.notices).toContain('旧链接中的高级施工人数或阶段分民微调已下线，已改由引擎自动计算。');
    // R2-P2-1：仅含旧 phaseSplits 且切封建时先剥离遗留微调，不产生冗余城堡微调提示
    const rLegacyOnly = reconcileDraftForCivAge(ctx, { ...draft(), targetAge: 2, overrides: { phaseSplits: { castle: { food: 10, wood: 10, gold: 6, stone: 0 } } } });
    expect(rLegacyOnly.draft.overrides.phaseSplits).toBeUndefined();
    expect(rLegacyOnly.notices).toEqual(['旧链接中的高级施工人数或阶段分民微调已下线，已改由引擎自动计算。']);
    // 洁净草稿不应写入空 phaseSplits: {}，进 reconcileDraftForCivAge 零误报
    expect('phaseSplits' in draft().overrides).toBe(false);
    expect(reconcileDraftForCivAge(ctx, draft()).notices).toEqual([]);
    expect(reconcileDraftForCivAge(ctx, { ...draft(), civ: 'Armenians', buildings: [{ buildingId: 104, count: 1 }, { buildingId: 1806, count: 1 }] }).draft.buildings).toEqual([{ buildingId: 1806, count: 2 }]);

    const shortD = { ...draft(), militaryProduction: [{ unitId: 6, buildingId: 87, count: 1 }, { unitId: 7, buildingId: 87, count: 1 }] };
    expect(buildingShortfalls(shortD)).toEqual([{ buildingId: 87, needed: 2, selected: 0, missing: 2 }]);
    expect(fillBuildingShortfall(shortD, 87, '靶场').draft?.buildings).toEqual([{ buildingId: 87, count: 2 }]);
    expect(fillBuildingShortfall({ ...draft(), militaryProduction: [{ unitId: 6, buildingId: 87, count: 2 }, { unitId: 7, buildingId: 87, count: 2 }] }, 87, '靶场').draft).toBeNull();
    expect(fillBuildingShortfall({ ...draft(), buildings: [{ buildingId: 82, count: 2 }, { buildingId: 101, count: 3 }], militaryProduction: [{ unitId: 6, buildingId: 87, count: 2 }] }, 87, '靶场').draft).toBeNull();
  });

  it('plannerAdapter 稳态预览、维护木耗增量、双人口推荐值、无石料轨模板与自定义石料轨合并', () => {
    const d0 = { ...bengalisDraft(), ecoTechs: [], maintenance: false };
    expect(goalFromDraft(d0)).toMatchObject({ schemaVersion: CUSTOM_BUILD_SCHEMA_VERSION, techs: { loom: 'dark', ecoTechs: [] }, maintenance: { includeHouses: false, includeFarmReseed: false } });
    expect(goalFromDraft({ ...bengalisDraft(), tcVillagers: 0 }).steadyProduction!.some((x) => x.unitId === 83)).toBe(false);

    const pOff = previewSteadyState(ctx, d0);
    expect(pOff.ok && pOff.mode === 'plan' && pOff.steady.requiredVillagersCeil).toEqual({ food: 6, wood: 8, gold: 9, stone: 0 });

    const pOn = previewSteadyState(ctx, { ...d0, maintenance: true });
    expect(
      pOff.ok &&
        pOff.mode === 'plan' &&
        pOn.ok &&
        pOn.mode === 'plan' &&
        pOn.steady.requiredVillagersCeil.wood > pOff.steady.requiredVillagersCeil.wood,
    ).toBe(true);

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

describe('自定义 URL 编解码、骚扰预设与精简双方案对照', () => {
  it('v=1 紧凑幂等编解码、loom=0、5 标量微调往返、旧参数（mkt=c / ov=hb,sp,ps / 非预设 ev）优雅降级与容错', () => {
    const q = encodeCustomBuildQuery(bengalisDraft(), { generated: true });
    expect(q).toBe('v=1&civ=Bengalis&bld=82%3A1&prod=83%3A109%3A1%2C1759%3A82%3A1');
    expect(customBuildShareUrl(q, 'https://example.com/aoe2-analyzer/')).toBe(`https://example.com/aoe2-analyzer/#/sandbox?${q}`);
    expect(encodeCustomBuildQuery(decode(q).draft, { generated: true })).toBe(q);
    // 兼容旧 mode=custom&... 链接无损解码且零提示
    const legacyMode = decode(`mode=custom&${q}`);
    expect([legacyMode.notices, encodeCustomBuildQuery(legacyMode.draft, { generated: true })]).toEqual([[], q]);

    expect([decode(encodeCustomBuildQuery({ ...draft(), loom: 'none' }, { generated: true })).draft.loom, decode('mode=custom&v=1&loom=none').draft.loom]).toEqual(['none', 'none']);

    const full = {
      ...draft(), ecoTechs: [], maintenance: false, deer: 3 as const, dist: 7, house: false, step: 4,
      feudalTransition: { unitId: 448, buildingId: 101 as const, buildingCount: 1 as const, count: 4 },
      market: { strategy: 'sell-stone-fast-castle' as const, sellStoneLots: 2 as const, buyFoodLots: 1 as const },
      overrides: { feudalClickVils: 23, feudalAddedVils: 4, stoneStartVil: 17, goldStartVil: 21 },
    };
    const fq = encodeCustomBuildQuery(full, { generated: true, unknown: [['ref', 'x y']] });
    const fb = decode(fq);
    expect([fb.draft.ecoTechs, fb.draft.overrides, fb.unknown, hasCustomOverrides(fb.draft.overrides)]).toEqual([[], full.overrides, [['ref', 'x y']], true]);
    expect(hasCustomOverrides({ heavyBuilders: 5, phaseSplits: { dark: { food: 12, wood: 6, gold: 0, stone: 0 } } })).toBe(false);
    expect(customBuildConfigKey({ ...fb.draft, overrides: {}, step: null })).toBe(customBuildConfigKey(fb.draft));

    // issue 2050：脏态配置键覆盖核心 3 项与高级目标/规则 6 项；step 与微调仅是结果视图/二次微调，不参与过期判定。
    const baseKey = customBuildConfigKey(draft());
    const manualCases: [string, ReturnType<typeof draft>][] = [
      ['目标时代', { ...draft(), targetAge: 4 }],
      ['持续产民', { ...draft(), tcVillagers: 2 }],
      ['持续产兵', { ...draft(), militaryProduction: [{ unitId: 38, buildingId: 101, count: 1 }] }],
      ['关键落地建筑', { ...draft(), buildings: [{ buildingId: 82, count: 1 }] }],
      ['织布机', { ...draft(), loom: 'none' }],
      ['经济科技', { ...draft(), ecoTechs: [14, 202] }],
      ['推鹿数量', { ...draft(), deer: 3 }],
      ['维护木耗开关', { ...draft(), maintenance: false }],
      ['封建军事过渡', { ...draft(), feudalTransition: { unitId: 448, buildingId: 101, buildingCount: 1, count: 4 } }],
      ['市场策略', { ...draft(), market: { strategy: 'sell-stone-fast-castle', sellStoneLots: 2 } }],
    ];
    for (const [label, next] of manualCases) expect(customBuildConfigKey(next), label).not.toBe(baseKey);
    const viewOnly = { ...draft(), step: 7, overrides: { feudalClickVils: 22, stoneStartVil: 18 } };
    expect(customBuildConfigKey(viewOnly)).toBe(baseKey);
    const encodeWithoutViewKeys = (value: ReturnType<typeof draft>) => {
      const sp = new URLSearchParams(encodeCustomBuildQuery(value, { generated: false }));
      sp.delete('step');
      sp.delete('ov');
      return sp.toString();
    };
    for (const [, next] of manualCases) expect(customBuildConfigKey(next)).toBe(encodeWithoutViewKeys(next));
    expect(customBuildConfigKey(viewOnly)).toBe(encodeWithoutViewKeys(viewOnly));

    const dirty = decode('mode=custom&v=99&civ=Bengalis&age=5&bld=82:3&tech=999,203&loom=bad&prod=38:101:2,1759:82:3,83:109:3&ov=fv:99,st:17');
    expect([dirty.versionFallback, dirty.hasPlanKeys, dirty.mapRequestError?.kind, dirty.draft.targetAge, dirty.draft.buildings, dirty.draft.tcVillagers, dirty.draft.overrides]).toEqual([
      true,
      false,
      'unsupported_version',
      3,
      [{ buildingId: 82, count: 2 }],
      1,
      { stoneStartVil: 17 },
    ]);

    const trunc = decode('mode=custom&v=1&civ=Generic&bld=12:2,49:2,82:2,109:2&prod=83:109:3');
    expect([trunc.draft.buildings.reduce((s, x) => s + x.count, 0), trunc.draft.tcVillagers]).toEqual([6, 1]);
    const fourRows = decode('mode=custom&v=1&civ=Franks&age=3&prod=83:109:1,38:101:1,74:12:1,4:87:1,6:87:1');
    expect(fourRows.draft.militaryProduction.map((x) => x.unitId)).toEqual([38, 74, 4]);
    expect(fourRows.notices).toContain('分享链接中不可训练、产地错配或超出 3 条的产兵项已自动移除。');
    expect(decode('civ=Armenians&bld=104:1&prod=999999:82:1').draft).toMatchObject({ buildings: [{ buildingId: 1806, count: 1 }], tcVillagers: 1, militaryProduction: [] });
    expect([decode('prod=83:109:0').draft.tcVillagers, decode('mode=custom&civ=Bengalis').hasPlanKeys]).toEqual([1, false]);

    // AC-6：旧 mkt=c:... / ov=hb,sp,ps / 非预设 ev= 优雅剥离降级，保留合法标量与预设
    const legacy = decode(
      'mode=custom&v=1&civ=Turks&age=4&bld=87:1,49:1&prod=83:109:1,5:87:1,36:49:1&mkt=c:fm.s.s.5,cr.b.f.4&ov=fv:23,cav:6,hb:4,sp:dark.12-6-2-0,ps:castle.10-10-8-0&ev=rs:600:w:2:30,rs:630:w:4:30',
    );
    expect(legacy.draft.targetAge).toBe(4);
    expect(legacy.draft.market).toEqual({ strategy: 'none' });
    expect(legacy.draft.overrides).toEqual({ feudalClickVils: 23, castleAddedVils: 6 });
    expect(legacy.draft.harassmentEvents).toEqual([{ type: 'raid_shelter', atSec: 630, task: 'wood', count: 4, durationSec: 30 }]);
    expect(legacy.notices).toContain(LEGACY_MARKET_CUSTOM_NOTICE);
    expect(legacy.notices).toContain('旧链接中的高级施工人数或阶段分民微调已下线，已改由引擎自动计算。');
    expect(legacy.notices).toContain(LEGACY_HARASSMENT_NOTICE);

    const clamped = decode('mode=custom&v=1&civ=Saracens&bld=101:2&prod=83:109:1,38:101:2&mkt=sell-stone:2:2');
    expect([clamped.draft.market, validateCustomBuildGoal(ctx, goalFromDraft(clamped.draft)).ok]).toEqual([{ strategy: 'sell-stone-fast-castle', sellStoneLots: 2, buyFoodLots: 1 }, true]);

    const recMkt = reconcileDraftForCivAge(ctx, {
      ...draft(),
      civ: 'Saracens',
      targetAge: 2,
      buildings: [{ buildingId: 101, count: 1 }],
      militaryProduction: [{ unitId: 448, buildingId: 101, count: 1 }],
      market: { strategy: 'custom', orders: [{ timing: 'castle-research', resource: 'Stone', direction: 'sell', lots: 1 }] },
      overrides: { heavyBuilders: 6, phaseSplits: { dark: { food: 12, wood: 6, gold: 0, stone: 0 } } },
    });
    expect(recMkt.draft.market).toEqual({ strategy: 'none' });
    expect(recMkt.draft.overrides).toEqual({});
    expect(recMkt.notices).toContain(LEGACY_MARKET_CUSTOM_NOTICE);
    expect(recMkt.notices).toContain('旧链接中的高级施工人数或阶段分民微调已下线，已改由引擎自动计算。');
  });

  it('harassmentPresets 3 选预设适配器与 buildAdvancedSummaryPills 6 组摘要胶囊边界', () => {
    expect(matchHarassmentPresetId({ type: 'gold_relocate', atSec: 720, campStrategy: 'build_camp' })).toBe('gold-relocate-camp-1200');
    expect(matchHarassmentPresetId({ type: 'gold_relocate', atSec: 720, campStrategy: 'walk_tc', targetSite: 'secondary' })).toBe('gold-relocate-tc-1200');
    expect(matchHarassmentPresetId({ type: 'gold_relocate', atSec: 720, campStrategy: 'build_camp', targetSite: 'third' })).toBeNull();
    expect(matchHarassmentPresetId({ type: 'gold_relocate', atSec: 720, campStrategy: 'build_camp', secondaryGoldToTcTiles: 15 })).toBeNull();

    // 互斥二选一 + 独立开关 + 幂等顺序
    const withRaid = toggleHarassmentPreset([], 'scout-wood-1030');
    const withBoth = toggleHarassmentPreset(withRaid, 'gold-relocate-camp-1200');
    const swappedGold = toggleHarassmentPreset(withBoth, 'gold-relocate-tc-1200');
    expect(activeHarassmentPresetIds(swappedGold)).toEqual(['scout-wood-1030', 'gold-relocate-tc-1200']);
    expect(summarizeActiveHarassmentPills(swappedGold)).toEqual(['10:30 斥候冲林', '12:00 转次金回 TC']);
    expect(toggleHarassmentPreset(swappedGold, 'gold-relocate-tc-1200')).toEqual(withRaid);

    // 乱序双合法预设零误报不写回；互斥双转金/三金/纯非法降级清理
    const validReversed = decodePresetHarassmentParam('gr:720:c,rs:630:w:4:30');
    expect([validReversed.notices, validReversed.shouldCleanUrl, validReversed.events.length]).toEqual([[], false, 2]);
    const conflictGold = decodePresetHarassmentParam('gr:720:c,gr:720:t');
    expect([conflictGold.notices, conflictGold.shouldCleanUrl, conflictGold.cleanEncoded]).toEqual([[LEGACY_HARASSMENT_NOTICE], true, 'gr:720:c']);
    const thirdGold = decodePresetHarassmentParam('gr:720:c:3');
    expect([thirdGold.notices, thirdGold.shouldCleanUrl, thirdGold.cleanEncoded]).toEqual([[LEGACY_HARASSMENT_NOTICE], true, '']);
    const pureBad = decodePresetHarassmentParam('rs:600:w:2:30');
    expect([pureBad.notices, pureBad.shouldCleanUrl, pureBad.cleanEncoded]).toEqual([[LEGACY_HARASSMENT_NOTICE], true, '']);
    expect(filterHarassmentToPresets([
      { type: 'gold_relocate', atSec: 720, campStrategy: 'build_camp', targetSite: 'secondary' },
      { type: 'gold_relocate', atSec: 720, campStrategy: 'walk_tc', targetSite: 'secondary' },
    ]).dropped).toBe(true);

    // buildAdvancedSummaryPills：默认空、P2-4 边界（[14, 202] -> 马轭 vs [14] -> 经济科技 1 项）、6 组全开顺序
    expect(buildAdvancedSummaryPills(draft(), CORE)).toEqual([]);
    expect(buildAdvancedSummaryPills({ ...draft(), ecoTechs: [14, 202] }, CORE).map((p) => p.label)).toEqual(['马轭']);
    expect(buildAdvancedSummaryPills({ ...draft(), ecoTechs: [14] }, CORE).map((p) => p.label)).toEqual(['经济科技 1 项']);
    expect(buildAdvancedSummaryPills({ ...draft(), ecoTechs: [] }, CORE).map((p) => p.label)).toEqual(['无经济科技']);
    const allPills = buildAdvancedSummaryPills(
      {
        ...draft(),
        mapId: 'arena',
        herd: 'cow',
        loom: 'none',
        ecoTechs: [14, 202, 203],
        deer: 3,
        dist: 7,
        house: false,
        maintenance: false,
        feudalTransition: { unitId: 448, buildingId: 101 as const, buildingCount: 1 as const, count: 4 },
        horizonMin: 25,
        market: { strategy: 'sell-stone-fast-castle', sellStoneLots: 2 },
        harassmentEvents: withRaid,
      },
      CORE,
    );
    expect(allPills.map((p) => p.label)).toEqual([
      '不开织布机',
      '经济科技 3 项',
      '7 牛',
      '推 3 鹿',
      '走距 7 格',
      '不自动造房',
      '不计维护木耗',
      '封建过渡 斥候骑兵 ×4',
      '延展至 25:00',
      '卖石抢升城',
      '10:30 斥候冲林',
    ]);
  });

  it('countDraftOverrides、sandboxLegacyKeys 白名单、孤立 v 防误求解与单方案边界归并', () => {
    expect(countDraftOverrides(undefined)).toBe(0);
    expect(countDraftOverrides({})).toBe(0);
    expect(countDraftOverrides({ feudalClickVils: 22, goldStartVil: 18 })).toBe(2);
    expect(countDraftOverrides({ feudalClickVils: 22, phaseSplits: { dark: { food: 12 } } })).toBe(2);

    expect(SANDBOX_LEGACY_AB_B_KEYS).toHaveLength(18);
    expect(SANDBOX_LEGACY_CLASSIC_KEYS).toEqual(['bo', 'b_bo', 'b_kind', 'view', 'var']);
    expect(SANDBOX_FUTURE_EXTENSION_KEYS).toEqual(['tc', 'b_tc']);
    expect(SANDBOX_CUSTOM_TARGET_KEYS).toHaveLength(12);

    expect(hasPendingSandboxLegacyClean(new URLSearchParams('mode=ab'))).toBe(true);
    expect(hasPendingSandboxLegacyClean(new URLSearchParams('mode=templates&bo=drush-fc'))).toBe(true);
    expect(hasPendingSandboxLegacyClean(new URLSearchParams('b_civ=Mayans'))).toBe(true);
    expect(hasPendingSandboxLegacyClean(new URLSearchParams('mode=custom&v=1&civ=Franks'))).toBe(false);
    expect(hasPendingSandboxLegacyClean(new URLSearchParams('v=1&civ=Franks&bld=101:2'))).toBe(false);

    // 孤立 v=1 防误求解：含 mode=ab / b_* / bo 时排除孤立 v，仅看 SANDBOX_CUSTOM_TARGET_KEYS
    expect(decode('v=1').hasPlanKeys).toBe(true);
    expect(decode('mode=ab&v=1&b_civ=Mayans').hasPlanKeys).toBe(false);
    expect(decode('mode=ab&v=1&bo=drush-fc&b_civ=Mayans').hasPlanKeys).toBe(false);
    expect(decode('mode=ab&v=1&civ=Franks&bld=101:2&b_civ=Mayans').hasPlanKeys).toBe(true);

    // 归并原 sandboxAb.test.ts 单方案边界：hz 上夹、Cumans 封建双 TC、忽略 b_civ 且透传 tc 与 unknown、/builds pageKey
    const hzClamped = decode('v=1&age=3&hz=45');
    expect(hzClamped.draft.horizonMin).toBe(30);
    expect(hzClamped.notices.some((n) => n.includes('超出范围'))).toBe(true);

    const cumansFeudal = decode('v=1&civ=Cumans&age=2&bld=109:2&prod=83:109:2&hz=20');
    expect(cumansFeudal.draft.buildings).toEqual([{ buildingId: 109, count: 1 }]);
    expect(cumansFeudal.draft.tcVillagers).toBe(2);
    expect(cumansFeudal.draft.horizonMin).toBe(20);

    const raw = decode('mode=custom&civ=Franks&b_civ=Bengalis&tc=3&hz=25&x=keep');
    const reencoded = new URLSearchParams(encodeCustomBuildQuery(raw.draft, { unknown: raw.unknown, preservedFutureParams: raw.preservedFutureParams }));
    expect(reencoded.has('b_civ')).toBe(false);
    expect(reencoded.get('tc')).toBe('3');
    expect(reencoded.get('x')).toBe('keep');
    expect(pageKey('/builds', '?mode=ab&bo=scouts-18')).toBe('/sandbox');
  });

  it('历史 opp 参数静默剥离：不弹废弃横幅、保留 v=1 求解、双端防回流与伴随 mode=ab 清洗', () => {
    expect(SANDBOX_SILENT_STRIP_KEYS).toEqual(['opp']);
    expect(hasPendingSandboxLegacyClean(new URLSearchParams('map=arena&opp=Byzantines'))).toBe(false);
    expect(hasPendingSandboxLegacyClean(new URLSearchParams('opp=Franks'))).toBe(false);

    const noV = decode('map=arena&opp=Byzantines&tab=castle');
    expect([noV.notices, noV.hasPlanKeys, noV.unknown, noV.preservedFutureParams]).toEqual([[], false, [['tab', 'castle']], []]);
    expect(encodeCustomBuildQuery(noV.draft, { generated: true, unknown: noV.unknown, preservedFutureParams: noV.preservedFutureParams })).toBe('v=1&map=arena&tab=castle');

    const withV = decode('v=1&civ=Turks&map=arena&opp=Byzantines&tab=castle');
    expect([withV.notices, withV.hasPlanKeys, withV.unknown]).toEqual([[], true, [['tab', 'castle']]]);
    expect(encodeCustomBuildQuery(withV.draft, { generated: true, unknown: withV.unknown })).toBe('v=1&civ=Turks&map=arena&tab=castle');

    const dup = decode('map=arena&opp=Byzantines&opp=Franks&extra=one&extra=two&b_tc=3');
    expect([dup.notices, dup.unknown, dup.preservedFutureParams]).toEqual([[], [['extra', 'one'], ['extra', 'two']], [['b_tc', '3']]]);
    expect(encodeCustomBuildQuery(dup.draft, { generated: true, unknown: dup.unknown, preservedFutureParams: dup.preservedFutureParams })).toBe('v=1&map=arena&b_tc=3&extra=one&extra=two');

    const oppOnly = decode('opp=Franks');
    expect([oppOnly.notices, oppOnly.unknown]).toEqual([[], []]);
    expect(encodeCustomBuildQuery(oppOnly.draft, { generated: true, unknown: oppOnly.unknown })).toBe('v=1');

    expect(buildCleanedSandboxSearchParams(new URLSearchParams('mode=ab&map=arena&opp=Byzantines&tab=castle')).toString()).toBe('map=arena&tab=castle');
    expect(encodeCustomBuildQuery({ ...draft(), mapId: 'arena' }, { generated: true, unknown: [['opp', 'Franks'], ['tab', 'castle']] })).toBe('v=1&map=arena&tab=castle');
  });

  it('resolveSandboxProductionHandoff 守卫：5 国、Generic、非法输入、isMapSwitching、空队列回退与化学拦截（issue 2620）', () => {
    const ctx = { core: CORE, trees };
    const baseOk = {
      ctx,
      blocked: false,
      isDirty: false,
      isSolving: false,
      isMapSwitching: false,
      previewInvalid: false,
      solverError: false,
      resultStatus: 'feasible' as const,
    };

    const franks = resolveSandboxProductionHandoff({
      ...baseOk,
      draft: decode('v=1&civ=Franks&age=3&bld=109:2&tech=202&prod=83:109:2,38:101:1').draft,
    });
    expect(franks).toEqual({
      kind: 'ready',
      href: '/production?civ=Franks&age=3&rows=83%3A109%3A2%2C38%3A101%3A1&techs=202',
      usedFallbackTc: false,
    });

    const armenians = resolveSandboxProductionHandoff({
      ...baseOk,
      draft: decode('v=1&civ=Armenians&age=3&bld=109:2&tech=202,203&prod=83:109:3').draft,
    });
    expect(armenians.kind).toBe('ready');
    if (armenians.kind === 'ready') expect(armenians.href).toContain('techs=202%2C203');

    const generic = resolveSandboxProductionHandoff({
      ...baseOk,
      draft: decode('v=1').draft,
    });
    expect(generic).toMatchObject({ kind: 'disabled', reason: 'generic_civ' });

    const dirty = resolveSandboxProductionHandoff({
      ...baseOk,
      isDirty: true,
      blocked: true,
      draft: decode('v=1&civ=Franks').draft,
    });
    expect(dirty).toMatchObject({ kind: 'disabled', reason: 'dirty' });

    const invalidInput = resolveSandboxProductionHandoff({
      ...baseOk,
      previewInvalid: true,
      blocked: true,
      draft: decode('v=1&civ=Franks').draft,
    });
    expect(invalidInput).toMatchObject({ kind: 'disabled', reason: 'invalid_input' });

    const switching = resolveSandboxProductionHandoff({
      ...baseOk,
      isMapSwitching: true,
      blocked: true,
      draft: decode('v=1&civ=Franks').draft,
    });
    expect(switching).toMatchObject({ kind: 'disabled', reason: 'solving' });

    const noTech = resolveSandboxProductionHandoff({
      ...baseOk,
      draft: { ...decode('v=1&civ=Britons&age=3&prod=83:109:2').draft, ecoTechs: [] },
    });
    expect(noTech.kind).toBe('ready');
    if (noTech.kind === 'ready') expect(noTech.href).not.toContain('techs=');

    const fallbackTc = resolveSandboxProductionHandoff({
      ...baseOk,
      draft: { ...decode('v=1&civ=Khmer&age=3').draft, tcVillagers: 0, militaryProduction: [] },
    });
    expect(fallbackTc).toMatchObject({ kind: 'ready', usedFallbackTc: true });
    if (fallbackTc.kind === 'ready') expect(fallbackTc.href).toContain('rows=83%3A109%3A1');

    // 法兰克帝王未勾化学（47）携带火枪手（5:87:1）拦截；土耳其免化学放行
    const franksHandCannon = resolveSandboxProductionHandoff({
      ...baseOk,
      draft: {
        ...decode('v=1&civ=Franks&age=4&tech=202').draft,
        militaryProduction: [{ unitId: 5, buildingId: 87, count: 1 }],
      },
    });
    expect(franksHandCannon).toMatchObject({ kind: 'disabled', reason: 'invalid_queue' });

    const turksHandCannon = resolveSandboxProductionHandoff({
      ...baseOk,
      draft: {
        ...decode('v=1&civ=Turks&age=4&tech=202').draft,
        militaryProduction: [{ unitId: 5, buildingId: 87, count: 1 }],
      },
    });
    expect(turksHandCannon.kind).toBe('ready');
  });

  it('三国唯一英雄按 trainLimit 禁选、旧链回落 1TC 并给出双提示，以及 5 国文明免费标记统一', () => {
    for (const [civ, heroId] of [['Wei', 1954], ['Shu', 1966], ['Wu', 1978]] as const) {
      const cat = createCustomBuildCatalog({ core: CORE, trees }, civ, 4);
      expect(cat.units.some((u) => u.unitId === heroId), `${civ} ${heroId}`).toBe(false);
      expect(isProductionAllowed({ core: CORE, trees }, civ, 4, heroId, 82)).toBe(false);
      const dec = decode(`v=1&civ=${civ}&age=4&prod=${heroId}:82:2`);
      expect(dec.draft.militaryProduction).toEqual([]);
      expect(dec.draft.tcVillagers).toBe(1);
      expect(dec.notices).toHaveLength(2);
    }
    const edgeCases: [string, 3 | 4, number, number][] = [
      ['Wei', 4, 1954, 82], ['Wei', 3, 1954, 82], ['Franks', 4, 1954, 82],
      ['Wei', 4, 1954, 101], ['Shu', 4, 1966, 82], ['Wu', 4, 1978, 82],
    ];
    for (const [civ, targetAge, unitId, buildingId] of edgeCases) {
      const res = validateCustomBuildGoal(ctx, { civ, targetAge, steadyProduction: [{ unitId, buildingId, count: 1 }] });
      expect(res.ok, `${civ} ${targetAge} ${unitId}@${buildingId}`).toBe(false);
      if (!res.ok) {
        expect(res.errors[0]).toMatchObject({
          code: 'unavailable_unit',
          field: 'steadyProduction[0]',
          messageZh: `${civ} 不能在建筑 ${buildingId} 持续训练单位 ${unitId}。`,
        });
      }
    }
    const freeIds = (civ: string) =>
      createCustomBuildCatalog({ core: CORE, trees }, civ, 4).techs.filter((t) => t.free).map((t) => t.techId).sort((a, b) => a - b);
    expect(freeIds('Franks')).toEqual([12, 13, 14]);
    expect(freeIds('Vikings')).toEqual([213, 249]);
    expect(freeIds('Bohemians')).toEqual([55, 182, 278, 279]);
    expect(freeIds('Burmese')).toEqual([202, 203, 221]);
    expect(freeIds('Muisca')).toEqual([15]);
  });
});
