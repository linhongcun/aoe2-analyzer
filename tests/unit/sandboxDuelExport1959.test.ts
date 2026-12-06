/**
 * 沙盘导出至单位 PK（#/duel）纯领域单测（一）：同秒边界、升级追踪、默认时刻、双协议真实接收端 0 报错、24 标杆对手与 C5 军科（issue 1959）。
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { buildOrders } from '../../src/data/buildOrders';
import { CORE } from '../../src/data/core';
import { ECO } from '../../src/data/eco';
import { loadTrees } from '../../src/data';
import { DATA_SOURCES } from '../../src/data/sources';
import { simulateBuild, type BuildTimeline, type UpgradeData } from '../../src/domain/buildSim';
import { contactFight, contactFighterError } from '../../src/domain/contactFight';
import { DAT } from '../../src/domain/datEffects';
import { adjustedDuelNumericParams, decodeDuelParams } from '../../src/domain/duelParams';
import { parseSide } from '../../src/domain/duelState';
import { decodeMixedDuel, mixedDataVersion } from '../../src/domain/mixedDuelParams';
import {
  buildSandboxDuelExport,
  extractTimelineKeyNodes,
  filterExplicitMilitaryTechs,
  findDefaultSnapshotSec,
  findFirstCombatUnitTime,
  getBenchmarkOpponentsForAge,
  type SandboxDuelAge,
} from '../../src/domain/sandboxDuelExport';
import { extractSandboxSnapshotAt, timelineEndSec, type SandboxTimeSnapshot } from '../../src/domain/sandboxSnapshot';
import { buildSnapshotDataLookup } from '../../src/domain/sandboxSnapshotLookup';
import { makeSimContext, type SimContext } from '../../src/domain/simulator';
import type { Trees } from '../../src/domain/types';
import { canonicalizeDuelSide, isUnavail, resolve } from '../../src/features/duel/logic/duelSide';
import { resolveMixedSide } from '../../src/features/duel/logic/mixedDuel';

const UPS = Object.fromEntries(CORE.units.filter((u) => u.up).map((u) => [u.id, u.up])) as UpgradeData;
const LOOKUP = buildSnapshotDataLookup(CORE, DAT.civs);
const DATA_VER = mixedDataVersion(DATA_SOURCES);

let trees: Trees;
let simCtx: SimContext;

beforeAll(async () => {
  trees = await loadTrees();
  simCtx = makeSimContext(CORE.techs, trees);
});

function makeSyntheticTimeline(overrides: Partial<BuildTimeline> = {}): BuildTimeline {
  return {
    buildId: 'synthetic-1959',
    civ: 'Franks',
    variant: null,
    params: { walkTiles: 4, nearTiles: 2, idleThreshold: 2, team: false, autoHouses: true, carryModel: 'discrete-trip' },
    ageUps: [
      { age: 'feudal', clickAt: 480, reachAt: 610, errSec: { early: 0, late: 0 } },
      { age: 'castle', clickAt: 760, reachAt: 920, errSec: { early: 0, late: 0 } },
    ],
    steps: [
      {
        index: 0,
        vils: 3,
        action: 'assign',
        startAt: 0,
        doneAt: 10,
        errSec: { early: 0, late: 0 },
        stock: { food: 200, wood: 200, gold: 100, stone: 200 },
        pop: { used: 4, cap: 5 },
        villagers: { food: 3, wood: 0, gold: 0, stone: 0, build: 0, idle: 0 },
        anomalies: [],
      },
    ],
    buildingsDone: [],
    anomalies: [],
    tcIdleTotal: 0,
    noHouses: false,
    housePaidAt: [],
    skippedHouseSteps: [],
    villagerEvents: [
      { from: 0, to: 25, step: 0 },
      { from: 25, to: 50, step: 0 },
    ],
    combatTrace: {
      startVillagers: 3,
      armyBatches: [
        { unitId: 38, buildingId: 101, startedAt: 990.0, doneAt: 1020.0, source: 'steady' },
        { unitId: 38, buildingId: 101, startedAt: 990.1, doneAt: 1020.1, source: 'steady' },
        { unitId: 38, buildingId: 101, startedAt: 1000.0, doneAt: 1030.0, source: 'steady' },
      ],
      unitUpgrades: [],
      techDoneAt: { 67: 1020.0 },
    },
    model: { version: 'm2-0.2', assumptions: [] },
    ...overrides,
  };
}

function makeSnap(partial: Partial<SandboxTimeSnapshot>): SandboxTimeSnapshot {
  const z = { food: 0, wood: 0, gold: 0, stone: 0 };
  return {
    atSec: 1200,
    requestedSec: 1200,
    clamped: false,
    timelineEndSec: 1500,
    civ: 'Franks',
    buildId: 'snap-test',
    reachedAge: 3,
    villagers: { alive: 40, start: 3, paid: 37, bonus: 0, byTask: { food: 16, wood: 14, gold: 10, stone: 0, build: 0, idle: 0 }, byTaskExact: true },
    activeTcCount: 1,
    startingScoutIncluded: false,
    startingScoutCount: 1,
    army: [],
    inTrainingArmy: [],
    completedTechIds: [],
    economy: { stock: z, cumulativeGathered: z, spentEco: z, spentMilitary: z, marketNet: z, hasMacroLedger: false },
    firstCombatUnitAt: null,
    ...partial,
  };
}

function assertDuelParamsValidZeroError(searchParams: URLSearchParams, protocol: 'n' | 'mix') {
  if (protocol === 'n') {
    expect(searchParams.get('m')).toBe('n');
    const aStr = searchParams.get('a')!;
    const bStr = searchParams.get('b')!;
    expect(aStr.split('.')).toHaveLength(4);
    expect(bStr.split('.')).toHaveLength(4);
    expect(aStr.split('.')[3]).not.toMatch(/^[cf]$/);
    expect(bStr.split('.')[3]).not.toMatch(/^[cf]$/);
    const decoded = decodeDuelParams(searchParams);
    expect(adjustedDuelNumericParams(searchParams, decoded)).toEqual([]);
    expect(decoded.mode).toBe('n');
    expect(decoded.na).toBeGreaterThanOrEqual(1);
    expect(decoded.na).toBeLessThanOrEqual(200);
    expect(decoded.nb).toBeGreaterThanOrEqual(1);
    expect(decoded.nb).toBeLessThanOrEqual(200);
    const defSide = { uid: 38, civ: 'Franks', age: 3, ageSet: true, techs: [] as number[] };
    for (const raw of [aStr, bStr]) {
      const parsed = parseSide(raw, defSide);
      const canon = canonicalizeDuelSide(CORE, parsed, defSide);
      const res = resolve(simCtx, CORE.unitById, canon, 38);
      expect(isUnavail(res)).toBe(false);
      if (!isUnavail(res)) {
        expect(res.civ).toBe(parsed.civ);
        expect(res.age).toBe(parsed.age);
        expect(contactFighterError(res.F)).toBeNull();
      }
    }
  } else {
    const decoded = decodeMixedDuel(searchParams);
    expect(decoded.errors).toEqual([]);
    expect(decoded.input.rule).toBe('frontline-v2');
    expect(decoded.input.data).toBe(DATA_VER);
    const viewA = resolveMixedSide(simCtx, CORE, decoded.input.a, 'a');
    const viewB = resolveMixedSide(simCtx, CORE, decoded.input.b, 'b');
    expect(viewA.errors).toEqual([]);
    expect(viewB.errors).toEqual([]);
    expect(viewA.army).not.toBeNull();
    expect(viewB.army).not.toBeNull();
    const fight = contactFight(viewA.army!, viewB.army!);
    expect(fight.status).not.toBe('error');
  }
}

describe('#1959 同秒边界、点城未到城与升级形态追踪', () => {
  it('16:59.9 / 17:00.0 / 17:00.1 精确导出 0(empty_army) / 1(+67) / 2(+67)，点城未到城保持 reachedAge === 2', () => {
    const tl = makeSyntheticTimeline();
    const sBefore = extractSandboxSnapshotAt(tl, 1019.9, { lookup: LOOKUP });
    const sExact = extractSandboxSnapshotAt(tl, 1020.0, { lookup: LOOKUP });
    const sAfter = extractSandboxSnapshotAt(tl, 1020.1, { lookup: LOOKUP });

    const rBefore = buildSandboxDuelExport({ mode: 'single', core: CORE, trees, dataVersion: DATA_VER, snapshotA: sBefore });
    expect(rBefore.status).toBe('empty_army');
    expect(rBefore.ready).toBe(false);
    expect(rBefore.routePath).toBeNull();
    expect(rBefore.sideA.firstCombatUnitAt).toBe(1020);
    expect(rBefore.sideA.inTraining).toEqual([{ unitId: 38, unitZh: '骑士', count: 3 }]);

    const rExact = buildSandboxDuelExport({ mode: 'single', core: CORE, trees, dataVersion: DATA_VER, snapshotA: sExact });
    expect(rExact.ready).toBe(true);
    expect(rExact.protocol).toBe('n');
    expect(rExact.sideA.rows[0]?.qty).toBe(1);
    expect(rExact.sideA.techIds).toContain(67);
    assertDuelParamsValidZeroError(rExact.searchParams!, 'n');

    const rAfter = buildSandboxDuelExport({ mode: 'single', core: CORE, trees, dataVersion: DATA_VER, snapshotA: sAfter });
    expect(rAfter.ready).toBe(true);
    expect(rAfter.sideA.rows[0]?.qty).toBe(2);
    expect(rAfter.sideA.techIds).toContain(67);
    assertDuelParamsValidZeroError(rAfter.searchParams!, 'n');

    const clickingCastle = makeSyntheticTimeline({
      ageUps: [
        { age: 'feudal', clickAt: 480, reachAt: 610, errSec: { early: 0, late: 0 } },
        { age: 'castle', clickAt: 760, reachAt: 0, errSec: { early: 0, late: 0 } },
      ],
    });
    const snapClicking = extractSandboxSnapshotAt(clickingCastle, 900, { lookup: LOOKUP });
    expect(snapClicking.reachedAge).toBe(2);
  });

  it('maa-archers-18 升级武士 75 前后精确产出 74x3 -> 75x3，且默认时刻落点含箭羽 199（P1-1）', () => {
    const bo = buildOrders.find((b) => b.id === 'maa-archers-18')!;
    const tl = simulateBuild(bo, 'Generic', ECO, UPS);
    const upEv = tl.combatTrace?.unitUpgrades.find((u) => u.toUnitId === 75);
    expect(upEv).toBeDefined();
    const fletchDone = tl.combatTrace?.techDoneAt[199];
    expect(fletchDone).toBeDefined();

    const beforeUp = extractSandboxSnapshotAt(tl, upEv!.doneAt - 0.1, { lookup: LOOKUP, civ: 'Franks' });
    const afterUp = extractSandboxSnapshotAt(tl, upEv!.doneAt + 0.1, { lookup: LOOKUP, civ: 'Franks' });
    const resBefore = buildSandboxDuelExport({ mode: 'single', core: CORE, trees, dataVersion: DATA_VER, snapshotA: beforeUp });
    const resAfter = buildSandboxDuelExport({ mode: 'single', core: CORE, trees, dataVersion: DATA_VER, snapshotA: afterUp });
    expect(resBefore.sideA.rows.find((r) => r.unitId === 74)?.qty).toBe(3);
    expect(resBefore.sideA.rows.find((r) => r.unitId === 75)).toBeUndefined();
    expect(resAfter.sideA.rows.find((r) => r.unitId === 74)).toBeUndefined();
    expect(resAfter.sideA.rows.find((r) => r.unitId === 75)?.qty).toBe(3);

    const defGeneric = findDefaultSnapshotSec(tl, { core: CORE, trees, civ: 'Generic', lookup: LOOKUP });
    const defFranks = findDefaultSnapshotSec(tl, { core: CORE, trees, civ: 'Franks', lookup: LOOKUP });
    expect(defGeneric).toBeGreaterThanOrEqual(fletchDone! - 1e-6);
    expect(defGeneric).toBeLessThanOrEqual(timelineEndSec(tl));
    expect(defFranks).toBe(defGeneric);

    const snapDef = extractSandboxSnapshotAt(tl, defFranks, { lookup: LOOKUP, civ: 'Franks' });
    const expDef = buildSandboxDuelExport({
      mode: 'single',
      core: CORE,
      trees,
      dataVersion: DATA_VER,
      snapshotA: snapDef,
      optionsA: { originalCiv: 'Generic', civOverride: 'Franks' },
    });
    expect(expDef.ready).toBe(true);
    expect(expDef.protocol).toBe('mix');
    expect(expDef.sideA.rows.map((r) => [r.unitId, r.qty])).toEqual(
      expect.arrayContaining([
        [75, 3],
        [4, 1],
        [93, 1],
      ]),
    );
    expect(expDef.sideA.techIds).toContain(199);
    expect(expDef.sideA.techIds).not.toContain(22);
    expect(expDef.sideA.techIds).not.toContain(202);
    assertDuelParamsValidZeroError(expDef.searchParams!, 'mix');

    const nodes = extractTimelineKeyNodes({ timelineA: tl, core: CORE, trees, civA: 'Franks', lookup: LOOKUP });
    expect(nodes.some((n) => n.kind === 'upgrade' && n.labelZh.includes('武士'))).toBe(true);
    expect(nodes.some((n) => n.kind === 'combat_tech')).toBe(true);
  });

  it('findDefaultSnapshotSec 合成「末兵后补军科+纯经/僧侣尾巴」、「末兵后补升级」与纯经济回退', () => {
    const tlTechTail = makeSyntheticTimeline({
      combatTrace: {
        startVillagers: 3,
        armyBatches: [
          { unitId: 4, buildingId: 87, startedAt: 765, doneAt: 800.0, source: 'order_step' },
          { unitId: 125, buildingId: 104, startedAt: 869, doneAt: 920.0, source: 'order_step' },
        ],
        unitUpgrades: [],
        techDoneAt: { 199: 840.0, 203: 900.0 },
      },
    });
    expect(findDefaultSnapshotSec(tlTechTail, { core: CORE, trees, civ: 'Britons', lookup: LOOKUP })).toBe(840.0);
    expect(findDefaultSnapshotSec(tlTechTail, { core: CORE, trees, civ: 'Generic', lookup: LOOKUP })).toBe(840.0);

    const tlUpgradeTail = makeSyntheticTimeline({
      ageUps: [{ age: 'feudal', clickAt: 470, reachAt: 600, errSec: { early: 0, late: 0 } }],
      steps: [
        {
          index: 0,
          vils: 3,
          action: 'assign',
          startAt: 0,
          doneAt: 700,
          errSec: { early: 0, late: 0 },
          stock: { food: 200, wood: 200, gold: 100, stone: 200 },
          pop: { used: 4, cap: 5 },
          villagers: { food: 3, wood: 0, gold: 0, stone: 0, build: 0, idle: 0 },
          anomalies: [],
        },
      ],
      combatTrace: {
        startVillagers: 3,
        armyBatches: [
          { unitId: 74, buildingId: 12, startedAt: 520, doneAt: 550.0, source: 'order_step' },
          { unitId: 74, buildingId: 12, startedAt: 520, doneAt: 550.0, source: 'order_step' },
          { unitId: 74, buildingId: 12, startedAt: 520, doneAt: 550.0, source: 'order_step' },
        ],
        unitUpgrades: [{ toUnitId: 75, doneAt: 640.0 }],
        techDoneAt: { 202: 700.0 },
      },
    });
    expect(findDefaultSnapshotSec(tlUpgradeTail, { core: CORE, trees, civ: 'Franks', lookup: LOOKUP })).toBe(640.0);

    for (const boId of ['fast-castle-boom', 'hybrid-fish-18'] as const) {
      const bo = buildOrders.find((b) => b.id === boId)!;
      const tl = simulateBuild(bo, 'Generic', ECO, UPS);
      const sec = findDefaultSnapshotSec(tl, { core: CORE, trees, civ: 'Generic', lookup: LOOKUP });
      expect(Number.isFinite(sec)).toBe(true);
      expect(sec).toBe(timelineEndSec(tl));
    }

    const monkBeforeKnight = makeSyntheticTimeline({
      combatTrace: {
        startVillagers: 3,
        armyBatches: [
          { unitId: 125, buildingId: 104, startedAt: 850, doneAt: 900.0, source: 'steady' },
          { unitId: 38, buildingId: 101, startedAt: 960, doneAt: 990.0, source: 'steady' },
        ],
        unitUpgrades: [],
        techDoneAt: {},
      },
    });
    expect(findFirstCombatUnitTime(monkBeforeKnight, { core: CORE, trees, civ: 'Franks', lookup: LOOKUP })).toBe(990.0);
  });
});

describe('#1959 双协议编码、24 组同龄标杆对手与 C5 显式军科', () => {
  it('A/B 单兵 m=n 与混编 m=mix 经真实接收端解码/解析 0 报错且零 c/f 泄漏', () => {
    const snapA1 = makeSnap({
      civ: 'Franks',
      reachedAge: 3,
      army: [{ unitId: 38, count: 6, source: 'steady', bySource: { steady: 6 } }],
      completedTechIds: [67, 202],
    });
    const snapB1 = makeSnap({
      civ: 'Britons',
      reachedAge: 3,
      army: [{ unitId: 24, count: 10, source: 'steady', bySource: { steady: 10 } }],
      completedTechIds: [199],
    });
    const singleProto = buildSandboxDuelExport({ mode: 'ab', core: CORE, trees, dataVersion: DATA_VER, snapshotA: snapA1, snapshotB: snapB1 });
    expect(singleProto.ready).toBe(true);
    expect(singleProto.protocol).toBe('n');
    expect(singleProto.routePath).toContain('a=38.Franks.3.67');
    expect(singleProto.routePath).toContain('b=24.Britons.3.199');
    expect(singleProto.routePath).toContain('na=6');
    expect(singleProto.routePath).toContain('nb=10');
    assertDuelParamsValidZeroError(singleProto.searchParams!, 'n');

    const snapBMix = makeSnap({
      civ: 'Britons',
      reachedAge: 3,
      army: [
        { unitId: 24, count: 10, source: 'steady', bySource: { steady: 10 } },
        { unitId: 358, count: 4, source: 'steady', bySource: { steady: 4 } },
      ],
      completedTechIds: [199],
    });
    const mixProto = buildSandboxDuelExport({ mode: 'ab', core: CORE, trees, dataVersion: DATA_VER, snapshotA: snapA1, snapshotB: snapBMix });
    expect(mixProto.ready).toBe(true);
    expect(mixProto.protocol).toBe('mix');
    // 默认受击顺序：近战长枪兵 358 在前，远程弩手 24 在后
    expect(mixProto.sideB.rows.map((r) => r.unitId)).toEqual([358, 24]);
    assertDuelParamsValidZeroError(mixProto.searchParams!, 'mix');
  });

  it('4 时代 × 3 预设 × 军科关/开 = 24 组标杆对手全绿，零 c/f 泄漏且双协议接收端 0 报错', () => {
    const sampleA: Record<SandboxDuelAge, SandboxTimeSnapshot> = {
      1: makeSnap({ civ: 'Franks', reachedAge: 1, army: [{ unitId: 74, count: 3, source: 'order_step', bySource: { order_step: 3 } }] }),
      2: makeSnap({
        civ: 'Franks',
        reachedAge: 2,
        army: [
          { unitId: 448, count: 4, source: 'steady', bySource: { steady: 4 } },
          { unitId: 93, count: 2, source: 'steady', bySource: { steady: 2 } },
        ],
      }),
      3: makeSnap({ civ: 'Franks', reachedAge: 3, army: [{ unitId: 38, count: 6, source: 'steady', bySource: { steady: 6 } }] }),
      4: makeSnap({
        civ: 'Franks',
        reachedAge: 4,
        army: [
          { unitId: 569, count: 12, source: 'steady', bySource: { steady: 12 } },
          { unitId: 359, count: 8, source: 'steady', bySource: { steady: 8 } },
        ],
      }),
    };

    let checked = 0;
    for (const age of [1, 2, 3, 4] as const) {
      const presets = getBenchmarkOpponentsForAge(age, { core: CORE, trees, simCtx });
      expect(presets).toHaveLength(3);
      for (const preset of presets) {
        for (const withStandardTechs of [false, true]) {
          const res = buildSandboxDuelExport({
            mode: 'single',
            core: CORE,
            trees,
            dataVersion: DATA_VER,
            snapshotA: sampleA[age],
            opponentB: { civ: preset.civ, age: preset.age, unitId: preset.unitId, qty: preset.qty, withStandardTechs },
          });
          expect(res.ready, `${preset.id} tech=${withStandardTechs}`).toBe(true);
          expect(res.routePath).not.toMatch(/\.[cf](?:&|$)/);
          assertDuelParamsValidZeroError(res.searchParams!, res.protocol!);
          checked += 1;
        }
      }
    }
    expect(checked).toBe(24);
  });

  it('C5 科技不动点前置裁剪、超时代过滤与免费文明军科（马扎尔 67 / 高丽 211）精确边界', () => {
    const knight = CORE.unitById[38]!;
    // 仅有 68 铸铁却缺前置 67 锻造 + 含帝王鼓风炉 75（城堡超时代）
    const pruned = filterExplicitMilitaryTechs({
      simCtx,
      core: CORE,
      trees,
      civ: 'Franks',
      age: 3,
      keptUnits: [knight],
      completedTechIds: [68, 75, 202],
    });
    expect(pruned.techIds).toEqual([]);
    expect(pruned.omittedTechs).toEqual(
      expect.arrayContaining([expect.objectContaining({ techId: 68, kind: 'missing_prereq' }), expect.objectContaining({ techId: 75, kind: 'above_age' })]),
    );
    expect(pruned.omittedTechs.some((t) => t.techId === 202)).toBe(false);

    // 免费军科：马扎尔在封建获得 67、在黑暗绝不泄漏 67
    const magTimeline = makeSyntheticTimeline({
      civ: 'Magyars',
      ageUps: [{ age: 'feudal', clickAt: 470, reachAt: 600, errSec: { early: 0, late: 0 } }],
      combatTrace: {
        startVillagers: 3,
        armyBatches: [{ unitId: 74, buildingId: 12, startedAt: 400, doneAt: 421, source: 'order_step' }],
        unitUpgrades: [],
        techDoneAt: {},
      },
    });
    const darkSnap = extractSandboxSnapshotAt(magTimeline, 500, { lookup: LOOKUP, civ: 'Magyars' });
    const feudalSnap = extractSandboxSnapshotAt(magTimeline, 620, { lookup: LOOKUP, civ: 'Magyars' });
    const expDark = buildSandboxDuelExport({ mode: 'single', core: CORE, trees, dataVersion: DATA_VER, snapshotA: darkSnap });
    const expFeudal = buildSandboxDuelExport({ mode: 'single', core: CORE, trees, dataVersion: DATA_VER, snapshotA: feudalSnap });
    expect(expDark.sideA.techIds).not.toContain(67);
    expect(expFeudal.sideA.techIds).toContain(67);
    assertDuelParamsValidZeroError(expFeudal.searchParams!, expFeudal.protocol!);
  });
});
