/**
 * issue 2016：#/duel 与 2D 确定性物理引擎之间的纯逻辑适配器（零 React、零 DOM）。
 */
import { RETREAT_CAP, type KiteSummary, type SideKiteSummary } from '../../../domain/contactKite';
import type { GroupResult, OneVOneResult } from '../../../domain/duel';
import type { MixedFightResult } from '../../../domain/mixedFight';
import {
  SIM2D_DEFAULT_SEED,
  SIM2D_MAX_BATCH_RUNS,
  SIM2D_MAX_PER_SIDE,
  SIM2D_UNIT_FRAME_STRIDE,
  SIM2D_UNIT_STATE,
  type Sim2dFallback,
  type Sim2dFallbackReason,
  type Sim2dReplay,
  type Sim2dRowInput,
  type Sim2dSide,
  type Sim2dSideSummary,
  type Sim2dSpecialMechId,
  type Sim2dSummary,
} from '../../../domain/sim2d/types';
import { perUnitCost, unitTrainCount } from '../../../domain/trainBatch';
import type { Resolved } from './duelSide';
import type { DuelSummary } from './duelSummary';
import type { Sim2dReplayViewModel } from './sim2dViewModel';

export const DUEL_SIM2D_BATCH_RUNS = Math.min(10, SIM2D_MAX_BATCH_RUNS);

export type DuelEngineKind = 'sim2d' | 'analytic-fallback' | 'static-fallback';

export const MIXED_ENGINE_MODEL_LABEL: Readonly<Record<DuelEngineKind, string>> = {
  sim2d: '2D 逐单位仿真',
  'analytic-fallback': '快速解析',
  'static-fallback': '静态对照',
};

export interface Sim2dOpeningSummary {
  readonly side: Sim2dSide;
  readonly volleys: number;
  readonly duration: number;
}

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
  };
  readonly fallbackNotice?: Sim2dFallbackNotice;
  readonly oneFallback?: OneVOneResult;
  readonly groupFallback?: GroupResult;
  readonly mixedFallback?: MixedFightResult;
  readonly stickySummary: DuelSummary | null;
}

const EPS = 1e-6;

/** 将 Resolved 转换为 Sim2dRowInput，单价按 perUnitCost 与 TradeRow 严格同口径折算。 */
export function buildSim2dRowInput(resolved: Resolved, count: number): Sim2dRowInput {
  const trainCount = unitTrainCount(resolved.owner);
  const unitCost = perUnitCost(resolved.training.price.cost, trainCount);
  return {
    uid: resolved.u.id,
    count,
    pic: resolved.u.pic,
    ...(resolved.u.datClass !== undefined ? { datClass: resolved.u.datClass } : {}),
    fighter: {
      ...resolved.F,
      cost: unitCost,
    },
  };
}

function buildSideKite(side: Sim2dSide, summary: Sim2dSummary, rows: readonly Sim2dRowInput[], replay?: Sim2dReplay): SideKiteSummary {
  const raw = summary[side].kite;
  const firstRangedIdx = rows.findIndex((r) => r.fighter.ranged);
  const meleeIndices: number[] = [];
  for (let i = 0; i < rows.length; i++) {
    if (!rows[i]!.fighter.ranged) meleeIndices.push(i);
  }
  const hadMeleeFront = firstRangedIdx >= 0 && meleeIndices.length > 0;

  let capHitX: number | null = null;
  if (raw.capHit && replay) {
    const capEv = replay.events.find((e) => e.kind === 'retreat_cap' && e.side === side);
    if (capEv && typeof capEv.x === 'number' && Number.isFinite(capEv.x)) {
      capHitX = capEv.x;
    }
  }

  const clearedFrontNames: string[] = [];
  let lastClearedMeleeFrontT: number | null = null;
  if (hadMeleeFront) {
    for (const i of meleeIndices) {
      const row = rows[i]!;
      if (!row.fighter.ranged && (summary[side].rows[i]?.alive ?? 0) === 0) {
        if (!clearedFrontNames.includes(row.fighter.name)) {
          clearedFrontNames.push(row.fighter.name);
        }
        if (replay) {
          const depEv = replay.events.find((e) => e.kind === 'row_depleted' && e.side === side && e.rowIndex === i);
          if (depEv && (lastClearedMeleeFrontT === null || depEv.t > lastClearedMeleeFrontT)) {
            lastClearedMeleeFrontT = depEv.t;
          }
        }
      }
    }
  }

  let activatedAt: number | null = null;
  if (hadMeleeFront && raw.triggered) {
    const kiteEv = replay?.events.find((e) => e.kind === 'kite_start' && e.side === side);
    activatedAt = kiteEv ? kiteEv.t : lastClearedMeleeFrontT;
  }

  const rangedNames: string[] = [];
  for (const row of rows) {
    if (row.fighter.ranged && !rangedNames.includes(row.fighter.name)) {
      rangedNames.push(row.fighter.name);
    }
  }

  const primaryRanged = firstRangedIdx >= 0 ? rows[firstRangedIdx]! : null;
  const rawDelay = primaryRanged ? (primaryRanged.fighter.contact?.attackDelaySeconds ?? primaryRanged.fighter.contact?.firstHitDelay ?? 0) : 0;
  const attackDelaySeconds = primaryRanged ? Math.max(0, Math.min(rawDelay, primaryRanged.fighter.rof)) : 0;
  const moveWindowSeconds = primaryRanged ? Math.max(0, primaryRanged.fighter.rof - attackDelaySeconds) : 0;

  return {
    enabled: raw.enabled,
    triggered: raw.triggered,
    retreated: raw.retreated,
    retreatCap: RETREAT_CAP,
    capHit: raw.capHit,
    capHitAt: raw.capHitAt,
    capHitX,
    activatedAt,
    clearedFrontNames,
    rangedName: rangedNames.join('、'),
    attackDelaySeconds,
    moveWindowSeconds,
    hadMeleeFront,
  };
}

/** 13 字段完整拉扯摘要适配器（零修改 issue 2015 引擎契约，100% 复用 KiteSummaryCard）。 */
export function buildSim2dKiteSummary(
  summary: Sim2dSummary,
  aRows: readonly Sim2dRowInput[],
  bRows: readonly Sim2dRowInput[],
  replay?: Sim2dReplay,
): KiteSummary {
  return {
    a: buildSideKite('a', summary, aRows, replay),
    b: buildSideKite('b', summary, bRows, replay),
    disengagedAt: summary.keyTimes.disengagedAt,
  };
}

/** 同源推导单侧远程先手轮次（按 shotsFired 与盲区/近战接敌截断约束，1v1 结论行与回放共用）。 */
export function deriveSim2dOpeningSummary(
  summary: Sim2dSummary,
  aRows: readonly Sim2dRowInput[],
  bRows: readonly Sim2dRowInput[],
  blindEnterAt?: Partial<Record<Sim2dSide, number | null>>,
): Sim2dOpeningSummary | null {
  const { firstFireAt, firstFireSide, meleeContactAt } = summary.keyTimes;
  if (firstFireAt === null || (firstFireSide !== 'a' && firstFireSide !== 'b')) return null;
  const rows = firstFireSide === 'a' ? aRows : bRows;
  const rangedIndices: number[] = [];
  for (let i = 0; i < rows.length; i++) {
    if (rows[i]!.fighter.ranged) rangedIndices.push(i);
  }
  if (meleeContactAt !== null && firstFireAt >= meleeContactAt - EPS) return null;

  const sideSummary = summary[firstFireSide];
  let sideShotsFired = 0;
  let minRof = Infinity;
  let minDelay = Infinity;
  if (rangedIndices.length > 0) {
    for (const idx of rangedIndices) {
      sideShotsFired += sideSummary.rows[idx]?.shotsFired ?? 0;
      const f = rows[idx]!.fighter;
      if (f.rof > 0 && f.rof < minRof) minRof = f.rof;
      const d = f.contact?.attackDelaySeconds ?? f.contact?.firstHitDelay ?? 0;
      if (d < minDelay) minDelay = d;
    }
  } else {
    const firingBldgs = (sideSummary.buildings ?? []).filter((b) => b.shotsFired > 0);
    if (!firingBldgs.length) return null;
    for (const b of firingBldgs) sideShotsFired += b.shotsFired;
    minRof = 2;
    minDelay = 0;
  }
  if (sideShotsFired <= 0 || !Number.isFinite(minRof) || minRof <= 0) return null;

  const blindAt = blindEnterAt?.[firstFireSide] ?? null;
  const openingEnd = Math.min(meleeContactAt ?? summary.duration, blindAt ?? Infinity);
  const duration = Math.max(0, openingEnd - firstFireAt);
  const effDelay = Number.isFinite(minDelay) ? Math.max(0, minDelay) : 0;
  const estimated = Math.max(1, Math.floor(Math.max(0, duration - effDelay + EPS) / minRof) + 1);
  const volleys = Math.min(sideShotsFired, estimated);
  return { side: firstFireSide, volleys, duration };
}

export function formatSim2dFallback(fb: Sim2dFallback, na: number, nb: number): Sim2dFallbackNotice {
  if (fb.reason === 'over-unit-cap') {
    return {
      kind: 'over-unit-cap',
      reason: fb.reason,
      limit: fb.limit ?? SIM2D_MAX_PER_SIDE,
      na,
      nb,
      ...(fb.side ? { side: fb.side } : {}),
      detailText: fb.message,
    };
  }
  return {
    kind: 'static-fallback',
    reason: fb.reason,
    limit: SIM2D_MAX_PER_SIDE,
    na,
    nb,
    ...(fb.side ? { side: fb.side } : {}),
    detailText: fb.message,
  };
}

export function formatSim2dWorkerErrorFallback(message: string, na: number, nb: number, isTimeout?: boolean): Sim2dFallbackNotice {
  const detailText = message || '2D 后台推演异常，已自动回落快速解析引擎。';
  return {
    kind: 'worker-error',
    reason: 'worker-error',
    isTimeout: isTimeout ?? /超时|timeout/i.test(detailText),
    limit: SIM2D_MAX_PER_SIDE,
    na,
    nb,
    detailText,
  };
}

/** 从 2D 帧缓冲抽取群战存活阶梯线 [t, aAlive, bAlive][]。 */
export function buildSim2dGroupTimeline(replay: Sim2dReplay): [number, number, number][] {
  const { frameCount, aRowCount, bRowCount, times, rowAlive } = replay;
  const totalRows = aRowCount + bRowCount;
  const out: [number, number, number][] = [];
  let prevA = -1;
  let prevB = -1;
  for (let f = 0; f < frameCount; f++) {
    const base = f * totalRows;
    let aAlive = 0;
    let bAlive = 0;
    for (let i = 0; i < aRowCount; i++) aAlive += rowAlive[base + i] ?? 0;
    for (let i = 0; i < bRowCount; i++) bAlive += rowAlive[base + aRowCount + i] ?? 0;
    if (f === 0 || f === frameCount - 1 || aAlive !== prevA || bAlive !== prevB) {
      out.push([times[f] ?? 0, aAlive, bAlive]);
      prevA = aAlive;
      prevB = bAlive;
    }
  }
  return out;
}

export type Sim2dGroupTimelinePoint = readonly [t: number, aAlive: number, bAlive: number, aMounted: number, bMounted: number];

export interface Sim2dGroupTimelineSeries {
  readonly points: readonly Sim2dGroupTimelinePoint[];
  readonly aHasDismount: boolean;
  readonly bHasDismount: boolean;
}

/** issue 2027：从 2D 帧缓冲抽取含骑乘存活轨迹的群战阶梯线（不改原 buildSim2dGroupTimeline 3 元组签名）。 */
export function buildSim2dGroupTimelineMounted(replay: Sim2dReplay): Sim2dGroupTimelineSeries {
  const { frameCount, aRowCount, bRowCount, unitCount, times, rowAlive, unitFrames, units } = replay;
  const totalRows = aRowCount + bRowCount;
  const aDisIdx: number[] = [];
  const bDisIdx: number[] = [];
  for (let i = 0; i < units.length; i++) {
    const u = units[i]!;
    if (!u.isDynamicSpawn || u.spawnKind !== 'dismount') continue;
    if (u.side === 'a') aDisIdx.push(i);
    else bDisIdx.push(i);
  }
  const aHasDismount = aDisIdx.length > 0;
  const bHasDismount = bDisIdx.length > 0;
  const points: Sim2dGroupTimelinePoint[] = [];
  let prevA = -1,
    prevB = -1,
    prevAM = -1,
    prevBM = -1;
  for (let f = 0; f < frameCount; f++) {
    const base = f * totalRows;
    let aAlive = 0;
    let bAlive = 0;
    for (let i = 0; i < aRowCount; i++) aAlive += rowAlive[base + i] ?? 0;
    for (let i = 0; i < bRowCount; i++) bAlive += rowAlive[base + aRowCount + i] ?? 0;
    let aDis = 0;
    let bDis = 0;
    const uBase = f * unitCount;
    for (let i = 0; i < aDisIdx.length; i++) {
      const st = unitFrames[(uBase + aDisIdx[i]!) * SIM2D_UNIT_FRAME_STRIDE + 4];
      if (st !== SIM2D_UNIT_STATE.Dead && st !== SIM2D_UNIT_STATE.Unborn) aDis++;
    }
    for (let i = 0; i < bDisIdx.length; i++) {
      const st = unitFrames[(uBase + bDisIdx[i]!) * SIM2D_UNIT_FRAME_STRIDE + 4];
      if (st !== SIM2D_UNIT_STATE.Dead && st !== SIM2D_UNIT_STATE.Unborn) bDis++;
    }
    const aMounted = Math.max(0, aAlive - aDis);
    const bMounted = Math.max(0, bAlive - bDis);
    if (f === 0 || f === frameCount - 1 || aAlive !== prevA || bAlive !== prevB || aMounted !== prevAM || bMounted !== prevBM) {
      points.push([times[f] ?? 0, aAlive, bAlive, aMounted, bMounted]);
      prevA = aAlive;
      prevB = bAlive;
      prevAM = aMounted;
      prevBM = bMounted;
    }
  }
  return { points, aHasDismount, bHasDismount };
}

/** 从 2D 1v1 帧缓冲按对手血量阶降抽取攻击命中时刻点（最多 maxHits 个）。 */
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

export function countSim2dOneHitDrops(replay: Sim2dReplay, attackerSide: Sim2dSide): number {
  return sim2dOneHitDropTimes(replay, attackerSide).length;
}

export function sampleSim2dOneHitTimes(replay: Sim2dReplay, attackerSide: Sim2dSide, maxHits = 60): number[] {
  const raw = sim2dOneHitDropTimes(replay, attackerSide);
  if (raw.length <= maxHits) return raw;
  const out: number[] = [];
  for (let i = 0; i < maxHits; i++) {
    const idx = Math.round((i / (maxHits - 1)) * (raw.length - 1));
    out.push(raw[idx]!);
  }
  return out;
}

/** 积分指定侧指定行的交战单位·秒（Windup 或 Attacking 状态）。 */
export function computeSim2dEngagedSeconds(replay: Sim2dReplay, side: Sim2dSide, rowIndex: number): number {
  const { frameCount, unitCount, times, unitFrames, units } = replay;
  if (frameCount <= 1) return 0;
  const indices: number[] = [];
  for (let i = 0; i < units.length; i++) {
    const u = units[i]!;
    if (u.side === side && u.rowIndex === rowIndex) indices.push(i);
  }
  if (!indices.length) return 0;
  let total = 0;
  for (let f = 1; f < frameCount; f++) {
    const dt = Math.max(0, (times[f] ?? 0) - (times[f - 1] ?? 0));
    if (dt <= 0) continue;
    let active = 0;
    const frameBase = f * unitCount;
    for (const uIdx of indices) {
      const stateCode = unitFrames[(frameBase + uIdx) * SIM2D_UNIT_FRAME_STRIDE + 4];
      if (stateCode === SIM2D_UNIT_STATE.Windup || stateCode === SIM2D_UNIT_STATE.Attacking) {
        active++;
      }
    }
    total += active * dt;
  }
  return total;
}

/** 生成 1000..999999 的随机正整数复试种子（排除 prevSeed 与默认固定种子）。 */
export function nextRandomSeed(prevSeed: number): number {
  const MIN = 1000;
  const SPAN = 999000;
  const pick = (): number => {
    if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
      const buf = new Uint32Array(1);
      crypto.getRandomValues(buf);
      return MIN + (buf[0]! % SPAN);
    }
    return MIN + Math.floor(Math.random() * SPAN);
  };
  for (let i = 0; i < 16; i++) {
    const candidate = pick();
    if (candidate !== prevSeed && candidate !== SIM2D_DEFAULT_SEED) return candidate;
  }
  const fallback = ((prevSeed + 7919) % SPAN) + MIN;
  return fallback === SIM2D_DEFAULT_SEED ? fallback + 1 : fallback;
}

/** 构造 1200x630 分享图底注用的精简阵地建筑标签（如 A2建筑25驻 / A1建10驻·B1建）；零建筑时返回 undefined。 */
export function formatShareBuildingTag(
  aSummary: Pick<Sim2dSideSummary, 'buildings'> | undefined,
  bSummary: Pick<Sim2dSideSummary, 'buildings'> | undefined,
): string | undefined {
  const aB = aSummary?.buildings ?? [];
  const bB = bSummary?.buildings ?? [];
  if (!aB.length && !bB.length) return undefined;
  const bothSides = aB.length > 0 && bB.length > 0;
  const sideSeg = (prefix: 'A' | 'B', list: readonly NonNullable<Sim2dSideSummary['buildings']>[number][]) => {
    if (!list.length) return '';
    const gar = list.reduce((s, x) => s + x.garrisonInitial, 0);
    const relic = list.reduce((s, x) => s + x.relicCount, 0);
    const unitWord = bothSides ? '建' : '建筑';
    const garPart = gar > 0 ? `${gar}驻` : relic > 0 ? `${relic}圣` : '';
    return `${prefix}${list.length}${unitWord}${garPart}`;
  };
  return [sideSeg('A', aB), sideSeg('B', bB)].filter(Boolean).join('·');
}

/** 含防御建筑时的分享图单方存活指标卡（如 2/2建 · 18兵 或纯建筑 1/1建）。 */
export function formatShareSideWithBuildings(side: Pick<Sim2dSideSummary, 'buildings' | 'rows' | 'garrison'>): string {
  const bList = side.buildings ?? [];
  const bAlive = bList.filter((b) => b.alive).length;
  const bInit = bList.length;
  const unitAlive = side.rows.reduce((s, r) => s + r.alive, 0) + (side.garrison ?? []).reduce((s, g) => s + g.alive, 0);
  const unitInit = side.rows.reduce((s, r) => s + r.initial, 0) + (side.garrison ?? []).reduce((s, g) => s + g.initial, 0);
  if (unitInit <= 0) return `${bAlive}/${bInit}建`;
  return `${bAlive}/${bInit}建 · ${unitAlive}兵`;
}
