import { describe, expect, it } from 'vitest';
import { buildOrders } from '../../src/data/buildOrders';
import { CORE } from '../../src/data/core';
import { ECO } from '../../src/data/eco';
import { getMapPhysicalModel } from '../../src/data/mapModels';
import { extractMapSiteDistances, mapNominalMineCaps } from '../../src/domain/buildMapEnv';
import { simulateBuild, type UpgradeData } from '../../src/domain/buildSim';
import { validateCustomBuildGoal } from '../../src/domain/customBuildPlanner';
import { extractSandboxSnapshotAt } from '../../src/domain/sandboxSnapshot';
import { canonicalMetaKey, pageKey } from '../../src/domain/sharePage';
import type { Trees } from '../../src/domain/types';
import {
  compareCompactBuilds,
  formatCountDiff,
  formatIdleDiff,
  formatTimeDiff,
  symmetricRound,
} from '../../src/features/builds/custom/buildCompare';
import { snapshotFromTemplate } from '../../src/features/builds/custom/buildCompareSlots';
import {
  createCustomBuildCatalog,
  CUSTOM_BUILD_PRESETS,
  milestoneBuildingMax,
  reconcileDraftForCivAge,
  resolvePresetDraft,
  rulesForCustomBuild,
} from '../../src/features/builds/custom/customBuildCatalog';
import {
  cloneCustomBuildDraft,
  decodeCustomBuildQuery,
  DEFAULT_CUSTOM_BUILD_DRAFT,
  encodeCustomBuildQuery,
  hasCustomOverrides,
} from '../../src/features/builds/custom/customBuildCodec';
import { LEGACY_MARKET_CUSTOM_NOTICE } from '../../src/features/builds/custom/customBuildCodecAdvanced';
import {
  buildSideMobileSummary,
  calcBasisOfSide,
  cloneSandboxSide,
  decodeSandboxAbQuery,
  encodeSandboxAbQuery,
  formatSandboxSideShortLabel,
  resetVariantToBaseline,
  SANDBOX_AB_B_KEYS,
  SANDBOX_FUTURE_EXTENSION_KEYS,
  snapshotFromSandboxSide,
  summarizeSandboxSideDiff,
  type SandboxAbState,
  type SandboxSideConfig,
} from '../../src/features/builds/custom/sandboxAb';
import { buildMacroPresetAbState } from '../../src/features/builds/custom/sandboxMacroPresets';
import { LEGACY_HARASSMENT_NOTICE } from '../../src/features/builds/harassmentPresets';
import treesJson from '../../data/game/trees.json';

const TREES = treesJson as unknown as Trees;
const CTX = { core: CORE, trees: TREES };
const PLANNER_CTX = { core: CORE, trees: TREES, eco: ECO };
const RULES_FOR = rulesForCustomBuild(CTX);
const UPS = Object.fromEntries(CORE.units.filter((u) => u.up).map((u) => [u.id, u.up])) as UpgradeData;

const invertDiffText = (s: string) => {
  const t = s.trim();
  if (t === '持平' || t === '—' || t === '目标时代不同' || t === '口径不同不硬减') return t;
  return t
    .replace(/B 早 /g, '__E__')
    .replace(/B 晚 /g, 'B 早 ')
    .replace(/__E__/g, 'B 晚 ')
    .replace(/B 多 /g, '__M__')
    .replace(/B 少 /g, 'B 多 ')
    .replace(/__M__/g, 'B 少 ')
    .replace(/B ([+-])(?=[\d,])/g, (_, sign: string) => `B ${sign === '+' ? '-' : '+'}`);
};

const invertTone = (t: 'good' | 'warn' | 'neutral') => (t === 'good' ? 'warn' : t === 'warn' ? 'good' : 'neutral');

describe('sandboxAb: zero-drift snapshots, compact compare, symmetric rounding, short labels & URL codec', () => {
  it('snapshotFromTemplate matches simulateBuild with zero drift and Franks vs Bengalis 23+2 delta is B earlier 0:16', () => {
    for (const bo of buildOrders) {
      const snap = snapshotFromTemplate(PLANNER_CTX, bo.id, 'Franks', { mapId: null, tier: 'typical', dist: 7, house: false })!;
      const tl = simulateBuild(bo, 'Franks', ECO, UPS, { walkTiles: 7, autoHouses: false }, { includeAgeClickPop: true });
      expect(snap.ages.feudal).toBe(tl.ageUps.find((a) => a.age === 'feudal')?.reachAt ?? null);
      expect(snap.ages.castle).toBe(tl.ageUps.find((a) => a.age === 'castle')?.reachAt ?? null);
      expect(snap.tcIdleSec).toBe(tl.tcIdleTotal);
    }
    const arena = getMapPhysicalModel('arena')!;
    const aSnap = snapshotFromTemplate(PLANNER_CTX, 'fast-castle-boom', 'Bengalis', { mapId: 'arena', tier: 'max', dist: 4, house: true })!;
    const aTl = simulateBuild(
      buildOrders.find((b) => b.id === 'fast-castle-boom')!,
      'Bengalis',
      ECO,
      UPS,
      { walkTiles: 4, autoHouses: true, siteDistances: extractMapSiteDistances(arena, 'max')! },
      { includeAgeClickPop: true, mineCaps: mapNominalMineCaps(arena) ?? undefined },
    );
    expect(aSnap.ages.castle).toBe(aTl.ageUps.find((a) => a.age === 'castle')?.reachAt ?? null);
    expect(aSnap.mineReport).not.toBeNull();

    const sA = snapshotFromSandboxSide(PLANNER_CTX, { kind: 'preset', boId: 'fast-castle-boom', civ: 'Franks', mapId: null, tier: 'typical', dist: 4, house: true })!;
    const sB = snapshotFromSandboxSide(PLANNER_CTX, { kind: 'preset', boId: 'fast-castle-boom', civ: 'Bengalis', mapId: null, tier: 'typical', dist: 4, house: true })!;
    const cmp = compareCompactBuilds({ slotA: sA, slotB: sB, snapA: null, snapB: null, core: CORE, syncClockSec: null });
    expect(cmp.rows.find((r) => r.id === 'age-3')!.diff).toBe('B 早 0:16');
    expect(cmp.rows.length).toBeGreaterThanOrEqual(6);
    expect(cmp.rows.length).toBeLessThanOrEqual(8);
  });

  it('enforces half-integer anti-symmetry in symmetricRound / formatTimeDiff / formatIdleDiff / formatCountDiff', () => {
    for (const v of [0.5, 1.5, 2.5, 12.5]) {
      expect(symmetricRound(v, 0)).toBe(-symmetricRound(-v, 0));
    }
    expect(Object.is(symmetricRound(-0.0001, 1), 0)).toBe(true);
    expect(symmetricRound(0.05, 1)).toBe(0.1);
    expect(symmetricRound(-0.05, 1)).toBe(-0.1);

    const td1 = formatTimeDiff(10, 10.5);
    const td2 = formatTimeDiff(10.5, 10);
    expect([td1, td2]).toEqual([
      { text: 'B 晚 0:01', tone: 'warn' },
      { text: 'B 早 0:01', tone: 'good' },
    ]);

    const id1 = formatIdleDiff(10, 10.5);
    const id2 = formatIdleDiff(10.5, 10);
    expect([id1, id2]).toEqual([
      { text: 'B 多 0:01', tone: 'warn' },
      { text: 'B 少 0:01', tone: 'good' },
    ]);

    expect([formatCountDiff(10, 10.5, '民'), formatCountDiff(10.5, 10, '民')]).toEqual([
      { text: 'B +1 民', tone: 'neutral' },
      { text: 'B -1 民', tone: 'neutral' },
    ]);
    expect([formatCountDiff(10, 11.5, '处', true), formatCountDiff(11.5, 10, '处', true)]).toEqual([
      { text: 'B 多 2 处', tone: 'warn' },
      { text: 'B 少 2 处', tone: 'good' },
    ]);
  });

  it('summarizeSandboxSideDiff isolates civ cascades, single-line summary, resetVariantToBaseline & short-label disambiguation', () => {
    const bengalisRatha = resolvePresetDraft(CTX, CUSTOM_BUILD_PRESETS.find((p) => p.id === 'bengalis-ratha')!, 'Bengalis');
    const sideA: SandboxSideConfig = { kind: 'custom', draft: cloneCustomBuildDraft(bengalisRatha) };
    expect(summarizeSandboxSideDiff(CTX, sideA, cloneSandboxSide(sideA))).toMatchObject({
      hasDiff: false,
      cascade: [],
      targetChanged: false,
      cascadeSummaryZh: null,
    });

    const sideBFranks: SandboxSideConfig = { kind: 'custom', draft: { ...cloneCustomBuildDraft(bengalisRatha), civ: 'Franks', militaryProduction: [] } };
    const civDiff = summarizeSandboxSideDiff(CTX, sideA, sideBFranks);
    expect(civDiff.hasDiff).toBe(true);
    expect(civDiff.targetChanged).toBe(true);
    expect(civDiff.cascade.some((c) => c.kind === 'removed_unit' && c.affectsTarget)).toBe(true);
    expect(civDiff.cascade.some((c) => c.kind === 'free_tech_diff' && c.textZh.includes('马轭'))).toBe(true);
    expect(civDiff.cascadeSummaryZh).toContain('文明差异自动适配：');
    expect(civDiff.cascadeSummaryZh).toContain('等共');

    const turkDiff = summarizeSandboxSideDiff(
      CTX,
      { kind: 'custom', draft: { ...cloneCustomBuildDraft(DEFAULT_CUSTOM_BUILD_DRAFT), civ: 'Generic', targetAge: 4 } },
      { kind: 'custom', draft: { ...cloneCustomBuildDraft(DEFAULT_CUSTOM_BUILD_DRAFT), civ: 'Turks', targetAge: 4 } },
    );
    expect(turkDiff.cascade.some((c) => c.textZh.includes('化学'))).toBe(false);

    const armDiff = summarizeSandboxSideDiff(
      CTX,
      { kind: 'custom', draft: { ...cloneCustomBuildDraft(DEFAULT_CUSTOM_BUILD_DRAFT), buildings: [{ buildingId: 104, count: 1 }], militaryProduction: [{ unitId: 125, buildingId: 104, count: 1 }] } },
      { kind: 'custom', draft: { ...cloneCustomBuildDraft(DEFAULT_CUSTOM_BUILD_DRAFT), civ: 'Armenians', buildings: [{ buildingId: 1806, count: 1 }], militaryProduction: [{ unitId: 125, buildingId: 1806, count: 1 }] } },
    );
    expect(armDiff.targetChanged).toBe(false);
    expect(armDiff.cascade.some((c) => c.kind === 'normalized_building')).toBe(true);

    const st: SandboxAbState = { sideA, sideB: sideBFranks, preservedFutureParams: [], unknownParams: [] };
    const reset = resetVariantToBaseline(st);
    expect(summarizeSandboxSideDiff(CTX, reset.sideA, reset.sideB).hasDiff).toBe(false);
    expect(calcBasisOfSide(sideA)).toEqual({ kind: 'custom_solved', labelZh: '自由推演求解' });
    expect(calcBasisOfSide({ kind: 'preset', boId: 'scouts-18', civ: 'Franks', mapId: null, tier: 'typical', dist: 4, house: true })).toEqual({
      kind: 'preset_steps',
      labelZh: '经典步骤实算',
    });

    // 同文明双方案短标签消歧（1TC vs 3TC、地图/档位、双骚扰子集碰撞 R2-P2-1、时长/时代/市场）
    const macro1 = buildMacroPresetAbState(CTX, 'castle-1tc-knights-vs-3tc-boom')!;
    expect(formatSandboxSideShortLabel(CTX, macro1.sideA, macro1.sideB)).toBe('法兰克 · 1TC 2骑士');
    expect(formatSandboxSideShortLabel(CTX, macro1.sideB, macro1.sideA)).toBe('法兰克 · 3TC 产民');

    const fcName = buildOrders.find((b) => b.id === 'fast-castle-boom')!.name.zh;
    const basePreset: SandboxSideConfig = { kind: 'preset', boId: 'fast-castle-boom', civ: 'Franks', mapId: 'arena', tier: 'min', dist: 4, house: true };
    const sameMapOtherTier: SandboxSideConfig = { ...basePreset, tier: 'max' };
    expect(formatSandboxSideShortLabel(CTX, basePreset, sameMapOtherTier)).toBe(`法兰克 · ${fcName} · 竞技场·偏近`);
    expect(formatSandboxSideShortLabel(CTX, sameMapOtherTier, basePreset)).toBe(`法兰克 · ${fcName} · 竞技场·偏远`);

    const raidOnly: SandboxSideConfig = { ...basePreset, harassmentEvents: [{ type: 'raid_shelter', atSec: 630, task: 'wood', count: 4, durationSec: 30 }] };
    const raidAndGold: SandboxSideConfig = {
      ...basePreset,
      harassmentEvents: [
        { type: 'raid_shelter', atSec: 630, task: 'wood', count: 4, durationSec: 30 },
        { type: 'gold_relocate', atSec: 720, campStrategy: 'build_camp', targetSite: 'secondary' },
      ],
    };
    expect(formatSandboxSideShortLabel(CTX, raidOnly, basePreset)).toContain('受骚扰');
    expect(formatSandboxSideShortLabel(CTX, basePreset, raidOnly)).toContain('无骚扰');
    expect(formatSandboxSideShortLabel(CTX, raidAndGold, raidOnly)).toBe(`法兰克 · ${fcName} · 10:30 斥候冲林+12:00 转次金补营`);
    expect(formatSandboxSideShortLabel(CTX, raidOnly, raidAndGold)).toBe(`法兰克 · ${fcName} · 10:30 斥候冲林`);
    expect(buildSideMobileSummary(macro1.sideA)).toContain('法兰克');
    expect(buildSideMobileSummary(macro1.sideA)).toContain('至 25:00');
  });

  it('compareCompactBuilds handles macro 7-8 rows, standard 6-8 rows, nullable snapshots, age/basis mismatch & full-row anti-symmetry', () => {
    const macro1 = buildMacroPresetAbState(CTX, 'castle-1tc-knights-vs-3tc-boom')!;
    const slotA = snapshotFromSandboxSide(PLANNER_CTX, macro1.sideA)!;
    const slotB = snapshotFromSandboxSide(PLANNER_CTX, macro1.sideB)!;
    expect(slotA.calcBasisLabel).toBe('自由推演求解');
    expect(slotB.calcBasisLabel).toBe('自由推演求解');

    const snapA = extractSandboxSnapshotAt(slotA.timeline!, 1500, { civ: 'Franks' });
    const snapB = extractSandboxSnapshotAt(slotB.timeline!, 1500, { civ: 'Franks' });
    const repAB = compareCompactBuilds({ slotA, slotB, snapA, snapB, core: CORE, syncClockSec: 1500 });
    const repBA = compareCompactBuilds({ slotA: slotB, slotB: slotA, snapA: snapB, snapB: snapA, core: CORE, syncClockSec: 1500 });
    expect(repAB.mode).toBe('macro');
    expect(repAB.rows).toHaveLength(7);
    for (let i = 0; i < repAB.rows.length; i++) {
      expect([repBA.rows[i]!.diff, repBA.rows[i]!.tone]).toEqual([invertDiffText(repAB.rows[i]!.diff), invertTone(repAB.rows[i]!.tone)]);
    }

    // P2-1：snapA / snapB 为 null（不可行方案）仍正常输出 6-8 行，缺快照格优雅回退
    const nullSnapRep = compareCompactBuilds({ slotA, slotB, snapA: null, snapB: null, core: CORE, syncClockSec: null });
    expect(nullSnapRep.mode).toBe('standard');
    expect(nullSnapRep.rows.length).toBeGreaterThanOrEqual(6);
    expect(nullSnapRep.rows.length).toBeLessThanOrEqual(8);
    expect(nullSnapRep.rows.find((r) => r.id === 'army-end')).toMatchObject({ valueA: '未达到', valueB: '未达到', diff: '—' });

    // 跨目标时代 + 跨口径保护
    const feudalTpl = snapshotFromSandboxSide(PLANNER_CTX, { kind: 'preset', boId: 'scouts-18', civ: 'Franks', mapId: null, tier: 'typical', dist: 4, house: true })!;
    const crossRep = compareCompactBuilds({ slotA: feudalTpl, slotB: slotA, snapA: null, snapB: null, core: CORE, syncClockSec: null });
    expect(crossRep.basisMismatch).toBe(true);
    expect(crossRep.rows.find((r) => r.id === 'stock-target')!.diff).toBe('目标时代不同');
    expect(crossRep.rows.find((r) => r.id === 'villagers-split')!.diff).toBe('口径不同不硬减');
  }, 20_000);

  it('roundtrips default-reset b_*, cross-kind, hz/b_hz, dual-track legacy degradation, Cumans, pageKey & macro presets', () => {
    expect(SANDBOX_AB_B_KEYS).toHaveLength(20);
    expect(SANDBOX_FUTURE_EXTENSION_KEYS).toEqual(['tc', 'b_tc']);

    const nonDefaultA: SandboxSideConfig = {
      kind: 'custom',
      draft: {
        ...cloneCustomBuildDraft(DEFAULT_CUSTOM_BUILD_DRAFT),
        civ: 'Bengalis',
        mapId: 'arena',
        tier: 'max',
        herd: 'cow',
        buildings: [{ buildingId: 82, count: 1 }],
        ecoTechs: [],
        loom: 'none',
        militaryProduction: [{ unitId: 1759, buildingId: 82, count: 1 }],
        feudalTransition: { unitId: 74, buildingId: 12, buildingCount: 1, count: 3 },
        market: { strategy: 'buy-stone-castle', buyStoneLots: 2 },
        maintenance: false,
        deer: 2,
        dist: 7,
        house: false,
        overrides: { feudalClickVils: 24 },
      },
    };
    const defaultB: SandboxSideConfig = { kind: 'custom', draft: cloneCustomBuildDraft(DEFAULT_CUSTOM_BUILD_DRAFT) };
    const st: SandboxAbState = { sideA: nonDefaultA, sideB: defaultB, preservedFutureParams: [['tc', '3'], ['b_tc', '1']], unknownParams: [['utm', 'test']] };
    const sp = new URLSearchParams(encodeSandboxAbQuery(st));
    for (const [k, v] of [['b_civ', 'Generic'], ['b_map', 'generic'], ['b_bld', 'none'], ['b_tech', '202'], ['b_loom', 'dark'], ['b_ov', 'none']]) {
      expect(sp.get(k!)).toBe(v);
    }
    const dec = decodeSandboxAbQuery(sp, RULES_FOR, CTX);
    expect(dec.notices).toEqual([]);
    expect(dec.state.preservedFutureParams).toEqual(st.preservedFutureParams);
    expect(dec.state.sideB.kind === 'custom' && hasCustomOverrides(dec.state.sideB.draft.overrides)).toBe(false);

    // Pitfall #2：经典开局 A/B 旧 ev/b_ev 非预设剥离降级，b_ev= 与 b_ev=none 清空零误报
    const legacyPresetAb = decodeSandboxAbQuery(
      new URLSearchParams('mode=ab&v=1&bo=fast-castle-boom&ev=rs:600:w:2:30,rs:630:w:4:30&b_ev=gr:720:c:3'),
      RULES_FOR,
      CTX,
    );
    expect(legacyPresetAb.notices).toContain(LEGACY_HARASSMENT_NOTICE);
    expect(legacyPresetAb.state.sideA.kind === 'preset' && legacyPresetAb.state.sideA.harassmentEvents).toEqual([
      { type: 'raid_shelter', atSec: 630, task: 'wood', count: 4, durationSec: 30 },
    ]);
    expect(legacyPresetAb.state.sideB.kind === 'preset' && legacyPresetAb.state.sideB.harassmentEvents).toBeUndefined();

    const clearBEmpty = decodeSandboxAbQuery(new URLSearchParams('mode=ab&v=1&bo=fast-castle-boom&ev=rs:630:w:4:30&b_ev='), RULES_FOR, CTX);
    const clearBNone = decodeSandboxAbQuery(new URLSearchParams('mode=ab&v=1&bo=fast-castle-boom&ev=rs:630:w:4:30&b_ev=none'), RULES_FOR, CTX);
    expect([clearBEmpty.notices, clearBNone.notices]).toEqual([[], []]);
    expect(clearBEmpty.state.sideB.kind === 'preset' && clearBEmpty.state.sideB.harassmentEvents).toBeUndefined();
    expect(clearBNone.state.sideB.kind === 'preset' && clearBNone.state.sideB.harassmentEvents).toBeUndefined();

    // 自定义 A/B 旧 mkt=c / ov=hb,ps / b_ev 非预设同步优雅降级，保留 fv:23
    const legacyCustomAb = decodeSandboxAbQuery(
      new URLSearchParams('mode=ab&v=1&civ=Franks&mkt=c:fm.s.s.5&ov=fv:23,hb:4,ps:dark.12-6-2-0&b_ev=rs:600:w:2:30'),
      RULES_FOR,
      CTX,
    );
    expect(legacyCustomAb.notices).toContain(LEGACY_MARKET_CUSTOM_NOTICE);
    expect(legacyCustomAb.notices).toContain(LEGACY_HARASSMENT_NOTICE);
    expect(legacyCustomAb.state.sideA.kind === 'custom' && legacyCustomAb.state.sideA.draft.overrides).toEqual({ feudalClickVils: 23 });

    const crossSp = new URLSearchParams(
      encodeSandboxAbQuery({
        sideA: defaultB,
        sideB: { kind: 'preset', boId: 'fast-castle-boom', civ: 'Franks', mapId: 'arena', tier: 'typical', dist: 4, house: true },
        preservedFutureParams: [],
        unknownParams: [],
      }),
    );
    expect(crossSp.get('b_kind')).toBe('preset');
    expect(crossSp.has('b_bld')).toBe(false);
    expect(decodeSandboxAbQuery(crossSp, RULES_FOR, CTX).state.sideB.kind).toBe('preset');

    const coldAb = decodeSandboxAbQuery(new URLSearchParams('mode=ab&hz=25&b_hz=0'), RULES_FOR, CTX);
    expect(coldAb.state.sideA.kind === 'custom' && coldAb.state.sideA.draft.horizonMin).toBe(25);
    expect(coldAb.state.sideB.kind === 'custom' && coldAb.state.sideB.draft.horizonMin).toBeNull();
    const nomadAb = decodeSandboxAbQuery(new URLSearchParams('mode=ab&map=nomad&b_map=nomad'), RULES_FOR, CTX);
    expect(nomadAb.state.sideA.kind === 'custom' && nomadAb.state.sideA.draft.mapId).toBeNull();
    expect(nomadAb.state.sideB.kind === 'custom' && nomadAb.state.sideB.draft.mapId).toBeNull();
    const nomadPresetAb = decodeSandboxAbQuery(new URLSearchParams('mode=ab&bo=fast-castle-boom&map=nomad&b_map=nomad'), RULES_FOR, CTX);
    expect(nomadPresetAb.state.sideA.kind === 'preset' && nomadPresetAb.state.sideA.mapId).toBeNull();
    expect(nomadPresetAb.state.sideB.kind === 'preset' && nomadPresetAb.state.sideB.mapId).toBeNull();
    expect(nomadPresetAb.notices.some((n) => n.includes('0-TC 散民开局'))).toBe(true);
    expect(decodeCustomBuildQuery(new URLSearchParams('mode=custom&age=3&hz=45'), RULES_FOR).draft.horizonMin).toBe(30);
    expect(reconcileDraftForCivAge(CTX, { ...cloneCustomBuildDraft(DEFAULT_CUSTOM_BUILD_DRAFT), targetAge: 3, horizonMin: 35 }).draft.horizonMin).toBe(30);
    expect(createCustomBuildCatalog(CTX, 'Cumans', 2).buildings.find((b) => b.buildingId === 109)?.max).toBe(1);
    expect([milestoneBuildingMax(109, 'Cumans', 2), milestoneBuildingMax(109, 'Cumans', 3)]).toEqual([1, 2]);
    const decCumans = decodeCustomBuildQuery(new URLSearchParams('mode=custom&v=1&civ=Cumans&age=2&bld=109%3A1&prod=83%3A109%3A2'), RULES_FOR);
    expect(decCumans.notices).toEqual([]);
    expect(decCumans.draft.tcVillagers).toBe(2);
    expect(decodeCustomBuildQuery(new URLSearchParams('mode=custom&v=1&civ=Franks&age=2&bld=109%3A1&prod=83%3A109%3A2'), RULES_FOR).draft.tcVillagers).toBe(1);

    const raw = decodeCustomBuildQuery(new URLSearchParams('mode=custom&civ=Franks&b_civ=Bengalis&tc=3&hz=25&x=keep'), RULES_FOR);
    expect(new URLSearchParams(encodeCustomBuildQuery(raw.draft, { unknown: raw.unknown, preservedFutureParams: raw.preservedFutureParams })).has('b_civ')).toBe(false);
    expect(pageKey('/builds', '?mode=ab&bo=scouts-18')).toBe('/sandbox');
    expect(canonicalMetaKey('/sandbox', '/sandbox', '?bo=fast-castle-boom')).toBe('/sandbox/fast-castle-boom');
    expect(buildMacroPresetAbState(CTX, 'castle-1tc-knights-vs-3tc-boom')?.sideA.kind).toBe('custom');
    expect(buildMacroPresetAbState(CTX, 'cumans-feudal-2tc-vs-1tc-scouts')?.sideB.kind).toBe('custom');

    const dualArch = validateCustomBuildGoal(PLANNER_CTX, {
      schemaVersion: 1,
      civ: 'Generic',
      targetAge: 2,
      milestoneBuildings: [{ buildingId: 87, count: 1 }],
      steadyProduction: [{ unitId: 83, buildingId: 109, count: 1 }, { unitId: 4, buildingId: 87, count: 1 }, { unitId: 7, buildingId: 87, count: 1 }],
    });
    expect(dualArch.ok && dualArch.normalized.requiredBuildings.find((b) => b.buildingId === 87)?.count).toBe(2);
  });
});
