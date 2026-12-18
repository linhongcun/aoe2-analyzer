/**
 * 开局模拟器多维度稀疏实算时间轴轨迹（issue 1991）。
 * 纯领域模块：零 React、零 CORE、零运行时循环依赖；严格保证每帧 7 桶村民互斥守恒。
 */
import type { Task } from './buildOrder';
import type { ErrBand, Res, Stock, TimelineStep } from './buildSim';
import { TASK_RES, WorkerPhase, type WorkerAgent } from './buildSimWorkerTypes';
import { NON_COMBAT_ECO_UNIT_IDS, VILLAGER_FORM_UNIT_IDS } from './sandboxSnapshotCore';

const EPS = 1e-9;
const STOCK_EPS = 1e-6;
const r1 = (x: number) => Math.round(x * 10) / 10;
const zeroStock = (): Stock => ({ food: 0, wood: 0, gold: 0, stone: 0 });
const cloneStock = (s: Readonly<Stock>): Stock => ({ food: s.food, wood: s.wood, gold: s.gold, stone: s.stone });

/** 7 桶互斥整数村民分桶；严格守恒：7 项均为非负整数且之和恒等于 aliveVillagers。 */
export interface TimelineSeriesVillagers {
  readonly food: number;
  readonly wood: number;
  readonly gold: number;
  readonly stone: number;
  /** 含显式 build 岗位、普通借工建造（c.borrowed）、重型锁定施工（lockedByConstruction）及次金补营施工（BuildSecondaryCamp） */
  readonly build: number;
  /** 含外部骚扰撤离/躲避/返岗/主金转次金在途（RetreatToTc / Sheltering / WalkBackFromShelter / RelocateGold） */
  readonly harassed: number;
  /** 含无队列分配闲置（idleVils）与常规稳态观察期不入池观察民（steadyObserverVils） */
  readonly idle: number;
}

export interface TimelineSeriesSample {
  /** 游戏秒，保留 1 位小数（r1），严格递增，首帧 0、末帧 endSec */
  readonly atSec: number;
  readonly reachedAge: 1 | 2 | 3 | 4;
  readonly activeTcCount: number;
  /** 当刻存活总村民（= born） */
  readonly aliveVillagers: number;
  readonly villagers: TimelineSeriesVillagers;
  /** 当刻可用库存（与 MacroLedgerSample.stock 同源浅拷贝，界面展示层按 Math.round 取整） */
  readonly stock: Readonly<Stock>;
  /** 自 0:00 起累计毛采集量（含交仓加成、渔船与文明特殊兼产，不含起始资源/时代赠资/科技返金/市场净买卖） */
  readonly cumulativeGathered: Readonly<Stock>;
  /** 当前占用总人口（= born + military，与 TimelineStep.pop.used 同源） */
  readonly popUsed: number;
  /** 当前人口上限（与 TimelineStep.pop.cap 同源） */
  readonly popCap: number;
  /** 截至 atSec 已成军战斗单位数（排除 VILLAGER_FORM_UNIT_IDS 与 NON_COMBAT_ECO_UNIT_IDS，与 extractSandboxSnapshotAt 同源） */
  readonly combatArmyCount: number;
  /** 截至 atSec 已完工渔船数（unit === eco.fishingShip.unit） */
  readonly fishingShips: number;
}

export interface TimelineSeriesTrace {
  /** 有限展示终点秒数（hz 长于落地时覆盖至 horizonSec；超时场景受 tOut 防压扁保护） */
  readonly endSec: number;
  /** 开局步骤完成/目标落地终点秒数（无纵深延展或超时截断时严格等于 endSec） */
  readonly landingEndSec: number;
  /** 稀疏关键帧数组（首帧 atSec === 0，末帧 atSec === endSec，atSec 严格递增） */
  readonly samples: readonly TimelineSeriesSample[];
}

interface TimelineSeriesSampleInput {
  readonly atSec: number;
  readonly reachedAge: 1 | 2 | 3 | 4;
  readonly activeTcCount: number;
  readonly aliveVillagers: number;
  readonly villagers: TimelineSeriesVillagers;
  readonly stock: Readonly<Stock>;
  readonly popUsed: number;
  readonly popCap: number;
  readonly combatArmyCount: number;
  readonly fishingShips: number;
  readonly force?: boolean;
}

/** 判定完工单位是否计入已成军战斗部队（与 extractSandboxSnapshotAt 严格同源）。 */
export function isTimelineCombatUnit(unitId: number): boolean {
  return !VILLAGER_FORM_UNIT_IDS.has(unitId) && !NON_COMBAT_ECO_UNIT_IDS.has(unitId);
}

/**
 * 无减法互斥直接分桶（有骚扰路径与通用基准）：
 * 对 pool.peekWorkers() 内每名工人严格执行恰一次 +1，彻底规避骚扰/补营工人遭 transfer(..., 'build') 时的双计/负数漏洞。
 */
export function classifyWorkerPoolBuckets(
  workers: readonly WorkerAgent[],
  lockedBuilders: number,
  idleVils: number,
  steadyObserverVils: number,
): TimelineSeriesVillagers {
  let food = 0;
  let wood = 0;
  let gold = 0;
  let stone = 0;
  let build = lockedBuilders;
  let harassed = 0;
  for (let i = 0; i < workers.length; i++) {
    const w = workers[i]!;
    if (w.borrowed || w.phase === WorkerPhase.BuildSecondaryCamp) {
      build++;
    } else if (w.phase >= WorkerPhase.RetreatToTc && w.phase !== WorkerPhase.MuleRelocating) {
      harassed++;
    } else {
      const res = TASK_RES[w.taskIdx];
      if (res === 'food') food++;
      else if (res === 'wood') wood++;
      else if (res === 'gold') gold++;
      else if (res === 'stone') stone++;
      else build++;
    }
  }
  return { food, wood, gold, stone, build, harassed, idle: idleVils + steadyObserverVils };
}

/** 无骚扰 O(1) 快路径分桶（harassmentRt === null 时 phases 5..9 不可达，数学上与全扫描逐位恒等）。 */
export function classifyAllocFastBuckets(
  alloc: Readonly<Record<Task, number>>,
  lockedBuilders: number,
  borrowedBuilders: number,
  idleVils: number,
  steadyObserverVils: number,
): TimelineSeriesVillagers {
  return {
    food: alloc.sheep + alloc.boar + alloc.deer + alloc.hunt + alloc.berries + alloc.farm + alloc.fish,
    wood: alloc.wood,
    gold: alloc.gold,
    stone: alloc.stone,
    build: alloc.build + lockedBuilders + borrowedBuilders,
    harassed: 0,
    idle: idleVils + steadyObserverVils,
  };
}

function sameVillagers(a: TimelineSeriesVillagers, b: TimelineSeriesVillagers): boolean {
  return (
    a.food === b.food &&
    a.wood === b.wood &&
    a.gold === b.gold &&
    a.stone === b.stone &&
    a.build === b.build &&
    a.harassed === b.harassed &&
    a.idle === b.idle
  );
}

function sameStock(a: Readonly<Stock>, b: Readonly<Stock>): boolean {
  return (
    Math.abs(a.food - b.food) <= STOCK_EPS &&
    Math.abs(a.wood - b.wood) <= STOCK_EPS &&
    Math.abs(a.gold - b.gold) <= STOCK_EPS &&
    Math.abs(a.stone - b.stone) <= STOCK_EPS
  );
}

function cloneSampleAt(src: TimelineSeriesSample, atSec: number): TimelineSeriesSample {
  return {
    ...src,
    atSec,
    villagers: { ...src.villagers },
    stock: cloneStock(src.stock),
    cumulativeGathered: cloneStock(src.cumulativeGathered),
  };
}

/** 主路径只读稀疏关键帧记录器：零快进禁用，仅在事件变更、快进跳步边界与起止点落帧。 */
export function createTimelineSeriesRecorder() {
  const cumulativeGathered = zeroStock();
  const samples: TimelineSeriesSample[] = [];
  let dirty = true;

  const onDeposit = (res: Res, amount: number) => {
    if (!(amount > EPS)) return;
    cumulativeGathered[res] += amount;
    dirty = true;
  };

  const lastAtSec = (): number => (samples.length > 0 ? samples[samples.length - 1]!.atSec : -1);

  const recordJumpAnchor = (atSec: number) => {
    const prev = samples.length > 0 ? samples[samples.length - 1]! : null;
    if (!prev) return;
    const sec = r1(atSec);
    if (sec - prev.atSec < 1.0 - EPS) return;
    samples.push(cloneSampleAt(prev, sec));
  };

  const recordIfNeeded = (input: TimelineSeriesSampleInput) => {
    const prev = samples.length > 0 ? samples[samples.length - 1]! : null;
    const stateChanged =
      !prev ||
      prev.reachedAge !== input.reachedAge ||
      prev.activeTcCount !== input.activeTcCount ||
      prev.aliveVillagers !== input.aliveVillagers ||
      !sameVillagers(prev.villagers, input.villagers) ||
      prev.popUsed !== input.popUsed ||
      prev.popCap !== input.popCap ||
      prev.combatArmyCount !== input.combatArmyCount ||
      prev.fishingShips !== input.fishingShips ||
      !sameStock(prev.stock, input.stock);

    if (!input.force && !dirty && !stateChanged) return;

    const atSec = r1(input.atSec);
    if (prev && (dirty || stateChanged) && atSec - prev.atSec >= 1.0 - EPS) {
      const anchorSec = r1(atSec - 0.1);
      if (anchorSec > prev.atSec + EPS) samples.push(cloneSampleAt(prev, anchorSec));
    }

    const frame: TimelineSeriesSample = {
      atSec,
      reachedAge: input.reachedAge,
      activeTcCount: input.activeTcCount,
      aliveVillagers: input.aliveVillagers,
      villagers: { ...input.villagers },
      stock: cloneStock(input.stock),
      cumulativeGathered: cloneStock(cumulativeGathered),
      popUsed: input.popUsed,
      popCap: input.popCap,
      combatArmyCount: input.combatArmyCount,
      fishingShips: input.fishingShips,
    };

    const tail = samples.length > 0 ? samples[samples.length - 1]! : null;
    if (tail && Math.abs(tail.atSec - atSec) <= EPS) {
      samples[samples.length - 1] = frame;
    } else {
      samples.push(frame);
    }
    dirty = false;
  };

  const rawSamples = (): readonly TimelineSeriesSample[] => samples;

  return { onDeposit, lastAtSec, recordJumpAnchor, recordIfNeeded, rawSamples };
}

/** 结合超时防压扁保护与纵深延展边界，收口生成有限且严格递增的 TimelineSeriesTrace。 */
export function finalizeTimelineSeries(opts: {
  readonly rawSamples: readonly TimelineSeriesSample[];
  readonly runEndSec: number;
  readonly landingCapturedAt: number | null;
  readonly timedOut: boolean;
  readonly horizonSec?: number;
  readonly steps: readonly TimelineStep[];
  readonly ageUps: readonly { readonly reachAt: number; readonly errSec: ErrBand }[];
}): TimelineSeriesTrace {
  const { rawSamples, runEndSec, landingCapturedAt, timedOut, horizonSec, steps, ageUps } = opts;
  let endSec = r1(runEndSec);
  let landingEndSec = endSec;

  if (timedOut) {
    const tOut = runEndSec;
    const finiteSteps = steps.filter((s) => s.doneAt < tOut - STOCK_EPS);
    const finiteAgeEnds = ageUps
      .filter((a) => a.reachAt > 0 && a.reachAt < tOut - STOCK_EPS)
      .map((a) => a.reachAt + a.errSec.late);
    const finiteBlocked = steps
      .flatMap((s) => s.anomalies)
      .filter((a) => a.type !== 'timeout' && a.from < tOut - STOCK_EPS)
      .map((a) => a.from);
    const finiteCap = r1(
      Math.min(tOut, Math.max(60, ...finiteSteps.map((s) => s.doneAt), ...finiteAgeEnds, ...finiteBlocked) + 30),
    );
    endSec = horizonSec !== undefined ? r1(Math.min(tOut, Math.max(finiteCap, horizonSec))) : finiteCap;
    landingEndSec = endSec;
  } else if (horizonSec !== undefined && landingCapturedAt !== null) {
    landingEndSec = r1(Math.min(endSec, landingCapturedAt));
  }

  if (horizonSec !== undefined && Number.isFinite(horizonSec) && horizonSec >= 0) {
    endSec = r1(Math.min(endSec, horizonSec));
    landingEndSec = r1(Math.min(landingEndSec, endSec));
  }

  const trimmed: TimelineSeriesSample[] = [];
  for (let i = 0; i < rawSamples.length; i++) {
    const s = rawSamples[i]!;
    if (s.atSec <= endSec + EPS) trimmed.push(s);
    else break;
  }
  const last = trimmed[trimmed.length - 1];
  if (last && last.atSec < endSec - EPS) {
    trimmed.push(cloneSampleAt(last, endSec));
  }
  return { endSec, landingEndSec, samples: trimmed };
}

/** 阶梯语义二分查找：返回最大下标 k 使 samples[k].atSec <= t + 1e-6；越界夹紧首尾，空数组返回 null。 */
export function findTimelineSeriesSampleAt(samples: readonly TimelineSeriesSample[], t: number): TimelineSeriesSample | null {
  const n = samples.length;
  if (n === 0) return null;
  if (!Number.isFinite(t) || t <= samples[0]!.atSec) return samples[0]!;
  if (t >= samples[n - 1]!.atSec) return samples[n - 1]!;
  let lo = 0;
  let hi = n - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (samples[mid]!.atSec <= t + STOCK_EPS) lo = mid;
    else hi = mid - 1;
  }
  return samples[lo]!;
}
