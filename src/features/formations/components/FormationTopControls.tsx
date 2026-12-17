import { useRef, type KeyboardEvent } from 'react';
import { Link } from 'react-router-dom';
import type { Civ } from '../../../domain/types';
import { CivPicker } from '../../../shared/ui/CivPicker';
import { Icon } from '../../../shared/ui/Icon';
import { img } from '../../../shared/ui/art';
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
  activeCivEn,
  activeCiv,
  effectiveAge,
  ageInvalid,
  isFromMatchingCivDetail,
  disabled = false,
  onPickCiv,
  onSelectAge,
  onBackToCivDetail,
}: FormationTopControlsProps) {
  const radioRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const handleRadioKeyDown = (index: number, event: KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;
    let nextIndex = -1;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') nextIndex = (index + 1) % AGE_ITEMS.length;
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') nextIndex = (index - 1 + AGE_ITEMS.length) % AGE_ITEMS.length;
    else if (event.key === 'Home') nextIndex = 0;
    else if (event.key === 'End') nextIndex = AGE_ITEMS.length - 1;
    if (nextIndex < 0) return;
    event.preventDefault();
    const target = AGE_ITEMS[nextIndex]!;
    radioRefs.current[nextIndex]?.focus({ preventScroll: true });
    onSelectAge(target.age);
  };

  return (
    <div className="fm-top-controls" data-testid="fm-top-controls">
      <div className="fm-top-civ-pair">
        <CivPicker
          id="formations-civ-picker"
          label="我方文明"
          value={activeCivEn}
          emptyText="选择文明"
          compactTrigger
          onChange={onPickCiv}
        />
        {activeCiv &&
          (isFromMatchingCivDetail ? (
            <button
              type="button"
              className="fm-civ-detail-link"
              data-testid="fm-back-civ-detail"
              onClick={onBackToCivDetail}
            >
              <span>返回{activeCiv.zh}详情</span>
              <Icon name="chevron-right" />
            </button>
          ) : (
            <Link
              className="fm-civ-detail-link"
              data-testid="fm-view-civ-detail"
              to={`/civ/${encodeURIComponent(activeCiv.en)}`}
            >
              <span>查看{activeCiv.zh}详情</span>
              <Icon name="chevron-right" />
            </Link>
          ))}
      </div>

      <div className="fm-age-radiogroup" role="radiogroup" aria-label="选择时代" data-testid="fm-age-radiogroup">
        {AGE_ITEMS.map((item, index) => {
          const active = !ageInvalid && effectiveAge === item.age;
          return (
            <button
              key={item.age}
              ref={(el) => {
                radioRefs.current[index] = el;
              }}
              type="button"
              role="radio"
              aria-checked={active}
              className={`fm-age-step${active ? ' is-active' : ''}`}
              data-testid={`fm-tri-age-${item.age}`}
              data-age={item.age}
              disabled={disabled}
              onClick={() => onSelectAge(item.age)}
              onKeyDown={(event) => handleRadioKeyDown(index, event)}
            >
              <img
                className="fm-age-ico"
                src={img(`ages/${item.age}.webp`)}
                alt=""
                aria-hidden="true"
                draggable={false}
              />
              <span className="nw">{item.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
