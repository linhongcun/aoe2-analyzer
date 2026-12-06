/**
 * 外部骚扰双式资源守恒账本与终态回执/窗口构建器（issue 1954 · 供 issue 1955 三层账本复用）。
 * 纯领域模块：零 React / CORE / ECO / mapModels 依赖，由 buildHarassmentRuntime.ts 统一 re-export 账本入口。
 */
import type { Res, Stock } from './buildSim';
import { formatHarassmentClock, HARASSMENT_TASK_LABELS_ZH } from './buildHarassment';
import type {
  BuildHarassmentReport,
  GoldRelocateCampStatus,
  GoldRelocateEvent,
  GoldRelocateReceipt,
  HarassmentEvent,
  HarassmentEventReceipt,
  HarassmentLedgerSnapshot,
  HarassmentTask,
  HarassmentTimelineWindow,
  HarassmentWorkerSecondsBreakdown,
  RaidShelterEvent,
  RaidShelterReceipt,
  RaidShelterStatus,
  ResolvedGoldRelocateDistances,
} from './buildHarassmentTypes';

const TICK = 0.1;
const EPS = 1e-9;
const r1 = (x: number) => Math.round(x * 10) / 10;
const r3 = (x: number) => Math.round(x * 1000) / 1000;
const zeroStock = (): Stock => ({ food: 0, wood: 0, gold: 0, stone: 0 });
const cloneStock = (s: Readonly<Stock>): Stock => ({ food: s.food, wood: s.wood, gold: s.gold, stone: s.stone });

const RES_KEYS: readonly Res[] = ['food', 'wood', 'gold', 'stone'];
const RES_ZH_MAP: Readonly<Record<Res, string>> = { food: '食物', wood: '木料', gold: '黄金', stone: '石料' };

export interface SimResourceLedger {
  onDeposit(res: Res, amount: number): void;
  onGrant(delta: Readonly<Stock>): void;
  onTechReward(goldAmount: number): void;
  onSpend(cost: Readonly<Stock>, isSecondaryCamp?: boolean): void;
  onMarketTrade(delta: Readonly<Stock>): void;
  onNonHarassmentDiscard(res: Res, amount: number): void;
  snapshot(atSec: number, stock: Readonly<Stock>, inHand: Readonly<Stock>): HarassmentLedgerSnapshot;
}

/** 双式资源守恒账本（全 56 文明精确满足资产负债与有效产出双恒等式，误差 <= 1e-6）。 */
export function createSimResourceLedger(initialStock: Readonly<Stock>): SimResourceLedger {
  const start = cloneStock(initialStock);
  const deposited = zeroStock();
  const grants = zeroStock();
  const techReward = zeroStock();
  const spentTotal = zeroStock();
  const spentSecondaryCamp = zeroStock();
  const marketNet = zeroStock();
  const nonHarassmentDiscarded = zeroStock();
  const harassmentDiscarded = zeroStock();

  return {
    onDeposit(res, amount) {
      if (amount !== 0 && Number.isFinite(amount)) deposited[res] += amount;
    },
    onGrant(delta) {
      for (const r of RES_KEYS) if (delta[r] !== 0) grants[r] += delta[r];
    },
    onTechReward(goldAmount) {
      if (goldAmount !== 0 && Number.isFinite(goldAmount)) techReward.gold += goldAmount;
    },
    onSpend(cost, isSecondaryCamp = false) {
      for (const r of RES_KEYS) {
        if (cost[r] !== 0) {
          spentTotal[r] += cost[r];
          if (isSecondaryCamp) spentSecondaryCamp[r] += cost[r];
        }
      }
    },
    onMarketTrade(delta) {
      for (const r of RES_KEYS) if (delta[r] !== 0) marketNet[r] += delta[r];
    },
    onNonHarassmentDiscard(res, amount) {
      if (amount > EPS) nonHarassmentDiscarded[res] += amount;
    },
    snapshot(atSec, stock, inHand): HarassmentLedgerSnapshot {
      const gatheredTotal: Stock = {
        food: deposited.food + inHand.food,
        wood: deposited.wood + inHand.wood,
        gold: deposited.gold + inHand.gold,
        stone: deposited.stone + inHand.stone,
      };
      return {
        atSec: r1(atSec),
        start: cloneStock(start),
        deposited: cloneStock(deposited),
        inHand: cloneStock(inHand),
        gatheredTotal,
        stock: cloneStock(stock),
        grants: cloneStock(grants),
        techReward: cloneStock(techReward),
        spentTotal: cloneStock(spentTotal),
        spentSecondaryCamp: cloneStock(spentSecondaryCamp),
        marketNet: cloneStock(marketNet),
        nonHarassmentDiscarded: cloneStock(nonHarassmentDiscarded),
        harassmentDiscarded: cloneStock(harassmentDiscarded),
      };
    },
  };
}

export interface MutableRaidState {
  readonly event: RaidShelterEvent;
  readonly inputIndex: number;
  triggered: boolean;
  eligibleCount: number;
  actualCount: number;
  clamped: boolean;
  clampReasonZh: string | null;
  excludedBuildersCount: number;
  excludedBorrowedCount: number;
  retreatSecPerWorker: number;
  shelterSecPerWorker: number;
  returnSecPerWorker: number;
  windowStartSec: number;
  windowEndSec: number;
  depositedOnArrival: number;
  overlapMerged: boolean;
  status: RaidShelterStatus;
}

export type InternalCampStatus =
  | 'idle'
  | 'pending_arrival'
  | 'waiting_resources'
  | 'building'
  | 'completed'
  | 'completed_after_wait'
  | 'walk_tc';

export interface MutableGoldState {
  readonly event: GoldRelocateEvent;
  readonly inputIndex: number;
  readonly distances: ResolvedGoldRelocateDistances;
  readonly campBuildingId: number;
  readonly campBuildingNameZh: string;
  readonly campDefaultPop: number;
  triggered: boolean;
  relocatedMiners: number;
  delayedToFirstArrival: boolean;
  relocateSecPerWorker: number;
  carriedPreservedGold: number;
  campCost: Stock;
  campPaid: boolean;
  campPaidAt: number | null;
  campCompletedAt: number | null;
  campBuildersCount: number;
  campBuildTime: number;
  campBuildProgress: number;
  campBuildElapsedSec: number;
  campWaitResourceSec: number;
  campPopAdded: number;
  internalStatus: InternalCampStatus;
  outsideThirdGoldMinedGross: number;
  outsideThirdGoldMinedNet: number;
}

const taskRowKey = (task: HarassmentTask): 'food' | 'wood' | 'gold' | 'stone' =>
  task === 'wood' ? 'wood' : task === 'gold' ? 'gold' : task === 'stone' ? 'stone' : 'food';

/** 汇总终态回执（7 态穷尽）、时间线受扰窗口与并集工时报告。 */
export function buildHarassmentReport(input: {
  readonly events: readonly HarassmentEvent[];
  readonly raidByIndex: ReadonlyMap<number, MutableRaidState>;
  readonly goldState: MutableGoldState | null;
  readonly secondaryGoldActive: boolean;
  readonly workerSec: { readonly retreat: number; readonly shelter: number; readonly returnWalk: number; readonly relocate: number; readonly buildCamp: number };
  readonly minStockObserved: Readonly<Stock>;
  readonly ledgerAtLastWindowEnd: HarassmentLedgerSnapshot | null;
  readonly ledgerAtEnd: HarassmentLedgerSnapshot;
  readonly endSec: number;
  readonly stock: Readonly<Stock>;
}): BuildHarassmentReport {
  const { events, raidByIndex, goldState, secondaryGoldActive, workerSec, minStockObserved, ledgerAtLastWindowEnd, ledgerAtEnd, endSec, stock } = input;
  const receipts: HarassmentEventReceipt[] = [];
  const windows: HarassmentTimelineWindow[] = [];

  for (let i = 0; i < events.length; i++) {
    const ev = events[i]!;
    if (ev.type === 'raid_shelter') {
      const rs = raidByIndex.get(i)!;
      const winEnd = rs.triggered ? Math.min(r1(endSec), Math.max(rs.windowStartSec, r1(rs.windowEndSec))) : rs.windowStartSec;
      const receipt: RaidShelterReceipt = {
        type: 'raid_shelter',
        inputIndex: rs.inputIndex,
        atSec: rs.event.atSec,
        task: rs.event.task,
        requestedCount: rs.event.count,
        eligibleCount: rs.eligibleCount,
        actualCount: rs.actualCount,
        clamped: rs.clamped,
        clampReasonZh: rs.clampReasonZh,
        excludedBuildersCount: rs.excludedBuildersCount,
        excludedBorrowedCount: rs.excludedBorrowedCount,
        durationSec: rs.event.durationSec,
        retreatSecPerWorker: rs.retreatSecPerWorker,
        shelterSecPerWorker: rs.shelterSecPerWorker,
        returnSecPerWorker: rs.returnSecPerWorker,
        windowStartSec: rs.windowStartSec,
        windowEndSec: winEnd,
        depositedOnArrival: r3(rs.depositedOnArrival),
        overlapMerged: rs.overlapMerged,
        status: rs.triggered ? rs.status : 'after_sim_end',
      };
      receipts.push(receipt);
      if (rs.triggered && rs.actualCount > 0) {
        const taskZh = HARASSMENT_TASK_LABELS_ZH[rs.event.task];
        const shortLabelZh = rs.clamped ? `躲TC ${rs.actualCount}/${rs.event.count}人` : `躲TC ${rs.actualCount}人`;
        windows.push({
          id: `harass-rs-${rs.inputIndex}`,
          type: 'raid_shelter',
          rowKey: taskRowKey(rs.event.task),
          task: rs.event.task,
          from: rs.windowStartSec,
          to: Math.max(winEnd, r1(rs.windowStartSec + TICK)),
          clamped: rs.clamped,
          shortLabelZh,
          ariaLabelZh: `外部骚扰 · ${taskZh}停采躲 TC ${rs.actualCount} 人（请求 ${rs.event.count} / 合资格 ${rs.eligibleCount}）· 约 ${formatHarassmentClock(rs.windowStartSec)} 到 ${formatHarassmentClock(winEnd)}`,
        });
      }
    } else if (goldState && goldState.inputIndex === i) {
      const gs = goldState;
      let campStatus: GoldRelocateCampStatus;
      let unbuiltReasonZh: string | null = null;
      if (!gs.triggered) {
        campStatus = 'after_sim_end';
        unbuiltReasonZh = '触发时刻晚于模拟终点，尚未执行';
      } else if (gs.internalStatus === 'pending_arrival') {
        campStatus = 'unbuilt_no_miners';
        unbuiltReasonZh = '转次金触发后直至模拟结束均无在岗金农到场，未建造新营地';
      } else if (gs.internalStatus === 'waiting_resources') {
        campStatus = 'unbuilt_insufficient_resources';
        const shortParts = RES_KEYS.filter((r) => gs.campCost[r] > stock[r] + EPS).map(
          (r) => `${Math.ceil(gs.campCost[r] - stock[r])} ${RES_ZH_MAP[r]}`,
        );
        unbuiltReasonZh = shortParts.length
          ? `至模拟结束仍缺 ${shortParts.join('、')}，未能补建新${gs.campBuildingNameZh}`
          : `至模拟结束资源不足，未能补建新${gs.campBuildingNameZh}`;
      } else if (gs.internalStatus === 'building') {
        campStatus = 'building_incomplete';
        unbuiltReasonZh = `已扣费开工建造新${gs.campBuildingNameZh}，但模拟结束时尚未竣工`;
      } else if (gs.internalStatus === 'completed_after_wait') {
        campStatus = 'completed_after_wait';
      } else if (gs.internalStatus === 'completed') {
        campStatus = 'completed';
      } else {
        campStatus = 'walk_tc';
      }

      const receipt: GoldRelocateReceipt = {
        type: 'gold_relocate',
        inputIndex: gs.inputIndex,
        atSec: gs.event.atSec,
        campStrategy: gs.event.campStrategy,
        targetSite: gs.distances.targetSite,
        relocatedMiners: gs.relocatedMiners,
        delayedToFirstArrival: gs.delayedToFirstArrival,
        distances: gs.distances,
        relocateSecPerWorker: gs.relocateSecPerWorker,
        carriedPreservedGold: r3(gs.carriedPreservedGold),
        campBuildingId: gs.campBuildingId,
        campBuildingNameZh: gs.campBuildingNameZh,
        campCost: cloneStock(gs.campCost),
        campPaid: gs.campPaid,
        campPaidAt: gs.campPaidAt,
        campCompletedAt: gs.campCompletedAt,
        campBuildersCount: gs.campBuildersCount,
        campBuildDurationSec: r1(gs.campBuildElapsedSec),
        campWaitResourceSec: r1(gs.campWaitResourceSec),
        campPopAdded: gs.campPopAdded,
        campStatus,
        unbuiltReasonZh,
        outsideThirdGoldMinedGross: r3(gs.outsideThirdGoldMinedGross),
        outsideThirdGoldMinedNet: r3(gs.outsideThirdGoldMinedNet),
      };
      receipts.push(receipt);

      if (gs.triggered) {
        const shortLabelZh = gs.distances.isOutsideWallThirdGold
          ? '转三金'
          : gs.event.campStrategy === 'walk_tc'
            ? '转次金·回TC'
            : '转次金·补营';
        const stratZh = gs.event.campStrategy === 'walk_tc' ? '不补营回 TC' : `补建新${gs.campBuildingNameZh}`;
        windows.push({
          id: `harass-gr-${gs.inputIndex}`,
          type: 'gold_relocate',
          rowKey: 'gold',
          task: 'gold',
          from: gs.event.atSec,
          to: Math.max(r1(endSec), r1(gs.event.atSec + TICK)),
          clamped: false,
          shortLabelZh,
          ariaLabelZh: `外部骚扰 · ${gs.distances.isOutsideWallThirdGold ? '主金转墙外三金' : '主金被压转次金'}（${stratZh}，${gs.relocatedMiners} 名金农转场）· 约 ${formatHarassmentClock(gs.event.atSec)} 持续至流程结束（${formatHarassmentClock(endSec)}）`,
        });
      }
    }
  }

  const total = r1(workerSec.retreat + workerSec.shelter + workerSec.returnWalk + workerSec.relocate + workerSec.buildCamp);
  const workerSeconds: HarassmentWorkerSecondsBreakdown = {
    total,
    retreat: r1(workerSec.retreat),
    shelter: r1(workerSec.shelter),
    returnWalk: r1(workerSec.returnWalk),
    relocate: r1(workerSec.relocate),
    buildCamp: r1(workerSec.buildCamp),
  };

  return {
    events: events.map((e) => ({ ...e })),
    receipts,
    workerSeconds,
    windows,
    secondaryGoldActive,
    outsideThirdGoldMinedGross: r3(goldState?.outsideThirdGoldMinedGross ?? 0),
    outsideThirdGoldMinedNet: r3(goldState?.outsideThirdGoldMinedNet ?? 0),
    minStockObserved: {
      food: r3(minStockObserved.food),
      wood: r3(minStockObserved.wood),
      gold: r3(minStockObserved.gold),
      stone: r3(minStockObserved.stone),
    },
    ledgerAtLastWindowEnd,
    ledgerAtEnd,
  };
}
