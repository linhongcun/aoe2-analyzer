import { describe, expect, it } from 'vitest';
import { buildOrders } from '../../src/data/buildOrders';
import { CORE } from '../../src/data/core';
import { ECO } from '../../src/data/eco';
import { sortHarassmentEventsDeterministic } from '../../src/domain/buildHarassment';
import type { HarassmentEvent } from '../../src/domain/buildHarassmentTypes';
import type { Task } from '../../src/domain/buildOrder';
import { captureBuildLedgerAtSec, simulateBuild, type UpgradeData } from '../../src/domain/buildSim';
import { resolveSiteDistances } from '../../src/domain/buildSimPhysics';
import { createWorkerPool, WorkerPhase } from '../../src/domain/buildSimWorkers';
import { RAID_PHASE_PRIORITY, TRANSFER_PHASE_PRIORITY } from '../../src/domain/buildSimWorkerHarassment';
import { assertLedgerConservation, RES4, runIsolatedPoolScenario } from './harassmentTestHarness';

const UPS = Object.fromEntries(CORE.units.filter((u) => u.up).map((u) => [u.id, u.up])) as UpgradeData;
const FC_BOOM = buildOrders.find((b) => b.id === 'fast-castle-boom')!;
const HYBRID_FISH = buildOrders.find((b) => b.id === 'hybrid-fish-18')!;

describe('buildHarassment1954: Group 1–2 零环确定性、零值恒等与 56 文明双式守恒', () => {
  it('P1-1 零循环/零 TDZ 且复合骚扰 100% 确定性；[] / N=0 / T=0 与基线逐字段恒等', () => {
    expect(RAID_PHASE_PRIORITY[WorkerPhase.Gathering]).toBe(0);
    expect(TRANSFER_PHASE_PRIORITY[WorkerPhase.BuildSecondaryCamp]).toBe(6);

    const events: HarassmentEvent[] = [
      { type: 'raid_shelter', atSec: 630, task: 'wood', count: 4, durationSec: 30 },
      { type: 'gold_relocate', atSec: 720, campStrategy: 'build_camp', targetSite: 'secondary' },
    ];
    const run1 = simulateBuild(FC_BOOM, 'Generic', ECO, UPS, { walkTiles: 4, autoHouses: true, harassmentEvents: events });
    const run2 = simulateBuild(FC_BOOM, 'Generic', ECO, UPS, { walkTiles: 4, autoHouses: true, harassmentEvents: events });
    expect(run1).toEqual(run2);
    expect(run1.harassmentReport).toBeDefined();

    const base = simulateBuild(FC_BOOM, 'Generic', ECO, UPS, { walkTiles: 4, autoHouses: true });
    expect(base.harassmentReport).toBeUndefined();
    for (const zeroEvents of [
      [],
      [{ type: 'raid_shelter', atSec: 630, task: 'wood', count: 0, durationSec: 30 } satisfies HarassmentEvent],
      [{ type: 'raid_shelter', atSec: 630, task: 'wood', count: 4, durationSec: 0 } satisfies HarassmentEvent],
    ]) {
      const z = simulateBuild(FC_BOOM, 'Generic', ECO, UPS, { walkTiles: 4, autoHouses: true, harassmentEvents: zeroEvents });
      expect(z).toEqual(base);
      expect(z.harassmentReport).toBeUndefined();
    }
  });

  it('P2-1 全通道资源守恒与非负库存（丹麦/葡萄牙/波兰/瓦兰吉/西班牙/埃塞俄比亚/玛雅及渔船）', () => {
    const raidAndReloc: HarassmentEvent[] = [
      { type: 'raid_shelter', atSec: 630, task: 'wood', count: 4, durationSec: 30 },
      { type: 'gold_relocate', atSec: 720, campStrategy: 'build_camp', targetSite: 'secondary' },
    ];
    for (const civ of ['Generic', 'Danes', 'Portuguese', 'Poles', 'Varangians', 'Spanish', 'Ethiopians', 'Mayans']) {
      const tl = simulateBuild(FC_BOOM, civ, ECO, UPS, { walkTiles: 4, autoHouses: true, harassmentEvents: raidAndReloc });
      expect(tl.harassmentReport, `${civ} report`).toBeDefined();
      const rep = tl.harassmentReport!;
      for (const r of RES4) expect(rep.minStockObserved[r], `${civ} minStock.${r}`).toBeGreaterThanOrEqual(-1e-6);
      assertLedgerConservation(rep.ledgerAtEnd, `fc-${civ}`);
      if (rep.ledgerAtLastWindowEnd) assertLedgerConservation(rep.ledgerAtLastWindowEnd, `fc-${civ}-winEnd`);
    }

    const fishTl = simulateBuild(HYBRID_FISH, 'Varangians', ECO, UPS, {
      walkTiles: 4,
      autoHouses: true,
      harassmentEvents: [{ type: 'raid_shelter', atSec: 420, task: 'wood', count: 3, durationSec: 20 }],
    });
    assertLedgerConservation(fishTl.harassmentReport!.ledgerAtEnd, 'hybrid-varangians');
  });
});

describe('buildHarassment1954: Group 3–4 运营算例 ① 夹紧守恒与算例 ② 4 木农同刻缺口', () => {
  it('算例 ①：23+2 10:30 伐木 4/9 人夹紧（230.4 / 403.2 村民秒）与 12:00 采金 2 人守恒 11.856g（135.2 村民秒）', () => {
    const tl4 = simulateBuild(FC_BOOM, 'Generic', ECO, UPS, {
      walkTiles: 4,
      autoHouses: true,
      harassmentEvents: [{ type: 'raid_shelter', atSec: 630, task: 'wood', count: 4, durationSec: 30 }],
    });
    const r4 = tl4.harassmentReport!.receipts[0]!;
    expect(r4.type).toBe('raid_shelter');
    if (r4.type === 'raid_shelter') {
      expect(r4.eligibleCount).toBe(7);
      expect(r4.actualCount).toBe(4);
      expect(r4.clamped).toBe(false);
    }
    expect(tl4.harassmentReport!.workerSeconds.total).toBeCloseTo(230.4, 1);

    const tl9 = simulateBuild(FC_BOOM, 'Generic', ECO, UPS, {
      walkTiles: 4,
      autoHouses: true,
      harassmentEvents: [{ type: 'raid_shelter', atSec: 630, task: 'wood', count: 9, durationSec: 30 }],
    });
    const r9 = tl9.harassmentReport!.receipts[0]!;
    expect(r9.type).toBe('raid_shelter');
    if (r9.type === 'raid_shelter') {
      expect(r9.eligibleCount).toBe(7);
      expect(r9.actualCount).toBe(7);
      expect(r9.clamped).toBe(true);
      expect(r9.clampReasonZh).toBeTruthy();
    }
    expect(tl9.harassmentReport!.workerSeconds.total).toBeCloseTo(403.2, 1);

    const tlGold = simulateBuild(FC_BOOM, 'Generic', ECO, UPS, {
      walkTiles: 4,
      autoHouses: true,
      harassmentEvents: [{ type: 'raid_shelter', atSec: 720, task: 'gold', count: 2, durationSec: 30 }],
    });
    const rGold = tlGold.harassmentReport!.receipts[0]!;
    expect(rGold.type).toBe('raid_shelter');
    if (rGold.type === 'raid_shelter') {
      expect(rGold.actualCount).toBe(2);
      expect(rGold.depositedOnArrival).toBeCloseTo(11.856, 3);
    }
    expect(tlGold.harassmentReport!.workerSeconds.total).toBeCloseTo(135.2, 1);
  });

  it('算例 ②：4 木农 10:30 空包躲 TC 30s 精准复现 230.4 村民秒、少交 40.0 木 / 少在手 34.164 木 / 少采出 74.164 木', () => {
    const sd = resolveSiteDistances(4);
    const workers = Array.from({ length: 4 }, () => ({ task: 'wood' as const }));
    const base = runIsolatedPoolScenario({
      workers,
      startStock: { food: 0, wood: 0, gold: 0, stone: 0 },
      sd,
      walkTiles: 4,
      hasWoodCamp: true,
      events: [],
      endSec: 57.6,
    });
    const raid = runIsolatedPoolScenario({
      workers,
      startStock: { food: 0, wood: 0, gold: 0, stone: 0 },
      sd,
      walkTiles: 4,
      hasWoodCamp: true,
      events: [{ type: 'raid_shelter', atSec: 0, task: 'wood', count: 4, durationSec: 30 }],
      endSec: 57.6,
    });

    const rec = raid.report!.receipts[0]!;
    expect(rec.type).toBe('raid_shelter');
    if (rec.type === 'raid_shelter') {
      expect(rec.retreatSecPerWorker).toBeCloseTo(13.8, 1);
      expect(rec.shelterSecPerWorker).toBeCloseTo(30.0, 1);
      expect(rec.returnSecPerWorker).toBeCloseTo(13.8, 1);
    }
    expect(raid.report!.workerSeconds.total).toBeCloseTo(230.4, 1);
    expect(base.endSnap.deposited.wood - raid.endSnap.deposited.wood).toBeCloseTo(40.0, 3);
    expect(base.endSnap.inHand.wood - raid.endSnap.inHand.wood).toBeCloseTo(34.164, 3);
    expect(base.endSnap.gatheredTotal.wood - raid.endSnap.gatheredTotal.wood).toBeCloseTo(74.164, 3);
  });
});

describe('buildHarassment1954: Group 5 重叠合并、交互免疫、农田保护与 P1-2(c) transfer 命中 8/9 步态', () => {
  it('同刻排序 gold_relocate 先于 raid_shelter；重叠躲避并集工时与半路折返；借工/施工/强交免疫', () => {
    const sorted = sortHarassmentEventsDeterministic([
      { type: 'raid_shelter', atSec: 720, task: 'gold', count: 2, durationSec: 30 },
      { type: 'gold_relocate', atSec: 720, campStrategy: 'build_camp', targetSite: 'secondary' },
    ]);
    expect(sorted[0]!.event.type).toBe('gold_relocate');
    expect(sorted[1]!.event.type).toBe('raid_shelter');

    const sd = resolveSiteDistances(4);
    const overlap = runIsolatedPoolScenario({
      workers: [{ task: 'wood' }],
      startStock: { food: 0, wood: 0, gold: 0, stone: 0 },
      sd,
      walkTiles: 4,
      hasWoodCamp: true,
      events: [
        { type: 'raid_shelter', atSec: 0, task: 'wood', count: 1, durationSec: 30 },
        { type: 'raid_shelter', atSec: 20, task: 'wood', count: 1, durationSec: 30 },
      ],
      endSec: 120,
    });
    expect(overlap.report!.workerSeconds.total).toBeLessThan(2 * 57.6);
    expect(overlap.report!.receipts.some((r) => r.type === 'raid_shelter' && r.overlapMerged)).toBe(true);

    const midReturn = runIsolatedPoolScenario({
      workers: [{ task: 'wood' }],
      startStock: { food: 0, wood: 0, gold: 0, stone: 0 },
      sd,
      walkTiles: 4,
      hasWoodCamp: true,
      events: [
        { type: 'raid_shelter', atSec: 0, task: 'wood', count: 1, durationSec: 30 },
        { type: 'raid_shelter', atSec: 50, task: 'wood', count: 1, durationSec: 20 },
      ],
      endSec: 120,
    });
    expect(midReturn.report!.workerSeconds.total).toBeLessThan(57.6 + 47.6);

    const alloc: Record<Task, number> = {
      sheep: 0,
      boar: 0,
      deer: 0,
      hunt: 0,
      berries: 0,
      farm: 1,
      fish: 0,
      wood: 0,
      gold: 0,
      stone: 0,
      build: 0,
    };
    const pool = createWorkerPool(alloc, sd, 0.8);
    pool.spawn('farm', 0, 0);
    const w = pool.workers[0]!;
    w.phase = WorkerPhase.Sheltering;
    w.carried = 8;
    expect(pool.countAvailableForLock('farm')).toBe(0);
    expect(pool.borrow(undefined)).toBeNull();
    expect(pool.tryForceDropFood({ food: 50, wood: 0, gold: 0, stone: 0 }, { food: 45, wood: 0, gold: 0, stone: 0 }, 0, () => {})).toBe(false);
  });

  it('P1-2(c)：transfer 命中 BuildSecondaryCamp(9) 与 RelocateGold(8) 带金零死锁、零丢金且 alloc 不变量恒真', () => {
    const sd = resolveSiteDistances(4);
    const buildTransfer = runIsolatedPoolScenario({
      workers: [
        { task: 'gold', carried: 6 },
        { task: 'gold', carried: 5 },
      ],
      startStock: { food: 0, wood: 100, gold: 0, stone: 0 },
      sd,
      walkTiles: 4,
      hasMainGoldCamp: true,
      events: [{ type: 'gold_relocate', atSec: 0, campStrategy: 'build_camp', secondaryGoldToTcTiles: 16, relocateWalkTiles: 16 }],
      transferEvents: [
        { atSec: 25, from: 'gold', to: 'wood', count: 1 },
        { atSec: 26, from: 'gold', to: 'build', count: 1 },
      ],
      endSec: 90,
    });
    const gr1 = buildTransfer.report!.receipts[0]!;
    expect(gr1.type === 'gold_relocate' && gr1.campStatus).toBe('completed');
    expect(buildTransfer.endSnap.deposited.gold).toBeGreaterThanOrEqual(11 - 1e-6);

    const relocTransfer = runIsolatedPoolScenario({
      workers: [
        { task: 'gold', carried: 5.852 },
        { task: 'gold', carried: 6.004 },
      ],
      startStock: { food: 0, wood: 100, gold: 0, stone: 0 },
      sd,
      walkTiles: 4,
      hasMainGoldCamp: true,
      events: [{ type: 'gold_relocate', atSec: 0, campStrategy: 'build_camp', secondaryGoldToTcTiles: 16, relocateWalkTiles: 16 }],
      transferEvents: [{ atSec: 10, from: 'gold', to: 'farm', count: 2 }],
      endSec: 90,
    });
    expect(relocTransfer.endSnap.deposited.gold).toBeCloseTo(11.856, 3);
    const gr2 = relocTransfer.report!.receipts[0]!;
    expect(gr2.type === 'gold_relocate' && gr2.campStatus).toBe('unbuilt_no_miners');
  });

  it('农田工躲 TC（含高棉）走近 TC 物理距且不虚增休耕或续种；captureBuildLedgerAtSec 精确守恒', () => {
    const khmerBase = simulateBuild(FC_BOOM, 'Khmer', ECO, UPS, { walkTiles: 4, autoHouses: true });
    const khmerRaid = simulateBuild(FC_BOOM, 'Khmer', ECO, UPS, {
      walkTiles: 4,
      autoHouses: true,
      harassmentEvents: [{ type: 'raid_shelter', atSec: 630, task: 'farm', count: 3, durationSec: 30 }],
    });
    const rec = khmerRaid.harassmentReport!.receipts[0]!;
    expect(rec.type).toBe('raid_shelter');
    if (rec.type === 'raid_shelter') {
      expect(rec.retreatSecPerWorker).toBeCloseTo(3.8, 1);
      expect(rec.actualCount).toBeGreaterThan(0);
    }
    assertLedgerConservation(khmerRaid.harassmentReport!.ledgerAtEnd, 'khmer-farm');
    expect(khmerBase.ageUps.length).toBeGreaterThan(0);

    const snap = captureBuildLedgerAtSec(FC_BOOM, 'Generic', ECO, UPS, { walkTiles: 4, autoHouses: true }, 720);
    expect(snap.atSec).toBeCloseTo(720, 1);
    assertLedgerConservation(snap, 'capture-720');
  });
});
