/**
 * 2D 战场回放总控组件：
 * - 使用脱离 React 的 Sim2dPlaybackClock 驱动 60Hz 直绘与 <= 10Hz 统一 f0 UI 同步；
 * - 管理聚焦/全景/手动三态镜头与 prefers-reduced-motion 无障碍降级；
 * - 390px 端在 .br-head-left 右端放置单个聚焦/全景切换按钮（72×44px），画布零遮挡。
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Sim2dCameraMode, Sim2dCameraRect } from '../../../domain/sim2d/camera';
import type { Unit } from '../../../domain/types';
import { Icon } from '../../../shared/ui/Icon';
import type { UseSim2dBatchController } from '../hooks/useSim2dEngine';
import { formatGameSeconds } from '../logic/duelTime';
import { clearReplayReviewFocus, startBattleReplayReview, type BattleReplayReviewSession, type ReplaySeekHandler } from '../logic/replayReview';
import type { Sim2dFallbackNotice } from '../logic/sim2dAdapter';
import { createSim2dPlaybackClock, type Sim2dClockSnapshot, type Sim2dPlaybackClock } from '../logic/sim2dPlaybackClock';
import { getSim2dFrameMetrics, type Sim2dReplayViewModel } from '../logic/sim2dViewModel';
import { BattleReplayControls } from './BattleReplayControls';
import { BattleReplayFallback, type BattleReplayFallbackProps } from './BattleReplayFallback';
import { BattleReplayRetryBar } from './BattleReplayRetryBar';
import { BattleReplaySides } from './BattleReplaySides';
import { BattleStageCanvas } from './BattleStageCanvas';
import '../battle-replay.css';
import '../battle-replay-stable.css';

function buildReplayFooterNote(vm: Sim2dReplayViewModel, friendlyFireOnAllies: boolean, hasModeledSplash: boolean): string {
  const envParts: string[] = [];
  if (vm.envView?.highSide === 'a') envParts.push('A 方占高地');
  else if (vm.envView?.highSide === 'b') envParts.push('B 方占高地');
  if (vm.envView?.effectiveTerrain === 'chokepoint') envParts.push('窄口');
  if (vm.envView?.effectiveStaggered === 'ab') envParts.push('双侧散阵');
  else if (vm.envView?.effectiveStaggered === 'a') envParts.push('A 散阵，B 标准阵');
  else if (vm.envView?.effectiveStaggered === 'b') envParts.push('A 标准阵，B 散阵');
  const clauses = [envParts.length ? envParts.join('、') : '开阔平地'];
  if (vm.summary.a.kite.enabled || vm.summary.b.kite.enabled) clauses.push('已开启边走边射');
  if (hasModeledSplash && !friendlyFireOnAllies) clauses.push('已关闭远程溅射友伤');
  clauses.push(
    vm.hasBuildings
      ? '计入防御建筑与驻军协同，不含战中维修、手动进出驻军或持续产兵'
      : '不含僧侣治疗、招降与手动走位',
  );
  clauses.push('回放与战报采用同一战果');
  return `${clauses.join('，')}。`;
}

function readReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

interface StageProps {
  readonly vm: Sim2dReplayViewModel;
  readonly activeSig: string;
  readonly unitById: Record<number, Unit>;
  readonly seed: number;
  readonly isCustomSeed: boolean;
  readonly friendlyFireOnAllies?: boolean;
  readonly hasModeledSplash?: boolean;
  readonly budgetMode?: 'r' | 'w' | 't';
  readonly showPendingOverlay?: boolean;
  readonly autoPlayNonce?: number;
  readonly onRetrySeed?: () => void;
  readonly onResetSeed?: () => void;
  readonly batch?: UseSim2dBatchController;
  readonly onSeekReady?: (seek: ReplaySeekHandler | undefined) => void;
}

export type BattleReplayProps =
  | (StageProps & { readonly fallback?: never; readonly hasConfiguredBuildings?: never; readonly onRetry?: never })
  | ({ readonly fallback: Sim2dFallbackNotice; readonly vm?: never; readonly activeSig?: never; readonly unitById?: never; readonly seed?: never; readonly isCustomSeed?: never; readonly friendlyFireOnAllies?: never; readonly hasModeledSplash?: never; readonly budgetMode?: never; readonly showPendingOverlay?: never; readonly autoPlayNonce?: never; readonly onRetrySeed?: never; readonly onResetSeed?: never; readonly batch?: never; readonly onSeekReady?: never } & Omit<BattleReplayFallbackProps, 'fb'>);

export function BattleReplay(props: BattleReplayProps) {
  if (props.fallback) {
    const { fallback, ...rest } = props;
    return <BattleReplayFallback fb={fallback} {...rest} />;
  }
  return <BattleReplay2DStage {...props} />;
}

function BattleReplay2DStage({
  vm, activeSig, unitById, seed, isCustomSeed, friendlyFireOnAllies = true, hasModeledSplash = false, budgetMode = 'r', showPendingOverlay = false, autoPlayNonce = 0, onRetrySeed, onResetSeed, batch, onSeekReady,
}: StageProps) {
  const duration = vm.summary.duration;
  const [reducedMotion, setReducedMotion] = useState<boolean>(readReducedMotion);
  const [uiSnap, setUiSnap] = useState<{ sig: string; snap: Sim2dClockSnapshot }>({
    sig: activeSig,
    snap: { t: 0, f0: 0, playing: false, speed: 1 },
  });
  const [cameraState, setCameraState] = useState<{ sig: string; mode: Sim2dCameraMode; manual: Sim2dCameraRect | null }>(() => ({
    sig: activeSig,
    mode: readReducedMotion() ? 'overview' : 'focus',
    manual: null,
  }));
  const [showBuildingRanges, setShowBuildingRanges] = useState(true);
  const [detailsOpen, setDetailsOpen] = useState(false);

  const sectionRef = useRef<HTMLElement | null>(null);
  const activeSigRef = useRef(activeSig);
  const lastAutoPlayRef = useRef(autoPlayNonce);
  const reviewSessionRef = useRef<BattleReplayReviewSession | null>(null);
  const [clock] = useState<Sim2dPlaybackClock>(() =>
    createSim2dPlaybackClock(duration, vm.replay.times, { uiThrottleMs: 100, maxDeltaSec: 0.1, deferMount: true }),
  );

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = () => setReducedMotion(mq.matches);
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);

  useEffect(() => {
    const unmount = clock.mount();
    const unsub = clock.subscribeUi((snap) => {
      setUiSnap({ sig: clock.getSignature(), snap });
    });
    return () => {
      unsub();
      unmount();
    };
  }, [clock]);

  useLayoutEffect(() => {
    activeSigRef.current = activeSig;
    const shouldAutoPlay = autoPlayNonce > 0 && autoPlayNonce !== lastAutoPlayRef.current;
    if (shouldAutoPlay) lastAutoPlayRef.current = autoPlayNonce;
    clock.reset(activeSig, duration, vm.replay.times, shouldAutoPlay);
    const section = sectionRef.current;
    return () => {
      reviewSessionRef.current?.cancel('config-change');
      reviewSessionRef.current = null;
      if (section) clearReplayReviewFocus(section);
    };
  }, [activeSig, duration, vm.replay.times, autoPlayNonce, clock]);

  const activeSnap = uiSnap.sig === activeSig ? uiSnap.snap : { t: 0, f0: 0, playing: false, speed: uiSnap.snap.speed };
  const defaultCamMode: Sim2dCameraMode = reducedMotion ? 'overview' : 'focus';
  const activeCam = cameraState.sig === activeSig ? cameraState : { sig: activeSig, mode: defaultCamMode, manual: null };
  const effCamMode: Sim2dCameraMode = reducedMotion && activeCam.mode === 'focus' ? 'overview' : activeCam.mode;

  const timeSlotCh = formatGameSeconds(duration).split('.')[0]!.length + 3;
  const metrics = getSim2dFrameMetrics(vm, activeSnap.f0);
  const isDeterministic = vm.summary.stochasticRolls === 0 || (batch?.state.status === 'done' && batch.state.batch.deterministic);

  const cancelActiveReview = useCallback((reason = 'cancelled') => {
    reviewSessionRef.current?.cancel(reason);
    reviewSessionRef.current = null;
  }, []);

  const seekTo = useCallback<ReplaySeekHandler>((nextT, options) => {
    cancelActiveReview(options?.review ? 'reselect' : 'seek');
    clock.seek(nextT);
    if (options?.review && sectionRef.current) {
      reviewSessionRef.current = startBattleReplayReview(sectionRef.current, options.fromKeyboard === true, () => activeSigRef.current === activeSig);
    }
  }, [activeSig, cancelActiveReview, clock]);

  useEffect(() => { onSeekReady?.(seekTo); return () => onSeekReady?.(undefined); }, [onSeekReady, seekTo]);

  const handleCameraModeChange = useCallback((mode: Sim2dCameraMode) => {
    setCameraState({ sig: activeSig, mode, manual: null });
  }, [activeSig]);

  const handleManualChange = useCallback((next: Sim2dCameraRect) => {
    setCameraState({ sig: activeSig, mode: 'manual', manual: next });
  }, [activeSig]);

  const handleResetCamera = useCallback(() => {
    setCameraState({ sig: activeSig, mode: defaultCamMode, manual: null });
  }, [activeSig, defaultCamMode]);

  const mobileToggleDisabled = reducedMotion && effCamMode === 'overview';

  return (
    <section
      ref={sectionRef} tabIndex={-1} className={`battle-replay${vm.kind === 'one' ? ' is-one' : ''}${detailsOpen ? ' is-details-open' : ''}`}
      aria-label="2D 战场回放" data-t="battle-replay"
    >
      <div className="br-head ds-row-wrap-between">
        <div className="br-head-left ds-row-wrap">
          <h3 className="duel-replay-title" tabIndex={-1}>2D 战场回放</h3>
          <span className={`ds-pill br-phase is-${metrics.phase.tone}`} data-t="replay-phase"><Icon name={metrics.phase.icon} />{metrics.phase.label}</span>
          <button
            type="button"
            className={`br-cam-mobile-toggle${effCamMode === 'overview' ? ' is-overview' : ''}`}
            data-t="replay-cam-mobile-toggle"
            disabled={mobileToggleDisabled}
            title={mobileToggleDisabled ? '已开启减少动态效果，固定全景显示' : (reducedMotion && effCamMode === 'manual' ? '返回全景镜头' : undefined)}
            aria-label={mobileToggleDisabled ? '已开启减少动态效果，固定全景显示' : (effCamMode === 'overview' ? '切换聚焦镜头' : '切换全景镜头')}
            aria-pressed={effCamMode === 'focus'}
            onClick={() => handleCameraModeChange(effCamMode === 'overview' ? 'focus' : 'overview')}
          >
            {reducedMotion ? '全景' : (effCamMode === 'overview' ? '聚焦' : '全景')}
          </button>
        </div>
        <div className="br-meta ds-row-wrap">
          {vm.hasBuildings && (
            <button type="button" className={`br-range-toggle ds-surface${showBuildingRanges ? ' is-on' : ''}`} aria-pressed={showBuildingRanges} data-t="replay-range-toggle" onClick={() => setShowBuildingRanges((v) => !v)}>
              {showBuildingRanges ? '隐藏射程圈' : '显示射程圈'}
            </button>
          )}
          <span className="br-pill ds-surface-2 ds-inline-sm ds-text2-xs" data-t="replay-seed-pill">
            {isDeterministic ? (isCustomSeed ? '结果确定 · 种子无影响' : '结果确定') : isCustomSeed ? <>弹道种子 <span className="num nw">#{seed}</span></> : '默认弹道种子'}
          </span>
          <span className="br-pill br-time-pill ds-surface-2 ds-inline-sm ds-text2-xs">
            当前帧 <span className="num nw" data-t="replay-time" style={{ inlineSize: `calc(${timeSlotCh}ch + 1.3em)` }}>{formatGameSeconds(metrics.t)} 秒</span> / 终局 <span className="num nw" data-t="replay-duration">{formatGameSeconds(duration)} 秒</span>
          </span>
        </div>
      </div>

      <BattleStageCanvas
        vm={vm}
        metrics={metrics}
        clock={clock}
        cameraMode={effCamMode}
        manualRect={activeCam.manual}
        reducedMotion={reducedMotion}
        onCameraModeChange={handleCameraModeChange}
        onManualChange={handleManualChange}
        onResetCamera={handleResetCamera}
        showBuildingRanges={showBuildingRanges}
        showPendingOverlay={showPendingOverlay}
      />
      <BattleReplaySides vm={vm} metrics={metrics} unitById={unitById} budgetMode={budgetMode} />
      <BattleReplayControls
        duration={duration}
        time={metrics.t}
        frameTimes={vm.replay.times}
        playing={activeSnap.playing && duration > 0}
        speed={activeSnap.speed}
        phaseLabel={metrics.phase.label}
        markers={vm.markers}
        activeMarkerIndex={metrics.activeMarkerIndex}
        clearedBanners={metrics.clearedBanners}
        onSeek={seekTo}
        onTogglePlay={() => { cancelActiveReview('play'); clock.togglePlay(); }}
        onReplay={() => { cancelActiveReview('replay'); clock.replay(); }}
        onSpeedChange={(nextSpeed) => { cancelActiveReview('speed'); clock.setSpeed(nextSpeed); }}
      />
      <button
        type="button" className="br-details-toggle" data-t="replay-details-toggle" aria-expanded={detailsOpen} aria-controls="br-frame-details"
        onClick={() => {
          cancelActiveReview('details');
          clock.pause();
          setDetailsOpen((open) => {
            if (open) requestAnimationFrame(() => document.querySelector('[data-t="replay-stage-canvas"]')?.scrollIntoView({ block: 'center' }));
            return !open;
          });
        }}
      >
        {detailsOpen ? '收起并返回战场' : '当前帧明细与图例'}
      </button>
      <BattleReplayRetryBar
        kind={vm.kind} seed={seed} isCustomSeed={isCustomSeed} envView={vm.envView}
        currentRun={{ status: vm.summary.status, winner: vm.summary.winner, duration: vm.summary.duration }}
        buildingTotals={vm.hasBuildings ? {
          aBuildings: vm.summary.a.buildings?.length ?? 0,
          bBuildings: vm.summary.b.buildings?.length ?? 0,
          aGarrison: (vm.summary.a.garrison ?? []).reduce((s, g) => s + g.initial, 0),
          bGarrison: (vm.summary.b.garrison ?? []).reduce((s, g) => s + g.initial, 0),
        } : undefined}
        onRetrySeed={onRetrySeed} onResetSeed={onResetSeed} batch={batch} isDeterministic={isDeterministic}
      />
      <p className="br-note ds-muted-xs">{buildReplayFooterNote(vm, friendlyFireOnAllies, hasModeledSplash)}</p>
    </section>
  );
}
