/** 沙盘单方案唯一 0.1 秒阅读状态机：统一驱动动画、步骤清单、库存账本、经济曲线游标与 PK 导出时刻。 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { BuildOrder } from '../../../domain/buildOrder';
import type { BuildTimeline } from '../../../domain/buildSim';
import { formatSandboxClock } from '../../../domain/sandboxDuelCore';
import { buildOrderedStepItems, resolveActiveStepAt, stepNavigationTarget } from '../../../domain/sandboxReadingModel';
import { effectiveTimelineEndSec } from '../../../domain/sandboxSnapshot';
import type {
  SandboxOrderedStepItem, SandboxPlanIdentity, SandboxPlaybackRate, SandboxPlaybackStatus,
  SandboxReadingSnapshot, SandboxReadingTab, SandboxStepFilter,
} from '../../../domain/sandboxTimelineContract';
import { clamp } from '../../../domain/shared/formatNumbers';

const DEFAULT_PLAYBACK_RATE: SandboxPlaybackRate = 12;
const toTenth = (sec: number) => Math.max(0, Math.round(sec * 10));
const clampTenth = (tenth: number, maxTenth: number) => clamp(Math.round(tenth), 0, maxTenth);

export interface UseSandboxReadingStateInput {
  readonly timeline: BuildTimeline | null;
  readonly order: BuildOrder | null;
  readonly resultGeneration: number;
  readonly configKey: string;
  readonly hasOverrides: boolean;
  readonly isFeasible: boolean;
  readonly isStale: boolean;
  readonly defaultAnchorSec: number;
  readonly urlStep: number | null;
  readonly setUrlStep: (step: number | null) => void;
  readonly restoredSnapshot?: SandboxReadingSnapshot | null;
  readonly onSaveSnapshot?: (snap: SandboxReadingSnapshot) => void;
}

export interface SandboxReadingState {
  readonly plan: SandboxPlanIdentity;
  readonly orderedSteps: readonly SandboxOrderedStepItem[];
  readonly currentTenth: number;
  readonly currentSec: number;
  readonly displayTenth: number;
  readonly displaySec: number;
  readonly playback: SandboxPlaybackStatus;
  readonly rate: SandboxPlaybackRate;
  readonly activeTab: SandboxReadingTab;
  readonly selectedStepIndex: number | null;
  readonly focusedStep: SandboxOrderedStepItem | null;
  readonly filter: SandboxStepFilter;
  readonly liveAnnouncement: string;
  readonly outOfRangeNotice: string | null;
  readonly isCursorLocked: boolean;
  readonly seekSec: (sec: number, opts?: { readonly keepSelectedStep?: boolean; readonly announce?: string; readonly lock?: boolean }) => void;
  readonly unlockCursor: () => void;
  readonly selectStep: (stepIndex: number | null, opts?: { readonly switchToSteps?: boolean; readonly seekToStart?: boolean; readonly announce?: string }) => void;
  readonly stepBy: (dir: 'prev' | 'next') => void;
  readonly togglePlay: () => void;
  readonly pause: (announce?: string) => void;
  readonly resetToStart: () => void;
  readonly setRate: (rate: SandboxPlaybackRate) => void;
  readonly setActiveTab: (tab: SandboxReadingTab) => void;
  readonly setFilter: (filter: SandboxStepFilter) => void;
  readonly announce: (text: string) => void;
  readonly notifyOpenDuelModal: () => void;
  readonly notifyEnterEdit: () => void;
}

export function useSandboxReadingState({
  timeline, order, resultGeneration, configKey, hasOverrides, isFeasible, isStale, defaultAnchorSec, urlStep, setUrlStep, restoredSnapshot, onSaveSnapshot,
}: UseSandboxReadingStateInput): SandboxReadingState {
  const effectiveEndSec = useMemo(() => (timeline ? effectiveTimelineEndSec(timeline) : 0), [timeline]);
  const effectiveEndTenth = toTenth(effectiveEndSec);
  const defaultAnchorTenth = clampTenth(toTenth(defaultAnchorSec), effectiveEndTenth);
  const orderedSteps = useMemo<readonly SandboxOrderedStepItem[]>(
    () => (timeline && order ? buildOrderedStepItems(order, timeline, resultGeneration, effectiveEndSec) : []),
    [timeline, order, resultGeneration, effectiveEndSec],
  );

  const restored =
    restoredSnapshot &&
    (restoredSnapshot.plan.resultGeneration === resultGeneration ||
      (configKey !== '' && restoredSnapshot.plan.configKey === configKey))
      ? restoredSnapshot
      : null;
  const initStep = urlStep !== null ? (orderedSteps.find((s) => s.stepIndex === urlStep) ?? null) : null;

  const [currentTenth, setCurrentTenth] = useState(() =>
    restored ? clampTenth(restored.currentTenth, effectiveEndTenth) : initStep ? clampTenth(initStep.startAtTenth, effectiveEndTenth) : defaultAnchorTenth,
  );
  const [isCursorLocked, setIsCursorLocked] = useState(() => (restored ? restored.currentTenth !== defaultAnchorTenth : initStep !== null));
  const [playback, setPlayback] = useState<SandboxPlaybackStatus>('paused');
  const [rate, setRateState] = useState<SandboxPlaybackRate>(() => restored?.rate ?? DEFAULT_PLAYBACK_RATE);
  const [activeTab, setActiveTabState] = useState<SandboxReadingTab>(() => restored?.activeTab ?? (initStep ? 'steps' : 'chart'));
  const [selectedStepIndex, setSelectedStepIndex] = useState<number | null>(() => (restored ? restored.selectedStepIndex : (initStep?.stepIndex ?? null)));
  const [filter, setFilter] = useState<SandboxStepFilter>(() => restored?.filter ?? 'all');
  const [liveAnnouncement, setLiveAnnouncement] = useState('');
  const [outOfRangeNotice, setOutOfRangeNotice] = useState<string | null>(() => (urlStep !== null && orderedSteps.length > 0 && !initStep ? '展开步号无效，已忽略。' : null));
  const [prevGen, setPrevGen] = useState(resultGeneration);

  const rafRef = useRef<number | null>(null);
  const playStartPerfRef = useRef(0), playBaseTenthRef = useRef(0);

  if (prevGen !== resultGeneration) {
    setPrevGen(resultGeneration);
    setPlayback('paused');
    // 历史条目 POP 回退重解时若快照 configKey 匹配，优先恢复目标条目的阅读位置与 Tab（issue 2620）。
    const matched = restoredSnapshot && (restoredSnapshot.plan.resultGeneration === resultGeneration || (configKey !== '' && restoredSnapshot.plan.configKey === configKey))
      ? restoredSnapshot
      : null;
    if (matched) {
      setRateState(matched.rate);
      setFilter(matched.filter);
      setSelectedStepIndex(matched.selectedStepIndex);
      setCurrentTenth(clampTenth(matched.currentTenth, effectiveEndTenth));
      setActiveTabState(matched.activeTab);
      setIsCursorLocked(matched.currentTenth !== defaultAnchorTenth);
      setOutOfRangeNotice(null);
    } else {
      setRateState(DEFAULT_PLAYBACK_RATE);
      setFilter('all');
      const target = urlStep !== null ? orderedSteps.find((s) => s.stepIndex === urlStep) : undefined;
      setSelectedStepIndex(target?.stepIndex ?? null);
      setCurrentTenth(target ? clampTenth(target.startAtTenth, effectiveEndTenth) : defaultAnchorTenth);
      setActiveTabState(target ? 'steps' : 'chart');
      setIsCursorLocked(Boolean(target));
      setOutOfRangeNotice(!target && urlStep !== null && orderedSteps.length > 0 ? '展开步号无效，已忽略。' : null);
    }
  }

  const effectivePlayback: SandboxPlaybackStatus = (isStale || !isFeasible) && playback === 'playing' ? 'paused' : playback;
  const plan = useMemo<SandboxPlanIdentity>(
    () => ({ resultGeneration, configKey, hasOverrides, isFeasible, isStale, effectiveEndSec, effectiveEndTenth }),
    [resultGeneration, configKey, hasOverrides, isFeasible, isStale, effectiveEndSec, effectiveEndTenth],
  );
  const snapshot = useMemo<SandboxReadingSnapshot>(
    () => ({ plan, currentTenth, currentSec: currentTenth / 10, playback: effectivePlayback, rate, activeTab, selectedStepIndex, filter }),
    [plan, currentTenth, effectivePlayback, rate, activeTab, selectedStepIndex, filter],
  );
  const latestRef = useRef({ playback: effectivePlayback, rate, currentTenth, selectedStepIndex, urlStep, snapshot, orderedSteps });

  const stopRaf = useCallback(() => {
    if (rafRef.current !== null) { cancelAnimationFrame(rafRef.current); rafRef.current = null; }
  }, []);
  const clearUrlStepOnce = useCallback(() => { if (latestRef.current.urlStep !== null) setUrlStep(null); }, [setUrlStep]);
  const pauseInternal = useCallback((announceText?: string) => {
    stopRaf();
    setPlayback((prev) => (prev === 'playing' ? 'paused' : prev));
    if (announceText) setLiveAnnouncement(announceText);
  }, [stopRaf]);

  useEffect(() => {
    latestRef.current = { playback: effectivePlayback, rate, currentTenth, selectedStepIndex, urlStep, snapshot, orderedSteps };
    if (effectivePlayback !== 'playing') onSaveSnapshot?.(snapshot);
  }, [effectivePlayback, rate, currentTenth, selectedStepIndex, urlStep, snapshot, orderedSteps, onSaveSnapshot]);

  const genSideEffectRef = useRef(resultGeneration);
  useEffect(() => {
    if (genSideEffectRef.current === resultGeneration) return;
    genSideEffectRef.current = resultGeneration;
    stopRaf();
    latestRef.current.rate = DEFAULT_PLAYBACK_RATE;
  }, [resultGeneration, stopRaf]);

  useEffect(() => { if (urlStep !== null && orderedSteps.length > 0 && !orderedSteps.some((s) => s.stepIndex === urlStep)) setUrlStep(null); }, [urlStep, orderedSteps, setUrlStep]);
  useEffect(() => { if (isStale || !isFeasible) stopRaf(); }, [isStale, isFeasible, stopRaf]);
  useEffect(() => {
    const onVisibility = () => {
      if (document.hidden && latestRef.current.playback === 'playing') {
        stopRaf();
        setPlayback('paused');
        setLiveAnnouncement(`已暂停在 ${formatSandboxClock(latestRef.current.currentTenth / 10)}`);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => { document.removeEventListener('visibilitychange', onVisibility); stopRaf(); };
  }, [stopRaf]);

  const startPlayLoop = useCallback((fromTenth: number, useRate: SandboxPlaybackRate) => {
    stopRaf();
    playStartPerfRef.current = performance.now();
    playBaseTenthRef.current = fromTenth;
    latestRef.current.rate = useRate;
    const tickFrame = (now: number) => {
      const nextTenth = Math.min(effectiveEndTenth, playBaseTenthRef.current + Math.floor(Math.max(0, (now - playStartPerfRef.current) / 1000) * latestRef.current.rate * 10));
      if (nextTenth !== latestRef.current.currentTenth) { latestRef.current.currentTenth = nextTenth; setCurrentTenth(nextTenth); }
      if (nextTenth >= effectiveEndTenth) {
        rafRef.current = null;
        setPlayback('ended');
        setLiveAnnouncement(`已到达方案终点 ${formatSandboxClock(effectiveEndTenth / 10)}`);
        return;
      }
      rafRef.current = requestAnimationFrame(tickFrame);
    };
    rafRef.current = requestAnimationFrame(tickFrame);
  }, [effectiveEndTenth, stopRaf]);

  const seekSec = useCallback((sec: number, opts?: { readonly keepSelectedStep?: boolean; readonly announce?: string; readonly lock?: boolean }) => {
    stopRaf();
    const nextTenth = clampTenth(toTenth(sec), effectiveEndTenth);
    latestRef.current.currentTenth = nextTenth;
    setCurrentTenth(nextTenth);
    setPlayback(nextTenth >= effectiveEndTenth && effectiveEndTenth > 0 ? 'ended' : 'paused');
    setIsCursorLocked(opts?.lock ?? true);
    if (!opts?.keepSelectedStep) { latestRef.current.selectedStepIndex = null; setSelectedStepIndex(null); clearUrlStepOnce(); }
    if (opts?.announce) setLiveAnnouncement(opts.announce);
  }, [effectiveEndTenth, stopRaf, clearUrlStepOnce]);

  const unlockCursor = useCallback(() => {
    stopRaf();
    latestRef.current.currentTenth = defaultAnchorTenth;
    latestRef.current.selectedStepIndex = null;
    setCurrentTenth(defaultAnchorTenth);
    setPlayback('paused');
    setIsCursorLocked(false);
    setSelectedStepIndex(null);
    clearUrlStepOnce();
    setLiveAnnouncement(`已解除锁定，返回默认时刻 ${formatSandboxClock(defaultAnchorTenth / 10)}`);
  }, [defaultAnchorTenth, stopRaf, clearUrlStepOnce]);

  const selectStep = useCallback((stepIndex: number | null, opts?: { readonly switchToSteps?: boolean; readonly seekToStart?: boolean; readonly announce?: string }) => {
    stopRaf();
    setPlayback('paused');
    latestRef.current.selectedStepIndex = stepIndex;
    setSelectedStepIndex(stepIndex);
    setUrlStep(stepIndex);
    if (opts?.switchToSteps) setActiveTabState('steps');
    if (stepIndex !== null && opts?.seekToStart !== false) {
      const found = latestRef.current.orderedSteps.find((s) => s.stepIndex === stepIndex);
      if (found) {
        const nextTenth = clampTenth(found.startAtTenth, effectiveEndTenth);
        latestRef.current.currentTenth = nextTenth;
        setCurrentTenth(nextTenth);
        setIsCursorLocked(true);
        setLiveAnnouncement(opts?.announce ?? `已定位第 ${found.displayStepNo} 步，${formatSandboxClock(nextTenth / 10)}`);
      }
    } else if (opts?.announce) setLiveAnnouncement(opts.announce);
  }, [effectiveEndTenth, setUrlStep, stopRaf]);

  const stepBy = useCallback((dir: 'prev' | 'next') => {
    const target = stepNavigationTarget(latestRef.current.orderedSteps, latestRef.current.currentTenth, latestRef.current.selectedStepIndex, dir);
    if (target) selectStep(target.stepIndex, { seekToStart: true });
  }, [selectStep]);

  const togglePlay = useCallback(() => {
    if (isStale || !isFeasible || effectiveEndTenth <= 0) return;
    if (latestRef.current.playback === 'playing') { pauseInternal(`已暂停在 ${formatSandboxClock(latestRef.current.currentTenth / 10)}`); return; }
    const startFrom = latestRef.current.currentTenth >= effectiveEndTenth ? 0 : latestRef.current.currentTenth;
    latestRef.current.selectedStepIndex = null;
    latestRef.current.currentTenth = startFrom;
    setSelectedStepIndex(null);
    clearUrlStepOnce();
    setCurrentTenth(startFrom);
    setIsCursorLocked(true);
    setPlayback('playing');
    setLiveAnnouncement(`开始播放，${formatSandboxClock(startFrom / 10)}`);
    startPlayLoop(startFrom, latestRef.current.rate);
  }, [isStale, isFeasible, effectiveEndTenth, pauseInternal, clearUrlStepOnce, startPlayLoop]);

  const resetToStart = useCallback(() => seekSec(0, { announce: '已回到开局 0:00' }), [seekSec]);
  const setRate = useCallback((nextRate: SandboxPlaybackRate) => {
    setRateState(nextRate);
    latestRef.current.rate = nextRate;
    if (latestRef.current.playback === 'playing') { playStartPerfRef.current = performance.now(); playBaseTenthRef.current = latestRef.current.currentTenth; }
  }, []);
  const pauseIfPlaying = useCallback(() => {
    if (latestRef.current.playback === 'playing') pauseInternal(`已暂停在 ${formatSandboxClock(latestRef.current.currentTenth / 10)}`);
  }, [pauseInternal]);
  const setActiveTab = useCallback((tab: SandboxReadingTab) => { pauseIfPlaying(); setActiveTabState(tab); }, [pauseIfPlaying]);
  const notifyEnterEdit = useCallback(() => { if (latestRef.current.playback === 'playing') pauseInternal(); onSaveSnapshot?.(latestRef.current.snapshot); }, [pauseInternal, onSaveSnapshot]);

  const displaySec = currentTenth / 10;
  const focusedStep = useMemo(
    () => (selectedStepIndex !== null ? orderedSteps.find((s) => s.stepIndex === selectedStepIndex) : undefined) ?? resolveActiveStepAt(orderedSteps, displaySec),
    [orderedSteps, selectedStepIndex, displaySec],
  );

  return {
    plan, orderedSteps, currentTenth, currentSec: displaySec, displayTenth: currentTenth, displaySec,
    playback: effectivePlayback, rate, activeTab, selectedStepIndex, focusedStep, filter, liveAnnouncement,
    outOfRangeNotice, isCursorLocked, seekSec, unlockCursor, selectStep, stepBy, togglePlay, pause: pauseInternal,
    resetToStart, setRate, setActiveTab, setFilter, announce: setLiveAnnouncement, notifyOpenDuelModal: pauseIfPlaying, notifyEnterEdit,
  };
}
