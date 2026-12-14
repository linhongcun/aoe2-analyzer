/**
 * 沙盘导出至单位 PK 的时间线算子：可战首兵时刻、非纵深默认观察时刻与关键节点胶囊提取（issue 1959）。
 * 纯函数，零 React、零 features/、零静态 CORE / eco.ts 依赖。
 */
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

/**
 * 通用文明（Generic）下判定某项已完成科技是否对给定可战兵种具备战斗/训练价意义。
 * 100% 复用 simTechs + applicableTrainingTechs（零硬编码 ID），排除独特科技与纯文明特例 CIV_TECH_EXTRAS。
 */
function isGenericCombatRelevantTech(
  techId: number,
  units: readonly Unit[],
  simCtx: SimContext,
  core: Pick<Core, 'unitById' | 'techById'>,
  trees: Trees,
  reachedAge: SandboxDuelAge,
): boolean {
  const tech = core.techById[techId];
  if (!tech || tech.type === 'UniqueTech' || units.length === 0) return false;
  for (const u of units) {
    const probeCiv = u.civs.find(
      (c) =>
        Boolean(trees.t[c]) && unitAvailable({ core, trees }, c, u.id, reachedAge) && civStatus(trees, c)['t' + techId] === 1 && !CIV_TECH_EXTRAS[c]?.[tech.en],
    );
    if (!probeCiv) continue;
    if (militaryTechAge(probeCiv, techId, tech.age) > reachedAge) continue;
    if (
      simTechs(simCtx, u, probeCiv).some((x) => x.t.id === techId && (x.ef !== null || keepsScopedUnmodeledTech(x.t, probeCiv, u.id, u.chargeType ?? 0, u.cls)))
    ) {
      return true;
    }
    if (applicableTrainingTechs(simCtx, u, probeCiv, reachedAge).some((x) => x.tech.id === techId)) {
      return true;
    }
  }
  return false;
}

function resolveBatchUnitIdAt(
  baseUnitId: number,
  atSec: number,
  timeline: BuildTimeline,
  concreteCiv: string | undefined,
  lookup: SandboxSnapshotLookup | undefined,
): number {
  const fromMap = lookup?.unitFromMap;
  if (!fromMap) return baseUnitId;
  const completedUpgrades = new Set<number>();
  for (const up of timeline.combatTrace?.unitUpgrades ?? []) {
    if (Number.isFinite(up.doneAt) && up.doneAt <= atSec + EPS) completedUpgrades.add(up.toUnitId);
  }
  if (concreteCiv && lookup.freeCivUnitUpgradesAtAge) {
    const age = reachedAgeAt(timeline, atSec);
    for (const uid of lookup.freeCivUnitUpgradesAtAge(concreteCiv, age)) completedUpgrades.add(uid);
  }
  let cur = baseUnitId;
  for (let hop = 0; hop < 8; hop++) {
    let next: number | undefined;
    for (const toId of completedUpgrades) {
      if (fromMap[toId] === cur) {
        next = toId;
        break;
      }
    }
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
  const rawCiv = ctx.civ?.trim() || timeline.civ;
  const concreteCiv = rawCiv !== 'Generic' && civByEn(rawCiv) && ctx.trees.t[rawCiv] ? rawCiv : undefined;
  const trace = timeline.combatTrace;
  if (!trace) return null;

  let lastDoneAt: number | null = null;
  for (const batch of trace.armyBatches) {
    if (batch.doneAt === null || !Number.isFinite(batch.doneAt) || batch.doneAt > limit + EPS) continue;
    if (VILLAGER_FORM_UNIT_IDS.has(batch.unitId) || NON_COMBAT_ECO_UNIT_IDS.has(batch.unitId)) continue;
    const effectiveUid = resolveBatchUnitIdAt(batch.unitId, batch.doneAt, timeline, concreteCiv, ctx.lookup);
    const ageAtBatch = reachedAgeAt(timeline, batch.doneAt);
    const elig = evaluateUnitCombatEligibility(ctx.core.unitById[effectiveUid], {
      core: ctx.core,
      trees: ctx.trees,
      civ: concreteCiv,
      reachedAge: ageAtBatch,
    });
    if (elig.eligible) {
      lastDoneAt = lastDoneAt === null ? batch.doneAt : Math.max(lastDoneAt, batch.doneAt);
    }
  }
  return lastDoneAt !== null ? r1(lastDoneAt) : null;
}

/** 扫描时间线已完工批次，严格返回首个在 #/duel 中可战的单位完工时刻（跳过僧侣等不可战单位）。 */
export function findFirstCombatUnitTime(
  timeline: BuildTimeline,
  ctx: {
    readonly core: Pick<Core, 'unitById'>;
    readonly trees: Trees;
    readonly civ?: string;
    readonly lookup?: SandboxSnapshotLookup;
    readonly maxSec?: number;
  },
): number | null {
  const baseEnd = effectiveTimelineEndSec(timeline);
  const limit = ctx.maxSec !== undefined && Number.isFinite(ctx.maxSec) ? r1(Math.min(baseEnd, Math.max(0, ctx.maxSec))) : baseEnd;
  const rawCiv = ctx.civ?.trim() || timeline.civ;
  const concreteCiv = rawCiv !== 'Generic' && civByEn(rawCiv) && ctx.trees.t[rawCiv] ? rawCiv : undefined;
  const batches = timeline.combatTrace?.armyBatches ?? [];
  const uniqueTimes = [
    ...new Set(
      batches
        .filter(
          (b) =>
            b.doneAt !== null &&
            Number.isFinite(b.doneAt) &&
            b.doneAt <= limit + EPS &&
            !VILLAGER_FORM_UNIT_IDS.has(b.unitId) &&
            !NON_COMBAT_ECO_UNIT_IDS.has(b.unitId),
        )
        .map((b) => r1(b.doneAt!)),
    ),
  ].sort((a, b) => a - b);

  for (const atSec of uniqueTimes) {
    const snap = extractSandboxSnapshotAt(timeline, atSec, { lookup: ctx.lookup, civ: rawCiv, maxSec: limit });
    for (const row of snap.army) {
      const elig = evaluateUnitCombatEligibility(ctx.core.unitById[row.unitId], {
        core: ctx.core,
        trees: ctx.trees,
        civ: concreteCiv,
        reachedAge: snap.reachedAge,
      });
      if (elig.eligible) return atSec;
    }
  }
  return null;
}

/**
 * 推导非纵深默认观察时刻：存在可战兵时取 max(末兵成军刻, 关联升级刻, 末段适用军科刻)，纯经济/无可战兵安全回退 timelineEndSec。
 */
export function findDefaultSnapshotSec(
  timeline: BuildTimeline,
  ctx: {
    readonly core: Pick<Core, 'unitById' | 'techs' | 'techById'>;
    readonly trees: Trees;
    readonly civ?: string;
    readonly lookup?: SandboxSnapshotLookup;
  },
): number {
  const endSec = timelineEndSec(timeline);
  if (timeline.macroTrace && Number.isFinite(timeline.macroTrace.horizonSec)) {
    return Math.min(endSec, Math.max(0, r1(timeline.macroTrace.horizonSec)));
  }

  const rawCiv = ctx.civ?.trim() || timeline.civ;
  const concreteCiv = rawCiv !== 'Generic' && civByEn(rawCiv) && ctx.trees.t[rawCiv] ? rawCiv : undefined;
  const trace = timeline.combatTrace;
  if (!trace) return endSec;

  const lastCombatDoneAt = lastCombatBatchDoneAt(timeline, ctx);
  if (lastCombatDoneAt === null) return endSec;

  let candidateSec = lastCombatDoneAt;
  const endSnap = extractSandboxSnapshotAt(timeline, endSec, { lookup: ctx.lookup, civ: rawCiv });
  const endArmyIds = new Set(endSnap.army.map((row) => row.unitId));

  for (const up of trace.unitUpgrades) {
    if (!Number.isFinite(up.doneAt) || up.doneAt <= candidateSec + EPS || up.doneAt > endSec + EPS) continue;
    const ageAtUp = reachedAgeAt(timeline, up.doneAt);
    const elig = evaluateUnitCombatEligibility(ctx.core.unitById[up.toUnitId], {
      core: ctx.core,
      trees: ctx.trees,
      civ: concreteCiv,
      reachedAge: ageAtUp,
    });
    if (!elig.eligible) continue;
    const snapAtUp = extractSandboxSnapshotAt(timeline, up.doneAt, { lookup: ctx.lookup, civ: rawCiv });
    if (snapAtUp.army.some((row) => row.unitId === up.toUnitId) || endArmyIds.has(up.toUnitId)) {
      candidateSec = Math.max(candidateSec, up.doneAt);
    }
  }

  const endFightableUnits: Unit[] = [];
  for (const row of endSnap.army) {
    const u = ctx.core.unitById[row.unitId];
    if (
      u &&
      evaluateUnitCombatEligibility(u, {
        core: ctx.core,
        trees: ctx.trees,
        civ: concreteCiv,
        reachedAge: endSnap.reachedAge,
      }).eligible
    ) {
      endFightableUnits.push(u);
    }
  }

  if (endFightableUnits.length > 0) {
    const simCtx = makeSimContext(ctx.core.techs, ctx.trees);
    let relevantTechIds: ReadonlySet<number>;
    if (concreteCiv) {
      const filtered = filterExplicitMilitaryTechs({
        simCtx,
        core: ctx.core,
        trees: ctx.trees,
        civ: concreteCiv,
        age: endSnap.reachedAge,
        keptUnits: endFightableUnits,
        completedTechIds: endSnap.completedTechIds,
      });
      relevantTechIds = new Set(filtered.techIds);
    } else {
      const set = new Set<number>();
      for (const tidStr of Object.keys(trace.techDoneAt)) {
        const tid = Number(tidStr);
        if (Number.isInteger(tid) && isGenericCombatRelevantTech(tid, endFightableUnits, simCtx, ctx.core, ctx.trees, endSnap.reachedAge)) {
          set.add(tid);
        }
      }
      relevantTechIds = set;
    }

    for (const [tidStr, doneAt] of Object.entries(trace.techDoneAt)) {
      const tid = Number(tidStr);
      if (!relevantTechIds.has(tid) || !Number.isFinite(doneAt) || doneAt > endSec + EPS) continue;
      if (doneAt > candidateSec + EPS) candidateSec = doneAt;
    }
  }

  return Math.min(endSec, Math.max(0, r1(candidateSec)));
}

const NODE_PRIORITY: Readonly<Record<TimelineKeyNode['kind'], number>> = {
  upgrade: 5,
  combat_tech: 4,
  first_unit: 3,
  last_unit: 2,
  horizon: 1,
  macro_window: 0,
};

/** 提取供预览顶栏快捷切换的关键节点胶囊（宏观窗口、首兵刻、单位升级刻、末段军科刻、末兵刻）。 */
export function extractTimelineKeyNodes(params: {
  readonly timelineA: BuildTimeline;
  readonly timelineB?: BuildTimeline | null;
  readonly core: Pick<Core, 'unitById' | 'techs' | 'techById'>;
  readonly trees: Trees;
  readonly civA?: string;
  readonly civB?: string;
  readonly lookup?: SandboxSnapshotLookup;
  readonly maxSec?: number;
}): TimelineKeyNode[] {
  const { timelineA, timelineB, core, trees, civA, civB, lookup } = params;
  const limit =
    params.maxSec !== undefined && Number.isFinite(params.maxSec)
      ? r1(Math.max(0, params.maxSec))
      : Math.max(timelineEndSec(timelineA), timelineB ? timelineEndSec(timelineB) : 0);

  const bySec = new Map<number, TimelineKeyNode>();
  const addNode = (atSec: number, labelZh: string, kind: TimelineKeyNode['kind'], id: string) => {
    if (!Number.isFinite(atSec) || atSec < 0 || atSec > limit + EPS) return;
    const sec = Math.min(limit, r1(atSec));
    const existing = bySec.get(sec);
    if (!existing || NODE_PRIORITY[kind] > NODE_PRIORITY[existing.kind]) {
      bySec.set(sec, { id, atSec: sec, labelZh, kind });
    }
  };

  const hasMacro = Boolean(timelineA.macroTrace || timelineB?.macroTrace);
  if (hasMacro) {
    for (const w of [960, 1200, 1500]) {
      if (w <= limit + EPS) addNode(w, formatSandboxClock(w), 'macro_window', `macro-${w}`);
    }
    const hA = timelineA.macroTrace?.horizonSec;
    const hB = timelineB?.macroTrace?.horizonSec;
    if (hA && hB) addNode(Math.min(hA, hB), '观察终点', 'horizon', 'horizon-common');
    else if (hA) addNode(hA, '观察终点', 'horizon', 'horizon-a');
    else if (hB) addNode(hB, '观察终点', 'horizon', 'horizon-b');
  }

  const collectSide = (tl: BuildTimeline, civ: string | undefined, prefix: string, tag: string) => {
    const firstAt = findFirstCombatUnitTime(tl, { core, trees, civ, lookup, maxSec: limit });
    if (firstAt !== null) addNode(firstAt, `${prefix}首兵`, 'first_unit', `${tag}-first`);
    for (const up of tl.combatTrace?.unitUpgrades ?? []) {
      const zh = core.unitById[up.toUnitId]?.zh ?? `单位 ${up.toUnitId}`;
      addNode(up.doneAt, `${prefix}升级${zh}`, 'upgrade', `${tag}-up-${up.toUnitId}`);
    }
    const lastAt = lastCombatBatchDoneAt(tl, { core, trees, civ, lookup, maxSec: limit });
    if (lastAt !== null) addNode(lastAt, `${prefix}末兵`, 'last_unit', `${tag}-last`);
    if (!tl.macroTrace && lastAt !== null) {
      const defAt = findDefaultSnapshotSec(tl, { core, trees, civ, lookup });
      if (defAt > lastAt + EPS && defAt <= limit + EPS) addNode(defAt, `${prefix}军科就绪`, 'combat_tech', `${tag}-tech`);
    }
  };

  const isAb = Boolean(timelineB);
  collectSide(timelineA, civA, isAb ? 'A ' : '', 'a');
  if (timelineB) collectSide(timelineB, civB, 'B ', 'b');

  return [...bySec.values()].sort((a, b) => a.atSec - b.atSec);
}
