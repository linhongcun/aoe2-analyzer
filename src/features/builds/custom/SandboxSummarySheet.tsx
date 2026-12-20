import { useEffect, useRef, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';
import { Icon } from '../../../shared/ui/Icon';
import { lockBodyScroll } from '../../../shared/utils/bodyScrollLock';

const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';

/** 移动端开局与生产摘要抽屉；关闭后归还触发控件焦点。 */
export function SandboxSummarySheet({ open, onClose, contextLabel, children }: { open: boolean; onClose: () => void; contextLabel?: string; children: ReactNode }) {
  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const restoreRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!open) return;
    restoreRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const releaseBodyScrollLock = lockBodyScroll();
    const frame = requestAnimationFrame(() => closeRef.current?.focus());
    const onWinKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onCloseRef.current();
      }
    };
    window.addEventListener('keydown', onWinKey);
    return () => {
      window.removeEventListener('keydown', onWinKey);
      cancelAnimationFrame(frame);
      releaseBodyScrollLock();
      const restore = restoreRef.current;
      requestAnimationFrame(() => {
        if (!restore?.isConnected) return;
        restore.focus({ preventScroll: true });
        const bar = [...document.querySelectorAll<HTMLElement>('.cbo-mobile-actions')].find((el) => el.getClientRects().length > 0);
        if (!bar || bar.contains(restore)) return;
        const rect = restore.getBoundingClientRect();
        const visibleBottom = bar.getBoundingClientRect().top - 10;
        const visibleTop = (document.querySelector<HTMLElement>('.topbar')?.getBoundingClientRect().bottom ?? 0) + 10;
        if (rect.bottom > visibleBottom) window.scrollBy({ top: rect.bottom - visibleBottom, left: 0, behavior: 'auto' });
        else if (rect.top < visibleTop) window.scrollBy({ top: rect.top - visibleTop, left: 0, behavior: 'auto' });
      });
    };
  }, [open]);

  if (!open) return null;

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
      return;
    }
    if (event.key !== 'Tab') return;
    const panel = panelRef.current;
    if (!panel) return;
    const items = [...panel.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.getClientRects().length > 0);
    if (!items.length) return;
    const first = items[0]!;
    const last = items[items.length - 1]!;
    const active = document.activeElement as HTMLElement | null;
    if (event.shiftKey && (!active || active === first || !panel.contains(active))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && active === last) {
      event.preventDefault();
      first.focus();
    }
  };

  return (
    <div className="cbo-summary-sheet-root" data-testid="cbo-summary-sheet">
      <span aria-hidden="true" className="cbo-summary-sheet-mask" onClick={onClose} />
      <div
        ref={panelRef}
        className="cbo-summary-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="cbo-summary-sheet-title"
        onKeyDown={onKeyDown}
      >
        <div className="cbo-summary-sheet-top">
          <span className="cbo-sheet-handle" aria-hidden="true" />
          <h3 id="cbo-summary-sheet-title">开局与生产</h3>
          {contextLabel && <span className="cbo-sheet-context num nw">{contextLabel}</span>}
          <button ref={closeRef} type="button" className="cbo-sheet-close" aria-label="关闭摘要" onClick={onClose}>
            <Icon name="x" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
