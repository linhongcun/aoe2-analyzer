import { useCallback, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  Close as DialogClose,
  Content as DialogContent,
  Description as DialogDescription,
  Overlay as DialogOverlay,
  Portal as DialogPortal,
  Root as DialogRoot,
  Title as DialogTitle,
} from '@radix-ui/react-dialog';
import { Icon } from '../../../shared/ui/Icon';
import { PickerPortalHostContext } from '../../../shared/ui/PickerShell';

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
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const [portalContainer, setPortalContainer] = useState<HTMLDivElement | null>(null);
  const nestedOpenCountRef = useRef(0);
  // 本组件由调用方按 open 条件挂载且无 Dialog.Trigger，手动记录打开前焦点以在关闭时回退。
  const prevFocusRef = useRef<HTMLElement | null>(
    typeof document !== 'undefined' && document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null,
  );

  const setDialogNode = useCallback((node: HTMLDivElement | null) => {
    dialogRef.current = node;
    setPortalContainer(node);
  }, []);

  const registerNestedOpen = useCallback(() => {
    nestedOpenCountRef.current += 1;
    return () => {
      nestedOpenCountRef.current = Math.max(0, nestedOpenCountRef.current - 1);
    };
  }, []);

  const portalHost = useMemo(
    () => ({ container: portalContainer, registerNestedOpen }),
    [portalContainer, registerNestedOpen],
  );

  return (
    <DialogRoot open onOpenChange={(nextOpen) => { if (!nextOpen) onClose(); }}>
      <DialogPortal>
        <DialogOverlay className="fm-modal-backdrop" data-testid={backdropTestId}>
          <DialogContent
            ref={setDialogNode}
            className={`fm-modal-dialog ${dialogClassName}`.trim()}
            aria-modal="true"
            data-testid={dialogTestId}
            onOpenAutoFocus={(event) => {
              if (!onMountFocus || !dialogRef.current) return;
              event.preventDefault();
              onMountFocus(dialogRef.current);
            }}
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              const prev = prevFocusRef.current;
              if (prev && prev.isConnected && !dialogRef.current?.contains(prev)) {
                prev.focus({ preventScroll: true });
              }
            }}
            onEscapeKeyDown={(event) => {
              if (nestedOpenCountRef.current > 0) event.preventDefault();
            }}
          >
            <div className="fm-modal-head">
              <div>
                <DialogTitle id={titleId}>{title}</DialogTitle>
                <DialogDescription className="fm-modal-sub">{subtitle}</DialogDescription>
              </div>
              <DialogClose className="fm-modal-close" data-testid={closeTestId} aria-label={closeAriaLabel}>
                <Icon name="x" />
              </DialogClose>
            </div>
            <PickerPortalHostContext.Provider value={portalHost}>
              {children}
              {footer}
            </PickerPortalHostContext.Provider>
          </DialogContent>
        </DialogOverlay>
      </DialogPortal>
    </DialogRoot>
  );
}
