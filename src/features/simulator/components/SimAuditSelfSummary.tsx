import { civByEn } from '../../../data';
import type { SimPresetState } from '../../../domain/simPresetState';
import { AGE_ZH } from '../../../domain/ratings';
import type { SimReadyState } from '../../../domain/simWorkbench';
import { UnitIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';

export interface SimAuditSelfSummaryProps {
  state: SimReadyState;
  presetState: SimPresetState;
  onEditSelf: () => void;
}

/** 体检 Tab 顶部常显「我方基准方案」摘要条，空对手与错误对手态下均可见。 */
export function SimAuditSelfSummary({ state, presetState, onEditSelf }: SimAuditSelfSummaryProps) {
  const unit = state.resolved.unit;
  const civZh = civByEn(state.civ)?.zh ?? state.civ;
  const ageZh = AGE_ZH[state.age] ?? String(state.age);
  const techSummary =
    presetState.kind === 'preset'
      ? presetState.label
      : state.sel.size === 0
        ? '未选科技'
        : `自选 ${state.sel.size} 项`;

  return (
    <section className="simw-audit-self ds-panel" aria-label="我方基准方案" data-t="simw-audit-self">
      <div className="simw-audit-self-main">
        <UnitIcon u={unit} />
        <div className="simw-audit-self-copy">
          <div className="simw-audit-self-k">我方基准方案</div>
          <div className="simw-audit-self-title">
            {unit.zh}　{civZh} · {ageZh}
          </div>
          <div className="simw-audit-self-meta">
            <span>{techSummary}</span>
            {state.relicBonus && (
              <span>
                圣物 <span className="num nw">{state.relics} 件</span>
              </span>
            )}
          </div>
        </div>
      </div>
      <button type="button" className="simw-audit-self-btn" data-t="simw-edit-self" onClick={onEditSelf}>
        <Icon name="arrow-left" />
        <span>修改我方配置与科技</span>
      </button>
    </section>
  );
}
