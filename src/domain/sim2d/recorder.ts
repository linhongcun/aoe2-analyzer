/**
 * issue 2015：紧凑逐帧回放快照采样器（P1-4：Float64Array times/rowHp + Float32Array 单位/弹道/特效）与离散关键事件。
 * 严格守住首帧 t=0、末帧 times/rowAlive/rowHp 与 summary 严格 === 同源不变量，帧数上限 1200（自适应抽稀）。
 */
import {
  SIM2D_EFFECT_STRIDE,
  SIM2D_MAX_SNAPSHOT_FRAMES,
  SIM2D_PHYSICS,
  SIM2D_PROJ_STRIDE,
  SIM2D_UNIT_FRAME_STRIDE,
  SIM2D_UNIT_STATE,
  type Sim2dEffectEmit,
  type Sim2dEvent,
  type Sim2dReplay,
  type Sim2dRuntimeProjectile,
  type Sim2dRuntimeUnit,
  type Sim2dUnitMeta,
} from './types';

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
  unitData: Float32Array;
  rowAlive: Uint16Array;
  rowHp: Float64Array;
  projData: Float32Array;
  effectData: Float32Array;
}

export class Sim2dRecorder {
  private readonly enabled: boolean;
  private readonly aRowCount: number;
  private readonly bRowCount: number;
  private readonly sampleInterval: number;
  private nextSampleAt = 0;
  private readonly frames: RawFrame[] = [];
  private readonly events: Sim2dEvent[] = [];
  private readonly effects: ActiveEffect[] = [];
  private minX = -4;
  private maxX = 4;
  private minY = -4;
  private maxY = 4;
  private hasBounds = false;

  constructor(enabled: boolean, aRowCount: number, bRowCount: number, snapshotFps: number) {
    this.enabled = enabled;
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

  capture(time: number, units: readonly Sim2dRuntimeUnit[], projectiles: readonly Sim2dRuntimeProjectile[], force: boolean): void {
    if (!this.enabled) return;
    if (!force && time + 1e-9 < this.nextSampleAt) return;
    if (!force) {
      while (this.nextSampleAt <= time + 1e-9) this.nextSampleAt += this.sampleInterval;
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
    const totalRows = this.aRowCount + this.bRowCount;
    const rowAlive = new Uint16Array(totalRows);
    const rowHp = new Float64Array(totalRows);

    for (let i = 0; i < unitCount; i++) {
      const u = units[i]!;
      this.expandBounds(u.x, u.y, u.outlineRadius);
      const base = i * SIM2D_UNIT_FRAME_STRIDE;
      unitData[base] = u.x;
      unitData[base + 1] = u.y;
      unitData[base + 2] = u.facing;
      unitData[base + 3] = u.alive && u.maxHp > 0 ? Math.max(0, Math.min(1, u.hp / u.maxHp)) : 0;
      unitData[base + 4] = u.alive ? u.state : SIM2D_UNIT_STATE.Dead;
      if (u.alive) {
        const rIdx = u.side === 'a' ? u.rowIndex : this.aRowCount + u.rowIndex;
        if (rIdx >= 0 && rIdx < totalRows) {
          rowAlive[rIdx]! += 1;
          rowHp[rIdx]! += u.hp;
        }
      }
    }

    const projCount = Math.min(projectiles.length, SIM2D_PHYSICS.MAX_FRAME_PROJECTILES);
    const projData = new Float32Array(projCount * SIM2D_PROJ_STRIDE);
    for (let i = 0; i < projCount; i++) {
      const p = projectiles[i]!;
      const base = i * SIM2D_PROJ_STRIDE;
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

    // 末帧若与前一采样时刻重合则原地覆写以保证单调与末帧严格对齐
    if (force && this.frames.length > 0 && Math.abs(this.frames[this.frames.length - 1]!.t - time) <= 1e-9) {
      this.frames[this.frames.length - 1] = { t: time, unitData, rowAlive, rowHp, projData, effectData };
    } else {
      this.frames.push({ t: time, unitData, rowAlive, rowHp, projData, effectData });
    }
  }

  /** 自适应抽稀至 <= SIM2D_MAX_SNAPSHOT_FRAMES，始终保留首帧与末帧 */
  private decimateFrames(): RawFrame[] {
    const n = this.frames.length;
    if (n <= SIM2D_MAX_SNAPSHOT_FRAMES) return this.frames;
    const out: RawFrame[] = [this.frames[0]!];
    const innerSlots = SIM2D_MAX_SNAPSHOT_FRAMES - 2;
    const step = (n - 2) / innerSlots;
    for (let i = 0; i < innerSlots; i++) {
      const idx = 1 + Math.min(n - 3, Math.floor(i * step));
      out.push(this.frames[idx]!);
    }
    out.push(this.frames[n - 1]!);
    return out;
  }

  finalize(metas: readonly Sim2dUnitMeta[]): Sim2dReplay | undefined {
    if (!this.enabled) return undefined;
    const kept = this.decimateFrames();
    const frameCount = kept.length;
    const unitCount = metas.length;
    const totalRows = this.aRowCount + this.bRowCount;

    const times = new Float64Array(frameCount);
    const unitFrames = new Float32Array(frameCount * unitCount * SIM2D_UNIT_FRAME_STRIDE);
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
      // 兼容动态 spawnUnit：早期帧短于最终 unitCount 时，未出生槽位默认为 Dead
      const frameUnitBase = f * unitCount * SIM2D_UNIT_FRAME_STRIDE;
      unitFrames.set(fr.unitData, frameUnitBase);
      const existingUnits = fr.unitData.length / SIM2D_UNIT_FRAME_STRIDE;
      for (let u = existingUnits; u < unitCount; u++) {
        unitFrames[frameUnitBase + u * SIM2D_UNIT_FRAME_STRIDE + 4] = SIM2D_UNIT_STATE.Dead;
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

    return {
      bounds: { minX: this.minX, maxX: this.maxX, minY: this.minY, maxY: this.maxY },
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
      effectFrameOffsets,
      effects,
      events: this.events,
    };
  }
}
