/** 文明页常显加成正文及按需作用依据入口 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type MouseEvent } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { Icon } from '../../../shared/ui/Icon';
import { getSafeSessionStorage } from '../../../shared/utils/chunkRecoveryBrowser';
import { clearBonusDialogRecoveryIntent, peekBonusDialogRecoveryIntent, type ReloadStorageLike } from '../../../domain/chunkRecovery';
import { civBonuses } from '../../../domain/civBonus';
import { civBonusInsights } from '../../../domain/insights';
import type { Civ } from '../../../domain/types';
import type { CivBonusEnt } from '../../../domain/civBonus';
import { CivBonusText } from './civBonusText';
import { CivInlineNotes } from './CivInlineNotes';
import { BonusEvidenceDialog } from './BonusEvidenceDialog';

/**
 * 一次性读取并清理跨版重载前的弹窗恢复意图（Issue 1669）：
 * - 惰性初始化阶段只读检查（兼容 React 18 StrictMode 双调用，不会在首次调用清库导致二次丢状态）；
 * - 挂载提交阶段立即移除存储记录，并恢复原滚动位置；不匹配、过期或损坏记录静默丢弃。
 */
export function useBonusDialogRecovery(
  civ: string,
  list: readonly CivBonusEnt[],
  getStorage: () => ReloadStorageLike | null = getSafeSessionStorage,
): { bonus: CivBonusEnt | null; scrollY: number } {
  const [initial] = useState(() => {
    const validIds = new Set(list.map((b) => b.id));
    const peeked = peekBonusDialogRecoveryIntent(getStorage(), civ, validIds);
    const bonus = peeked.status === 'matched' ? (list.find((b) => b.id === peeked.intent.bonusId) ?? null) : null;
    return {
      hasStoredRecord: peeked.status !== 'empty',
      bonus,
      scrollY: bonus && peeked.status === 'matched' ? peeked.intent.scrollY : 0,
    };
  });

  useEffect(() => {
    if (!initial.hasStoredRecord) return;
    clearBonusDialogRecoveryIntent(getStorage());
    if (initial.bonus && typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
      window.scrollTo(0, initial.scrollY);
    }
  }, [getStorage, initial]);

  return { bonus: initial.bonus, scrollY: initial.scrollY };
}

type TooltipPosition = { left: number; top: number; placement: 'top' | 'bottom' };
type TooltipSource = 'button' | 'tooltip' | 'focus';
type TooltipRegion = { left: number; top: number; right: number; bottom: number };

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);
const pointInRegion = (x: number, y: number, region: TooltipRegion) => x >= region.left && x <= region.right && y >= region.top && y <= region.bottom;

function BonusAction({ b, dialogOpen, onOpen }: { b: CivBonusEnt; dialogOpen: boolean; onOpen: (event: MouseEvent<HTMLButtonElement>) => void }) {
  const tooltipId = `bonus-action-tip-${b.id}`;
  const buttonRef = useRef<HTMLButtonElement>(null);
  const tooltipRef = useRef<HTMLDivElement>(null);
  const closeTimer = useRef<number | null>(null);
  const escapeHoverRegion = useRef<TooltipRegion | null>(null);
  const sources = useRef<Record<TooltipSource, boolean>>({ button: false, tooltip: false, focus: false });
  const [hoverButton, setHoverButton] = useState(false);
  const [hoverTooltip, setHoverTooltip] = useState(false);
  const [focused, setFocused] = useState(false);
  const [graceVisible, setGraceVisible] = useState(false);
  const [suppressed, setSuppressed] = useState(false);
  const [position, setPosition] = useState<TooltipPosition | null>(null);
  const active = hoverButton || hoverTooltip || focused;
  const visible = (active || graceVisible) && !suppressed && !dialogOpen;

  const clearCloseTimer = useCallback(() => {
    if (closeTimer.current !== null && typeof window !== 'undefined') window.clearTimeout(closeTimer.current);
    closeTimer.current = null;
  }, []);

  const cancelClose = useCallback(() => {
    clearCloseTimer();
    setGraceVisible(false);
  }, [clearCloseTimer]);

  const scheduleClose = useCallback(() => {
    if (typeof window === 'undefined') return;
    clearCloseTimer();
    setGraceVisible(true);
    closeTimer.current = window.setTimeout(() => {
      closeTimer.current = null;
      if (!sources.current.button && !sources.current.tooltip && !sources.current.focus) setGraceVisible(false);
    }, 120);
  }, [clearCloseTimer]);

  const updateSource = useCallback(
    (source: TooltipSource, value: boolean) => {
      if (value) cancelClose();
      sources.current[source] = value;
      if (source === 'button') setHoverButton(value);
      if (source === 'tooltip') setHoverTooltip(value);
      if (source === 'focus') setFocused(value);
      if (!value && !sources.current.button && !sources.current.tooltip && !sources.current.focus) {
        if (!escapeHoverRegion.current) setSuppressed(false);
        scheduleClose();
      }
    },
    [cancelClose, scheduleClose],
  );

  const resetForOpen = useCallback(() => {
    cancelClose();
    escapeHoverRegion.current = null;
    sources.current.button = false;
    sources.current.tooltip = false;
    sources.current.focus = false;
    setHoverButton(false);
    setHoverTooltip(false);
    setFocused(false);
    setSuppressed(false);
  }, [cancelClose]);

  const updatePosition = useCallback(() => {
    const button = buttonRef.current;
    const tooltip = tooltipRef.current;
    if (!button || !tooltip || typeof window === 'undefined') return;
    const rect = button.getBoundingClientRect();
    const width = tooltip.offsetWidth;
    const height = tooltip.offsetHeight;
    if (!width || !height) return;
    const margin = 8;
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;
    const maxLeft = Math.max(margin, viewportWidth - width - margin);
    const left = clamp(rect.right - width, margin, maxLeft);
    const topSpace = rect.top;
    const bottomSpace = viewportHeight - rect.bottom;
    const fitsTop = topSpace >= height + margin;
    const fitsBottom = bottomSpace >= height + margin;
    const placement: 'top' | 'bottom' = fitsTop || (!fitsBottom && topSpace >= bottomSpace) ? 'top' : 'bottom';
    const unclampedTop = placement === 'top' ? rect.top - height : rect.bottom;
    const maxTop = Math.max(margin, viewportHeight - height - margin);
    const top = clamp(unclampedTop, margin, maxTop);
    const next = { left, top, placement };
    setPosition((current) => (current && current.left === next.left && current.top === next.top && current.placement === next.placement ? current : next));
  }, []);

  useLayoutEffect(() => {
    if (!visible || typeof window === 'undefined') return;
    updatePosition();
    let frame: number | null = null;
    const schedule = () => {
      if (frame !== null) return;
      frame = window.requestAnimationFrame(() => {
        frame = null;
        updatePosition();
      });
    };
    const tooltip = tooltipRef.current;
    let observer: ResizeObserver | null = null;
    if (tooltip && typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(schedule);
      observer.observe(tooltip);
    }
    window.addEventListener('scroll', schedule, true);
    window.addEventListener('resize', schedule);
    return () => {
      observer?.disconnect();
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
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      event.preventDefault();
      cancelClose();
      const wasTooltip = sources.current.tooltip;
      const tooltipRect = tooltipRef.current?.getBoundingClientRect();
      // 提示卸载后不会再发出 pointerleave；用最后命中区域判断连续悬停是否真正结束。
      escapeHoverRegion.current =
        wasTooltip && tooltipRect ? { left: tooltipRect.left, top: tooltipRect.top, right: tooltipRect.right, bottom: tooltipRect.bottom } : null;
      sources.current.tooltip = false;
      setHoverTooltip(false);
      setSuppressed(sources.current.button || sources.current.focus || wasTooltip);
    };
    document.addEventListener('keydown', closeOnEscape);
    return () => document.removeEventListener('keydown', closeOnEscape);
  }, [cancelClose, visible]);

  useEffect(() => {
    if (!suppressed || !escapeHoverRegion.current || typeof document === 'undefined') return;
    const clearWhenLeft = (event: PointerEvent) => {
      const tooltipRegion = escapeHoverRegion.current;
      if (!tooltipRegion) return;
      const leftWindow = (event.type === 'pointerout' || event.type === 'pointerleave') && event.relatedTarget === null;
      if (!leftWindow) {
        const inTooltip = pointInRegion(event.clientX, event.clientY, tooltipRegion);
        const buttonRect = buttonRef.current?.getBoundingClientRect();
        const inButton = buttonRect ? pointInRegion(event.clientX, event.clientY, buttonRect) : false;
        if (inTooltip || inButton) return;
      }
      escapeHoverRegion.current = null;
      if (!sources.current.button && !sources.current.focus) setSuppressed(false);
    };
    const clearOnCancel = () => {
      escapeHoverRegion.current = null;
      if (!sources.current.button && !sources.current.focus) setSuppressed(false);
    };
    document.addEventListener('pointermove', clearWhenLeft, true);
    document.addEventListener('pointerout', clearWhenLeft, true);
    document.addEventListener('pointerleave', clearWhenLeft, true);
    document.addEventListener('pointercancel', clearOnCancel, true);
    return () => {
      document.removeEventListener('pointermove', clearWhenLeft, true);
      document.removeEventListener('pointerout', clearWhenLeft, true);
      document.removeEventListener('pointerleave', clearWhenLeft, true);
      document.removeEventListener('pointercancel', clearOnCancel, true);
    };
  }, [suppressed]);

  useEffect(
    () => () => {
      clearCloseTimer();
    },
    [clearCloseTimer],
  );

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
        onPointerEnter={(event) => {
          if (event.pointerType !== 'touch') updateSource('button', true);
        }}
        onPointerLeave={(event) => {
          if (event.pointerType !== 'touch') updateSource('button', false);
        }}
        onFocus={() => updateSource('focus', true)}
        onBlur={() => updateSource('focus', false)}
        onClick={(event) => {
          resetForOpen();
          onOpen(event);
        }}
      >
        <Icon name="info" className="brow-action-icon" />
      </button>
      {visible && typeof document !== 'undefined'
        ? createPortal(
            <div
              id={tooltipId}
              ref={tooltipRef}
              className="civ-bonus-action-tip"
              data-placement={position?.placement ?? 'top'}
              role="tooltip"
              style={{
                left: position?.left ?? 0,
                top: position?.top ?? 0,
                visibility: position ? 'visible' : 'hidden',
              }}
              onPointerEnter={(event) => {
                if (event.pointerType !== 'touch') updateSource('tooltip', true);
              }}
              onPointerLeave={(event) => {
                if (event.pointerType !== 'touch') updateSource('tooltip', false);
              }}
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
  const row = (b: CivBonusEnt) => {
    const notes = !b.team && typeof b.idx === 'number' ? civBonusInsights(c.en, b.idx) : [];
    return (
      <li key={b.id} className="brow" data-bonus={b.idx} data-bonus-id={b.id}>
        <div className="brow-content">
          <p className="brow-t">
            <CivBonusText text={b.zh} />
          </p>
          <BonusAction
            b={b}
            dialogOpen={selected !== null}
            onOpen={(event) => {
              setOriginScrollY(window.scrollY);
              setSelected(b);
              event.currentTarget.blur();
            }}
          />
        </div>
        {b.fresh === false && <p className="civ-bonus-warning">游戏说明与游戏数据不一致</p>}
        <CivInlineNotes items={notes} variant="bonus" />
      </li>
    );
  };
  const team = list.filter((b) => b.team);
  return (
    <>
      <ul className="blrows">{list.filter((b) => !b.team).map(row)}</ul>
      {team.length > 0 && (
        <div className="civ-team" data-testid="civ-team">
          <h3 className="civ-bonus-team">团队加成</h3>
          <p className="civ-team-note">团队加成在 1v1 中对本文明常驻生效。</p>
          <ul className="blrows">{team.map(row)}</ul>
          {c.en === 'Georgians' && (
            <p className="community-tool-row ds-row-wrap">
              <Link className="community-tool-entry" to="/building/109#repair-cost">
                查看建筑修复费用
              </Link>
            </p>
          )}
        </div>
      )}
      {selected && (
        <BonusEvidenceDialog
          key={selected.id}
          c={c}
          b={selected}
          open
          originScrollY={originScrollY}
          onClickCapture={(event) => onCaptureLink(event, selected.id, originScrollY)}
          onDismiss={dismiss}
        />
      )}
    </>
  );
}
