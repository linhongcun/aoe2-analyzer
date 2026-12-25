import { useLayoutEffect } from 'react';
import { civByEn } from '../../data';
import { RELIC_ATHEISM_OPTIONS, RELIC_INPUT_MAX, type RelicAtheism, type RelicIncomeConfig } from '../../domain/relicIncome';
import { CivPicker } from '../../shared/ui/CivPicker';
import { makeFieldHint } from '../../shared/ui/ToolShell';
import {
  isRelicGrandTrunkRoadConflict,
  relicAtheismNames,
  relicErrorText,
  relicFieldForError,
  relicQuickSelected,
  showRelicGrandTrunkRoad,
  type RelicFieldKey,
} from './relicIncomeView';

const QUICK_COUNTS = [1, 2, 3, 4, 5] as const;

function teamNote(civ: string): string {
  if (civ === 'Burgundians') return '本方团队加成 · 圣物额外产食物';
  if (civ === 'Aztecs') return '本方团队加成 · 圣物黄金增加';
  if (civ === 'Lithuanians') return '本方团队加成 · 修道院工作速度不放大圣物收入';
  return '本方团队加成 · 按固定数据核对';
}

export function RelicEditor({
  config,
  errors,
  locked,
  update,
}: {
  config: RelicIncomeConfig;
  errors: readonly string[];
  locked: boolean;
  update: (next: RelicIncomeConfig, focusTarget?: string) => void;
}) {
  const hint = (field: RelicFieldKey, id: string) => {
    const msg = errors.find((m) => relicFieldForError(m) === field);
    return { msg, ...makeFieldHint(id, msg ? relicErrorText(msg) : undefined) };
  };
  const civError = hint('civ', 'relic-error-civ');
  const countError = hint('count', 'relic-error-count');
  const minutesError = hint('minutes', 'relic-error-minutes');
  const targetError = hint('target', 'relic-error-target');
  const trunkError = hint('grandTrunkRoad', 'relic-error-grand-trunk-road');
  const atheismError = hint('atheism', 'relic-error-atheism');
  const selectedCiv = civByEn(config.civ);
  const showTrunk = showRelicGrandTrunkRoad(config);
  const trunkConflict = isRelicGrandTrunkRoadConflict(config);

  useLayoutEffect(() => {
    const trigger = document.getElementById('relic-civ');
    if (!trigger) return;
    if (civError.msg) trigger.setAttribute('aria-describedby', 'relic-error-civ');
    else trigger.removeAttribute('aria-describedby');
    return () => trigger.removeAttribute('aria-describedby');
  }, [civError.msg]);

  const trunkCheckbox = (
    <label className="relic-check ds-check" htmlFor="relic-grand-trunk-road">
      <input
        id="relic-grand-trunk-road"
        className="ds-check-input"
        type="checkbox"
        checked={config.grandTrunkRoad}
        {...trunkError.props}
        onChange={(e) =>
          update({ ...config, grandTrunkRoad: e.target.checked }, trunkConflict && !e.target.checked ? 'relic-civ' : undefined)
        }
      />
      <span>本方已研究大干道（仅印度斯坦）</span>
    </label>
  );

  return (
    <section className="relic-card relic-editor" aria-labelledby="relic-input-title" data-testid="relic-editor">
      <h2 className="relic-panel-title" id="relic-input-title">圣物条件</h2>
      <fieldset className="relic-settings" disabled={locked}>
        <legend className="sr-only">圣物条件与目标</legend>
        <section className="relic-input-group" aria-labelledby="relic-civ-tech-title">
          <h3 id="relic-civ-tech-title"><span className="ds-step-badge" aria-hidden="true">1</span>本方文明与科技</h3>
          <div className="relic-field">
            <label htmlFor="relic-civ">本方文明</label>
            <CivPicker
              id="relic-civ"
              label={`${selectedCiv ? `${selectedCiv.zh} ${selectedCiv.en} ` : ''}圣物文明`}
              value={config.civ}
              disabled={locked}
              emptyText={!civByEn(config.civ) ? `无效文明：${config.civ}` : undefined}
              invalid={Boolean(civError.msg)}
              onChange={(civ) => update({ ...config, civ })}
            />
            {civError.hint ?? <p className="relic-team-note">{teamNote(config.civ)}</p>}
          </div>
          {showTrunk &&
            (trunkConflict ? (
              <div className="relic-conflict" data-testid="relic-trunk-conflict">
                {trunkCheckbox}
                {trunkError.hint}
                <div className="relic-conflict-actions ds-grid-2-sm">
                  <button type="button" className="relic-conflict-btn" onClick={() => update({ ...config, grandTrunkRoad: false }, 'relic-civ')}>
                    取消大干道
                  </button>
                  <button type="button" className="relic-conflict-btn" onClick={() => update({ ...config, civ: 'Hindustanis' }, 'relic-grand-trunk-road')}>
                    改选印度斯坦
                  </button>
                </div>
              </div>
            ) : (
              <>
                {trunkCheckbox}
                {trunkError.hint}
              </>
            ))}
        </section>

        <section className="relic-input-group" aria-labelledby="relic-count-time-title">
          <h3 id="relic-count-time-title"><span className="ds-step-badge" aria-hidden="true">2</span>圣物、时长与目标</h3>
          <div className="relic-quick" role="group" aria-label="快捷件数">
            {QUICK_COUNTS.map((count) => (
              <button key={count} type="button" aria-pressed={relicQuickSelected(config.count, count)} onClick={() => update({ ...config, count: String(count) })}>
                {count} 件
              </button>
            ))}
          </div>
          <div className="relic-input-grid">
            <label htmlFor="relic-count">
              <span>生效件数</span>
              <input id="relic-count" {...countError.props} aria-label="已生效圣物数量" inputMode="numeric" value={config.count} onChange={(e) => update({ ...config, count: e.target.value })} />
              {countError.hint}
            </label>
            <label htmlFor="relic-minutes">
              <span>持续游戏分钟</span>
              <input id="relic-minutes" {...minutesError.props} inputMode="decimal" value={config.minutes} onChange={(e) => update({ ...config, minutes: e.target.value })} />
              {minutesError.hint}
            </label>
            <label htmlFor="relic-target" className="relic-target-field">
              <span>目标黄金／游戏分钟</span>
              <input id="relic-target" {...targetError.props} inputMode="decimal" value={config.target} onChange={(e) => update({ ...config, target: e.target.value })} />
              {targetError.hint}
            </label>
          </div>
          <p className="relic-note">
            只填全程生效的圣物，可填 <span className="num nw">0 件</span>或超过 <span className="num nw">5 件</span>。每项上限{' '}
            <span className="num nw">{RELIC_INPUT_MAX.toLocaleString('zh-CN')}</span>。
          </p>
        </section>

        <section className="relic-input-group" aria-labelledby="relic-atheism-title">
          <h3 id="relic-atheism-title"><span className="ds-step-badge" aria-hidden="true">3</span>对手无神论状态</h3>
          <label htmlFor="relic-atheism">
            <span className="sr-only">对手无神论状态</span>
            <select
              id="relic-atheism"
              {...atheismError.props}
              aria-label="无神论状态"
              value={config.atheism}
              onChange={(e) => update({ ...config, atheism: e.target.value as RelicAtheism })}
            >
              {config.atheism === 'multiple' && <option value="multiple">{relicAtheismNames.multiple}</option>}
              {!RELIC_ATHEISM_OPTIONS.includes(config.atheism as (typeof RELIC_ATHEISM_OPTIONS)[number]) && config.atheism !== 'multiple' && (
                <option value={config.atheism}>无效状态：{config.atheism}</option>
              )}
              {RELIC_ATHEISM_OPTIONS.map((state) => <option key={state} value={state}>{relicAtheismNames[state]}</option>)}
            </select>
            {atheismError.hint}
          </label>
          <p className="relic-note">仅算 1v1。状态未知或有变化时，金、食暂停计算。</p>
        </section>
      </fieldset>
    </section>
  );
}
