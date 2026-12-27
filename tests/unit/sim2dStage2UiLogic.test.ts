/**
 * 阶段 2 纯逻辑单测：
 * - Sim2dPlaybackClock 6 项竞态防护与 60Hz/10Hz 节流解耦
 * - readSim2dPalette 作用域 --duel-side-b / 暗色 hpGood & hpCasing 与 20 根令牌锁
 * - src/features/duel/** 零静态导入 sim2d/engine 或 sim2d/index
 * - positionChokeHpBar 窄口血条翻转/钳制/极窄通道退路与实局 0 丢失/0 压壁
 */
import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { applyCameraPinch, buildSim2dCameraTrajectory, SIM2D_CAMERA_DEFAULTS, type Sim2dCameraRect } from '../../src/domain/sim2d/camera';
import { Sim2dRecorder } from '../../src/domain/sim2d/recorder';
import { runSim2d, SIM2D_BATTLE_ENV_PHYSICS, SIM2D_DEFAULT_SEED, SIM2D_UNIT_FRAME_STRIDE, SIM2D_UNIT_STATE } from '../../src/domain/sim2d';
import { positionChokeHpBar } from '../../src/features/duel/logic/sim2dCanvasShapes';
import { readSim2dPalette, SIM2D_PALETTE_TOKENS } from '../../src/features/duel/logic/sim2dPalette';
import { createSim2dPlaybackClock, type Sim2dClockSnapshot } from '../../src/features/duel/logic/sim2dPlaybackClock';
import { clearSim2dStampCache, getSim2dUnitStamp, resolveSim2dStampShape } from '../../src/features/duel/logic/sim2dStampCache';
import type { Sim2dUnitMeta } from '../../src/domain/sim2d/types';
// @ts-expect-error 纯 JS 分层脚本
import { parseImports, ROOT } from '../../scripts/check-layers.mjs';
import { makeCivFighter, row } from './sim2dFixtures';

function listDuelSourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) out.push(...listDuelSourceFiles(full));
    else if (/\.(ts|tsx)$/.test(name)) out.push(full);
  }
  return out;
}

describe('sim2d Stage 2: playback clock race guards & 60Hz/10Hz decoupling', () => {
  it('handles seek, end-restart, setSpeed jump guard, visibility cap, reset gen guard, dispose & 10Hz UI throttle', () => {
    let now = 0;
    let nextId = 1;
    const rafs = new Map<number, (t: number) => void>();
    const cancelled: number[] = [];
    const clock = createSim2dPlaybackClock(2.0, new Float64Array([0, 0.5, 1.0, 1.5, 2.0]), {
      uiThrottleMs: 100,
      maxDeltaSec: 0.1,
      now: () => now,
      requestFrame: (cb) => { const id = nextId++; rafs.set(id, cb); return id; },
      cancelFrame: (id) => { cancelled.push(id); rafs.delete(id); },
    });
    const frameSnaps: Sim2dClockSnapshot[] = [];
    const uiSnaps: Sim2dClockSnapshot[] = [];
    clock.subscribeFrame((s) => frameSnaps.push(s));
    clock.subscribeUi((s) => uiSnaps.push(s));

    const stepRaf = (ms: number) => {
      now += ms;
      const entries = [...rafs.entries()];
      rafs.clear();
      for (const [, cb] of entries) cb(now);
    };

    // 10Hz throttle during 60Hz play
    clock.reset('sig-1', 2.0, new Float64Array([0, 0.5, 1.0, 1.5, 2.0]), true);
    const uiAfterReset = uiSnaps.length;
    const frameAfterReset = frameSnaps.length;
    for (let i = 0; i < 6; i++) stepRaf(16.6); // ~100ms
    expect(frameSnaps.length - frameAfterReset).toBe(6);
    expect(uiSnaps.length - uiAfterReset).toBeLessThanOrEqual(2);

    // 1) seek pauses immediately & syncs both channels
    clock.seek(1.2);
    expect(clock.getSnapshot()).toMatchObject({ t: 1.2, f0: 2, playing: false });
    expect(uiSnaps.at(-1)).toMatchObject({ t: 1.2, f0: 2, playing: false });

    // 2) setSpeed resets lastNow (no jump after long idle)
    clock.play();
    now += 5000;
    clock.setSpeed(2);
    stepRaf(50);
    expect(clock.getSnapshot().t).toBeCloseTo(1.3, 4);

    // 3) visibilitychange hides & caps resumed delta <= 0.1s
    clock.handleVisibilityChange(true);
    expect(rafs.size).toBe(0);
    now += 10_000;
    clock.handleVisibilityChange(false);
    stepRaf(500);
    expect(clock.getSnapshot().t).toBeCloseTo(1.5, 4);

    // 4) reach duration -> clicking play restarts from 0
    for (let i = 0; i < 10; i++) stepRaf(50);
    expect(clock.getSnapshot().playing).toBe(false);
    expect(clock.getSnapshot().t).toBeCloseTo(2.0, 5);
    clock.togglePlay();
    expect(clock.getSnapshot().t).toBe(0);
    expect(clock.getSnapshot().playing).toBe(true);

    // 5) reset increments gen and blocks stale async callbacks
    const staleGen = clock.getGeneration();
    clock.reset('sig-2', 3.0, new Float64Array([0, 1, 2, 3]), false);
    let ran = false;
    expect(clock.runIfCurrent(staleGen, () => { ran = true; })).toBe(false);
    expect(ran).toBe(false);
    expect(clock.runIfCurrent(clock.getGeneration(), () => { ran = true; })).toBe(true);
    expect(ran).toBe(true);

    // 6) dispose cancels active rAF and stops further emissions
    clock.play();
    const callsBefore = frameSnaps.length;
    clock.dispose();
    expect(cancelled.length).toBeGreaterThan(0);
    expect(rafs.size).toBe(0);
    clock.seek(1.0);
    expect(frameSnaps.length).toBe(callsBefore);
  });
});

describe('sim2d Stage 2: palette scoping & static import isolation', () => {
  it('reads scoped --duel-side-b and dark hpGood/hpCasing without altering the 20-token lock', () => {
    expect(Object.keys(SIM2D_PALETTE_TOKENS)).toHaveLength(20);
    const rootDark = {
      getAttribute: () => 'dark',
    } as unknown as Element;
    const scopeEl = {} as Element;
    vi.stubGlobal('getComputedStyle', (el: unknown) => ({
      getPropertyValue: (name: string) => {
        if (el === scopeEl && name === '--duel-side-b') return '#869cf0';
        if (el === scopeEl && name === '--duel-side-b-soft') return '#1c2440';
        const rootMap: Record<string, string> = {
          '--color-text': '#f1f5f9',
          '--color-bg': '#0b1120',
          '--color-link': '#60a5fa',
          '--color-tree-unit-rg': '#869cf0',
          '--color-good': '#4ade80',
        };
        return rootMap[name] ?? '';
      },
    }));
    try {
      const dark = readSim2dPalette(rootDark, scopeEl);
      expect(dark.isDark).toBe(true);
      expect(dark.sideB).toBe('#869cf0');
      expect(dark.hpGood).toBe('#f1f5f9');
      expect(dark.hpCasing).toBe('#0b1120');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('forbids static imports of sim2d/engine or sim2d/index anywhere under src/features/duel/', () => {
    const files = listDuelSourceFiles(join(ROOT, 'src/features/duel'));
    const hits: string[] = [];
    for (const file of files) {
      for (const edge of parseImports(file)) {
        if (edge.typeOnly || edge.dynamic || !edge.to) continue;
        if (edge.to === 'src/domain/sim2d/index.ts' || edge.to === 'src/domain/sim2d/engine.ts') {
          hits.push(`${file} -> ${edge.to}`);
        }
      }
    }
    expect(hits).toEqual([]);
  });
});

describe('sim2d Stage 2: chokepoint HP bar flip, clamp & ultra-narrow fallback', () => {
  it('matches exact gap/barH/pad invariants across ultra-narrow channels and real chokepoint battles', () => {
    for (const dense of [true, false]) {
      for (const dark of [true, false]) {
        for (const r of [2, 11, 16]) {
          for (const height of [0, 0.01, 1.5, 2.3999, 2.4, 3, 4, 4.4, 5.9, 6, 12, 45]) {
            for (const sy of [11, 11 + height / 2, 11 + height]) {
              const { topY, barH, pad } = positionChokeHpBar(sy, r, dense, dark, 11, 11 + height);
              const base = dense ? 2.4 : r >= 11 ? 4 : 3;
              expect(Number.isFinite(topY + barH + pad)).toBe(true);
              expect(barH).toBeCloseTo(Math.min(base, height), 6);
              expect(pad).toBeCloseTo(Math.max(0, Math.min(dark ? 1 : 0, (height - base) / 2)), 6);
              expect(topY - pad).toBeGreaterThanOrEqual(11 - 1e-6);
              expect(topY + barH + pad).toBeLessThanOrEqual(11 + height + 1e-6);
            }
          }
        }
      }
    }

    const arb = makeCivFighter(492, 'Britons', 4, { techMode: 'full' });
    const pal = makeCivFighter(569, 'Franks', 4, { techMode: 'full' });
    const res = runSim2d({
      a: [row(492, 60, arb)],
      b: [row(569, 60, pal)],
      options: { seed: SIM2D_DEFAULT_SEED, recordReplay: true, terrain: 'chokepoint', elevation: 'a' },
    });
    expect(res.status === 'ok' && res.replay !== undefined).toBe(true);
    if (res.status === 'ok' && res.replay) {
      const rep = res.replay;
      const traj = buildSim2dCameraTrajectory(rep, 332 / 200);
      let drawn = 0, lost = 0, overlapWall = 0;
      for (const isDark of [false, true]) {
        for (let f = 0; f < rep.frameCount; f += 2) {
          const hw = traj.halfW[f]!, cy = traj.cy[f]!, scale = 332 / (hw * 2);
          const toY = (wy: number) => 100 + (wy - cy) * scale;
          const top = toY(-SIM2D_BATTLE_ENV_PHYSICS.CHOKEPOINT_HALF_WIDTH) + 1;
          const bot = toY(SIM2D_BATTLE_ENV_PHYSICS.CHOKEPOINT_HALF_WIDTH) - 1;
          const denseMode = rep.unitCount > 120 || scale < 13;
          for (let i = 0; i < rep.unitCount; i++) {
            const o = (f * rep.unitCount + i) * SIM2D_UNIT_FRAME_STRIDE;
            const st = rep.unitFrames[o + 4]!;
            if (st === SIM2D_UNIT_STATE.Dead || st === SIM2D_UNIT_STATE.Unborn) continue;
            const sy = toY(rep.unitFrames[o + 1]!);
            const rPx = denseMode ? Math.min(scale < 12.5 ? 6.5 : 18, Math.max(scale < 12.5 ? 3.5 : scale < 16 ? 4.4 : 5.2, rep.units[i]!.outlineRadius * scale)) : Math.min(18, Math.max(6, rep.units[i]!.outlineRadius * scale));
            const strokePad = rep.units[i]!.side === 'b' ? 1.1 : 0.7;
            const rDraw = Math.min(rPx, Math.max(2.0, Math.max(0, Math.min(sy - top, bot - sy)) - strokePad));
            const pos = positionChokeHpBar(sy, rDraw, denseMode, isDark, top, bot);
            drawn++;
            if (pos.barH <= 0 || pos.topY + pos.barH + pos.pad <= top || pos.topY - pos.pad >= bot) lost++;
            if (pos.topY - pos.pad < top - 1e-4 || pos.topY + pos.barH + pos.pad > bot + 1e-4) overlapWall++;
          }
        }
      }
      expect(drawn).toBeGreaterThan(1000);
      expect(lost).toBe(0);
      expect(overlapWall).toBe(0);
    }
  });
});

describe('sim2d R1 fixes: asymmetric pinch anchor & lazy recorder map', () => {
  it('keeps the world point under the previous midpoint anchored to the next midpoint across 1/4/8/16 steps', () => {
    const overview: Sim2dCameraRect = { cx: 0, cy: 0, halfW: 30, halfH: 18 };
    const start: Sim2dCameraRect = { cx: 0, cy: 0, halfW: 15, halfH: 9 }; // zoom 2×, plenty of slack before clamping
    const fx1 = 0.35;
    const fy1 = 0.45;
    const fx2Start = 0.55;
    const fx2End = 0.75; // distance doubles (0.20 -> 0.40), midpoint shifts right by +0.10
    const fy2 = 0.45;

    for (const steps of [1, 4, 8, 16]) {
      let cur = start;
      let prevDist = Math.hypot(fx2Start - fx1, fy2 - fy1);
      let prevMidX = (fx1 + fx2Start) * 0.5;
      let prevMidY = (fy1 + fy2) * 0.5;

      for (let i = 1; i <= steps; i++) {
        const fx2Next = fx2Start + ((fx2End - fx2Start) * i) / steps;
        const nextDist = Math.hypot(fx2Next - fx1, fy2 - fy1);
        const nextMidX = (fx1 + fx2Next) * 0.5;
        const nextMidY = (fy1 + fy2) * 0.5;

        const anchorWx = cur.cx + (prevMidX - 0.5) * 2 * cur.halfW;
        const anchorWy = cur.cy + (prevMidY - 0.5) * 2 * cur.halfH;

        const next = applyCameraPinch(cur, overview, nextDist / prevDist, prevMidX, prevMidY, nextMidX, nextMidY);
        const resolvedWx = next.cx + (nextMidX - 0.5) * 2 * next.halfW;
        const resolvedWy = next.cy + (nextMidY - 0.5) * 2 * next.halfH;

        expect(Math.abs(resolvedWx - anchorWx)).toBeLessThan(1e-4);
        expect(Math.abs(resolvedWy - anchorWy)).toBeLessThan(1e-4);
        expect(next.halfW).toBeGreaterThanOrEqual(overview.halfW / SIM2D_CAMERA_DEFAULTS.MAX_MANUAL_ZOOM - 1e-6);

        cur = next;
        prevDist = nextDist;
        prevMidX = nextMidX;
        prevMidY = nextMidY;
      }
      // Total zoom after distance doubles from 2× -> 4× (unclamped inside overview)
      expect(overview.halfW / cur.halfW).toBeCloseTo(4, 4);
    }
  });

  it('allocates projEndMap lazily only when recording is enabled and a projectile ends', () => {
    const disabled = new Sim2dRecorder(false, 1, 1, 10);
    disabled.recordProjectileEnd(7, 3, 4);
    expect((disabled as unknown as { projEndMap: unknown }).projEndMap).toBeNull();

    const enabled = new Sim2dRecorder(true, 1, 1, 10);
    expect((enabled as unknown as { projEndMap: unknown }).projEndMap).toBeNull();
    enabled.recordProjectileEnd(7, 3, 4);
    const map = (enabled as unknown as { projEndMap: Map<number, readonly [number, number]> | null }).projEndMap;
    expect(map).toBeInstanceOf(Map);
    expect(map?.get(7)).toEqual([3, 4]);
  });
});

describe('sim2d R2 fix: stamp cache radius quantization boundary & shape parity', () => {
  it('never leaks row 1/2 shapes into the two-state fallback key across r=4.25/4.4/4.49/4.5 regardless of draw order', () => {
    for (const r of [4.25, 4.4, 4.49]) {
      for (const rowIndex of [0, 1, 2]) {
        expect(resolveSim2dStampShape({ rowIndex }, 3, r)).toEqual({ useRowShape: false, rowBucket: -1 });
      }
    }
    expect(resolveSim2dStampShape({ rowIndex: 0 }, 3, 4.5)).toEqual({ useRowShape: true, rowBucket: 0 });
    expect(resolveSim2dStampShape({ rowIndex: 1 }, 3, 4.5)).toEqual({ useRowShape: true, rowBucket: 1 });
    expect(resolveSim2dStampShape({ rowIndex: 2 }, 3, 4.5)).toEqual({ useRowShape: true, rowBucket: 2 });

    const opsByCanvas = new WeakMap<object, string[]>();
    vi.stubGlobal('document', {
      createElement: () => {
        const ops: string[] = [];
        const canvas = {
          width: 0,
          height: 0,
          getContext: () => ({
            setTransform: () => undefined,
            beginPath: () => { ops.push('begin'); },
            moveTo: () => { ops.push('move'); },
            lineTo: () => { ops.push('line'); },
            rect: () => { ops.push('rect'); },
            arc: () => { ops.push('arc'); },
            closePath: () => { ops.push('close'); },
            fill: () => { ops.push('fill'); },
            stroke: () => { ops.push('stroke'); },
            fillStyle: '',
            strokeStyle: '',
            lineWidth: 0,
          }),
        };
        opsByCanvas.set(canvas, ops);
        return canvas;
      },
    });
    try {
      const makeUnit = (rowIndex: number, ranged: boolean): Sim2dUnitMeta => ({
        id: rowIndex, side: 'a', rowIndex, uid: 500 + rowIndex, name: `u${rowIndex}`, ranged, rng: ranged ? 5 : 0,
        collisionRadius: 0.2, outlineRadius: 0.25, maxHp: 60, cost: { food: 60 }, costTotal: 60,
      });

      // Draw row 1 (square) and row 2 (pentagon) FIRST at r=4.4 & r=4.49; must still produce diamond (4-vertex move+3 line+close)
      clearSim2dStampCache();
      for (const r of [4.25, 4.4, 4.49]) {
        const firstRow2 = getSim2dUnitStamp(makeUnit(2, false), 3, r, true, false, '#0f766e', '#fff', 2)!;
        const thenRow0 = getSim2dUnitStamp(makeUnit(0, false), 3, r, true, false, '#0f766e', '#fff', 2)!;
        expect(thenRow0).toBe(firstRow2); // shared fallback key
        const ops = opsByCanvas.get(firstRow2.canvas)!;
        expect(ops).not.toContain('rect'); // never square (row 1)
        expect(ops.filter((o) => o === 'line').length).toBe(3); // diamond = 1 moveTo + 3 lineTo (never pentagon = 4 lineTo)
      }

      // Draw row 1 (square) and row 2 (pentagon) at r=4.5; must be isolated keys with distinct geometry
      clearSim2dStampCache();
      const s0 = getSim2dUnitStamp(makeUnit(0, false), 3, 4.5, true, false, '#0f766e', '#fff', 2)!;
      const s1 = getSim2dUnitStamp(makeUnit(1, false), 3, 4.5, true, false, '#0f766e', '#fff', 2)!;
      const s2 = getSim2dUnitStamp(makeUnit(2, false), 3, 4.5, true, false, '#0f766e', '#fff', 2)!;
      expect(s0).not.toBe(s1);
      expect(s1).not.toBe(s2);
      expect(opsByCanvas.get(s0.canvas)!).not.toContain('rect');
      expect(opsByCanvas.get(s0.canvas)!.filter((o) => o === 'line').length).toBe(3);
      expect(opsByCanvas.get(s1.canvas)!).toContain('rect');
      expect(opsByCanvas.get(s2.canvas)!.filter((o) => o === 'line').length).toBe(4);
    } finally {
      clearSim2dStampCache();
      vi.unstubAllGlobals();
    }
  });
});
