import { useCallback, type RefObject } from 'react';
import type { FormalLineupOption, FormationCatalog } from '../../../domain/civFormations';
import { UnitIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import type { FormationAge } from '../logic/useFormationsOrigin';
import { FormationModalFrame } from './FormationModalFrame';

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

function LineupModalInner({ civZh, age, tierLabel, options, catalog, triggerRef, onClose, onSelect }: Omit<FormationLineupModalProps, 'open'>) {
  const closeAndRestoreFocus = useCallback(() => {
    onClose();
    requestAnimationFrame(() => triggerRef.current?.focus({ preventScroll: true }));
  }, [onClose, triggerRef]);

  const focusActiveOption = useCallback((dialog: HTMLDivElement) => {
    (dialog.querySelector<HTMLButtonElement>('.fm-alt-option[aria-pressed="true"]') ?? dialog.querySelector<HTMLButtonElement>('.fm-alt-option'))?.focus({ preventScroll: true });
  }, []);

  return (
    <FormationModalFrame
      backdropTestId="fm-alt-modal-backdrop"
      dialogTestId="fm-alt-modal"
      dialogClassName="fm-alt-modal"
      titleId="fm-alt-modal-title"
      title="换搭配"
      subtitle={age === 4 && tierLabel ? `${civZh} · ${AGE_FULL[age]} · ${tierLabel}` : `${civZh} · ${AGE_FULL[age]}`}
      closeAriaLabel="关闭换搭配窗口"
      closeTestId="fm-alt-modal-close"
      onClose={closeAndRestoreFocus}
      onMountFocus={focusActiveOption}
    >
      <div className="fm-alt-list ds-stack-sm" role="group" aria-label="可选搭配列表">
        {options.map((opt) => {
          const key = opt.pick ? `${opt.routeId}__${opt.pick}` : opt.routeId;
          return (
            <button
              key={key}
              type="button"
              className={`fm-alt-option${opt.active ? ' is-active' : ''}`}
              aria-pressed={opt.active}
              data-testid={`fm-alt-option-${opt.routeId}${opt.pick ? `-${opt.pick}` : ''}`}
              data-route-id={opt.routeId}
              data-pick={opt.pick}
              onClick={() => {
                onSelect(opt);
                requestAnimationFrame(() => triggerRef.current?.focus({ preventScroll: true }));
              }}
            >
              <span className="fm-alt-thumbs" aria-hidden="true">
                {opt.unitIds.map((uid) => {
                  const unit = catalog.core.unitById[uid];
                  return unit ? <UnitIcon key={uid} u={unit} /> : null;
                })}
              </span>
              <span className="fm-alt-option-title">{opt.displayTitle}</span>
              {opt.active && <Icon name="check" className="ic fm-alt-check" />}
            </button>
          );
        })}
      </div>
    </FormationModalFrame>
  );
}

export function FormationLineupModal({ open, ...rest }: FormationLineupModalProps) {
  return open && rest.options.length >= 2 ? <LineupModalInner {...rest} /> : null;
}
