/** Rule 4 冻结契约核心实现：SandboxTimeSnapshot、timelineEndSec 与 extractSandboxSnapshotAt（零 React / CORE / ECO）。 */
import type { BuildTimeline, CombatArmyBatch, MacroLedgerSample, Res, Stock } from './buildSim';
import type { TimelineSeriesSample } from './buildSimTimelineSeries';

const EPS = 1e-6;
const r1 = (x: number) => Math.round(x * 10) / 10;
const zeroStock = (): Stock => ({ food: 0, wood: 0, gold: 0, stone: 0 });

export const VILLAGER_FORM_UNIT_IDS: ReadonlySet<number> = new Set([83, 293, 56, 57, 118, 120, 122, 123, 124, 212, 214, 216, 218, 220, 259, 354, 579, 581, 590, 592]);
export const NON_COMBAT_ECO_UNIT_IDS: ReadonlySet<number> = new Set([13, 17, 128, 545]);

export type SandboxArmySource = 'transition' | 'steady' | 'order_step';
export interface SandboxSnapshotArmyRow {
  readonly unitId: number; readonly count: number; readonly source: SandboxArmySource;
  readonly bySource: Readonly<Partial<Record<SandboxArmySource, number>>>;
}
export interface SandboxSnapshotInTrainingRow { readonly unitId: number; readonly count: number; }
export interface SandboxSnapshotVillagers {
  readonly alive: number; readonly start: number; readonly paid: number; readonly bonus: number;
  readonly byTask: Readonly<Record<Res | 'build' | 'idle', number>>; readonly byTaskExact: boolean;
}
export interface SandboxSnapshotEconomy {
  readonly stock: Readonly<Stock>; readonly cumulativeGathered: Readonly<Stock>; readonly spentEco: Readonly<Stock>;
  readonly spentMilitary: Readonly<Stock>; readonly marketNet: Readonly<Stock>; readonly hasMacroLedger: boolean;
}
export interface SandboxTimeSnapshot {
  readonly atSec: number; readonly requestedSec: number; readonly clamped: boolean; readonly timelineEndSec: number;
  readonly civ: string; readonly buildId: string; readonly reachedAge: 1 | 2 | 3 | 4;
  readonly villagers: SandboxSnapshotVillagers; readonly activeTcCount: number; readonly startingScoutIncluded: false;
  readonly startingScoutCount: number; readonly army: readonly SandboxSnapshotArmyRow[];
  readonly inTrainingArmy: readonly SandboxSnapshotInTrainingRow[]; readonly completedTechIds: readonly number[];
  readonly economy: SandboxSnapshotEconomy; readonly firstCombatUnitAt: number | null;
}
export interface SandboxSnapshotLookup {
  readonly unitFromMap?: Readonly<Record<number, number>>;
  readonly freeCivTechIdsAtAge?: (civ: string, reachedAge: 1 | 2 | 3 | 4, explicitDoneTechIds: ReadonlySet<number>) => readonly number[];
  readonly freeCivUnitUpgradesAtAge?: (civ: string, reachedAge: 1 | 2 | 3 | 4) => readonly number[];
}
export interface ExtractSnapshotOptions { readonly lookup?: SandboxSnapshotLookup; readonly civ?: string; readonly buildId?: string; readonly maxSec?: number; }

export const total4Stock = (s: Readonly<Stock>): number => s.food + s.wood + s.gold + s.stone;
export const netEcoSurplusOf = (s: Pick<MacroLedgerSample, 'cumulativeGathered' | 'spentEco'>): number => total4Stock(s.cumulativeGathered) - total4Stock(s.spentEco);
export const symmetricRound = (x: number): number => (!Number.isFinite(x) || Math.abs(x) <= 1e-12 ? 0 : x < 0 ? -Math.round(-x) : Math.round(x));
const isExcludedCombatUnit = (id: number) => VILLAGER_FORM_UNIT_IDS.has(id) || NON_COMBAT_ECO_UNIT_IDS.has(id);

export function findMacroSampleAt(samples: readonly MacroLedgerSample[], t: number): MacroLedgerSample | null {
  if (!samples.length) return null;
  let lo = 0, hi = samples.length - 1, best = 0;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    if (samples[mid]!.atSec <= t + EPS) { best = mid; lo = mid + 1; } else hi = mid - 1;
  }
  return samples[best] ?? null;
}

function fallbackBatchesFromCustomTrace(timeline: BuildTimeline): readonly CombatArmyBatch[] {
  const out: CombatArmyBatch[] = [];
  for (const tb of timeline.customTrace?.transitionBatches ?? []) {
    if (tb.startedAt !== null) out.push({ unitId: tb.unitId, buildingId: tb.buildingId, startedAt: tb.startedAt, doneAt: tb.doneAt, source: 'transition' });
  }
  for (const pb of timeline.customTrace?.productionBatches ?? []) {
    out.push({ unitId: pb.unitId, buildingId: pb.buildingId, startedAt: pb.startedAt, doneAt: pb.doneAt, source: pb.source === 'steady' ? 'steady' : 'order_step' });
  }
  return out;
}

function findSeriesSampleAt(samples: readonly TimelineSeriesSample[], t: number): TimelineSeriesSample | null {
  const n = samples.length;
  if (!n) return null;
  if (!Number.isFinite(t) || t <= samples[0]!.atSec) return samples[0]!;
  if (t >= samples[n - 1]!.atSec) return samples[n - 1]!;
  let lo = 0, hi = n - 1;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (samples[mid]!.atSec <= t + EPS) lo = mid; else hi = mid - 1; }
  return samples[lo]!;
}

function rawTimelineEndSec(timeline: BuildTimeline): number {
  let maxT = 0;
  const bump = (v: number | null | undefined) => { if (typeof v === 'number' && Number.isFinite(v) && v > maxT) maxT = v; };
  bump(timeline.macroTrace?.horizonSec);
  const macroSamples = timeline.macroTrace?.samples;
  if (macroSamples?.length) bump(macroSamples.at(-1)!.atSec);
  bump(timeline.customTrace?.observationEndAt);
  for (const st of timeline.steps) bump(st.doneAt);
  for (const au of timeline.ageUps) { bump(au.clickAt); bump(au.reachAt); }
  for (const b of timeline.combatTrace?.armyBatches ?? []) { bump(b.startedAt); bump(b.doneAt); }
  for (const v of timeline.villagerEvents ?? []) bump(v.to);
  for (const bd of timeline.buildingsDone) bump(bd.at);
  return r1(Math.max(0, maxT));
}

export function effectiveTimelineEndSec(timeline: BuildTimeline): number {
  const rawEnd = timeline.timelineSeries && Number.isFinite(timeline.timelineSeries.endSec) ? timeline.timelineSeries.endSec : rawTimelineEndSec(timeline);
  const horizonSec = timeline.macroTrace?.horizonSec;
  return typeof horizonSec === 'number' && Number.isFinite(horizonSec) && horizonSec >= 0 ? r1(Math.max(0, Math.min(rawEnd, horizonSec))) : r1(Math.max(0, rawEnd));
}

export const timelineEndSec = (timeline: BuildTimeline): number => effectiveTimelineEndSec(timeline);

function resolveUpgradedUnitId(rawUnitId: number, doneUpgrades: ReadonlySet<number>, childrenByFrom: ReadonlyMap<number, number[]>): number {
  let cur = rawUnitId;
  const visited = new Set<number>([cur]);
  for (;;) {
    const next = childrenByFrom.get(cur)?.find((c) => doneUpgrades.has(c) && !visited.has(c));
    if (next === undefined) break;
    visited.add(next); cur = next;
  }
  return cur;
}

const inferStartVillagers = (tl: BuildTimeline): number =>
  tl.macroTrace?.samples.length ? tl.macroTrace.samples[0]!.startVillagers
    : typeof tl.combatTrace?.startVillagers === 'number' ? tl.combatTrace.startVillagers
      : tl.civ === 'Chinese' ? 6 : tl.civ === 'Mayans' ? 4 : 3;

export function extractSandboxSnapshotAt(timeline: BuildTimeline, atSec: number, options?: ExtractSnapshotOptions): SandboxTimeSnapshot {
  const endSec = effectiveTimelineEndSec(timeline);
  const capSec = options?.maxSec !== undefined && Number.isFinite(options.maxSec) ? r1(Math.min(endSec, Math.max(0, options.maxSec))) : endSec;
  let t: number, clamped = false;
  if (!Number.isFinite(atSec)) { t = capSec; clamped = true; }
  else if (atSec < 0) { t = 0; clamped = true; }
  else if (atSec > capSec + EPS) { t = capSec; clamped = true; }
  else t = r1(Math.min(capSec, Math.max(0, atSec)));

  const civ = options?.civ?.trim() || timeline.civ;
  let reachedAge: 1 | 2 | 3 | 4 = 1;
  for (const au of timeline.ageUps) {
    if (au.reachAt > 0 && au.reachAt <= t + EPS) {
      const num: 2 | 3 | 4 = au.age === 'feudal' ? 2 : au.age === 'castle' ? 3 : 4;
      if (num > reachedAge) reachedAge = num;
    }
  }
  let activeTcCount = timeline.combatTrace?.startTcCount ?? 1;
  for (const bd of timeline.buildingsDone) if (bd.building === 109 && bd.at <= t + EPS) activeTcCount++;

  const macroSample = timeline.macroTrace?.samples.length ? findMacroSampleAt(timeline.macroTrace.samples, t) : null;
  let stepAtT = timeline.steps[0];
  for (const st of timeline.steps) if (st.startAt <= t + EPS) stepAtT = st;

  let villagers: SandboxSnapshotVillagers;
  if (macroSample) {
    villagers = { alive: macroSample.aliveVillagers, start: macroSample.startVillagers, paid: macroSample.paidVillagers, bonus: macroSample.bonusVillagers, byTask: { ...macroSample.byTask }, byTaskExact: true };
  } else {
    const start = inferStartVillagers(timeline);
    let paid = 0, bonus = 0;
    for (const ev of timeline.villagerEvents ?? []) if (ev.to <= t + EPS) paid++;
    for (const bev of timeline.bonusVillagerEvents ?? []) if (bev.at <= t + EPS) bonus += bev.count;
    const alive = start + paid + bonus;
    villagers = { alive, start, paid, bonus, byTask: stepAtT?.villagers ? { ...stepAtT.villagers } : { food: 0, wood: 0, gold: 0, stone: 0, build: 0, idle: alive }, byTaskExact: false };
  }

  const doneUpgrades = new Set<number>();
  for (const up of timeline.combatTrace?.unitUpgrades ?? []) if (up.doneAt <= t + EPS) doneUpgrades.add(up.toUnitId);
  for (const freeUpId of options?.lookup?.freeCivUnitUpgradesAtAge?.(civ, reachedAge) ?? []) doneUpgrades.add(freeUpId);

  const childrenByFrom = new Map<number, number[]>();
  for (const [toStr, fromId] of Object.entries(options?.lookup?.unitFromMap ?? {})) {
    const list = childrenByFrom.get(fromId) ?? [];
    list.push(Number(toStr)); childrenByFrom.set(fromId, list);
  }
  for (const list of childrenByFrom.values()) list.sort((a, b) => a - b);

  const batches = timeline.combatTrace ? timeline.combatTrace.armyBatches : fallbackBatchesFromCustomTrace(timeline);
  const armyMap = new Map<number, { count: number; bySource: Partial<Record<SandboxArmySource, number>> }>();
  const trainingMap = new Map<number, number>();
  let firstCombatUnitAt: number | null = null;

  for (const b of batches) {
    if (isExcludedCombatUnit(b.unitId)) continue;
    if (b.doneAt !== null && b.doneAt <= capSec + EPS && (firstCombatUnitAt === null || b.doneAt < firstCombatUnitAt)) firstCombatUnitAt = r1(b.doneAt);
    if (b.doneAt !== null && b.doneAt <= t + EPS) {
      const uid = resolveUpgradedUnitId(b.unitId, doneUpgrades, childrenByFrom);
      if (isExcludedCombatUnit(uid)) continue;
      let entry = armyMap.get(uid);
      if (!entry) { entry = { count: 0, bySource: {} }; armyMap.set(uid, entry); }
      entry.count++; entry.bySource[b.source] = (entry.bySource[b.source] ?? 0) + 1;
    } else if (b.startedAt <= t + EPS && (b.doneAt === null || b.doneAt > t + EPS)) {
      const uid = resolveUpgradedUnitId(b.unitId, doneUpgrades, childrenByFrom);
      if (!isExcludedCombatUnit(uid)) trainingMap.set(uid, (trainingMap.get(uid) ?? 0) + 1);
    }
  }

  const army: SandboxSnapshotArmyRow[] = [...armyMap.entries()].sort((a, b) => a[0] - b[0]).map(([unitId, e]) => ({
    unitId, count: e.count, source: e.bySource.steady ? 'steady' : e.bySource.transition ? 'transition' : 'order_step', bySource: e.bySource,
  }));
  const inTrainingArmy: SandboxSnapshotInTrainingRow[] = [...trainingMap.entries()].sort((a, b) => a[0] - b[0]).map(([unitId, count]) => ({ unitId, count }));

  const explicitTechs = new Set<number>();
  for (const src of [timeline.combatTrace?.techDoneAt, timeline.customTrace?.techDoneAt]) {
    for (const [k, doneAt] of Object.entries(src ?? {})) if (doneAt <= t + EPS) explicitTechs.add(Number(k));
  }
  const allTechs = new Set<number>(explicitTechs);
  for (const freeId of options?.lookup?.freeCivTechIdsAtAge?.(civ, reachedAge, explicitTechs) ?? []) allTechs.add(freeId);
  const completedTechIds = [...allTechs].filter((id) => Number.isInteger(id)).sort((a, b) => a - b);

  const seriesSample = timeline.timelineSeries?.samples.length ? findSeriesSampleAt(timeline.timelineSeries.samples, t) : null;
  const marketNetFallback = zeroStock();
  if (!macroSample) {
    for (const ev of timeline.observationTrace?.cashflowEvents ?? timeline.cashflowEvents ?? []) {
      if (ev.atSec > t + EPS) break;
      if (ev.kind === 'market_trade') {
        marketNetFallback.food += ev.delta.food; marketNetFallback.wood += ev.delta.wood;
        marketNetFallback.gold += ev.delta.gold; marketNetFallback.stone += ev.delta.stone;
      }
    }
  }
  const economy: SandboxSnapshotEconomy = macroSample
    ? { stock: { ...macroSample.stock }, cumulativeGathered: { ...macroSample.cumulativeGathered }, spentEco: { ...macroSample.spentEco }, spentMilitary: { ...macroSample.spentMilitary }, marketNet: { ...macroSample.marketNet }, hasMacroLedger: true }
    : { stock: seriesSample ? { ...seriesSample.stock } : stepAtT ? { ...stepAtT.stock } : zeroStock(), cumulativeGathered: seriesSample ? { ...seriesSample.cumulativeGathered } : zeroStock(), spentEco: zeroStock(), spentMilitary: zeroStock(), marketNet: marketNetFallback, hasMacroLedger: false };

  return {
    atSec: t, requestedSec: atSec, clamped, timelineEndSec: capSec, civ, buildId: options?.buildId ?? timeline.buildId,
    reachedAge, villagers, activeTcCount, startingScoutIncluded: false, startingScoutCount: timeline.combatTrace?.startScouts ?? 1,
    army, inTrainingArmy, completedTechIds, economy, firstCombatUnitAt,
  };
}
