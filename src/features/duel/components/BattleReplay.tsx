/**
 * issue 2016：2D 战场回放总控组件（渲染期派生播放头重置 P1-1、零外层 key 卸载、超限/静态降级卡、复试与多局均值条）。
 */
import { useCallback, useEffect, useState } from 'react';
import type { Unit } from '../../../domain/types';
import { Icon } from '../../../shared/ui/Icon';
import type { UseSim2dBatchController } from '../hooks/useSim2dEngine';
import type { DuelBattleEnvView } from '../logic/duelEnvView';
import type { Sim2dFallbackNotice } from '../logic/sim2dAdapter';
import { findSim2dFrameIndex, getSim2dFrameMetrics, type Sim2dReplayViewModel, type Sim2dReplayKind } from '../logic/sim2dViewModel';
import { BattleReplayControls } from './BattleReplayControls';
import { BattleReplayRetryBar } from './BattleReplayRetryBar';
import { BattleReplaySides } from './BattleReplaySides';
import { BattleStageCanvas } from './BattleStageCanvas';
import { formatGameSeconds } from '../logic/duelTime';
import '../battle-replay.css';
import '../battle-replay-retry.css';

const REPLAY_NOTE_2D =
  '开阔平地 2D 逐单位仿真（含碰撞挤压、攻击前摇、弹道飞行、目标分散、标准远程溅射友军误伤与本场已计入特色机制；不含建筑、僧侣/建筑治疗、招降与微操躲箭），终局胜负、残兵与已损资源与上方结果卡及分享图严格同源。';
const REPLAY_NOTE_2D_FF_OFF =
  '开阔平地 2D 逐单位仿真（当前已手动关闭远程溅射友军误伤作为微操避伤参照；不含建筑、僧侣/建筑治疗、招降与微操躲箭），终局胜负、残兵与已损资源与上方结果卡及分享图严格同源。';
const REPLAY_NOTE_MIXED_2D =
  '混编 2D 逐单位仿真（支持 9 种陆战防御建筑与驻军协同，含主/副弹丸齐射、近射孔死角与爆塔满血弹兵；含碰撞挤压、前摇、弹道、目标分散、标准远程溅射友军误伤与已接入特色机制；仍不含建筑战中维修、手动进出驻军、建筑内回血、持续产兵、僧侣治疗与招降及微操躲箭），终局胜负、残兵与已损资源与上方结果卡及分享图严格同源。';
const REPLAY_NOTE_MIXED_2D_FF_OFF =
  '混编 2D 逐单位仿真（当前已手动关闭远程溅射友军误伤作为微操避伤参照；支持 9 种陆战防御建筑与驻军协同，含主/副弹丸齐射、近射孔死角与爆塔满血弹兵；仍不含建筑战中维修、手动进出驻军、建筑内回血、持续产兵、僧侣治疗与招降及微操躲箭），终局胜负、残兵与已损资源与上方结果卡及分享图严格同源。';

function buildReplayFooterNote(
  kind: Sim2dReplayKind,
  envView: DuelBattleEnvView | undefined,
  friendlyFireOnAllies: boolean,
  hasModeledSplash: boolean,
): string {
  if (kind === 'mixed') {
    if (!envView || envView.isDefault) {
      return !friendlyFireOnAllies && hasModeledSplash ? REPLAY_NOTE_MIXED_2D_FF_OFF : REPLAY_NOTE_MIXED_2D;
    }
    const ffPart = !friendlyFireOnAllies && hasModeledSplash ? '；已手动关闭远程溅射友军误伤' : '';
    return `混编 2D 逐单位仿真（当前环境：${envView.envAndMultPhrase}${ffPart}；支持 9 种陆战防御建筑与驻军协同含爆塔满血弹兵；仍不含建筑战中维修、手动进出驻军、建筑内回血、持续产兵、僧侣治疗与招降及微操躲箭），终局胜负、残兵与已损资源与上方结果卡及分享图严格同源。`;
  }
  if (!envView || envView.isDefault) {
    return !friendlyFireOnAllies && hasModeledSplash ? REPLAY_NOTE_2D_FF_OFF : REPLAY_NOTE_2D;
  }
  const ffPart = !friendlyFireOnAllies && hasModeledSplash ? '；已手动关闭远程溅射友军误伤' : '';
  return `2D 逐单位仿真（当前环境：${envView.envAndMultPhrase}${ffPart}；不含建筑、僧侣/建筑治疗、招降与微操躲箭），终局胜负、残兵与已损资源与上方结果卡及分享图严格同源。`;
}

export type BattleReplayProps =
  | {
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
      readonly onSeekReady?: (seek: ((t: number) => void) | undefined) => void;
      readonly fallback?: never;
      readonly hasConfiguredBuildings?: never;
      readonly onRetry?: never;
    }
  | {
      readonly fallback: Sim2dFallbackNotice;
      readonly envView?: DuelBattleEnvView;
      readonly hasConfiguredBuildings?: boolean;
      readonly onRetry?: () => void;
      readonly onEditConfig?: () => void;
      readonly editLabel?: string;
      readonly vm?: never;
      readonly activeSig?: never;
      readonly unitById?: never;
      readonly seed?: never;
      readonly isCustomSeed?: never;
      readonly friendlyFireOnAllies?: never;
      readonly hasModeledSplash?: never;
      readonly budgetMode?: never;
      readonly showPendingOverlay?: never;
      readonly onRetrySeed?: never;
      readonly onResetSeed?: never;
      readonly batch?: never;
      readonly onSeekReady?: never;
    };

export function BattleReplay(props: BattleReplayProps) {
  if (props.fallback) {
    const fb = props.fallback;
    const isOverCap = fb.kind === 'over-unit-cap';
    const isWorkerError = fb.kind === 'worker-error';
    const isTimeout = Boolean(fb.isTimeout);
    const fbEnv = props.envView;
    const overSide = fb.side ?? (fb.na > fb.limit ? 'a' : fb.nb > fb.limit ? 'b' : undefined);
    const overCount = overSide === 'a' ? fb.na : overSide === 'b' ? fb.nb : Math.max(fb.na, fb.nb);
    return (
      <section className="battle-replay br-fallback ds-card" aria-label="2D 战场回放" data-t="battle-replay">
        <div className="br-head ds-row-wrap-between">
          <div className="br-head-left ds-row-wrap">
            <h3 className="duel-replay-title">2D 战场回放</h3>
            {isWorkerError ? (
              <span className="br-phase is-warn ds-pill" data-t="replay-phase">
                <Icon name="triangle-alert" />
                {isTimeout ? '推演超时 · 已回落快速解析' : '后台异常 · 已回落快速解析'}
              </span>
            ) : (
              <span className="br-phase is-link ds-pill" data-t="replay-phase">
                <Icon name="info" />
                {isOverCap ? '已回落快速解析引擎' : '已回落静态对照'}
              </span>
            )}
          </div>
        </div>
        <div
          className={`br-fallback-box${isWorkerError ? ' is-worker-error' : ''} ds-subcard ds-text2-sm`}
          role="status"
          data-t="replay-fallback"
          data-fallback-kind={fb.kind}
        >
          {isOverCap ? (
            <>
              <strong>
                {overSide ? `${overSide.toUpperCase()} 方` : '单侧'} <span className="num nw">{overCount}</span>{' '}
                {props.hasConfiguredBuildings ? '个实体' : '人'}，超过每侧 <span className="num nw">{fb.limit}</span> 个实体的上限。
              </strong>
              <p>
                当前对阵规模为{' '}
                <span className="num nw">
                  A {fb.na} vs B {fb.nb}
                </span>
                ，本局未取得 2D 轨迹，暂不绘制 2D 战场回放。
              </p>
              <p>
                为保持浏览器流畅，上方胜负、残兵与战损已自动由快速解析引擎（开阔平地共享接触面近似；不计高地、阵型地形、友伤与 2D 专属机制）即时算出；将单侧人数调至{' '}
                <span className="num nw">{fb.limit}</span> 以内即可启用 2D 逐单位仿真、2D 战场回放、真实远程溅射友伤与战场环境实算。
              </p>
              {props.hasConfiguredBuildings && (
                <p className="br-fallback-bldg-warn" data-t="replay-fallback-buildings">
                  仅计算野战部队，建筑和驻军未计入；调至 <span className="num nw">≤ {fb.limit} 人</span>
                  （含可战斗驻军与建筑座数）可启用含建筑 2D 仿真。
                </p>
              )}
              {fbEnv && !fbEnv.isDefault && (
                <p data-t="replay-fallback-env">当前已选战场环境（{fbEnv.shortLabel}）在快速解析回落口径下暂不计入（分享链接已保留所选参数）。</p>
              )}
              {props.onEditConfig && (
                <div className="br-fallback-actions">
                  <button type="button" className="br-sub-btn ds-surface" data-t="replay-fallback-edit" onClick={props.onEditConfig}>
                    <Icon name="arrow-up" />
                    <span>{props.editLabel ?? `修改 ${overSide?.toUpperCase() ?? '当前'} 方数量`}</span>
                  </button>
                </div>
              )}
            </>
          ) : isWorkerError ? (
            <>
              <strong>{isTimeout ? '后台计算超时，已使用开阔平地快速解析。' : '后台异常，已使用开阔平地快速解析。'}</strong>
              <p>
                当前对阵规模为{' '}
                <span className="num nw">
                  A {fb.na} vs B {fb.nb}
                </span>
                ，本次 2D 逐单位推演
                {isTimeout ? '未在保护时限内完成' : '未能正常完成'}。本局未取得 2D 轨迹，后台计算线程已自动重置。
              </p>
              <p>
                上方胜负、残兵与战损已自动改由快速解析引擎（开阔平地共享接触面近似，不含远程溅射友军误伤、高地、窄口与复杂微操）即时算出；可重新尝试 2D
                推演，或适当减少兵力规模后重算。
              </p>
              {fbEnv && !fbEnv.isDefault && (
                <p data-t="replay-fallback-env">当前已选战场环境（{fbEnv.shortLabel}）在快速解析回落口径下暂不计入（分享链接已保留所选参数）。</p>
              )}
              {props.onRetry && (
                <div className="br-fallback-actions">
                  <button type="button" className="br-sub-btn ds-surface" data-t="replay-worker-retry" onClick={props.onRetry}>
                    <Icon name="refresh-cw" />
                    <span>重新尝试 2D 推演</span>
                  </button>
                </div>
              )}
            </>
          ) : (
            <>
              <strong>当前对阵暂不适用 2D 逐单位战场仿真</strong>
              <p>{fb.detailText}</p>
              <p>静态对照为平地理论攻击，不计接近、治疗与招降；下方保留既有伤害拆解与对照结果。更换为有普通攻击的常规单位即可重新尝试 2D。</p>
              {fbEnv && !fbEnv.isDefault && (
                <p data-t="replay-fallback-env">当前已选战场环境（{fbEnv.shortLabel}）在静态对照回落口径下暂不计入（分享链接已保留所选参数）。</p>
              )}
              {props.onEditConfig && (
                <div className="br-fallback-actions">
                  <button type="button" className="br-sub-btn ds-surface" data-t="replay-fallback-edit" onClick={props.onEditConfig}>
                    <Icon name="arrow-up" />
                    <span>{props.editLabel ?? '修改当前配置'}</span>
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </section>
    );
  }

  return (
    <BattleReplay2DStage
      vm={props.vm}
      activeSig={props.activeSig}
      unitById={props.unitById}
      seed={props.seed}
      isCustomSeed={props.isCustomSeed}
      friendlyFireOnAllies={props.friendlyFireOnAllies}
      hasModeledSplash={props.hasModeledSplash}
      budgetMode={props.budgetMode}
      showPendingOverlay={props.showPendingOverlay}
      onRetrySeed={props.onRetrySeed}
      onResetSeed={props.onResetSeed}
      batch={props.batch}
      onSeekReady={props.onSeekReady}
    />
  );
}

function BattleReplay2DStage({
  vm,
  activeSig,
  unitById,
  seed,
  isCustomSeed,
  friendlyFireOnAllies = true,
  hasModeledSplash = false,
  budgetMode = 'r',
  showPendingOverlay = false,
  onRetrySeed,
  onResetSeed,
  batch,
  onSeekReady,
}: {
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
  readonly onSeekReady?: (seek: ((t: number) => void) | undefined) => void;
}) {
  // P1-1：渲染期派生播放头重置（零外层 key 卸载，零 set-state-in-effect）
  const [playback, setPlayback] = useState<{ sig: string; time: number; playing: boolean }>({ sig: activeSig, time: 0, playing: false });
  const [speed, setSpeed] = useState(1);
  const [showBuildingRanges, setShowBuildingRanges] = useState(true);
  const [detailsOpen, setDetailsOpen] = useState(false);

  const activePlayback = playback.sig === activeSig ? playback : { sig: activeSig, time: 0, playing: false };
  const duration = vm.summary.duration;
  const clampedTime = Math.max(0, Math.min(duration, activePlayback.time));
  const playing = activePlayback.playing && duration > 0;

  useEffect(() => {
    if (!playing || duration <= 0) return;
    let last = performance.now();
    let frameId = 0;
    const tick = (now: number) => {
      const delta = Math.min(Math.max(0, (now - last) / 1000), 0.1) * speed;
      last = now;
      setPlayback((prev) => {
        const baseTime = prev.sig === activeSig ? prev.time : 0;
        const next = Math.min(duration, baseTime + delta);
        return { sig: activeSig, time: next, playing: next < duration };
      });
      frameId = requestAnimationFrame(tick);
    };
    frameId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frameId);
  }, [playing, speed, duration, activeSig]);

  const frameIndex = findSim2dFrameIndex(vm.replay.times, clampedTime);
  const metrics = getSim2dFrameMetrics(vm, frameIndex);
  const batchDeterministic = batch?.state.status === 'done' && batch.state.batch.deterministic;
  const isDeterministic = vm.summary.stochasticRolls === 0 || batchDeterministic;

  const seekTo = useCallback(
    (nextT: number) => {
      const clamped = Math.max(0, Math.min(duration, nextT));
      setPlayback({ sig: activeSig, time: clamped, playing: false });
    },
    [activeSig, duration],
  );

  useEffect(() => {
    onSeekReady?.(seekTo);
    return () => onSeekReady?.(undefined);
  }, [onSeekReady, seekTo]);

  const togglePlay = () =>
    setPlayback((prev) => {
      const curTime = prev.sig === activeSig ? prev.time : 0;
      const curPlaying = prev.sig === activeSig ? prev.playing : false;
      return {
        sig: activeSig,
        time: curTime >= duration ? 0 : curTime,
        playing: !curPlaying,
      };
    });

  return (
    <section className={`battle-replay ds-card${detailsOpen ? ' is-details-open' : ''}`} aria-label="2D 战场回放" data-t="battle-replay">
      <div className="br-head ds-row-wrap-between">
        <div className="br-head-left ds-row-wrap">
          <h3 className="duel-replay-title">2D 战场回放</h3>
          <span className={`ds-pill br-phase is-${metrics.phase.tone}`} data-t="replay-phase">
            <Icon name={metrics.phase.icon} />
            {metrics.phase.label}
          </span>
        </div>
        <div className="br-meta ds-row-wrap">
          {vm.hasBuildings && (
            <button
              type="button"
              className={`br-range-toggle ds-surface${showBuildingRanges ? ' is-on' : ''}`}
              aria-pressed={showBuildingRanges}
              data-t="replay-range-toggle"
              onClick={() => setShowBuildingRanges((v) => !v)}
            >
              {showBuildingRanges ? '隐藏射程圈' : '显示射程圈'}
            </button>
          )}
          <span className="br-pill ds-surface-2 ds-inline-sm ds-text2-xs" data-t="replay-seed-pill">
            {isDeterministic ? (
              isCustomSeed ? (
                '结果确定 · 种子无影响'
              ) : (
                '结果确定'
              )
            ) : isCustomSeed ? (
              <>
                弹道种子 <span className="num nw">#{seed}</span>
              </>
            ) : (
              '默认弹道种子'
            )}
          </span>
          <span className="br-pill ds-surface-2 ds-inline-sm ds-text2-xs">
            当前{' '}
            <span className="num nw" data-t="replay-time">
              {formatGameSeconds(metrics.t)} 秒
            </span>{' '}
            / 终局{' '}
            <span className="num nw" data-t="replay-duration">
              {formatGameSeconds(duration)} 秒
            </span>
          </span>
        </div>
      </div>

      <BattleStageCanvas vm={vm} metrics={metrics} showBuildingRanges={showBuildingRanges} showPendingOverlay={showPendingOverlay} />
      <BattleReplaySides vm={vm} metrics={metrics} unitById={unitById} budgetMode={budgetMode} />
      <button
        type="button"
        className="br-details-toggle"
        data-t="replay-details-toggle"
        aria-expanded={detailsOpen}
        aria-controls="br-frame-details"
        onClick={() => {
          setPlayback((prev) => ({ sig: activeSig, time: prev.sig === activeSig ? prev.time : 0, playing: false }));
          setDetailsOpen((open) => {
            const next = !open;
            if (!next) requestAnimationFrame(() => document.querySelector('[data-t="replay-stage-canvas"]')?.scrollIntoView({ block: 'center' }));
            return next;
          });
        }}
      >
        {detailsOpen ? '收起并返回战场' : '当前帧明细与图例'}
      </button>
      <BattleReplayControls
        duration={duration}
        time={metrics.t}
        frameTimes={vm.replay.times}
        playing={playing}
        speed={speed}
        phaseLabel={metrics.phase.label}
        markers={vm.markers}
        activeMarkerIndex={metrics.activeMarkerIndex}
        onSeek={seekTo}
        onTogglePlay={togglePlay}
        onReplay={() => setPlayback({ sig: activeSig, time: 0, playing: true })}
        onSpeedChange={setSpeed}
      />

      <BattleReplayRetryBar
        kind={vm.kind}
        seed={seed}
        isCustomSeed={isCustomSeed}
        envView={vm.envView}
        buildingTotals={
          vm.hasBuildings
            ? {
                aBuildings: vm.summary.a.buildings?.length ?? 0,
                bBuildings: vm.summary.b.buildings?.length ?? 0,
                aGarrison: (vm.summary.a.garrison ?? []).reduce((s, g) => s + g.initial, 0),
                bGarrison: (vm.summary.b.garrison ?? []).reduce((s, g) => s + g.initial, 0),
              }
            : undefined
        }
        onRetrySeed={onRetrySeed}
        onResetSeed={onResetSeed}
        batch={batch}
        isDeterministic={isDeterministic}
      />

      <p className="br-note ds-muted-xs">{buildReplayFooterNote(vm.kind, vm.envView, friendlyFireOnAllies, hasModeledSplash)}</p>
    </section>
  );
}
