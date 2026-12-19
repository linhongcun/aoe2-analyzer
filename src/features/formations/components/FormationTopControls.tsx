import { useRef, type KeyboardEvent } from 'react';
import { Link } from 'react-router-dom';
import type { Civ } from '../../../domain/types';
import { img } from '../../../shared/ui/art';
import { CivPicker } from '../../../shared/ui/CivPicker';
import { Icon } from '../../../shared/ui/Icon';
import type { FormationAge } from '../logic/useFormationsOrigin';

const AGE_ITEMS: readonly { readonly age: FormationAge; readonly label: string }[] = [
  { age: 2, label: '封建时代' },
  { age: 3, label: '城堡时代' },
  { age: 4, label: '帝王时代' },
];

interface FormationTopControlsProps {
  readonly activeCivEn: string;
  readonly activeCiv?: Civ;
  readonly effectiveAge: FormationAge;
  readonly ageInvalid: boolean;
  readonly isFromMatchingCivDetail: boolean;
  readonly disabled?: boolean;
  readonly onPickCiv: (civEn: string) => void;
  readonly onSelectAge: (age: FormationAge) => void;
  readonly onBackToCivDetail: () => void;
}

export function FormationTopControls({
  activeCivEn, activeCiv, effectiveAge, ageInvalid, isFromMatchingCivDetail, disabled = false,
  onPickCiv, onSelectAge, onBackToCivDetail,
}: FormationTopControlsProps) {
  const radioRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const handleRadioKeyDown = (idx: number, e: KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;
    const next =
      e.key === 'ArrowRight' || e.key === 'ArrowDown' ? (idx + 1) % AGE_ITEMS.length
      : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? (idx - 1 + AGE_ITEMS.length) % AGE_ITEMS.length
      : e.key === 'Home' ? 0
      : e.key === 'End' ? AGE_ITEMS.length - 1
      : -1;
    if (next < 0) return;
    e.preventDefault();
    radioRefs.current[next]?.focus({ preventScroll: true });
    onSelectAge(AGE_ITEMS[next]!.age);
  };

  return (
    <div className="fm-top-controls ds-row-wrap-between" data-testid="fm-top-controls">
      <div className="fm-top-civ-pair">
        <CivPicker id="formations-civ-picker" label="我方文明" value={activeCivEn} emptyText="选择文明" compactTrigger onChange={onPickCiv} />
        {activeCiv && (
          isFromMatchingCivDetail ? (
            <button type="button" className="fm-civ-detail-link" data-testid="fm-back-civ-detail" onClick={onBackToCivDetail}>
              <span>返回{activeCiv.zh}详情</span><Icon name="chevron-right" />
            </button>
          ) : (
            <Link className="fm-civ-detail-link" data-testid="fm-view-civ-detail" to={`/civ/${encodeURIComponent(activeCiv.en)}`}>
              <span>查看{activeCiv.zh}详情</span><Icon name="chevron-right" />
            </Link>
          )
        )}
      </div>

      <div className="fm-age-radiogroup" role="radiogroup" aria-label="选择时代" data-testid="fm-age-radiogroup">
        {AGE_ITEMS.map((item, idx) => {
          const active = !ageInvalid && effectiveAge === item.age;
          return (
            <button
              key={item.age}
              ref={(el) => { radioRefs.current[idx] = el; }}
              type="button"
              role="radio"
              aria-checked={active}
              className={`fm-age-step${active ? ' is-active' : ''}`}
              data-testid={`fm-tri-age-${item.age}`}
              data-age={item.age}
              disabled={disabled}
              onClick={() => onSelectAge(item.age)}
              onKeyDown={(e) => handleRadioKeyDown(idx, e)}
            >
              <img className="fm-age-ico" src={img(`ages/${item.age}.webp`)} alt="" aria-hidden="true" draggable={false} />
              <span className="nw">{item.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
