/** 混编科技修正区：失效科技定向移除与条件错误分组，清理时按稳定科技标识回焦。 */
import type { Core } from '../../../data';
import type { MixedSideInput } from '../../../domain/mixedDuelParams';
import { prereqChain } from '../../../domain/prereq';
import { Icon } from '../../../shared/ui/Icon';
import {
  removeMixedInapplicableTechs,
  removeMixedTechOccurrence,
  type MixedTechIssue,
  type MixedTechIssueAnalysis,
} from '../logic/mixedInvalidTechs';

/** 新内容挂载后稳定回焦：命中并成功聚焦即只执行一次；焦点离开触发控件落到其他控件（用户主动移焦）则绝不抢回；滚动即时定位，不使用平滑滚动。 */
const focusStable = (id: string) => {
  const origin = document.activeElement;
  let settled = false;
  let raf = 0;
  const timers: number[] = [];
  const cancelAll = () => {
    settled = true;
    if (raf) cancelAnimationFrame(raf);
    timers.forEach((timer) => window.clearTimeout(timer));
  };
  const run = () => {
    if (settled) return;
    const active = document.activeElement;
    if (active && active !== document.body && active !== document.documentElement && active !== origin) {
      cancelAll();
      return;
    }
    const el = document.getElementById(id);
    if (!el) return;
    el.scrollIntoView({ block: 'center', behavior: 'auto' });
    el.focus({ preventScroll: true });
    if (document.activeElement === el) cancelAll();
  };
  raf = requestAnimationFrame(run);
  timers.push(window.setTimeout(run, 0), window.setTimeout(run, 40));
};

const keptTechCount = (techs: readonly string[]) => new Set(techs.filter(Boolean)).size;

function IssueText({ item }: { item: MixedTechIssue }) {
  return (
    <div className="mix-tech-issue-text">
      <strong>{item.zh}</strong>
      <span className="num nw">ID {item.raw || '空值'}</span>
      {item.dependentZh?.length ? <p className="mix-tech-issue-cascade">移除后，{item.dependentZh.join('、')}仍待修正。</p> : null}
      <p>{item.message}</p>
    </div>
  );
}

export function MixedTechIssuePanel({
  side,
  input,
  core,
  analysis,
  objectHint,
  onChange,
}: {
  side: 'a' | 'b';
  input: MixedSideInput;
  core: Core;
  analysis: MixedTechIssueAnalysis;
  objectHint?: string | null;
  onChange: (next: MixedSideInput, announcement?: string) => void;
}) {
  if (!analysis.hasObjects || (!analysis.inapplicable.length && !analysis.conditional.length)) return null;
  const prefix = `mix-${side}`;
  const label = `${side.toUpperCase()} 方`;

  const removeInapplicable = (item: MixedTechIssue, index: number) => {
    const remaining = analysis.inapplicable.filter((other) => other.id !== item.id);
    const fallback = remaining[Math.min(index, Math.max(remaining.length - 1, 0))];
    const target = remaining.length && fallback ? `${prefix}-tech-remove-${fallback.id}` : `${prefix}-tech-summary`;
    const techs = removeMixedTechOccurrence(input.techs, item);
    const pendingText = remaining.length ? `还有 ${remaining.length} 项待修正。` : '';
    onChange({ ...input, techs }, `${label}已移除 1 项，保留 ${keptTechCount(techs)} 项科技。${pendingText}`);
    focusStable(target);
  };

  const removeCondition = (item: MixedTechIssue) => {
    const remainingConditions = analysis.conditional.filter((other) => other.occurrenceIndex !== item.occurrenceIndex || other.kind !== item.kind || other.raw !== item.raw);
    const target = remainingConditions.length ? `${prefix}-tech-conditions-summary` : analysis.inapplicable.length ? `${prefix}-invalid-tech-summary` : `${prefix}-tech-summary`;
    onChange({ ...input, techs: removeMixedTechOccurrence(input.techs, item) }, `${label}已移除科技「${item.zh}」`);
    focusStable(target);
  };

  const addMissingPrereq = (item: MixedTechIssue) => {
    if (item.id === null) return;
    const tech = core.techById[item.id];
    if (!tech) return;
    const selected = new Set(input.techs.map((raw) => (/^[1-9]\d*$/.test(raw) ? Number(raw) : null)));
    const additions = prereqChain(tech, core.techById)
      .filter((pre) => !selected.has(pre.id))
      .map((pre) => String(pre.id));
    onChange({ ...input, techs: [...input.techs, ...additions] }, `${label}已补选「${item.zh}」所需前置科技`);
    focusStable(`${prefix}-tech-${item.id}`);
  };

  const focusAge = () => focusStable(`${prefix}-age`);

  return (
    <div className="mix-tech-correction" data-t={`${prefix}-tech-correction`}>
      {analysis.inapplicable.length > 0 && (
        <details className="mix-tech-issue-group is-invalid" open data-t={`${prefix}-invalid-tech-group`}>
          <summary id={`${prefix}-invalid-tech-summary`} tabIndex={-1}>
            <span>
              {label}有 <span className="num nw">{analysis.inapplicable.length} 项</span>科技不再适用，查看并修正
            </span>
            <Icon name="chevron-down" className="ic" />
          </summary>
          <p className="note" data-t={`${prefix}-invalid-tech-origin`}>
            {objectHint ? `${objectHint} ` : ''}现有野战、建筑和驻军均不适用。可恢复原配置，或只移除下列科技。
          </p>
          <ul className="mix-tech-issue-list">
            {analysis.inapplicable.map((item, index) => (
              <li key={`${item.id}-${item.occurrenceIndex}`}>
                <IssueText item={item} />
                <p className="mix-field-error">
                  无效或不再适用的科技：{item.raw || '空值'}{' '}
                  <button
                    type="button"
                    id={`${prefix}-tech-remove-${item.id}`}
                    data-t={`${prefix}-tech-remove-${item.id}`}
                    onClick={() => removeInapplicable(item, index)}
                  >
                    移除此科技
                  </button>
                </p>
              </li>
            ))}
          </ul>
          <button
            type="button"
            className="mix-tech-clear"
            data-t={`${prefix}-tech-clear-invalid`}
            onClick={() => {
              const removed = analysis.inapplicable.length;
              const techs = removeMixedInapplicableTechs(input.techs, analysis.inapplicable);
              onChange({ ...input, techs }, `${label}已移除 ${removed} 项，保留 ${keptTechCount(techs)} 项科技。`);
              focusStable(`${prefix}-tech-summary`);
            }}
          >
            仅移除本方失效项（<span className="num nw">{analysis.inapplicable.length}</span>）
          </button>
        </details>
      )}
      {analysis.conditional.length > 0 && (
        <details className="mix-tech-issue-group is-conditional" open data-t={`${prefix}-tech-condition-group`}>
          <summary id={`${prefix}-tech-conditions-summary`} tabIndex={-1}>
            <span>
              {label}有 <span className="num nw">{analysis.conditional.length} 项</span>科技条件待核对，查看并修正
            </span>
            <Icon name="chevron-down" className="ic" />
          </summary>
          <ul className="mix-tech-issue-list">
            {analysis.conditional.map((item) => (
              <li key={`${item.kind}-${item.raw}-${item.occurrenceIndex}`}>
                <IssueText item={item} />
                <span className="mix-tech-issue-actions">
                  {item.kind === 'missing-prereq' && item.missingPrereqZh && (
                    <button type="button" onClick={() => addMissingPrereq(item)}>
                      补齐前置
                    </button>
                  )}
                  {item.kind === 'over-age' && (
                    <button type="button" onClick={focusAge}>
                      调整时代
                    </button>
                  )}
                  <button type="button" onClick={() => removeCondition(item)}>
                    {item.kind === 'duplicate' ? '只保留一项' : item.kind === 'unknown' ? '移除未知项' : '移除此科技'}
                  </button>
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
