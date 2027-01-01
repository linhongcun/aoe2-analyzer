/** 单兵种盈亏平衡面板：快速解析先出估算，再由独立后台 Worker 复核当前战场 2D 相邻档。 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { breakEvenSteps, type BreakEvenResult } from '../../../domain/breakEven';
import { deriveBreakEven2dAnalysis } from '../../../domain/breakEven2d';
import { fighterUsesAssumeHit, groupFight, type Fighter, type GroupOutcome } from '../../../domain/duel';
import { checkSim2dEligibility } from '../../../domain/sim2d/eligibility';
import type { SimContext } from '../../../domain/simulator';
import { Icon } from '../../../shared/ui/Icon';
import { useShareLink } from '../../../shared/ui/useShareLink';
import { useBreakEven2d, useBreakEvenStageScrollFocus } from '../hooks/useBreakEven2d';
import { buildBreakEvenHeroLimit } from '../logic/duelHeroPolicy';
import { breakEvenEntryNote, buildBreakEvenRowViews, buildBreakEvenSnapshot, buildBreakEvenVerdictView, type BreakEvenBattleInput, type BreakEvenSnapshot } from '../logic/breakEven2dView';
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

interface QuickJob { readonly sig: string; readonly snapshot: BreakEvenSnapshot; readonly a: Fighter; readonly b: Fighter }
interface QuickDone { readonly sig: string; readonly snapshot: BreakEvenSnapshot; readonly r: BreakEvenResult; readonly assumeHitSides: readonly string[] }

export function BreakEven(props: BreakEvenProps) {
  const heroLimit = buildBreakEvenHeroLimit(props.sideA, props.sideB);
  const scheduleOpenFocus = useBreakEvenStageScrollFocus({ mode: props.mode, currentNa: props.currentNa, nb: props.nb });
  const onOpen = useCallback((n: number, nb: number) => {
    const safeNb = heroLimit.bMax !== null ? Math.min(heroLimit.bMax, nb) : nb;
    if (heroLimit.aBlocked || (heroLimit.bMax !== null && safeNb > heroLimit.bMax)) return;
    scheduleOpenFocus(n, safeNb);
    props.onOpen(n, safeNb);
  }, [scheduleOpenFocus, props, heroLimit.aBlocked, heroLimit.bMax]);
  if (heroLimit.aBlocked) {
    return (
      <div className="be-entry" data-t="be-hero-blocked">
        <p className="note">A 方不能增兵，无法推算盈亏平衡。</p>
      </div>
    );
  }
  const safeNb = heroLimit.bMax !== null ? Math.min(heroLimit.bMax, props.nb) : props.nb;
  return <BreakEvenPanel key={props.mode} {...props} nb={safeNb} onOpen={onOpen} />;
}

function BreakEvenPanel(props: BreakEvenProps) {
  const { ctx, sideA, sideB, mode, currentNa, nb, battle, auto, onComputed, onOpen } = props;
  const route = useLocation();
  const { env, friendlyFireOnAllies, seed, kite } = battle;
  const currentSnapshot = useMemo(
    () => buildBreakEvenSnapshot({ ctx, sideA, sideB, mode, nb, battle: { env, friendlyFireOnAllies, seed, ...(kite ? { kite } : {}) } }),
    [ctx, sideA, sideB, mode, nb, env, friendlyFireOnAllies, seed, kite],
  );
  const [job, setJob] = useState<QuickJob | null>(() => (auto ? { sig: currentSnapshot.sig, snapshot: currentSnapshot, a: sideA.F, b: sideB.F } : null));
  const [res, setRes] = useState<QuickDone | null>(null);
  const panelHeadingRef = useRef<HTMLHeadingElement>(null), verdictHeadingRef = useRef<HTMLHeadingElement>(null);
  const cancelButtonRef = useRef<HTMLButtonElement>(null), retryButtonRef = useRef<HTMLButtonElement>(null);
  const pendingHeadingFocusRef = useRef(false), pendingCancelFocusRef = useRef(false), taskControlHadFocusRef = useRef(false);
  const prevTaskStatusRef = useRef('idle');
  if (job && job.sig !== currentSnapshot.sig) setJob(null);
  const pending = job?.sig === currentSnapshot.sig;

  useEffect(() => {
    if (!job || job.sig !== currentSnapshot.sig) return;
    const steps = breakEvenSteps(job.a, job.b, job.snapshot.nb, undefined, (a, na, b, c) =>
      job.snapshot.kite ? groupFight(a, na, b, c, { kite: job.snapshot.kite }) : groupFight(a, na, b, c),
    );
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

  const ctrl = useBreakEven2d({ activeSig: res?.sig ?? null, currentSig: currentSnapshot.sig, quick: res?.r ?? null, buildInput: res?.snapshot.buildInput ?? currentSnapshot.buildInput });
  const stale = !!res && res.sig !== currentSnapshot.sig;

  const analysis = useMemo(() => {
    if (!res) return null;
    const quickOutcomes = new Map<number, GroupOutcome>();
    for (const n of ctrl.samples.keys()) {
      const o = res.snapshot.quickOutcomeAt(n);
      if (o) quickOutcomes.set(n, o);
    }
    return deriveBreakEven2dAnalysis({
      quick: res.r, quickOutcomes, tableFallback: ctrl.eligibility.tableFallback, autoEligibleNs: ctrl.eligibility.autoEligibleNs,
      samples: ctrl.samples, errors: ctrl.errors, taskPhase: ctrl.taskPhase, stale, currentNa: mode === 'n' ? currentNa : null,
    });
  }, [res, ctrl.samples, ctrl.errors, ctrl.eligibility, ctrl.taskPhase, stale, mode, currentNa]);

  const rowArgs = useMemo(() => {
    if (!res || !analysis) return null;
    const shared = { quick: res.r, quickOutcomeAt: res.snapshot.quickOutcomeAt, samples: ctrl.samples, errors: ctrl.errors, staticRows: ctrl.eligibility.staticRows, autoEligibleNs: ctrl.eligibility.autoEligibleNs, taskPhase: ctrl.taskPhase };
    return { rows: buildBreakEvenRowViews({ ...shared, rowNs: analysis.pinnedNs }), overflowRows: buildBreakEvenRowViews({ ...shared, rowNs: analysis.overflowNs }) };
  }, [res, analysis, ctrl.samples, ctrl.errors, ctrl.eligibility, ctrl.taskPhase]);

  const { copy: copyLink, copied, status, manualLink } = useShareLink({
    stateKey: JSON.stringify([currentSnapshot.sig, auto, route.pathname, route.search]),
    successMessage: '链接已复制。',
    failureMessage: '自动复制失败，请手动复制下方完整链接。',
  });

  const run = () => { taskControlHadFocusRef.current = false; pendingHeadingFocusRef.current = true; setJob({ sig: currentSnapshot.sig, snapshot: currentSnapshot, a: sideA.F, b: sideB.F }); onComputed(); };
  useEffect(() => { if (res && pendingHeadingFocusRef.current) { pendingHeadingFocusRef.current = false; panelHeadingRef.current?.focus({ preventScroll: true }); } }, [res]);
  useEffect(() => {
    if (pendingCancelFocusRef.current && (ctrl.taskPhase.status === 'probing' || ctrl.taskPhase.status === 'auto-running')) {
      pendingCancelFocusRef.current = false;
      cancelButtonRef.current?.focus({ preventScroll: true });
    }
  }, [ctrl.taskPhase.status]);
  useEffect(() => {
    const track = (ev: FocusEvent) => {
      if (!(ev.target instanceof HTMLElement)) return;
      if (ev.target.closest('#duel-be .bx-task button')) taskControlHadFocusRef.current = true;
      else if (ev.target !== document.body && ev.target !== document.documentElement) taskControlHadFocusRef.current = false;
    };
    document.addEventListener('focusin', track);
    return () => document.removeEventListener('focusin', track);
  }, []);
  useEffect(() => {
    const prev = prevTaskStatusRef.current, cur = ctrl.taskPhase.status;
    prevTaskStatusRef.current = cur;
    if ((prev !== 'auto-running' && prev !== 'probing') || cur === 'auto-running' || cur === 'probing') return;
    const hadFocus = taskControlHadFocusRef.current;
    taskControlHadFocusRef.current = false;
    const active = document.activeElement, root = document.getElementById('duel-be');
    if (!hadFocus || !(active === document.body || active === document.documentElement || (active instanceof HTMLElement && root?.contains(active)))) return;
    if ((cur === 'cancelled' || cur === 'error') && retryButtonRef.current) retryButtonRef.current.focus({ preventScroll: true });
    else verdictHeadingRef.current?.focus({ preventScroll: true });
  }, [ctrl.taskPhase.status]);

  const liveMessage = useMemo(() => {
    if (!res || stale) return '';
    if (status) return status;
    const p = ctrl.taskPhase;
    if (p.status === 'auto-running') return `正在复核临界档，已复核 ${p.completed} / ${p.total} 档`;
    if (p.status === 'probing') return `正在探测，已探测 ${p.completed} / ${p.budget} 档`;
    if (p.status === 'cancelled') return `${p.mode === 'probe' ? '已取消探测' : '已取消复核'}，保留 ${ctrl.samples.size} 档结果`;
    if (p.status === 'limit-runs') return '已达 12 局上限';
    if (p.status === 'limit-timeout') return '已到 15 秒时限';
    if (p.status === 'error') return p.error.errorKind === 'timeout' ? '后台超时，该档未完成' : '后台异常，该档未完成';
    return analysis?.verdict ? (buildBreakEvenVerdictView(analysis, res.r)?.title ?? '') : '';
  }, [res, stale, status, ctrl.taskPhase, ctrl.samples.size, analysis]);

  if (pending) return <p className="note" role="status">正在计算盈亏平衡点…</p>;
  if (!res) {
    return (
      <div className="be-entry" data-t="be-entry">
        <button type="button" className="be-pri" onClick={run}><Icon name="scale" /> 算盈亏平衡</button>
        <small className="note"><NumericText text={breakEvenEntryNote(checkSim2dEligibility(currentSnapshot.buildInput(1)), nb)} /></small>
      </div>
    );
  }
  if (!analysis || !rowArgs) return null;
  return (
    <div className="be-wrap" id="duel-be">
      {stale && (
        <div className="be-stale" role="status" data-t="be-stale">
          <span><Icon name="triangle-alert" />参数已变，请重新计算</span>
          <button type="button" className="be-pri" onClick={run}><Icon name="calculator" /> 重新计算</button>
        </div>
      )}
      <section className={'be-card' + (stale ? ' is-stale' : '')} aria-label="盈亏平衡点">
        <div className="sr-only" role="status" aria-live="polite" aria-atomic="true" data-t="be-live">{liveMessage}</div>
        <BreakEvenHeaderAndVerdicts
          snapshot={res.snapshot} quick={res.r} stale={stale} analysis={analysis} samples={ctrl.samples} taskPhase={ctrl.taskPhase}
          panelHeadingRef={panelHeadingRef} verdictHeadingRef={verdictHeadingRef} cancelButtonRef={cancelButtonRef} retryButtonRef={retryButtonRef}
          onCancel={() => { taskControlHadFocusRef.current = true; ctrl.cancelTask(); }}
          onRetry={() => { taskControlHadFocusRef.current = true; pendingCancelFocusRef.current = true; ctrl.retryTask(); }}
          onStartProbe={() => { if (!analysis.probeDirection) return; taskControlHadFocusRef.current = true; pendingCancelFocusRef.current = true; ctrl.startProbe(analysis.probeDirection); }}
        />
        <BreakEvenRowList
          snapshot={res.snapshot} quick={res.r} stale={stale} analysis={analysis} rows={rowArgs.rows} overflowRows={rowArgs.overflowRows}
          currentNa={mode === 'n' ? currentNa : null} primaryTarget={analysis.primaryTarget} copied={copied} copyStatus={status}
          manualLink={manualLink || null} assumeHitSides={res.assumeHitSides} onOpen={onOpen} onCopy={() => copyLink(location.href)}
        />
      </section>
    </div>
  );
}
