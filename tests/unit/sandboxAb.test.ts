import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import { ECO } from '../../src/data/eco';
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
import {
  createCustomBuildCatalog,
  milestoneBuildingMax,
  reconcileDraftForCivAge,
  rulesForCustomBuild,
} from '../../src/features/builds/custom/customBuildCatalog';
import {
  cloneCustomBuildDraft,
  decodeCustomBuildQuery,
  DEFAULT_CUSTOM_BUILD_DRAFT,
  encodeCustomBuildQuery,
  hasCustomOverrides,
  type CustomBuildDraft,
} from '../../src/features/builds/custom/customBuildCodec';
import { LEGACY_MARKET_CUSTOM_NOTICE } from '../../src/features/builds/custom/customBuildCodecAdvanced';
import {
  buildSideMobileSummary,
  cloneSandboxSide,
  decodeSandboxAbQuery,
  encodeSandboxAbQuery,
  formatSandboxSideShortLabel,
  resetVariantToBaseline,
  SANDBOX_AB_B_KEYS,
  SANDBOX_FUTURE_EXTENSION_KEYS,
  SANDBOX_LEGACY_CLASSIC_KEYS,
  snapshotFromSandboxSide,
  summarizeSandboxSideDiff,
  type SandboxAbState,
  type SandboxSideConfig,
} from '../../src/features/builds/custom/sandboxAb';
import { LEGACY_HARASSMENT_NOTICE } from '../../src/features/builds/harassmentPresets';
import treesJson from '../../data/game/trees.json';

const TREES = treesJson as unknown as Trees;
const CTX = { core: CORE, trees: TREES };
const PLANNER_CTX = { core: CORE, trees: TREES, eco: ECO };
const RULES_FOR = rulesForCustomBuild(CTX);

const makeSide = (patch: Partial<CustomBuildDraft>): SandboxSideConfig => ({
  kind: 'custom',
  draft: reconcileDraftForCivAge(CTX, { ...cloneCustomBuildDraft(DEFAULT_CUSTOM_BUILD_DRAFT), ...patch }).draft,
});

const makeFranks1TcVs3Tc = (): { sideA: SandboxSideConfig; sideB: SandboxSideConfig } => ({
  sideA: makeSide({
    civ: 'Franks',
    targetAge: 3,
    buildings: [{ buildingId: 101, count: 2 }],
    ecoTechs: [202, 14],
    tcVillagers: 1,
    militaryProduction: [{ unitId: 38, buildingId: 101, count: 2 }],
    horizonMin: 25,
  }),
  sideB: makeSide({
    civ: 'Franks',
    targetAge: 3,
    buildings: [{ buildingId: 109, count: 2 }],
    ecoTechs: [202, 14],
    tcVillagers: 3,
    militaryProduction: [],
    horizonMin: 25,
  }),
});

const invertDiffText = (s: string) => {
  const t = s.trim();
  if (t === '持平' || t === '—' || t === '目标时代不同') return t;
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

describe('sandboxAb: pure dual custom snapshots, compact compare, symmetric rounding, short labels & URL codec', () => {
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
    const sideA = makeSide({
      civ: 'Bengalis',
      targetAge: 3,
      buildings: [{ buildingId: 82, count: 1 }],
      militaryProduction: [{ unitId: 1759, buildingId: 82, count: 1 }],
    });
    expect(summarizeSandboxSideDiff(CTX, sideA, cloneSandboxSide(sideA))).toMatchObject({
      hasDiff: false,
      cascade: [],
      targetChanged: false,
      cascadeSummaryZh: null,
    });

    const sideBFranks: SandboxSideConfig = { kind: 'custom', draft: { ...cloneCustomBuildDraft(sideA.draft), civ: 'Franks', militaryProduction: [] } };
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

    // 同文明双方案短标签消歧（1TC vs 3TC、地图/档位、双骚扰子集碰撞、时长/时代/市场）
    const macro1 = makeFranks1TcVs3Tc();
    expect(formatSandboxSideShortLabel(CTX, macro1.sideA, macro1.sideB)).toBe('法兰克 · 1TC 2骑士');
    expect(formatSandboxSideShortLabel(CTX, macro1.sideB, macro1.sideA)).toBe('法兰克 · 3TC 产民');

    const baseArenaMin = makeSide({ civ: 'Franks', mapId: 'arena', tier: 'min' });
    const sameMapOtherTier = makeSide({ civ: 'Franks', mapId: 'arena', tier: 'max' });
    expect(formatSandboxSideShortLabel(CTX, baseArenaMin, sameMapOtherTier)).toBe('法兰克 · 1TC 产民 · 竞技场·偏近');
    expect(formatSandboxSideShortLabel(CTX, sameMapOtherTier, baseArenaMin)).toBe('法兰克 · 1TC 产民 · 竞技场·偏远');

    const raidOnly = makeSide({
      civ: 'Franks',
      mapId: 'arena',
      tier: 'min',
      harassmentEvents: [{ type: 'raid_shelter', atSec: 630, task: 'wood', count: 4, durationSec: 30 }],
    });
    const raidAndGold = makeSide({
      civ: 'Franks',
      mapId: 'arena',
      tier: 'min',
      harassmentEvents: [
        { type: 'raid_shelter', atSec: 630, task: 'wood', count: 4, durationSec: 30 },
        { type: 'gold_relocate', atSec: 720, campStrategy: 'build_camp', targetSite: 'secondary' },
      ],
    });
    expect(formatSandboxSideShortLabel(CTX, raidOnly, baseArenaMin)).toContain('受骚扰');
    expect(formatSandboxSideShortLabel(CTX, baseArenaMin, raidOnly)).toContain('无骚扰');
    expect(formatSandboxSideShortLabel(CTX, raidAndGold, raidOnly)).toBe('法兰克 · 1TC 产民 · 10:30 斥候冲林+12:00 转次金补营');
    expect(formatSandboxSideShortLabel(CTX, raidOnly, raidAndGold)).toBe('法兰克 · 1TC 产民 · 10:30 斥候冲林');
    expect(buildSideMobileSummary(macro1.sideA)).toContain('法兰克');
    expect(buildSideMobileSummary(macro1.sideA)).toContain('至 25:00');
  });

  it('compareCompactBuilds handles macro 7-8 rows, standard 6-8 rows, nullable snapshots, age mismatch & full-row anti-symmetry', () => {
    const macro1 = makeFranks1TcVs3Tc();
    const slotA = snapshotFromSandboxSide(PLANNER_CTX, macro1.sideA);
    const slotB = snapshotFromSandboxSide(PLANNER_CTX, macro1.sideB);
    expect([slotA.kind, slotB.kind]).toEqual(['sandbox_custom', 'sandbox_custom']);

    const snapA = extractSandboxSnapshotAt(slotA.timeline!, 1500, { civ: 'Franks' });
    const snapB = extractSandboxSnapshotAt(slotB.timeline!, 1500, { civ: 'Franks' });
    const repAB = compareCompactBuilds({ slotA, slotB, snapA, snapB, core: CORE, syncClockSec: 1500 });
    const repBA = compareCompactBuilds({ slotA: slotB, slotB: slotA, snapA: snapB, snapB: snapA, core: CORE, syncClockSec: 1500 });
    expect(repAB.mode).toBe('macro');
    expect(repAB.rows).toHaveLength(7);
    for (let i = 0; i < repAB.rows.length; i++) {
      expect([repBA.rows[i]!.diff, repBA.rows[i]!.tone]).toEqual([invertDiffText(repAB.rows[i]!.diff), invertTone(repAB.rows[i]!.tone)]);
    }

    // snapA / snapB 为 null（不可行方案）仍正常输出 6-8 行，缺快照格优雅回退
    const nullSnapRep = compareCompactBuilds({ slotA, slotB, snapA: null, snapB: null, core: CORE, syncClockSec: null });
    expect(nullSnapRep.mode).toBe('standard');
    expect(nullSnapRep.rows.length).toBeGreaterThanOrEqual(6);
    expect(nullSnapRep.rows.length).toBeLessThanOrEqual(8);
    expect(nullSnapRep.rows.find((r) => r.id === 'army-end')).toMatchObject({ valueA: '未达到', valueB: '未达到', diff: '—' });

    // 跨目标时代（封建自由推演 vs 城堡自由推演）：库存标目标时代不同，落地分民实算差值
    const feudalSide = makeSide({
      civ: 'Franks',
      targetAge: 2,
      buildings: [{ buildingId: 101, count: 1 }],
      militaryProduction: [{ unitId: 448, buildingId: 101, count: 1 }],
    });
    const feudalSlot = snapshotFromSandboxSide(PLANNER_CTX, feudalSide);
    const crossRep = compareCompactBuilds({ slotA: feudalSlot, slotB: slotA, snapA: null, snapB: null, core: CORE, syncClockSec: null });
    expect(crossRep.rows.find((r) => r.id === 'stock-target')!.diff).toBe('目标时代不同');
    expect(crossRep.rows.find((r) => r.id === 'villagers-split')!.diff).not.toBe('口径不同不硬减');
  }, 20_000);

  it('roundtrips 18 b_* keys, generic B-map normalization, legacy classic degradation, hz/b_hz, Cumans & pageKey', () => {
    expect(SANDBOX_AB_B_KEYS).toHaveLength(18);
    expect(SANDBOX_LEGACY_CLASSIC_KEYS).toEqual(['bo', 'b_bo', 'b_kind', 'view', 'var']);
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
    expect([dec.notices, dec.shouldCleanUrl]).toEqual([[], false]);
    expect(dec.state.preservedFutureParams).toEqual(st.preservedFutureParams);
    expect(hasCustomOverrides(dec.state.sideB.draft.overrides)).toBe(false);

    // R1 P1-3 回归：A 侧有地图且 B 侧显式 b_map=generic 或仅切换 b_tier 时零误报、不触发 shouldCleanUrl
    const bGeneric = decodeSandboxAbQuery(new URLSearchParams('mode=ab&v=1&map=arabia&tier=min&b_map=generic'), RULES_FOR, CTX);
    expect([bGeneric.notices, bGeneric.shouldCleanUrl, bGeneric.state.sideA.draft.mapId, bGeneric.state.sideA.draft.tier, bGeneric.state.sideB.draft.mapId]).toEqual([
      [],
      false,
      'arabia',
      'min',
      null,
    ]);
    const bTierOnly = decodeSandboxAbQuery(new URLSearchParams('mode=ab&v=1&map=arabia&tier=min&b_tier=typical'), RULES_FOR, CTX);
    expect([bTierOnly.notices, bTierOnly.shouldCleanUrl, bTierOnly.state.sideA.draft.tier, bTierOnly.state.sideB.draft.mapId, bTierOnly.state.sideB.draft.tier]).toEqual([
      [],
      false,
      'min',
      'arabia',
      'typical',
    ]);
    const bOrphanTier = decodeSandboxAbQuery(new URLSearchParams('mode=ab&v=1&map=arabia&b_map=generic&b_tier=min'), RULES_FOR, CTX);
    expect([bOrphanTier.shouldCleanUrl, bOrphanTier.state.sideB.draft.mapId]).toEqual([true, null]);

    // 旧经典 A/B 链接降级：保留双方环境参数，转为双侧自由推演并输出唯一规范提示与 shouldCleanUrl=true
    const legacyClassicAb = decodeSandboxAbQuery(
      new URLSearchParams('mode=ab&v=1&bo=fast-castle-boom&civ=Franks&b_civ=Mayans'),
      RULES_FOR,
      CTX,
    );
    expect(legacyClassicAb.notices).toEqual(['经典开局预设已下线，已保留双方环境参数并转为自由推演对比。']);
    expect(legacyClassicAb.shouldCleanUrl).toBe(true);
    expect([legacyClassicAb.state.sideA.draft.civ, legacyClassicAb.state.sideB.draft.civ]).toEqual(['Franks', 'Mayans']);
    expect(encodeSandboxAbQuery(legacyClassicAb.state)).toBe('mode=ab&v=1&civ=Franks&b_civ=Mayans');

    const legacyBKindPreset = decodeSandboxAbQuery(new URLSearchParams('mode=ab&b_kind=preset&b_bo=scouts-18'), RULES_FOR, CTX);
    expect(legacyBKindPreset.notices).toContain('经典开局预设已下线，已保留双方环境参数并转为自由推演对比。');
    expect(legacyBKindPreset.shouldCleanUrl).toBe(true);
    expect(legacyBKindPreset.state.unknownParams).toEqual([]);

    // 自由推演 A/B 清空 b_ev= / b_ev=none 零误报；旧 mkt=c / ov=hb,ps / 非预设 ev 优雅降级
    const clearBEmpty = decodeSandboxAbQuery(new URLSearchParams('mode=ab&v=1&ev=rs:630:w:4:30&b_ev='), RULES_FOR, CTX);
    const clearBNone = decodeSandboxAbQuery(new URLSearchParams('mode=ab&v=1&ev=rs:630:w:4:30&b_ev=none'), RULES_FOR, CTX);
    expect([clearBEmpty.notices, clearBNone.notices]).toEqual([[], []]);
    expect([clearBEmpty.state.sideB.draft.harassmentEvents, clearBNone.state.sideB.draft.harassmentEvents]).toEqual([[], []]);

    const legacyCustomAb = decodeSandboxAbQuery(
      new URLSearchParams('mode=ab&v=1&civ=Franks&mkt=c:fm.s.s.5&ov=fv:23,hb:4,ps:dark.12-6-2-0&b_ev=rs:600:w:2:30'),
      RULES_FOR,
      CTX,
    );
    expect(legacyCustomAb.notices).toContain(LEGACY_MARKET_CUSTOM_NOTICE);
    expect(legacyCustomAb.notices).toContain(LEGACY_HARASSMENT_NOTICE);
    expect(legacyCustomAb.state.sideA.draft.overrides).toEqual({ feudalClickVils: 23 });

    const coldAb = decodeSandboxAbQuery(new URLSearchParams('mode=ab&hz=25&b_hz=0'), RULES_FOR, CTX);
    expect(coldAb.state.sideA.draft.horizonMin).toBe(25);
    expect(coldAb.state.sideB.draft.horizonMin).toBeNull();
    const nomadAb = decodeSandboxAbQuery(new URLSearchParams('mode=ab&map=nomad&b_map=nomad'), RULES_FOR, CTX);
    expect([nomadAb.state.sideA.draft.mapId, nomadAb.state.sideB.draft.mapId, nomadAb.shouldCleanUrl]).toEqual([null, null, true]);
    expect(nomadAb.notices.some((n) => n.includes('0-TC 散民开局'))).toBe(true);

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
    expect(canonicalMetaKey('/sandbox', '/sandbox', '?bo=fast-castle-boom')).toBe('/sandbox');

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
