import { useEffect, useRef, type KeyboardEvent, type ReactNode } from 'react';
import { Icon } from '../../../shared/ui/Icon';

interface FormationModalFrameProps {
  readonly backdropTestId: string;
  readonly dialogTestId: string;
  readonly dialogClassName?: string;
  readonly titleId: string;
  readonly title: string;
  readonly subtitle: string;
  readonly closeAriaLabel: string;
  readonly closeTestId?: string;
  readonly onClose: () => void;
  readonly children: ReactNode;
  readonly footer?: ReactNode;
  readonly onMountFocus?: (dialog: HTMLDivElement) => void;
}

const FOCUSABLE_SEL = 'button:not(:disabled), input:not(:disabled), select:not(:disabled), [tabindex]:not([tabindex="-1"])';

export function FormationModalFrame({
  backdropTestId,
  dialogTestId,
  dialogClassName = '',
  titleId,
  title,
  subtitle,
  closeAriaLabel,
  closeTestId,
  onClose,
  children,
  footer,
  onMountFocus,
}: FormationModalFrameProps) {
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!onMountFocus) return;
    const frame = requestAnimationFrame(() => {
      if (dialogRef.current) onMountFocus(dialogRef.current);
    });
    return () => cancelAnimationFrame(frame);
  }, [onMountFocus]);

  useEffect(() => {
    const onDocKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      // issue 2625：内层定制选择器打开时交由内层处理 Escape，不穿透关闭外层弹窗
      if (document.querySelector('.cp-panel')) return;
      event.preventDefault();
      event.stopPropagation();
      onClose();
    };
    document.addEventListener('keydown', onDocKeyDown, true);
    return () => document.removeEventListener('keydown', onDocKeyDown, true);
  }, [onClose]);

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      if (document.querySelector('.cp-panel')) return;
      event.stopPropagation();
      event.preventDefault();
      onClose();
      return;
    }
    if (event.key !== 'Tab' || !dialogRef.current) return;
    if (document.querySelector('.cp-panel')) return;
    const focusables = dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SEL);
    if (!focusables.length) return;
    const first = focusables[0]!;
    const last = focusables[focusables.length - 1]!;
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  };

  return (
    <div className="fm-modal-backdrop" data-testid={backdropTestId} onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div
        ref={dialogRef}
        className={`fm-modal-dialog ${dialogClassName}`.trim()}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        data-testid={dialogTestId}
        onKeyDown={handleKeyDown}
      >
        <div className="fm-modal-head">
          <div>
            <h2 id={titleId}>{title}</h2>
            <p className="fm-modal-sub">{subtitle}</p>
          </div>
          <button type="button" className="fm-modal-close" data-testid={closeTestId} aria-label={closeAriaLabel} onClick={onClose}>
            <Icon name="x" />
          </button>
        </div>
        {children}
        {footer}
      </div>
    </div>
  );
}
