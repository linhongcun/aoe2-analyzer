import type { ArmyRow, ContactResult, ContactSummary, FightEnd, RowContact } from './contactFight';
import { canMeleeStackRanks } from './contactPerimeter';
import {
  computeStageBounds,
  MAX_TIMELINE_HITS,
  resolveReplayBlindZone,
  sampleContactHitTimes,
  type ContactReplayEvent,
  type ContactReplayFrame,
  type ContactReplayRowFrame,
  type ContactReplayTrace,
} from './contactReplayTrace';
import {
  COMPACT_AGGREGATE_THRESHOLD,
  deriveReplayPhase,
  extractReplayMarkers,
  formatMeleeCaption,
  isLargeAggregate,
  type BattleReplayModel,
  type BattleReplaySnapshot,
  type ReplayKind,
  type ReplayMarker,
  type ReplayPhaseInfo,
  type ReplayRowMeta,
  type ReplaySideMeta,
} from './battleReplayMeta';
import type { Fighter, GroupOutcome, OneVOneResult } from './duel';
import { oneReplay, type ReplayFrame } from './oneReplay';

export {
  COMPACT_AGGREGATE_THRESHOLD,
  computeStageBounds,
  deriveReplayPhase,
  extractReplayMarkers,
  formatMeleeCaption,
  isLargeAggregate,
  MAX_TIMELINE_HITS,
  oneReplay,
  sampleContactHitTimes,
  type BattleReplayModel,
  type BattleReplaySnapshot,
  type ReplayFrame,
  type ReplayKind,
  type ReplayMarker,
  type ReplayPhaseInfo,
  type ReplayRowMeta,
  type ReplaySideMeta,
};

const EPS = 1e-9;

function buildRowMeta(row: ArmyRow, contactRow: RowContact | undefined): ReplayRowMeta {
  const rx = row.fighter.contact?.radiusX ?? 0.25;
  const minRange = row.fighter.contact?.minRange ?? 0;
  return {
    uid: row.uid,
    name: row.fighter.name,
    initial: row.count,
    maxHpPerUnit: row.fighter.hp,
    totalMaxHp: row.count * row.fighter.hp,
    ranged: row.fighter.ranged,
    rng: row.fighter.rng,
    minRange,
    radiusX: rx,
    canFightAtMultipleDepths: (!row.fighter.ranged && canMeleeStackRanks(row.fighter.rng, rx)) || (row.fighter.ranged && minRange > 0),
    firstVolley: contactRow?.firstVolley ?? 0,
    maxMelee: contactRow?.maxMelee ?? 0,
    maxRanged: contactRow?.maxRanged ?? 0,
    expandDuration: contactRow?.expandDuration ?? 0,
    flankJoinAt: contactRow?.flankJoinAt ?? null,
    flankJoinedBeforeFrontCleared: contactRow?.flankJoinedBeforeFrontCleared ?? false,
  };
}

function buildSideMeta(civZh: string, rows: readonly ArmyRow[], contactRows: readonly RowContact[]): ReplaySideMeta {
  const metaRows = rows.map((row, idx) => buildRowMeta(row, contactRows[idx]));
  return { civZh, rows: metaRows, totalInitial: metaRows.reduce((s, r) => s + r.initial, 0), totalMaxHp: metaRows.reduce((s, r) => s + r.totalMaxHp, 0) };
}

function fallbackTrace(
  a: ReplaySideMeta,
  b: ReplaySideMeta,
  duration: number,
  aEndAlive: number,
  bEndAlive: number,
  aEndHp: number,
  bEndHp: number,
): ContactReplayTrace {
  const initialGap = 1 + Math.max(...[...a.rows, ...b.rows].map((r) => r.rng), 0);
  const makeRows = (side: ReplaySideMeta, alive: number, hp: number): ContactReplayRowFrame[] =>
    side.rows.map((r, i) => ({
      uid: r.uid,
      alive: i === 0 ? alive : 0,
      hp: i === 0 ? hp : 0,
      active: 0,
      ranks: 0,
      setback: 0,
      silencedByMinRange: false,
      partialMinRangeSilence: false,
      cleared: (i === 0 ? alive : 0) === 0,
    }));
  const base = {
    aPos: 0,
    bPos: initialGap,
    gap: initialGap,
    vxA: 0,
    vxB: 0,
    aFired: 0,
    bFired: 0,
    openingSide: null,
    openingVolley: 0,
    aFrontRow: 0,
    bFrontRow: 0,
  };
  const startFrame: ContactReplayFrame = { t: 0, ...base, aRows: makeRows(a, a.totalInitial, a.totalMaxHp), bRows: makeRows(b, b.totalInitial, b.totalMaxHp) };
  const endFrame: ContactReplayFrame = { t: duration, ...base, aRows: makeRows(a, aEndAlive, aEndHp), bRows: makeRows(b, bEndAlive, bEndHp) };
  return { initialGap, contactX: null, frames: duration > EPS ? [startFrame, endFrame] : [endFrame], events: [{ kind: 'end', t: duration }] };
}

function buildModel(
  kind: ReplayKind,
  status: FightEnd,
  winner: 'a' | 'b' | 'draw' | null,
  duration: number,
  a: ReplaySideMeta,
  b: ReplaySideMeta,
  trace: ContactReplayTrace,
  contact: ContactSummary,
): BattleReplayModel {
  const safeDuration = Number.isFinite(duration) ? Math.max(0, duration) : 0;
  let framePeakA = 0;
  let framePeakB = 0;
  for (const frame of trace.frames) {
    const aSum = frame.aRows.reduce((s, r) => s + r.active, 0);
    const bSum = frame.bRows.reduce((s, r) => s + r.active, 0);
    if (aSum > framePeakA) framePeakA = aSum;
    if (bSum > framePeakB) framePeakB = bSum;
  }
  const aPeakActive =
    kind === 'mixed'
      ? Math.max(framePeakA, ...contact.a.map((r) => Math.max(r.maxMelee, r.maxRanged)))
      : Math.max(framePeakA, contact.a[0]?.maxMelee ?? 0, contact.a[0]?.maxRanged ?? 0);
  const bPeakActive =
    kind === 'mixed'
      ? Math.max(framePeakB, ...contact.b.map((r) => Math.max(r.maxMelee, r.maxRanged)))
      : Math.max(framePeakB, contact.b[0]?.maxMelee ?? 0, contact.b[0]?.maxRanged ?? 0);
  return {
    kind,
    status,
    winner,
    duration: safeDuration,
    a,
    b,
    trace,
    contact,
    markers: extractReplayMarkers(trace, safeDuration, kind, a, b),
    bounds: computeStageBounds(trace),
    maxSideInitial: Math.max(a.totalInitial, b.totalInitial),
    aPeakActive,
    bPeakActive,
  };
}

export function buildOneVOneReplay(
  result: Extract<OneVOneResult, { mode: 'contact' }>,
  a: { uid: number; fighter: Fighter; civZh: string },
  b: { uid: number; fighter: Fighter; civZh: string },
): BattleReplayModel {
  const aMeta = buildSideMeta(a.civZh, [{ uid: a.uid, count: 1, fighter: a.fighter }], result.contact.a);
  const bMeta = buildSideMeta(b.civZh, [{ uid: b.uid, count: 1, fighter: b.fighter }], result.contact.b);
  const trace = result.replay ?? fallbackTrace(aMeta, bMeta, result.duration, result.aHp > 0 ? 1 : 0, result.bHp > 0 ? 1 : 0, result.aHp, result.bHp);
  return buildModel('one', result.status, result.winner, result.duration, aMeta, bMeta, trace, result.contact);
}

export function buildGroupReplay(
  result: GroupOutcome,
  a: { uid: number; fighter: Fighter; count: number; civZh: string },
  b: { uid: number; fighter: Fighter; count: number; civZh: string },
): BattleReplayModel {
  const aMeta = buildSideMeta(a.civZh, [{ uid: a.uid, count: a.count, fighter: a.fighter }], result.contact.a);
  const bMeta = buildSideMeta(b.civZh, [{ uid: b.uid, count: b.count, fighter: b.fighter }], result.contact.b);
  const aEndHp = result.winner === 'a' ? result.hpLeft : 0;
  const bEndHp = result.winner === 'b' ? result.hpLeft : 0;
  const trace = result.replay ?? fallbackTrace(aMeta, bMeta, result.duration, result.aAlive, result.bAlive, aEndHp, bEndHp);
  return buildModel('group', result.status, result.winner, result.duration, aMeta, bMeta, trace, result.contact);
}

export function buildMixedReplay(
  result: Exclude<ContactResult, { status: 'error' }>,
  a: { civZh: string; rows: readonly ArmyRow[] },
  b: { civZh: string; rows: readonly ArmyRow[] },
): BattleReplayModel {
  const aMeta = buildSideMeta(a.civZh, a.rows, result.contact.a);
  const bMeta = buildSideMeta(b.civZh, b.rows, result.contact.b);
  const winner = result.status === 'win' ? result.winner : result.status === 'draw' ? 'draw' : null;
  const trace = result.replay ?? fallbackTrace(aMeta, bMeta, result.duration, result.a.total.alive, result.b.total.alive, result.a.total.hp, result.b.total.hp);
  return buildModel('mixed', result.status, winner, result.duration, aMeta, bMeta, trace, result.contact);
}

export function replayAt(frames: readonly ReplayFrame[], time: number): ReplayFrame;
export function replayAt(model: BattleReplayModel, time: number): BattleReplaySnapshot;
export function replayAt(modelOrFrames: BattleReplayModel | readonly ReplayFrame[], time: number): ReplayFrame | BattleReplaySnapshot {
  if (Array.isArray(modelOrFrames)) {
    const frames = modelOrFrames as readonly ReplayFrame[];
    if (!frames.length) return { time: 0, a: 0, b: 0 };
    let i = 0;
    while (i + 1 < frames.length && frames[i + 1]!.time <= time + EPS) i++;
    return frames[i]!;
  }
  const model = modelOrFrames as BattleReplayModel;
  const frames = model.trace.frames;
  if (!frames.length) {
    const z = {
      t: 0,
      aPos: 0,
      bPos: 0,
      gap: 0,
      vxA: 0,
      vxB: 0,
      openingSide: null,
      openingVolley: 0,
      aFrontRow: 0,
      bFrontRow: 0,
      aRows: [],
      bRows: [],
      expanding: false,
      hasFlankCoop: false,
    };
    const phase = deriveReplayPhase(model, z);
    return {
      ...z,
      aAlive: 0,
      bAlive: 0,
      aHp: 0,
      bHp: 0,
      aActive: 0,
      bActive: 0,
      phase: phase.phase,
      phaseLabel: phase.label,
      phaseTone: phase.tone,
      phaseIcon: phase.icon,
      clearedEvents: [],
      blindZone: null,
      silencedMinRange: null,
      activeMarkerIndex: 0,
    };
  }
  const safeT = Number.isFinite(time) ? Math.max(0, Math.min(Math.max(0, model.duration), time)) : 0;
  let lo = 0;
  let hi = frames.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (frames[mid]!.t <= safeT + EPS) lo = mid + 1;
    else hi = mid;
  }
  const f = frames[Math.max(0, lo - 1)]!;
  const next = frames[Math.max(0, lo - 1) + 1];
  const dt = next ? Math.max(0, Math.min(safeT - f.t, next.t - f.t)) : 0;
  const aPos = f.aPos + f.vxA * dt;
  const bPos = f.bPos + f.vxB * dt;
  const gap = Math.max(0, bPos - aPos);
  const sum = (rows: readonly ContactReplayRowFrame[], pick: (r: ContactReplayRowFrame) => number) => rows.reduce((s, r) => s + pick(r), 0);
  const clearedEvents = model.trace.events.filter(
    (ev): ev is Extract<ContactReplayEvent, { kind: 'row-cleared' }> => ev.kind === 'row-cleared' && ev.t <= safeT + EPS,
  );
  const blindZone = resolveReplayBlindZone(f.aRows, f.bRows, model.a.rows, model.b.rows, model.trace.events, safeT);
  const silencedMinRange = blindZone?.silenced ? blindZone.minRange : null;
  let activeMarkerIndex = 0;
  for (let i = 0; i < model.markers.length; i++) if (model.markers[i]!.t <= safeT + EPS) activeMarkerIndex = i;
  const expanding = Boolean(f.expanding);
  const hasFlankCoop = f.aRows.some((r) => r.flankCoop === true) || f.bRows.some((r) => r.flankCoop === true);
  const phase = deriveReplayPhase(model, { ...f, t: safeT, gap, expanding, hasFlankCoop });
  return {
    t: safeT,
    aPos,
    bPos,
    gap,
    vxA: f.vxA,
    vxB: f.vxB,
    openingSide: f.openingSide,
    openingVolley: f.openingVolley,
    aFrontRow: f.aFrontRow,
    bFrontRow: f.bFrontRow,
    aRows: f.aRows,
    bRows: f.bRows,
    aAlive: sum(f.aRows, (r) => r.alive),
    bAlive: sum(f.bRows, (r) => r.alive),
    aHp: sum(f.aRows, (r) => r.hp),
    bHp: sum(f.bRows, (r) => r.hp),
    aActive: sum(f.aRows, (r) => r.active),
    bActive: sum(f.bRows, (r) => r.active),
    expanding,
    hasFlankCoop,
    phase: phase.phase,
    phaseLabel: phase.label,
    phaseTone: phase.tone,
    phaseIcon: phase.icon,
    clearedEvents,
    blindZone,
    silencedMinRange,
    activeMarkerIndex,
    ...(f.aRetreated !== undefined ? { aRetreated: f.aRetreated } : {}),
    ...(f.bRetreated !== undefined ? { bRetreated: f.bRetreated } : {}),
    ...(f.aRetreatCapHit !== undefined ? { aRetreatCapHit: f.aRetreatCapHit } : {}),
    ...(f.bRetreatCapHit !== undefined ? { bRetreatCapHit: f.bRetreatCapHit } : {}),
  };
}
