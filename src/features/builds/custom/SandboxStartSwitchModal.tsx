/**
 * 游牧切换、专图冲突转通用或跨档重置时的显式确认弹窗：
 * 初焦关闭钮，Tab/Shift+Tab 循环，Esc 与点遮罩取消并完整保留原态、滚位与焦点。
 */
import { useEffect, useRef } from 'react';
import { DEFAULT_FOCUSABLE_SELECTOR, trapFocusTab } from '../../../shared/ui/focusTrap';
import { Icon } from '../../../shared/ui/Icon';
import type { PendingStartSwitch } from './useSandboxStartFlow';
import { lockBodyScroll } from '../../../shared/utils/bodyScrollLock';

export function SandboxStartSwitchModal({
  pending,
  onConfirm,
  onCancel,
}: {
  readonly pending: PendingStartSwitch | null;
  readonly onConfirm: () => void;
  readonly onCancel: () => void;
}) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const closeRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!pending) return;
    closeRef.current?.focus({ preventScroll: true });
    const releaseBodyScrollLock = lockBodyScroll();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCancel();
        return;
      }
      if (e.key === 'Tab') trapFocusTab(e, dialogRef.current, DEFAULT_FOCUSABLE_SELECTOR);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      releaseBodyScrollLock();
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [pending, onCancel]);

  if (!pending) return null;

  return (
    <div className="cbo-switch-modal-root" data-testid="cbo-start-switch-modal">
      <div
        className="cbo-switch-modal-scrim"
        data-testid="cbo-start-switch-scrim"
        onMouseDown={(e) => {
          if (e.target === e.currentTarget) onCancel();
        }}
      />
      <div
        ref={dialogRef}
        className="cbo-switch-modal ds-surface"
        role="dialog"
        aria-modal="true"
        aria-labelledby="cbo-switch-modal-title"
      >
        <header className="cbo-switch-modal-head">
          <h3 id="cbo-switch-modal-title">{pending.titleZh}</h3>
          <button
            ref={closeRef}
            type="button"
            className="cbo-switch-modal-close"
            aria-label="关闭确认弹窗"
            onClick={onCancel}
          >
            <Icon name="x" />
          </button>
        </header>
        <div className="cbo-switch-modal-body">
          <p className="cbo-switch-modal-main">{pending.targetLineZh}</p>
          <p className="cbo-switch-modal-keep">{pending.keepNoteZh}</p>
          {pending.replacedDetailsZh.length > 0 && (
            <ul className="cbo-switch-modal-list">
              {pending.replacedDetailsZh.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          )}
        </div>
        <footer className="cbo-switch-modal-foot">
          <button type="button" className="cbo-switch-btn is-cancel" data-testid="cbo-start-switch-cancel" onClick={onCancel}>
            取消
          </button>
          <button type="button" className="cbo-switch-btn is-confirm" data-testid="cbo-start-switch-confirm" onClick={onConfirm}>
            {pending.confirmLabelZh}
          </button>
        </footer>
      </div>
    </div>
  );
}
