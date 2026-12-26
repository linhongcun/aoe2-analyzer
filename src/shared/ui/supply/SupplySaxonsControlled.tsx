/**
 * 撒克逊已控城镇中心与城堡分段单选控件（0..4 座，issue 2636）。
 * 复用 supply-controls.css；零原生 select；完整 radiogroup 键盘协议。
 */
import { useRef, type KeyboardEvent } from 'react';
import { clampSaxonControlled } from '../../../domain/frontlineRoute';

const OPTIONS = [
  { value: 0, top: '0 座', sub: '原价', aria: '0 座（原价）' },
  { value: 1, top: '1 座', sub: '-5%', aria: '1 座（-5%）' },
  { value: 2, top: '2 座', sub: '-10%', aria: '2 座（-10%）' },
  { value: 3, top: '3 座', sub: '-15%', aria: '3 座（-15%）' },
  { value: 4, top: '4 座+', sub: '-20% 封顶', aria: '4 座+（-20% 封顶）' },
] as const;

export interface SupplySaxonsControlledProps {
  readonly idPrefix: string;
  readonly value: number;
  readonly disabled?: boolean;
  readonly errorText?: string;
  readonly guideText?: string;
  readonly noHitText?: string;
  readonly onChange: (next: number) => void;
  readonly variant?: 'full' | 'compact';
}

export function SupplySaxonsControlled({
  idPrefix,
  value,
  disabled = false,
  errorText,
  guideText,
  noHitText,
  onChange,
  variant = 'full',
}: SupplySaxonsControlledProps) {
  const safeVal = clampSaxonControlled(value);
  const btnRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const pct = safeVal * 5;
  const badge = safeVal === 0 ? '徒步士兵原价' : safeVal === 4 ? '徒步士兵 -20% 封顶' : `徒步士兵 -${pct}%`;
  const titleId = `${idPrefix}-stc-title`;
  const errId = `${idPrefix}-stc-err`;

  const moveFocus = (nextIdx: number) => {
    const clamped = Math.max(0, Math.min(OPTIONS.length - 1, nextIdx));
    onChange(clamped);
    requestAnimationFrame(() => btnRefs.current[clamped]?.focus());
  };

  const onKeyDown = (idx: number) => (e: KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      e.preventDefault();
      moveFocus((idx + 1) % OPTIONS.length);
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      e.preventDefault();
      moveFocus((idx - 1 + OPTIONS.length) % OPTIONS.length);
    } else if (e.key === 'Home') {
      e.preventDefault();
      moveFocus(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      moveFocus(OPTIONS.length - 1);
    }
  };

  return (
    <section
      className={`sc-stc-card${variant === 'compact' ? ' is-compact' : ''}`}
      aria-labelledby={titleId}
      data-testid={`${idPrefix}-stc`}
    >
      <div className="sc-stc-head">
        <strong id={titleId} className="sc-stc-title">已控城镇中心与城堡</strong>
        <span className={`sc-chip num nw${safeVal > 0 ? ' is-extra' : ''}`} data-testid={`${idPrefix}-stc-badge`}>
          {badge}
        </span>
      </div>
      <div className="sc-stc-body">
        <div
          className="sc-stc-group"
          role="radiogroup"
          aria-labelledby={titleId}
          aria-describedby={errorText ? errId : undefined}
        >
          {OPTIONS.map((opt, idx) => {
            const selected = opt.value === safeVal;
            return (
              <button
                key={opt.value}
                ref={(el) => { btnRefs.current[idx] = el; }}
                type="button"
                role="radio"
                aria-checked={selected}
                aria-label={opt.aria}
                tabIndex={selected ? 0 : -1}
                disabled={disabled}
                className={`sc-stc-opt${opt.value === 4 ? ' is-cap' : ''}${selected ? ' is-selected' : ''}`}
                data-testid={`${idPrefix}-stc-${opt.value}`}
                onClick={() => !disabled && onChange(opt.value)}
                onKeyDown={onKeyDown(idx)}
              >
                <span className="sc-stc-top num nw">{opt.top}</span>
                <span className="sc-stc-sub num nw">{opt.sub}</span>
              </button>
            );
          })}
        </div>
        <p className="sc-stc-desc">
          覆盖步兵、步弓与掷矛（不含巨投/骑马弩兵/骑兵/攻城器）。标准开局 <span className="num nw">1 座</span>城镇中心即享 <span className="num nw">-5%</span>，<span className="num nw">4 座</span>起 <span className="num nw">-20%</span> 封顶（控 <span className="num nw">5</span> 丢 <span className="num nw">1</span> 仍维持 <span className="num nw">-20%</span>）。此项独立于出兵建筑座数与前线计划新建节奏。
        </p>
      </div>
      {guideText && <p className="sc-stc-note" data-testid={`${idPrefix}-stc-guide`}>{guideText}</p>}
      {noHitText && <p className="sc-stc-note" data-testid={`${idPrefix}-stc-nohit`}>{noHitText}</p>}
      {errorText && <p id={errId} className="sc-field-err" data-testid={`${idPrefix}-stc-error`}>{errorText}</p>}
    </section>
  );
}
