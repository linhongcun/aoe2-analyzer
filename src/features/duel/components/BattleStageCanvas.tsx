/**
 * 2D 战场 Canvas 容器：
 * - 订阅 Sim2dPlaybackClock 60Hz 直绘（零 React setState）；
 * - 精确 ${cssWidth}x${cssHeight} 键 WeakMap 缓存 V4 Fast 镜头轨迹，ResizeObserver 100ms 尾沿防抖重建；
 * - 绑定桌面 Ctrl/⌘+滚轮与拖拽、移动端双指捏合与平移（绝不劫持普通滚轮与单指页面滚动）；
 * - 桌面端展示 44px .br-cam-bar（聚焦/全景/-/+ /重置），390px 端隐藏 .br-cam-bar 保画布零遮挡。
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { formatHp } from '../../../domain/hpFormat';
import {
  applyCameraZoomAt,
  buildSim2dCameraTrajectory,
  clampManualOverride,
  sampleSim2dCamera,
  type Sim2dCameraMode,
  type Sim2dCameraRect,
  type Sim2dCameraTrajectory,
} from '../../../domain/sim2d/camera';
import type { Sim2dReplay, Sim2dSpecialMechId } from '../../../domain/sim2d/types';
import { Icon } from '../../../shared/ui/Icon';
import { attachSim2dCameraGestures } from '../logic/sim2dCameraGestures';
import { drawSim2dCanvas, releaseSim2dRendererBuffers } from '../logic/sim2dCanvasRenderer';
import { createSim2dShapeCounters, type Sim2dShapeCounters } from '../logic/sim2dCanvasShapes';
import { removeSim2dIconListener } from '../logic/sim2dIconCache';
import { observeSim2dTheme, readSim2dPalette } from '../logic/sim2dPalette';
import type { Sim2dPlaybackClock } from '../logic/sim2dPlaybackClock';
import { clearSim2dStampCache } from '../logic/sim2dStampCache';
import type { Sim2dFrameMetrics, Sim2dReplayViewModel } from '../logic/sim2dViewModel';
import { formatBuildingCanvasAria } from '../logic/sim2dViewModelBuildings';
import { RowFormationShapeIcon } from './RowFormationShapeIcon';

const SPECIAL_LEGEND_META: Readonly<Partial<Record<Sim2dSpecialMechId, readonly [string, string]>>> = {
  'unit-aura': ['is-mech-unit-aura', '光环范围（源阵亡失效）'],
  'formation-aura': ['is-mech-formation-aura', '编队实时增益'],
  dismount: ['is-mech-dismount', '下马重生'],
  'secondary-projectile': ['is-mech-secproj', '主弹道 / 独立副弹丸'],
  'armor-strip': ['is-mech-strip', '破甲削减'],
  'dodge-shield': ['is-mech-shield', '躲箭护盾 / 格挡波纹'],
  'melee-shield': ['is-mech-melee-shield', '近战格挡盾 / 破盾波纹'],
  'melee-reflection': ['is-mech-melee-reflect', '近战反伤微闪'],
  'hussite-cover': ['is-mech-hussite', '后排 50% 远程减伤区'],
  'charge-attack': ['is-mech-charge', '蓄力就绪 / 爆发'],
  regen: ['is-mech-regen', '战斗回血'],
  'kill-scaling': ['is-mech-kill', '击杀成长叠层'],
  'on-hit-dot': ['is-mech-dot', '流血 / 箭毒持续伤害'],
  'on-hit-slow': ['is-mech-slow', '命中减速（-15%）'],
  'low-hp-transform': ['is-mech-transform', '低血破盾变身'],
  'death-heal': ['is-mech-death-heal', '同伴阵亡回血圈（6 格）'],
  'ranged-charge': ['is-mech-ranged-charge', '充能远程就绪 / 齐射'],
};

const trajectoryCache = new WeakMap<Sim2dReplay, Map<string, Sim2dCameraTrajectory>>();

function getOrBuildTrajectory(replay: Sim2dReplay, width: number, height: number, onBuild?: () => void): Sim2dCameraTrajectory {
  const key = `${width}x${height}`;
  let bySize = trajectoryCache.get(replay);
  if (!bySize) {
    bySize = new Map();
    trajectoryCache.set(replay, bySize);
  }
  const hit = bySize.get(key);
  if (hit) return hit;
  const traj = buildSim2dCameraTrajectory(replay, width / Math.max(1, height));
  bySize.set(key, traj);
  onBuild?.();
  return traj;
}

export interface Sim2dStageDebugSnapshot {
  draws: number;
  trajBuilds: number;
  lastDrawMs: number;
  drawMsSamples: number[];
  lastTime: number;
  lastMode: Sim2dCameraMode;
  lastRect: Sim2dCameraRect;
  shapes: Sim2dShapeCounters;
}

export interface BattleStageCanvasProps {
  readonly vm: Sim2dReplayViewModel;
  readonly metrics: Sim2dFrameMetrics;
  readonly clock: Sim2dPlaybackClock;
  readonly cameraMode: Sim2dCameraMode;
  readonly manualRect: Sim2dCameraRect | null;
  readonly reducedMotion: boolean;
  readonly onCameraModeChange: (mode: Sim2dCameraMode) => void;
  readonly onManualChange: (next: Sim2dCameraRect) => void;
  readonly onResetCamera: () => void;
  readonly showBuildingRanges?: boolean;
  readonly showPendingOverlay?: boolean;
}

function stageHeightForWidth(width: number, largeScale: boolean): number {
  if (width <= 480) return largeScale ? 200 : 180;
  if (width <= 720) return largeScale ? 284 : 252;
  if (largeScale) return Math.max(340, Math.min(390, Math.round(width * 0.38)));
  return Math.max(300, Math.min(340, Math.round(width * 0.34)));
}

function cameraModeLabel(mode: Sim2dCameraMode): string {
  return mode === 'focus' ? '聚焦' : mode === 'overview' ? '全景' : '手动';
}

export function BattleStageCanvas({
  vm,
  metrics,
  clock,
  cameraMode,
  manualRect,
  reducedMotion,
  onCameraModeChange,
  onManualChange,
  onResetCamera,
  showBuildingRanges = true,
  showPendingOverlay = false,
}: BattleStageCanvasProps) {
  const largeScale = vm.replay.unitCount > 120;
  const hostRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const readoutRef = useRef<HTMLSpanElement | null>(null);
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const [themeTick, setThemeTick] = useState(0);

  const stateRef = useRef({ vm, size, cameraMode, manualRect, reducedMotion, showBuildingRanges });
  useLayoutEffect(() => {
    stateRef.current = { vm, size, cameraMode, manualRect, reducedMotion, showBuildingRanges };
  });

  const lastRectRef = useRef<Sim2dCameraRect>({ cx: 0, cy: 0, halfW: 10, halfH: 6 });
  const trajRef = useRef<Sim2dCameraTrajectory | null>(null);
  const drawFrameRef = useRef<(t: number, f0: number) => void>(() => undefined);
  const mountedRef = useRef(true);
  const pendingIconRafRef = useRef<number | null>(null);
  const debugRef = useRef<Sim2dStageDebugSnapshot>({
    draws: 0,
    trajBuilds: 0,
    lastDrawMs: 0,
    drawMsSamples: [],
    lastTime: 0,
    lastMode: cameraMode,
    lastRect: { cx: 0, cy: 0, halfW: 10, halfH: 6 },
    shapes: createSim2dShapeCounters(),
  });

  // 单画布唯一稳定图标就绪监听：播放中 0 额外重绘（由下一帧 rAF 自然画出）；暂停态合并至多 1 次 rAF
  const onIconReady = useCallback(() => {
    if (!mountedRef.current || clock.isPlaying()) return;
    if (pendingIconRafRef.current !== null) return;
    if (typeof requestAnimationFrame !== 'function') return;
    pendingIconRafRef.current = requestAnimationFrame(() => {
      pendingIconRafRef.current = null;
      if (!mountedRef.current || clock.isPlaying()) return;
      const snap = clock.getSnapshot();
      drawFrameRef.current(snap.t, snap.f0);
    });
  }, [clock]);

  const drawFrame = useCallback((t: number, f0: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const { vm: curVm, size: curSize, cameraMode: curMode, manualRect: curManual, reducedMotion: rm, showBuildingRanges: showRanges } = stateRef.current;
    if (!curSize) return;
    const dpr = Math.min(typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1, 2);
    const targetW = Math.max(1, Math.round(curSize.width * dpr));
    const targetH = Math.max(1, Math.round(curSize.height * dpr));
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const dbg = debugRef.current;
    const traj = getOrBuildTrajectory(curVm.replay, curSize.width, curSize.height, () => { dbg.trajBuilds += 1; });
    trajRef.current = traj;
    const effMode: Sim2dCameraMode = rm && curMode === 'focus' ? 'overview' : curMode;
    const camRect = sampleSim2dCamera(curVm.replay.times, traj, t, effMode, curManual);
    lastRectRef.current = camRect;

    const palette = readSim2dPalette(null, hostRef.current);
    const s = dbg.shapes;
    s.meleeRow0 = 0; s.meleeRow1 = 0; s.meleeRow2 = 0;
    s.rangedRow0 = 0; s.rangedRow1 = 0; s.rangedRow2 = 0;
    s.fallbackTwoState = 0; s.icons = 0;
    s.drawnUnits = 0; s.culledUnits = 0; s.drawnProjs = 0;
    s.drawnHpBars = 0; s.hpFlipped = 0; s.hpClamped = 0;

    const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
    drawSim2dCanvas({
      ctx,
      width: curSize.width,
      height: curSize.height,
      dpr,
      vm: curVm,
      frameIndex: f0,
      palette,
      showBuildingRanges: showRanges,
      onIconReady,
      cameraRect: camRect,
      time: t,
      interpolate: !rm,
      stats: s,
    });
    const drawMs = typeof performance !== 'undefined' ? performance.now() - t0 : 0;
    dbg.draws += 1;
    dbg.lastDrawMs = drawMs;
    dbg.drawMsSamples.push(drawMs);
    if (dbg.drawMsSamples.length > 180) dbg.drawMsSamples.shift();
    dbg.lastTime = t;
    dbg.lastMode = effMode;
    dbg.lastRect = camRect;
    (canvas as HTMLCanvasElement & { __sim2dDebug?: Sim2dStageDebugSnapshot }).__sim2dDebug = dbg;

    const zoom = camRect.halfW > 1e-6 ? traj.overview.halfW / camRect.halfW : 1;
    if (readoutRef.current) {
      readoutRef.current.textContent = `${cameraModeLabel(effMode)} · ${zoom.toFixed(1)}×`;
    }
  }, [onIconReady]);

  useLayoutEffect(() => {
    drawFrameRef.current = drawFrame;
  }, [drawFrame]);

  // 首次挂载在绘制前同步量取真实容器尺寸（避免用占位 640×340 多算一次轨迹）；ResizeObserver 100ms 尾沿防抖
  useLayoutEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const applySize = () => {
      const w = Math.max(240, Math.floor(host.clientWidth));
      const h = stageHeightForWidth(w, largeScale);
      setSize((prev) => {
        if (prev && prev.width === w && prev.height === h) return prev;
        return { width: w, height: h };
      });
    };
    applySize();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      if (timer !== null) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        applySize();
      }, 100);
    });
    ro.observe(host);
    return () => {
      if (timer !== null) clearTimeout(timer);
      ro.disconnect();
    };
  }, [largeScale]);

  // 尺寸变化且处于 manual 模式时按新 overview 重新钳制
  useEffect(() => {
    if (!size) return;
    const traj = getOrBuildTrajectory(vm.replay, size.width, size.height, () => { debugRef.current.trajBuilds += 1; });
    trajRef.current = traj;
    if (cameraMode === 'manual' && manualRect) {
      const clamped = clampManualOverride(manualRect, traj.overview);
      if (
        Math.abs(clamped.cx - manualRect.cx) > 1e-6 ||
        Math.abs(clamped.cy - manualRect.cy) > 1e-6 ||
        Math.abs(clamped.halfW - manualRect.halfW) > 1e-6
      ) {
        onManualChange(clamped);
      }
    }
  }, [vm.replay, size, cameraMode, manualRect, onManualChange]);

  useEffect(() => observeSim2dTheme(() => {
    clearSim2dStampCache();
    setThemeTick((n) => n + 1);
  }), []);

  // 卸载及对局切换时取消待执行图标 rAF 并移除画布级稳定监听；卸载时释放窄口离屏条带
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      if (pendingIconRafRef.current !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(pendingIconRafRef.current);
        pendingIconRafRef.current = null;
      }
      removeSim2dIconListener(onIconReady);
    };
  }, [vm.replay, onIconReady]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      releaseSim2dRendererBuffers();
    };
  }, []);

  // 60Hz 直绘订阅（不经 React setState）
  useEffect(() => clock.subscribeFrame((snap) => drawFrame(snap.t, snap.f0)), [clock, drawFrame]);

  // 当静态属性（尺寸、模式、主题、射程圈）变更时立即重绘当前帧
  useEffect(() => {
    if (!size) return;
    const snap = clock.getSnapshot();
    drawFrame(snap.t, snap.f0);
  }, [size, vm, cameraMode, manualRect, reducedMotion, showBuildingRanges, themeTick, clock, drawFrame]);

  // 手势绑定（Ctrl/⌘+滚轮、左键拖拽平移、双指捏合平移；普通滚轮与单指绝不劫持）
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    return attachSim2dCameraGestures(canvas, {
      getRect: () => lastRectRef.current,
      getOverview: () => {
        if (trajRef.current) return trajRef.current.overview;
        const curSize = stateRef.current.size;
        if (!curSize) return lastRectRef.current;
        return getOrBuildTrajectory(stateRef.current.vm.replay, curSize.width, curSize.height, () => { debugRef.current.trajBuilds += 1; }).overview;
      },
      onManualChange,
    });
  }, [onManualChange]);

  const handleStepZoom = (factor: number) => {
    if (!size) return;
    const traj = trajRef.current ?? getOrBuildTrajectory(vm.replay, size.width, size.height, () => { debugRef.current.trajBuilds += 1; });
    onManualChange(applyCameraZoomAt(lastRectRef.current, traj.overview, factor, 0.5, 0.5));
  };

  const aCap = vm.retreatCapLines.find((l) => l.side === 'a');
  const bCap = vm.retreatCapLines.find((l) => l.side === 'b');
  const anyCapHit = vm.retreatCapLines.some((l) => l.hit);

  const env = vm.envView;
  const envAriaPart = env && !env.isDefault ? `，战场环境 ${env.envAndMultPhrase}` : '';
  const bldgAriaPart = vm.hasBuildings ? formatBuildingCanvasAria(metrics.a, metrics.b) : '';
  const ariaLabel = `2D 战场回放，时刻 ${Number(metrics.t.toFixed(2))} 秒，阶段 ${metrics.phase.label}${envAriaPart}；A 方存活 ${metrics.a.alive} / ${metrics.a.initial}，剩余总血量 ${formatHp(metrics.a.hp)}，已损资源 ${formatHp(metrics.a.lostTotal)}；B 方存活 ${metrics.b.alive} / ${metrics.b.initial}，剩余总血量 ${formatHp(metrics.b.hp)}，已损资源 ${formatHp(metrics.b.lostTotal)}${bldgAriaPart}`;
  const isMixedMultiRow = vm.replay.aRowCount > 1 || vm.replay.bRowCount > 1;
  const maxRows = Math.max(vm.replay.aRowCount, vm.replay.bRowCount);
  const effMode: Sim2dCameraMode = reducedMotion && cameraMode === 'focus' ? 'overview' : cameraMode;

  return (
    <div
      className="br-stage-wrap"
      data-cam-mode={effMode}
      data-blind-zone={metrics.blindSide ?? undefined}
      data-blind-zone-min-range={metrics.blindMinRange !== null ? formatHp(metrics.blindMinRange) : undefined}
      data-retreat-cap-a={aCap?.hit ? 'true' : aCap ? 'projected' : undefined}
      data-retreat-cap-b={bCap?.hit ? 'true' : bCap ? 'projected' : undefined}
      data-retreat-cap-hit={anyCapHit ? 'true' : undefined}
      data-env-elevation={env?.elevation ?? 'flat'}
      data-env-tf={env?.effectiveTerrain ?? 'open'}
      data-env-sf={env?.effectiveStaggered ?? 'none'}
    >
      <div className="br-canvas-host" ref={hostRef} style={{ height: size?.height ?? (largeScale ? 340 : 300) }}>
        <canvas
          ref={canvasRef}
          className="br-stage-canvas"
          data-t="replay-stage-canvas"
          role="img"
          aria-label={ariaLabel}
          style={size ? { width: size.width, height: size.height } : undefined}
        />
        {showPendingOverlay && (
          <div className="br-pending-overlay" data-t="replay-pending-overlay" role="status">
            <span>正在后台推演 2D 战场…</span>
          </div>
        )}
      </div>

      <div className="br-cam-bar" data-t="replay-cam-bar" role="toolbar" aria-label="战场镜头控制">
        <span ref={readoutRef} className="br-cam-readout num nw" data-t="replay-cam-readout">
          {cameraModeLabel(effMode)} · 1.0×
        </span>
        <div className="br-cam-actions">
          <button
            type="button"
            className={`br-cam-btn is-mode${effMode === 'focus' ? ' is-active' : ''}`}
            data-t="replay-cam-focus"
            aria-pressed={effMode === 'focus'}
            disabled={reducedMotion}
            title={reducedMotion ? '已开启减少动态效果，固定全景显示' : undefined}
            onClick={() => onCameraModeChange('focus')}
          >
            <Icon name="crosshair" />聚焦
          </button>
          <button
            type="button"
            className={`br-cam-btn is-mode${effMode === 'overview' ? ' is-active' : ''}`}
            data-t="replay-cam-overview"
            aria-pressed={effMode === 'overview'}
            onClick={() => onCameraModeChange('overview')}
          >
            <Icon name="map" />全景
          </button>
          <button type="button" className="br-cam-btn" data-t="replay-cam-zoom-out" aria-label="缩小视野" onClick={() => handleStepZoom(1 / 1.3)}>
            <Icon name="minus" />
          </button>
          <button type="button" className="br-cam-btn" data-t="replay-cam-zoom-in" aria-label="放大视野" onClick={() => handleStepZoom(1.3)}>
            <Icon name="plus" />
          </button>
          <button type="button" className="br-cam-btn" data-t="replay-cam-reset" aria-label="重置镜头" onClick={onResetCamera}>
            <Icon name="rotate-ccw" />
          </button>
        </div>
      </div>

      <div className="br-legend ds-wrap ds-muted-xs" aria-label="画布图例">
        <span className="br-legend-item ds-inline-sm"><i className="br-dot is-a-active" aria-hidden="true" />A 阵营（实心箭头）</span>
        <span className="br-legend-item ds-inline-sm"><i className="br-dot is-b-active" aria-hidden="true" />B 阵营（双环箭头）</span>
        {isMixedMultiRow && Array.from({ length: Math.min(3, maxRows) }, (_, rIdx) => (
          <span key={`row-shape-${rIdx}`} className="br-legend-item ds-inline-sm" data-t={`replay-legend-row-${rIdx}`}>
            <RowFormationShapeIcon rowIndex={rIdx} ranged={false} />
            <RowFormationShapeIcon rowIndex={rIdx} ranged />
            第 {rIdx + 1} 编组行
          </span>
        ))}
        {vm.hasRangedOrAoe && (
          <span className="br-legend-item ds-inline-sm"><i className="br-dot is-proj" aria-hidden="true" />弹道 / 溅射 / 穿透</span>
        )}
        <span className="br-legend-item ds-inline-sm"><i className="br-dot is-dead" aria-hidden="true" />阵亡位置</span>
        {vm.retreatCapLines.length > 0 && (
          <span className="br-legend-item ds-inline-sm"><i className={`br-dot is-retreat-cap${anyCapHit ? ' is-hit' : ''}`} aria-hidden="true" />40 格退距线</span>
        )}
        {env?.highSide && (
          <span className="br-legend-item ds-inline-sm" data-t="replay-legend-elevation">
            <i className={`br-dot is-env-high ${env.hasAnyCivPassive ? 'is-passive' : env.highSide === 'a' ? 'is-a' : 'is-b'}`} aria-hidden="true" />
            {env.highSide.toUpperCase()} 占高地坡区
          </span>
        )}
        {env?.effectiveTerrain === 'chokepoint' && (
          <span className="br-legend-item ds-inline-sm" data-t="replay-legend-chokepoint"><i className="br-dot is-env-choke" aria-hidden="true" />窄口 4.0 格壁面</span>
        )}
        {env?.hasAnyStaggered && (
          <span className="br-legend-item ds-inline-sm" data-t="replay-legend-staggered">
            <i className="br-dot is-env-stagger" aria-hidden="true" />
            {env.effectiveStaggered === 'ab' ? '双侧散阵 2.0× 错排' : env.effectiveStaggered === 'a' ? 'A 散阵 2.0× 错排' : 'B 散阵 2.0× 错排'}
          </span>
        )}
        {vm.hasBuildings && (
          <>
            <span className="br-legend-item ds-inline-sm" data-t="replay-legend-bldg-sq"><i className="br-dot is-bldg-sq" aria-hidden="true" />防御建筑（方座 / 驻军徽章）</span>
            <span className="br-legend-item ds-inline-sm" data-t="replay-legend-bldg-proj"><i className="br-dot is-bldg-proj" aria-hidden="true" />实线主弹 / 虚线驻军副弹</span>
            <span className="br-legend-item ds-inline-sm" data-t="replay-legend-bldg-range"><i className="br-dot is-bldg-range" aria-hidden="true" />{vm.hasAnyBuildingMinRange ? '射程圈 / 琥珀近射孔死角' : '建筑射程圈'}</span>
            <span className="br-legend-item ds-inline-sm" data-t="replay-legend-bldg-eject"><i className="br-dot is-bldg-eject" aria-hidden="true" />废墟 / 绿环爆塔弹出驻军</span>
          </>
        )}
        {vm.activeLegendMechs.map((mechId) => {
          const meta = SPECIAL_LEGEND_META[mechId];
          if (!meta) return null;
          const [dotClass, label] = meta;
          return (
            <span key={mechId} className="br-legend-item ds-inline-sm" data-t={`replay-legend-${mechId}`}>
              <i className={`br-dot ${dotClass}`} aria-hidden="true" />
              {label}
            </span>
          );
        })}
      </div>
    </div>
  );
}
