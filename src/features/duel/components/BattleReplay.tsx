/** 2D 战场回放总控组件（渲染期派生播放头重置、超限/静态降级卡、复试与多局均值条）。 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Unit } from '../../../domain/types';
import { Icon } from '../../../shared/ui/Icon';
import type { UseSim2dBatchController } from '../hooks/useSim2dEngine';
import type { DuelBattleEnvView } from '../logic/duelEnvView';
import { formatGameSeconds } from '../logic/duelTime';
import { clearReplayReviewFocus, startBattleReplayReview, type BattleReplayReviewSession, type ReplaySeekHandler } from '../logic/replayReview';
import type { Sim2dFallbackNotice } from '../logic/sim2dAdapter';
import { findSim2dFrameIndex, getSim2dFrameMetrics, type Sim2dReplayKind, type Sim2dReplayViewModel } from '../logic/sim2dViewModel';
import { BattleReplayControls } from './BattleReplayControls';
import { BattleReplayFallback, type BattleReplayFallbackProps } from './BattleReplayFallback';
import { BattleReplayRetryBar } from './BattleReplayRetryBar';
import { BattleReplaySides } from './BattleReplaySides';
import { BattleStageCanvas } from './BattleStageCanvas';
import '../battle-replay.css';
import '../battle-replay-stable.css';

const SAME_SOURCE = '，终局胜负、残兵与已损资源与上方结果卡及分享图严格同源。';
const MIXED_TAIL = '仍不含建筑战中维修、手动进出驻军、建筑内回血、持续产兵、僧侣治疗与招降及微操躲箭';
const SINGLE_TAIL = '不含建筑、僧侣/建筑治疗、招降与微操躲箭';

function buildReplayFooterNote(kind: Sim2dReplayKind, envView: DuelBattleEnvView | undefined, friendlyFireOnAllies: boolean, hasModeledSplash: boolean): string {
  const ffOff = !friendlyFireOnAllies && hasModeledSplash;
  if (envView && !envView.isDefault) {
    const ffPart = ffOff ? '；已手动关闭远程溅射友军误伤' : '';
    return kind === 'mixed'
      ? `混编 2D 逐单位仿真（当前环境：${envView.envAndMultPhrase}${ffPart}；支持 9 种陆战防御建筑与驻军协同含爆塔满血弹兵；${MIXED_TAIL}）${SAME_SOURCE}`
      : `2D 逐单位仿真（当前环境：${envView.envAndMultPhrase}${ffPart}；${SINGLE_TAIL}）${SAME_SOURCE}`;
  }
  if (kind === 'mixed') {
    return ffOff
      ? `混编 2D 逐单位仿真（当前已手动关闭远程溅射友军误伤作为微操避伤参照；支持 9 种陆战防御建筑与驻军协同，含主/副弹丸齐射、近射孔死角与爆塔满血弹兵；${MIXED_TAIL}）${SAME_SOURCE}`
      : `混编 2D 逐单位仿真（支持 9 种陆战防御建筑与驻军协同，含主/副弹丸齐射、近射孔死角与爆塔满血弹兵；含碰撞挤压、前摇、弹道、目标分散、标准远程溅射友军误伤与已接入特色机制；${MIXED_TAIL}）${SAME_SOURCE}`;
  }
  return ffOff
    ? `开阔平地 2D 逐单位仿真（当前已手动关闭远程溅射友军误伤作为微操避伤参照；${SINGLE_TAIL}）${SAME_SOURCE}`
    : `开阔平地 2D 逐单位仿真（含碰撞挤压、攻击前摇、弹道飞行、目标分散、标准远程溅射友军误伤与本场已计入特色机制；${SINGLE_TAIL}）${SAME_SOURCE}`;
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
  readonly onRetrySeed?: () => void;
  readonly onResetSeed?: () => void;
  readonly batch?: UseSim2dBatchController;
  readonly onSeekReady?: (seek: ReplaySeekHandler | undefined) => void;
}

export type BattleReplayProps =
  | (StageProps & { readonly fallback?: never; readonly hasConfiguredBuildings?: never; readonly onRetry?: never })
  | ({ readonly fallback: Sim2dFallbackNotice; readonly vm?: never; readonly activeSig?: never; readonly unitById?: never; readonly seed?: never; readonly isCustomSeed?: never; readonly friendlyFireOnAllies?: never; readonly hasModeledSplash?: never; readonly budgetMode?: never; readonly showPendingOverlay?: never; readonly onRetrySeed?: never; readonly onResetSeed?: never; readonly batch?: never; readonly onSeekReady?: never } & Omit<BattleReplayFallbackProps, 'fb'>);

export function BattleReplay(props: BattleReplayProps) {
  if (props.fallback) {
    const { fallback, ...rest } = props;
    return <BattleReplayFallback fb={fallback} {...rest} />;
  }
  return <BattleReplay2DStage {...props} />;
}

function BattleReplay2DStage({
  vm, activeSig, unitById, seed, isCustomSeed, friendlyFireOnAllies = true, hasModeledSplash = false, budgetMode = 'r', showPendingOverlay = false, onRetrySeed, onResetSeed, batch, onSeekReady,
}: StageProps) {
  const [playback, setPlayback] = useState({ sig: activeSig, time: 0, playing: false });
  const [speed, setSpeed] = useState(1);
  const [showBuildingRanges, setShowBuildingRanges] = useState(true);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const sectionRef = useRef<HTMLElement | null>(null);
  const activeSigRef = useRef(activeSig);
  const reviewSessionRef = useRef<BattleReplayReviewSession | null>(null);

  const activePlayback = playback.sig === activeSig ? playback : { sig: activeSig, time: 0, playing: false };
  const duration = vm.summary.duration;
  const timeSlotCh = formatGameSeconds(duration).split('.')[0]!.length + 3;
  const clampedTime = Math.max(0, Math.min(duration, activePlayback.time));
  const playing = activePlayback.playing && duration > 0;

  useEffect(() => {
    if (!playing || duration <= 0) return;
    let last = performance.now(), frameId = 0;
    const tick = (now: number) => {
      const delta = Math.min(Math.max(0, (now - last) / 1000), 0.1) * speed;
      last = now;
      setPlayback((prev) => {
        const next = Math.min(duration, (prev.sig === activeSig ? prev.time : 0) + delta);
        return { sig: activeSig, time: next, playing: next < duration };
      });
      frameId = requestAnimationFrame(tick);
    };
    frameId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frameId);
  }, [playing, speed, duration, activeSig]);

  const metrics = getSim2dFrameMetrics(vm, findSim2dFrameIndex(vm.replay.times, clampedTime));
  const isDeterministic = vm.summary.stochasticRolls === 0 || (batch?.state.status === 'done' && batch.state.batch.deterministic);
  const cancelActiveReview = useCallback((reason = 'cancelled') => {
    reviewSessionRef.current?.cancel(reason);
    reviewSessionRef.current = null;
  }, []);

  const seekTo = useCallback<ReplaySeekHandler>((nextT, options) => {
    cancelActiveReview(options?.review ? 'reselect' : 'seek');
    setPlayback({ sig: activeSig, time: Math.max(0, Math.min(duration, nextT)), playing: false });
    if (options?.review && sectionRef.current) {
      reviewSessionRef.current = startBattleReplayReview(sectionRef.current, options.fromKeyboard === true, () => activeSigRef.current === activeSig);
    }
  }, [activeSig, cancelActiveReview, duration]);

  useEffect(() => { onSeekReady?.(seekTo); return () => onSeekReady?.(undefined); }, [onSeekReady, seekTo]);

  useLayoutEffect(() => {
    activeSigRef.current = activeSig;
    const section = sectionRef.current;
    return () => {
      cancelActiveReview('config-change');
      if (section) clearReplayReviewFocus(section);
    };
  }, [activeSig, cancelActiveReview]);

  const togglePlay = () => {
    cancelActiveReview('play');
    setPlayback((prev) => {
      const curTime = prev.sig === activeSig ? prev.time : 0;
      const curPlaying = prev.sig === activeSig ? prev.playing : false;
      return { sig: activeSig, time: curTime >= duration ? 0 : curTime, playing: !curPlaying };
    });
  };

  return (
    <section
      ref={sectionRef} tabIndex={-1} className={`battle-replay ds-card${vm.kind === 'one' ? ' is-one' : ''}${detailsOpen ? ' is-details-open' : ''}`}
      aria-label="2D 战场回放" data-t="battle-replay"
    >
      <div className="br-head ds-row-wrap-between">
        <div className="br-head-left ds-row-wrap">
          <h3 className="duel-replay-title">2D 战场回放</h3>
          <span className={`ds-pill br-phase is-${metrics.phase.tone}`} data-t="replay-phase"><Icon name={metrics.phase.icon} />{metrics.phase.label}</span>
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

      <BattleStageCanvas vm={vm} metrics={metrics} showBuildingRanges={showBuildingRanges} showPendingOverlay={showPendingOverlay} />
      <BattleReplaySides vm={vm} metrics={metrics} unitById={unitById} budgetMode={budgetMode} />
      <BattleReplayControls
        duration={duration} time={metrics.t} frameTimes={vm.replay.times} playing={playing} speed={speed} phaseLabel={metrics.phase.label}
        markers={vm.markers} activeMarkerIndex={metrics.activeMarkerIndex} clearedBanners={metrics.clearedBanners}
        onSeek={seekTo} onTogglePlay={togglePlay}
        onReplay={() => { cancelActiveReview('replay'); setPlayback({ sig: activeSig, time: 0, playing: true }); }}
        onSpeedChange={(nextSpeed) => { cancelActiveReview('speed'); setSpeed(nextSpeed); }}
      />
      <button
        type="button" className="br-details-toggle" data-t="replay-details-toggle" aria-expanded={detailsOpen} aria-controls="br-frame-details"
        onClick={() => {
          cancelActiveReview('details');
          setPlayback((prev) => ({ sig: activeSig, time: prev.sig === activeSig ? prev.time : 0, playing: false }));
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
        buildingTotals={vm.hasBuildings ? {
          aBuildings: vm.summary.a.buildings?.length ?? 0,
          bBuildings: vm.summary.b.buildings?.length ?? 0,
          aGarrison: (vm.summary.a.garrison ?? []).reduce((s, g) => s + g.initial, 0),
          bGarrison: (vm.summary.b.garrison ?? []).reduce((s, g) => s + g.initial, 0),
        } : undefined}
        onRetrySeed={onRetrySeed} onResetSeed={onResetSeed} batch={batch} isDeterministic={isDeterministic}
      />
      <p className="br-note ds-muted-xs">{buildReplayFooterNote(vm.kind, vm.envView, friendlyFireOnAllies, hasModeledSplash)}</p>
    </section>
  );
}
