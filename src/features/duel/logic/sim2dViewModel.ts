/**
 * issue 2016：2D 战场回放视图模型、11 级顶栏阶段状态机与逐帧指标读取。
 */
import { costSum } from '../../../domain/duel';
import {
  SIM2D_SPECIAL_MECH_ORDER,
  SIM2D_UNIT_FRAME_STRIDE,
  SIM2D_UNIT_STATE,
  type Sim2dReplay,
  type Sim2dRowInput,
  type Sim2dSide,
  type Sim2dSpecialMechId,
  type Sim2dSummary,
} from '../../../domain/sim2d/types';
import { weightedCost } from '../../../domain/weightedCost';
import type { IconName } from '../../../shared/ui/Icon';
import type { DuelBattleEnvView } from './duelEnvView';
import { deriveSim2dOpeningSummary, type Sim2dOpeningSummary } from './sim2dAdapter';
import { alignEventFrame, buildReplayMarkersAndBanners, buildRetreatCapLines, buildSideSpecialPills, scanBlindZoneFrames } from './sim2dViewModelHelpers';
import { collectStatusLegendMechs } from './sim2dViewModelStatus';

export { alignEventFrame };
export type Sim2dReplayKind = 'one' | 'group' | 'mixed';

export type Sim2dMarkerKind =
  | 'start'
  | 'opening-start'
  | 'first-fire'
  | 'melee-contact'
  | 'first-kill'
  | 'first-dismount'
  | 'first-shield-break'
  | 'first-melee-shield-break'
  | 'first-charge-hit'
  | 'aura-source-lost'
  | 'first-low-hp-transform'
  | 'first-death-heal'
  | 'first-ranged-charge'
  | 'min-range-enter'
  | 'row-cleared'
  | 'kite-start'
  | 'retreat-cap'
  | 'disengaged'
  | 'end';

export interface Sim2dReplayMarker {
  readonly id: string;
  readonly kind: Sim2dMarkerKind;
  readonly frameIndex: number;
  readonly t: number;
  readonly label: string;
  readonly side?: Sim2dSide;
  readonly rowIndex?: number;
}

export interface Sim2dPhaseInfo {
  readonly label: string;
  readonly tone: 'link' | 'warn' | 'bad' | 'good';
  readonly icon: IconName;
}

export interface Sim2dRetreatCapLine {
  readonly side: Sim2dSide;
  readonly x: number;
  readonly hit: boolean;
}

export interface Sim2dRowMeta {
  readonly side: Sim2dSide;
  readonly rowIndex: number;
  readonly uid: number;
  readonly name: string;
  readonly initial: number;
  readonly maxHpTotal: number;
  readonly unitCostTotal: number;
  readonly unitWeightedCost: number;
  readonly ranged: boolean;
  readonly rng: number;
  readonly minRange: number;
  readonly clearedAt: number | null;
  readonly hasDismount: boolean;
}

export interface Sim2dClearedBanner {
  readonly side: Sim2dSide;
  readonly rowIndex: number;
  readonly tag: string;
  readonly name: string;
  readonly initial: number;
  readonly t: number;
}

export interface Sim2dSideSpecialPill {
  readonly key: string;
  readonly label: string;
  readonly tone: 'good' | 'warn' | 'bad' | 'link' | 'neutral';
}

export interface Sim2dSideFrameMetrics {
  readonly alive: number;
  readonly initial: number;
  readonly dead: number;
  readonly hp: number;
  readonly maxHp: number;
  readonly aliveMaxHp: number;
  readonly dismountedAlive: number;
  readonly dismountedTotal: number;
  readonly mountedAlive: number;
  readonly lostTotal: number;
  readonly lostWeighted: number;
  readonly mountedLostTotal: number;
  readonly mountedLostWeighted: number;
  readonly engaged: number;
  readonly moving: number;
  readonly blind: boolean;
  readonly blindMinRange: number | null;
  readonly specialPills: readonly Sim2dSideSpecialPill[];
  readonly rows: readonly {
    readonly uid: number;
    readonly name: string;
    readonly initial: number;
    readonly alive: number;
    readonly hp: number;
    readonly maxHp: number;
    readonly hasDismount: boolean;
    readonly dismountedAlive: number;
    readonly dismountedTotal: number;
    readonly mountedAlive: number;
    readonly engaged: number;
    readonly moving: number;
    readonly cleared: boolean;
    readonly clearedAt: number | null;
  }[];
}

export interface Sim2dFrameMetrics {
  readonly frameIndex: number;
  readonly t: number;
  readonly phase: Sim2dPhaseInfo;
  readonly openingSide: Sim2dSide | null;
  readonly openingVolley: number;
  readonly blindSide: Sim2dSide | 'both' | null;
  readonly blindMinRange: number | null;
  readonly a: Sim2dSideFrameMetrics;
  readonly b: Sim2dSideFrameMetrics;
  readonly clearedBanners: readonly Sim2dClearedBanner[];
  readonly activeMarkerIndex: number;
}

export interface Sim2dReplayViewModel {
  readonly kind: Sim2dReplayKind;
  readonly summary: Sim2dSummary;
  readonly replay: Sim2dReplay;
  readonly aCivZh: string;
  readonly bCivZh: string;
  readonly aRows: readonly Sim2dRowMeta[];
  readonly bRows: readonly Sim2dRowMeta[];
  readonly aInitial: number;
  readonly bInitial: number;
  readonly aMaxHp: number;
  readonly bMaxHp: number;
  readonly hasRangedOrAoe: boolean;
  readonly allMelee: boolean;
  readonly opening: Sim2dOpeningSummary | null;
  readonly openingEndAt: number | null;
  readonly openingMinRof: number;
  readonly openingEffDelay: number;
  readonly markers: readonly Sim2dReplayMarker[];
  readonly deathTimes: Float64Array;
  readonly unitMinRanges: Float32Array;
  readonly blindUnitMask: Uint8Array;
  readonly frameBlindSide: readonly (Sim2dSide | 'both' | null)[];
  readonly frameBlindMinRange: readonly (number | null)[];
  readonly retreatCapLines: readonly Sim2dRetreatCapLine[];
  readonly nonLastRowClearedTimes: readonly number[];
  readonly clearedBannersAll: readonly Sim2dClearedBanner[];
  readonly activeLegendMechs: readonly Sim2dSpecialMechId[];
  readonly hasHussiteCoverA: boolean;
  readonly hasHussiteCoverB: boolean;
  readonly auraLabelA: string | null;
  readonly auraLabelB: string | null;
  readonly formationKindA: 'monaspa' | 'coiled-serpent' | 'shield-wall' | null;
  readonly formationKindB: 'monaspa' | 'coiled-serpent' | 'shield-wall' | null;
  readonly envView?: DuelBattleEnvView;
}

const EPS = 1e-6;

function auraShortLabelOf(rows: readonly Sim2dRowInput[]): string | null {
  for (const r of rows) {
    const kind = r.special?.unitAura?.kind;
    if (!kind) continue;
    if (kind === 'centurion' || kind === 'elite-centurion') return '百夫长光环';
    if (kind === 'caocao') return '曹操攻速光环';
    if (kind === 'liubei') return '刘备回血光环';
    if (kind === 'sunjian') return '孙坚移速光环';
  }
  return null;
}

function formationKindOf(rows: readonly Sim2dRowInput[]): 'monaspa' | 'coiled-serpent' | 'shield-wall' | null {
  for (const r of rows) {
    const kind = r.special?.formationAura?.kind;
    if (kind) return kind;
  }
  return null;
}

/** 二分查找最接近时刻 t 的帧索引。 */
export function findSim2dFrameIndex(times: Float64Array, t: number): number {
  const n = times.length;
  if (n <= 1) return 0;
  if (!Number.isFinite(t) || t <= 0) return 0;
  if (t >= (times[n - 1] ?? 0) - EPS) return n - 1;
  let lo = 0;
  let hi = n - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >>> 1;
    if ((times[mid] ?? 0) <= t + EPS) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

export function buildSim2dReplayViewModel(params: {
  kind: Sim2dReplayKind;
  summary: Sim2dSummary;
  replay: Sim2dReplay;
  aRows: readonly Sim2dRowInput[];
  bRows: readonly Sim2dRowInput[];
  aCivZh: string;
  bCivZh: string;
  envView?: DuelBattleEnvView;
}): Sim2dReplayViewModel {
  const { kind, summary, replay, aRows, bRows, aCivZh, bCivZh, envView } = params;
  const clearedByKey = new Map<string, number>();
  for (const ev of replay.events) {
    if (ev.kind === 'row_depleted' && (ev.side === 'a' || ev.side === 'b') && ev.rowIndex !== undefined) {
      const f = alignEventFrame(replay.times, ev.t);
      const key = `${ev.side}:${ev.rowIndex}`;
      if (!clearedByKey.has(key)) clearedByKey.set(key, replay.times[f] ?? ev.t);
    }
  }
  const totalRowsAll = replay.aRowCount + replay.bRowCount;
  const peakRowHp = new Float64Array(totalRowsAll);
  let peakSideHpA = 0;
  let peakSideHpB = 0;
  for (let f = 0; f < replay.frameCount; f++) {
    const base = f * totalRowsAll;
    let sumA = 0;
    let sumB = 0;
    for (let i = 0; i < replay.aRowCount; i++) {
      const h = replay.rowHp[base + i] ?? 0;
      if (h > peakRowHp[i]!) peakRowHp[i] = h;
      sumA += h;
    }
    for (let i = 0; i < replay.bRowCount; i++) {
      const flat = replay.aRowCount + i;
      const h = replay.rowHp[base + flat] ?? 0;
      if (h > peakRowHp[flat]!) peakRowHp[flat] = h;
      sumB += h;
    }
    if (sumA > peakSideHpA) peakSideHpA = sumA;
    if (sumB > peakSideHpB) peakSideHpB = sumB;
  }

  const mapRows = (side: Sim2dSide, src: readonly Sim2dRowInput[], flatOffset: number): Sim2dRowMeta[] =>
    src.map((r, i) => ({
      side,
      rowIndex: i,
      uid: r.uid,
      name: r.fighter.name,
      initial: r.count,
      maxHpTotal: Math.max(summary[side].rows[i]?.maxHpTotal ?? r.count * r.fighter.hp, peakRowHp[flatOffset + i] ?? 0),
      unitCostTotal: costSum(r.fighter.cost),
      unitWeightedCost: weightedCost(r.fighter.cost),
      ranged: r.fighter.ranged,
      rng: r.fighter.rng,
      minRange: r.fighter.contact?.minRange ?? 0,
      clearedAt: clearedByKey.get(`${side}:${i}`) ?? null,
      hasDismount: Boolean(r.special?.dismount || summary[side].rows[i]?.hasDismount),
    }));
  const aRowMetas = mapRows('a', aRows, 0);
  const bRowMetas = mapRows('b', bRows, replay.aRowCount);
  const aInitial = aRowMetas.reduce((s, r) => s + r.initial, 0);
  const bInitial = bRowMetas.reduce((s, r) => s + r.initial, 0);
  const allRowsIn = [...aRows, ...bRows];
  const hasRangedOrAoe = allRowsIn.some((r) => r.fighter.ranged || Boolean(r.fighter.trample || r.fighter.rangedSplash || r.fighter.passThrough));
  const allMelee = allRowsIn.every((r) => !r.fighter.ranged);
  const spTel = summary.specialTelemetry;
  const mechSet = new Set<Sim2dSpecialMechId>();
  for (const r of allRowsIn) {
    const sp = r.special;
    if (!sp) continue;
    if (sp.unitAura && ((spTel?.a.auraPeakCovered ?? 0) > 0 || (spTel?.b.auraPeakCovered ?? 0) > 0)) mechSet.add('unit-aura');
    if (sp.formationAura && ((spTel?.a.formationPeakValue ?? 0) > 0 || (spTel?.b.formationPeakValue ?? 0) > 0)) mechSet.add('formation-aura');
    if (sp.charge) mechSet.add('charge-attack');
    if (sp.dismount) mechSet.add('dismount');
    if (sp.regen) mechSet.add('regen');
    if (sp.armorStrip) mechSet.add('armor-strip');
    if (sp.killScaling) mechSet.add('kill-scaling');
    if (sp.secondaryProjectile) mechSet.add('secondary-projectile');
    if (sp.dodgeShield) mechSet.add('dodge-shield');
    if (sp.meleeShield) mechSet.add('melee-shield');
    if (sp.meleeReflection && ((spTel?.a.meleeReflectionHits ?? 0) > 0 || (spTel?.b.meleeReflectionHits ?? 0) > 0)) mechSet.add('melee-reflection');
    if (sp.hussiteCover) mechSet.add('hussite-cover');
  }
  collectStatusLegendMechs(spTel, mechSet);
  const activeLegendMechs = SIM2D_SPECIAL_MECH_ORDER.filter((id) => mechSet.has(id));
  const hasHussiteCoverA = aRows.some((r) => Boolean(r.special?.hussiteCover));
  const hasHussiteCoverB = bRows.some((r) => Boolean(r.special?.hussiteCover));
  const auraLabelA = auraShortLabelOf(aRows);
  const auraLabelB = auraShortLabelOf(bRows);
  const formationKindA = formationKindOf(aRows);
  const formationKindB = formationKindOf(bRows);

  const blind = scanBlindZoneFrames(replay, aRows, bRows);
  const opening = deriveSim2dOpeningSummary(summary, aRows, bRows, { a: blind.blindEnterAtA, b: blind.blindEnterAtB });
  const openingEndAt = opening && summary.keyTimes.firstFireAt !== null ? summary.keyTimes.firstFireAt + opening.duration : null;
  let openingMinRof = 1;
  let openingEffDelay = 0;
  if (opening) {
    const ranged = (opening.side === 'a' ? aRows : bRows).filter((r) => r.fighter.ranged);
    openingMinRof = ranged.reduce((m, r) => (r.fighter.rof > 0 && r.fighter.rof < m ? r.fighter.rof : m), Infinity);
    if (!Number.isFinite(openingMinRof) || openingMinRof <= 0) openingMinRof = 1;
    openingEffDelay = ranged.reduce((m, r) => Math.min(m, r.fighter.contact?.attackDelaySeconds ?? r.fighter.contact?.firstHitDelay ?? 0), Infinity);
    if (!Number.isFinite(openingEffDelay)) openingEffDelay = 0;
  }

  const retreatCapLines = buildRetreatCapLines(summary, replay);
  const { markers, clearedBannersAll, nonLastRowClearedTimes } = buildReplayMarkersAndBanners({
    kind,
    summary,
    replay,
    aRowMetas,
    bRowMetas,
    aInitial,
    bInitial,
    allMelee,
    opening,
    firstBlindFrame: blind.firstBlindFrame,
  });

  return {
    kind,
    summary,
    replay,
    aCivZh,
    bCivZh,
    aRows: aRowMetas,
    bRows: bRowMetas,
    aInitial,
    bInitial,
    aMaxHp: Math.max(summary.a.total.maxHpTotal, peakSideHpA),
    bMaxHp: Math.max(summary.b.total.maxHpTotal, peakSideHpB),
    hasRangedOrAoe,
    allMelee,
    opening,
    openingEndAt,
    openingMinRof,
    openingEffDelay,
    markers,
    deathTimes: blind.deathTimes,
    unitMinRanges: blind.unitMinRanges,
    blindUnitMask: blind.blindUnitMask,
    frameBlindSide: blind.frameBlindSide,
    frameBlindMinRange: blind.frameBlindMinRange,
    retreatCapLines,
    nonLastRowClearedTimes,
    clearedBannersAll,
    activeLegendMechs,
    hasHussiteCoverA,
    hasHussiteCoverB,
    auraLabelA,
    auraLabelB,
    formationKindA,
    formationKindB,
    ...(envView ? { envView } : {}),
  };
}

/** 11 级顶栏实时阶段状态机（严格对齐 TRD §5.1）。 */
export function deriveSim2dPhase(vm: Sim2dReplayViewModel, frameIndex: number): Sim2dPhaseInfo {
  const { summary, replay, kind, opening, openingEndAt, openingMinRof, openingEffDelay, nonLastRowClearedTimes } = vm;
  const last = Math.max(0, replay.frameCount - 1);
  const f = Math.min(Math.max(0, frameIndex), last);
  const t = replay.times[f] ?? 0;

  if (summary.status === 'disengaged' && (f === last || (summary.keyTimes.disengagedAt !== null && t >= summary.keyTimes.disengagedAt - EPS))) {
    return { label: '双方脱离接战', tone: 'link', icon: 'info' };
  }
  if (f === last && summary.status === 'timeout') return { label: '模拟已停止', tone: 'link', icon: 'info' };
  if (f === last) return { label: '战斗结束', tone: 'good', icon: 'check' };

  let anyKiting = false,
    anyMoving = false,
    anyMeleeCombat = false,
    anyRangedCombat = false;
  const base = f * replay.unitCount;
  for (let i = 0; i < replay.unitCount; i++) {
    const state = replay.unitFrames[(base + i) * SIM2D_UNIT_FRAME_STRIDE + 4];
    if (state === SIM2D_UNIT_STATE.Dead || state === SIM2D_UNIT_STATE.Unborn) continue;
    if (state === SIM2D_UNIT_STATE.Kiting) anyKiting = true;
    if (state === SIM2D_UNIT_STATE.Moving) anyMoving = true;
    if (state === SIM2D_UNIT_STATE.Windup || state === SIM2D_UNIT_STATE.Attacking) {
      if (replay.units[i]!.ranged) anyRangedCombat = true;
      else anyMeleeCombat = true;
    }
  }
  const hasProj = (replay.projFrameOffsets[f + 1] ?? 0) > (replay.projFrameOffsets[f] ?? 0);

  if (anyKiting) return { label: '远程拉扯后撤', tone: 'warn', icon: 'footprints' };
  if (kind === 'mixed' && nonLastRowClearedTimes.some((ct) => ct <= t + EPS) && anyMoving && !anyMeleeCombat) {
    return { label: '前排清空 · 推进换行', tone: 'warn', icon: 'footprints' };
  }
  const ffAt = summary.keyTimes.firstFireAt;
  if (opening && ffAt !== null && openingEndAt !== null && t >= ffAt - EPS && t < openingEndAt - EPS) {
    const volley = Math.min(opening.volleys, Math.max(1, Math.floor(Math.max(0, t - ffAt - openingEffDelay + EPS) / openingMinRof) + 1));
    return { label: `远程先手齐射 · 第 ${volley} 轮`, tone: 'warn', icon: 'bow-arrow' };
  }
  if (kind === 'mixed' && anyMeleeCombat && (anyRangedCombat || hasProj)) return { label: '混编接敌 · 前后协同交锋', tone: 'bad', icon: 'swords' };
  const inMelee = (summary.keyTimes.meleeContactAt !== null && t >= summary.keyTimes.meleeContactAt - EPS) || anyMeleeCombat;
  if (kind === 'one' && inMelee) return { label: '近战接敌 · 换血中', tone: 'bad', icon: 'swords' };
  if (kind !== 'one' && inMelee) return { label: '近战接敌 · 包抄交锋中', tone: 'bad', icon: 'swords' };
  if (anyRangedCombat || hasProj || (ffAt !== null && t >= ffAt - EPS)) return { label: '远程对射 · 换血中', tone: 'bad', icon: 'bow-arrow' };
  return { label: '前进接敌', tone: 'link', icon: 'footprints' };
}

/** 读取指定帧的实时战损指标与联动状态。 */
export function getSim2dFrameMetrics(vm: Sim2dReplayViewModel, frameIndex: number): Sim2dFrameMetrics {
  const { replay, aRows, bRows, opening, openingEndAt, openingMinRof, openingEffDelay, summary } = vm;
  const f = Math.min(Math.max(0, frameIndex), Math.max(0, replay.frameCount - 1));
  const t = replay.times[f] ?? 0;
  const totalRows = replay.aRowCount + replay.bRowCount;
  const rowBase = f * totalRows;
  const unitBase = f * replay.unitCount;

  const rowEngaged = new Uint16Array(totalRows);
  const rowMoving = new Uint16Array(totalRows);
  const rowDisAlive = new Uint16Array(totalRows);
  const rowDisTotal = new Uint16Array(totalRows);
  const rowAliveMaxHp = new Float64Array(totalRows);
  let aBlind = false,
    bBlind = false;
  let aBlindMr: number | null = null,
    bBlindMr: number | null = null;

  for (let i = 0; i < replay.unitCount; i++) {
    const u = replay.units[i]!;
    const flatRow = u.side === 'a' ? u.rowIndex : replay.aRowCount + u.rowIndex;
    const state = replay.unitFrames[(unitBase + i) * SIM2D_UNIT_FRAME_STRIDE + 4];
    const isAlive = state !== SIM2D_UNIT_STATE.Dead && state !== SIM2D_UNIT_STATE.Unborn;
    if (u.isDynamicSpawn && u.spawnKind === 'dismount') {
      if (state !== SIM2D_UNIT_STATE.Unborn) rowDisTotal[flatRow]!++;
      if (isAlive) rowDisAlive[flatRow]!++;
    }
    if (isAlive) rowAliveMaxHp[flatRow]! += u.maxHp;
    if (state === SIM2D_UNIT_STATE.Windup || state === SIM2D_UNIT_STATE.Attacking) rowEngaged[flatRow]!++;
    else if (state === SIM2D_UNIT_STATE.Moving || state === SIM2D_UNIT_STATE.Kiting) rowMoving[flatRow]!++;
    if (vm.blindUnitMask[unitBase + i] === 1) {
      const mr = vm.unitMinRanges[i]!;
      if (u.side === 'a') {
        aBlind = true;
        if (aBlindMr === null || mr < aBlindMr) aBlindMr = mr;
      } else {
        bBlind = true;
        if (bBlindMr === null || mr < bBlindMr) bBlindMr = mr;
      }
    }
  }

  const buildSide = (side: Sim2dSide, metas: readonly Sim2dRowMeta[], offset: number): Sim2dSideFrameMetrics => {
    let alive = 0,
      hp = 0,
      aliveMaxHp = 0,
      dismountedAlive = 0,
      dismountedTotal = 0;
    let lostTotal = 0,
      lostWeighted = 0,
      mountedLostTotal = 0,
      mountedLostWeighted = 0,
      engaged = 0,
      moving = 0;
    const rows = metas.map((rm, idx) => {
      const flat = offset + idx;
      const rAlive = replay.rowAlive[rowBase + flat] ?? 0;
      const rHp = replay.rowHp[rowBase + flat] ?? 0;
      const rEng = rowEngaged[flat] ?? 0;
      const rMov = rowMoving[flat] ?? 0;
      const rDisAlive = rowDisAlive[flat] ?? 0;
      const rDisTotal = rowDisTotal[flat] ?? 0;
      const rAliveMaxHp = rowAliveMaxHp[flat] ?? 0;
      const rDead = Math.max(0, rm.initial - rAlive);
      const rMountedAlive = rm.hasDismount ? Math.max(0, rAlive - rDisAlive) : rAlive;
      const rMountedLostCount = rm.hasDismount ? Math.min(rm.initial, rDead + rDisAlive) : rDead;
      alive += rAlive;
      hp += rHp;
      aliveMaxHp += rAliveMaxHp;
      dismountedAlive += rDisAlive;
      dismountedTotal += rDisTotal;
      lostTotal += rDead * rm.unitCostTotal;
      lostWeighted += rDead * rm.unitWeightedCost;
      mountedLostTotal += rMountedLostCount * rm.unitCostTotal;
      mountedLostWeighted += rMountedLostCount * rm.unitWeightedCost;
      engaged += rEng;
      moving += rMov;
      return {
        uid: rm.uid,
        name: rm.name,
        initial: rm.initial,
        alive: rAlive,
        hp: rHp,
        maxHp: rm.maxHpTotal,
        hasDismount: rm.hasDismount,
        dismountedAlive: rDisAlive,
        dismountedTotal: rDisTotal,
        mountedAlive: rMountedAlive,
        engaged: rEng,
        moving: rMov,
        cleared: rAlive === 0,
        clearedAt: rm.clearedAt,
      };
    });
    const initial = side === 'a' ? vm.aInitial : vm.bInitial;
    return {
      alive,
      initial,
      dead: Math.max(0, initial - alive),
      hp,
      maxHp: side === 'a' ? vm.aMaxHp : vm.bMaxHp,
      aliveMaxHp,
      dismountedAlive,
      dismountedTotal,
      mountedAlive: Math.max(0, alive - dismountedAlive),
      lostTotal: Math.round(lostTotal * 1000) / 1000,
      lostWeighted: Math.round(lostWeighted * 100) / 100,
      mountedLostTotal: Math.round(mountedLostTotal * 1000) / 1000,
      mountedLostWeighted: Math.round(mountedLostWeighted * 100) / 100,
      engaged,
      moving,
      blind: side === 'a' ? aBlind : bBlind,
      blindMinRange: side === 'a' ? aBlindMr : bBlindMr,
      specialPills: buildSideSpecialPills(vm, f, side, alive),
      rows,
    };
  };

  let openingSide: Sim2dSide | null = null;
  let openingVolley = 0;
  const ffAt = summary.keyTimes.firstFireAt;
  if (opening && ffAt !== null && openingEndAt !== null && t >= ffAt - EPS && t < openingEndAt - EPS) {
    openingSide = opening.side;
    openingVolley = Math.min(opening.volleys, Math.max(1, Math.floor(Math.max(0, t - ffAt - openingEffDelay + EPS) / openingMinRof) + 1));
  }
  let activeMarkerIndex = 0;
  for (let i = 0; i < vm.markers.length; i++) if (vm.markers[i]!.frameIndex <= f) activeMarkerIndex = i;

  return {
    frameIndex: f,
    t,
    phase: deriveSim2dPhase(vm, f),
    openingSide,
    openingVolley,
    blindSide: vm.frameBlindSide[f] ?? null,
    blindMinRange: vm.frameBlindMinRange[f] ?? null,
    a: buildSide('a', aRows, 0),
    b: buildSide('b', bRows, replay.aRowCount),
    clearedBanners: vm.clearedBannersAll.filter((b) => b.t <= t + EPS),
    activeMarkerIndex,
  };
}
