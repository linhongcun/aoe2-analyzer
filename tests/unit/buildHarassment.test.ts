// 骚扰模拟（躲 TC / 转次金）、物理守恒、多文明营地、A/B 对称账本与 URL 编解码（合并原 4 份 buildHarassment*1954 文件）。
import { describe, expect, it } from 'vitest';
import trees from '../../data/game/trees.json';
import { civs } from '../../src/data';
import { buildOrders } from '../../src/data/buildOrders';
import { CORE } from '../../src/data/core';
import { ECO } from '../../src/data/eco';
import { getMapPhysicalModel } from '../../src/data/mapModels';
import {
  decodeHarassmentAbOverride, decodeHarassmentParam, describeCivMiningCamp, encodeHarassmentAbDiff, encodeHarassmentParam,
  eventToDraftRow, extractMapGoldRelocateDefaults, normalizeMiningDropOffBuilding,
  sortHarassmentEventsDeterministic, validateHarassmentEventDrafts,
} from '../../src/domain/buildHarassment';
import { createHarassmentRuntime, createSimResourceLedger } from '../../src/domain/buildHarassmentRuntime';
import type { HarassmentEvent, HarassmentLedgerSnapshot } from '../../src/domain/buildHarassmentTypes';
import { extractMapGoldRelocateDistances, extractMapSiteDistances, mapNominalMineCaps } from '../../src/domain/buildMapEnv';
import type { Task } from '../../src/domain/buildOrder';
import { captureBuildLedgerAtSec, resolveCivBuildingQuote, simulateBuild, type Res, type Stock, type UpgradeData } from '../../src/domain/buildSim';
import { resolveSiteDistances } from '../../src/domain/buildSimPhysics';
import { RAID_PHASE_PRIORITY, TRANSFER_PHASE_PRIORITY } from '../../src/domain/buildSimWorkerHarassment';
import { createWorkerPool, WorkerPhase } from '../../src/domain/buildSimWorkers';
import type { Trees } from '../../src/domain/types';
import { extractSandboxSnapshotAt } from '../../src/domain/sandboxSnapshot';
import { compareCompactBuilds, symmetricRound } from '../../src/features/builds/custom/buildCompare';
import { resolveCompareSlot } from '../../src/features/builds/custom/buildCompareSlots';
import { rulesForCustomBuild } from '../../src/features/builds/custom/customBuildCatalog';
import { cloneCustomBuildDraft, decodeCustomBuildQuery, DEFAULT_CUSTOM_BUILD_DRAFT, encodeCustomBuildQuery } from '../../src/features/builds/custom/customBuildCodec';
import { planDraft } from '../../src/features/builds/custom/plannerAdapter';
import {
  decodeSandboxAbQuery, encodeSandboxAbQuery,
  SANDBOX_FUTURE_EXTENSION_KEYS, snapshotFromSandboxSide, summarizeSandboxSideDiff, type SandboxAbState, type SandboxSideConfig,
} from '../../src/features/builds/custom/sandboxAb';
import { LEGACY_HARASSMENT_NOTICE } from '../../src/features/builds/harassmentPresets';

const RES4: readonly Res[] = ['food', 'wood', 'gold', 'stone'];
const CTX = { core: CORE, trees: trees as unknown as Trees };
const PLANNER_CTX = { core: CORE, trees: trees as unknown as Trees, eco: ECO };
const RULES_FOR = rulesForCustomBuild(CTX);
const UPS = Object.fromEntries(CORE.units.filter((u) => u.up).map((u) => [u.id, u.up])) as UpgradeData;
const FC_BOOM = buildOrders.find((b) => b.id === 'fast-castle-boom')!;
const HYBRID_FISH = buildOrders.find((b) => b.id === 'hybrid-fish-18')!;

function assertConservation(snap: HarassmentLedgerSnapshot, tag: string) {
  for (const r of RES4) {
    expect(snap.harassmentDiscarded[r], `${tag}.disc.${r}`).toBe(0);
    expect(snap.stock[r], `${tag}.stock.${r}`).toBeGreaterThanOrEqual(-1e-6);
    expect(snap.deposited[r] + snap.inHand[r], `${tag}.gath.${r}`).toBeCloseTo(snap.gatheredTotal[r], 5);
    expect(snap.stock[r], `${tag}.bal.${r}`).toBeCloseTo(snap.start[r] + snap.deposited[r] + snap.grants[r] + snap.techReward[r] + snap.marketNet[r] - snap.spentTotal[r], 5);
  }
}

function runPool(opts: {
  workers: { task: Task; carried?: number; insideGold?: number }[];
  startStock: Stock;
  sd: ReturnType<typeof resolveSiteDistances>;
  walkTiles: number;
  hasWoodCamp?: boolean;
  hasMainGoldCamp?: boolean;
  hasStoneCamp?: boolean;
  events: readonly HarassmentEvent[];
  mapGoldDefaults?: ReturnType<typeof extractMapGoldRelocateDefaults>;
  endSec: number;
  castleGoalGold?: number;
  spawnEvents?: { atSec: number; task: Task }[];
  transferEvents?: { atSec: number; from: Task; to: Task; count: number }[];
}) {
  const TICK = 0.1, speed = 0.8, civ = 'Generic';
  const alloc: Record<Task, number> = { sheep: 0, boar: 0, deer: 0, hunt: 0, berries: 0, farm: 0, fish: 0, wood: 0, gold: 0, stone: 0, build: 0 };
  const stock: Stock = { ...opts.startStock };
  const ledger = createSimResourceLedger(stock);
  const pool = createWorkerPool(alloc, opts.sd, speed, (r, a) => ledger.onNonHarassmentDiscard(r, a));
  let insideGoldMined = 0, stoneMined = 0, goldDeposits = 0;
  let rt: ReturnType<typeof createHarassmentRuntime> | null = null;
  const onDeposit = (task: Task, res: Res, amt: number, insideGoldPart?: number) => {
    stock[res] += amt;
    ledger.onDeposit(res, amt);
    if (res === 'gold' && task === 'gold') {
      goldDeposits += amt;
      if (insideGoldPart !== undefined) {
        insideGoldMined += insideGoldPart;
        rt?.recordOutsideThirdGold(Math.max(0, amt - insideGoldPart), Math.max(0, amt - insideGoldPart));
      } else insideGoldMined += amt;
    }
    if (res === 'stone' && task === 'stone') stoneMined += amt;
  };
  for (const ws of opts.workers) {
    pool.spawn(ws.task, 0, 0);
    const w = pool.workers.at(-1)!;
    w.phase = WorkerPhase.Gathering; w.walkLeft = 0; w.walkTotal = 0;
    if (ws.carried) { w.carried = ws.carried; w.insideGoldCarried = ws.insideGold ?? (ws.task === 'gold' ? ws.carried : 0); }
  }
  const refresh = () => pool.ensureCache((task) => {
    if (task === 'wood') return { fillRate: 0.39, carryCap: 10, dropSec: (opts.hasWoodCamp ? opts.walkTiles : opts.sd.wood) / speed, directDeposit: false };
    if (task === 'gold') {
      const d = rt?.isSecondaryGoldActive() ? (rt.isSecondaryGoldCampCompleted() ? opts.walkTiles : rt.secondaryGoldToTcTiles()) : (opts.hasMainGoldCamp ? opts.walkTiles : opts.sd.gold);
      return { fillRate: 0.38, carryCap: 10, dropSec: d / speed, directDeposit: false };
    }
    if (task === 'stone') return { fillRate: 0.36, carryCap: 10, dropSec: (opts.hasStoneCamp ? opts.walkTiles : opts.sd.stone) / speed, directDeposit: false };
    return { fillRate: 0.33, carryCap: 10, dropSec: 0, directDeposit: false };
  });
  if (opts.events.length) {
    rt = createHarassmentRuntime({
      events: opts.events, civ, siteDistances: opts.sd, nearTiles: 2, walkTiles: opts.walkTiles, mapGoldDefaults: opts.mapGoldDefaults,
      pool, ledger, initialStock: stock, getVillagerSpeed: () => speed, getGoldCarryCap: () => 10,
      getCampCost: (id) => resolveCivBuildingQuote(civ, ECO, id, 1).cost, getCampBuildTime: (id) => resolveCivBuildingQuote(civ, ECO, id, 1).buildTime,
      getBuilderMultiplier: () => resolveCivBuildingQuote(civ, ECO, 584, 1).builderMultiplier, getSettlementPopBonus: () => 5,
      afford: (c) => RES4.every((r) => stock[r] + 1e-9 >= c[r]),
      pay: (c) => { for (const r of RES4) stock[r] -= c[r]; ledger.onSpend(c, true); },
      onCampBuildingBuilt: () => undefined, onDeposit,
    });
  }
  let castleClickAt: number | null = null;
  const spawns = [...(opts.spawnEvents ?? [])], transfers = [...(opts.transferEvents ?? [])];
  for (let step = 0; step < Math.round(opts.endSec / TICK); step++) {
    const t = Math.round(step * TICK * 10) / 10, tEnd = Math.round((t + TICK) * 10) / 10;
    refresh(); rt?.tickBeforeActions(t);
    while (spawns.length && spawns[0]!.atSec <= t + 1e-9) pool.spawn(spawns.shift()!.task, t, speed);
    while (transfers.length && transfers[0]!.atSec <= t + 1e-9) { const tr = transfers.shift()!; pool.transfer([tr.from], tr.to, tr.count, t, speed); }
    refresh();
    pool.tickWorkers(TICK, onDeposit, undefined, rt ? { speed, outsideThirdGoldActive: rt.isOutsideThirdGoldActive(), secondaryGoldPendingArrival: rt.isSecondaryGoldActive() && !rt.isSecondaryGoldCampCompleted(), stepCtx: rt.makeWorkerTickCtx(tEnd) } : undefined);
    rt?.postWorkersTick(tEnd, stock);
    expect(pool.verifyAllocInvariant()).toBe(true);
    if (opts.castleGoalGold !== undefined && castleClickAt === null && stock.gold + 1e-9 >= opts.castleGoalGold) castleClickAt = tEnd;
  }
  const endSnap = ledger.snapshot(opts.endSec, stock, pool.sumCarriedByRes());
  assertConservation(endSnap, 'pool');
  return { endSnap, report: rt?.finish(opts.endSec, stock) ?? null, castleClickAt, castleReachAt: castleClickAt !== null ? Math.round((castleClickAt + 160) * 10) / 10 : null, insideGoldMined, stoneMined, goldDeposits, pool };
}

describe('骚扰模拟：守恒、算例 ①②③、重叠免疫与转次金状态机', () => {
  it('确定性、零值恒等、多文明全通道守恒（含渔船）与算例 ①② 精准复现', () => {
    expect([RAID_PHASE_PRIORITY[WorkerPhase.Gathering], TRANSFER_PHASE_PRIORITY[WorkerPhase.BuildSecondaryCamp]]).toEqual([0, 6]);
    const evs: HarassmentEvent[] = [{ type: 'raid_shelter', atSec: 630, task: 'wood', count: 4, durationSec: 30 }, { type: 'gold_relocate', atSec: 720, campStrategy: 'build_camp', targetSite: 'secondary' }];
    const base = simulateBuild(FC_BOOM, 'Generic', ECO, UPS, { walkTiles: 4, autoHouses: true });
    expect(base.harassmentReport).toBeUndefined();
    expect(simulateBuild(FC_BOOM, 'Generic', ECO, UPS, { walkTiles: 4, autoHouses: true, harassmentEvents: evs })).toEqual(simulateBuild(FC_BOOM, 'Generic', ECO, UPS, { walkTiles: 4, autoHouses: true, harassmentEvents: evs }));
    for (const z of [[], [{ type: 'raid_shelter', atSec: 630, task: 'wood', count: 0, durationSec: 30 } satisfies HarassmentEvent], [{ type: 'raid_shelter', atSec: 630, task: 'wood', count: 4, durationSec: 0 } satisfies HarassmentEvent]]) {
      expect(simulateBuild(FC_BOOM, 'Generic', ECO, UPS, { walkTiles: 4, autoHouses: true, harassmentEvents: z })).toEqual(base);
    }
    for (const civ of ['Generic', 'Danes', 'Portuguese', 'Poles', 'Varangians', 'Spanish', 'Ethiopians', 'Mayans']) {
      const rep = simulateBuild(FC_BOOM, civ, ECO, UPS, { walkTiles: 4, autoHouses: true, harassmentEvents: evs }).harassmentReport!;
      assertConservation(rep.ledgerAtEnd, civ);
      if (rep.ledgerAtLastWindowEnd) assertConservation(rep.ledgerAtLastWindowEnd, `${civ}-win`);
    }
    assertConservation(simulateBuild(HYBRID_FISH, 'Varangians', ECO, UPS, { walkTiles: 4, autoHouses: true, harassmentEvents: [{ type: 'raid_shelter', atSec: 420, task: 'wood', count: 3, durationSec: 20 }] }).harassmentReport!.ledgerAtEnd, 'fish');

    // 算例 ①
    const r4 = simulateBuild(FC_BOOM, 'Generic', ECO, UPS, { walkTiles: 4, autoHouses: true, harassmentEvents: [{ type: 'raid_shelter', atSec: 630, task: 'wood', count: 4, durationSec: 30 }] }).harassmentReport!;
    const r9 = simulateBuild(FC_BOOM, 'Generic', ECO, UPS, { walkTiles: 4, autoHouses: true, harassmentEvents: [{ type: 'raid_shelter', atSec: 630, task: 'wood', count: 9, durationSec: 30 }] }).harassmentReport!;
    const rG = simulateBuild(FC_BOOM, 'Generic', ECO, UPS, { walkTiles: 4, autoHouses: true, harassmentEvents: [{ type: 'raid_shelter', atSec: 720, task: 'gold', count: 2, durationSec: 30 }] }).harassmentReport!;
    expect([r4.receipts[0]?.type === 'raid_shelter' && r4.receipts[0].clamped, r9.receipts[0]?.type === 'raid_shelter' && r9.receipts[0].clamped]).toEqual([false, true]);
    expect(r4.workerSeconds.total).toBeCloseTo(230.4, 1);
    expect(r9.workerSeconds.total).toBeCloseTo(403.2, 1);
    expect(rG.workerSeconds.total).toBeCloseTo(135.2, 1);
    expect(rG.receipts[0]?.type === 'raid_shelter' ? rG.receipts[0].depositedOnArrival : 0).toBeCloseTo(11.856, 3);

    // 算例 ②
    const sd = resolveSiteDistances(4);
    const w4 = Array.from({ length: 4 }, () => ({ task: 'wood' as const }));
    const pBase = runPool({ workers: w4, startStock: { food: 0, wood: 0, gold: 0, stone: 0 }, sd, walkTiles: 4, hasWoodCamp: true, events: [], endSec: 57.6 });
    const pRaid = runPool({ workers: w4, startStock: { food: 0, wood: 0, gold: 0, stone: 0 }, sd, walkTiles: 4, hasWoodCamp: true, events: [{ type: 'raid_shelter', atSec: 0, task: 'wood', count: 4, durationSec: 30 }], endSec: 57.6 });
    expect(pRaid.report!.workerSeconds.total).toBeCloseTo(230.4, 1);
    expect(pBase.endSnap.deposited.wood - pRaid.endSnap.deposited.wood).toBeCloseTo(40.0, 3);
    expect(pBase.endSnap.inHand.wood - pRaid.endSnap.inHand.wood).toBeCloseTo(34.164, 3);
    expect(pBase.endSnap.gatheredTotal.wood - pRaid.endSnap.gatheredTotal.wood).toBeCloseTo(74.164, 3);
  });

  it('同刻排序、重叠合并、免疫借工、transfer 命中建营/转金、高棉农田躲避与 captureBuildLedgerAtSec', () => {
    const sorted = sortHarassmentEventsDeterministic([{ type: 'raid_shelter', atSec: 720, task: 'gold', count: 2, durationSec: 30 }, { type: 'gold_relocate', atSec: 720, campStrategy: 'build_camp', targetSite: 'secondary' }]);
    expect(sorted.map((x) => x.event.type)).toEqual(['gold_relocate', 'raid_shelter']);

    const sd = resolveSiteDistances(4);
    const overlap = runPool({ workers: [{ task: 'wood' }], startStock: { food: 0, wood: 0, gold: 0, stone: 0 }, sd, walkTiles: 4, hasWoodCamp: true, events: [{ type: 'raid_shelter', atSec: 0, task: 'wood', count: 1, durationSec: 30 }, { type: 'raid_shelter', atSec: 20, task: 'wood', count: 1, durationSec: 30 }], endSec: 120 });
    expect(overlap.report!.workerSeconds.total).toBeLessThan(2 * 57.6);
    expect(overlap.report!.receipts.some((r) => r.type === 'raid_shelter' && r.overlapMerged)).toBe(true);

    const bt = runPool({ workers: [{ task: 'gold', carried: 6 }, { task: 'gold', carried: 5 }], startStock: { food: 0, wood: 100, gold: 0, stone: 0 }, sd, walkTiles: 4, hasMainGoldCamp: true, events: [{ type: 'gold_relocate', atSec: 0, campStrategy: 'build_camp', secondaryGoldToTcTiles: 16, relocateWalkTiles: 16 }], transferEvents: [{ atSec: 25, from: 'gold', to: 'wood', count: 1 }, { atSec: 26, from: 'gold', to: 'build', count: 1 }], endSec: 90 });
    expect(bt.report!.receipts[0]?.type === 'gold_relocate' && bt.report!.receipts[0].campStatus).toBe('completed');
    expect(bt.endSnap.deposited.gold).toBeGreaterThanOrEqual(11 - 1e-6);

    const rt = runPool({ workers: [{ task: 'gold', carried: 5.852 }, { task: 'gold', carried: 6.004 }], startStock: { food: 0, wood: 100, gold: 0, stone: 0 }, sd, walkTiles: 4, hasMainGoldCamp: true, events: [{ type: 'gold_relocate', atSec: 0, campStrategy: 'build_camp', secondaryGoldToTcTiles: 16, relocateWalkTiles: 16 }], transferEvents: [{ atSec: 10, from: 'gold', to: 'farm', count: 2 }], endSec: 90 });
    expect(rt.endSnap.deposited.gold).toBeCloseTo(11.856, 3);
    expect(rt.report!.receipts[0]?.type === 'gold_relocate' && rt.report!.receipts[0].campStatus).toBe('unbuilt_no_miners');

    const kh = simulateBuild(FC_BOOM, 'Khmer', ECO, UPS, { walkTiles: 4, autoHouses: true, harassmentEvents: [{ type: 'raid_shelter', atSec: 630, task: 'farm', count: 3, durationSec: 30 }] }).harassmentReport!;
    expect(kh.receipts[0]?.type === 'raid_shelter' ? kh.receipts[0].retreatSecPerWorker : 0).toBeCloseTo(3.8, 1);
    assertConservation(kh.ledgerAtEnd, 'khmer');
    assertConservation(captureBuildLedgerAtSec(FC_BOOM, 'Generic', ECO, UPS, { walkTiles: 4, autoHouses: true }, 720), 'cap720');
  });

  it('算例 ③（+65.0s/+46.3s 与 180g 临界反转 +11.3s）、石农隔离、7 态营地、竞技场/阿拉伯与多文明营地报价', () => {
    const sd = resolveSiteDistances(4);
    const w2 = [{ task: 'gold' as const }, { task: 'gold' as const }];
    const s160: Stock = { food: 800, wood: 100, gold: 160, stone: 0 };
    const stay = runPool({ workers: w2, startStock: s160, sd, walkTiles: 4, hasMainGoldCamp: true, events: [], endSec: 180, castleGoalGold: 200 });
    const tc = runPool({ workers: w2, startStock: s160, sd, walkTiles: 4, hasMainGoldCamp: true, events: [{ type: 'gold_relocate', atSec: 0, campStrategy: 'walk_tc', secondaryGoldToTcTiles: 16, relocateWalkTiles: 16 }], endSec: 180, castleGoalGold: 200 });
    const camp = runPool({ workers: w2, startStock: s160, sd, walkTiles: 4, hasMainGoldCamp: true, events: [{ type: 'gold_relocate', atSec: 0, campStrategy: 'build_camp', secondaryGoldToTcTiles: 16, relocateWalkTiles: 16 }], endSec: 180, castleGoalGold: 200 });
    expect([stay.castleClickAt, tc.castleClickAt, camp.castleClickAt].map((v) => Number(v!.toFixed(1)))).toEqual([67.8, 132.8, 114.1]);
    expect(tc.castleReachAt! - stay.castleReachAt!).toBeCloseTo(65.0, 1);
    expect(camp.castleReachAt! - stay.castleReachAt!).toBeCloseTo(46.3, 1);

    const s180: Stock = { food: 800, wood: 100, gold: 180, stone: 0 };
    const tc180 = runPool({ workers: w2, startStock: s180, sd, walkTiles: 4, hasMainGoldCamp: true, events: [{ type: 'gold_relocate', atSec: 0, campStrategy: 'walk_tc', secondaryGoldToTcTiles: 16, relocateWalkTiles: 16 }], endSec: 120, castleGoalGold: 200 });
    const camp180 = runPool({ workers: w2, startStock: s180, sd, walkTiles: 4, hasMainGoldCamp: true, events: [{ type: 'gold_relocate', atSec: 0, campStrategy: 'build_camp', secondaryGoldToTcTiles: 16, relocateWalkTiles: 16 }], endSec: 120, castleGoalGold: 200 });
    expect(camp180.castleClickAt! - tc180.castleClickAt!).toBeCloseTo(11.3, 1);

    // 石农隔离 + 营地终态
    const stBase = runPool({ workers: [{ task: 'gold' }, { task: 'stone' }, { task: 'stone' }], startStock: { food: 0, wood: 100, gold: 0, stone: 0 }, sd, walkTiles: 4, hasMainGoldCamp: true, hasStoneCamp: true, events: [], endSec: 120 });
    const stRel = runPool({ workers: [{ task: 'gold' }, { task: 'stone' }, { task: 'stone' }], startStock: { food: 0, wood: 100, gold: 0, stone: 0 }, sd, walkTiles: 4, hasMainGoldCamp: true, hasStoneCamp: true, events: [{ type: 'gold_relocate', atSec: 0, campStrategy: 'walk_tc', secondaryGoldToTcTiles: 20, relocateWalkTiles: 16 }], endSec: 120 });
    expect(stRel.stoneMined).toBeCloseTo(stBase.stoneMined, 6);
    const waitW = runPool({ workers: [{ task: 'gold' }, { task: 'gold' }, { task: 'wood' }, { task: 'wood' }], startStock: { food: 0, wood: 60, gold: 0, stone: 0 }, sd, walkTiles: 4, hasWoodCamp: true, hasMainGoldCamp: true, events: [{ type: 'gold_relocate', atSec: 0, campStrategy: 'build_camp', secondaryGoldToTcTiles: 16, relocateWalkTiles: 16 }], endSec: 180 });
    expect(waitW.report!.receipts[0]?.type === 'gold_relocate' && waitW.report!.receipts[0].campStatus).toBe('completed_after_wait');
    const noW = runPool({ workers: [{ task: 'gold' }], startStock: { food: 0, wood: 0, gold: 0, stone: 0 }, sd, walkTiles: 4, hasMainGoldCamp: true, events: [{ type: 'gold_relocate', atSec: 0, campStrategy: 'build_camp', secondaryGoldToTcTiles: 16, relocateWalkTiles: 16 }], endSec: 100 });
    expect(noW.report!.receipts[0]?.type === 'gold_relocate' && noW.report!.receipts[0].campStatus).toBe('unbuilt_insufficient_resources');
    const delSp = runPool({ workers: [{ task: 'wood' }], startStock: { food: 0, wood: 100, gold: 0, stone: 0 }, sd, walkTiles: 4, hasWoodCamp: true, events: [{ type: 'gold_relocate', atSec: 0, campStrategy: 'build_camp', secondaryGoldToTcTiles: 16, relocateWalkTiles: 16 }], spawnEvents: [{ atSec: 10, task: 'gold' }], endSec: 120 });
    expect(delSp.report!.receipts[0]?.type === 'gold_relocate' && [delSp.report!.receipts[0].delayedToFirstArrival, delSp.report!.receipts[0].campStatus]).toEqual([true, 'completed']);
    const inc = runPool({ workers: [{ task: 'gold' }], startStock: { food: 0, wood: 100, gold: 0, stone: 0 }, sd, walkTiles: 4, hasMainGoldCamp: true, events: [{ type: 'gold_relocate', atSec: 0, campStrategy: 'build_camp', secondaryGoldToTcTiles: 16, relocateWalkTiles: 16 }], endSec: 30 });
    expect(inc.report!.receipts[0]?.type === 'gold_relocate' && inc.report!.receipts[0].campStatus).toBe('building_incomplete');

    // 竞技场三金 & 阿拉伯副金（#1958）& 多文明营地报价
    const arena = getMapPhysicalModel('arena')!, arabia = getMapPhysicalModel('arabia')!;
    const aTyp = extractMapGoldRelocateDefaults(arena, 'typical')!;
    const arTyp = extractMapGoldRelocateDefaults(arabia, 'typical')!;
    const expectedArenaSecGold =
      arena.distances.secondaryGoldFromTcTiles?.status === 'known' ? arena.distances.secondaryGoldFromTcTiles.range.typical : undefined;
    expect([aTyp.secondaryGoldToTcTiles, aTyp.thirdGoldToTcTiles, aTyp.thirdGoldIsOutsideWall]).toEqual([expectedArenaSecGold, 26.5, true]);
    const expectedArabiaSecGold =
      arabia.distances.secondaryGoldFromTcTiles?.status === 'known' ? arabia.distances.secondaryGoldFromTcTiles.range.typical : undefined;
    const expectedArabiaReloc =
      arabia.distances.mainGoldToSecondaryGoldTiles?.status === 'known' ? arabia.distances.mainGoldToSecondaryGoldTiles.range.typical : undefined;
    expect([arTyp.secondaryGoldToTcTiles, arTyp.relocateWalkTiles, arTyp.secondaryGoldOutsideInsideCap]).toEqual([
      expectedArabiaSecGold,
      expectedArabiaReloc,
      true,
    ]);
    expect(arTyp.secondaryGoldToTcTiles).toBe(extractMapGoldRelocateDistances(arabia, 'typical')!.secondaryGoldFromTcTiles);
    const arenaSd = resolveSiteDistances(4, extractMapSiteDistances(arena, 'typical'));
    const mix = runPool({ workers: [{ task: 'gold', carried: 5.852, insideGold: 5.852 }, { task: 'gold', carried: 6.004, insideGold: 6.004 }], startStock: { food: 0, wood: 0, gold: 0, stone: 0 }, sd: arenaSd, walkTiles: 4, hasMainGoldCamp: true, mapGoldDefaults: aTyp, events: [{ type: 'gold_relocate', atSec: 0, campStrategy: 'walk_tc', targetSite: 'third' }], spawnEvents: [{ atSec: 10, task: 'gold' }], endSec: 260 });
    expect(mix.insideGoldMined).toBeCloseTo(11.856, 3);
    expect(mix.report!.outsideThirdGoldMinedGross).toBeGreaterThan(20);
    const arabiaCaps = mapNominalMineCaps(arabia)!;
    const arRel = simulateBuild(FC_BOOM, 'Generic', ECO, UPS, { walkTiles: 4, autoHouses: true, siteDistances: extractMapSiteDistances(arabia, 'typical'), harassmentMapGoldDefaults: arTyp, harassmentEvents: [{ type: 'gold_relocate', atSec: 720, campStrategy: 'walk_tc', targetSite: 'secondary' }] }, { mineCaps: arabiaCaps });
    expect(arRel.harassmentReport!.outsideThirdGoldMinedGross).toBe(0);
    expect(resolveCivBuildingQuote('Japanese', ECO, normalizeMiningDropOffBuilding('Japanese').buildingId, 1).cost.wood).toBe(50);
    expect(resolveCivBuildingQuote('Armenians', ECO, normalizeMiningDropOffBuilding('Armenians').buildingId, 1).cost).toEqual({ food: 15, wood: 60, gold: 0, stone: 0 });
    expect(describeCivMiningCamp('Mapuche', resolveCivBuildingQuote('Mapuche', ECO, normalizeMiningDropOffBuilding('Mapuche').buildingId, 1))).toBeTruthy();
  });
});

describe('全 57 文明转次金、钩子、D7 基线锁定、A/B 对称反号与 URL 编解码', () => {
  it('全 57 文明转次金非负终止、onSecondaryCampSpend 单次调用与 D7 锁定基线同刻一致', () => {
    const ev: HarassmentEvent[] = [{ type: 'gold_relocate', atSec: 720, campStrategy: 'build_camp', targetSite: 'secondary' }];
    for (const civ of ['Generic', ...civs.map((c) => c.en)]) {
      const rep = simulateBuild(FC_BOOM, civ, ECO, UPS, { walkTiles: 4, autoHouses: true, harassmentEvents: ev }).harassmentReport!;
      for (const r of RES4) expect(rep.minStockObserved[r], `${civ}.${r}`).toBeGreaterThanOrEqual(-1e-6);
    }
    let simCalls = 0, capCalls = 0;
    simulateBuild(FC_BOOM, 'Generic', ECO, UPS, { walkTiles: 4, autoHouses: true, harassmentEvents: ev }, { multiTcHooks: { onSecondaryCampSpend: () => { simCalls += 1; } } });
    captureBuildLedgerAtSec(FC_BOOM, 'Generic', ECO, UPS, { walkTiles: 4, autoHouses: true, harassmentEvents: ev }, 840, { multiTcHooks: { onSecondaryCampSpend: () => { capCalls += 1; } } });
    expect([simCalls, capCalls]).toEqual([1, 0]);

    const baseDraft = { ...cloneCustomBuildDraft(DEFAULT_CUSTOM_BUILD_DRAFT), civ: 'Generic', targetAge: 3 as const, buildings: [{ buildingId: 101, count: 2 }], tcVillagers: 1, militaryProduction: [], harassmentEvents: [] as HarassmentEvent[] };
    const baseRes = planDraft(PLANNER_CTX, baseDraft);
    const raidRes = planDraft(PLANNER_CTX, { ...cloneCustomBuildDraft(baseDraft), harassmentEvents: [{ type: 'raid_shelter', atSec: 630, task: 'wood', count: 4, durationSec: 30 }] });
    expect([baseRes.status, raidRes.status, raidRes.replayedLockedBaseline]).toEqual(['feasible', 'feasible', true]);
    expect(raidRes.order).toEqual(baseRes.order);
    const snapA = resolveCompareSlot({ ctx: PLANNER_CTX, source: { kind: 'sandbox_custom', draft: baseDraft } });
    expect([snapA.feasible, snapA.milestones.buildingDoneAt !== null, snapA.kind]).toEqual([true, true, 'sandbox_custom']);
    const cap1 = captureBuildLedgerAtSec(baseRes.order!, baseRes.civSupport?.simulatedEcoCiv ?? 'Generic', ECO, UPS, baseRes.goal.simParams ?? {}, 780, baseRes.simOptions);
    const cap2 = captureBuildLedgerAtSec(raidRes.order!, raidRes.civSupport?.simulatedEcoCiv ?? 'Generic', ECO, UPS, raidRes.goal.simParams ?? {}, 780, raidRes.simOptions);
    expect(cap1.gatheredTotal.wood).toBeGreaterThan(cap2.gatheredTotal.wood);
  }, 30_000);

  it('A/B 交换精简对照表全行对称反号（含外部骚扰停工行）、差异检测与 ev/b_ev 编解码降级容错', () => {
    expect([symmetricRound(12.5, 0), symmetricRound(-12.5, 0), symmetricRound(-0.0001, 1)]).toEqual([13, -13, 0]);
    const baseSideDraft = {
      ...cloneCustomBuildDraft(DEFAULT_CUSTOM_BUILD_DRAFT),
      civ: 'Generic',
      targetAge: 3 as const,
      buildings: [{ buildingId: 101, count: 2 }],
      tcVillagers: 1,
      militaryProduction: [],
    };
    const sideA: SandboxSideConfig = { kind: 'custom', draft: cloneCustomBuildDraft(baseSideDraft) };
    const sideB: SandboxSideConfig = {
      kind: 'custom',
      draft: {
        ...cloneCustomBuildDraft(baseSideDraft),
        harassmentEvents: [
          { type: 'raid_shelter', atSec: 630, task: 'wood', count: 4, durationSec: 30 },
          { type: 'gold_relocate', atSec: 720, campStrategy: 'build_camp', targetSite: 'secondary' },
        ],
      },
    };
    const slotA = snapshotFromSandboxSide(PLANNER_CTX, sideA), slotB = snapshotFromSandboxSide(PLANNER_CTX, sideB);
    const endA = extractSandboxSnapshotAt(slotA.timeline!, slotA.timeline!.steps.at(-1)!.doneAt, { civ: 'Generic' });
    const endB = extractSandboxSnapshotAt(slotB.timeline!, slotB.timeline!.steps.at(-1)!.doneAt, { civ: 'Generic' });
    const repAB = compareCompactBuilds({ slotA, slotB, snapA: endA, snapB: endB, core: CORE, syncClockSec: null });
    const repBA = compareCompactBuilds({ slotA: slotB, slotB: slotA, snapA: endB, snapB: endA, core: CORE, syncClockSec: null });
    expect(repAB.rows.some((r) => r.id === 'harassment' && r.label === '外部骚扰停工')).toBe(true);
    expect(repAB.rows.length).toBeGreaterThanOrEqual(6);
    expect(repAB.rows.length).toBeLessThanOrEqual(8);
    const inv = (s: string) => s === '—' || s === '持平' ? s : s.replace(/B 早 /g, '__E__').replace(/B 晚 /g, 'B 早 ').replace(/__E__/g, 'B 晚 ').replace(/B 多 /g, '__M__').replace(/B 少 /g, 'B 多 ').replace(/__M__/g, 'B 少 ').replace(/[+-](?=[\d,])/g, (m) => (m === '+' ? '-' : '+'));
    const invT = (t: 'good' | 'warn' | 'neutral') => (t === 'good' ? 'warn' : t === 'warn' ? 'good' : 'neutral');
    for (let i = 0; i < repAB.rows.length; i++) expect([repBA.rows[i]!.diff, repBA.rows[i]!.tone]).toEqual([inv(repAB.rows[i]!.diff), invT(repAB.rows[i]!.tone)]);

    expect(summarizeSandboxSideDiff(CTX, sideA, sideB).hasDiff).toBe(true);

    const four: HarassmentEvent[] = [
      { type: 'raid_shelter', atSec: 630, task: 'wood', count: 4, durationSec: 30 },
      { type: 'raid_shelter', atSec: 750, task: 'berries', count: 2, durationSec: 20 },
      { type: 'gold_relocate', atSec: 720, campStrategy: 'build_camp', targetSite: 'third', secondaryGoldToTcTiles: 26.5, relocateWalkTiles: 28.5 },
      { type: 'raid_shelter', atSec: 840, task: 'stone', count: 3, durationSec: 45 },
    ];
    expect([encodeHarassmentParam([]), encodeHarassmentAbDiff(four, four), encodeHarassmentAbDiff(four, [])]).toEqual(['', null, '']);
    expect(decodeHarassmentParam(encodeHarassmentParam(four), { supportsThirdGold: true })).toEqual({ events: four, notices: [] });
    expect([decodeHarassmentAbOverride('', four).events, decodeHarassmentAbOverride('none', four).events, decodeHarassmentAbOverride(null, four).events]).toEqual([[], [], four]);
    expect(decodeHarassmentParam('badtok,rs:9999:w:4:30,rs:630:w:4:30,gr:720:c:3,gr:750:t:2,rs:660:g:2:20,rs:680:f:2:20,rs:700:s:2:20', { supportsThirdGold: false }).events).toHaveLength(4);

    // 合法预设往返零提示且无损透传未来扩展参数；含非预设（三金）时剥离并报降级提示
    const presetAbState: SandboxAbState = {
      sideA: { kind: 'custom', draft: { ...cloneCustomBuildDraft(baseSideDraft), mapId: 'arena', harassmentEvents: [four[0]!] } },
      sideB: { kind: 'custom', draft: { ...cloneCustomBuildDraft(baseSideDraft), mapId: 'arena', harassmentEvents: [] } },
      preservedFutureParams: [['tc', '3'], ['b_tc', '1']], unknownParams: [['utm', 'ab']],
    };
    const spPreset = new URLSearchParams(encodeSandboxAbQuery(presetAbState));
    for (const k of SANDBOX_FUTURE_EXTENSION_KEYS) expect(spPreset.has(k)).toBe(true);
    const decPreset = decodeSandboxAbQuery(spPreset, RULES_FOR, CTX);
    expect([decPreset.notices, decPreset.state.preservedFutureParams]).toEqual([[], presetAbState.preservedFutureParams]);

    const legacyAbState: SandboxAbState = {
      sideA: { kind: 'custom', draft: { ...cloneCustomBuildDraft(baseSideDraft), mapId: 'arena', harassmentEvents: [four[0]!, four[2]!] } },
      sideB: { kind: 'custom', draft: { ...cloneCustomBuildDraft(baseSideDraft), mapId: 'arena', harassmentEvents: [] } },
      preservedFutureParams: [['tc', '3'], ['b_tc', '1']], unknownParams: [['utm', 'ab']],
    };
    const decLegacy = decodeSandboxAbQuery(new URLSearchParams(encodeSandboxAbQuery(legacyAbState)), RULES_FOR, CTX);
    expect(decLegacy.notices).toContain(LEGACY_HARASSMENT_NOTICE);
    expect(decLegacy.state.sideA.draft.harassmentEvents).toEqual([four[0]!]);
    expect(decLegacy.state.preservedFutureParams).toEqual(legacyAbState.preservedFutureParams);
    const cdec = decodeCustomBuildQuery(new URLSearchParams(encodeCustomBuildQuery({ ...cloneCustomBuildDraft(DEFAULT_CUSTOM_BUILD_DRAFT), harassmentEvents: [four[0]!] }, { generated: true })), RULES_FOR);
    expect(cdec.draft.harassmentEvents).toEqual([four[0]!]);
    expect(validateHarassmentEventDrafts([{ ...eventToDraftRow(four[0]!, 'd1'), atText: '99:99' }]).valid).toBe(false);
    expect(simulateBuild(FC_BOOM, 'Generic', ECO, UPS, { walkTiles: 4, autoHouses: true, harassmentEvents: [four[0]!] }).harassmentReport?.workerSeconds.total).toBeCloseTo(230.4, 1);
  });
});
