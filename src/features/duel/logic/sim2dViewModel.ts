/**
 * issue 2016：2D 战场回放视图模型、11 级顶栏阶段状态机与逐帧指标读取。
 */
import { costSum } from '../../../domain/duel';
import {
  SIM2D_UNIT_FRAME_STRIDE,
  SIM2D_UNIT_STATE,
  type Sim2dBuildingsBySide,
  type Sim2dReplay,
  type Sim2dRowInput,
  type Sim2dSide,
  type Sim2dSpecialMechId,
  type Sim2dSummary,
} from '../../../domain/sim2d/types';
import { weightedCost } from '../../../domain/weightedCost';
import type { IconName } from '../../../shared/ui/Icon';
import type { DuelBattleEnvView } from './duelEnvView';
import { deriveSim2dOpeningSummary, resolveOpeningVolleyAt, type Sim2dOpeningSummary } from './sim2dAdapter';
import {
  buildShelteredMaxHpBySide,
  extractBuildingFrameDeltas,
  type Sim2dBuildingFrameMetric,
  type Sim2dShelteredMaxHpBySide,
} from './sim2dViewModelBuildings';
import { alignEventFrame, buildReplayMarkersAndBanners, buildRetreatCapLines, buildSideSpecialPills, scanBlindZoneFrames } from './sim2dViewModelHelpers';
import { auraShortLabelOf, collectActiveLegendMechs, computePeakRowHp, deriveSim2dPhase, findSim2dFrameIndex, formationKindOf } from './sim2dViewModelStatus';

export { alignEventFrame, deriveSim2dPhase, findSim2dFrameIndex };
export type Sim2dReplayKind = 'one' | 'group' | 'mixed';

export type Sim2dMarkerKind =
  | 'start'
  | 'opening-start'
  | 'return-fire'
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
  | 'building-collapsed'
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
  readonly eventT?: number;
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
  readonly allBlind: boolean;
  readonly blindMinRange: number | null;
  readonly specialPills: readonly Sim2dSideSpecialPill[];
  readonly buildings?: readonly Sim2dBuildingFrameMetric[];
  readonly buildingsAlive?: number;
  readonly buildingsInitial?: number;
  readonly garrisonInitial?: number;
  readonly garrisonSheltered?: number;
  readonly garrisonRamSheltered?: number;
  readonly garrisonBuildingSheltered?: number;
  readonly garrisonEjected?: number;
  readonly garrisonEjectedAlive?: number;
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
  readonly markers: readonly Sim2dReplayMarker[];
  readonly deathTimes: Float64Array;
  readonly unitMinRanges: Float32Array;
  readonly blindUnitMask: Uint8Array;
  readonly frameBlindSide: readonly (Sim2dSide | 'both' | null)[];
  readonly frameAllBlindSide: readonly (Sim2dSide | 'both' | null)[];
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
  readonly hasBuildings: boolean;
  readonly hasGarrison: boolean;
  readonly hasAnyBuildingMinRange: boolean;
  readonly shelteredMaxHpBySide: Sim2dShelteredMaxHpBySide;
  readonly envView?: DuelBattleEnvView;
}

const EPS = 1e-6;

export function buildSim2dReplayViewModel(params: {
  kind: Sim2dReplayKind;
  summary: Sim2dSummary;
  replay: Sim2dReplay;
  aRows: readonly Sim2dRowInput[];
  bRows: readonly Sim2dRowInput[];
  aCivZh: string;
  bCivZh: string;
  buildings?: Sim2dBuildingsBySide;
  envView?: DuelBattleEnvView;
}): Sim2dReplayViewModel {
  const { kind, summary, replay, aRows, bRows, aCivZh, bCivZh, buildings, envView } = params;
  const clearedByKey = new Map<string, number>();
  for (const ev of replay.events) {
    if (ev.kind === 'row_depleted' && (ev.side === 'a' || ev.side === 'b') && ev.rowIndex !== undefined) {
      const f = alignEventFrame(replay.times, ev.t);
      const key = `${ev.side}:${ev.rowIndex}`;
      if (!clearedByKey.has(key)) clearedByKey.set(key, replay.times[f] ?? ev.t);
    }
  }
  const { peakRowHp, peakSideHpA, peakSideHpB } = computePeakRowHp(replay);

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
  const hasBuildings = Boolean((summary.a.buildings?.length ?? 0) > 0 || (summary.b.buildings?.length ?? 0) > 0);
  const hasGarrison = Boolean((summary.a.garrison?.length ?? 0) > 0 || (summary.b.garrison?.length ?? 0) > 0);
  const hasAnyBuildingMinRange = replay.units.some((u) => u.entityKind === 'building' && (u.minRange ?? 0) > 0 && u.rng > 0);
  const shelteredMaxHpBySide = buildShelteredMaxHpBySide(summary);
  const aFieldInitial = aRowMetas.reduce((s, r) => s + r.initial, 0);
  const bFieldInitial = bRowMetas.reduce((s, r) => s + r.initial, 0);
  const aInitial = hasBuildings || hasGarrison ? summary.a.total.initial : aFieldInitial;
  const bInitial = hasBuildings || hasGarrison ? summary.b.total.initial : bFieldInitial;
  const garrisonSpecialSources = (side: Sim2dSide): Pick<Sim2dRowInput, 'special'>[] => {
    const out: Pick<Sim2dRowInput, 'special'>[] = [];
    for (const slot of buildings?.[side] ?? []) {
      for (const g of slot.garrison ?? []) {
        if (g.special) out.push({ special: g.special });
      }
    }
    for (const r of side === 'a' ? aRows : bRows) {
      if (r.ramGarrison?.special) out.push({ special: r.ramGarrison.special });
    }
    return out;
  };
  const aSpecialSources: Pick<Sim2dRowInput, 'special'>[] = [...aRows, ...garrisonSpecialSources('a')];
  const bSpecialSources: Pick<Sim2dRowInput, 'special'>[] = [...bRows, ...garrisonSpecialSources('b')];
  const allRowsIn = [...aRows, ...bRows];
  const allSpecialSources = [...aSpecialSources, ...bSpecialSources];
  const hasRangedOrAoe =
    hasBuildings || allRowsIn.some((r) => r.fighter.ranged || Boolean(r.fighter.trample || r.fighter.rangedSplash || r.fighter.passThrough));
  const allMelee = !hasBuildings && allRowsIn.every((r) => !r.fighter.ranged);
  const activeLegendMechs = collectActiveLegendMechs(allSpecialSources, summary.specialTelemetry);
  const hasHussiteCoverA = aSpecialSources.some((r) => Boolean(r.special?.hussiteCover));
  const hasHussiteCoverB = bSpecialSources.some((r) => Boolean(r.special?.hussiteCover));
  const auraLabelA = auraShortLabelOf(aSpecialSources);
  const auraLabelB = auraShortLabelOf(bSpecialSources);
  const formationKindA = formationKindOf(aSpecialSources);
  const formationKindB = formationKindOf(bSpecialSources);

  const blind = scanBlindZoneFrames(replay, aRows, bRows);
  const opening = deriveSim2dOpeningSummary(summary);
  const openingEndAt = opening ? opening.endAt : null;

  const retreatCapLines = buildRetreatCapLines(summary, replay);
  const { markers, clearedBannersAll, nonLastRowClearedTimes } = buildReplayMarkersAndBanners({
    kind,
    summary,
    replay,
    aRowMetas,
    bRowMetas,
    fieldInitialTotal: aFieldInitial + bFieldInitial,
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
    aMaxHp: Math.max(summary.a.total.maxHpTotal, summary.a.total.aliveMaxHpTotal, peakSideHpA),
    bMaxHp: Math.max(summary.b.total.maxHpTotal, summary.b.total.aliveMaxHpTotal, peakSideHpB),
    hasRangedOrAoe,
    allMelee,
    opening,
    openingEndAt,
    markers,
    deathTimes: blind.deathTimes,
    unitMinRanges: blind.unitMinRanges,
    blindUnitMask: blind.blindUnitMask,
    frameBlindSide: blind.frameBlindSide,
    frameAllBlindSide: blind.frameAllBlindSide,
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
    hasBuildings,
    hasGarrison,
    hasAnyBuildingMinRange,
    shelteredMaxHpBySide,
    ...(envView ? { envView } : {}),
  };
}

/** 读取指定帧的实时战损指标与联动状态。 */
export function getSim2dFrameMetrics(vm: Sim2dReplayViewModel, frameIndex: number): Sim2dFrameMetrics {
  const { replay, aRows, bRows, opening, summary } = vm;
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
    if (u.entityKind === 'building' || u.entityKind === 'garrison' || u.rowIndex < 0) continue;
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
  }

  const bldgDeltas = vm.hasBuildings || vm.hasGarrison ? extractBuildingFrameDeltas(replay, summary, vm.shelteredMaxHpBySide, f) : null;
  const isLastFrame = f === Math.max(0, replay.frameCount - 1);

  const buildSide = (side: Sim2dSide, metas: readonly Sim2dRowMeta[], offset: number): Sim2dSideFrameMetrics => {
    const bd = bldgDeltas?.[side];
    let alive = bd?.alive ?? 0,
      hp = bd?.hp ?? 0,
      aliveMaxHp = bd?.aliveMaxHp ?? 0,
      dismountedAlive = bd?.dismountedAlive ?? 0,
      dismountedTotal = bd?.dismountedTotal ?? 0;
    let lostTotal = bd?.lostTotal ?? 0,
      lostWeighted = bd?.lostWeighted ?? 0,
      mountedLostTotal = bd?.mountedLostTotal ?? 0,
      mountedLostWeighted = bd?.mountedLostWeighted ?? 0,
      engaged = bd?.engaged ?? 0,
      moving = bd?.moving ?? 0;
    const rows = metas.map((rm, idx) => {
      const flat = offset + idx;
      const rAlive = replay.rowAlive[rowBase + flat] ?? 0;
      const rHp = replay.rowHp[rowBase + flat] ?? 0;
      const rEng = rowEngaged[flat] ?? 0;
      const rMov = rowMoving[flat] ?? 0;
      const rDisAlive = rowDisAlive[flat] ?? 0;
      const rDisTotal = rowDisTotal[flat] ?? 0;
      // issue 2580：末帧以运行时动态 aliveMaxHpTotal 校准内部 rAliveMaxHp（覆盖 kill-scaling 与盘蛇阵）
      const rAliveMaxHp = isLastFrame && summary[side].rows[idx] ? summary[side].rows[idx]!.aliveMaxHpTotal : (rowAliveMaxHp[flat] ?? 0);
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
    const calibratedAliveMaxHp = isLastFrame ? summary[side].total.aliveMaxHpTotal : aliveMaxHp;
    return {
      alive,
      initial,
      dead: Math.max(0, initial - alive),
      hp,
      maxHp: side === 'a' ? vm.aMaxHp : vm.bMaxHp,
      aliveMaxHp: calibratedAliveMaxHp,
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
      allBlind: vm.frameAllBlindSide[f] === side || vm.frameAllBlindSide[f] === 'both',
      blindMinRange: side === 'a' ? aBlindMr : bBlindMr,
      specialPills: buildSideSpecialPills(vm, f, side, alive),
      ...(bd && (bd.buildingsInitial > 0 || bd.garrisonInitial > 0)
        ? {
            buildings: bd.buildings,
            buildingsAlive: bd.buildingsAlive,
            buildingsInitial: bd.buildingsInitial,
            garrisonInitial: bd.garrisonInitial,
            garrisonSheltered: bd.garrisonSheltered,
            garrisonRamSheltered: bd.garrisonRamSheltered,
            garrisonBuildingSheltered: bd.garrisonBuildingSheltered,
            garrisonEjected: bd.garrisonEjected,
            garrisonEjectedAlive: bd.garrisonEjectedAlive,
          }
        : {}),
      rows,
    };
  };

  const aSide = buildSide('a', aRows, 0);
  const bSide = buildSide('b', bRows, replay.aRowCount);
  const rawVolley = resolveOpeningVolleyAt(opening, t);
  const openingSideAlive = opening ? (opening.side === 'a' ? aSide.alive : bSide.alive) > 0 : false;
  const openingSide: Sim2dSide | null = opening && rawVolley >= 1 && openingSideAlive ? opening.side : null;
  const openingVolley = openingSide ? rawVolley : 0;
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
    a: aSide,
    b: bSide,
    clearedBanners: vm.clearedBannersAll.filter((b) => b.t <= t + EPS),
    activeMarkerIndex,
  };
}
