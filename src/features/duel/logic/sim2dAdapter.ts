/** #/duel 与 2D 确定性物理引擎之间的纯逻辑适配器（零 React、零 DOM）。 */
import { RETREAT_CAP, type KiteSummary, type SideKiteSummary } from '../../../domain/contactKite';
import type { GroupResult, OneVOneResult } from '../../../domain/duel';
import type { DuelCapComparison } from '../../../domain/duelCapCompare';
import type { MixedFightResult } from '../../../domain/mixedFight';
import {
  SIM2D_DEFAULT_SEED, SIM2D_MAX_BATCH_RUNS, SIM2D_MAX_PER_SIDE, SIM2D_UNIT_FRAME_STRIDE, SIM2D_UNIT_STATE,
  type Sim2dFallback, type Sim2dFallbackReason, type Sim2dOpeningWindow, type Sim2dReplay, type Sim2dRowInput,
  type Sim2dSide, type Sim2dSideSummary, type Sim2dSpecialMechId, type Sim2dSummary,
} from '../../../domain/sim2d/types';
import { perUnitCost, unitTrainCount } from '../../../domain/trainBatch';
import type { Resolved } from './duelSide';
import type { DuelSummary } from './duelSummary';
import type { Sim2dReplayViewModel } from './sim2dViewModel';

export const DUEL_SIM2D_BATCH_RUNS = Math.min(10, SIM2D_MAX_BATCH_RUNS);
export type DuelEngineKind = 'sim2d' | 'analytic-fallback' | 'static-fallback';
export const MIXED_ENGINE_MODEL_LABEL: Readonly<Record<DuelEngineKind, string>> = { sim2d: '2D 逐单位仿真', 'analytic-fallback': '快速解析', 'static-fallback': '静态对照' };
export type Sim2dOpeningSummary = Sim2dOpeningWindow;

export interface Sim2dFallbackNotice {
  readonly kind: 'over-unit-cap' | 'worker-error' | 'static-fallback';
  readonly reason: Sim2dFallbackReason | 'worker-error';
  readonly isTimeout?: boolean;
  readonly limit: number;
  readonly na: number;
  readonly nb: number;
  readonly side?: 'a' | 'b';
  readonly detailText: string;
}

export interface DuelResolvedOutcome {
  readonly engineKind: DuelEngineKind;
  readonly configSig: string;
  readonly seed: number;
  readonly isCustomSeed: boolean;
  readonly sim2d?: {
    readonly summary: Sim2dSummary;
    readonly replay?: Sim2dReplay;
    readonly viewModel?: Sim2dReplayViewModel;
    readonly kiteSummary: KiteSummary;
    readonly opening: Sim2dOpeningSummary | null;
    readonly replayUnavailable?: boolean;
    readonly activeSim2dMechs?: ReadonlySet<Sim2dSpecialMechId>;
    readonly rowInputs?: { readonly a: readonly Sim2dRowInput[]; readonly b: readonly Sim2dRowInput[] };
  };
  readonly fallbackNotice?: Sim2dFallbackNotice;
  readonly oneFallback?: OneVOneResult;
  readonly groupFallback?: GroupResult;
  readonly mixedFallback?: MixedFightResult;
  readonly stickySummary: DuelSummary | null;
  readonly capCompare?: DuelCapComparison | null;
}

const EPS = 1e-6;

export function buildSim2dRowInput(resolved: Resolved, count: number): Sim2dRowInput {
  return {
    uid: resolved.u.id,
    count,
    pic: resolved.u.pic,
    ...(resolved.u.datClass !== undefined ? { datClass: resolved.u.datClass } : {}),
    fighter: { ...resolved.F, cost: perUnitCost(resolved.training.price.cost, unitTrainCount(resolved.owner)) },
  };
}

function buildSideKite(side: Sim2dSide, summary: Sim2dSummary, rows: readonly Sim2dRowInput[], replay?: Sim2dReplay): SideKiteSummary {
  const raw = summary[side].kite;
  const firstRangedIdx = rows.findIndex((r) => r.fighter.ranged);
  const meleeIndices = rows.flatMap((r, i) => (!r.fighter.ranged ? [i] : []));
  const hadMeleeFront = firstRangedIdx >= 0 && meleeIndices.length > 0;
  const capEv = raw.capHit ? replay?.events.find((e) => e.kind === 'retreat_cap' && e.side === side) : undefined;
  const capHitX = typeof capEv?.x === 'number' && Number.isFinite(capEv.x) ? capEv.x : null;

  const clearedFrontNames: string[] = [];
  let lastClearedMeleeFrontT: number | null = null;
  if (hadMeleeFront) {
    for (const i of meleeIndices) {
      const row = rows[i]!;
      if ((summary[side].rows[i]?.alive ?? 0) !== 0) continue;
      if (!clearedFrontNames.includes(row.fighter.name)) clearedFrontNames.push(row.fighter.name);
      const depEv = replay?.events.find((e) => e.kind === 'row_depleted' && e.side === side && e.rowIndex === i);
      if (depEv && (lastClearedMeleeFrontT === null || depEv.t > lastClearedMeleeFrontT)) lastClearedMeleeFrontT = depEv.t;
    }
  }
  const activatedAt = hadMeleeFront && raw.triggered ? (replay?.events.find((e) => e.kind === 'kite_start' && e.side === side)?.t ?? lastClearedMeleeFrontT) : null;
  const rangedNames = [...new Set(rows.filter((r) => r.fighter.ranged).map((r) => r.fighter.name))];
  const primaryRanged = firstRangedIdx >= 0 ? rows[firstRangedIdx]! : null;
  const rawDelay = primaryRanged ? (primaryRanged.fighter.contact?.attackDelaySeconds ?? primaryRanged.fighter.contact?.firstHitDelay ?? 0) : 0;
  const attackDelaySeconds = primaryRanged ? Math.max(0, Math.min(rawDelay, primaryRanged.fighter.rof)) : 0;

  return {
    enabled: raw.enabled, triggered: raw.triggered, retreated: raw.retreated, retreatCap: RETREAT_CAP,
    capHit: raw.capHit, capHitAt: raw.capHitAt, capHitX, activatedAt, clearedFrontNames,
    rangedName: rangedNames.join('、'), attackDelaySeconds, moveWindowSeconds: primaryRanged ? Math.max(0, primaryRanged.fighter.rof - attackDelaySeconds) : 0, hadMeleeFront,
  };
}

export const buildSim2dKiteSummary = (summary: Sim2dSummary, aRows: readonly Sim2dRowInput[], bRows: readonly Sim2dRowInput[], replay?: Sim2dReplay): KiteSummary => ({
  a: buildSideKite('a', summary, aRows, replay),
  b: buildSideKite('b', summary, bRows, replay),
  disengagedAt: summary.keyTimes.disengagedAt,
});

export const deriveSim2dOpeningSummary = (summary: Sim2dSummary): Sim2dOpeningSummary | null => summary.opening ?? null;

export function resolveOpeningVolleyAt(opening: Sim2dOpeningSummary | null, t: number): number {
  if (!opening || opening.volleys <= 0 || !opening.volleyTimes.length || t < opening.startAt - EPS || t >= opening.endAt - EPS) return 0;
  let volley = 0;
  for (const vt of opening.volleyTimes) { if (vt <= t + EPS) volley++; else break; }
  return volley;
}

export function formatSim2dFallback(fb: Sim2dFallback, na: number, nb: number): Sim2dFallbackNotice {
  const isOver = fb.reason === 'over-unit-cap';
  return {
    kind: isOver ? 'over-unit-cap' : 'static-fallback',
    reason: fb.reason,
    limit: isOver ? (fb.limit ?? SIM2D_MAX_PER_SIDE) : SIM2D_MAX_PER_SIDE,
    na, nb,
    ...(fb.side ? { side: fb.side } : {}),
    detailText: fb.message,
  };
}

export function formatSim2dWorkerErrorFallback(message: string, na: number, nb: number, isTimeout?: boolean): Sim2dFallbackNotice {
  const detailText = message || '2D 后台推演异常，已自动回落快速解析引擎。';
  return { kind: 'worker-error', reason: 'worker-error', isTimeout: isTimeout ?? /超时|timeout/i.test(detailText), limit: SIM2D_MAX_PER_SIDE, na, nb, detailText };
}

export type Sim2dGroupTimelinePoint = readonly [t: number, aAlive: number, bAlive: number, aMounted: number, bMounted: number];
export interface Sim2dGroupTimelineSeries { readonly points: readonly Sim2dGroupTimelinePoint[]; readonly aHasDismount: boolean; readonly bHasDismount: boolean }

export function buildSim2dGroupTimelineMounted(replay: Sim2dReplay): Sim2dGroupTimelineSeries {
  const { frameCount, aRowCount, bRowCount, unitCount, times, rowAlive, unitFrames, units } = replay;
  const totalRows = aRowCount + bRowCount;
  const aDisIdx: number[] = [], bDisIdx: number[] = [];
  for (let i = 0; i < units.length; i++) {
    const u = units[i]!;
    if (u.isDynamicSpawn && u.spawnKind === 'dismount') (u.side === 'a' ? aDisIdx : bDisIdx).push(i);
  }
  const countAlive = (idxs: number[], uBase: number) => {
    let n = 0;
    for (const idx of idxs) {
      const st = unitFrames[(uBase + idx) * SIM2D_UNIT_FRAME_STRIDE + 4];
      if (st !== SIM2D_UNIT_STATE.Dead && st !== SIM2D_UNIT_STATE.Unborn) n++;
    }
    return n;
  };
  const points: Sim2dGroupTimelinePoint[] = [];
  let prevA = -1, prevB = -1, prevAM = -1, prevBM = -1;
  for (let f = 0; f < frameCount; f++) {
    const base = f * totalRows, uBase = f * unitCount;
    let aAlive = 0, bAlive = 0;
    for (let i = 0; i < aRowCount; i++) aAlive += rowAlive[base + i] ?? 0;
    for (let i = 0; i < bRowCount; i++) bAlive += rowAlive[base + aRowCount + i] ?? 0;
    const aMounted = Math.max(0, aAlive - countAlive(aDisIdx, uBase));
    const bMounted = Math.max(0, bAlive - countAlive(bDisIdx, uBase));
    if (f === 0 || f === frameCount - 1 || aAlive !== prevA || bAlive !== prevB || aMounted !== prevAM || bMounted !== prevBM) {
      points.push([times[f] ?? 0, aAlive, bAlive, aMounted, bMounted]);
      prevA = aAlive; prevB = bAlive; prevAM = aMounted; prevBM = bMounted;
    }
  }
  return { points, aHasDismount: aDisIdx.length > 0, bHasDismount: bDisIdx.length > 0 };
}

export function buildSim2dGroupTimeline(replay: Sim2dReplay): [number, number, number][] {
  const pts = buildSim2dGroupTimelineMounted(replay).points;
  const out: [number, number, number][] = [];
  let prevA = -1, prevB = -1;
  for (let i = 0; i < pts.length; i++) {
    const [t, a, b] = pts[i]!;
    if (i === 0 || i === pts.length - 1 || a !== prevA || b !== prevB) { out.push([t, a, b]); prevA = a; prevB = b; }
  }
  return out;
}

function sim2dOneHitDropTimes(replay: Sim2dReplay, attackerSide: Sim2dSide): number[] {
  const defenderIdx = replay.units.findIndex((u) => u.side !== attackerSide);
  if (defenderIdx < 0 || replay.frameCount <= 1) return [];
  const { frameCount, unitCount, times, unitFrames } = replay;
  const raw: number[] = [];
  let prevHpRatio = unitFrames[defenderIdx * SIM2D_UNIT_FRAME_STRIDE + 3] ?? 1;
  for (let f = 1; f < frameCount; f++) {
    const hpRatio = unitFrames[(f * unitCount + defenderIdx) * SIM2D_UNIT_FRAME_STRIDE + 3] ?? 0;
    if (hpRatio < prevHpRatio - EPS) raw.push(times[f] ?? 0);
    prevHpRatio = hpRatio;
  }
  return raw;
}

export const countSim2dOneHitDrops = (replay: Sim2dReplay, attackerSide: Sim2dSide) => sim2dOneHitDropTimes(replay, attackerSide).length;

export function sampleSim2dOneHitTimes(replay: Sim2dReplay, attackerSide: Sim2dSide, maxHits = 60): number[] {
  const raw = sim2dOneHitDropTimes(replay, attackerSide);
  if (raw.length <= maxHits) return raw;
  return Array.from({ length: maxHits }, (_, i) => raw[Math.round((i / (maxHits - 1)) * (raw.length - 1))]!);
}

export function computeSim2dEngagedSeconds(replay: Sim2dReplay, side: Sim2dSide, rowIndex: number): number {
  const { frameCount, unitCount, times, unitFrames, units } = replay;
  if (frameCount <= 1) return 0;
  const indices = units.flatMap((u, i) => (u.side === side && u.rowIndex === rowIndex ? [i] : []));
  if (!indices.length) return 0;
  let total = 0;
  for (let f = 1; f < frameCount; f++) {
    const dt = Math.max(0, (times[f] ?? 0) - (times[f - 1] ?? 0));
    if (dt <= 0) continue;
    let active = 0;
    const frameBase = f * unitCount;
    for (const uIdx of indices) {
      const st = unitFrames[(frameBase + uIdx) * SIM2D_UNIT_FRAME_STRIDE + 4];
      if (st === SIM2D_UNIT_STATE.Windup || st === SIM2D_UNIT_STATE.Attacking) active++;
    }
    total += active * dt;
  }
  return total;
}

export function nextRandomSeed(prevSeed: number): number {
  const MIN = 1000, SPAN = 999000;
  const pick = () => {
    if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
      const buf = new Uint32Array(1);
      crypto.getRandomValues(buf);
      return MIN + (buf[0]! % SPAN);
    }
    return MIN + Math.floor(Math.random() * SPAN);
  };
  for (let i = 0; i < 16; i++) {
    const c = pick();
    if (c !== prevSeed && c !== SIM2D_DEFAULT_SEED) return c;
  }
  const fb = ((prevSeed + 7919) % SPAN) + MIN;
  return fb === SIM2D_DEFAULT_SEED ? fb + 1 : fb;
}

export function formatShareBuildingTag(
  aSummary: Pick<Sim2dSideSummary, 'buildings'> | undefined,
  bSummary: Pick<Sim2dSideSummary, 'buildings'> | undefined,
): string | undefined {
  const aB = aSummary?.buildings ?? [], bB = bSummary?.buildings ?? [];
  if (!aB.length && !bB.length) return undefined;
  const unitWord = aB.length > 0 && bB.length > 0 ? '建' : '建筑';
  const seg = (prefix: 'A' | 'B', list: readonly NonNullable<Sim2dSideSummary['buildings']>[number][]) => {
    if (!list.length) return '';
    const gar = list.reduce((s, x) => s + x.garrisonInitial, 0), relic = list.reduce((s, x) => s + x.relicCount, 0);
    return `${prefix}${list.length}${unitWord}${gar > 0 ? `${gar}驻` : relic > 0 ? `${relic}圣` : ''}`;
  };
  return [seg('A', aB), seg('B', bB)].filter(Boolean).join('·');
}

export function formatShareSideWithBuildings(side: Pick<Sim2dSideSummary, 'buildings' | 'rows' | 'garrison'>): string {
  const bList = side.buildings ?? [];
  const bAlive = bList.filter((b) => b.alive).length;
  const unitAlive = side.rows.reduce((s, r) => s + r.alive, 0) + (side.garrison ?? []).reduce((s, g) => s + g.alive, 0);
  const unitInit = side.rows.reduce((s, r) => s + r.initial, 0) + (side.garrison ?? []).reduce((s, g) => s + g.initial, 0);
  return unitInit <= 0 ? `${bAlive}/${bList.length}建` : `${bAlive}/${bList.length}建 · ${unitAlive}兵`;
}
