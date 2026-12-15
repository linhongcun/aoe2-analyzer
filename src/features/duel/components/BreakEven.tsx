/** 单兵种盈亏平衡面板：快速解析先出估算，再由独立后台 Worker 复核当前战场 2D 相邻档。 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { breakEvenSteps, type BreakEvenResult } from '../../../domain/breakEven';
import { deriveBreakEven2dAnalysis } from '../../../domain/breakEven2d';
import type { GroupOutcome } from '../../../domain/duel';
import { fighterUsesAssumeHit, groupFight, type Fighter } from '../../../domain/duel';
import { checkSim2dEligibility } from '../../../domain/sim2d/eligibility';
import type { SimContext } from '../../../domain/simulator';
import { Icon } from '../../../shared/ui/Icon';
import { useShareLink } from '../../../shared/ui/useShareLink';
import { useBreakEven2d, useBreakEvenStageScrollFocus } from '../hooks/useBreakEven2d';
import {
  breakEvenEntryNote,
  buildBreakEvenRowViews,
  buildBreakEvenSnapshot,
  buildBreakEvenVerdictView,
  type BreakEvenBattleInput,
  type BreakEvenSnapshot,
} from '../logic/breakEven2dView';
import type { Resolved } from '../logic/duelSide';
import { BreakEvenHeaderAndVerdicts } from './BreakEvenHeaderAndVerdicts';
import { BreakEvenRowList } from './BreakEvenRowList';
import { NumericText } from './NumericText';
import '../break-even.css';

export interface BreakEvenProps {
  readonly ctx: SimContext;
  readonly sideA: Resolved;
  readonly sideB: Resolved;
  readonly mode: '1' | 'n';
  readonly currentNa: number | null;
  readonly nb: number;
  readonly battle: BreakEvenBattleInput;
  readonly auto: boolean;
  readonly onComputed: () => void;
  readonly onOpen: (na: number, nb: number) => void;
}

interface QuickJob {
  readonly sig: string;
  readonly snapshot: BreakEvenSnapshot;
  readonly a: Fighter;
  readonly b: Fighter;
}

interface QuickDone {
  readonly sig: string;
  readonly snapshot: BreakEvenSnapshot;
  readonly r: BreakEvenResult;
  readonly assumeHitSides: readonly string[];
}

function useCurrentSnapshot(props: BreakEvenProps): BreakEvenSnapshot {
  const { ctx, sideA, sideB, mode, nb, battle } = props;
  const { env, friendlyFireOnAllies, seed, kite } = battle;
  return useMemo(
    () => buildBreakEvenSnapshot({ ctx, sideA, sideB, mode, nb, battle: { env, friendlyFireOnAllies, seed, ...(kite ? { kite } : {}) } }),
    [ctx, sideA, sideB, mode, nb, env, friendlyFireOnAllies, seed, kite],
  );
}

export function BreakEven(props: BreakEvenProps) {
  const scheduleOpenFocus = useBreakEvenStageScrollFocus({ mode: props.mode, currentNa: props.currentNa, nb: props.nb });
  const onOpen = useCallback(
    (n: number, nb: number) => {
      scheduleOpenFocus(n, nb);
      props.onOpen(n, nb);
    },
    [scheduleOpenFocus, props],
  );
  return (
    <BreakEvenPanel
      key={props.mode}
      ctx={props.ctx}
      sideA={props.sideA}
      sideB={props.sideB}
      mode={props.mode}
      currentNa={props.currentNa}
      nb={props.nb}
      battle={props.battle}
      auto={props.auto}
      onComputed={props.onComputed}
      onOpen={onOpen}
    />
  );
}

function quickFight(job: QuickJob, a: Fighter, na: number, b: Fighter, nb: number) {
  return job.snapshot.kite ? groupFight(a, na, b, nb, { kite: job.snapshot.kite }) : groupFight(a, na, b, nb);
}

function BreakEvenPanel(props: BreakEvenProps) {
  const { sideA, sideB, mode, currentNa, nb, auto, onComputed, onOpen } = props;
  const route = useLocation();
  const currentSnapshot = useCurrentSnapshot(props);
  const [job, setJob] = useState<QuickJob | null>(() => (auto ? { sig: currentSnapshot.sig, snapshot: currentSnapshot, a: sideA.F, b: sideB.F } : null));
  const [res, setRes] = useState<QuickDone | null>(null);
  const panelHeadingRef = useRef<HTMLHeadingElement>(null);
  const verdictHeadingRef = useRef<HTMLHeadingElement>(null);
  const cancelButtonRef = useRef<HTMLButtonElement>(null);
  const retryButtonRef = useRef<HTMLButtonElement>(null);
  const pendingHeadingFocusRef = useRef(false);
  const pendingCancelFocusRef = useRef(false);
  const prevTaskStatusRef = useRef('idle');
  const taskControlHadFocusRef = useRef(false);
  if (job && job.sig !== currentSnapshot.sig) setJob(null);
  const pending = job?.sig === currentSnapshot.sig;

  useEffect(() => {
    if (!job || job.sig !== currentSnapshot.sig) return;
    const steps = breakEvenSteps(job.a, job.b, job.snapshot.nb, undefined, (a, na, b, count) => quickFight(job, a, na, b, count));
    let timer: ReturnType<typeof setTimeout>;
    const batch = () => {
      const until = performance.now() + 8;
      do {
        const step = steps.next();
        if (step.done) {
          const assumeHitSides = [
            ...(fighterUsesAssumeHit(job.a) ? [`A 方${job.snapshot.aSide.civZh} ${job.snapshot.aSide.unitZh}`] : []),
            ...(fighterUsesAssumeHit(job.b) ? [`B 方${job.snapshot.bSide.civZh} ${job.snapshot.bSide.unitZh}`] : []),
          ];
          setRes({ sig: job.sig, snapshot: job.snapshot, r: step.value, assumeHitSides });
          setJob(null);
          return;
        }
      } while (performance.now() < until);
      timer = setTimeout(batch, 0);
    };
    timer = setTimeout(batch, 0);
    return () => clearTimeout(timer);
  }, [job, currentSnapshot.sig]);

  const activeSig = res?.sig ?? null;
  const ctrl = useBreakEven2d({
    activeSig,
    currentSig: currentSnapshot.sig,
    quick: res?.r ?? null,
    buildInput: res?.snapshot.buildInput ?? currentSnapshot.buildInput,
  });
  const stale = !!res && res.sig !== currentSnapshot.sig;

  const analysis = useMemo(() => {
    if (!res) return null;
    const quickOutcomes = new Map<number, GroupOutcome>();
    for (const n of ctrl.samples.keys()) {
      const outcome = res.snapshot.quickOutcomeAt(n);
      if (outcome) quickOutcomes.set(n, outcome);
    }
    return deriveBreakEven2dAnalysis({
      quick: res.r,
      quickOutcomes,
      tableFallback: ctrl.eligibility.tableFallback,
      autoEligibleNs: ctrl.eligibility.autoEligibleNs,
      samples: ctrl.samples,
      errors: ctrl.errors,
      taskPhase: ctrl.taskPhase,
      stale,
      currentNa: mode === 'n' ? currentNa : null,
    });
  }, [res, ctrl.samples, ctrl.errors, ctrl.eligibility, ctrl.taskPhase, stale, mode, currentNa]);

  const rowArgs = useMemo(() => {
    if (!res || !analysis) return null;
    const shared = {
      quick: res.r,
      quickOutcomeAt: res.snapshot.quickOutcomeAt,
      samples: ctrl.samples,
      errors: ctrl.errors,
      staticRows: ctrl.eligibility.staticRows,
      autoEligibleNs: ctrl.eligibility.autoEligibleNs,
      taskPhase: ctrl.taskPhase,
    };
    return {
      rows: buildBreakEvenRowViews({ ...shared, rowNs: analysis.pinnedNs }),
      overflowRows: buildBreakEvenRowViews({ ...shared, rowNs: analysis.overflowNs }),
    };
  }, [res, analysis, ctrl.samples, ctrl.errors, ctrl.eligibility, ctrl.taskPhase]);

  const shareStateKey = JSON.stringify([currentSnapshot.sig, auto, route.pathname, route.search]);
  const {
    copy: copyLink,
    copied,
    status,
    manualLink,
  } = useShareLink({
    stateKey: shareStateKey,
    successMessage: '链接已复制。',
    failureMessage: '自动复制失败，请手动复制下方完整链接。',
  });

  const run = () => {
    taskControlHadFocusRef.current = false;
    pendingHeadingFocusRef.current = true;
    setJob({ sig: currentSnapshot.sig, snapshot: currentSnapshot, a: sideA.F, b: sideB.F });
    onComputed();
  };
  const copy = () => copyLink(location.href);

  useEffect(() => {
    if (!res || !pendingHeadingFocusRef.current) return;
    pendingHeadingFocusRef.current = false;
    panelHeadingRef.current?.focus({ preventScroll: true });
  }, [res]);

  useEffect(() => {
    if (!pendingCancelFocusRef.current) return;
    if (ctrl.taskPhase.status !== 'probing' && ctrl.taskPhase.status !== 'auto-running') return;
    pendingCancelFocusRef.current = false;
    cancelButtonRef.current?.focus({ preventScroll: true });
  }, [ctrl.taskPhase.status]);

  useEffect(() => {
    const track = (event: FocusEvent) => {
      const target = event.target;
      if (!(target instanceof HTMLElement)) return;
      if (target.closest('#duel-be .bx-task button')) taskControlHadFocusRef.current = true;
      else if (target !== document.body && target !== document.documentElement) taskControlHadFocusRef.current = false;
    };
    document.addEventListener('focusin', track);
    return () => document.removeEventListener('focusin', track);
  }, []);

  useEffect(() => {
    const prev = prevTaskStatusRef.current;
    const cur = ctrl.taskPhase.status;
    prevTaskStatusRef.current = cur;
    const wasRunning = prev === 'auto-running' || prev === 'probing';
    const nowRunning = cur === 'auto-running' || cur === 'probing';
    if (!wasRunning || nowRunning) return;
    const hadTaskControlFocus = taskControlHadFocusRef.current;
    taskControlHadFocusRef.current = false;
    if (!hadTaskControlFocus) return;
    const active = document.activeElement;
    const root = document.getElementById('duel-be');
    const focusAllowed = active === document.body || active === document.documentElement || (active instanceof HTMLElement && root?.contains(active));
    if (!focusAllowed) return;
    if ((cur === 'cancelled' || cur === 'error') && retryButtonRef.current) retryButtonRef.current.focus({ preventScroll: true });
    else verdictHeadingRef.current?.focus({ preventScroll: true });
  }, [ctrl.taskPhase.status]);

  const startProbe = () => {
    if (!analysis?.probeDirection) return;
    taskControlHadFocusRef.current = true;
    pendingCancelFocusRef.current = true;
    ctrl.startProbe(analysis.probeDirection);
  };
  const cancelTask = () => {
    taskControlHadFocusRef.current = true;
    ctrl.cancelTask();
  };
  const retryTask = () => {
    taskControlHadFocusRef.current = true;
    pendingCancelFocusRef.current = true;
    ctrl.retryTask();
  };

  const liveMessage = useMemo(() => {
    if (!res || stale) return '';
    if (status) return status;
    const phase = ctrl.taskPhase;
    if (phase.status === 'auto-running') return `正在复核临界档，已复核 ${phase.completed} / ${phase.total} 档`;
    if (phase.status === 'probing') return `正在探测，已探测 ${phase.completed} / ${phase.budget} 档`;
    if (phase.status === 'cancelled') return `${phase.mode === 'probe' ? '已取消探测' : '已取消复核'}，保留 ${ctrl.samples.size} 档结果`;
    if (phase.status === 'limit-runs') return '已达 12 局上限';
    if (phase.status === 'limit-timeout') return '已到 15 秒时限';
    if (phase.status === 'error') return phase.error.errorKind === 'timeout' ? '后台超时，该档未完成' : '后台异常，该档未完成';
    if (analysis?.verdict) return buildBreakEvenVerdictView(analysis, res.r)?.title ?? '';
    return '';
  }, [res, stale, status, ctrl.taskPhase, ctrl.samples.size, analysis]);

  if (pending)
    return (
      <p className="note" role="status">
        正在计算盈亏平衡点…
      </p>
    );
  if (!res) {
    const tableFallback = checkSim2dEligibility(currentSnapshot.buildInput(1));
    return (
      <div className="be-entry" data-t="be-entry">
        <button type="button" className="be-pri" onClick={run}>
          <Icon name="scale" /> 算盈亏平衡
        </button>
        <small className="note">
          <NumericText text={breakEvenEntryNote(tableFallback, nb)} />
        </small>
      </div>
    );
  }
  if (!analysis || !rowArgs) return null;
  const displaySnapshot = res.snapshot;
  return (
    <div className="be-wrap" id="duel-be">
      {stale && (
        <div className="be-stale" role="status" data-t="be-stale">
          <span>
            <Icon name="triangle-alert" />
            参数已变，请重新计算
          </span>
          <button type="button" className="be-pri" onClick={run}>
            <Icon name="calculator" /> 重新计算
          </button>
        </div>
      )}
      <section className={'be-card' + (stale ? ' is-stale' : '')} aria-label="盈亏平衡点">
        <div className="sr-only" role="status" aria-live="polite" aria-atomic="true" data-t="be-live">
          {liveMessage}
        </div>
        <BreakEvenHeaderAndVerdicts
          snapshot={displaySnapshot}
          quick={res.r}
          stale={stale}
          analysis={analysis}
          samples={ctrl.samples}
          taskPhase={ctrl.taskPhase}
          panelHeadingRef={panelHeadingRef}
          verdictHeadingRef={verdictHeadingRef}
          cancelButtonRef={cancelButtonRef}
          retryButtonRef={retryButtonRef}
          onCancel={cancelTask}
          onRetry={retryTask}
          onStartProbe={startProbe}
        />
        <BreakEvenRowList
          snapshot={displaySnapshot}
          quick={res.r}
          stale={stale}
          analysis={analysis}
          rows={rowArgs.rows}
          overflowRows={rowArgs.overflowRows}
          currentNa={mode === 'n' ? currentNa : null}
          primaryTarget={analysis.primaryTarget}
          copied={copied}
          copyStatus={status}
          manualLink={manualLink || null}
          assumeHitSides={res.assumeHitSides}
          onOpen={onOpen}
          onCopy={copy}
        />
      </section>
    </div>
  );
}
