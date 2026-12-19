/** 沙盘导出至单位 PK 的时间线算子：可战首兵时刻、非纵深默认观察时刻与关键节点胶囊提取（零 React / CORE / ECO）。 */
import { civByEn, type Core } from '../data';
import { militaryTechAge } from './availabilityAge';
import type { BuildTimeline } from './buildSim';
import { applicableTrainingTechs } from './duelTrainingCost';
import { keepsScopedUnmodeledTech } from './duelUnmodeledEco';
import { CIV_TECH_EXTRAS } from './effects';
import { evaluateUnitCombatEligibility, filterExplicitMilitaryTechs, formatSandboxClock } from './sandboxDuelCore';
import type { SandboxDuelAge, TimelineKeyNode } from './sandboxDuelTypes';
import { effectiveTimelineEndSec, extractSandboxSnapshotAt, NON_COMBAT_ECO_UNIT_IDS, timelineEndSec, VILLAGER_FORM_UNIT_IDS, type SandboxSnapshotLookup } from './sandboxSnapshot';
import { civStatus, makeSimContext, simTechs, type SimContext } from './simulator';
import type { Trees, Unit } from './types';
import { unitAvailable } from './unitAvailability';

const EPS = 1e-6;
const r1 = (sec: number): number => Math.round(sec * 10) / 10;

function reachedAgeAt(timeline: BuildTimeline, atSec: number): SandboxDuelAge {
  let age: SandboxDuelAge = 1;
  for (const a of timeline.ageUps) {
    if (a.reachAt > 0 && a.reachAt <= atSec + EPS) {
      const n: SandboxDuelAge = a.age === 'imperial' ? 4 : a.age === 'castle' ? 3 : 2;
      if (n > age) age = n;
    }
  }
  return age;
}

const concreteCivOf = (rawCiv: string, trees: Trees): string | undefined =>
  rawCiv !== 'Generic' && civByEn(rawCiv) && trees.t[rawCiv] ? rawCiv : undefined;

function isGenericCombatRelevantTech(
  techId: number, units: readonly Unit[], simCtx: SimContext, core: Pick<Core, 'unitById' | 'techById'>, trees: Trees, reachedAge: SandboxDuelAge,
): boolean {
  const tech = core.techById[techId];
  if (!tech || tech.type === 'UniqueTech' || !units.length) return false;
  for (const u of units) {
    const probeCiv = u.civs.find((c) => Boolean(trees.t[c]) && unitAvailable({ core, trees }, c, u.id, reachedAge) && civStatus(trees, c)['t' + techId] === 1 && !CIV_TECH_EXTRAS[c]?.[tech.en]);
    if (!probeCiv || militaryTechAge(probeCiv, techId, tech.age) > reachedAge) continue;
    if (simTechs(simCtx, u, probeCiv).some((x) => x.t.id === techId && (x.ef !== null || keepsScopedUnmodeledTech(x.t, probeCiv, u.id, u.chargeType ?? 0, u.cls)))) return true;
    if (applicableTrainingTechs(simCtx, u, probeCiv, reachedAge).some((x) => x.tech.id === techId)) return true;
  }
  return false;
}

function resolveBatchUnitIdAt(baseUnitId: number, atSec: number, timeline: BuildTimeline, concreteCiv: string | undefined, lookup: SandboxSnapshotLookup | undefined): number {
  const fromMap = lookup?.unitFromMap;
  if (!fromMap) return baseUnitId;
  const completedUpgrades = new Set<number>();
  for (const up of timeline.combatTrace?.unitUpgrades ?? []) if (Number.isFinite(up.doneAt) && up.doneAt <= atSec + EPS) completedUpgrades.add(up.toUnitId);
  if (concreteCiv && lookup.freeCivUnitUpgradesAtAge) {
    for (const uid of lookup.freeCivUnitUpgradesAtAge(concreteCiv, reachedAgeAt(timeline, atSec))) completedUpgrades.add(uid);
  }
  let cur = baseUnitId;
  for (let hop = 0; hop < 8; hop++) {
    let next: number | undefined;
    for (const toId of completedUpgrades) if (fromMap[toId] === cur) { next = toId; break; }
    if (next === undefined) break;
    cur = next;
  }
  return cur;
}

export function lastCombatBatchDoneAt(
  timeline: BuildTimeline,
  ctx: { readonly core: Pick<Core, 'unitById'>; readonly trees: Trees; readonly civ?: string; readonly lookup?: SandboxSnapshotLookup; readonly maxSec?: number },
): number | null {
  const baseEnd = effectiveTimelineEndSec(timeline);
  const limit = ctx.maxSec !== undefined && Number.isFinite(ctx.maxSec) ? r1(Math.min(baseEnd, Math.max(0, ctx.maxSec))) : baseEnd;
  const concreteCiv = concreteCivOf(ctx.civ?.trim() || timeline.civ, ctx.trees);
  if (!timeline.combatTrace) return null;
  let lastDoneAt: number | null = null;
  for (const batch of timeline.combatTrace.armyBatches) {
    if (batch.doneAt === null || !Number.isFinite(batch.doneAt) || batch.doneAt > limit + EPS) continue;
    if (VILLAGER_FORM_UNIT_IDS.has(batch.unitId) || NON_COMBAT_ECO_UNIT_IDS.has(batch.unitId)) continue;
    const effectiveUid = resolveBatchUnitIdAt(batch.unitId, batch.doneAt, timeline, concreteCiv, ctx.lookup);
    if (evaluateUnitCombatEligibility(ctx.core.unitById[effectiveUid], { core: ctx.core, trees: ctx.trees, civ: concreteCiv, reachedAge: reachedAgeAt(timeline, batch.doneAt) }).eligible) {
      lastDoneAt = lastDoneAt === null ? batch.doneAt : Math.max(lastDoneAt, batch.doneAt);
    }
  }
  return lastDoneAt !== null ? r1(lastDoneAt) : null;
}

export function findFirstCombatUnitTime(
  timeline: BuildTimeline,
  ctx: { readonly core: Pick<Core, 'unitById'>; readonly trees: Trees; readonly civ?: string; readonly lookup?: SandboxSnapshotLookup; readonly maxSec?: number },
): number | null {
  const baseEnd = effectiveTimelineEndSec(timeline);
  const limit = ctx.maxSec !== undefined && Number.isFinite(ctx.maxSec) ? r1(Math.min(baseEnd, Math.max(0, ctx.maxSec))) : baseEnd;
  const rawCiv = ctx.civ?.trim() || timeline.civ, concreteCiv = concreteCivOf(rawCiv, ctx.trees);
  const uniqueTimes = [
    ...new Set(
      (timeline.combatTrace?.armyBatches ?? [])
        .filter((b) => b.doneAt !== null && Number.isFinite(b.doneAt) && b.doneAt <= limit + EPS && !VILLAGER_FORM_UNIT_IDS.has(b.unitId) && !NON_COMBAT_ECO_UNIT_IDS.has(b.unitId))
        .map((b) => r1(b.doneAt!)),
    ),
  ].sort((a, b) => a - b);
  for (const atSec of uniqueTimes) {
    const snap = extractSandboxSnapshotAt(timeline, atSec, { lookup: ctx.lookup, civ: rawCiv, maxSec: limit });
    if (snap.army.some((row) => evaluateUnitCombatEligibility(ctx.core.unitById[row.unitId], { core: ctx.core, trees: ctx.trees, civ: concreteCiv, reachedAge: snap.reachedAge }).eligible)) {
      return atSec;
    }
  }
  return null;
}

export function findDefaultSnapshotSec(
  timeline: BuildTimeline,
  ctx: { readonly core: Pick<Core, 'unitById' | 'techs' | 'techById'>; readonly trees: Trees; readonly civ?: string; readonly lookup?: SandboxSnapshotLookup },
): number {
  const endSec = timelineEndSec(timeline);
  if (timeline.macroTrace && Number.isFinite(timeline.macroTrace.horizonSec)) return Math.min(endSec, Math.max(0, r1(timeline.macroTrace.horizonSec)));
  const rawCiv = ctx.civ?.trim() || timeline.civ, concreteCiv = concreteCivOf(rawCiv, ctx.trees), trace = timeline.combatTrace;
  const lastCombatDoneAt = trace ? lastCombatBatchDoneAt(timeline, ctx) : null;
  if (!trace || lastCombatDoneAt === null) return endSec;

  let candidateSec = lastCombatDoneAt;
  const endSnap = extractSandboxSnapshotAt(timeline, endSec, { lookup: ctx.lookup, civ: rawCiv });
  const endArmyIds = new Set(endSnap.army.map((r) => r.unitId));

  for (const up of trace.unitUpgrades) {
    if (!Number.isFinite(up.doneAt) || up.doneAt <= candidateSec + EPS || up.doneAt > endSec + EPS) continue;
    if (!evaluateUnitCombatEligibility(ctx.core.unitById[up.toUnitId], { core: ctx.core, trees: ctx.trees, civ: concreteCiv, reachedAge: reachedAgeAt(timeline, up.doneAt) }).eligible) continue;
    if (endArmyIds.has(up.toUnitId) || extractSandboxSnapshotAt(timeline, up.doneAt, { lookup: ctx.lookup, civ: rawCiv }).army.some((r) => r.unitId === up.toUnitId)) {
      candidateSec = Math.max(candidateSec, up.doneAt);
    }
  }

  const endFightableUnits = endSnap.army
    .map((r) => ctx.core.unitById[r.unitId])
    .filter((u): u is Unit => Boolean(u && evaluateUnitCombatEligibility(u, { core: ctx.core, trees: ctx.trees, civ: concreteCiv, reachedAge: endSnap.reachedAge }).eligible));
  if (endFightableUnits.length > 0) {
    const simCtx = makeSimContext(ctx.core.techs, ctx.trees);
    const relevantTechIds = concreteCiv
      ? new Set(filterExplicitMilitaryTechs({ simCtx, core: ctx.core, trees: ctx.trees, civ: concreteCiv, age: endSnap.reachedAge, keptUnits: endFightableUnits, completedTechIds: endSnap.completedTechIds }).techIds)
      : new Set(Object.keys(trace.techDoneAt).map(Number).filter((tid) => Number.isInteger(tid) && isGenericCombatRelevantTech(tid, endFightableUnits, simCtx, ctx.core, ctx.trees, endSnap.reachedAge)));
    for (const [tidStr, doneAt] of Object.entries(trace.techDoneAt)) {
      if (relevantTechIds.has(Number(tidStr)) && Number.isFinite(doneAt) && doneAt <= endSec + EPS && doneAt > candidateSec + EPS) candidateSec = doneAt;
    }
  }
  return Math.min(endSec, Math.max(0, r1(candidateSec)));
}

const NODE_PRIORITY: Readonly<Record<TimelineKeyNode['kind'], number>> = { upgrade: 5, combat_tech: 4, first_unit: 3, last_unit: 2, horizon: 1, macro_window: 0 };

export function extractTimelineKeyNodes(params: {
  readonly timelineA: BuildTimeline; readonly timelineB?: BuildTimeline | null;
  readonly core: Pick<Core, 'unitById' | 'techs' | 'techById'>; readonly trees: Trees;
  readonly civA?: string; readonly civB?: string; readonly lookup?: SandboxSnapshotLookup; readonly maxSec?: number;
}): TimelineKeyNode[] {
  const { timelineA, timelineB, core, trees, civA, civB, lookup } = params;
  const limit = params.maxSec !== undefined && Number.isFinite(params.maxSec) ? r1(Math.max(0, params.maxSec)) : Math.max(timelineEndSec(timelineA), timelineB ? timelineEndSec(timelineB) : 0);
  const bySec = new Map<number, TimelineKeyNode>();
  const addNode = (atSec: number, labelZh: string, kind: TimelineKeyNode['kind'], id: string) => {
    if (!Number.isFinite(atSec) || atSec < 0 || atSec > limit + EPS) return;
    const sec = Math.min(limit, r1(atSec)), existing = bySec.get(sec);
    if (!existing || NODE_PRIORITY[kind] > NODE_PRIORITY[existing.kind]) bySec.set(sec, { id, atSec: sec, labelZh, kind });
  };

  if (timelineA.macroTrace || timelineB?.macroTrace) {
    for (const w of [960, 1200, 1500]) if (w <= limit + EPS) addNode(w, formatSandboxClock(w), 'macro_window', `macro-${w}`);
    const hA = timelineA.macroTrace?.horizonSec, hB = timelineB?.macroTrace?.horizonSec;
    if (hA && hB) addNode(Math.min(hA, hB), '观察终点', 'horizon', 'horizon-common');
    else if (hA) addNode(hA, '观察终点', 'horizon', 'horizon-a');
    else if (hB) addNode(hB, '观察终点', 'horizon', 'horizon-b');
  }
  const collectSide = (tl: BuildTimeline, civ: string | undefined, prefix: string, tag: string) => {
    const firstAt = findFirstCombatUnitTime(tl, { core, trees, civ, lookup, maxSec: limit });
    if (firstAt !== null) addNode(firstAt, `${prefix}首兵`, 'first_unit', `${tag}-first`);
    for (const up of tl.combatTrace?.unitUpgrades ?? []) addNode(up.doneAt, `${prefix}升级${core.unitById[up.toUnitId]?.zh ?? `单位 ${up.toUnitId}`}`, 'upgrade', `${tag}-up-${up.toUnitId}`);
    const lastAt = lastCombatBatchDoneAt(tl, { core, trees, civ, lookup, maxSec: limit });
    if (lastAt !== null) addNode(lastAt, `${prefix}末兵`, 'last_unit', `${tag}-last`);
    if (!tl.macroTrace && lastAt !== null) {
      const defAt = findDefaultSnapshotSec(tl, { core, trees, civ, lookup });
      if (defAt > lastAt + EPS && defAt <= limit + EPS) addNode(defAt, `${prefix}军科就绪`, 'combat_tech', `${tag}-tech`);
    }
  };
  collectSide(timelineA, civA, timelineB ? 'A ' : '', 'a');
  if (timelineB) collectSide(timelineB, civB, 'B ', 'b');
  return [...bySec.values()].sort((a, b) => a.atSec - b.atSec);
}
