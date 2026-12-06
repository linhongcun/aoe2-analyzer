/**
 * 沙盘纵深 URL 编解码（hz / b_hz）、库曼封建双 TC 旧链、A/B 交换对称、防假阳性与 R2 备注回归单测（issue 1955）。
 */
import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import { ECO } from '../../src/data/eco';
import { loadTrees } from '../../src/data';
import type { BuildTimeline, MacroLedgerSample } from '../../src/domain/buildSim';
import { validateCustomBuildGoal, type CustomBuildGoal } from '../../src/domain/customBuildPlanner';
import { compareSandboxMacroHorizon, symmetricRound } from '../../src/domain/sandboxSnapshot';
import { villagerGroups } from '../../src/features/builds/timelineFollowups';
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
} from '../../src/features/builds/custom/customBuildCodec';
import {
  decodeSandboxAbQuery,
  diffSandboxInputs,
  encodeSandboxAbQuery,
  keepOnlyLastChangedVar,
  SANDBOX_AB_B_KEYS,
  SANDBOX_FUTURE_EXTENSION_KEYS,
} from '../../src/features/builds/custom/sandboxAb';
import { buildMacroPresetAbState } from '../../src/features/builds/custom/sandboxMacroPresets';

function makeMacroSample(atSec: number, vils: number, tc: number, grossWood: number, spentEcoWood: number): MacroLedgerSample {
  return {
    atSec,
    reachedAge: 3,
    activeTcCount: tc,
    aliveVillagers: vils,
    startVillagers: 3,
    paidVillagers: vils - 3,
    bonusVillagers: 0,
    byTask: { food: 0, wood: vils, gold: 0, stone: 0, build: 0, idle: 0 },
    cumulativeGathered: { food: 0, wood: grossWood, gold: 0, stone: 0 },
    stock: { food: 0, wood: grossWood - spentEcoWood, gold: 0, stone: 0 },
    spentEco: { food: 0, wood: spentEcoWood, gold: 0, stone: 0 },
    spentMilitary: { food: 0, wood: 0, gold: 0, stone: 0 },
    marketNet: { food: 0, wood: 0, gold: 0, stone: 0 },
  };
}

function makeMacroTimeline(id: string, samples: MacroLedgerSample[], horizonSec: number, firstExtraTcStartAt: number | null): BuildTimeline {
  return {
    buildId: id,
    civ: 'Generic',
    variant: null,
    params: { walkTiles: 4, nearTiles: 2, idleThreshold: 2, team: false, autoHouses: true, carryModel: 'discrete-trip' },
    ageUps: [{ age: 'castle', clickAt: 760, reachAt: 900, errSec: { early: 0, late: 0 } }],
    steps: [],
    buildingsDone: firstExtraTcStartAt !== null ? [{ building: 109, at: firstExtraTcStartAt + 75 }] : [],
    anomalies: [],
    tcIdleTotal: 0,
    noHouses: false,
    housePaidAt: [],
    skippedHouseSteps: [],
    macroTrace: {
      horizonSec,
      firstExtraTcStartAt,
      samples,
      autoFarmsBuilt: 0,
      autoHousesBuilt: 0,
      concurrentAutoHouseEvents: 0,
      farmReseedWoodSpent: 0,
    },
    model: { version: 'm2-0.2', assumptions: [] },
  };
}

describe('宏观交叉防假阳性与交换严格对称（UX 避坑 #2 / #6 & P2-4）', () => {
  it('黑暗期离散交仓锯齿且终点为负时严格返回 not_crossed（零假阳性、零外推）', () => {
    const tlA = makeMacroTimeline(
      'a',
      [makeMacroSample(0, 3, 1, 0, 0), makeMacroSample(120, 8, 1, 400, 100), makeMacroSample(900, 28, 1, 5000, 600), makeMacroSample(1500, 52, 1, 12000, 1500)],
      1500,
      null,
    );
    const tlB = makeMacroTimeline(
      'b',
      // 黑暗 120s 短暂领先 +50，但 900s 拍额外 TC 后 1500s 净盈余仍落后（12200 - 2500 = 9700 < 10500）
      [
        makeMacroSample(0, 3, 1, 0, 0),
        makeMacroSample(120, 8, 1, 450, 100),
        makeMacroSample(900, 28, 1, 5000, 1200),
        makeMacroSample(1500, 72, 3, 12200, 2500),
      ],
      1500,
      900,
    );
    const cmp = compareSandboxMacroHorizon(tlA, tlB);
    expect(cmp.expansionSide).toBe('B');
    expect(cmp.grossGathered.status).toBe('crossed');
    expect(cmp.netEcoPayback.status).toBe('not_crossed');
    expect(cmp.netEcoPayback.crossoverAtSec).toBeNull();
    expect(cmp.netEcoPayback.endDeltaBMinusA).toBeLessThan(0);

    // 交换 A/B：非持平态 expansionSide 精确翻转、crossoverAtSec 恒等、endDeltaBMinusA 精确取反
    const swapped = compareSandboxMacroHorizon(tlB, tlA);
    expect(swapped.expansionSide).toBe('A');
    expect(swapped.grossGathered.crossoverAtSec).toBe(cmp.grossGathered.crossoverAtSec);
    expect(swapped.grossGathered.tieAtSec).toBe(cmp.grossGathered.tieAtSec);
    expect(symmetricRound(swapped.grossGathered.endDeltaBMinusA)).toBe(-symmetricRound(cmp.grossGathered.endDeltaBMinusA));
    expect(swapped.netEcoPayback.status).toBe('not_crossed');
    expect(symmetricRound(swapped.netEcoPayback.endDeltaBMinusA)).toBe(-symmetricRound(cmp.netEcoPayback.endDeltaBMinusA));
  });

  it('严格持平态（A/B 完全一致）交换前后均返回 tied、expansionSide=B、delta=0', () => {
    const samples = [makeMacroSample(0, 3, 1, 0, 0), makeMacroSample(1200, 40, 1, 8000, 1000)];
    const tlA = makeMacroTimeline('same-a', samples, 1200, null);
    const tlB = makeMacroTimeline('same-b', samples, 1200, null);
    const cmp1 = compareSandboxMacroHorizon(tlA, tlB);
    const cmp2 = compareSandboxMacroHorizon(tlB, tlA);
    for (const c of [cmp1, cmp2]) {
      expect(c.grossGathered.status).toBe('tied');
      expect(c.grossGathered.expansionSide).toBe('B');
      expect(c.grossGathered.crossoverAtSec).toBeNull();
      expect(c.grossGathered.endDeltaBMinusA).toBe(0);
      expect(c.netEcoPayback.status).toBe('tied');
      expect(c.netEcoPayback.endDeltaBMinusA).toBe(0);
    }
  });
});

describe('villagerGroups 多 TC 同刻分槽（UX 避坑 #1）', () => {
  it('不同 tcSlot 的连续事件互不混折进同一时间组', () => {
    const tl = makeMacroTimeline('multi-tc', [], 1200, 900);
    tl.villagerEvents = [
      { from: 975, to: 1000, step: 10, tcSlot: 0 },
      { from: 975, to: 1000, step: 10, tcSlot: 1 },
      { from: 1000, to: 1025, step: 10, tcSlot: 1 },
      { from: 1000, to: 1025, step: 10, tcSlot: 0 },
    ];
    const groups = villagerGroups(tl);
    expect(groups).toHaveLength(3);
    expect(groups[0]).toHaveLength(1);
    expect(groups[1]).toHaveLength(2);
    expect(groups[1]!.every((e) => e.tcSlot === 1)).toBe(true);
    expect(groups[2]).toHaveLength(1);
  });
});

describe('URL 编解码（hz / b_hz）、库曼旧链、validateGoal 同建筑求和与 R2 P2-1', () => {
  it('库曼封建双 TC 旧链无损还原，非库曼封建仍硬拒', async () => {
    const trees = await loadTrees();
    const ctx = { core: CORE, trees };
    const rulesFor = rulesForCustomBuild(ctx);

    const cumansCat = createCustomBuildCatalog(ctx, 'Cumans', 2);
    const tcOpt = cumansCat.buildings.find((b) => b.buildingId === 109);
    expect(tcOpt).toBeDefined();
    expect(tcOpt!.group).toBe('common');
    expect(tcOpt!.max).toBe(1);
    expect(milestoneBuildingMax(109, 'Cumans', 2)).toBe(1);
    expect(milestoneBuildingMax(109, 'Cumans', 3)).toBe(2);

    const legacySp = new URLSearchParams('mode=custom&v=1&civ=Cumans&age=2&bld=109%3A1&prod=83%3A109%3A2');
    const decCumans = decodeCustomBuildQuery(legacySp, rulesFor);
    expect(decCumans.notices).toEqual([]);
    expect(decCumans.draft.civ).toBe('Cumans');
    expect(decCumans.draft.targetAge).toBe(2);
    expect(decCumans.draft.buildings).toEqual([{ buildingId: 109, count: 1 }]);
    expect(decCumans.draft.tcVillagers).toBe(2);

    const franksSp = new URLSearchParams('mode=custom&v=1&civ=Franks&age=2&bld=109%3A1&prod=83%3A109%3A2');
    const decFranks = decodeCustomBuildQuery(franksSp, rulesFor);
    expect(decFranks.draft.buildings).toEqual([]);
    expect(decFranks.draft.tcVillagers).toBe(1);
    expect(decFranks.notices.length).toBeGreaterThan(0);
  });

  it('hz / b_hz 编解码、冷开 ?mode=ab&hz=25、b_hz=0 清零、降时代下夹与 R2 P2-1 keepOnlyLastChangedVar', async () => {
    const trees = await loadTrees();
    const ctx = { core: CORE, trees };
    const rulesFor = rulesForCustomBuild(ctx);

    expect(SANDBOX_AB_B_KEYS).toHaveLength(20);
    expect(SANDBOX_AB_B_KEYS).toContain('b_hz');
    expect(SANDBOX_FUTURE_EXTENSION_KEYS).toEqual(['tc', 'b_tc']);

    // 单方案默认省略 hz，开启 25 写入 hz=25，非法/越界容错
    const defEncoded = encodeCustomBuildQuery(DEFAULT_CUSTOM_BUILD_DRAFT);
    expect(new URLSearchParams(defEncoded).has('hz')).toBe(false);

    const d25 = { ...cloneCustomBuildDraft(DEFAULT_CUSTOM_BUILD_DRAFT), horizonMin: 25 };
    const enc25 = encodeCustomBuildQuery(d25);
    expect(new URLSearchParams(enc25).get('hz')).toBe('25');

    const decBad = decodeCustomBuildQuery(new URLSearchParams('mode=custom&hz=abc'), rulesFor);
    expect(decBad.draft.horizonMin).toBeNull();
    expect(decBad.notices[0]).toContain('无效');

    const decOver = decodeCustomBuildQuery(new URLSearchParams('mode=custom&age=3&hz=45'), rulesFor);
    expect(decOver.draft.horizonMin).toBe(30);
    expect(decOver.notices[0]).toContain('超出范围');

    // 帝王 35 -> 城堡自动下夹至 30
    const impDraft = { ...cloneCustomBuildDraft(DEFAULT_CUSTOM_BUILD_DRAFT), targetAge: 4 as const, horizonMin: 35 };
    const downgraded = reconcileDraftForCivAge(ctx, { ...impDraft, targetAge: 3 });
    expect(downgraded.draft.horizonMin).toBe(30);
    expect(downgraded.notices.some((n) => n.includes('30 分钟'))).toBe(true);

    // 冷开 ?mode=ab&hz=25 正确识别 A 为 custom
    const coldAb = decodeSandboxAbQuery(new URLSearchParams('mode=ab&hz=25&b_hz=0'), rulesFor, ctx);
    expect(coldAb.state.sideA.kind).toBe('custom');
    expect(coldAb.state.sideB.kind).toBe('custom');
    if (coldAb.state.sideA.kind === 'custom' && coldAb.state.sideB.kind === 'custom') {
      expect(coldAb.state.sideA.draft.horizonMin).toBe(25);
      expect(coldAb.state.sideB.draft.horizonMin).toBeNull();
    }
    const reEncodedAb = encodeSandboxAbQuery(coldAb.state);
    const reSp = new URLSearchParams(reEncodedAb);
    expect(reSp.get('hz')).toBe('25');
    expect(reSp.get('b_hz')).toBe('0');

    // R2 P2-1: A(城堡, null) vs B(帝王, 35) 保留最近改动 'horizon' 时自动触发 reconcile 下夹至 30
    const sideA = { kind: 'custom' as const, draft: { ...cloneCustomBuildDraft(DEFAULT_CUSTOM_BUILD_DRAFT), targetAge: 3 as const, horizonMin: null } };
    const sideB = { kind: 'custom' as const, draft: { ...cloneCustomBuildDraft(DEFAULT_CUSTOM_BUILD_DRAFT), targetAge: 4 as const, horizonMin: 35 } };
    const diff = diffSandboxInputs(ctx, sideA, sideB, 'horizon');
    expect(diff.status).toBe('multi');
    expect(diff.keepableKey).toBe('horizon');
    const kept = keepOnlyLastChangedVar(ctx, {
      sideA,
      sideB,
      lastChangedKey: 'horizon',
      preservedFutureParams: [],
      unknownParams: [],
    });
    expect(kept.state.sideB.kind).toBe('custom');
    if (kept.state.sideB.kind === 'custom') {
      expect(kept.state.sideB.draft.targetAge).toBe(3);
      expect(kept.state.sideB.draft.horizonMin).toBe(30);
    }
    expect(kept.notices.some((n) => n.includes('30 分钟'))).toBe(true);
  });

  it('同建筑双兵种（1 靶场步弓 + 1 靶场掷矛）validateGoal 正确求和为 2 座靶场；2 组宏观预设规范有效', async () => {
    const trees = await loadTrees();
    const ctx = { core: CORE, trees, eco: ECO };
    const goal: CustomBuildGoal = {
      schemaVersion: 1,
      civ: 'Generic',
      targetAge: 2,
      milestoneBuildings: [{ buildingId: 87, count: 1 }],
      steadyProduction: [
        { unitId: 83, buildingId: 109, count: 1 },
        { unitId: 4, buildingId: 87, count: 1 },
        { unitId: 7, buildingId: 87, count: 1 },
      ],
    };
    const v = validateCustomBuildGoal(ctx, goal);
    expect(v.ok).toBe(true);
    if (v.ok) {
      expect(v.normalized.requiredBuildings.find((b) => b.buildingId === 87)?.count).toBe(2);
    }

    const p1 = buildMacroPresetAbState({ core: CORE, trees }, 'castle-1tc-knights-vs-3tc-boom');
    const p2 = buildMacroPresetAbState({ core: CORE, trees }, 'cumans-feudal-2tc-vs-1tc-scouts');
    expect(p1?.sideA.kind).toBe('custom');
    expect(p1?.sideB.kind).toBe('custom');
    expect(p2?.sideA.kind).toBe('custom');
    expect(p2?.sideB.kind).toBe('custom');
  });
});
