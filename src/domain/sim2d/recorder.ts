/**
 * issue 2015：紧凑逐帧回放快照采样器（P1-4：Float64Array times/rowHp + Float32Array 单位/弹道/特效）与离散关键事件。
 * 严格守住首帧 t=0、末帧 times/rowAlive/rowHp 与 summary 严格 === 同源不变量，帧数上限 1200（自适应抽稀）。
 */
import {
  SIM2D_BATTLE_ENV_PHYSICS,
  SIM2D_EFFECT_STRIDE,
  SIM2D_MAX_RAW_BUFFER_BYTES,
  SIM2D_MAX_REPLAY_BYTES,
  SIM2D_MAX_SNAPSHOT_FRAMES,
  SIM2D_PHYSICS,
  SIM2D_PROJ_END_STRIDE,
  SIM2D_PROJ_STRIDE,
  SIM2D_SIDE_SPECIAL_STRIDE,
  SIM2D_UNIT_FRAME_STRIDE,
  SIM2D_UNIT_SPECIAL_STRIDE,
  SIM2D_UNIT_STATE,
  type Sim2dEffectEmit,
  type Sim2dEvent,
  type Sim2dReplay,
  type Sim2dRuntimeProjectile,
  type Sim2dRuntimeUnit,
  type Sim2dSpecialTelemetry,
  type Sim2dUnitMeta,
} from './types';

function rawFrameBytes(fr: RawFrame): number {
  return (
    8 +
    fr.unitData.byteLength +
    (fr.unitSpecialData?.byteLength ?? 0) +
    (fr.sideSpecialData?.byteLength ?? 0) +
    fr.rowAlive.byteLength +
    fr.rowHp.byteLength +
    fr.projData.byteLength +
    fr.effectData.byteLength
  );
}

function estimateFinalReplayBytes(kept: readonly RawFrame[], unitCount: number, totalRows: number, recordSpecial: boolean): number {
  const fCount = kept.length;
  const fixedPerFrame = 8 + 20 * unitCount + (recordSpecial ? SIM2D_UNIT_SPECIAL_STRIDE * unitCount + 2 * SIM2D_SIDE_SPECIAL_STRIDE * 4 : 0) + 10 * totalRows;
  let projEffFloats = 0;
  for (let i = 0; i < fCount; i++) {
    const fr = kept[i]!;
    projEffFloats += fr.projData.length + fr.effectData.length;
  }
  return fCount * fixedPerFrame + 8 * (fCount + 1) + 4 * projEffFloats;
}

function sampleEndpoints(source: readonly RawFrame[], maxFrames: number): RawFrame[] {
  const n = source.length;
  if (n <= maxFrames) return source.slice();
  if (maxFrames <= 2) return n >= 2 ? [source[0]!, source[n - 1]!] : source.slice();
  const pinned = new Set<number>([0, n - 1]);
  for (let i = 1; i < n - 1; i++) {
    if (source[i]!.forced && pinned.size < maxFrames) pinned.add(i);
  }
  const candidates: number[] = [];
  for (let i = 1; i < n - 1; i++) {
    if (!pinned.has(i)) candidates.push(i);
  }
  const remainSlots = Math.max(0, maxFrames - pinned.size);
  if (remainSlots > 0 && candidates.length > 0) {
    const step = candidates.length / remainSlots;
    for (let i = 0; i < remainSlots; i++) {
      const idx = candidates[Math.min(candidates.length - 1, Math.floor(i * step))]!;
      pinned.add(idx);
    }
  }
  return [...pinned].sort((a, b) => a - b).map((idx) => source[idx]!);
}

interface ActiveEffect {
  kind: number;
  x: number;
  y: number;
  radius: number;
  angle: number;
  bornAt: number;
  duration: number;
}

interface RawFrame {
  t: number;
  forced?: boolean;
  unitData: Float32Array;
  unitSpecialData?: Uint8Array;
  sideSpecialData?: Float32Array;
  rowAlive: Uint16Array;
  rowHp: Float64Array;
  projData: Float32Array;
  projIds?: Uint32Array;
  effectData: Float32Array;
}

export class Sim2dRecorder {
  private readonly enabled: boolean;
  private readonly recordSpecial: boolean;
  private readonly chokeHalfWidth?: number;
  private readonly aRowCount: number;
  private readonly bRowCount: number;
  private readonly sampleInterval: number;
  private sampleStride = 1;
  private rawBytes = 0;
  private nextSampleAt = 0;
  private readonly frames: RawFrame[] = [];
  private readonly events: Sim2dEvent[] = [];
  private readonly effects: ActiveEffect[] = [];
  private projEndMap: Map<number, readonly [number, number]> | null = null;
  private minX = -4;
  private maxX = 4;
  private minY = -4;
  private maxY = 4;
  private hasBounds = false;

  constructor(enabled: boolean, aRowCount: number, bRowCount: number, snapshotFps: number, recordSpecial = false, chokeHalfWidth?: number) {
    this.enabled = enabled;
    this.recordSpecial = recordSpecial;
    this.chokeHalfWidth = chokeHalfWidth;
    this.aRowCount = aRowCount;
    this.bRowCount = bRowCount;
    const fps = Number.isFinite(snapshotFps) && snapshotFps > 0 ? Math.min(60, snapshotFps) : 10;
    this.sampleInterval = 1 / fps;
  }

  emitEffect(e: Sim2dEffectEmit, now: number): void {
    if (!this.enabled) return;
    this.effects.push({
      kind: e.kind,
      x: e.x,
      y: e.y,
      radius: e.radius,
      angle: e.angle ?? 0,
      bornAt: now,
      duration: Math.max(0.05, e.duration ?? 0.3),
    });
  }

  recordEvent(ev: Sim2dEvent): void {
    this.events.push(ev);
  }

  recordProjectileEnd(id: number, endX: number, endY: number): void {
    if (!this.enabled) return;
    if (!Number.isFinite(endX) || !Number.isFinite(endY)) return;
    if (!this.projEndMap) this.projEndMap = new Map();
    this.projEndMap.set(id, [endX, endY]);
  }

  /** 若事件时刻已与上一采样帧精确重合，则原地补记关键帧标记，避免追加非网格帧。 */
  markLastFrameForced(time: number): boolean {
    if (!this.enabled || this.frames.length === 0) return false;
    const last = this.frames[this.frames.length - 1]!;
    if (Math.abs(last.t - time) > 1e-9) return false;
    last.forced = true;
    return true;
  }

  private expandBounds(x: number, y: number, r: number): void {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    const pad = Math.max(1.5, r + 1.0);
    if (!this.hasBounds) {
      this.minX = x - pad;
      this.maxX = x + pad;
      this.minY = y - pad;
      this.maxY = y + pad;
      this.hasBounds = true;
      return;
    }
    if (x - pad < this.minX) this.minX = x - pad;
    if (x + pad > this.maxX) this.maxX = x + pad;
    if (y - pad < this.minY) this.minY = y - pad;
    if (y + pad > this.maxY) this.maxY = y + pad;
  }

  capture(
    time: number,
    units: readonly Sim2dRuntimeUnit[],
    projectiles: readonly Sim2dRuntimeProjectile[],
    force: boolean,
    telemetry?: Sim2dSpecialTelemetry,
  ): void {
    if (!this.enabled) return;
    if (!force && time + 1e-9 < this.nextSampleAt) return;
    if (!force || (time > 1e-9 && time + 1e-9 >= this.nextSampleAt)) {
      const step = this.sampleInterval * this.sampleStride;
      while (this.nextSampleAt <= time + 1e-9) this.nextSampleAt += step;
    }

    // 清理过期瞬态特效
    let ew = 0;
    for (let i = 0; i < this.effects.length; i++) {
      const ef = this.effects[i]!;
      if (time - ef.bornAt <= ef.duration + 1e-9) {
        if (ew !== i) this.effects[ew] = ef;
        ew++;
      }
    }
    this.effects.length = ew;

    const unitCount = units.length;
    const unitData = new Float32Array(unitCount * SIM2D_UNIT_FRAME_STRIDE);
    const unitSpecialData = this.recordSpecial ? new Uint8Array(unitCount * SIM2D_UNIT_SPECIAL_STRIDE) : undefined;
    const sideSpecialData = this.recordSpecial ? new Float32Array(2 * SIM2D_SIDE_SPECIAL_STRIDE) : undefined;
    const totalRows = this.aRowCount + this.bRowCount;
    const rowAlive = new Uint16Array(totalRows);
    const rowHp = new Float64Array(totalRows);

    let dismountAliveA = 0;
    let dismountAliveB = 0;
    let hussiteAliveA = 0;
    let hussiteAliveB = 0;
    let formMonaspaA = 0;
    let formMonaspaB = 0;
    let formSerpentPctA = 0;
    let formSerpentPctB = 0;
    let formShieldWallA = 0;
    let formShieldWallB = 0;
    let slowedAliveA = 0;
    let slowedAliveB = 0;

    for (let i = 0; i < unitCount; i++) {
      const u = units[i]!;
      this.expandBounds(u.x, u.y, u.outlineRadius);
      const base = i * SIM2D_UNIT_FRAME_STRIDE;
      unitData[base] = u.x;
      unitData[base + 1] = u.y;
      unitData[base + 2] = u.facing;
      unitData[base + 3] = u.alive && u.maxHp > 0 ? Math.max(0, Math.min(1, u.hp / u.maxHp)) : 0;
      unitData[base + 4] = u.alive ? u.state : SIM2D_UNIT_STATE.Dead;
      if (u.alive && u.rowIndex >= 0) {
        const rIdx = u.side === 'a' ? u.rowIndex : this.aRowCount + u.rowIndex;
        if (rIdx >= 0 && rIdx < totalRows) {
          rowAlive[rIdx]! += 1;
          rowHp[rIdx]! += u.hp;
        }
      }
      if (unitSpecialData) {
        const sBase = i * SIM2D_UNIT_SPECIAL_STRIDE;
        if (u.alive) {
          const sp = u.special;
          unitSpecialData[sBase] = sp.maxCharge > 0 ? Math.max(0, Math.min(100, Math.round((sp.charge / sp.maxCharge) * 100))) : 0;
          const shieldVal = sp.meleeShieldMax > 0 ? sp.meleeShieldCharges : sp.shieldCharges;
          unitSpecialData[sBase + 1] = Math.max(0, Math.min(255, shieldVal));
          unitSpecialData[sBase + 2] = Math.max(0, Math.min(255, Math.max(sp.armorStripMelee, sp.armorStripPierce)));
          const regenBit = sp.custom?.regenActive ? 0x10 : 0;
          const hussiteBit = sp.custom?.hussiteActive ? 0x20 : 0;
          const auraSourceBit = sp.custom?.auraSourceActive ? 0x40 : 0;
          const formationBuffBit = sp.custom?.formationBuffActive ? 0x80 : 0;
          unitSpecialData[sBase + 3] = (sp.killStacks & 0x0f) | regenBit | hussiteBit | auraSourceBit | formationBuffBit;
          let bleedBit = 0;
          let poisonBit = 0;
          for (let d = 0; d < sp.dotInstances.length; d++) {
            const inst = sp.dotInstances[d]!;
            if (inst.expiresAt <= time + 1e-6) continue;
            if (inst.kind === 'bleed') bleedBit = 0x01;
            else poisonBit = 0x02;
          }
          const slowedBit = sp.slowUntil > time + 1e-6 ? 0x04 : 0;
          const lowHpBit = sp.lowHpTransformed ? 0x08 : 0;
          const rcReadyBit = sp.rangedChargeMax > 0 && sp.rangedCharge >= 1 - 1e-6 ? 0x10 : 0;
          unitSpecialData[sBase + 4] = bleedBit | poisonBit | slowedBit | lowHpBit | rcReadyBit;
          if (slowedBit) {
            if (u.side === 'a') slowedAliveA++;
            else slowedAliveB++;
          }
          if (u.spawnKind === 'dismount') {
            if (u.side === 'a') dismountAliveA++;
            else dismountAliveB++;
          }
          if (hussiteBit) {
            if (u.side === 'a') hussiteAliveA++;
            else hussiteAliveB++;
          }
          if (u.side === 'a') {
            if (sp.formationAttackBonus > formMonaspaA) formMonaspaA = sp.formationAttackBonus;
            if (sp.formationHpPct > formSerpentPctA) formSerpentPctA = sp.formationHpPct;
            if (sp.formationArmorBonus > formShieldWallA) formShieldWallA = sp.formationArmorBonus;
          } else {
            if (sp.formationAttackBonus > formMonaspaB) formMonaspaB = sp.formationAttackBonus;
            if (sp.formationHpPct > formSerpentPctB) formSerpentPctB = sp.formationHpPct;
            if (sp.formationArmorBonus > formShieldWallB) formShieldWallB = sp.formationArmorBonus;
          }
        }
      }
    }

    if (sideSpecialData && telemetry) {
      const writeSide = (
        offset: number,
        sideTel: Sim2dSpecialTelemetry['a'],
        dismountAlive: number,
        hussiteAlive: number,
        formMonaspa: number,
        formSerpentPct: number,
        formShieldWall: number,
        slowedAlive: number,
      ) => {
        sideSpecialData[offset] = dismountAlive;
        sideSpecialData[offset + 1] = sideTel.maxArmorStrippedReceived;
        sideSpecialData[offset + 2] = sideTel.shieldBlocks;
        sideSpecialData[offset + 3] = hussiteAlive;
        sideSpecialData[offset + 4] = sideTel.chargeHits;
        sideSpecialData[offset + 5] = sideTel.regenHealed;
        sideSpecialData[offset + 6] = sideTel.maxKillStacks;
        sideSpecialData[offset + 7] = sideTel.secondaryDamage;
        sideSpecialData[offset + 8] = sideTel.auraCoveredNow;
        sideSpecialData[offset + 9] = sideTel.auraSourceState;
        sideSpecialData[offset + 10] = formMonaspa;
        sideSpecialData[offset + 11] = formSerpentPct;
        sideSpecialData[offset + 12] = formShieldWall;
        sideSpecialData[offset + 13] = sideTel.meleeShieldBlocks;
        sideSpecialData[offset + 14] = sideTel.meleeReflectionDamage;
        sideSpecialData[offset + 15] = Math.round(sideTel.bleedDamage);
        sideSpecialData[offset + 16] = Math.round(sideTel.poisonDamage);
        sideSpecialData[offset + 17] = slowedAlive;
        sideSpecialData[offset + 18] = sideTel.atkSpeedPeakStacks;
        sideSpecialData[offset + 19] = sideTel.atkSpeedMinRof;
        sideSpecialData[offset + 20] = Math.round(sideTel.damagedBonusDamage);
        sideSpecialData[offset + 21] = Math.round(sideTel.hamaskBonusDamage);
        sideSpecialData[offset + 22] = sideTel.lowHpTransformUnits;
        sideSpecialData[offset + 23] = Math.round(sideTel.deathHealHealed);
        sideSpecialData[offset + 24] = sideTel.rangedChargeShots;
        sideSpecialData[offset + 25] = 0;
        sideSpecialData[offset + 26] = 0;
        sideSpecialData[offset + 27] = 0;
      };
      writeSide(0, telemetry.a, dismountAliveA, hussiteAliveA, formMonaspaA, formSerpentPctA, formShieldWallA, slowedAliveA);
      writeSide(SIM2D_SIDE_SPECIAL_STRIDE, telemetry.b, dismountAliveB, hussiteAliveB, formMonaspaB, formSerpentPctB, formShieldWallB, slowedAliveB);
    }

    const projCount = Math.min(projectiles.length, SIM2D_PHYSICS.MAX_FRAME_PROJECTILES);
    const projData = new Float32Array(projCount * SIM2D_PROJ_STRIDE);
    const projIds = projCount > 0 ? new Uint32Array(projCount) : undefined;
    for (let i = 0; i < projCount; i++) {
      const p = projectiles[i]!;
      const base = i * SIM2D_PROJ_STRIDE;
      if (projIds) projIds[i] = p.id;
      projData[base] = p.x;
      projData[base + 1] = p.y;
      projData[base + 2] = p.dirX * p.speed;
      projData[base + 3] = p.dirY * p.speed;
      projData[base + 4] = p.attackerSide === 'a' ? 0 : 1;
      projData[base + 5] = p.kind;
      projData[base + 6] = Math.max(0, Math.min(1, p.traveled / Math.max(1e-6, p.flightDist)));
    }

    const effCount = Math.min(this.effects.length, SIM2D_PHYSICS.MAX_FRAME_EFFECTS);
    const effectData = new Float32Array(effCount * SIM2D_EFFECT_STRIDE);
    for (let i = 0; i < effCount; i++) {
      const ef = this.effects[i]!;
      const base = i * SIM2D_EFFECT_STRIDE;
      effectData[base] = ef.x;
      effectData[base + 1] = ef.y;
      effectData[base + 2] = ef.radius;
      effectData[base + 3] = ef.angle;
      effectData[base + 4] = ef.kind;
      effectData[base + 5] = Math.max(0, Math.min(1, (time - ef.bornAt) / ef.duration));
    }

    const frame: RawFrame = {
      t: time,
      ...(force ? { forced: true } : {}),
      unitData,
      ...(unitSpecialData ? { unitSpecialData } : {}),
      ...(sideSpecialData ? { sideSpecialData } : {}),
      rowAlive,
      rowHp,
      projData,
      ...(projIds ? { projIds } : {}),
      effectData,
    };
    // 末帧若与前一采样时刻重合则原地覆写以保证单调与末帧严格对齐
    const frameBytes = rawFrameBytes(frame);
    if (force && this.frames.length > 0 && Math.abs(this.frames[this.frames.length - 1]!.t - time) <= 1e-9) {
      const prev = this.frames[this.frames.length - 1]!;
      this.rawBytes -= rawFrameBytes(prev);
      this.frames[this.frames.length - 1] = prev.forced ? { ...frame, forced: true } : frame;
      this.rawBytes += frameBytes;
    } else {
      this.frames.push(frame);
      this.rawBytes += frameBytes;
    }
    if (!force && this.rawBytes > SIM2D_MAX_RAW_BUFFER_BYTES && this.frames.length >= 4) {
      this.compactRawFrames(time);
    }
  }

  /** issue 2044 Layer 1：录制期 RawFrame[] 超 6 MiB 时确定性 2x 压实（始终保留首帧、末帧与关键强制帧） */
  private compactRawFrames(time: number): void {
    const n = this.frames.length;
    const compacted: RawFrame[] = [this.frames[0]!];
    let bytes = rawFrameBytes(this.frames[0]!);
    for (let i = 1; i < n - 1; i++) {
      const fr = this.frames[i]!;
      if (i % 2 === 0 || fr.forced) {
        compacted.push(fr);
        bytes += rawFrameBytes(fr);
      }
    }
    const last = this.frames[n - 1]!;
    compacted.push(last);
    bytes += rawFrameBytes(last);
    this.frames.length = 0;
    for (let i = 0; i < compacted.length; i++) this.frames.push(compacted[i]!);
    this.rawBytes = bytes;
    this.sampleStride *= 2;
    this.nextSampleAt = time + this.sampleInterval * this.sampleStride;
  }

  /** issue 2044 Layer 2 + issue 2045：先限帧数 <= 1200（保留首尾与强制关键事件帧），再按精确 10-buffer 字节上限 <= 5 MiB 均匀抽稀 */
  private decimateFrames(unitCount: number, totalRows: number): RawFrame[] {
    let kept = this.frames.length <= SIM2D_MAX_SNAPSHOT_FRAMES ? this.frames : sampleEndpoints(this.frames, SIM2D_MAX_SNAPSHOT_FRAMES);
    let est = estimateFinalReplayBytes(kept, unitCount, totalRows, this.recordSpecial);
    if (est <= SIM2D_MAX_REPLAY_BYTES || kept.length <= 2) return kept;
    for (let iter = 0; iter < 12 && est > SIM2D_MAX_REPLAY_BYTES && kept.length > 2; iter++) {
      const ratio = SIM2D_MAX_REPLAY_BYTES / est;
      const backoff = iter === 0 ? 1 : 0.95;
      const rawTarget = Math.floor(kept.length * ratio * backoff);
      const target = Math.max(2, Math.min(kept.length - 1, rawTarget));
      kept = sampleEndpoints(this.frames, target);
      est = estimateFinalReplayBytes(kept, unitCount, totalRows, this.recordSpecial);
    }
    return kept;
  }

  finalize(metas: readonly Sim2dUnitMeta[]): Sim2dReplay | undefined {
    if (!this.enabled) return undefined;
    const unitCount = metas.length;
    const totalRows = this.aRowCount + this.bRowCount;
    const kept = this.decimateFrames(unitCount, totalRows);
    const frameCount = kept.length;

    const times = new Float64Array(frameCount);
    const unitFrames = new Float32Array(frameCount * unitCount * SIM2D_UNIT_FRAME_STRIDE);
    const unitSpecialFrames = this.recordSpecial ? new Uint8Array(frameCount * unitCount * SIM2D_UNIT_SPECIAL_STRIDE) : undefined;
    const sideSpecialFrames = this.recordSpecial ? new Float32Array(frameCount * 2 * SIM2D_SIDE_SPECIAL_STRIDE) : undefined;
    const rowAlive = new Uint16Array(frameCount * totalRows);
    const rowHp = new Float64Array(frameCount * totalRows);
    const projFrameOffsets = new Uint32Array(frameCount + 1);
    const effectFrameOffsets = new Uint32Array(frameCount + 1);

    let totalProjFloats = 0;
    let totalEffFloats = 0;
    for (let f = 0; f < frameCount; f++) {
      const fr = kept[f]!;
      totalProjFloats += fr.projData.length;
      totalEffFloats += fr.effectData.length;
    }
    const projectiles = new Float32Array(totalProjFloats);
    const effects = new Float32Array(totalEffFloats);

    let projCursor = 0;
    let effCursor = 0;
    for (let f = 0; f < frameCount; f++) {
      const fr = kept[f]!;
      times[f] = fr.t;
      // 兼容动态 spawnUnit：早期帧短于最终 unitCount 时，未出生槽位记为 Unborn（unitSpecialFrames 保持全 0）
      const frameUnitBase = f * unitCount * SIM2D_UNIT_FRAME_STRIDE;
      unitFrames.set(fr.unitData, frameUnitBase);
      const existingUnits = fr.unitData.length / SIM2D_UNIT_FRAME_STRIDE;
      for (let u = existingUnits; u < unitCount; u++) {
        unitFrames[frameUnitBase + u * SIM2D_UNIT_FRAME_STRIDE + 4] = SIM2D_UNIT_STATE.Unborn;
      }
      if (unitSpecialFrames && fr.unitSpecialData) {
        unitSpecialFrames.set(fr.unitSpecialData, f * unitCount * SIM2D_UNIT_SPECIAL_STRIDE);
      }
      if (sideSpecialFrames && fr.sideSpecialData) {
        sideSpecialFrames.set(fr.sideSpecialData, f * 2 * SIM2D_SIDE_SPECIAL_STRIDE);
      }
      rowAlive.set(fr.rowAlive, f * totalRows);
      rowHp.set(fr.rowHp, f * totalRows);

      projFrameOffsets[f] = projCursor / SIM2D_PROJ_STRIDE;
      projectiles.set(fr.projData, projCursor);
      projCursor += fr.projData.length;

      effectFrameOffsets[f] = effCursor / SIM2D_EFFECT_STRIDE;
      effects.set(fr.effectData, effCursor);
      effCursor += fr.effectData.length;
    }
    projFrameOffsets[frameCount] = projCursor / SIM2D_PROJ_STRIDE;
    effectFrameOffsets[frameCount] = effCursor / SIM2D_EFFECT_STRIDE;

    const totalProjCount = projCursor / SIM2D_PROJ_STRIDE;
    const baseBytes =
      times.byteLength +
      unitFrames.byteLength +
      (unitSpecialFrames?.byteLength ?? 0) +
      (sideSpecialFrames?.byteLength ?? 0) +
      rowAlive.byteLength +
      rowHp.byteLength +
      projFrameOffsets.byteLength +
      projectiles.byteLength +
      effectFrameOffsets.byteLength +
      effects.byteLength;
    let projEndPos: Float32Array | undefined;
    if (totalProjCount > 0 && baseBytes + totalProjCount * SIM2D_PROJ_END_STRIDE * 4 <= SIM2D_MAX_REPLAY_BYTES) {
      projEndPos = new Float32Array(totalProjCount * SIM2D_PROJ_END_STRIDE);
      let outCursor = 0;
      let fallbackLastPos: Map<number, readonly [number, number]> | null = null;
      for (let f = 0; f < frameCount; f++) {
        const fr = kept[f]!;
        const ids = fr.projIds;
        const pCount = fr.projData.length / SIM2D_PROJ_STRIDE;
        for (let i = 0; i < pCount; i++) {
          const id = ids ? ids[i]! : 0;
          let end = this.projEndMap?.get(id);
          if (!end) {
            if (!fallbackLastPos) {
              fallbackLastPos = new Map();
              for (let kf = 0; kf < frameCount; kf++) {
                const kfr = kept[kf]!;
                const kids = kfr.projIds;
                if (!kids) continue;
                const kpCount = kfr.projData.length / SIM2D_PROJ_STRIDE;
                for (let ki = 0; ki < kpCount; ki++) {
                  const ko = ki * SIM2D_PROJ_STRIDE;
                  fallbackLastPos.set(kids[ki]!, [kfr.projData[ko]!, kfr.projData[ko + 1]!]);
                }
              }
            }
            const ko = i * SIM2D_PROJ_STRIDE;
            end = fallbackLastPos.get(id) ?? [fr.projData[ko]!, fr.projData[ko + 1]!];
          }
          projEndPos[outCursor++] = end[0];
          projEndPos[outCursor++] = end[1];
        }
      }
    }
    this.projEndMap?.clear();
    this.projEndMap = null;
    this.frames.length = 0;

    const chokeBound = this.chokeHalfWidth !== undefined ? this.chokeHalfWidth + SIM2D_BATTLE_ENV_PHYSICS.CHOKEPOINT_BOUNDS_PAD_Y : undefined;
    const minY = chokeBound !== undefined ? Math.min(this.minY, -chokeBound) : this.minY;
    const maxY = chokeBound !== undefined ? Math.max(this.maxY, chokeBound) : this.maxY;

    return {
      bounds: { minX: this.minX, maxX: this.maxX, minY, maxY },
      frameCount,
      unitCount,
      aRowCount: this.aRowCount,
      bRowCount: this.bRowCount,
      units: metas,
      times,
      unitFrames,
      rowAlive,
      rowHp,
      projFrameOffsets,
      projectiles,
      ...(projEndPos ? { projEndPos } : {}),
      effectFrameOffsets,
      effects,
      events: this.events,
      ...(unitSpecialFrames ? { unitSpecialFrames } : {}),
      ...(sideSpecialFrames ? { sideSpecialFrames } : {}),
    };
  }
}
