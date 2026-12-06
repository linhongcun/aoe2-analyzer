/**
 * Rule 4 冻结契约与 buildSnapshotDataLookup 回归单测（issue 1955 · 面向下游 issue 1959）。
 */
import { describe, expect, it } from 'vitest';
import { buildOrders } from '../../src/data/buildOrders';
import { CORE } from '../../src/data/core';
import { ECO } from '../../src/data/eco';
import { loadTrees } from '../../src/data';
import { simulateBuild, type BuildTimeline, type UpgradeData } from '../../src/domain/buildSim';
import { planCustomBuild, type CustomBuildGoal } from '../../src/domain/customBuildPlanner';
import { DAT } from '../../src/domain/datEffects';
import { extractSandboxSnapshotAt, NON_COMBAT_ECO_UNIT_IDS, timelineEndSec, VILLAGER_FORM_UNIT_IDS } from '../../src/domain/sandboxSnapshot';
import { buildSnapshotDataLookup } from '../../src/domain/sandboxSnapshotLookup';

const UPS = Object.fromEntries(CORE.units.filter((u) => u.up).map((u) => [u.id, u.up])) as UpgradeData;
const LOOKUP = buildSnapshotDataLookup(CORE, DAT.civs);

function makeSyntheticTimeline(overrides: Partial<BuildTimeline> = {}): BuildTimeline {
  return {
    buildId: 'synthetic-1955',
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

describe('buildSnapshotDataLookup 零假阳性与前置闭包（R1 P1-3）', () => {
  it('西班牙 11 项铁匠铺免金与越南 14 项经济科技免木零假阳性', () => {
    const spanishImp = LOOKUP.freeCivTechIdsAtAge!('Spanish', 4, new Set());
    // 西班牙 11 项免金铁匠铺（67/68/75/199/200/201/74/76/77/81/82/80/211/212/219）均非研究时间 set 0，绝不得误报
    for (const bsId of [67, 68, 75, 199, 200, 201, 74, 76, 77, 81, 82, 80, 211, 212, 219]) {
      expect(spanishImp).not.toContain(bsId);
    }

    const vietnameseCastle = LOOKUP.freeCivTechIdsAtAge!('Vietnamese', 3, new Set());
    const vietnameseImp = LOOKUP.freeCivTechIdsAtAge!('Vietnamese', 4, new Set());
    // 越南 14 项免木经济科技均非免费时间，城堡应为 []，帝王仅含 315 征招
    for (const ecoId of [202, 203, 221, 14, 13, 12, 55, 182, 278, 279, 213, 249]) {
      expect(vietnameseCastle).not.toContain(ecoId);
      expect(vietnameseImp).not.toContain(ecoId);
    }
    expect(vietnameseImp).toContain(315);
  });

  it('高丽炮塔 64 受化学 47 前置门控；马扎尔 67->68->75 与高丽 211->212->219 按时代串联解锁', () => {
    const korNoChem = LOOKUP.freeCivTechIdsAtAge!('Koreans', 4, new Set());
    expect(korNoChem).not.toContain(64);
    expect(korNoChem).toEqual(expect.arrayContaining([211, 212, 219]));

    const korWithChem = LOOKUP.freeCivTechIdsAtAge!('Koreans', 4, new Set([47]));
    expect(korWithChem).toContain(64);

    expect(LOOKUP.freeCivTechIdsAtAge!('Magyars', 2, new Set())).toContain(67);
    expect(LOOKUP.freeCivTechIdsAtAge!('Magyars', 2, new Set())).not.toContain(68);
    expect(LOOKUP.freeCivTechIdsAtAge!('Magyars', 3, new Set())).toEqual(expect.arrayContaining([67, 68]));
    expect(LOOKUP.freeCivTechIdsAtAge!('Magyars', 3, new Set())).not.toContain(75);
    expect(LOOKUP.freeCivTechIdsAtAge!('Magyars', 4, new Set())).toEqual(expect.arrayContaining([67, 68, 75]));

    expect(LOOKUP.freeCivTechIdsAtAge!('Turks', 3, new Set())).not.toContain(47);
    expect(LOOKUP.freeCivTechIdsAtAge!('Turks', 4, new Set())).toContain(47);
  });

  it('精确派生 6 项免费单位升级（保加利亚 75/77/473、埃塞俄比亚 358 避开 1787、土耳其 546/441）', () => {
    expect(LOOKUP.freeCivUnitUpgradesAtAge!('Bulgarians', 1)).toEqual([]);
    expect(LOOKUP.freeCivUnitUpgradesAtAge!('Bulgarians', 2)).toEqual([75]);
    expect(LOOKUP.freeCivUnitUpgradesAtAge!('Bulgarians', 3)).toEqual([75, 77]);
    expect(LOOKUP.freeCivUnitUpgradesAtAge!('Bulgarians', 4)).toEqual([75, 77, 473]);

    const ethCastle = LOOKUP.freeCivUnitUpgradesAtAge!('Ethiopians', 3);
    expect(ethCastle).toEqual([358]);
    expect(ethCastle).not.toContain(1787);

    expect(LOOKUP.freeCivUnitUpgradesAtAge!('Turks', 2)).toEqual([]);
    expect(LOOKUP.freeCivUnitUpgradesAtAge!('Turks', 3)).toEqual([546]);
    expect(LOOKUP.freeCivUnitUpgradesAtAge!('Turks', 4)).toEqual([441, 546]);
  });
});

describe('extractSandboxSnapshotAt 精确同秒、排除规则、钳制与守恒不变量', () => {
  it('16:59.9 / 17:00.0 / 17:00.1 精确区分已成军、在训与科技完成', () => {
    const tl = makeSyntheticTimeline();
    const sBefore = extractSandboxSnapshotAt(tl, 1019.9, { lookup: LOOKUP });
    const sExact = extractSandboxSnapshotAt(tl, 1020.0, { lookup: LOOKUP });
    const sAfter = extractSandboxSnapshotAt(tl, 1020.1, { lookup: LOOKUP });

    expect(sBefore.army).toEqual([]);
    expect(sBefore.inTrainingArmy).toEqual([{ unitId: 38, count: 3 }]);
    expect(sBefore.completedTechIds).not.toContain(67);

    expect(sExact.army).toEqual([{ unitId: 38, count: 1, source: 'steady', bySource: { steady: 1 } }]);
    expect(sExact.inTrainingArmy).toEqual([{ unitId: 38, count: 2 }]);
    expect(sExact.completedTechIds).toContain(67);

    expect(sAfter.army).toEqual([{ unitId: 38, count: 2, source: 'steady', bySource: { steady: 2 } }]);
    expect(sAfter.inTrainingArmy).toEqual([{ unitId: 38, count: 1 }]);
    expect(sAfter.completedTechIds).toContain(67);
    expect(sExact.firstCombatUnitAt).toBe(1020);
  });

  it('未完工 ageUp（reachAt === 0）绝不误升时代；options.civ 正确覆写降级 Generic', () => {
    const tl = makeSyntheticTimeline({
      civ: 'Generic',
      ageUps: [
        { age: 'feudal', clickAt: 450, reachAt: 580, errSec: { early: 0, late: 0 } },
        { age: 'castle', clickAt: 760, reachAt: 0, errSec: { early: 0, late: 0 } },
      ],
    });
    const snap = extractSandboxSnapshotAt(tl, 900, { lookup: LOOKUP, civ: 'Magyars' });
    expect(snap.reachedAge).toBe(2);
    expect(snap.civ).toBe('Magyars');
    expect(snap.completedTechIds).toContain(67);
    expect(snap.completedTechIds).not.toContain(68);
  });

  it('严格排除 20 个村民形态 ID 与 4 个非战斗经济单位，保留僧侣 125 且 startingScoutIncluded === false', () => {
    const excludedIds = [...VILLAGER_FORM_UNIT_IDS, ...NON_COMBAT_ECO_UNIT_IDS];
    const tl = makeSyntheticTimeline({
      combatTrace: {
        startVillagers: 3,
        armyBatches: [
          ...excludedIds.map((id) => ({ unitId: id, buildingId: 109, startedAt: 10, doneAt: 35, source: 'order_step' as const })),
          { unitId: 125, buildingId: 104, startedAt: 950, doneAt: 1001, source: 'steady' },
          { unitId: 38, buildingId: 101, startedAt: 960, doneAt: 990, source: 'steady' },
        ],
        unitUpgrades: [],
        techDoneAt: {},
      },
    });
    const snap = extractSandboxSnapshotAt(tl, 1020, { lookup: LOOKUP });
    expect(snap.startingScoutIncluded).toBe(false);
    expect(snap.startingScoutCount).toBe(1);
    const ids = snap.army.map((r) => r.unitId);
    expect(ids).toEqual([38, 125]);
    for (const ex of excludedIds) {
      expect(ids).not.toContain(ex);
    }
  });

  it('maa-archers-18 升级武士 75 完成前后由 74x3 自动前推为 75x3 且不重复计数', () => {
    const bo = buildOrders.find((b) => b.id === 'maa-archers-18')!;
    const tl = simulateBuild(bo, 'Generic', ECO, UPS);
    const upEv = tl.combatTrace?.unitUpgrades.find((u) => u.toUnitId === 75);
    expect(upEv).toBeDefined();

    const beforeUp = extractSandboxSnapshotAt(tl, upEv!.doneAt - 0.1, { lookup: LOOKUP });
    const afterUp = extractSandboxSnapshotAt(tl, upEv!.doneAt + 0.1, { lookup: LOOKUP });
    const militiaBefore = beforeUp.army.find((r) => r.unitId === 74)?.count ?? 0;
    const maaBefore = beforeUp.army.find((r) => r.unitId === 75)?.count ?? 0;
    const militiaAfter = afterUp.army.find((r) => r.unitId === 74)?.count ?? 0;
    const maaAfter = afterUp.army.find((r) => r.unitId === 75)?.count ?? 0;

    expect(militiaBefore).toBeGreaterThanOrEqual(3);
    expect(maaBefore).toBe(0);
    expect(militiaAfter).toBe(0);
    expect(maaAfter).toBe(militiaBefore);
  });

  it('NaN / 负值 / 超尾安全钳制，全时间线满足不变量 #1–#5', async () => {
    const trees = await loadTrees();
    const goal: CustomBuildGoal = {
      schemaVersion: 1,
      civ: 'Franks',
      targetAge: 3,
      milestoneBuildings: [{ buildingId: 109, count: 2 }],
      steadyProduction: [{ unitId: 83, buildingId: 109, count: 3 }],
      techs: { loom: 'dark', ecoTechs: [14, 202] },
      horizonSec: 1500,
    };
    const res = planCustomBuild({ core: CORE, trees, eco: ECO }, goal);
    expect(res.status).toBe('feasible');
    const tl = res.timeline!;
    const end = timelineEndSec(tl);
    expect(end).toBe(1500);

    const sNan = extractSandboxSnapshotAt(tl, Number.NaN, { lookup: LOOKUP });
    expect(sNan.clamped).toBe(true);
    expect(sNan.atSec).toBe(end);

    const sNeg = extractSandboxSnapshotAt(tl, -30, { lookup: LOOKUP });
    expect(sNeg.clamped).toBe(true);
    expect(sNeg.atSec).toBe(0);

    const sOver = extractSandboxSnapshotAt(tl, 9999, { lookup: LOOKUP });
    expect(sOver.clamped).toBe(true);
    expect(sOver.atSec).toBe(end);

    // 抽样包括施工中（含借调与锁定施工工）时刻，验证守恒与单调性
    const checkpoints = [0, 300, 600, 930, 960, 1020, 1200, 1500];
    let prevAge = 1;
    let prevTechs = new Set<number>();
    for (const sec of checkpoints) {
      const s = extractSandboxSnapshotAt(tl, sec, { lookup: LOOKUP });
      expect(s.villagers.alive).toBe(s.villagers.start + s.villagers.paid + s.villagers.bonus);
      expect(s.villagers.byTaskExact).toBe(true);
      const sumTasks =
        s.villagers.byTask.food +
        s.villagers.byTask.wood +
        s.villagers.byTask.gold +
        s.villagers.byTask.stone +
        s.villagers.byTask.build +
        s.villagers.byTask.idle;
      expect(sumTasks).toBe(s.villagers.alive);
      expect(s.reachedAge).toBeGreaterThanOrEqual(prevAge);
      for (const tid of prevTechs) expect(s.completedTechIds).toContain(tid);
      prevAge = s.reachedAge;
      prevTechs = new Set(s.completedTechIds);
    }
  });
});
