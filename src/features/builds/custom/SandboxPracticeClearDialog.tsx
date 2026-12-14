import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { clearDialogBody, clearDialogCopy, type SandboxPracticeClearKind } from '../../../domain/sandboxPracticeCopy';
import { DEFAULT_FOCUSABLE_SELECTOR, trapFocusTab } from '../../../shared/ui/focusTrap';
import { Icon } from '../../../shared/ui/Icon';
import { setInAppLeaveDialogActive } from '../../../shared/utils/inAppLeaveGuard';
import { PracticeNumericText } from './PracticeNumericText';
import { lockBodyScroll } from '../../../shared/utils/bodyScrollLock';

export function SandboxPracticeClearDialog({
  kind,
  elapsedTenth,
  confirmed,
  total,
  onCancel,
  onConfirm,
}: {
  readonly kind: SandboxPracticeClearKind;
  readonly elapsedTenth: number;
  readonly confirmed: number;
  readonly total: number;
  readonly onCancel: () => void;
  readonly onConfirm: () => void;
}) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const cancelRef = useRef<HTMLButtonElement | null>(null);
  const copy = clearDialogCopy(kind);

  useEffect(() => {
    cancelRef.current?.focus({ preventScroll: true });
    const releaseBodyScrollLock = lockBodyScroll();
    setInAppLeaveDialogActive(true);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopImmediatePropagation();
        onCancel();
        return;
      }
      if (event.key === 'Tab') {
        event.stopImmediatePropagation();
        trapFocusTab(event, dialogRef.current, DEFAULT_FOCUSABLE_SELECTOR);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      releaseBodyScrollLock();
      setInAppLeaveDialogActive(false);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [onCancel]);

  return createPortal(
    <div className="sbx-practice-clear-root" data-practice-clear-dialog="true" data-testid="sbx-practice-clear-dialog">
      <div className="sbx-practice-clear-scrim" aria-hidden="true" onMouseDown={onCancel} />
      <div className="sbx-practice-clear-layer">
        <div ref={dialogRef} className="sbx-practice-clear-dialog" role="dialog" aria-modal="true" aria-labelledby="sbx-practice-clear-title">
          <div className="sbx-practice-clear-icon" aria-hidden="true">
            <Icon name="triangle-alert" />
          </div>
          <h2 id="sbx-practice-clear-title">{copy.title}</h2>
          <p><PracticeNumericText text={clearDialogBody(elapsedTenth, confirmed, total, copy.keepPlan)} /></p>
          <div className="sbx-practice-clear-actions">
            <button ref={cancelRef} type="button" data-testid="sbx-practice-clear-cancel" onClick={onCancel}>
              取消
            </button>
            <button type="button" className="is-danger" data-testid="sbx-practice-clear-confirm" onClick={onConfirm}>
              {copy.confirm}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
