/**
 * 沙盘近 1 分钟 (t-60, t] / [0, t] 滚动收支核算与此刻基地状态纯领域解析。
 * 零 React、零 features/、零静态 CORE 依赖；全程使用未舍入双精度算术，仅展示层取整。
 */
import type { Res } from './buildSim';
import type { SimCashflowEvent, SimCashflowEventKind } from './buildSimLedgerTypes';
import type { BuildSimObservationTrace } from './buildSimObservationTypes';
import {
  findTimelineSeriesSampleAt,
  isTimelineCombatUnit,
  type TimelineSeriesSample,
  type TimelineSeriesTrace,
  type TimelineSeriesVillagers,
} from './buildSimTimelineSeries';
import type { CampAssignmentTask } from './buildSimWoodline';
import type { SandboxTimeSnapshot } from './sandboxSnapshotCore';

const EPS = 1e-6;
const ZERO_EPS = 1e-9;
const r1 = (x: number) => Math.round(x * 10) / 10;

export const SANDBOX_RECENT_KEY_EVENT_WINDOW_SEC = 5;

const SPEND_KINDS: ReadonlySet<SimCashflowEventKind> = new Set([
  'build_foundation',
  'auto_house',
  'auto_farm',
  'auto_camp',
  'auto_wood_refresh',
  'auto_farm_anchor',
  'train_start',
  'research_start',
  'age_up_start',
]);

const GRANT_KINDS: ReadonlySet<SimCashflowEventKind> = new Set(['post_tc_grant', 'age_up_grant', 'tech_reward']);

export interface SpendPurposeBreakdown {
  readonly labelZh: string;
  readonly amount: number;
  readonly count: number;
  readonly groupKey?: string;
  readonly kind?: SimCashflowEventKind;
  readonly entityId?: number;
  readonly campSource?: SimCashflowEvent['campSource'];
  readonly campTask?: CampAssignmentTask;
  readonly maxSeq?: number;
}

export function buildSpendPurposeGroupKey(input: {
  readonly kind: SimCashflowEventKind;
  readonly labelZh: string;
  readonly entityId?: number;
  readonly campSource?: SimCashflowEvent['campSource'];
  readonly campTask?: CampAssignmentTask;
}): string {
  return `${input.kind}|${input.campSource ?? ''}|${input.entityId ?? ''}|${input.campTask ?? ''}|${input.labelZh}`;
}

export interface RollingResourceLedger {
  readonly res: Res;
  readonly windowStartSec: number;
  readonly windowEndSec: number;
  readonly windowDurationSec: number;
  readonly includesZeroSec: boolean;
  readonly opening: number;
  readonly gatheredIn: number;
  readonly otherGrants: number;
  readonly marketNet: number;
  readonly paidOut: number;
  readonly stockLoss: number;
  readonly closing: number;
  readonly netDelta: number;
  readonly residualError: number;
  readonly complete: boolean;
  readonly roundingTailNote: boolean;
  readonly spendByPurpose: readonly SpendPurposeBreakdown[];
  readonly prevEvent: SimCashflowEvent | null;
  readonly latestEvent: SimCashflowEvent | null;
  readonly windowEvents: readonly SimCashflowEvent[];
  /** 二期 Issue 2388：本窗真实非零收支笔数（不含 mule_relocate 零费标记） */
  readonly windowCashflowCount: number;
  /** 二期 Issue 2388：本窗伐木骡车前移零费标记次数（仅 wood 可能 > 0，其他资源恒为 0） */
  readonly windowRelocateCount: number;
}

export interface BaseBuildingGroup {
  readonly buildingId: number;
  readonly pending: number;
  readonly building: number;
  readonly done: number;
  readonly builders: number;
}

export interface BaseUnitGroup {
  readonly unitId: number;
  readonly queued: number;
  readonly training: number;
  readonly done: number;
  readonly fightableDone: number;
}

export interface SandboxBaseStateAt {
  readonly atSec: number;
  readonly reachedAge: 1 | 2 | 3 | 4;
  readonly activeTcCount: number;
  readonly aliveVillagers: number;
  readonly villagers: Readonly<TimelineSeriesVillagers>;
  readonly popUsed: number;
  readonly popCap: number;
  readonly combatArmyDone: number;
  readonly fightableCount: number;
  readonly startingScoutCount: number;
  readonly buildings: readonly BaseBuildingGroup[];
  readonly units: readonly BaseUnitGroup[];
  readonly recentKeyEvents: readonly SimCashflowEvent[];
  readonly hasObservation: boolean;
}

/**
 * 核算任意时刻 t 与资源 res 的滚动收支账本：
 * - t < 60s：闭区间 [0, t]，期初取 preSpendStock[res]，含 0 秒首笔支出；
 * - t >= 60s：左开右闭 (t - 60, t]，左边界 atSec === t - 60 事件不再计入，期初取 S_after(t - 60)[res]。
 */
export function computeRollingResourceLedger(
  obs: BuildSimObservationTrace | null | undefined,
  series: TimelineSeriesTrace | null | undefined,
  atSec: number,
  res: Res,
): RollingResourceLedger {
  const t = Number.isFinite(atSec) ? r1(Math.max(0, atSec)) : 0;
  const includesZeroSec = t < 60 - EPS;
  const windowStartSec = includesZeroSec ? 0 : r1(t - 60);
  const windowDurationSec = includesZeroSec ? t : 60;

  if (!obs || !obs.ledgerComplete || !series || series.samples.length === 0) {
    return {
      res,
      windowStartSec,
      windowEndSec: t,
      windowDurationSec,
      includesZeroSec,
      opening: Number.NaN,
      gatheredIn: 0,
      otherGrants: 0,
      marketNet: 0,
      paidOut: 0,
      stockLoss: 0,
      closing: Number.NaN,
      netDelta: Number.NaN,
      residualError: Number.POSITIVE_INFINITY,
      complete: false,
      roundingTailNote: false,
      spendByPurpose: [],
      prevEvent: null,
      latestEvent: null,
      windowEvents: [],
      windowCashflowCount: 0,
      windowRelocateCount: 0,
    };
  }

  const openingSample: TimelineSeriesSample | null = includesZeroSec ? null : findTimelineSeriesSampleAt(series.samples, windowStartSec);
  const closingSample: TimelineSeriesSample | null = findTimelineSeriesSampleAt(series.samples, t);

  if ((!includesZeroSec && !openingSample) || !closingSample) {
    return {
      res,
      windowStartSec,
      windowEndSec: t,
      windowDurationSec,
      includesZeroSec,
      opening: Number.NaN,
      gatheredIn: 0,
      otherGrants: 0,
      marketNet: 0,
      paidOut: 0,
      stockLoss: 0,
      closing: Number.NaN,
      netDelta: Number.NaN,
      residualError: Number.POSITIVE_INFINITY,
      complete: false,
      roundingTailNote: false,
      spendByPurpose: [],
      prevEvent: null,
      latestEvent: null,
      windowEvents: [],
      windowCashflowCount: 0,
      windowRelocateCount: 0,
    };
  }

  const opening = includesZeroSec ? obs.preSpendStock[res] : openingSample!.stock[res];
  const closing = closingSample.stock[res];

  let gatheredIn = 0;
  let otherGrants = 0;
  let marketNet = 0;
  let paidOut = 0;
  let stockLoss = 0;
  const purposeMap = new Map<
    string,
    {
      labelZh: string;
      amount: number;
      count: number;
      groupKey: string;
      kind: SimCashflowEventKind;
      entityId?: number;
      campSource?: SimCashflowEvent['campSource'];
      campTask?: CampAssignmentTask;
      maxSeq: number;
    }
  >();
  const windowEvents: SimCashflowEvent[] = [];
  let windowCashflowCount = 0;
  let windowRelocateCount = 0;
  let prevEvent: SimCashflowEvent | null = null;
  let latestEvent: SimCashflowEvent | null = null;

  for (let i = 0; i < obs.cashflowEvents.length; i++) {
    const ev = obs.cashflowEvents[i]!;
    if (ev.atSec > t + EPS) break;
    const d = ev.delta[res];
    const isWoodMuleRelocate = res === 'wood' && ev.kind === 'mule_relocate';
    if (Math.abs(d) <= ZERO_EPS && !isWoodMuleRelocate) continue;

    const inWindow = includesZeroSec ? ev.atSec >= -EPS && ev.atSec <= t + EPS : ev.atSec > windowStartSec + EPS && ev.atSec <= t + EPS;
    if (isWoodMuleRelocate) {
      if (inWindow) {
        windowEvents.push(ev);
        windowRelocateCount += 1;
      }
      continue;
    }

    prevEvent = latestEvent;
    latestEvent = ev;

    if (!inWindow) continue;

    windowEvents.push(ev);
    windowCashflowCount += 1;
    if (ev.kind === 'gather_deposit') {
      gatheredIn += d;
    } else if (GRANT_KINDS.has(ev.kind)) {
      otherGrants += d;
    } else if (ev.kind === 'market_trade') {
      marketNet += d;
    } else if (ev.kind === 'stock_loss') {
      stockLoss += -d;
    } else if (SPEND_KINDS.has(ev.kind)) {
      const spend = -d;
      paidOut += spend;
      const key = buildSpendPurposeGroupKey(ev);
      const cur = purposeMap.get(key);
      if (cur) {
        cur.amount += spend;
        cur.count += 1;
        if (ev.seq > cur.maxSeq) cur.maxSeq = ev.seq;
      } else {
        purposeMap.set(key, {
          labelZh: ev.labelZh,
          amount: spend,
          count: 1,
          groupKey: key,
          kind: ev.kind,
          ...(ev.entityId !== undefined ? { entityId: ev.entityId } : {}),
          ...(ev.campSource !== undefined ? { campSource: ev.campSource } : {}),
          ...(ev.campTask !== undefined ? { campTask: ev.campTask } : {}),
          maxSeq: ev.seq,
        });
      }
    }
  }

  const netDelta = closing - opening;
  const computedClosing = opening + gatheredIn + otherGrants + marketNet - paidOut - stockLoss;
  const residualError = Math.abs(computedClosing - closing);
  const complete = obs.ledgerComplete && residualError <= 1e-4;
  const roundedCheck =
    Math.round(opening) + Math.round(gatheredIn) + Math.round(otherGrants) + Math.round(marketNet) - Math.round(paidOut) - Math.round(stockLoss);
  const roundingTailNote = complete && roundedCheck !== Math.round(closing);

  const spendByPurpose: SpendPurposeBreakdown[] = [...purposeMap.values()]
    .map((entry) => ({
      labelZh: entry.labelZh,
      amount: entry.amount,
      count: entry.count,
      groupKey: entry.groupKey,
      kind: entry.kind,
      ...(entry.entityId !== undefined ? { entityId: entry.entityId } : {}),
      ...(entry.campSource !== undefined ? { campSource: entry.campSource } : {}),
      ...(entry.campTask !== undefined ? { campTask: entry.campTask } : {}),
      maxSeq: entry.maxSeq,
    }))
    .sort((a, b) => b.amount - a.amount || a.labelZh.localeCompare(b.labelZh) || (a.groupKey ?? '').localeCompare(b.groupKey ?? ''));

  return {
    res,
    windowStartSec,
    windowEndSec: t,
    windowDurationSec,
    includesZeroSec,
    opening,
    gatheredIn,
    otherGrants,
    marketNet,
    paidOut,
    stockLoss,
    closing,
    netDelta,
    residualError,
    complete,
    roundingTailNote,
    spendByPurpose,
    prevEvent,
    latestEvent,
    windowEvents,
    windowCashflowCount,
    windowRelocateCount,
  };
}

/**
 * 推导任意时刻 t 的基地实时状态（7 桶互斥分民、建筑待建/施工/已成、单位排队/在训/已成军与当刻收支）。
 */
export function resolveBaseStateAt(
  obs: BuildSimObservationTrace | null | undefined,
  series: TimelineSeriesTrace | null | undefined,
  snap: SandboxTimeSnapshot | null | undefined,
  atSec: number,
  options?: { readonly isFightableUnit?: (unitId: number) => boolean; readonly fightableCount?: number },
): SandboxBaseStateAt {
  const t = Number.isFinite(atSec) ? r1(Math.max(0, atSec)) : 0;
  const sample = series && series.samples.length > 0 ? findTimelineSeriesSampleAt(series.samples, t) : null;
  const villagers: TimelineSeriesVillagers = sample
    ? sample.villagers
    : snap
      ? {
          food: snap.villagers.byTask.food,
          wood: snap.villagers.byTask.wood,
          gold: snap.villagers.byTask.gold,
          stone: snap.villagers.byTask.stone,
          build: snap.villagers.byTask.build,
          harassed: 0,
          idle: snap.villagers.byTask.idle,
        }
      : { food: 0, wood: 0, gold: 0, stone: 0, build: 0, harassed: 0, idle: 0 };

  const aliveVillagers =
    sample?.aliveVillagers ?? villagers.food + villagers.wood + villagers.gold + villagers.stone + villagers.build + villagers.harassed + villagers.idle;

  const bMap = new Map<number, { pending: number; building: number; done: number; builders: number }>();
  const ensureB = (bid: number) => {
    let cur = bMap.get(bid);
    if (!cur) {
      cur = { pending: 0, building: 0, done: 0, builders: 0 };
      bMap.set(bid, cur);
    }
    return cur;
  };

  if (obs) {
    /** 展示端去重键：同一建筑实体在生命周期记录与步骤动作里都出现时，按栋消耗重叠数。 */
    const pendingOverlapByKey = new Map<string, number>();
    const overlapKey = (buildingId: number, stepIndex: number, queuedAt: number, paidAt: number | null) =>
      `${buildingId}|${stepIndex}|${r1(queuedAt)}|${paidAt === null ? 'x' : r1(paidAt)}`;

    for (let i = 0; i < obs.buildings.length; i++) {
      const b = obs.buildings[i]!;
      const isUnpaidStepPending = b.source === 'step' && b.stepIndex !== null && b.queuedAt <= t + EPS && (b.paidAt === null || b.paidAt > t + EPS);
      if (isUnpaidStepPending) {
        const key = overlapKey(b.buildingId, b.stepIndex!, b.queuedAt, b.paidAt);
        pendingOverlapByKey.set(key, (pendingOverlapByKey.get(key) ?? 0) + 1);
      }
      if (b.doneAt !== null && b.doneAt <= t + EPS) {
        ensureB(b.buildingId).done += 1;
      } else if (b.paidAt !== null && b.paidAt <= t + EPS) {
        const entry = ensureB(b.buildingId);
        entry.building += 1;
        entry.builders += b.builders;
      } else if (b.queuedAt <= t + EPS) {
        ensureB(b.buildingId).pending += 1;
      }
    }
    for (let i = 0; i < obs.stepActions.length; i++) {
      const act = obs.stepActions[i]!;
      if (act.kind !== 'build' || act.entityId === undefined) continue;
      if (act.queuedAt <= t + EPS && (act.paidAt === null || act.paidAt > t + EPS)) {
        const key = overlapKey(act.entityId, act.stepIndex, act.queuedAt, act.paidAt);
        const overlap = Math.min(act.count, pendingOverlapByKey.get(key) ?? 0);
        if (overlap > 0) pendingOverlapByKey.set(key, (pendingOverlapByKey.get(key) ?? 0) - overlap);
        const displayPending = Math.max(0, act.count - overlap);
        if (displayPending > 0) ensureB(act.entityId).pending += displayPending;
      }
    }
  }

  const uMap = new Map<number, { queued: number; training: number; done: number }>();
  const ensureU = (uid: number) => {
    let cur = uMap.get(uid);
    if (!cur) {
      cur = { queued: 0, training: 0, done: 0 };
      uMap.set(uid, cur);
    }
    return cur;
  };

  if (obs) {
    for (let i = 0; i < obs.units.length; i++) {
      const u = obs.units[i]!;
      if (!isTimelineCombatUnit(u.unitId)) continue;
      if (u.doneAt !== null && u.doneAt <= t + EPS) {
        ensureU(u.unitId).done += 1;
      } else if (u.startedAt !== null && u.startedAt <= t + EPS) {
        ensureU(u.unitId).training += 1;
      } else if (u.queuedAt <= t + EPS) {
        ensureU(u.unitId).queued += 1;
      }
    }
  } else if (snap) {
    for (const row of snap.army) ensureU(row.unitId).done += row.count;
    for (const row of snap.inTrainingArmy) ensureU(row.unitId).training += row.count;
  }

  const buildings: BaseBuildingGroup[] = [...bMap.entries()]
    .filter(([, v]) => v.pending + v.building + v.done > 0)
    .map(([buildingId, v]) => ({ buildingId, ...v }))
    .sort((a, b) => b.building - a.building || b.pending - a.pending || a.buildingId - b.buildingId);

  let combatArmyDone = 0;
  let computedFightable = 0;
  const units: BaseUnitGroup[] = [...uMap.entries()]
    .map(([unitId, v]) => {
      combatArmyDone += v.done;
      const fightable = options?.isFightableUnit ? (options.isFightableUnit(unitId) ? v.done : 0) : v.done;
      computedFightable += fightable;
      return { unitId, ...v, fightableDone: fightable };
    })
    .sort((a, b) => a.unitId - b.unitId);

  const recentWindowStartSec = Math.max(0, t - SANDBOX_RECENT_KEY_EVENT_WINDOW_SEC);
  const recentKeyEvents: SimCashflowEvent[] = obs
    ? obs.cashflowEvents.filter((ev) => ev.kind !== 'gather_deposit' && ev.atSec >= recentWindowStartSec - EPS && ev.atSec <= t + EPS)
    : [];

  return {
    atSec: t,
    reachedAge: sample?.reachedAge ?? snap?.reachedAge ?? 1,
    activeTcCount: sample?.activeTcCount ?? snap?.activeTcCount ?? 1,
    aliveVillagers,
    villagers,
    popUsed: sample?.popUsed ?? aliveVillagers + combatArmyDone + (snap?.startingScoutCount ?? 1),
    popCap: sample?.popCap ?? 5,
    combatArmyDone: sample?.combatArmyCount ?? combatArmyDone,
    fightableCount: options?.fightableCount ?? computedFightable,
    startingScoutCount: snap?.startingScoutCount ?? 1,
    buildings,
    units,
    recentKeyEvents,
    hasObservation: Boolean(obs?.ledgerComplete),
  };
}
