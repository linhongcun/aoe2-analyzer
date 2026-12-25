/**
 * 沙盘一期（issue 2387）营地实体归属、容量守恒状态机与骚扰次金隔离模块。
 * 纯领域实现，严格满足不变量：对任意建筑 b，Σ K_assigned(b, task) <= built(b)，且 1808 严禁归属 berries。
 */
import {
  BERRIES_MAX_EFFECTIVE_CAMPS,
  CAMP_TASK_TIE_ORDER,
  allowedCampTasksForBuilding,
  computeTaskTotalRatePerSec,
  type ActiveCampZone,
  type CampResourceTask,
  type CampTaskCounts,
  type ExpandableCampTask,
} from './buildSimCampSlots';
import { countEligibleFarmAnchorsFromEntities } from './buildSimFarmRings';
import {
  WOODLINE_DEGRADATION_CONFIG,
  buildWoodlineEndZoneSnapshots,
  canBuildingServeCampAssignment,
  computeWoodlineExtraTiles,
  type CampAssignmentTask,
  type WoodlineEndZoneSnapshot,
  type WoodlineZoneState,
} from './buildSimWoodline';

export type CampEntitySource =
  | 'step'
  | 'auto_camp'
  | 'secondary_camp'
  | 'starting_free'
  | 'auto_wood_refresh'
  | 'auto_farm_anchor';
export type CampEntityStatus = 'queued' | 'building' | 'active' | 'retired';

export interface CampEntity {
  readonly campId: number;
  readonly buildingId: number;
  readonly task: CampAssignmentTask | null;
  readonly source: CampEntitySource;
  readonly status: CampEntityStatus;
  readonly queuedAt: number;
  readonly paidAt: number | null;
  readonly doneAt: number | null;
  readonly stepIndex: number | null;
  readonly cashflowSeqs: readonly number[];
  readonly isSecondaryGold: boolean;
  readonly zoneIndex: number | null;
  readonly extraZoneTiles: number;
  readonly grossWoodExtracted: number;
  readonly retiredAt: number | null;
  readonly replacesCampId: number | null;
}

export interface UnboundCampBindingContext {
  readonly activeWorkersByTask: Readonly<Record<CampResourceTask, number>>;
  readonly physicsByTask: Readonly<Record<CampResourceTask, { readonly workRate: number; readonly carry: number; readonly speed: number }>>;
  readonly walkTiles: number;
  readonly siteDistances: Readonly<Record<CampResourceTask, number>>;
}

export interface RegisterCampConstructionInput {
  readonly constructionRef: object;
  readonly buildingId: number;
  readonly source: Exclude<CampEntitySource, 'starting_free'>;
  readonly explicitTask?: CampAssignmentTask | null;
  readonly queuedAt: number;
  readonly paidAt: number;
  readonly stepIndex: number | null;
  readonly cashflowSeqs: readonly number[];
  readonly isSecondaryGold?: boolean;
  readonly replacesCampId?: number | null;
}

export interface CampOwnershipSnapshot {
  readonly entities: readonly CampEntity[];
  readonly byConstr: readonly (readonly [number, number])[];
  readonly nextZoneIndexByTask: Readonly<Record<CampResourceTask, number>>;
  readonly nextCampId: number;
  readonly secondaryGoldIsolated: boolean;
  readonly unboundActiveCount: number;
  readonly woodZonePeakExtra: readonly (readonly [number, number])[];
  readonly woodZoneWasReset: readonly number[];
}

export interface CampOwnershipTracker {
  registerStartingFreeCamp(buildingId: number, explicitTask?: CampAssignmentTask | null): CampEntity;
  registerCampConstruction(input: RegisterCampConstructionInput): CampEntity;
  registerCampConstructionPhase2(input: RegisterCampConstructionInput): CampEntity;
  completeCampConstruction(constructionRef: object, doneAt: number, ctx?: UnboundCampBindingContext): CampEntity | null;
  completeCampConstructionPhase2(constructionRef: object, doneAt: number, ctx?: UnboundCampBindingContext): CampEntity | null;
  enterSecondaryGoldIsolation(): void;
  completeSecondaryGoldCamp(input: {
    readonly buildingId: number;
    readonly paidAt: number;
    readonly doneAt: number;
    readonly cashflowSeqs: readonly number[];
  }): CampEntity;
  bindUnboundActiveCamps(ctx: UnboundCampBindingContext): boolean;
  unboundActiveCampCount(): number;
  effectiveCampCount(task: CampResourceTask): number;
  buildingCampCount(task: ExpandableCampTask): number;
  activeZonesForTask(task: CampResourceTask): readonly ActiveCampZone[];
  effectiveCountsSnapshot(): CampTaskCounts;
  allCamps(): readonly CampEntity[];
  recordWoodZoneGrossExtraction(campId: number, grossWoodDelta: number): boolean;
  setZoneExtraTiles(campId: number, extraWoodlineTiles: number): void;
  retireCampForWoodlineRefresh(oldCampId: number, retiredAt: number): void;
  completeWoodlineRefresh(constructionRef: object, doneAt: number): { readonly newCamp: CampEntity; readonly retiredCampId: number } | null;
  resetWoodlineForMuleRelocate(campId: number): boolean;
  countEligibleFarmAnchors(built: ReadonlyMap<number, number>): number;
  woodlineZoneStates(relocating?: ReadonlyMap<number, { readonly startedAt: number; readonly until: number }>): readonly WoodlineZoneState[];
  woodlineEndZoneSnapshots(): readonly WoodlineEndZoneSnapshot[];
  verifyCapacityInvariant(built: ReadonlyMap<number, number>): boolean;
  snapshot(constructions: readonly object[]): CampOwnershipSnapshot;
  restore(s: CampOwnershipSnapshot, constructions: readonly object[]): void;
}

export type Phase2CampOwnershipExtension = CampOwnershipTracker;

interface MutableCampEntity {
  readonly campId: number;
  readonly buildingId: number;
  task: CampAssignmentTask | null;
  readonly source: CampEntitySource;
  status: CampEntityStatus;
  readonly queuedAt: number;
  readonly paidAt: number | null;
  doneAt: number | null;
  readonly stepIndex: number | null;
  readonly cashflowSeqs: readonly number[];
  readonly isSecondaryGold: boolean;
  zoneIndex: number | null;
  extraZoneTiles: number;
  grossWoodExtracted: number;
  retiredAt: number | null;
  replacesCampId: number | null;
}

const EPS = 1e-9;

function normalizeInitialTask(buildingId: number, explicitTask?: CampAssignmentTask | null): CampAssignmentTask | null {
  if (explicitTask && canBuildingServeCampAssignment(buildingId, explicitTask)) {
    return explicitTask;
  }
  const allowed = allowedCampTasksForBuilding(buildingId);
  return allowed.length === 1 ? allowed[0]! : null;
}

export function createCampOwnershipTracker(): CampOwnershipTracker {
  const entities: MutableCampEntity[] = [];
  const byConstruction = new WeakMap<object, MutableCampEntity>();
  const nextZoneIndexByTask: Record<CampResourceTask, number> = { wood: 0, gold: 0, stone: 0, berries: 0 };
  const woodZonePeakExtra = new Map<number, number>();
  const woodZoneWasReset = new Set<number>();
  const noteWoodPeak = (z: number | null, tiles: number) => {
    if (z !== null && tiles > (woodZonePeakExtra.get(z) ?? 0)) woodZonePeakExtra.set(z, tiles);
  };
  let nextCampId = 1;
  let secondaryGoldIsolated = false;
  let unboundActiveCount = 0;

  const isZoneEligible = (e: MutableCampEntity, task: CampResourceTask): boolean =>
    e.status === 'active' && e.task === task && (task !== 'gold' || !secondaryGoldIsolated || e.isSecondaryGold);

  const activeZonesForTask = (task: CampResourceTask): ActiveCampZone[] => {
    const out: ActiveCampZone[] = [];
    for (let i = 0; i < entities.length; i++) {
      const e = entities[i]!;
      if (!isZoneEligible(e, task) || e.zoneIndex === null) continue;
      out.push({
        campId: e.campId,
        buildingId: e.buildingId,
        task,
        zoneIndex: e.zoneIndex,
        extraZoneTiles: e.extraZoneTiles,
        isSecondaryGold: e.isSecondaryGold,
      });
    }
    out.sort((a, b) => a.zoneIndex - b.zoneIndex || a.campId - b.campId);
    return out;
  };

  const effectiveCampCount = (task: CampResourceTask): number => {
    let count = 0;
    for (let i = 0; i < entities.length; i++) {
      if (isZoneEligible(entities[i]!, task)) count++;
    }
    return task === 'berries' ? Math.min(count, BERRIES_MAX_EFFECTIVE_CAMPS) : count;
  };

  const assignTaskToActiveEntity = (e: MutableCampEntity, task: CampResourceTask): void => {
    if (e.task === null && e.status === 'active') {
      unboundActiveCount = Math.max(0, unboundActiveCount - 1);
    }
    e.task = task;
    e.zoneIndex = nextZoneIndexByTask[task]++;
  };

  const pickBestTaskForUnbound = (e: MutableCampEntity, ctx: UnboundCampBindingContext): CampResourceTask | null => {
    const allowed = allowedCampTasksForBuilding(e.buildingId);
    if (allowed.length === 0) return null;
    if (allowed.length === 1) return allowed[0]!;

    const berriesCapped = effectiveCampCount('berries') >= BERRIES_MAX_EFFECTIVE_CAMPS;
    const candidates: CampResourceTask[] = [];
    for (let i = 0; i < CAMP_TASK_TIE_ORDER.length; i++) {
      const task = CAMP_TASK_TIE_ORDER[i]!;
      if (!allowed.includes(task)) continue;
      if (task === 'berries' && berriesCapped) continue;
      if ((ctx.activeWorkersByTask[task] ?? 0) > 0) candidates.push(task);
    }
    if (candidates.length === 0) return null;

    // 第一优先级：补零门控（K = 0 -> 1）
    const zeroCandidates = candidates.filter((t) => effectiveCampCount(t) === 0);
    if (zeroCandidates.length > 0) {
      let bestTask = zeroCandidates[0]!;
      let bestGain = -Infinity;
      for (const task of zeroCandidates) {
        const n = ctx.activeWorkersByTask[task] ?? 0;
        const p = ctx.physicsByTask[task];
        const tcRate = computeTaskTotalRatePerSec({
          task,
          workerCount: n,
          effectiveCamps: 0,
          workRate: p.workRate,
          carry: p.carry,
          speed: p.speed,
          walkTiles: ctx.walkTiles,
          fallbackTcTiles: ctx.siteDistances[task],
        });
        const oneRate = computeTaskTotalRatePerSec({
          task,
          workerCount: n,
          effectiveCamps: 1,
          workRate: p.workRate,
          carry: p.carry,
          speed: p.speed,
          walkTiles: ctx.walkTiles,
          fallbackTcTiles: ctx.siteDistances[task],
        });
        const gain = oneRate - tcRate;
        if (gain > bestGain + EPS) {
          bestGain = gain;
          bestTask = task;
        }
      }
      return bestTask;
    }

    // 第二优先级：最大拥挤边际增益（K -> K+1，仅 > EPS 时立即绑定）
    let bestTask: CampResourceTask | null = null;
    let bestDelta = EPS;
    for (const task of candidates) {
      const k = effectiveCampCount(task);
      const n = ctx.activeWorkersByTask[task] ?? 0;
      const p = ctx.physicsByTask[task];
      const before = computeTaskTotalRatePerSec({
        task,
        workerCount: n,
        effectiveCamps: k,
        workRate: p.workRate,
        carry: p.carry,
        speed: p.speed,
        walkTiles: ctx.walkTiles,
        fallbackTcTiles: ctx.siteDistances[task],
      });
      const after = computeTaskTotalRatePerSec({
        task,
        workerCount: n,
        effectiveCamps: k + 1,
        workRate: p.workRate,
        carry: p.carry,
        speed: p.speed,
        walkTiles: ctx.walkTiles,
        fallbackTcTiles: ctx.siteDistances[task],
      });
      const delta = after - before;
      if (delta > bestDelta + EPS) {
        bestDelta = delta;
        bestTask = task;
      }
    }
    return bestTask;
  };

  const bindUnboundActiveCamps = (ctx: UnboundCampBindingContext): boolean => {
    if (unboundActiveCount <= 0) return false;
    let boundAny = false;
    for (let i = 0; i < entities.length; i++) {
      const e = entities[i]!;
      if (e.status !== 'active' || e.task !== null) continue;
      const chosen = pickBestTaskForUnbound(e, ctx);
      if (chosen !== null) {
        assignTaskToActiveEntity(e, chosen);
        boundAny = true;
      }
    }
    return boundAny;
  };

  const findById = (campId: number): MutableCampEntity | undefined => entities.find((e) => e.campId === campId);

  const registerCampConstructionImpl = (input: RegisterCampConstructionInput): CampEntity => {
    const task = normalizeInitialTask(input.buildingId, input.explicitTask);
    const rec: MutableCampEntity = {
      campId: nextCampId++,
      buildingId: input.buildingId,
      task,
      source: input.source,
      status: 'building',
      queuedAt: input.queuedAt,
      paidAt: input.paidAt,
      doneAt: null,
      stepIndex: input.stepIndex,
      cashflowSeqs: [...input.cashflowSeqs],
      isSecondaryGold: Boolean(input.isSecondaryGold),
      zoneIndex: null,
      extraZoneTiles: 0,
      grossWoodExtracted: 0,
      retiredAt: null,
      replacesCampId: input.replacesCampId ?? null,
    };
    entities.push(rec);
    byConstruction.set(input.constructionRef, rec);
    return rec;
  };

  const retireCampForWoodlineRefresh = (oldCampId: number, retiredAt: number): void => {
    const oldRec = findById(oldCampId);
    if (!oldRec || oldRec.status !== 'active' || oldRec.task !== 'wood') return;
    oldRec.status = 'retired';
    oldRec.retiredAt = retiredAt;
    oldRec.zoneIndex = null;
  };

  const completeWoodlineRefresh = (constructionRef: object, doneAt: number): { readonly newCamp: CampEntity; readonly retiredCampId: number } | null => {
    const rec = byConstruction.get(constructionRef);
    if (!rec || rec.replacesCampId === null) return null;
    const oldRec = findById(rec.replacesCampId);
    if (!oldRec || oldRec.status !== 'active' || oldRec.task !== 'wood') return null;
    const inheritedZone = oldRec.zoneIndex ?? nextZoneIndexByTask.wood++;
    noteWoodPeak(inheritedZone, oldRec.extraZoneTiles);
    woodZoneWasReset.add(inheritedZone);
    retireCampForWoodlineRefresh(oldRec.campId, doneAt);
    rec.status = 'active';
    rec.doneAt = doneAt;
    rec.task = 'wood';
    rec.zoneIndex = inheritedZone;
    rec.grossWoodExtracted = 0;
    rec.extraZoneTiles = 0;
    return { newCamp: rec, retiredCampId: oldRec.campId };
  };

  const completeCampConstructionImpl = (constructionRef: object, doneAt: number, ctx?: UnboundCampBindingContext): CampEntity | null => {
    const rec = byConstruction.get(constructionRef);
    if (!rec) return null;
    if (rec.status === 'active') return rec;
    if (rec.replacesCampId !== null) {
      const refreshed = completeWoodlineRefresh(constructionRef, doneAt);
      if (refreshed) return refreshed.newCamp;
      rec.replacesCampId = null;
    }
    rec.status = 'active';
    rec.doneAt = doneAt;
    if (rec.task === 'farm') return rec;
    if (rec.task !== null) {
      rec.zoneIndex = nextZoneIndexByTask[rec.task]++;
    } else {
      unboundActiveCount++;
      if (ctx) {
        const chosen = pickBestTaskForUnbound(rec, ctx);
        if (chosen !== null) assignTaskToActiveEntity(rec, chosen);
      }
    }
    return rec;
  };

  const snapshot = (constructions: readonly object[]): CampOwnershipSnapshot => {
    const entityIdx = new Map<MutableCampEntity, number>();
    const clonedEntities = entities.map((e, i) => {
      entityIdx.set(e, i);
      return { ...e, cashflowSeqs: [...e.cashflowSeqs] };
    });
    const byConstr: [number, number][] = [];
    for (let ci = 0; ci < constructions.length; ci++) {
      const ent = byConstruction.get(constructions[ci]!);
      if (ent) {
        const ei = entityIdx.get(ent);
        if (ei !== undefined) byConstr.push([ci, ei]);
      }
    }
    return {
      entities: clonedEntities,
      byConstr,
      nextZoneIndexByTask: { ...nextZoneIndexByTask },
      nextCampId,
      secondaryGoldIsolated,
      unboundActiveCount,
      woodZonePeakExtra: [...woodZonePeakExtra.entries()],
      woodZoneWasReset: [...woodZoneWasReset],
    };
  };
  const restore = (s: ReturnType<typeof snapshot>, constructions: readonly object[]) => {
    entities.length = 0;
    for (let i = 0; i < s.entities.length; i++) {
      const e = s.entities[i]!;
      entities.push({ ...e, cashflowSeqs: [...e.cashflowSeqs] });
    }
    for (let i = 0; i < s.byConstr.length; i++) {
      const [ci, ei] = s.byConstr[i]!;
      byConstruction.set(constructions[ci]!, entities[ei]!);
    }
    nextZoneIndexByTask.wood = s.nextZoneIndexByTask.wood;
    nextZoneIndexByTask.gold = s.nextZoneIndexByTask.gold;
    nextZoneIndexByTask.stone = s.nextZoneIndexByTask.stone;
    nextZoneIndexByTask.berries = s.nextZoneIndexByTask.berries;
    nextCampId = s.nextCampId;
    secondaryGoldIsolated = s.secondaryGoldIsolated;
    unboundActiveCount = s.unboundActiveCount;
    woodZonePeakExtra.clear(); s.woodZonePeakExtra.forEach(([z, p]) => woodZonePeakExtra.set(z, p));
    woodZoneWasReset.clear(); s.woodZoneWasReset.forEach((z) => woodZoneWasReset.add(z));
  };
  return {
    snapshot,
    restore,
    registerStartingFreeCamp(buildingId, explicitTask = null) {
      const task = normalizeInitialTask(buildingId, explicitTask);
      const zoneIndex = task !== null && task !== 'farm' ? nextZoneIndexByTask[task]++ : null;
      const rec: MutableCampEntity = {
        campId: nextCampId++,
        buildingId,
        task,
        source: 'starting_free',
        status: 'active',
        queuedAt: 0,
        paidAt: 0,
        doneAt: 0,
        stepIndex: null,
        cashflowSeqs: [],
        isSecondaryGold: false,
        zoneIndex,
        extraZoneTiles: 0,
        grossWoodExtracted: 0,
        retiredAt: null,
        replacesCampId: null,
      };
      entities.push(rec);
      if (task === null) unboundActiveCount++;
      return rec;
    },

    registerCampConstruction: registerCampConstructionImpl,
    registerCampConstructionPhase2: registerCampConstructionImpl,
    completeCampConstruction: completeCampConstructionImpl,
    completeCampConstructionPhase2: completeCampConstructionImpl,

    enterSecondaryGoldIsolation() {
      secondaryGoldIsolated = true;
    },

    completeSecondaryGoldCamp(input) {
      const zoneIndex = nextZoneIndexByTask.gold++;
      const rec: MutableCampEntity = {
        campId: nextCampId++,
        buildingId: input.buildingId,
        task: 'gold',
        source: 'secondary_camp',
        status: 'active',
        queuedAt: input.paidAt,
        paidAt: input.paidAt,
        doneAt: input.doneAt,
        stepIndex: null,
        cashflowSeqs: [...input.cashflowSeqs],
        isSecondaryGold: true,
        zoneIndex,
        extraZoneTiles: 0,
        grossWoodExtracted: 0,
        retiredAt: null,
        replacesCampId: null,
      };
      entities.push(rec);
      return rec;
    },

    bindUnboundActiveCamps,
    unboundActiveCampCount: () => unboundActiveCount,
    effectiveCampCount,

    buildingCampCount(task) {
      let count = 0;
      for (let i = 0; i < entities.length; i++) {
        const e = entities[i]!;
        if (e.status !== 'building' || e.task !== task || e.replacesCampId !== null) continue;
        if (task === 'gold' && secondaryGoldIsolated && !e.isSecondaryGold) continue;
        count++;
      }
      return count;
    },

    activeZonesForTask,

    effectiveCountsSnapshot() {
      return {
        wood: effectiveCampCount('wood'),
        gold: effectiveCampCount('gold'),
        stone: effectiveCampCount('stone'),
        berries: effectiveCampCount('berries'),
      };
    },

    allCamps: () => entities,

    recordWoodZoneGrossExtraction(campId, grossWoodDelta) {
      if (!(grossWoodDelta > 0)) return false;
      const rec = findById(campId);
      if (!rec || rec.status !== 'active' || rec.task !== 'wood') return false;
      rec.grossWoodExtracted += grossWoodDelta;
      const nextExtra = computeWoodlineExtraTiles(rec.grossWoodExtracted);
      noteWoodPeak(rec.zoneIndex, nextExtra);
      if (Math.abs(nextExtra - rec.extraZoneTiles) > EPS) {
        rec.extraZoneTiles = nextExtra;
        return true;
      }
      return false;
    },

    setZoneExtraTiles(campId, extraWoodlineTiles) {
      const rec = findById(campId);
      if (!rec || rec.status !== 'active' || rec.task !== 'wood') return;
      rec.extraZoneTiles = Number.isFinite(extraWoodlineTiles)
        ? Math.min(WOODLINE_DEGRADATION_CONFIG.maxExtraTiles, Math.max(0, extraWoodlineTiles))
        : 0;
      noteWoodPeak(rec.zoneIndex, rec.extraZoneTiles);
    },

    retireCampForWoodlineRefresh,
    completeWoodlineRefresh,

    resetWoodlineForMuleRelocate(campId) {
      const rec = findById(campId);
      if (!rec || rec.buildingId !== 1808 || rec.task !== 'wood' || rec.status !== 'active') return false;
      noteWoodPeak(rec.zoneIndex, rec.extraZoneTiles);
      if (rec.zoneIndex !== null) woodZoneWasReset.add(rec.zoneIndex);
      rec.grossWoodExtracted = 0;
      rec.extraZoneTiles = 0;
      return true;
    },

    countEligibleFarmAnchors(built) {
      return countEligibleFarmAnchorsFromEntities(built, entities);
    },

    woodlineZoneStates(relocating) {
      const inFlight = new Set<number>();
      for (const e of entities) if (e.status === 'building' && e.replacesCampId !== null) inFlight.add(e.replacesCampId);
      const out: WoodlineZoneState[] = [];
      for (const e of entities) {
        if (e.status !== 'active' || e.task !== 'wood' || e.zoneIndex === null) continue;
        const rel = relocating?.get(e.campId);
        out.push({ campId: e.campId, zoneIndex: e.zoneIndex, buildingId: e.buildingId, grossWoodExtracted: e.grossWoodExtracted, extraWoodlineTiles: e.extraZoneTiles, refreshInFlight: inFlight.has(e.campId), relocatingUntil: rel ? rel.until : null, relocateStartedAt: rel ? rel.startedAt : null });
      }
      return out.sort((a, b) => a.zoneIndex - b.zoneIndex || a.campId - b.campId);
    },

    woodlineEndZoneSnapshots: () => buildWoodlineEndZoneSnapshots(entities, woodZonePeakExtra, woodZoneWasReset),
    verifyCapacityInvariant(built) {
      const assignedByBuilding = new Map<number, number>();
      for (let i = 0; i < entities.length; i++) {
        const e = entities[i]!;
        if (e.status === 'retired') {
          if (e.zoneIndex !== null) return false;
          assignedByBuilding.set(e.buildingId, (assignedByBuilding.get(e.buildingId) ?? 0) + 1);
          continue;
        }
        if (e.status !== 'active' || e.task === null) continue;
        if (!canBuildingServeCampAssignment(e.buildingId, e.task)) return false;
        if (e.buildingId === 1808 && (e.task === 'berries' || e.task === 'farm')) return false;
        assignedByBuilding.set(e.buildingId, (assignedByBuilding.get(e.buildingId) ?? 0) + 1);
      }
      for (const [bid, assigned] of assignedByBuilding) {
        if (assigned > (built.get(bid) ?? 0)) return false;
      }
      return true;
    },
  };
}
