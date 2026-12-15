/**
 * issue 2016：2D 战场回放视图模型辅助（最小射程盲区逐帧扫描、40 格退距线、冻结事件节点生成）。
 */
import { RETREAT_CAP } from '../../../domain/contactKite';
import {
  SIM2D_SIDE_SPECIAL_STRIDE,
  SIM2D_UNIT_FRAME_STRIDE,
  SIM2D_UNIT_STATE,
  type Sim2dEvent,
  type Sim2dReplay,
  type Sim2dRowInput,
  type Sim2dSide,
  type Sim2dSummary,
} from '../../../domain/sim2d/types';
import type { Sim2dOpeningSummary } from './sim2dAdapter';
import type {
  Sim2dClearedBanner,
  Sim2dMarkerKind,
  Sim2dReplayKind,
  Sim2dReplayMarker,
  Sim2dReplayViewModel,
  Sim2dRetreatCapLine,
  Sim2dRowMeta,
  Sim2dSideSpecialPill,
} from './sim2dViewModel';
import { buildBuildingCollapseMarkers, findFirstKillFrame } from './sim2dViewModelBuildings';
import { appendStatusSpecialPills, dedupRangedChargeMarkers, pushStatusReplayMarker, type StatusMarkerSeen } from './sim2dViewModelStatus';

const EPS = 1e-6;
const fmtMarkerSec = (t: number) => String(Number(t.toFixed(2)));
const isUnitOnField = (state: number | undefined): boolean => state !== SIM2D_UNIT_STATE.Dead && state !== SIM2D_UNIT_STATE.Unborn;

/** 向上取帧对齐：找最小 f 使 times[f] >= t - 1e-6，钳至 frameCount - 1（防坑 #4）。 */
export function alignEventFrame(times: Float64Array, t: number): number {
  const n = times.length;
  if (n <= 1) return 0;
  let lo = 0;
  let hi = n - 1;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if ((times[mid] ?? 0) < t - EPS) lo = mid + 1;
    else hi = mid;
  }
  return Math.min(n - 1, Math.max(0, lo));
}

function computeSideAnchorX(replay: Sim2dReplay, side: Sim2dSide, frameIndex: number): number | null {
  const { unitCount, units, unitFrames } = replay;
  const base = frameIndex * unitCount;
  let sum = 0;
  let cnt = 0;
  for (let i = 0; i < unitCount; i++) {
    const u = units[i]!;
    if (u.side !== side || !u.ranged) continue;
    const off = (base + i) * SIM2D_UNIT_FRAME_STRIDE;
    if (isUnitOnField(unitFrames[off + 4])) {
      sum += unitFrames[off] ?? 0;
      cnt++;
    }
  }
  if (cnt > 0) return sum / cnt;
  for (let i = 0; i < unitCount; i++) {
    if (units[i]!.side !== side) continue;
    const off = (base + i) * SIM2D_UNIT_FRAME_STRIDE;
    if (!isUnitOnField(unitFrames[off + 4])) continue;
    sum += unitFrames[off] ?? 0;
    cnt++;
  }
  return cnt > 0 ? sum / cnt : null;
}

export function scanBlindZoneFrames(replay: Sim2dReplay, aRows: readonly Sim2dRowInput[], bRows: readonly Sim2dRowInput[]) {
  const { frameCount, unitCount, times, unitFrames, units } = replay;
  const deathTimes = new Float64Array(unitCount).fill(-1);
  const unitMinRanges = new Float32Array(unitCount);
  const isFiringShooter = (u: Sim2dReplay['units'][number]) => (u.entityKind === 'building' ? (u.canFire ?? u.rng > 0) : u.ranged);
  let hasAnyMinRange = false;
  for (let i = 0; i < unitCount; i++) {
    const u = units[i]!;
    const mr =
      u.entityKind === 'building' ? (u.minRange ?? 0) : u.rowIndex >= 0 ? ((u.side === 'a' ? aRows : bRows)[u.rowIndex]?.fighter.contact?.minRange ?? 0) : 0;
    unitMinRanges[i] = mr;
    if (isFiringShooter(u) && mr > 0) hasAnyMinRange = true;
  }
  for (let f = 0; f < frameCount; f++) {
    const t = times[f] ?? 0;
    const base = f * unitCount;
    for (let i = 0; i < unitCount; i++) {
      if (deathTimes[i]! < 0 && unitFrames[(base + i) * SIM2D_UNIT_FRAME_STRIDE + 4] === SIM2D_UNIT_STATE.Dead) {
        deathTimes[i] = t;
      }
    }
  }

  const blindUnitMask = new Uint8Array(frameCount * unitCount);
  const frameBlindSide: (Sim2dSide | 'both' | null)[] = new Array(frameCount).fill(null);
  const frameAllBlindSide: (Sim2dSide | 'both' | null)[] = new Array(frameCount).fill(null);
  const frameBlindMinRange: (number | null)[] = new Array(frameCount).fill(null);
  let firstBlindFrame: number | null = null;

  if (hasAnyMinRange) {
    for (let f = 0; f < frameCount; f++) {
      const base = f * unitCount;
      let aliveShootersA = 0;
      let aliveShootersB = 0;
      let blindShootersA = 0;
      let blindShootersB = 0;
      let minMr: number | null = null;
      for (let i = 0; i < unitCount; i++) {
        const u = units[i]!;
        const uOff = (base + i) * SIM2D_UNIT_FRAME_STRIDE;
        if (!isUnitOnField(unitFrames[uOff + 4]) || !isFiringShooter(u)) continue;
        if (u.side === 'a') aliveShootersA++;
        else aliveShootersB++;
        const mr = unitMinRanges[i]!;
        if (mr <= 0) continue;
        const ux = unitFrames[uOff]!;
        const uy = unitFrames[uOff + 1]!;
        let hasTooClose = false;
        let hasInBand = false;
        for (let j = 0; j < unitCount; j++) {
          const foe = units[j]!;
          if (foe.side === u.side) continue;
          const fOff = (base + j) * SIM2D_UNIT_FRAME_STRIDE;
          if (!isUnitOnField(unitFrames[fOff + 4])) continue;
          const edgeDist = Math.hypot(unitFrames[fOff]! - ux, unitFrames[fOff + 1]! - uy) - u.outlineRadius - foe.outlineRadius;
          if (edgeDist >= mr - EPS && edgeDist <= u.rng + EPS) {
            hasInBand = true;
            break;
          }
          if (edgeDist < mr - EPS) hasTooClose = true;
        }
        if (hasTooClose && !hasInBand) {
          blindUnitMask[base + i] = 1;
          if (u.side === 'a') blindShootersA++;
          else blindShootersB++;
          if (minMr === null || mr < minMr) minMr = mr;
        }
      }
      const aBlind = blindShootersA > 0;
      const bBlind = blindShootersB > 0;
      const aAllBlind = aliveShootersA > 0 && blindShootersA === aliveShootersA;
      const bAllBlind = aliveShootersB > 0 && blindShootersB === aliveShootersB;
      if (aBlind || bBlind) {
        frameBlindSide[f] = aBlind && bBlind ? 'both' : aBlind ? 'a' : 'b';
        frameBlindMinRange[f] = minMr;
        if (firstBlindFrame === null) firstBlindFrame = f;
      }
      if (aAllBlind || bAllBlind) frameAllBlindSide[f] = aAllBlind && bAllBlind ? 'both' : aAllBlind ? 'a' : 'b';
    }
  }

  return { deathTimes, unitMinRanges, blindUnitMask, frameBlindSide, frameAllBlindSide, frameBlindMinRange, firstBlindFrame };
}

export function buildRetreatCapLines(summary: Sim2dSummary, replay: Sim2dReplay): Sim2dRetreatCapLine[] {
  const { times, events, bounds, frameCount } = replay;
  const lastFrame = Math.max(0, frameCount - 1);
  const lines: Sim2dRetreatCapLine[] = [];
  for (const side of ['a', 'b'] as const) {
    const k = summary[side].kite;
    if (!k.enabled) continue;
    const capEv = events.find((e) => e.kind === 'retreat_cap' && e.side === side);
    if (k.capHit) {
      const f = capEv ? alignEventFrame(times, capEv.t) : k.capHitAt !== null ? alignEventFrame(times, k.capHitAt) : lastFrame;
      const x = typeof capEv?.x === 'number' && Number.isFinite(capEv.x) ? capEv.x : computeSideAnchorX(replay, side, f);
      if (x !== null) lines.push({ side, x, hit: true });
      continue;
    }
    if (k.triggered && k.retreated > EPS) {
      const anchorX = computeSideAnchorX(replay, side, lastFrame);
      if (anchorX !== null) {
        const projectedX = side === 'a' ? anchorX - (RETREAT_CAP - k.retreated) : anchorX + (RETREAT_CAP - k.retreated);
        if (Number.isFinite(projectedX) && projectedX >= bounds.minX - 1e-3 && projectedX <= bounds.maxX + 1e-3) {
          lines.push({ side, x: projectedX, hit: false });
        }
      }
    }
  }
  return lines;
}

function buildDeployRankByRow(rowMetas: readonly Sim2dRowMeta[]): Map<number, number> {
  const rankMap = new Map<number, number>();
  let rank = 0;
  for (let i = 0; i < rowMetas.length; i++) {
    const rm = rowMetas[i]!;
    if (!rm.ranged) rankMap.set(rm.rowIndex, rank++);
  }
  for (let i = 0; i < rowMetas.length; i++) {
    const rm = rowMetas[i]!;
    if (rm.ranged) rankMap.set(rm.rowIndex, rank++);
  }
  return rankMap;
}

export function buildReplayMarkersAndBanners(params: {
  kind: Sim2dReplayKind;
  summary: Sim2dSummary;
  replay: Sim2dReplay;
  aRowMetas: readonly Sim2dRowMeta[];
  bRowMetas: readonly Sim2dRowMeta[];
  fieldInitialTotal: number;
  allMelee: boolean;
  opening: Sim2dOpeningSummary | null;
  firstBlindFrame: number | null;
}) {
  const { kind, summary, replay, aRowMetas, bRowMetas, fieldInitialTotal, allMelee, opening, firstBlindFrame } = params;
  const { frameCount, times, aRowCount, bRowCount, events } = replay;
  const lastFrame = Math.max(0, frameCount - 1);

  const deployRankA = buildDeployRankByRow(aRowMetas);
  const deployRankB = buildDeployRankByRow(bRowMetas);
  const clearedBannersAll: Sim2dClearedBanner[] = [];
  const nonLastRowClearedTimes: number[] = [];
  const markers: Sim2dReplayMarker[] = [{ id: 'start', kind: 'start', frameIndex: 0, t: times[0] ?? 0, label: '初始阵型 0s' }];

  const meleeContactAt = summary.keyTimes.meleeContactAt;
  let addedFirstFire = false;
  let addedReturnFire = false;
  let addedMelee = false;
  let addedDisengaged = false;
  const kiteStartSeen = new Set<Sim2dSide>();
  const retreatCapSeen = new Set<Sim2dSide>();
  const rowClearedSeen = new Set<string>();
  const dismountSeen = new Set<Sim2dSide>();
  const shieldBreakSeen = new Set<Sim2dSide>();
  const meleeShieldBreakSeen = new Set<Sim2dSide>();
  const auraLostSeen = new Set<Sim2dSide>();
  const chargeHitSeen = new Set<Sim2dSide>();
  const statusSeen: StatusMarkerSeen = {
    lowHpTransform: new Set<Sim2dSide>(),
    deathHeal: new Set<Sim2dSide>(),
    rangedCharge: new Set<Sim2dSide>(),
  };

  const pushEvent = (ev: Sim2dEvent) => {
    const f = alignEventFrame(times, ev.t);
    const t = times[f] ?? ev.t;
    const ts = fmtMarkerSec(t);
    if (ev.kind === 'first_fire') {
      if (addedFirstFire) return;
      if (opening && ev.side === opening.side) {
        addedFirstFire = true;
        const openingLabel = opening.isMixedRof ? `远程先手 ${ts}s` : `先手齐射 ${ts}s`;
        markers.push({ id: `opening-start-${f}`, kind: 'opening-start', frameIndex: f, t, label: openingLabel, side: opening.side, eventT: ev.t });
      } else if (!(allMelee && meleeContactAt !== null && Math.abs(ev.t - meleeContactAt) <= 0.15)) {
        addedFirstFire = true;
        markers.push({ id: `first-fire-${f}`, kind: 'first-fire', frameIndex: f, t, label: `首次开火 ${ts}s`, eventT: ev.t });
      }
      return;
    }
    if (ev.kind === 'return_fire' && opening?.endReason === 'return-fire' && !addedReturnFire) {
      addedReturnFire = true;
      markers.push({
        id: `return-fire-${f}`,
        kind: 'return-fire',
        frameIndex: f,
        t,
        eventT: ev.t,
        label: `对方还击 ${ts}s`,
        side: opening.side === 'a' ? 'b' : 'a',
      });
      return;
    }
    if (ev.kind === 'melee_contact' && !addedMelee && f > 0 && f < lastFrame) {
      addedMelee = true;
      markers.push({ id: `melee-contact-${f}`, kind: 'melee-contact', frameIndex: f, t, label: `近战接敌 ${ts}s`, eventT: ev.t });
      return;
    }
    if (ev.kind === 'row_depleted' && kind === 'mixed' && (ev.side === 'a' || ev.side === 'b') && ev.rowIndex !== undefined) {
      const sideCount = ev.side === 'a' ? aRowCount : bRowCount;
      const deployRank = (ev.side === 'a' ? deployRankA : deployRankB).get(ev.rowIndex);
      if (deployRank === undefined || deployRank < 0 || deployRank >= sideCount - 1) return;
      const key = `${ev.side}:${ev.rowIndex}`;
      if (rowClearedSeen.has(key)) return;
      rowClearedSeen.add(key);
      const tag = `${ev.side.toUpperCase()}${ev.rowIndex + 1}`;
      const rowMeta = (ev.side === 'a' ? aRowMetas : bRowMetas)[ev.rowIndex];
      if (rowMeta) clearedBannersAll.push({ side: ev.side, rowIndex: ev.rowIndex, tag, name: rowMeta.name, initial: rowMeta.initial, t });
      nonLastRowClearedTimes.push(t);
      markers.push({
        id: `row-cleared-${ev.side}-${ev.rowIndex}`,
        kind: 'row-cleared',
        frameIndex: f,
        t,
        label: `${tag} 前排清空 ${ts}s`,
        side: ev.side,
        rowIndex: ev.rowIndex,
      });
      return;
    }
    if (ev.kind === 'kite_start' && (ev.side === 'a' || ev.side === 'b') && !kiteStartSeen.has(ev.side) && f > 0 && f < lastFrame) {
      kiteStartSeen.add(ev.side);
      markers.push({ id: `kite-start-${ev.side}`, kind: 'kite-start', frameIndex: f, t, label: `${ev.side.toUpperCase()} 转入拉扯 ${ts}s`, side: ev.side });
      return;
    }
    if (ev.kind === 'retreat_cap' && (ev.side === 'a' || ev.side === 'b') && !retreatCapSeen.has(ev.side) && f > 0 && f < lastFrame) {
      retreatCapSeen.add(ev.side);
      markers.push({
        id: `retreat-cap-${ev.side}`,
        kind: 'retreat-cap',
        frameIndex: f,
        t,
        label: `${ev.side.toUpperCase()} 触及 40 格上限 ${ts}s`,
        side: ev.side,
      });
      return;
    }
    if (ev.kind === 'disengaged' && !addedDisengaged) {
      addedDisengaged = true;
      markers.push({ id: `disengaged-${f}`, kind: 'disengaged', frameIndex: f, t, label: `脱离接战 ${ts}s` });
      return;
    }
    if (ev.kind === 'first_dismount' && (ev.side === 'a' || ev.side === 'b') && !dismountSeen.has(ev.side) && f > 0 && f < lastFrame) {
      dismountSeen.add(ev.side);
      markers.push({
        id: `first-dismount-${ev.side}`,
        kind: 'first-dismount',
        frameIndex: f,
        t,
        label: `${ev.side.toUpperCase()} 首次下马 ${ts}s`,
        side: ev.side,
      });
      return;
    }
    if (ev.kind === 'first_shield_break' && (ev.side === 'a' || ev.side === 'b') && !shieldBreakSeen.has(ev.side) && f > 0 && f < lastFrame) {
      shieldBreakSeen.add(ev.side);
      markers.push({
        id: `first-shield-break-${ev.side}`,
        kind: 'first-shield-break',
        frameIndex: f,
        t,
        label: `${ev.side.toUpperCase()} 首次破盾 ${ts}s`,
        side: ev.side,
      });
      return;
    }
    if (ev.kind === 'first_melee_shield_break' && (ev.side === 'a' || ev.side === 'b') && !meleeShieldBreakSeen.has(ev.side) && f > 0 && f < lastFrame) {
      meleeShieldBreakSeen.add(ev.side);
      markers.push({
        id: `first-melee-shield-break-${ev.side}`,
        kind: 'first-melee-shield-break',
        frameIndex: f,
        t,
        label: `${ev.side.toUpperCase()} 首次近战格挡 ${ts}s`,
        side: ev.side,
      });
      return;
    }
    if (ev.kind === 'aura_source_lost' && (ev.side === 'a' || ev.side === 'b') && !auraLostSeen.has(ev.side) && f > 0 && f < lastFrame) {
      auraLostSeen.add(ev.side);
      markers.push({
        id: `aura-source-lost-${ev.side}`,
        kind: 'aura-source-lost',
        frameIndex: f,
        t,
        label: `${ev.side.toUpperCase()} 光环源阵亡 ${ts}s`,
        side: ev.side,
      });
      return;
    }
    if (ev.kind === 'first_charge_hit' && (ev.side === 'a' || ev.side === 'b') && !chargeHitSeen.has(ev.side) && f > 0 && f < lastFrame) {
      const label = chargeHitSeen.size === 0 ? `蓄力首击 ${ts}s` : `${ev.side.toUpperCase()} 蓄力首击 ${ts}s`;
      chargeHitSeen.add(ev.side);
      markers.push({ id: `first-charge-hit-${ev.side}`, kind: 'first-charge-hit', frameIndex: f, t, label, side: ev.side });
      return;
    }
    pushStatusReplayMarker(ev, f, t, ts, lastFrame, statusSeen, markers);
  };

  for (const ev of events) pushEvent(ev);
  if (!addedReturnFire && opening?.endReason === 'return-fire' && summary.keyTimes.returnFireAt !== null) {
    const f = alignEventFrame(times, summary.keyTimes.returnFireAt);
    if (f > 0 && f < lastFrame) {
      const t = times[f] ?? summary.keyTimes.returnFireAt;
      markers.push({
        id: `return-fire-${f}`,
        kind: 'return-fire',
        frameIndex: f,
        t,
        label: `对方还击 ${fmtMarkerSec(t)}s`,
        side: opening.side === 'a' ? 'b' : 'a',
      });
    }
  }
  for (const m of buildBuildingCollapseMarkers(replay, summary, alignEventFrame, fmtMarkerSec)) {
    markers.push(m);
  }

  const firstKillFrame = findFirstKillFrame(replay, fieldInitialTotal, alignEventFrame);
  if (firstKillFrame !== null) {
    const t = times[firstKillFrame] ?? 0;
    markers.push({ id: `first-kill-${firstKillFrame}`, kind: 'first-kill', frameIndex: firstKillFrame, t, label: `首杀 ${fmtMarkerSec(t)}s` });
  }
  if (firstBlindFrame !== null && firstBlindFrame > 0 && firstBlindFrame < lastFrame) {
    const t = times[firstBlindFrame] ?? 0;
    markers.push({ id: `min-range-enter-${firstBlindFrame}`, kind: 'min-range-enter', frameIndex: firstBlindFrame, t, label: `突入盲区 ${fmtMarkerSec(t)}s` });
  }
  const endT = times[lastFrame] ?? summary.duration;
  const disengagedIsEnd = addedDisengaged && markers.some((m) => m.kind === 'disengaged' && m.frameIndex === lastFrame);
  if (summary.duration > 0 && !disengagedIsEnd) {
    markers.push({ id: 'end', kind: 'end', frameIndex: lastFrame, t: endT, label: `终局 ${fmtMarkerSec(endT)}s` });
  }

  const orderRank: Record<Sim2dMarkerKind, number> = {
    start: 0,
    'opening-start': 1,
    'first-fire': 2,
    'first-ranged-charge': 3,
    'min-range-enter': 4,
    'first-shield-break': 5,
    'melee-contact': 6,
    'first-melee-shield-break': 7,
    'first-charge-hit': 8,
    'first-low-hp-transform': 9,
    'first-kill': 10,
    'first-death-heal': 11,
    'first-dismount': 12,
    'aura-source-lost': 13,
    'building-collapsed': 14,
    'row-cleared': 15,
    'kite-start': 16,
    'retreat-cap': 17,
    'return-fire': 18,
    disengaged: 19,
    end: 20,
  };
  const finalMarkers = dedupRangedChargeMarkers(markers);
  finalMarkers.sort((a, b) => a.frameIndex - b.frameIndex || orderRank[a.kind] - orderRank[b.kind]);
  return { markers: finalMarkers, clearedBannersAll, nonLastRowClearedTimes };
}

export function buildSideSpecialPills(vm: Sim2dReplayViewModel, frameIndex: number, side: Sim2dSide, sideAlive: number): Sim2dSideSpecialPill[] {
  const sf = vm.replay.sideSpecialFrames;
  if (!sf) return [];
  const sOff = (frameIndex * 2 + (side === 'a' ? 0 : 1)) * SIM2D_SIDE_SPECIAL_STRIDE;
  const dismountAlive = Math.round(sf[sOff] ?? 0);
  const maxStripRecv = Math.round(sf[sOff + 1] ?? 0);
  const shieldBlocks = Math.round(sf[sOff + 2] ?? 0);
  const hussiteAlive = Math.round(sf[sOff + 3] ?? 0);
  const chargeHits = Math.round(sf[sOff + 4] ?? 0);
  const regenHealed = Math.round(sf[sOff + 5] ?? 0);
  const maxKillStacks = Math.round(sf[sOff + 6] ?? 0);
  const auraCoveredNow = Math.round(sf[sOff + 8] ?? 0);
  const auraSourceState = Math.round(sf[sOff + 9] ?? 0);
  const formMonaspa = Math.round(sf[sOff + 10] ?? 0);
  const formSerpentPct = sf[sOff + 11] ?? 0;
  const formShieldWall = Math.round(sf[sOff + 12] ?? 0);
  const meleeShieldBlocks = Math.round(sf[sOff + 13] ?? 0);
  const meleeReflectionDmg = Math.round(sf[sOff + 14] ?? 0);
  const sideTel = vm.summary.specialTelemetry?.[side];
  const pills: Sim2dSideSpecialPill[] = [];
  const auraLabel = side === 'a' ? vm.auraLabelA : vm.auraLabelB;
  if (auraLabel) {
    if (auraCoveredNow > 0) {
      pills.push({ key: 'unit-aura', label: `${auraLabel}生效中 · 覆盖 ${auraCoveredNow} 人`, tone: 'good' });
    } else if (auraSourceState === 2 && (sideTel?.auraPeakCovered ?? 0) > 0 && (sideAlive > 0 || sideTel?.auraLostAt !== null)) {
      pills.push({ key: 'unit-aura', label: `${auraLabel}已失效`, tone: 'neutral' });
    }
  }
  const formKind = side === 'a' ? vm.formationKindA : vm.formationKindB;
  if (formKind && sideAlive > 0 && (sideTel?.formationPeakValue ?? 0) > 0) {
    if (formKind === 'monaspa') {
      pills.push({ key: 'formation-aura', label: `莫纳斯帕 +${formMonaspa} 攻`, tone: formMonaspa > 0 ? 'good' : 'neutral' });
    } else if (formKind === 'coiled-serpent') {
      const pctLabel = Number(formSerpentPct.toFixed(1));
      pills.push({ key: 'formation-aura', label: `盘蛇阵 +${pctLabel}% 血`, tone: formSerpentPct > EPS ? 'good' : 'neutral' });
    } else {
      pills.push({ key: 'formation-aura', label: `盾墙 +${formShieldWall}/+${formShieldWall} 甲`, tone: formShieldWall > 0 ? 'good' : 'neutral' });
    }
  }
  if (meleeShieldBlocks > 0) pills.push({ key: 'melee-shield', label: `近战格挡 ${meleeShieldBlocks} 次`, tone: 'link' });
  if (meleeReflectionDmg >= 1) pills.push({ key: 'melee-reflection', label: `近战反伤 ${meleeReflectionDmg} 点`, tone: 'bad' });
  if (dismountAlive > 0) pills.push({ key: 'dismount', label: `含下马续战 ${dismountAlive}`, tone: 'good' });
  if (maxStripRecv > 0) pills.push({ key: 'armor-strip', label: `已遭剥甲（最高 -${maxStripRecv}）`, tone: 'warn' });
  if (shieldBlocks > 0) pills.push({ key: 'dodge-shield', label: `护盾拦截 ${shieldBlocks} 箭`, tone: 'link' });
  const hasCover = side === 'a' ? vm.hasHussiteCoverA : vm.hasHussiteCoverB;
  if (hasCover) {
    pills.push(
      hussiteAlive > 0
        ? { key: 'hussite-cover', label: '后排减伤 50% · 生效中', tone: 'link' }
        : { key: 'hussite-cover', label: '战车阵亡 · 掩护失效', tone: 'neutral' },
    );
  }
  if (chargeHits > 0) pills.push({ key: 'charge-attack', label: `蓄力重击已触发 ${chargeHits} 次`, tone: 'warn' });
  if (regenHealed >= 1) pills.push({ key: 'regen', label: `累计回血 +${regenHealed}`, tone: 'good' });
  if (maxKillStacks > 0) pills.push({ key: 'kill-scaling', label: `击杀成长最高 +${maxKillStacks} 攻`, tone: 'link' });
  appendStatusSpecialPills(sf, sOff, pills);
  return pills;
}
