/**
 * 「此刻的基地」生长反馈纯比较：只比较同一方案严格向前的相邻显示帧；
 * 村民总量与分工、建筑三态、军队三态分别求净变化，不触碰模拟与观测数据。
 */
import type { TimelineSeriesVillagers } from '../../../domain/buildSimTimelineSeries';
import type { BaseBuildingGroup, BaseUnitGroup } from '../../../domain/sandboxRollingLedger';

export type SandboxGatherBucket = 'food' | 'wood' | 'gold' | 'stone';
export type SandboxBuildingPhase = 'done' | 'building' | 'pending';
export type SandboxUnitPhase = 'done' | 'training' | 'queued';

export interface SandboxGrowthFrame {
  readonly resultGeneration: number;
  readonly atTenth: number;
  readonly villagers: TimelineSeriesVillagers;
  readonly aliveVillagers: number;
  readonly buildings: readonly BaseBuildingGroup[];
  readonly units: readonly BaseUnitGroup[];
  readonly recentEvents: readonly { readonly seq: number; readonly atSec: number }[];
}

export interface SandboxEntityGrowth {
  readonly entityKind: 'building' | 'unit';
  readonly entityId: number;
  readonly phase: SandboxBuildingPhase | SandboxUnitPhase;
  readonly delta: number;
}

export interface SandboxGrowthDiff {
  readonly forward: boolean;
  /** 触发本次反馈的显示帧（0.1 秒整数）；仅用于按实体重启反馈动画，不参与纯比较语义。 */
  readonly atTenth: number;
  readonly aliveVillagersDelta: number;
  readonly villagers: Readonly<Record<SandboxGatherBucket, number>>;
  readonly buildings: readonly SandboxEntityGrowth[];
  readonly units: readonly SandboxEntityGrowth[];
  readonly newEventSeqs: readonly number[];
}

const BUCKETS: readonly SandboxGatherBucket[] = ['food', 'wood', 'gold', 'stone'];
const EMPTY_VILLAGER_DELTA: Readonly<Record<SandboxGatherBucket, number>> = { food: 0, wood: 0, gold: 0, stone: 0 };

export function emptySandboxGrowthDiff(): SandboxGrowthDiff {
  return { forward: false, atTenth: 0, aliveVillagersDelta: 0, villagers: EMPTY_VILLAGER_DELTA, buildings: [], units: [], newEventSeqs: [] };
}

function byId<T extends { readonly buildingId?: number; readonly unitId?: number }>(rows: readonly T[], key: 'buildingId' | 'unitId') {
  const map = new Map<number, T>();
  for (const row of rows) {
    const id = row[key];
    if (typeof id === 'number') map.set(id, row);
  }
  return map;
}

function buildingChanges(prev: readonly BaseBuildingGroup[], next: readonly BaseBuildingGroup[]): SandboxEntityGrowth[] {
  const before = byId(prev, 'buildingId');
  const after = byId(next, 'buildingId');
  const ids = [...new Set([...before.keys(), ...after.keys()])].sort((a, b) => a - b);
  const rows: SandboxEntityGrowth[] = [];
  for (const entityId of ids) {
    const a = before.get(entityId) ?? { buildingId: entityId, pending: 0, building: 0, done: 0, builders: 0 };
    const b = after.get(entityId) ?? a;
    const deltas: Record<SandboxBuildingPhase, number> = {
      done: b.done - a.done,
      building: b.building - a.building,
      pending: b.pending - a.pending,
    };
    /** 完工优先于开工、开工优先于待建；同帧完工转化只强调新增成果。 */
    const phase: SandboxBuildingPhase = deltas.done !== 0 ? 'done' : deltas.building !== 0 ? 'building' : 'pending';
    const delta = deltas[phase];
    if (delta !== 0) rows.push({ entityKind: 'building', entityId, phase, delta });
  }
  return rows;
}

function unitChanges(prev: readonly BaseUnitGroup[], next: readonly BaseUnitGroup[]): SandboxEntityGrowth[] {
  const before = byId(prev, 'unitId');
  const after = byId(next, 'unitId');
  const ids = [...new Set([...before.keys(), ...after.keys()])].sort((a, b) => a - b);
  const rows: SandboxEntityGrowth[] = [];
  for (const entityId of ids) {
    const a = before.get(entityId) ?? { unitId: entityId, queued: 0, training: 0, done: 0, fightableDone: 0 };
    const b = after.get(entityId) ?? a;
    const deltas: Record<SandboxUnitPhase, number> = {
      done: b.done - a.done,
      training: b.training - a.training,
      queued: b.queued - a.queued,
    };
    /** 成军优先于在训、在训优先于排队；同帧状态迁移只强调最重要的净变化。 */
    const phase: SandboxUnitPhase = deltas.done !== 0 ? 'done' : deltas.training !== 0 ? 'training' : 'queued';
    const delta = deltas[phase];
    if (delta !== 0) rows.push({ entityKind: 'unit', entityId, phase, delta });
  }
  return rows;
}

export function compareSandboxGrowthFrames(prev: SandboxGrowthFrame | null | undefined, next: SandboxGrowthFrame): SandboxGrowthDiff {
  if (!prev || prev.resultGeneration !== next.resultGeneration || next.atTenth <= prev.atTenth) return emptySandboxGrowthDiff();
  const villagers = { ...EMPTY_VILLAGER_DELTA };
  for (const bucket of BUCKETS) villagers[bucket] = next.villagers[bucket] - prev.villagers[bucket];
  return {
    forward: true,
    atTenth: next.atTenth,
    aliveVillagersDelta: next.aliveVillagers - prev.aliveVillagers,
    villagers,
    buildings: buildingChanges(prev.buildings, next.buildings),
    units: unitChanges(prev.units, next.units),
    newEventSeqs: next.recentEvents.filter((ev) => ev.atSec > prev.atTenth / 10 + 1e-6 && ev.atSec <= next.atTenth / 10 + 1e-6).map((ev) => ev.seq),
  };
}

export function hasSandboxGrowthFeedback(diff: SandboxGrowthDiff): boolean {
  return (
    diff.forward &&
    (diff.aliveVillagersDelta !== 0 || BUCKETS.some((bucket) => diff.villagers[bucket] !== 0) || diff.buildings.length > 0 || diff.units.length > 0)
  );
}

export function growthForEntity(rows: readonly SandboxEntityGrowth[], entityKind: 'building' | 'unit', entityId: number): SandboxEntityGrowth | null {
  return rows.find((row) => row.entityKind === entityKind && row.entityId === entityId) ?? null;
}
