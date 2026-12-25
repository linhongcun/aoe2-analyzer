/**
 * 开局模拟器轻量观测记录器：仅在最终完整重放启用，阶段 1 搜索零开销。
 * 统一记录步前未舍入库存、动作实付/开工/完工、逐栋建筑生命周期与单位排队/在训/成军生命周期。
 */
import type { Action } from './buildOrder';
import type { Stock } from './buildSim';
import type { SimCashflowEvent } from './buildSimLedgerTypes';
import type {
  BuildSimObservationTrace,
  MuleRelocationLifecycleRecord,
  SimBuildingLifecycleRecord,
  SimStepActionRecord,
  SimUnitLifecycleRecord,
} from './buildSimObservationTypes';
import type { CampAssignmentTask } from './buildSimWoodline';

const r1 = (x: number) => Math.round(x * 10) / 10;
const zeroStock = (): Stock => ({ food: 0, wood: 0, gold: 0, stone: 0 });
const cloneStock = (s: Readonly<Stock>): Stock => ({ food: s.food, wood: s.wood, gold: s.gold, stone: s.stone });

interface MutableBuildingRecord {
  readonly id: number;
  readonly buildingId: number;
  readonly stepIndex: number | null;
  readonly source: SimBuildingLifecycleRecord['source'];
  readonly queuedAt: number;
  paidAt: number | null;
  doneAt: number | null;
  builders: number;
  campTask?: CampAssignmentTask | null;
  cashflowSeqs?: readonly number[];
  campId?: number;
  zoneIndex?: number;
  replacesCampId?: number | null;
  retiredAt?: number | null;
}

interface MutableMuleRelocationRecord {
  readonly id: number;
  readonly campId: number;
  readonly zoneIndex: number;
  readonly buildingId: 1808;
  readonly startedAt: number;
  resumedAt: number | null;
  readonly downtimeSec: number;
  downtimeVilSec: number;
  readonly cashflowSeq: number;
}

export interface MutableMuleRelocationHandle {
  readonly record: MutableMuleRelocationRecord;
}

interface MutableUnitRecord {
  readonly id: number;
  readonly unitId: number;
  readonly buildingId: number;
  readonly stepIndex: number | null;
  readonly source: SimUnitLifecycleRecord['source'];
  readonly queuedAt: number;
  startedAt: number | null;
  doneAt: number | null;
}

export interface MutableStepActionHandle {
  readonly stepIndex: number;
  readonly actionIndex: number;
  readonly kind: SimStepActionRecord['kind'];
  readonly entityKind?: SimStepActionRecord['entityKind'];
  readonly entityId?: number;
  readonly count: number;
  readonly queuedAt: number;
  paidAt: number | null;
  startedAt: number | null;
  doneAt: number | null;
  cost: Stock;
  readonly cashflowSeqs: number[];
}

export interface MutableUnitHandle {
  readonly record: MutableUnitRecord;
}

export interface BuildSimObservationRecorder {
  addInitialBuilding(buildingId: number): void;
  addDeferredFreeBuilding(buildingId: number, doneAt: number): void;
  recordStepPreStock(stepIndex: number, stock: Readonly<Stock>): void;
  registerStepAction(
    stepIndex: number,
    actionIndex: number,
    action: Action,
    queuedAt: number,
    cost: Readonly<Stock>,
  ): MutableStepActionHandle | null;
  noteActionPaid(handle: MutableStepActionHandle | undefined, paidAt: number, cashflowSeq: number | null): void;
  noteActionCostDelta(handle: MutableStepActionHandle | undefined, netDelta: Readonly<Stock>): void;
  noteActionStarted(handle: MutableStepActionHandle | undefined, startedAt: number): void;
  noteActionDone(handle: MutableStepActionHandle | undefined, doneAt: number): void;
  bindBuildingConstruction(
    construction: object,
    input: {
      readonly buildingId: number;
      readonly stepIndex: number | null;
      readonly source: SimBuildingLifecycleRecord['source'];
      readonly queuedAt: number;
      readonly paidAt: number;
      readonly builders: number;
      readonly campTask?: CampAssignmentTask | null;
      readonly cashflowSeqs?: readonly number[];
      readonly campId?: number;
      readonly zoneIndex?: number;
      readonly replacesCampId?: number | null;
    },
  ): void;
  updateConstructionBuilders(construction: object, builders: number): void;
  updateBuildingCampZone(construction: object, zoneIndex: number | null, campTask?: CampAssignmentTask | null): void;
  completeBuildingConstruction(construction: object, doneAt: number): void;
  noteCampRetired(campId: number, retiredAt: number): void;
  startMuleRelocation(input: {
    readonly campId: number;
    readonly zoneIndex: number;
    readonly startedAt: number;
    readonly downtimeSec: number;
    readonly cashflowSeq: number;
  }): MutableMuleRelocationHandle;
  updateMuleRelocationDowntime(handle: MutableMuleRelocationHandle | undefined, downtimeVilSec: number): void;
  completeMuleRelocation(handle: MutableMuleRelocationHandle | undefined, resumedAt: number, downtimeVilSec: number): void;
  startSecondaryCamp(buildingId: number, paidAt: number, builders: number, cashflowSeqs?: readonly number[]): void;
  completeSecondaryCamp(doneAt: number): void;
  addUnitQueued(input: {
    readonly unitId: number;
    readonly buildingId: number;
    readonly stepIndex: number | null;
    readonly source: SimUnitLifecycleRecord['source'];
    readonly queuedAt: number;
    readonly startedAt?: number | null;
    readonly doneAt?: number | null;
  }): MutableUnitHandle;
  noteUnitStarted(handle: MutableUnitHandle | undefined, startedAt: number): void;
  noteUnitDone(handle: MutableUnitHandle | undefined, doneAt: number): void;
  finish(cashflowEvents: readonly SimCashflowEvent[], ledgerComplete: boolean): BuildSimObservationTrace;
}

function actionMeta(action: Action): {
  readonly kind: SimStepActionRecord['kind'];
  readonly entityKind?: SimStepActionRecord['entityKind'];
  readonly entityId?: number;
  readonly count: number;
} | null {
  if (action.type === 'build') {
    return { kind: 'build', entityKind: 'building', entityId: action.building, count: action.count ?? 1 };
  }
  if (action.type === 'train') {
    return { kind: 'train', entityKind: 'unit', entityId: action.unit, count: action.count ?? 1 };
  }
  if (action.type === 'research') {
    return { kind: 'research', entityKind: 'tech', entityId: action.tech, count: 1 };
  }
  if (action.type === 'ageUp') {
    return { kind: 'ageUp', entityKind: 'tech', entityId: 100 + action.age - 1, count: 1 };
  }
  if (action.type === 'upgrade') {
    return { kind: 'upgrade', entityKind: 'unit', entityId: action.unit, count: 1 };
  }
  if (action.type === 'marketTrade') {
    return { kind: 'marketTrade', entityKind: 'building', entityId: 84, count: action.lots };
  }
  return null;
}

export function createBuildSimObservationRecorder(preSpendStock: Readonly<Stock>, nSteps: number): BuildSimObservationRecorder {
  const initStock = cloneStock(preSpendStock);
  const stepPreStock: Stock[] = Array.from({ length: nSteps }, () => zeroStock());
  const buildings: MutableBuildingRecord[] = [];
  const units: MutableUnitRecord[] = [];
  const stepActions: MutableStepActionHandle[] = [];
  const muleRelocations: MutableMuleRelocationRecord[] = [];
  const buildingByConstruction = new WeakMap<object, MutableBuildingRecord>();
  let activeSecondaryCamp: MutableBuildingRecord | null = null;
  let nextBuildingId = 1;
  let nextUnitId = 1;
  let nextRelocId = 1;

  return {
    addInitialBuilding(buildingId) {
      buildings.push({
        id: nextBuildingId++,
        buildingId,
        stepIndex: null,
        source: 'initial',
        queuedAt: 0,
        paidAt: 0,
        doneAt: 0,
        builders: 0,
      });
    },
    addDeferredFreeBuilding(buildingId, doneAt) {
      const sec = r1(doneAt);
      buildings.push({
        id: nextBuildingId++,
        buildingId,
        stepIndex: null,
        source: 'initial',
        queuedAt: sec,
        paidAt: null,
        doneAt: sec,
        builders: 0,
      });
    },
    recordStepPreStock(stepIndex, stock) {
      if (stepIndex >= 0 && stepIndex < stepPreStock.length) {
        stepPreStock[stepIndex] = cloneStock(stock);
      }
    },
    registerStepAction(stepIndex, actionIndex, action, queuedAt, cost) {
      const meta = actionMeta(action);
      if (!meta) return null;
      const rec: MutableStepActionHandle = {
        stepIndex,
        actionIndex,
        kind: meta.kind,
        ...(meta.entityKind !== undefined ? { entityKind: meta.entityKind } : {}),
        ...(meta.entityId !== undefined ? { entityId: meta.entityId } : {}),
        count: meta.count,
        queuedAt: r1(queuedAt),
        paidAt: null,
        startedAt: null,
        doneAt: null,
        cost: cloneStock(cost),
        cashflowSeqs: [],
      };
      stepActions.push(rec);
      return rec;
    },
    noteActionPaid(handle, paidAt, cashflowSeq) {
      if (!handle) return;
      const sec = r1(paidAt);
      if (handle.paidAt === null || sec < handle.paidAt) handle.paidAt = sec;
      if (cashflowSeq !== null && !handle.cashflowSeqs.includes(cashflowSeq)) {
        handle.cashflowSeqs.push(cashflowSeq);
      }
    },
    noteActionCostDelta(handle, netDelta) {
      if (!handle) return;
      handle.cost = cloneStock(netDelta);
    },
    noteActionStarted(handle, startedAt) {
      if (!handle) return;
      const sec = r1(startedAt);
      if (handle.startedAt === null || sec < handle.startedAt) handle.startedAt = sec;
    },
    noteActionDone(handle, doneAt) {
      if (!handle) return;
      const sec = r1(doneAt);
      if (handle.doneAt === null || sec > handle.doneAt) handle.doneAt = sec;
    },
    bindBuildingConstruction(construction, input) {
      const rec: MutableBuildingRecord = {
        id: nextBuildingId++,
        buildingId: input.buildingId,
        stepIndex: input.stepIndex,
        source: input.source,
        queuedAt: r1(input.queuedAt),
        paidAt: r1(input.paidAt),
        doneAt: null,
        builders: Math.max(1, Math.round(input.builders)),
        ...(input.campTask !== undefined ? { campTask: input.campTask } : {}),
        ...(input.cashflowSeqs !== undefined ? { cashflowSeqs: [...input.cashflowSeqs] } : {}),
        ...(input.campId !== undefined ? { campId: input.campId } : {}),
        ...(input.zoneIndex !== undefined ? { zoneIndex: input.zoneIndex } : {}),
        ...(input.replacesCampId !== undefined ? { replacesCampId: input.replacesCampId } : {}),
      };
      buildings.push(rec);
      buildingByConstruction.set(construction, rec);
    },
    updateConstructionBuilders(construction, builders) {
      const rec = buildingByConstruction.get(construction);
      if (rec && builders > 0) rec.builders = Math.max(1, Math.round(builders));
    },
    updateBuildingCampZone(construction, zoneIndex, campTask) {
      const rec = buildingByConstruction.get(construction);
      if (!rec) return;
      if (zoneIndex !== null) rec.zoneIndex = zoneIndex;
      if (campTask !== undefined) rec.campTask = campTask;
    },
    completeBuildingConstruction(construction, doneAt) {
      const rec = buildingByConstruction.get(construction);
      if (rec && rec.doneAt === null) rec.doneAt = r1(doneAt);
    },
    noteCampRetired(campId, retiredAt) {
      for (let i = buildings.length - 1; i >= 0; i--) {
        const b = buildings[i]!;
        if (b.campId === campId && b.retiredAt == null) {
          b.retiredAt = r1(retiredAt);
          break;
        }
      }
    },
    startMuleRelocation(input) {
      const rec: MutableMuleRelocationRecord = {
        id: nextRelocId++,
        campId: input.campId,
        zoneIndex: input.zoneIndex,
        buildingId: 1808,
        startedAt: r1(input.startedAt),
        resumedAt: null,
        downtimeSec: r1(input.downtimeSec),
        downtimeVilSec: 0,
        cashflowSeq: input.cashflowSeq,
      };
      muleRelocations.push(rec);
      return { record: rec };
    },
    updateMuleRelocationDowntime(handle, downtimeVilSec) {
      if (!handle) return;
      handle.record.downtimeVilSec = r1(downtimeVilSec);
    },
    completeMuleRelocation(handle, resumedAt, downtimeVilSec) {
      if (!handle) return;
      if (handle.record.resumedAt === null) handle.record.resumedAt = r1(resumedAt);
      handle.record.downtimeVilSec = r1(downtimeVilSec);
    },
    startSecondaryCamp(buildingId, paidAt, builders, cashflowSeqs) {
      const rec: MutableBuildingRecord = {
        id: nextBuildingId++,
        buildingId,
        stepIndex: null,
        source: 'secondary_camp',
        queuedAt: r1(paidAt),
        paidAt: r1(paidAt),
        doneAt: null,
        builders: Math.max(1, Math.round(builders)),
        campTask: 'gold',
        ...(cashflowSeqs !== undefined ? { cashflowSeqs: [...cashflowSeqs] } : {}),
      };
      buildings.push(rec);
      activeSecondaryCamp = rec;
    },
    completeSecondaryCamp(doneAt) {
      if (activeSecondaryCamp && activeSecondaryCamp.doneAt === null) {
        activeSecondaryCamp.doneAt = r1(doneAt);
      }
    },
    addUnitQueued(input) {
      const rec: MutableUnitRecord = {
        id: nextUnitId++,
        unitId: input.unitId,
        buildingId: input.buildingId,
        stepIndex: input.stepIndex,
        source: input.source,
        queuedAt: r1(input.queuedAt),
        startedAt: input.startedAt !== undefined && input.startedAt !== null ? r1(input.startedAt) : null,
        doneAt: input.doneAt !== undefined && input.doneAt !== null ? r1(input.doneAt) : null,
      };
      units.push(rec);
      return { record: rec };
    },
    noteUnitStarted(handle, startedAt) {
      if (!handle || handle.record.startedAt !== null) return;
      handle.record.startedAt = r1(startedAt);
    },
    noteUnitDone(handle, doneAt) {
      if (!handle || handle.record.doneAt !== null) return;
      handle.record.doneAt = r1(doneAt);
    },
    finish(cashflowEvents, ledgerComplete) {
      return {
        schemaVersion: 1,
        preSpendStock: initStock,
        stepPreStock,
        cashflowEvents,
        buildings,
        units,
        stepActions,
        ...(muleRelocations.length > 0 ? { muleRelocations: muleRelocations as readonly MuleRelocationLifecycleRecord[] } : {}),
        ledgerComplete,
      };
    },
  };
}
