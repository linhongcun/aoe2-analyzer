/**
 * 脱离 React 的 60Hz 回放播放时钟（纯 TypeScript，单一 f0 真源）。
 * - subscribeFrame：每 rAF 及瞬时控制调用时同步直绘 Canvas（零 React 参与）。
 * - subscribeUi：推送 { t, f0, playing, speed }，播放中节流 <= 10Hz，暂停/拖动/跳节点/倍速/播完/重置 0ms 立即同步。
 * - 内置 6 项竞态防护：seek 必先停播、播完重启、setSpeed 重置 lastNow、visibilitychange 限步长 <= 0.1s、reset 递增 gen、dispose 全清理。
 */
import { locateSim2dSample } from '../../../domain/sim2d/interpolation';

export interface Sim2dClockSnapshot {
  readonly t: number;
  readonly f0: number;
  readonly playing: boolean;
  readonly speed: number;
}

export interface Sim2dPlaybackClockOptions {
  readonly uiThrottleMs?: number;
  readonly maxDeltaSec?: number;
  readonly now?: () => number;
  readonly requestFrame?: (cb: (now: number) => void) => number;
  readonly cancelFrame?: (id: number) => void;
  readonly deferMount?: boolean;
}

export interface Sim2dPlaybackClock {
  getSnapshot(): Sim2dClockSnapshot;
  isPlaying(): boolean;
  getGeneration(): number;
  getSignature(): string;
  subscribeFrame(fn: (snap: Sim2dClockSnapshot) => void): () => void;
  subscribeUi(fn: (snap: Sim2dClockSnapshot) => void): () => void;
  play(): void;
  pause(): void;
  togglePlay(): void;
  seek(nextT: number): void;
  replay(): void;
  setSpeed(nextSpeed: number): void;
  reset(sig: string, duration: number, times: Float64Array, autoPlay: boolean): void;
  runIfCurrent(gen: number, fn: () => void): boolean;
  handleVisibilityChange(hidden: boolean): void;
  mount(): () => void;
  dispose(): void;
}

export function createSim2dPlaybackClock(
  initialDuration: number,
  initialTimes: Float64Array,
  options: Sim2dPlaybackClockOptions = {},
): Sim2dPlaybackClock {
  const uiThrottleMs = options.uiThrottleMs ?? 100;
  const maxDeltaSec = options.maxDeltaSec ?? 0.1;
  const nowFn = options.now ?? (() => (typeof performance !== 'undefined' ? performance.now() : Date.now()));
  const reqFrame = options.requestFrame ?? ((cb) => requestAnimationFrame(cb));
  const cancelFrame = options.cancelFrame ?? ((id) => cancelAnimationFrame(id));

  let sig = '';
  let duration = Math.max(0, Number.isFinite(initialDuration) ? initialDuration : 0);
  let times = initialTimes;
  let t = 0;
  let playing = false;
  let speed = 1;
  let gen = 0;
  let disposed = false;
  let hidden = typeof document !== 'undefined' ? document.hidden : false;
  let rafId: number | null = null;
  let lastNow: number | null = null;
  let lastUiEmitNow = -Infinity;

  const frameSubs = new Set<(snap: Sim2dClockSnapshot) => void>();
  const uiSubs = new Set<(snap: Sim2dClockSnapshot) => void>();

  const snapshot = (): Sim2dClockSnapshot => ({
    t,
    f0: locateSim2dSample(times, t, false).f0,
    playing,
    speed,
  });

  const emitFrame = (snap: Sim2dClockSnapshot) => {
    for (const fn of frameSubs) fn(snap);
  };

  const emitUi = (snap: Sim2dClockSnapshot, force: boolean) => {
    const now = nowFn();
    if (!force && now - lastUiEmitNow < uiThrottleMs - 1e-6) return;
    lastUiEmitNow = now;
    for (const fn of uiSubs) fn(snap);
  };

  const emitBoth = (forceUi: boolean) => {
    const snap = snapshot();
    emitFrame(snap);
    emitUi(snap, forceUi);
  };

  const stopLoop = () => {
    if (rafId !== null) {
      cancelFrame(rafId);
      rafId = null;
    }
    lastNow = null;
  };

  const scheduleTick = () => {
    if (disposed || !playing || hidden || duration <= 0 || rafId !== null) return;
    lastNow = nowFn();
    const tickGen = gen;
    const step = (now: number) => {
      rafId = null;
      if (disposed || tickGen !== gen || !playing || hidden) {
        lastNow = null;
        return;
      }
      const prev = lastNow ?? now;
      lastNow = now;
      const dt = Math.min(Math.max(0, (now - prev) / 1000), maxDeltaSec) * speed;
      t = Math.min(duration, t + dt);
      const finished = t >= duration - 1e-9;
      if (finished) {
        t = duration;
        playing = false;
        lastNow = null;
      }
      emitBoth(finished);
      if (playing && !disposed && !hidden && tickGen === gen) {
        rafId = reqFrame(step);
      }
    };
    rafId = reqFrame(step);
  };

  const onDocVisibility = () => {
    handleVisibilityChange(typeof document !== 'undefined' ? document.hidden : false);
  };

  const handleVisibilityChange = (isHidden: boolean) => {
    if (disposed) return;
    hidden = isHidden;
    if (hidden) {
      stopLoop();
    } else {
      lastNow = nowFn();
      if (playing) scheduleTick();
    }
  };

  let visibilityAttached = false;
  const attachVisibility = () => {
    if (visibilityAttached || typeof document === 'undefined' || typeof document.addEventListener !== 'function') return;
    document.addEventListener('visibilitychange', onDocVisibility);
    visibilityAttached = true;
  };
  const detachVisibility = () => {
    if (!visibilityAttached || typeof document === 'undefined' || typeof document.removeEventListener !== 'function') return;
    document.removeEventListener('visibilitychange', onDocVisibility);
    visibilityAttached = false;
  };

  if (!options.deferMount) attachVisibility();

  return {
    getSnapshot: snapshot,
    isPlaying: () => playing,
    getGeneration: () => gen,
    getSignature: () => sig,
    subscribeFrame(fn) {
      frameSubs.add(fn);
      return () => frameSubs.delete(fn);
    },
    subscribeUi(fn) {
      uiSubs.add(fn);
      return () => uiSubs.delete(fn);
    },
    play() {
      if (disposed || duration <= 0) return;
      if (t >= duration - 1e-9) t = 0;
      playing = true;
      lastNow = nowFn();
      emitBoth(true);
      scheduleTick();
    },
    pause() {
      if (disposed) return;
      if (!playing) {
        emitBoth(true);
        return;
      }
      playing = false;
      stopLoop();
      emitBoth(true);
    },
    togglePlay() {
      if (disposed || duration <= 0) return;
      if (playing) {
        playing = false;
        stopLoop();
        emitBoth(true);
      } else {
        if (t >= duration - 1e-9) t = 0;
        playing = true;
        lastNow = nowFn();
        emitBoth(true);
        scheduleTick();
      }
    },
    seek(nextT) {
      if (disposed) return;
      playing = false;
      stopLoop();
      t = Number.isFinite(nextT) ? Math.max(0, Math.min(duration, nextT)) : 0;
      emitBoth(true);
    },
    replay() {
      if (disposed) return;
      stopLoop();
      t = 0;
      playing = duration > 0;
      lastNow = nowFn();
      emitBoth(true);
      if (playing) scheduleTick();
    },
    setSpeed(nextSpeed) {
      if (disposed) return;
      speed = Number.isFinite(nextSpeed) && nextSpeed > 0 ? nextSpeed : 1;
      lastNow = nowFn();
      emitBoth(true);
    },
    reset(nextSig, nextDuration, nextTimes, autoPlay) {
      if (disposed) return;
      gen += 1;
      stopLoop();
      sig = nextSig;
      duration = Math.max(0, Number.isFinite(nextDuration) ? nextDuration : 0);
      times = nextTimes;
      t = 0;
      playing = autoPlay && duration > 0;
      lastNow = nowFn();
      lastUiEmitNow = -Infinity;
      emitBoth(true);
      if (playing) scheduleTick();
    },
    runIfCurrent(expectedGen, fn) {
      if (disposed || expectedGen !== gen) return false;
      fn();
      return true;
    },
    handleVisibilityChange,
    mount() {
      disposed = false;
      attachVisibility();
      if (playing && !hidden) scheduleTick();
      return () => {
        stopLoop();
        detachVisibility();
      };
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      gen += 1;
      stopLoop();
      frameSubs.clear();
      uiSubs.clear();
      detachVisibility();
    },
  };
}
