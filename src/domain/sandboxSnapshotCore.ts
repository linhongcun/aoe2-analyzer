/**
 * Rule 4 冻结契约核心实现：SandboxTimeSnapshot、timelineEndSec 与 extractSandboxSnapshotAt（issue 1955）。
 * 严禁任何 React、features/、app/、CORE、eco.ts 或 datEffects.ts 运行时导入（仅 import type）。
 */
import type { BuildTimeline, CombatArmyBatch, MacroLedgerSample, Res, Stock } from './buildSim';
import type { TimelineSeriesSample } from './buildSimTimelineSeries';

const EPS = 1e-6;
const r1 = (x: number) => Math.round(x * 10) / 10;
const zeroStock = (): Stock => ({ food: 0, wood: 0, gold: 0, stone: 0 });

/** 严格排除出成军/在训战斗部队的 20 个村民形态 ID（83 / 293 + eco.json 18 个任务态村民 ID）。 */
export const VILLAGER_FORM_UNIT_IDS: ReadonlySet<number> = new Set([
  83, 293, 56, 57, 118, 120, 122, 123, 124, 212, 214, 216, 218, 220, 259, 354, 579, 581, 590, 592,
]);

/** 严格排除出成军/在训战斗部队的非战斗经济/运输单位 ID（渔船 13 / 贸易船 17 / 贸易车 128 / 运输船 545）。 */
export const NON_COMBAT_ECO_UNIT_IDS: ReadonlySet<number> = new Set([13, 17, 128, 545]);

export type SandboxArmySource = 'transition' | 'steady' | 'order_step';

export interface SandboxSnapshotArmyRow {
  readonly unitId: number;
  readonly count: number;
  /** 同 unitId 合并时主来源优先级：steady > transition > order_step */
  readonly source: SandboxArmySource;
  readonly bySource: Readonly<Partial<Record<SandboxArmySource, number>>>;
}

export interface SandboxSnapshotInTrainingRow {
  readonly unitId: number;
  readonly count: number;
}

export interface SandboxSnapshotVillagers {
  /** 全时间线严格恒等：alive === start + paid + bonus */
  readonly alive: number;
  readonly start: number;
  readonly paid: number;
  readonly bonus: number;
  readonly byTask: Readonly<Record<Res | 'build' | 'idle', number>>;
  /** true（存在 macroTrace）时恒满足 sum(byTask) === alive；false（经典/常规稳态回退）时 byTask 取自最近步骤起点快照 */
  readonly byTaskExact: boolean;
}

export interface SandboxSnapshotEconomy {
  readonly stock: Readonly<Stock>;
  readonly cumulativeGathered: Readonly<Stock>;
  readonly spentEco: Readonly<Stock>;
  readonly spentMilitary: Readonly<Stock>;
  readonly marketNet: Readonly<Stock>;
  readonly hasMacroLedger: boolean;
}

/** Rule 4 最终冻结契约：沙盘任意时刻 t 的确定性状态快照（供 issue 1955 与下游 issue 1959 共同消费）。 */
export interface SandboxTimeSnapshot {
  readonly atSec: number;
  readonly requestedSec: number;
  readonly clamped: boolean;
  readonly timelineEndSec: number;
  /** 解析顺序：options?.civ?.trim() || timeline.civ（解决经济降级文明 timeline.civ === 'Generic' 问题） */
  readonly civ: string;
  readonly buildId: string;
  /** 严格按 a.reachAt > 0 && a.reachAt <= atSec + EPS 判定（未完工 ageUp reachAt === 0 绝不误升） */
  readonly reachedAge: 1 | 2 | 3 | 4;
  readonly villagers: SandboxSnapshotVillagers;
  /** 严格按 buildingsDone(109).at <= atSec + EPS 判定（含起始 TC，恒 >= 1） */
  readonly activeTcCount: number;
  /** 恒为 false：开局自带侦察单位绝不混入 army[]，交由下游 issue 1959 开关决定是否并入 */
  readonly startingScoutIncluded: false;
  readonly startingScoutCount: number;
  /** 已成军战斗单位（doneAt !== null && doneAt <= atSec + EPS，已应用升级链，已排除村民/纯经单位与在训；按 unitId 升序） */
  readonly army: readonly SandboxSnapshotArmyRow[];
  /** 在训战斗单位（startedAt <= atSec + EPS && (doneAt === null || doneAt > atSec + EPS)；按 unitId 升序） */
  readonly inTrainingArmy: readonly SandboxSnapshotInTrainingRow[];
  /** 已完成科技 ID（严格 <= atSec + EPS，含显式研究、eco.json 免费科技及通过 pre 闭包校验的 effects.json 免费文明科技；升序去重） */
  readonly completedTechIds: readonly number[];
  readonly economy: SandboxSnapshotEconomy;
  /** 全时间线首个已成军战斗单位的完工时刻（供 issue 1959 空军队态一键跳转；无战斗产兵时为 null） */
  readonly firstCombatUnitAt: number | null;
}

export interface SandboxSnapshotLookup {
  /** units.json u.from_ 派生：toUnitId -> fromUnitId */
  readonly unitFromMap?: Readonly<Record<number, number>>;
  /**
   * effects.json 派生免费科技闭包函数：给定文明、已达时代与已显式完成的科技集，
   * 返回在 reachedAge 下满足前置 tech.pre 闭包的全部自动免费科技 ID。
   */
  readonly freeCivTechIdsAtAge?: (civ: string, reachedAge: 1 | 2 | 3 | 4, explicitDoneTechIds: ReadonlySet<number>) => readonly number[];
  /** effects.json + units.json 派生免费单位升级（保加利亚 75/77/473、埃塞俄比亚 358、土耳其 546/441） */
  readonly freeCivUnitUpgradesAtAge?: (civ: string, reachedAge: 1 | 2 | 3 | 4) => readonly number[];
}

export interface ExtractSnapshotOptions {
  readonly lookup?: SandboxSnapshotLookup;
  /** 显式覆写目标文明（经济模型降级至 Generic 仿真时由调用方传入真实 goal.civ / side.civ） */
  readonly civ?: string;
  readonly buildId?: string;
  /** 可选上限截断时刻（秒）：夹紧查询时刻 t、timelineEndSec 与 firstCombatUnitAt */
  readonly maxSec?: number;
}

export function total4Stock(s: Readonly<Stock>): number {
  return s.food + s.wood + s.gold + s.stone;
}

export function netEcoSurplusOf(s: Pick<MacroLedgerSample, 'cumulativeGathered' | 'spentEco'>): number {
  return total4Stock(s.cumulativeGathered) - total4Stock(s.spentEco);
}

/** 对称舍入（消除 Math.round(-0.5) === -0 导致的 A/B 交换 ±1 漂移）。 */
export function symmetricRound(x: number): number {
  if (!Number.isFinite(x) || Math.abs(x) <= 1e-12) return 0;
  return x < 0 ? -Math.round(-x) : Math.round(x);
}

function isExcludedCombatUnit(unitId: number): boolean {
  return VILLAGER_FORM_UNIT_IDS.has(unitId) || NON_COMBAT_ECO_UNIT_IDS.has(unitId);
}

export function findMacroSampleAt(samples: readonly MacroLedgerSample[], t: number): MacroLedgerSample | null {
  if (!samples.length) return null;
  let lo = 0;
  let hi = samples.length - 1;
  let best = 0;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    if (samples[mid]!.atSec <= t + EPS) {
      best = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return samples[best] ?? null;
}

function fallbackBatchesFromCustomTrace(timeline: BuildTimeline): readonly CombatArmyBatch[] {
  const out: CombatArmyBatch[] = [];
  for (const tb of timeline.customTrace?.transitionBatches ?? []) {
    if (tb.startedAt !== null) {
      out.push({ unitId: tb.unitId, buildingId: tb.buildingId, startedAt: tb.startedAt, doneAt: tb.doneAt, source: 'transition' });
    }
  }
  for (const pb of timeline.customTrace?.productionBatches ?? []) {
    out.push({
      unitId: pb.unitId,
      buildingId: pb.buildingId,
      startedAt: pb.startedAt,
      doneAt: pb.doneAt,
      source: pb.source === 'steady' ? 'steady' : 'order_step',
    });
  }
  return out;
}

function findSeriesSampleAt(samples: readonly TimelineSeriesSample[], t: number): TimelineSeriesSample | null {
  const n = samples.length;
  if (n === 0) return null;
  if (!Number.isFinite(t) || t <= samples[0]!.atSec) return samples[0]!;
  if (t >= samples[n - 1]!.atSec) return samples[n - 1]!;
  let lo = 0;
  let hi = n - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (samples[mid]!.atSec <= t + EPS) lo = mid;
    else hi = mid - 1;
  }
  return samples[lo]!;
}

function rawTimelineEndSec(timeline: BuildTimeline): number {
  let maxT = 0;
  const bump = (v: number | null | undefined) => {
    if (typeof v === 'number' && Number.isFinite(v) && v > maxT) maxT = v;
  };
  bump(timeline.macroTrace?.horizonSec);
  const macroSamples = timeline.macroTrace?.samples;
  if (macroSamples?.length) bump(macroSamples[macroSamples.length - 1]!.atSec);
  bump(timeline.customTrace?.observationEndAt);
  for (const st of timeline.steps) bump(st.doneAt);
  for (const au of timeline.ageUps) {
    bump(au.clickAt);
    bump(au.reachAt);
  }
  for (const b of timeline.combatTrace?.armyBatches ?? []) {
    bump(b.startedAt);
    bump(b.doneAt);
  }
  for (const v of timeline.villagerEvents ?? []) bump(v.to);
  for (const bd of timeline.buildingsDone) bump(bd.at);
  return r1(Math.max(0, maxT));
}

/** 唯一有效可读终点 E：优先采用 timelineSeries.endSec，存在观察终点 horizonSec 时严格取二者较小者。 */
export function effectiveTimelineEndSec(timeline: BuildTimeline): number {
  const rawEnd =
    timeline.timelineSeries && Number.isFinite(timeline.timelineSeries.endSec)
      ? timeline.timelineSeries.endSec
      : rawTimelineEndSec(timeline);
  const horizonSec = timeline.macroTrace?.horizonSec;
  if (typeof horizonSec === 'number' && Number.isFinite(horizonSec) && horizonSec >= 0) {
    return r1(Math.max(0, Math.min(rawEnd, horizonSec)));
  }
  return r1(Math.max(0, rawEnd));
}

/** 推导任意 BuildTimeline 的合法结束时刻（统一委托至 effectiveTimelineEndSec）。 */
export function timelineEndSec(timeline: BuildTimeline): number {
  return effectiveTimelineEndSec(timeline);
}

function resolveUpgradedUnitId(rawUnitId: number, doneUpgrades: ReadonlySet<number>, childrenByFrom: ReadonlyMap<number, number[]>): number {
  let cur = rawUnitId;
  const visited = new Set<number>([cur]);
  for (;;) {
    const children = childrenByFrom.get(cur);
    if (!children?.length) break;
    let next: number | undefined;
    for (let i = 0; i < children.length; i++) {
      const candidate = children[i]!;
      if (doneUpgrades.has(candidate) && !visited.has(candidate)) {
        next = candidate;
        break;
      }
    }
    if (next === undefined) break;
    visited.add(next);
    cur = next;
  }
  return cur;
}

function inferStartVillagers(timeline: BuildTimeline): number {
  if (timeline.macroTrace?.samples.length) return timeline.macroTrace.samples[0]!.startVillagers;
  if (typeof timeline.combatTrace?.startVillagers === 'number') return timeline.combatTrace.startVillagers;
  if (timeline.civ === 'Chinese') return 6;
  if (timeline.civ === 'Mayans') return 4;
  return 3;
}

/** 从任意 BuildTimeline（经典预置 / 常规自定义 / 多 TC 纵深）提取时刻 atSec 的冻结快照。 */
export function extractSandboxSnapshotAt(timeline: BuildTimeline, atSec: number, options?: ExtractSnapshotOptions): SandboxTimeSnapshot {
  const endSec = effectiveTimelineEndSec(timeline);
  const capSec =
    options?.maxSec !== undefined && Number.isFinite(options.maxSec)
      ? r1(Math.min(endSec, Math.max(0, options.maxSec)))
      : endSec;
  let t: number;
  let clamped = false;
  if (!Number.isFinite(atSec)) {
    t = capSec;
    clamped = true;
  } else if (atSec < 0) {
    t = 0;
    clamped = true;
  } else if (atSec > capSec + EPS) {
    t = capSec;
    clamped = true;
  } else {
    t = r1(Math.min(capSec, Math.max(0, atSec)));
  }

  const civ = options?.civ?.trim() || timeline.civ;
  const buildId = options?.buildId ?? timeline.buildId;

  let reachedAge: 1 | 2 | 3 | 4 = 1;
  for (const au of timeline.ageUps) {
    if (au.reachAt > 0 && au.reachAt <= t + EPS) {
      const num: 2 | 3 | 4 = au.age === 'feudal' ? 2 : au.age === 'castle' ? 3 : 4;
      if (num > reachedAge) reachedAge = num;
    }
  }

  let activeTcCount = timeline.combatTrace?.startTcCount ?? 1;
  for (const bd of timeline.buildingsDone) {
    if (bd.building === 109 && bd.at <= t + EPS) activeTcCount++;
  }

  const macroSample = timeline.macroTrace?.samples.length ? findMacroSampleAt(timeline.macroTrace.samples, t) : null;
  let stepAtT = timeline.steps[0];
  for (let i = 0; i < timeline.steps.length; i++) {
    const st = timeline.steps[i]!;
    if (st.startAt <= t + EPS) stepAtT = st;
  }

  let villagers: SandboxSnapshotVillagers;
  if (macroSample) {
    villagers = {
      alive: macroSample.aliveVillagers,
      start: macroSample.startVillagers,
      paid: macroSample.paidVillagers,
      bonus: macroSample.bonusVillagers,
      byTask: { ...macroSample.byTask },
      byTaskExact: true,
    };
  } else {
    const start = inferStartVillagers(timeline);
    let paid = 0;
    for (const ev of timeline.villagerEvents ?? []) {
      if (ev.to <= t + EPS) paid++;
    }
    let bonus = 0;
    for (const bev of timeline.bonusVillagerEvents ?? []) {
      if (bev.at <= t + EPS) bonus += bev.count;
    }
    const fallbackByTask = stepAtT?.villagers ? { ...stepAtT.villagers } : { food: 0, wood: 0, gold: 0, stone: 0, build: 0, idle: start + paid + bonus };
    villagers = {
      alive: start + paid + bonus,
      start,
      paid,
      bonus,
      byTask: fallbackByTask,
      byTaskExact: false,
    };
  }

  const doneUpgrades = new Set<number>();
  for (const up of timeline.combatTrace?.unitUpgrades ?? []) {
    if (up.doneAt <= t + EPS) doneUpgrades.add(up.toUnitId);
  }
  for (const freeUpId of options?.lookup?.freeCivUnitUpgradesAtAge?.(civ, reachedAge) ?? []) {
    doneUpgrades.add(freeUpId);
  }

  const childrenByFrom = new Map<number, number[]>();
  if (options?.lookup?.unitFromMap) {
    for (const [toStr, fromId] of Object.entries(options.lookup.unitFromMap)) {
      const toId = Number(toStr);
      const list = childrenByFrom.get(fromId) ?? [];
      list.push(toId);
      childrenByFrom.set(fromId, list);
    }
    for (const list of childrenByFrom.values()) list.sort((a, b) => a - b);
  }

  const batches = timeline.combatTrace ? timeline.combatTrace.armyBatches : fallbackBatchesFromCustomTrace(timeline);
  const armyMap = new Map<number, { count: number; bySource: Partial<Record<SandboxArmySource, number>> }>();
  const trainingMap = new Map<number, number>();
  let firstCombatUnitAt: number | null = null;

  for (let i = 0; i < batches.length; i++) {
    const b = batches[i]!;
    if (isExcludedCombatUnit(b.unitId)) continue;
    if (b.doneAt !== null && b.doneAt <= capSec + EPS && (firstCombatUnitAt === null || b.doneAt < firstCombatUnitAt)) {
      firstCombatUnitAt = r1(b.doneAt);
    }
    if (b.doneAt !== null && b.doneAt <= t + EPS) {
      const uid = resolveUpgradedUnitId(b.unitId, doneUpgrades, childrenByFrom);
      if (isExcludedCombatUnit(uid)) continue;
      let entry = armyMap.get(uid);
      if (!entry) {
        entry = { count: 0, bySource: {} };
        armyMap.set(uid, entry);
      }
      entry.count++;
      entry.bySource[b.source] = (entry.bySource[b.source] ?? 0) + 1;
    } else if (b.startedAt <= t + EPS && (b.doneAt === null || b.doneAt > t + EPS)) {
      const uid = resolveUpgradedUnitId(b.unitId, doneUpgrades, childrenByFrom);
      if (isExcludedCombatUnit(uid)) continue;
      trainingMap.set(uid, (trainingMap.get(uid) ?? 0) + 1);
    }
  }

  const army: SandboxSnapshotArmyRow[] = [...armyMap.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([unitId, entry]) => ({
      unitId,
      count: entry.count,
      source: entry.bySource.steady ? 'steady' : entry.bySource.transition ? 'transition' : 'order_step',
      bySource: entry.bySource,
    }));

  const inTrainingArmy: SandboxSnapshotInTrainingRow[] = [...trainingMap.entries()].sort((a, b) => a[0] - b[0]).map(([unitId, count]) => ({ unitId, count }));

  const explicitTechs = new Set<number>();
  for (const [k, doneAt] of Object.entries(timeline.combatTrace?.techDoneAt ?? {})) {
    if (doneAt <= t + EPS) explicitTechs.add(Number(k));
  }
  for (const [k, doneAt] of Object.entries(timeline.customTrace?.techDoneAt ?? {})) {
    if (doneAt <= t + EPS) explicitTechs.add(Number(k));
  }
  const allTechs = new Set<number>(explicitTechs);
  for (const freeId of options?.lookup?.freeCivTechIdsAtAge?.(civ, reachedAge, explicitTechs) ?? []) {
    allTechs.add(freeId);
  }
  const completedTechIds = [...allTechs].filter((id) => Number.isInteger(id)).sort((a, b) => a - b);

  const seriesSample = timeline.timelineSeries?.samples.length ? findSeriesSampleAt(timeline.timelineSeries.samples, t) : null;
  const marketNetFallback = zeroStock();
  if (!macroSample) {
    const cfList = timeline.observationTrace?.cashflowEvents ?? timeline.cashflowEvents;
    if (cfList) {
      for (let i = 0; i < cfList.length; i++) {
        const ev = cfList[i]!;
        if (ev.atSec > t + EPS) break;
        if (ev.kind === 'market_trade') {
          marketNetFallback.food += ev.delta.food;
          marketNetFallback.wood += ev.delta.wood;
          marketNetFallback.gold += ev.delta.gold;
          marketNetFallback.stone += ev.delta.stone;
        }
      }
    }
  }
  const economy: SandboxSnapshotEconomy = macroSample
    ? {
        stock: { ...macroSample.stock },
        cumulativeGathered: { ...macroSample.cumulativeGathered },
        spentEco: { ...macroSample.spentEco },
        spentMilitary: { ...macroSample.spentMilitary },
        marketNet: { ...macroSample.marketNet },
        hasMacroLedger: true,
      }
    : {
        stock: seriesSample ? { ...seriesSample.stock } : stepAtT ? { ...stepAtT.stock } : zeroStock(),
        cumulativeGathered: seriesSample ? { ...seriesSample.cumulativeGathered } : zeroStock(),
        spentEco: zeroStock(),
        spentMilitary: zeroStock(),
        marketNet: marketNetFallback,
        hasMacroLedger: false,
      };

  return {
    atSec: t,
    requestedSec: atSec,
    clamped,
    timelineEndSec: capSec,
    civ,
    buildId,
    reachedAge,
    villagers,
    activeTcCount,
    startingScoutIncluded: false,
    startingScoutCount: timeline.combatTrace?.startScouts ?? 1,
    army,
    inTrainingArmy,
    completedTechIds,
    economy,
    firstCombatUnitAt,
  };
}
