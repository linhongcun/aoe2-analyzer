/**
 * 沙盘单方案唯一 0.1 秒阅读状态机：
 * 统一驱动沙盘动画、步骤清单、库存账本、经济曲线游标与通用 PK 导出时刻，并托管下游只读桥接。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { BuildOrder } from '../../../domain/buildOrder';
import type { BuildTimeline } from '../../../domain/buildSim';
import { formatSandboxClock } from '../../../domain/sandboxDuelCore';
import {
  buildOrderedStepItems,
  resolveActiveStepAt,
  stepNavigationTarget,
} from '../../../domain/sandboxReadingModel';
import { effectiveTimelineEndSec } from '../../../domain/sandboxSnapshot';
import type {
  SandboxOrderedStepItem,
  SandboxPlanIdentity,
  SandboxPlaybackRate,
  SandboxPlaybackStatus,
  SandboxReadingBridge,
  SandboxReadingSnapshot,
  SandboxReadingTab,
  SandboxStepFilter,
} from '../../../domain/sandboxTimelineContract';
import { createSandboxReadingBridge } from './sandboxReadingBridge';

const toTenth = (sec: number) => Math.max(0, Math.round(sec * 10));
const clampTenth = (tenth: number, maxTenth: number) => Math.max(0, Math.min(maxTenth, Math.round(tenth)));

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
    : false;
}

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
  readonly hoverTenth: number | null;
  readonly displayTenth: number;
  readonly displaySec: number;
  readonly playback: SandboxPlaybackStatus;
  readonly rate: SandboxPlaybackRate;
  readonly activeTab: SandboxReadingTab;
  readonly selectedStepIndex: number | null;
  readonly focusedStep: SandboxOrderedStepItem | null;
  readonly filter: SandboxStepFilter;
  readonly autoFollow: boolean;
  readonly liveAnnouncement: string;
  readonly outOfRangeNotice: string | null;
  readonly isCursorLocked: boolean;
  readonly bridge: SandboxReadingBridge;
  readonly seekSec: (sec: number, opts?: { readonly keepSelectedStep?: boolean; readonly announce?: string; readonly lock?: boolean }) => void;
  readonly setHoverSec: (sec: number | null) => void;
  readonly unlockCursor: () => void;
  readonly selectStep: (stepIndex: number | null, opts?: { readonly switchToSteps?: boolean; readonly seekToStart?: boolean; readonly announce?: string }) => void;
  readonly stepBy: (dir: 'prev' | 'next') => void;
  readonly togglePlay: () => void;
  readonly pause: (announce?: string) => void;
  readonly resetToStart: () => void;
  readonly setRate: (rate: SandboxPlaybackRate) => void;
  readonly setActiveTab: (tab: SandboxReadingTab) => void;
  readonly setFilter: (filter: SandboxStepFilter) => void;
  readonly setAutoFollow: (follow: boolean) => void;
  readonly announce: (text: string) => void;
  readonly notifyOpenDuelModal: () => void;
  readonly notifyEnterEdit: () => void;
}

export function useSandboxReadingState(input: UseSandboxReadingStateInput): SandboxReadingState {
  const {
    timeline,
    order,
    resultGeneration,
    configKey,
    hasOverrides,
    isFeasible,
    isStale,
    defaultAnchorSec,
    urlStep,
    setUrlStep,
    restoredSnapshot,
    onSaveSnapshot,
  } = input;

  const effectiveEndSec = useMemo(() => (timeline ? effectiveTimelineEndSec(timeline) : 0), [timeline]);
  const effectiveEndTenth = toTenth(effectiveEndSec);
  const defaultAnchorTenth = clampTenth(toTenth(defaultAnchorSec), effectiveEndTenth);

  const orderedSteps = useMemo<readonly SandboxOrderedStepItem[]>(
    () => (timeline && order ? buildOrderedStepItems(order, timeline, resultGeneration, effectiveEndSec) : []),
    [timeline, order, resultGeneration, effectiveEndSec],
  );

  const canRestore = Boolean(restoredSnapshot && restoredSnapshot.plan.resultGeneration === resultGeneration);
  const validInitialUrlStep =
    urlStep !== null && orderedSteps.some((s) => s.stepIndex === urlStep) ? urlStep : null;
  const initialOutOfRange = urlStep !== null && orderedSteps.length > 0 && validInitialUrlStep === null;

  const [currentTenth, setCurrentTenth] = useState<number>(() => {
    if (canRestore && restoredSnapshot) return clampTenth(restoredSnapshot.currentTenth, effectiveEndTenth);
    if (validInitialUrlStep !== null) {
      const found = orderedSteps.find((s) => s.stepIndex === validInitialUrlStep);
      return found ? clampTenth(found.startAtTenth, effectiveEndTenth) : defaultAnchorTenth;
    }
    return defaultAnchorTenth;
  });
  const [hoverTenth, setHoverTenth] = useState<number | null>(null);
  const [isCursorLocked, setIsCursorLocked] = useState<boolean>(() =>
    canRestore && restoredSnapshot ? restoredSnapshot.currentTenth !== defaultAnchorTenth : validInitialUrlStep !== null,
  );
  const [playback, setPlayback] = useState<SandboxPlaybackStatus>('paused');
  const [rate, setRateState] = useState<SandboxPlaybackRate>(() =>
    canRestore && restoredSnapshot ? restoredSnapshot.rate : 1,
  );
  const [activeTab, setActiveTabState] = useState<SandboxReadingTab>(() => {
    if (canRestore && restoredSnapshot) return restoredSnapshot.activeTab;
    return validInitialUrlStep !== null ? 'steps' : 'animation';
  });
  const [selectedStepIndex, setSelectedStepIndex] = useState<number | null>(() => {
    if (canRestore && restoredSnapshot) return restoredSnapshot.selectedStepIndex;
    return validInitialUrlStep;
  });
  const [filter, setFilter] = useState<SandboxStepFilter>(() =>
    canRestore && restoredSnapshot ? restoredSnapshot.filter : 'all',
  );
  const [autoFollow, setAutoFollow] = useState<boolean>(() =>
    canRestore && restoredSnapshot ? restoredSnapshot.autoFollow : !prefersReducedMotion(),
  );
  const [liveAnnouncement, setLiveAnnouncement] = useState('');
  const [outOfRangeNotice, setOutOfRangeNotice] = useState<string | null>(() =>
    initialOutOfRange ? '未找到这一步，已返回默认时刻。' : null,
  );

  const [prevGen, setPrevGen] = useState(resultGeneration);
  const rafRef = useRef<number | null>(null);
  const playStartPerfRef = useRef<number>(0);
  const playBaseTenthRef = useRef<number>(0);
  const playbackRef = useRef(playback);
  const rateRef = useRef(rate);
  const currentTenthRef = useRef(currentTenth);
  const selectedStepRef = useRef(selectedStepIndex);
  const urlStepRef = useRef(urlStep);

  // 结果代次变化：重算新方案后在渲染期同步重置时刻、步号与播放态
  if (prevGen !== resultGeneration) {
    setPrevGen(resultGeneration);
    setPlayback('paused');
    setHoverTenth(null);
    const validStep = urlStep !== null && orderedSteps.some((s) => s.stepIndex === urlStep) ? urlStep : null;
    if (validStep !== null) {
      const target = orderedSteps.find((s) => s.stepIndex === validStep)!;
      setSelectedStepIndex(validStep);
      setCurrentTenth(clampTenth(target.startAtTenth, effectiveEndTenth));
      setActiveTabState('steps');
      setIsCursorLocked(true);
      setOutOfRangeNotice(null);
    } else {
      setOutOfRangeNotice(urlStep !== null && orderedSteps.length > 0 ? '未找到这一步，已返回默认时刻。' : null);
      setSelectedStepIndex(null);
      setCurrentTenth(defaultAnchorTenth);
      setActiveTabState('animation');
      setIsCursorLocked(false);
    }
  }

  const effectivePlayback: SandboxPlaybackStatus = (isStale || !isFeasible) && playback === 'playing' ? 'paused' : playback;

  const plan = useMemo<SandboxPlanIdentity>(
    () => ({
      resultGeneration,
      configKey,
      hasOverrides,
      isFeasible,
      isStale,
      effectiveEndSec,
      effectiveEndTenth,
    }),
    [resultGeneration, configKey, hasOverrides, isFeasible, isStale, effectiveEndSec, effectiveEndTenth],
  );

  const snapshot = useMemo<SandboxReadingSnapshot>(
    () => ({
      plan,
      currentTenth,
      currentSec: currentTenth / 10,
      hoverTenth,
      playback: effectivePlayback,
      rate,
      activeTab,
      selectedStepIndex,
      filter,
      autoFollow,
    }),
    [plan, currentTenth, hoverTenth, effectivePlayback, rate, activeTab, selectedStepIndex, filter, autoFollow],
  );

  const snapshotRef = useRef(snapshot);
  const orderedStepsRef = useRef(orderedSteps);

  const stopRaf = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  }, []);

  const clearUrlStepOnce = useCallback(() => {
    if (urlStepRef.current !== null) setUrlStep(null);
  }, [setUrlStep]);

  const pauseInternal = useCallback(
    (announceText?: string) => {
      stopRaf();
      setPlayback((prev) => (prev === 'playing' ? 'paused' : prev));
      if (announceText) setLiveAnnouncement(announceText);
    },
    [stopRaf],
  );

  // 桥接实例（稳定引用，零 render 期 ref 访问）
  const [managedBridge] = useState(() =>
    createSandboxReadingBridge({
      getSnapshot: () => snapshot,
      getOrderedSteps: () => orderedSteps,
      pausePreview: () => {},
      setActiveTab: () => {},
      revealStepRowWithoutSelecting: () => {},
    }),
  );

  // 同步最新 refs 与桥接控制器
  useEffect(() => {
    playbackRef.current = effectivePlayback;
    rateRef.current = rate;
    currentTenthRef.current = currentTenth;
    selectedStepRef.current = selectedStepIndex;
    urlStepRef.current = urlStep;
    snapshotRef.current = snapshot;
    orderedStepsRef.current = orderedSteps;
    managedBridge.bindController({
      getSnapshot: () => snapshotRef.current,
      getOrderedSteps: () => orderedStepsRef.current,
      pausePreview: () => {
        stopRaf();
        setPlayback((prev) => (prev === 'playing' ? 'paused' : prev));
      },
      setActiveTab: (tab) => {
        stopRaf();
        setPlayback((prev) => (prev === 'playing' ? 'paused' : prev));
        setHoverTenth(null);
        setActiveTabState(tab);
      },
      revealStepRowWithoutSelecting: (stepIndex) => {
        stopRaf();
        setPlayback((prev) => (prev === 'playing' ? 'paused' : prev));
        setActiveTabState('steps');
        setFilter('all');
        setAutoFollow(false);
        requestAnimationFrame(() => {
          const el = document.querySelector<HTMLElement>(`[data-step="${stepIndex}"] .tl-step`);
          el?.scrollIntoView({ block: 'center', behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
          el?.focus({ preventScroll: true });
        });
      },
    });
    managedBridge.notifySnapshot(snapshot);
    if (effectivePlayback !== 'playing') onSaveSnapshot?.(snapshot);
  }, [
    effectivePlayback,
    rate,
    currentTenth,
    selectedStepIndex,
    urlStep,
    snapshot,
    orderedSteps,
    managedBridge,
    stopRaf,
    onSaveSnapshot,
  ]);

  // 初始化或结果代次切换后清理越界 URL step
  useEffect(() => {
    if (urlStep !== null && orderedSteps.length > 0 && !orderedSteps.some((s) => s.stepIndex === urlStep)) {
      setUrlStep(null);
    }
  }, [urlStep, orderedSteps, setUrlStep]);

  // 结果代次变化副作用：停表并广播失效
  const genSideEffectRef = useRef(resultGeneration);
  useEffect(() => {
    if (genSideEffectRef.current === resultGeneration) return;
    genSideEffectRef.current = resultGeneration;
    stopRaf();
    managedBridge.emitInteraction({ type: 'plan_invalidated' });
  }, [resultGeneration, stopRaf, managedBridge]);

  // 过期或不可行时立即停止 rAF
  useEffect(() => {
    if (isStale || !isFeasible) {
      stopRaf();
    }
  }, [isStale, isFeasible, stopRaf]);

  // 页面切到后台停表
  useEffect(() => {
    const onVisibility = () => {
      if (document.hidden && playbackRef.current === 'playing') {
        stopRaf();
        setPlayback('paused');
        setLiveAnnouncement(`已暂停在 ${formatSandboxClock(currentTenthRef.current / 10)}`);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [stopRaf]);

  useEffect(() => () => stopRaf(), [stopRaf]);

  const startPlayLoop = useCallback(
    (fromTenth: number, useRate: SandboxPlaybackRate) => {
      stopRaf();
      playStartPerfRef.current = performance.now();
      playBaseTenthRef.current = fromTenth;
      const tickFrame = (now: number) => {
        const elapsedSec = Math.max(0, (now - playStartPerfRef.current) / 1000) * rateRef.current;
        const nextTenth = Math.min(effectiveEndTenth, playBaseTenthRef.current + Math.floor(elapsedSec * 10));
        if (nextTenth !== currentTenthRef.current) {
          currentTenthRef.current = nextTenth;
          setCurrentTenth(nextTenth);
        }
        if (nextTenth >= effectiveEndTenth) {
          rafRef.current = null;
          setPlayback('ended');
          setLiveAnnouncement(`已到达方案终点 ${formatSandboxClock(effectiveEndTenth / 10)}`);
          return;
        }
        rafRef.current = requestAnimationFrame(tickFrame);
      };
      rateRef.current = useRate;
      rafRef.current = requestAnimationFrame(tickFrame);
    },
    [effectiveEndTenth, stopRaf],
  );

  const seekSec = useCallback(
    (sec: number, opts?: { readonly keepSelectedStep?: boolean; readonly announce?: string; readonly lock?: boolean }) => {
      stopRaf();
      setHoverTenth(null);
      const nextTenth = clampTenth(toTenth(sec), effectiveEndTenth);
      setCurrentTenth(nextTenth);
      setPlayback(nextTenth >= effectiveEndTenth && effectiveEndTenth > 0 ? 'ended' : 'paused');
      setIsCursorLocked(opts?.lock ?? true);
      if (!opts?.keepSelectedStep) {
        setSelectedStepIndex(null);
        clearUrlStepOnce();
      }
      if (opts?.announce) setLiveAnnouncement(opts.announce);
    },
    [effectiveEndTenth, stopRaf, clearUrlStepOnce],
  );

  const setHoverSec = useCallback(
    (sec: number | null) => {
      if (playbackRef.current === 'playing') return;
      if (sec === null) {
        setHoverTenth(null);
      } else {
        setHoverTenth(clampTenth(toTenth(sec), effectiveEndTenth));
      }
    },
    [effectiveEndTenth],
  );

  const unlockCursor = useCallback(() => {
    stopRaf();
    setHoverTenth(null);
    setCurrentTenth(defaultAnchorTenth);
    setPlayback('paused');
    setIsCursorLocked(false);
    setSelectedStepIndex(null);
    clearUrlStepOnce();
    setLiveAnnouncement(`已解除锁定，返回默认时刻 ${formatSandboxClock(defaultAnchorTenth / 10)}`);
  }, [defaultAnchorTenth, stopRaf, clearUrlStepOnce]);

  const selectStep = useCallback(
    (stepIndex: number | null, opts?: { readonly switchToSteps?: boolean; readonly seekToStart?: boolean; readonly announce?: string }) => {
      stopRaf();
      setHoverTenth(null);
      setPlayback('paused');
      setSelectedStepIndex(stepIndex);
      setUrlStep(stepIndex);
      if (opts?.switchToSteps) setActiveTabState('steps');
      if (stepIndex !== null && opts?.seekToStart !== false) {
        const found = orderedStepsRef.current.find((s) => s.stepIndex === stepIndex);
        if (found) {
          const nextTenth = clampTenth(found.startAtTenth, effectiveEndTenth);
          setCurrentTenth(nextTenth);
          setIsCursorLocked(true);
          setLiveAnnouncement(opts?.announce ?? `已定位第 ${found.displayStepNo} 步，${formatSandboxClock(nextTenth / 10)}`);
        }
      } else if (opts?.announce) {
        setLiveAnnouncement(opts.announce);
      }
    },
    [effectiveEndTenth, setUrlStep, stopRaf],
  );

  const stepBy = useCallback(
    (dir: 'prev' | 'next') => {
      const target = stepNavigationTarget(orderedStepsRef.current, currentTenthRef.current, selectedStepRef.current, dir);
      if (!target) return;
      selectStep(target.stepIndex, { seekToStart: true });
    },
    [selectStep],
  );

  const togglePlay = useCallback(() => {
    if (isStale || !isFeasible || effectiveEndTenth <= 0) return;
    if (playbackRef.current === 'playing') {
      pauseInternal(`已暂停在 ${formatSandboxClock(currentTenthRef.current / 10)}`);
      return;
    }
    managedBridge.emitInteraction({ type: 'preview_play' });
    const startFrom = currentTenthRef.current >= effectiveEndTenth ? 0 : currentTenthRef.current;
    setHoverTenth(null);
    setSelectedStepIndex(null);
    clearUrlStepOnce();
    setCurrentTenth(startFrom);
    setIsCursorLocked(true);
    setPlayback('playing');
    setLiveAnnouncement(`开始播放，${formatSandboxClock(startFrom / 10)}`);
    startPlayLoop(startFrom, rateRef.current);
  }, [isStale, isFeasible, effectiveEndTenth, pauseInternal, clearUrlStepOnce, startPlayLoop, managedBridge]);

  const resetToStart = useCallback(() => {
    seekSec(0, { announce: '已回到开局 0:00' });
  }, [seekSec]);

  const setRate = useCallback(
    (nextRate: SandboxPlaybackRate) => {
      setRateState(nextRate);
      rateRef.current = nextRate;
      if (playbackRef.current === 'playing') {
        playStartPerfRef.current = performance.now();
        playBaseTenthRef.current = currentTenthRef.current;
      }
    },
    [],
  );

  const setActiveTab = useCallback(
    (tab: SandboxReadingTab) => {
      if (playbackRef.current === 'playing') {
        pauseInternal(`已暂停在 ${formatSandboxClock(currentTenthRef.current / 10)}`);
      }
      setHoverTenth(null);
      setActiveTabState(tab);
    },
    [pauseInternal],
  );

  const notifyOpenDuelModal = useCallback(() => {
    if (playbackRef.current === 'playing') {
      pauseInternal(`已暂停在 ${formatSandboxClock(currentTenthRef.current / 10)}`);
    }
    managedBridge.emitInteraction({ type: 'open_duel_modal' });
  }, [pauseInternal, managedBridge]);

  const notifyEnterEdit = useCallback(() => {
    if (playbackRef.current === 'playing') {
      pauseInternal();
    }
    onSaveSnapshot?.(snapshotRef.current);
    managedBridge.emitInteraction({ type: 'enter_edit' });
  }, [pauseInternal, managedBridge, onSaveSnapshot]);

  const displayTenth = hoverTenth !== null && effectivePlayback !== 'playing' && !isCursorLocked ? hoverTenth : currentTenth;
  const displaySec = displayTenth / 10;

  const focusedStep = useMemo(() => {
    if (selectedStepIndex !== null) {
      const exact = orderedSteps.find((s) => s.stepIndex === selectedStepIndex);
      if (exact) return exact;
    }
    return resolveActiveStepAt(orderedSteps, displaySec);
  }, [orderedSteps, selectedStepIndex, displaySec]);

  return {
    plan,
    orderedSteps,
    currentTenth,
    currentSec: currentTenth / 10,
    hoverTenth,
    displayTenth,
    displaySec,
    playback: effectivePlayback,
    rate,
    activeTab,
    selectedStepIndex,
    focusedStep,
    filter,
    autoFollow,
    liveAnnouncement,
    outOfRangeNotice,
    isCursorLocked,
    bridge: managedBridge.bridge,
    seekSec,
    setHoverSec,
    unlockCursor,
    selectStep,
    stepBy,
    togglePlay,
    pause: pauseInternal,
    resetToStart,
    setRate,
    setActiveTab,
    setFilter,
    setAutoFollow,
    announce: setLiveAnnouncement,
    notifyOpenDuelModal,
    notifyEnterEdit,
  };
}
