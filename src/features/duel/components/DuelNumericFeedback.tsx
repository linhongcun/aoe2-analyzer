/** 单兵种单位 PK 数值输入的三类反馈视图：深链调整提示、字段旁报错与暂停计算错误卡。 */
import { Fragment } from 'react';
import { DUEL_NUMERIC_BOUNDS, type DuelNumericAdjustment, type DuelNumericKey } from '../../../domain/duelParams';
import { Icon } from '../../../shared/ui/Icon';
import { DUEL_NUMERIC_META, type DuelNumericError } from '../logic/duelNumericDraft';
import { NumericStepper } from './DuelSharedParts';

export function DuelNumericField({
  fieldKey, label, value, invalid, stepper = false, onChange,
}: {
  fieldKey: DuelNumericKey; label: string; value: string; invalid: boolean; stepper?: boolean;
  onChange: (key: DuelNumericKey, raw: string) => void;
}) {
  const meta = DUEL_NUMERIC_META[fieldKey];
  const bounds = DUEL_NUMERIC_BOUNDS[fieldKey];
  const inputClass = invalid ? 'num duel-num-input is-invalid' : 'num duel-num-input';
  return (
    <label>
      {label}{' '}
      {stepper ? (
        <NumericStepper
          wrapClass="duel-stepper"
          btnClass="duel-step-btn"
          inputId={meta.inputId}
          inputClass={inputClass}
          value={value}
          min={bounds.min}
          max={bounds.max}
          decLabel={`减少${label}`}
          incLabel={`增加${label}`}
          invalid={invalid}
          describedBy={invalid ? meta.errorId : undefined}
          onChange={(raw) => onChange(fieldKey, raw)}
        />
      ) : (
        <span>
          <input
            id={meta.inputId}
            type="text"
            inputMode="numeric"
            autoComplete="off"
            className={inputClass}
            value={value}
            aria-invalid={invalid ? 'true' : undefined}
            aria-describedby={invalid ? meta.errorId : undefined}
            onChange={(e) => onChange(fieldKey, e.target.value)}
          />
        </span>
      )}
    </label>
  );
}

export function DuelParamAdjustedNotice({ items }: { items: readonly DuelNumericAdjustment[] }) {
  if (!items.length) return null;
  return (
    <p className="duel-param-adjusted" role="status" data-t="duel-param-adjusted">
      <Icon name="info" className="ic" />
      <span>
        链接中的数值参数无效或越界，已调整为{' '}
        {items.map((item, idx) => (
          <Fragment key={item.key}>
            {idx > 0 && '、'}
            <span className="nw">{DUEL_NUMERIC_META[item.key].paramLabel} <span className="num">{item.value}</span></span>
          </Fragment>
        ))}
        ；地址栏已写成实际使用的参数。
      </span>
    </p>
  );
}

export function DuelFieldErrors({ errors }: { errors: readonly DuelNumericError[] }) {
  if (!errors.length) return null;
  return (
    <div className="duel-field-errors">
      <div className="duel-field-errors-list">
        {errors.map((err) => (
          <p key={err.key} id={err.errorId} className="duel-field-error">
            <Icon name="triangle-alert" className="ic" />
            <span>{err.errorPrefix}<span className="num nw">{err.rangeText}</span> 的整数。</span>
          </p>
        ))}
      </div>
    </div>
  );
}

export function DuelInputInvalidCard({ errors }: { errors: readonly DuelNumericError[] }) {
  const focusInput = (inputId: string) => {
    const el = document.getElementById(inputId);
    if (!el) return;
    el.scrollIntoView({ block: 'center', behavior: 'auto' });
    el.focus({ preventScroll: true });
  };
  return (
    <section id="duel-input-invalid" className="posbox duel-input-invalid" data-t="duel-input-invalid" role="alert" aria-labelledby="duel-input-invalid-title">
      <h2 id="duel-input-invalid-title" className="duel-input-invalid-title"><Icon name="triangle-alert" className="ic" /><span>输入有误，暂不计算</span></h2>
      <p className="duel-input-invalid-desc">请修正以下参数后再查看对战结果：</p>
      <ul className="duel-input-invalid-list">
        {errors.map((err) => (
          <li key={err.key} className="duel-input-invalid-item">
            <span>{err.errorPrefix}<span className="num nw">{err.rangeText}</span> 的整数。</span>
            <button type="button" className="duel-input-invalid-focus" data-t={`duel-fix-${err.key}`} onClick={() => focusInput(err.inputId)}>
              定位{err.paramLabel}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
