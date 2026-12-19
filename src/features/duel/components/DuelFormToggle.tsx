/** Issue 1456：单位 PK 与混编行共用的两段式形态单选控件（支持 weapon / barrage / dismount）。 */
import type { Unit } from '../../../domain/types';
import { FORM_KIND_META } from '../../../domain/unitForm';
import { Icon } from '../../../shared/ui/Icon';
import { OrderedCost } from '../../../shared/ui/sim/SimEffectiveCost';
import { radioKeyboard } from './radioKeyboard';
import '../duel-extras.css';

export function DuelFormToggle({
  owner,
  activeSubform,
  ariaLabel,
  variant = 'duel',
  onSelect,
}: {
  owner: Unit;
  activeSubform: boolean;
  ariaLabel: string;
  variant?: 'duel' | 'mixed';
  onSelect: (nextUid: number) => void;
}) {
  const form = owner.form;
  if (!form) return null;
  const meta = FORM_KIND_META[form.kind];
  const blockClass = (variant === 'mixed' ? 'duel-form-block mix-form-row' : 'duel-form-block') + (activeSubform ? ' is-subform' : '');
  const noteLead =
    form.kind === 'dismount'
      ? '仅按步兵形态单独结算，不含骑乘阶段；无独立造价，等资源与交换比暂沿用骑乘原单位造价：'
      : form.kind === 'barrage'
        ? '按掩护模式持续交战估算，不模拟战斗中切换；不可直接训练，造价沿用原单位：'
        : '按近战模式持续交战估算，不模拟战斗中切换；不可直接训练，造价沿用原单位：';
  return (
    <div className={blockClass} data-t="duel-form-block" data-form-kind={form.kind} data-subform={activeSubform ? 'true' : 'false'}>
      <div className="duel-form-head">
        <span className="duel-form-title">
          <Icon name={meta.icon} className="ic" />
          {meta.duelTitle}
        </span>
        <span className={`duel-form-kind-tag nw${activeSubform ? ' is-subform' : ''}`}>{meta.duelBadge}</span>
      </div>
      <div className="duel-form-seg" role="radiogroup" aria-label={ariaLabel} onKeyDown={radioKeyboard}>
        <button
          type="button"
          role="radio"
          aria-checked={!activeSubform}
          tabIndex={!activeSubform ? 0 : -1}
          data-form-role="main"
          className={`duel-form-opt is-main${!activeSubform ? ' is-on' : ''}`}
          onClick={() => {
            if (activeSubform) onSelect(owner.id);
          }}
        >
          {meta.mainLabel}
        </button>
        <button
          type="button"
          role="radio"
          aria-checked={activeSubform}
          tabIndex={activeSubform ? 0 : -1}
          data-form-role="sub"
          className={`duel-form-opt is-sub${activeSubform ? ' is-on' : ''}`}
          onClick={() => {
            if (!activeSubform) onSelect(form.id);
          }}
        >
          {meta.subLabel}
        </button>
      </div>
      {activeSubform && (
        <p className="duel-form-note" data-t="duel-form-note">
          {noteLead}
          <span className="nw">
            <OrderedCost cost={owner.cost} />。
          </span>
        </p>
      )}
    </div>
  );
}
