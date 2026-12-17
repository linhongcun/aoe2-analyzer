import { useEffect, useRef, type KeyboardEvent, type RefObject } from 'react';
import type { FormalLineupOption, FormationCatalog } from '../../../domain/civFormations';
import { UnitIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import type { FormationAge } from '../logic/useFormationsOrigin';

const AGE_FULL: Record<FormationAge, string> = { 2: '封建时代', 3: '城堡时代', 4: '帝王时代' };

interface FormationLineupModalProps {
  readonly open: boolean;
  readonly civZh: string;
  readonly age: FormationAge;
  readonly tierLabel?: string | null;
  readonly options: readonly FormalLineupOption[];
  readonly catalog: FormationCatalog;
  readonly triggerRef: RefObject<HTMLButtonElement>;
  readonly onClose: () => void;
  readonly onSelect: (option: FormalLineupOption) => void;
}

function LineupModalInner({
  civZh,
  age,
  tierLabel,
  options,
  catalog,
  triggerRef,
  onClose,
  onSelect,
}: Omit<FormationLineupModalProps, 'open'>) {
  const dialogRef = useRef<HTMLDivElement>(null);

  const closeAndRestoreFocus = () => {
    onClose();
    requestAnimationFrame(() => {
      triggerRef.current?.focus({ preventScroll: true });
    });
  };

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const dialog = dialogRef.current;
      if (!dialog) return;
      const activeBtn = dialog.querySelector<HTMLButtonElement>('.fm-alt-option[aria-pressed="true"]');
      const firstBtn = dialog.querySelector<HTMLButtonElement>('.fm-alt-option');
      (activeBtn ?? firstBtn)?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    const onDocKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      onClose();
      requestAnimationFrame(() => {
        triggerRef.current?.focus({ preventScroll: true });
      });
    };
    document.addEventListener('keydown', onDocKeyDown, true);
    return () => document.removeEventListener('keydown', onDocKeyDown, true);
  }, [onClose, triggerRef]);

  const handleDialogKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'Tab' || !dialogRef.current) return;
    const focusables = dialogRef.current.querySelectorAll<HTMLElement>(
      'button:not(:disabled), [tabindex]:not([tabindex="-1"])',
    );
    if (!focusables.length) return;
    const first = focusables[0]!;
    const last = focusables[focusables.length - 1]!;
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  const subtitle = age === 4 && tierLabel ? `${civZh} · ${AGE_FULL[age]} · ${tierLabel}` : `${civZh} · ${AGE_FULL[age]}`;

  return (
    <div
      className="fm-modal-backdrop"
      data-testid="fm-alt-modal-backdrop"
      onClick={(event) => {
        if (event.target === event.currentTarget) closeAndRestoreFocus();
      }}
    >
      <div
        ref={dialogRef}
        className="fm-modal-dialog fm-alt-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="fm-alt-modal-title"
        data-testid="fm-alt-modal"
        onKeyDown={handleDialogKeyDown}
      >
        <div className="fm-modal-head">
          <div>
            <h2 id="fm-alt-modal-title">换搭配</h2>
            <p className="fm-modal-sub">{subtitle}</p>
          </div>
          <button
            type="button"
            className="fm-modal-close"
            data-testid="fm-alt-modal-close"
            aria-label="关闭换搭配窗口"
            onClick={closeAndRestoreFocus}
          >
            <Icon name="x" />
          </button>
        </div>

        <div className="fm-alt-list" role="group" aria-label="可选搭配列表">
          {options.map((option) => {
            const optionKey = option.pick ? `${option.routeId}__${option.pick}` : option.routeId;
            return (
              <button
                key={optionKey}
                type="button"
                className={`fm-alt-option${option.active ? ' is-active' : ''}`}
                aria-pressed={option.active}
                data-testid={`fm-alt-option-${option.routeId}${option.pick ? `-${option.pick}` : ''}`}
                data-route-id={option.routeId}
                data-pick={option.pick}
                onClick={() => {
                  onSelect(option);
                  requestAnimationFrame(() => {
                    triggerRef.current?.focus({ preventScroll: true });
                  });
                }}
              >
                <span className="fm-alt-thumbs" aria-hidden="true">
                  {option.unitIds.map((uid) => {
                    const unit = catalog.core.unitById[uid];
                    return unit ? <UnitIcon key={uid} u={unit} /> : null;
                  })}
                </span>
                <span className="fm-alt-option-title">{option.displayTitle}</span>
                {option.active && <Icon name="check" className="ic fm-alt-check" />}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export function FormationLineupModal({ open, ...rest }: FormationLineupModalProps) {
  if (!open || rest.options.length < 2) return null;
  return <LineupModalInner {...rest} />;
}
