/** 文明页常显加成正文及按需作用依据入口 */
import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState, type MouseEvent } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import type { BonusLevel } from '../../../domain/bonusUsage';
import { clearBonusDialogRecoveryIntent, peekBonusDialogRecoveryIntent, type ReloadStorageLike } from '../../../domain/chunkRecovery';
import { civBonuses, type CivBonusEnt } from '../../../domain/civBonus';
import { civBonusInsights } from '../../../domain/insights';
import type { Civ } from '../../../domain/types';
import { Icon } from '../../../shared/ui/Icon';
import { getSafeSessionStorage, handleDynamicImportError } from '../../../shared/utils/chunkRecoveryBrowser';
import { useClaimRouteScroll, useRouteScrollContext } from '../../../shared/utils/routeScrollOwner';
import { BonusEvidenceDialog } from './BonusEvidenceDialog';
import { CivBonusText } from './civBonusText';
import { CivInlineNotes } from './CivInlineNotes';
import { civBonusIcon } from '../logic/civBonusIcon';

type BonusUsageModule = typeof import('../../../domain/bonusUsage');
let cachedBonusUsage: BonusUsageModule | null = null;
let bonusUsagePromise: Promise<BonusUsageModule> | null = null;

function loadBonusUsageModule(): Promise<BonusUsageModule> {
  if (cachedBonusUsage) return Promise.resolve(cachedBonusUsage);
  bonusUsagePromise ??= import('../../../domain/bonusUsage')
    .then((mod) => (cachedBonusUsage = mod))
    .catch((error: unknown) => {
      bonusUsagePromise = null;
      throw error;
    });
  return bonusUsagePromise;
}

const LEVEL_CLASS: Record<BonusLevel, string> = { all: 'ok', part: 'part', none: 'txt' };

function useCivBonusLevels(civEn: string, list: readonly CivBonusEnt[]) {
  const [state, setState] = useState<{ status: 'pending' | 'ready' | 'error'; mod: BonusUsageModule | null }>(() => ({
    status: cachedBonusUsage ? 'ready' : 'pending',
    mod: cachedBonusUsage,
  }));
  const [attempt, setAttempt] = useState(0);
  const generation = useRef(0);

  useEffect(() => {
    if (cachedBonusUsage) return;
    let active = true;
    const ticket = ++generation.current;
    void loadBonusUsageModule().then(
      (mod) => { if (active && generation.current === ticket) setState({ status: 'ready', mod }); },
      (error: unknown) => {
        handleDynamicImportError(error, () => { if (active && generation.current === ticket) setState({ status: 'error', mod: null }); }, {
          manual: attempt > 0,
          shouldProceed: () => active && generation.current === ticket,
        });
      },
    );
    return () => { active = false; };
  }, [attempt, civEn]);

  const retry = useCallback(() => {
    generation.current += 1;
    setState({ status: 'pending', mod: null });
    setAttempt((n) => n + 1);
  }, []);

  const mod = cachedBonusUsage ?? state.mod;
  const levels = mod ? new Map(list.map((b) => { const lv = mod.bonusLevel(b); return [b.id, { level: lv, label: mod.LEVEL_ZH[lv] }] as const; })) : null;
  return { status: mod ? 'ready' : state.status, levels, retry };
}

/** 一次性读取并清理跨版重载前的弹窗恢复意图。 */
export function useBonusDialogRecovery(
  civ: string,
  list: readonly CivBonusEnt[],
  getStorage: () => ReloadStorageLike | null = getSafeSessionStorage,
): { bonus: CivBonusEnt | null; scrollY: number } {
  const [initial] = useState(() => {
    const peeked = peekBonusDialogRecoveryIntent(getStorage(), civ, new Set(list.map((b) => b.id)));
    const bonus = peeked.status === 'matched' ? (list.find((b) => b.id === peeked.intent.bonusId) ?? null) : null;
    return { hasStoredRecord: peeked.status !== 'empty', bonus, scrollY: bonus && peeked.status === 'matched' ? peeked.intent.scrollY : 0 };
  });
  useClaimRouteScroll(Boolean(initial.bonus), 'bonus-dialog-recovery');
  const { transitionSeq, completeOwnerScroll } = useRouteScrollContext();

  useEffect(() => {
    if (!initial.hasStoredRecord) return;
    clearBonusDialogRecoveryIntent(getStorage());
    if (initial.bonus && typeof window !== 'undefined' && typeof window.scrollTo === 'function') window.scrollTo(0, initial.scrollY);
    if (initial.bonus) completeOwnerScroll('bonus-dialog-recovery', transitionSeq);
  }, [completeOwnerScroll, getStorage, initial, transitionSeq]);

  return { bonus: initial.bonus, scrollY: initial.scrollY };
}

type TooltipPosition = { left: number; top: number; placement: 'top' | 'bottom' };
type TooltipSource = 'button' | 'tooltip' | 'focus';
const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);

function BonusAction({ b, dialogOpen, onOpen }: { b: CivBonusEnt; dialogOpen: boolean; onOpen: (event: MouseEvent<HTMLButtonElement>) => void }) {
  const tooltipId = `bonus-action-tip-${b.id}`;
  const buttonRef = useRef<HTMLButtonElement>(null);
  const tooltipRef = useRef<HTMLDivElement>(null);
  const closeTimer = useRef<number | null>(null);
  const sources = useRef<Record<TooltipSource, boolean>>({ button: false, tooltip: false, focus: false });
  const [active, setActive] = useState(false);
  const [graceVisible, setGraceVisible] = useState(false);
  const [suppressed, setSuppressed] = useState(false);
  const [position, setPosition] = useState<TooltipPosition | null>(null);
  const visible = (active || graceVisible) && !suppressed && !dialogOpen;

  const clearTimer = useCallback(() => {
    if (closeTimer.current !== null && typeof window !== 'undefined') window.clearTimeout(closeTimer.current);
    closeTimer.current = null;
  }, []);

  const updateSource = useCallback((source: TooltipSource, value: boolean) => {
    sources.current[source] = value;
    const any = sources.current.button || sources.current.tooltip || sources.current.focus;
    setActive(any);
    if (value) {
      clearTimer();
      setGraceVisible(false);
    } else if (!any) {
      setSuppressed(false);
      if (typeof window !== 'undefined') {
        clearTimer();
        setGraceVisible(true);
        closeTimer.current = window.setTimeout(() => {
          closeTimer.current = null;
          if (!sources.current.button && !sources.current.tooltip && !sources.current.focus) setGraceVisible(false);
        }, 120);
      }
    }
  }, [clearTimer]);

  const updatePosition = useCallback(() => {
    const btn = buttonRef.current;
    const tip = tooltipRef.current;
    if (!btn || !tip || typeof window === 'undefined' || !tip.offsetWidth || !tip.offsetHeight) return;
    const rect = btn.getBoundingClientRect();
    const m = 8;
    const left = clamp(rect.right - tip.offsetWidth, m, Math.max(m, window.innerWidth - tip.offsetWidth - m));
    const fitsTop = rect.top >= tip.offsetHeight + m;
    const fitsBottom = window.innerHeight - rect.bottom >= tip.offsetHeight + m;
    const placement: 'top' | 'bottom' = fitsTop || (!fitsBottom && rect.top >= window.innerHeight - rect.bottom) ? 'top' : 'bottom';
    const top = clamp(placement === 'top' ? rect.top - tip.offsetHeight : rect.bottom, m, Math.max(m, window.innerHeight - tip.offsetHeight - m));
    setPosition((cur) => (cur && cur.left === left && cur.top === top && cur.placement === placement ? cur : { left, top, placement }));
  }, []);

  useLayoutEffect(() => {
    if (!visible || typeof window === 'undefined') return;
    updatePosition();
    let frame: number | null = null;
    const schedule = () => {
      if (frame !== null) return;
      frame = window.requestAnimationFrame(() => { frame = null; updatePosition(); });
    };
    const ro = tooltipRef.current && typeof ResizeObserver !== 'undefined' ? new ResizeObserver(schedule) : null;
    if (ro && tooltipRef.current) ro.observe(tooltipRef.current);
    window.addEventListener('scroll', schedule, true);
    window.addEventListener('resize', schedule);
    return () => {
      ro?.disconnect();
      window.removeEventListener('scroll', schedule, true);
      window.removeEventListener('resize', schedule);
      if (frame !== null) window.cancelAnimationFrame(frame);
    };
  }, [updatePosition, visible]);

  useEffect(() => {
    if (!dialogOpen && buttonRef.current === document.activeElement) updateSource('focus', true);
  }, [dialogOpen, updateSource]);

  useEffect(() => {
    if (!visible || typeof document === 'undefined') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      e.preventDefault();
      clearTimer();
      setGraceVisible(false);
      sources.current.tooltip = false;
      setSuppressed(true);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [clearTimer, visible]);

  useEffect(() => () => clearTimer(), [clearTimer]);

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className="brow-action ds-center"
        data-bonus-action={b.id}
        aria-haspopup="dialog"
        aria-label={`作用与依据：${b.zh}`}
        aria-describedby={visible ? tooltipId : undefined}
        onPointerEnter={(e) => { if (e.pointerType !== 'touch') updateSource('button', true); }}
        onPointerLeave={(e) => { if (e.pointerType !== 'touch') updateSource('button', false); }}
        onFocus={() => updateSource('focus', true)}
        onBlur={() => updateSource('focus', false)}
        onClick={(e) => {
          clearTimer();
          sources.current = { button: false, tooltip: false, focus: false };
          setActive(false);
          setGraceVisible(false);
          setSuppressed(false);
          onOpen(e);
        }}
      >
        <Icon name="info" className="ic brow-action-icon" />
      </button>
      {visible && typeof document !== 'undefined'
        ? createPortal(
            <div
              id={tooltipId}
              ref={tooltipRef}
              className="civ-bonus-action-tip"
              data-placement={position?.placement ?? 'top'}
              role="tooltip"
              style={{ left: position?.left ?? 0, top: position?.top ?? 0, visibility: position ? 'visible' : 'hidden' }}
              onPointerEnter={(e) => { if (e.pointerType !== 'touch') updateSource('tooltip', true); }}
              onPointerLeave={(e) => { if (e.pointerType !== 'touch') updateSource('tooltip', false); }}
            >
              <span className="civ-bonus-action-tip-bubble">查看作用与依据</span>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}

export function BonusRows({
  c,
  onCaptureLink = () => undefined,
}: {
  c: Civ;
  onCaptureLink?: (event: MouseEvent<HTMLElement>, bonusId: string, scrollY: number) => (() => void) | undefined;
}) {
  const list = civBonuses(c);
  const recovered = useBonusDialogRecovery(c.en, list);
  const [selected, setSelected] = useState<CivBonusEnt | null>(recovered.bonus);
  const [originScrollY, setOriginScrollY] = useState(recovered.scrollY);
  const dismiss = useCallback(() => setSelected(null), []);
  const levelState = useCivBonusLevels(c.en, list);

  const levelInfo = (b: CivBonusEnt) => {
    const info = levelState.levels?.get(b.id);
    return info ? (
      <span className={`brow-level ${LEVEL_CLASS[info.level]}`} data-bonus-level={info.level}>{info.label}</span>
    ) : (
      <span className="brow-level txt" data-bonus-level={levelState.status === 'error' ? 'unavailable' : 'pending'}>
        {levelState.status === 'error' ? '计入状态暂不可用' : '读取中…'}
      </span>
    );
  };
  const meta = (b: CivBonusEnt) => (
    <div className="brow-meta">
      {b.cats.map((cat, i) => (
        <Fragment key={cat}>
          {i > 0 && <span className="brow-sep" aria-hidden="true">·</span>}
          <span className="brow-cat">{cat}</span>
        </Fragment>
      ))}
      <span className="brow-state">
        <span className="brow-sep" aria-hidden="true">·</span>
        {levelInfo(b)}
        <BonusAction b={b} dialogOpen={selected !== null} onOpen={(e) => { setOriginScrollY(window.scrollY); setSelected(b); e.currentTarget.blur(); }} />
      </span>
    </div>
  );
  const row = (b: CivBonusEnt) => {
    const notes = !b.team && typeof b.idx === 'number' ? civBonusInsights(c.en, b.idx) : [];
    return (
      <li key={b.id} className={b.team ? 'brow is-team' : 'brow'} data-bonus={b.idx} data-bonus-id={b.id}>
        {b.team ? (
          <div className="brow-main">
            <p className="brow-t"><CivBonusText text={b.zh} emphasis /></p>
            {meta(b)}
          </div>
        ) : (
          <div className="brow-body">
            <span className="brow-icon"><Icon name={civBonusIcon(b)} className="ic brow-icon-ic" /></span>
            <div className="brow-main">
              <p className="brow-t"><CivBonusText text={b.zh} emphasis /></p>
              {meta(b)}
            </div>
          </div>
        )}
        {b.fresh === false && <p className="civ-bonus-warning">游戏说明与游戏数据不一致</p>}
        <CivInlineNotes items={notes} variant="bonus" />
      </li>
    );
  };
  const team = list.filter((b) => b.team);
  return (
    <>
      {levelState.status === 'error' && (
        <div className="civ-bonus-level-error" role="alert" data-testid="civ-bonus-level-error">
          <p>暂时无法读取计入状态。</p>
          <button type="button" onClick={() => { document.getElementById('civ-bonus-title')?.focus({ preventScroll: true }); levelState.retry(); }}>
            重试读取
          </button>
        </div>
      )}
      <ul className="blrows">{list.filter((b) => !b.team).map(row)}</ul>
      {team.length > 0 && (
        <div className="civ-team" data-testid="civ-team">
          <span className="civ-team-icon"><Icon name="users" className="ic civ-team-icon-ic" /></span>
          <div className="civ-team-main">
            <p className="civ-team-note">团队加成 · <span className="nw">1v1</span> 中对本文明常驻生效</p>
            <ul className="civ-team-list">{team.map(row)}</ul>
            {c.en === 'Georgians' && (
              <p className="community-tool-row ds-row-wrap">
                <Link className="community-tool-entry" to="/building/109?civ=Georgians#repair-cost">查看建筑修复费用</Link>
              </p>
            )}
          </div>
        </div>
      )}
      {selected && (
        <BonusEvidenceDialog
          key={selected.id}
          c={c}
          b={selected}
          open
          originScrollY={originScrollY}
          onClickCapture={(e) => onCaptureLink(e, selected.id, originScrollY)}
          onDismiss={dismiss}
        />
      )}
    </>
  );
}
