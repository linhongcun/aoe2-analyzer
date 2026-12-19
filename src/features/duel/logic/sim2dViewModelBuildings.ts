/** 2D 战场回放视图模型防御建筑与驻军子模块。 */
import {
  SIM2D_UNIT_FRAME_STRIDE,
  SIM2D_UNIT_STATE,
  type Sim2dBuildingPlacement,
  type Sim2dEvent,
  type Sim2dReplay,
  type Sim2dSide,
  type Sim2dSummary,
} from '../../../domain/sim2d/types';
import type { Building, Unit } from '../../../domain/types';
import { weightedCost } from '../../../domain/weightedCost';
import type { Sim2dReplayMarker } from './sim2dViewModel';

export interface Sim2dBuildingFrameMetric {
  readonly buildingIndex: number;
  readonly bid: number;
  readonly name: string;
  readonly pic?: Building['pic'] | Unit['pic'];
  readonly placement: Sim2dBuildingPlacement;
  readonly alive: boolean;
  readonly hp: number;
  readonly maxHp: number;
  readonly sheltered: number;
  readonly initialGarrison: number;
  readonly relicCount: number;
  readonly ejected: number;
}

export interface Sim2dSideBuildingFrameDelta {
  alive: number;
  hp: number;
  aliveMaxHp: number;
  lostTotal: number;
  lostWeighted: number;
  mountedLostTotal: number;
  mountedLostWeighted: number;
  engaged: number;
  moving: number;
  buildingsAlive: number;
  buildingsInitial: number;
  garrisonInitial: number;
  garrisonSheltered: number;
  garrisonEjected: number;
  garrisonEjectedAlive: number;
  buildings: Sim2dBuildingFrameMetric[];
}

export interface Sim2dShelteredMaxHpBySide {
  readonly a: readonly number[];
  readonly b: readonly number[];
}

export function buildShelteredMaxHpBySide(summary: Sim2dSummary): Sim2dShelteredMaxHpBySide {
  const mapSide = (side: Sim2dSide): number[] => {
    const count = summary[side].buildings?.length ?? 0;
    const arr = new Array<number>(count).fill(0);
    for (const g of summary[side].garrison ?? []) {
      if (g.buildingIndex >= 0 && g.buildingIndex < count) arr[g.buildingIndex] = (arr[g.buildingIndex] ?? 0) + g.maxHpTotal;
    }
    return arr;
  };
  return { a: mapSide('a'), b: mapSide('b') };
}

const emptySideDelta = (summary: Sim2dSummary, side: Sim2dSide): Sim2dSideBuildingFrameDelta => ({
  alive: 0, hp: 0, aliveMaxHp: 0, lostTotal: 0, lostWeighted: 0, mountedLostTotal: 0, mountedLostWeighted: 0,
  engaged: 0, moving: 0, buildingsAlive: 0, buildingsInitial: summary[side].buildings?.length ?? 0,
  garrisonInitial: (summary[side].garrison ?? []).reduce((s, g) => s + g.initial, 0),
  garrisonSheltered: 0, garrisonEjected: 0, garrisonEjectedAlive: 0, buildings: [],
});

const addDeadCost = (acc: Sim2dSideBuildingFrameDelta, cost: Sim2dReplay['units'][number]['cost'], costTotal: number) => {
  const w = weightedCost(cost);
  acc.lostTotal += costTotal;
  acc.lostWeighted += w;
  acc.mountedLostTotal += costTotal;
  acc.mountedLostWeighted += w;
};

/** 逐帧提取双方防御建筑与弹出驻军的存活/血量/战损（末帧精确对齐 summary[side].total）。 */
export function extractBuildingFrameDeltas(
  replay: Sim2dReplay,
  summary: Sim2dSummary,
  shelteredMaxHpBySide: Sim2dShelteredMaxHpBySide,
  frameIndex: number,
): Record<Sim2dSide, Sim2dSideBuildingFrameDelta> {
  const out: Record<Sim2dSide, Sim2dSideBuildingFrameDelta> = { a: emptySideDelta(summary, 'a'), b: emptySideDelta(summary, 'b') };
  const lastFrame = Math.max(0, replay.frameCount - 1);
  const unitBase = frameIndex * replay.unitCount;
  const ejectedHpBySide = { a: 0, b: 0 };

  for (let i = 0; i < replay.unitCount; i++) {
    const u = replay.units[i]!;
    if (u.entityKind !== 'building' && u.entityKind !== 'garrison') continue;
    const acc = out[u.side];
    const off = (unitBase + i) * SIM2D_UNIT_FRAME_STRIDE;
    const hpRatio = Math.max(0, Math.min(1, replay.unitFrames[off + 3] ?? 0));
    const state = replay.unitFrames[off + 4];
    const isAlive = state !== SIM2D_UNIT_STATE.Dead && state !== SIM2D_UNIT_STATE.Unborn;

    if (u.entityKind === 'building') {
      const bIdx = u.sourceBuildingIndex ?? acc.buildings.length;
      const bSum = summary[u.side].buildings?.[bIdx];
      const shelteredMaxHp = shelteredMaxHpBySide[u.side][bIdx] ?? 0;
      const initGar = u.initialGarrisonCount ?? bSum?.garrisonInitial ?? 0;
      const sheltered = isAlive ? initGar : 0;
      const bHp = isAlive ? (frameIndex === lastFrame && bSum ? bSum.hp : hpRatio * u.maxHp) : 0;
      acc.buildings.push({
        buildingIndex: bIdx, bid: u.bid ?? bSum?.bid ?? u.uid, name: u.name, pic: u.pic,
        placement: u.placement ?? bSum?.placement ?? 'front', alive: isAlive, hp: bHp, maxHp: u.maxHp,
        sheltered, initialGarrison: initGar, relicCount: u.initialRelicCount ?? bSum?.relicCount ?? 0, ejected: isAlive ? 0 : initGar,
      });
      if (isAlive) {
        acc.buildingsAlive += 1;
        acc.garrisonSheltered += sheltered;
        acc.alive += 1 + sheltered;
        acc.hp += bHp + shelteredMaxHp;
        acc.aliveMaxHp += u.maxHp + shelteredMaxHp;
        if (state === SIM2D_UNIT_STATE.Windup || state === SIM2D_UNIT_STATE.Attacking) acc.engaged += 1;
      } else if (state === SIM2D_UNIT_STATE.Dead) {
        addDeadCost(acc, u.cost, u.costTotal);
      }
      continue;
    }

    if (state !== SIM2D_UNIT_STATE.Unborn) acc.garrisonEjected += 1;
    if (isAlive) {
      acc.alive += 1;
      acc.garrisonEjectedAlive += 1;
      const gHp = hpRatio * u.maxHp;
      ejectedHpBySide[u.side] += gHp;
      acc.hp += gHp;
      acc.aliveMaxHp += u.maxHp;
      if (state === SIM2D_UNIT_STATE.Windup || state === SIM2D_UNIT_STATE.Attacking) acc.engaged += 1;
      else if (state === SIM2D_UNIT_STATE.Moving || state === SIM2D_UNIT_STATE.Kiting) acc.moving += 1;
    } else if (state === SIM2D_UNIT_STATE.Dead) {
      addDeadCost(acc, u.cost, u.costTotal);
    }
  }

  if (frameIndex === lastFrame) {
    for (const side of ['a', 'b'] as const) {
      const gList = summary[side].garrison;
      if (gList?.length) out[side].hp += gList.reduce((s, g) => s + (g.ejected > 0 ? g.hp : 0), 0) - ejectedHpBySide[side];
    }
  }
  out.a.buildings.sort((x, y) => x.buildingIndex - y.buildingIndex);
  out.b.buildings.sort((x, y) => x.buildingIndex - y.buildingIndex);
  return out;
}

function advanceToBuildingDeadFrame(replay: Sim2dReplay, ev: Sim2dEvent, startFrame: number): number {
  const { units, unitCount, unitFrames, frameCount } = replay;
  const bUnitIdx = units.findIndex((u) => u.entityKind === 'building' && u.side === ev.side && u.sourceBuildingIndex === ev.buildingIndex);
  if (bUnitIdx < 0) return startFrame;
  let f = startFrame;
  while (f + 1 < frameCount && unitFrames[(f * unitCount + bUnitIdx) * SIM2D_UNIT_FRAME_STRIDE + 4] !== SIM2D_UNIT_STATE.Dead) f++;
  return f;
}

export function buildBuildingCollapseMarkers(
  replay: Sim2dReplay, summary: Sim2dSummary, alignFrame: (times: Float64Array, t: number) => number, fmtSec: (t: number) => string,
): Sim2dReplayMarker[] {
  const { events, times } = replay;
  const ejectedByKey = new Map<string, number>();
  for (const ev of events) {
    if (ev.kind === 'garrison_ejected' && (ev.side === 'a' || ev.side === 'b') && ev.buildingIndex !== undefined) {
      const key = `${ev.side}:${ev.buildingIndex}:${Math.round(ev.t * 1000)}`;
      ejectedByKey.set(key, (ejectedByKey.get(key) ?? 0) + (ev.ejectedCount ?? 0));
    }
  }
  const markers: Sim2dReplayMarker[] = [];
  const seen = new Set<string>();
  for (const ev of events) {
    if (ev.kind !== 'building_destroyed' || (ev.side !== 'a' && ev.side !== 'b') || ev.buildingIndex === undefined) continue;
    const key = `${ev.side}:${ev.buildingIndex}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const f = advanceToBuildingDeadFrame(replay, ev, alignFrame(times, ev.t));
    const t = times[f] ?? ev.t, ts = fmtSec(t);
    const ejected = ejectedByKey.get(`${key}:${Math.round(ev.t * 1000)}`) ?? 0;
    const bName = summary[ev.side].buildings?.[ev.buildingIndex]?.name ?? '防御建筑';
    markers.push({
      id: `bldg-collapse-${ev.side}-${ev.buildingIndex}`,
      kind: 'building-collapsed',
      frameIndex: f,
      t,
      eventT: ev.t,
      label: ejected > 0 ? `${ev.side.toUpperCase()} ${bName}倒塌 · 驻军弹出（${ejected} 人） ${ts}s` : `${ev.side.toUpperCase()} ${bName}倒塌 ${ts}s`,
      side: ev.side,
    });
  }
  return markers;
}

export function findFirstKillFrame(replay: Sim2dReplay, fieldInitialTotal: number, alignFrame: (times: Float64Array, t: number) => number): number | null {
  const { frameCount, times, rowAlive, aRowCount, bRowCount, events, units, unitCount, unitFrames } = replay;
  const lastFrame = Math.max(0, frameCount - 1), totalRows = aRowCount + bRowCount;
  let best: number | null = null;
  const consider = (f: number) => {
    if (f > 0 && f < lastFrame && (best === null || f < best)) best = f;
  };
  if (fieldInitialTotal > 0 && totalRows > 0) {
    for (let f = 1; f < lastFrame; f++) {
      let aliveSum = 0;
      const base = f * totalRows;
      for (let r = 0; r < totalRows; r++) aliveSum += rowAlive[base + r] ?? 0;
      if (aliveSum < fieldInitialTotal) { consider(f); break; }
    }
  }
  for (const ev of events) if (ev.kind === 'building_destroyed') consider(advanceToBuildingDeadFrame(replay, ev, alignFrame(times, ev.t)));
  const garrisonIndices: number[] = [];
  for (let i = 0; i < unitCount; i++) if (units[i]!.entityKind === 'garrison') garrisonIndices.push(i);
  if (garrisonIndices.length > 0) {
    const searchLimit = best ?? lastFrame;
    for (let f = 1; f < searchLimit; f++) {
      const base = f * unitCount;
      if (garrisonIndices.some((idx) => unitFrames[(base + idx) * SIM2D_UNIT_FRAME_STRIDE + 4] === SIM2D_UNIT_STATE.Dead)) {
        consider(f);
        break;
      }
    }
  }
  return best;
}

export function formatBuildingCanvasAria(
  a: { buildingsInitial?: number; buildingsAlive?: number; garrisonEjected?: number; garrisonEjectedAlive?: number },
  b: { buildingsInitial?: number; buildingsAlive?: number; garrisonEjected?: number; garrisonEjectedAlive?: number },
): string {
  const parts: string[] = [];
  for (const [label, s] of [['A', a], ['B', b]] as const) {
    if (!s.buildingsInitial) continue;
    const ej = s.garrisonEjected ? `（弹出驻军存活 ${s.garrisonEjectedAlive ?? 0}/${s.garrisonEjected}）` : '';
    parts.push(`${label} 方防御建筑存活 ${s.buildingsAlive ?? 0}/${s.buildingsInitial} 座${ej}`);
  }
  return parts.length ? `；${parts.join('；')}` : '';
}
