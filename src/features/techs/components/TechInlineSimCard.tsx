import type { MouseEvent } from 'react';
import { Link } from 'react-router-dom';
import { AGE_ZH, RES_ZH } from '../../../domain/ratings';
import { ARMY_RES } from '../../../domain/researchCostMath';
import type { Cost, Tech } from '../../../domain/types';
import { Icon } from '../../../shared/ui/Icon';
import { NumWrappedText } from '../../../shared/ui/widgets';
import type { TechInlineSimResult } from '../logic/techInlineSimEngine';

export interface TechInlineSimCardProps {
  readonly tech: Tech;
  readonly targetName: string;
  readonly pending: boolean;
  readonly error: boolean;
  readonly result: TechInlineSimResult | null;
  readonly onRetry: () => void;
  readonly onOpenCivPicker: () => void;
  readonly onSwitchAge: (age: number) => void;
  readonly onClose: () => void;
  readonly onLeaveWithAnchor: (triggerSelector: string, event: MouseEvent<HTMLAnchorElement>) => void;
}

function formatResearchSummaryCost(cost: Cost, baseCost: Cost, state: string, allFree: boolean): string {
  if (state === 'unverified-only') return '费用未核实';
  if (allFree) return '免费（0 资源）';
  const parts = ARMY_RES.filter((r) => cost[r] !== undefined && (cost[r]! > 0 || (baseCost[r] ?? 0) > 0)).map((r) => `${cost[r]} ${RES_ZH[r] ?? r}`);
  const baseText = parts.length ? parts.join(' ') : '0 资源';
  return state === 'partial' ? `${baseText}（含未核实项）` : baseText;
}

export function TechInlineSimCard({
  tech, targetName, pending, error, result, onRetry, onOpenCivPicker, onSwitchAge, onClose, onLeaveWithAnchor,
}: TechInlineSimCardProps) {
  if (pending) {
    return (
      <div className="td-sim-panel ds-subcard" data-t="inline-sim-panel" role="region" aria-label={`${targetName} 近似试算`}>
        <p className="td-kicker" role="status">正在核对模拟条件…</p>
      </div>
    );
  }
  if (error) {
    return (
      <div className="td-sim-panel ds-subcard" data-t="inline-sim-panel" role="region" aria-label={`${targetName} 近似试算`}>
        <p className="td-sim-err" role="alert">模拟模块加载失败，请重试。</p>
        <div className="td-sim-actions">
          <button type="button" className="ds-cta-secondary" onClick={onRetry}>重试</button>
          <button type="button" className="ds-cta-secondary" onClick={onClose}>收起</button>
        </div>
      </div>
    );
  }
  if (!result || result.kind === 'needs-civ') {
    return (
      <div className="td-sim-panel ds-subcard" data-t="inline-sim-panel" role="region" aria-label={`${targetName} 近似试算`}>
        <div className="td-sim-head">
          <h4>{`${targetName} · 近似试算`}</h4>
          <button type="button" className="td-sim-close" onClick={onClose} aria-label={`收起 ${targetName} 试算`}>收起</button>
        </div>
        <p className="td-kicker">请先选择研究文明，再查看该对象的研究前后对照。</p>
        <div className="td-sim-actions">
          <button type="button" className="ds-cta-primary" onClick={onOpenCivPicker}>选择研究文明</button>
        </div>
      </div>
    );
  }
  if (result.kind !== 'ready') {
    const earliestLabel = result.kind === 'age-too-early' ? (AGE_ZH[result.earliestAge] ?? `第 ${result.earliestAge} 时代`) : '';
    const suffix = result.kind === 'unsimulatable' ? '试算说明' : '试算条件';
    return (
      <div className="td-sim-panel ds-subcard" data-t="inline-sim-panel" data-state={result.kind} role="region" aria-label={`${result.targetName} ${suffix}`}>
        <div className="td-sim-head">
          <h4>
            {result.kind === 'combo-only' && <span className="td-badge is-warn">需组合</span>}
            {result.kind === 'unsimulatable' && <span className="td-badge">{result.badge}</span>}
            <span>{`${result.targetName} · ${suffix}`}</span>
          </h4>
          <button type="button" className="td-sim-close" onClick={onClose} aria-label={`收起 ${result.targetName} 试算`}>收起</button>
        </div>
        <p className="td-sim-note">
          {result.kind === 'combo-only' ? <NumWrappedText text={result.message} />
            : result.kind === 'age-too-early' ? `${result.targetName}最早可在${earliestLabel}试算。`
            : result.reason}
        </p>
        <div className="td-sim-actions">
          {result.kind === 'age-too-early' && (
            <button type="button" className="ds-cta-primary" data-t="sim-switch-age" onClick={() => onSwitchAge(result.earliestAge)}>{`改为${earliestLabel}`}</button>
          )}
          <Link className="ds-cta-secondary" to={result.detailHref}>{`查看${result.targetName}资料`}</Link>
        </div>
      </div>
    );
  }

  const ageLabel = AGE_ZH[result.simAge] ?? `第 ${result.simAge} 时代`;
  const prereqSentence = result.prereqNames.length > 0 ? `研究前已选${result.prereqNames.join('、')}，研究后只加${tech.zh}。` : `研究前无手选科技，研究后只加${tech.zh}。`;
  const costText = formatResearchSummaryCost(result.researchSummary.cost, result.researchSummary.baseCost, result.researchSummary.state, result.researchSummary.allFree);
  const targetAttr = `${result.targetKind}${result.targetId}`;
  const toolSelector = `[data-t="inline-sim-tool-link"][data-target="${targetAttr}"]`;

  return (
    <div className="td-sim-panel ds-subcard" data-t="inline-sim-panel" data-state="ready" role="region" aria-label={`${result.targetName} 近似试算`}>
      <div className="td-sim-head">
        <div className="td-sim-title-wrap">
          <h4>{`${result.targetName} · 近似试算`}</h4>
          <span className="td-badge nw">{result.autoAge ? `最早可用 ${ageLabel}` : `${result.civZh} · ${ageLabel}`}</span>
        </div>
        <button type="button" className="td-sim-close" onClick={onClose} aria-label={`收起 ${result.targetName} 试算`}>收起</button>
      </div>
      {result.noChange && <p className="td-sim-note">本次试算无变化</p>}
      <div className="td-sim-table-wrap">
        <table className="td-sim-table">
          <thead><tr><th scope="col">属性</th><th scope="col">研究前</th><th scope="col">研究后</th><th scope="col">变化</th></tr></thead>
          <tbody>
            {result.rows.map((row) => (
              <tr key={row.key} data-t="inline-sim-row" data-stat={row.key}>
                <th scope="row">{row.label}</th>
                <td className="num nw">{row.beforeText}</td>
                <td className="num nw td-sim-after">{row.afterText}</td>
                <td className="td-sim-delta">
                  <span className="num nw">{row.deltaText}</span>
                  {row.pctText && <>{' '}<span className="td-sim-pct num nw">{`（${row.pctText}）`}</span></>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="td-kicker">{prereqSentence}</p>
      {result.notes.map((note) => <p className="td-kicker" key={note}>{note}</p>)}
      <div className="td-sim-foot">
        <div className="td-sim-cost-meta" data-t="inline-sim-cost">
          <span className="num nw">{`${result.researchCount} 项研究`}</span><span> · </span>
          <NumWrappedText text={costText} /><span> · </span>
          <span className="num nw">{`目录共 ${result.totalTime} 秒`}</span>
        </div>
        <Link className="ds-cta-primary td-sim-tool-btn" to={result.toolHref} data-t="inline-sim-tool-link" data-target={targetAttr} onClick={(e) => onLeaveWithAnchor(toolSelector, e)}>
          <span>{result.toolKind === 'unit' ? '打开科技模拟器' : '打开建筑模拟器'}</span><Icon name="arrow-right" />
        </Link>
      </div>
    </div>
  );
}
