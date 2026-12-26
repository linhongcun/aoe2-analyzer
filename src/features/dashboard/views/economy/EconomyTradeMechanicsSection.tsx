/** DE 188329 team trade mechanics reference table (#dash-econ-trade, issue 2643). */
import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import type { Core } from '../../../../data/core';
import { civs } from '../../../../data';
import { buildTeamTradeMechanics } from '../../../../domain/dashboardTradeMechanics';
import type { Trees } from '../../../../domain/types';
import { Icon } from '../../../../shared/ui/Icon';
import { Num, NumText } from './economyShared';

export function EconomyTradeMechanicsSection({
  core,
  trees,
  treesPending,
  treesError,
  onRetryTrees,
}: {
  readonly core: Core;
  readonly trees: Trees | null;
  readonly treesPending: boolean;
  readonly treesError: boolean;
  readonly onRetryTrees: () => void;
}) {
  const rows = useMemo(() => buildTeamTradeMechanics(civs, core, trees), [core, trees]);

  return (
    <section id="dash-econ-trade" className="econ-subblock ds-grid" aria-labelledby="dash-econ-trade-title">
      <div className="econ-subhead">
        <div>
          <h3 id="dash-econ-trade-title" tabIndex={-1}>
            <Icon name="store" />
            <span className="econ-heading-text">团战商路与市场固定机制（DE <Num>188329</Num>）</span>
          </h3>
          <p>
            仅作固定机制查阅，不估算动态贸易金率；篷车移速按数据 <Num>+20%</Num> 口径展示，与上方单挑金源严格分栏。
          </p>
        </div>
        <span className="dash-count-pill num nw">{rows.length} 项机制</span>
      </div>

      {treesError && (
        <div className="dash-fallback-banner" role="status">
          <Icon name="info" />
          <p>科技树暂未加载，篷车「可研究文明暂未核实」；其余固定机制仍可查阅。</p>
          <button type="button" className="btn btn-secondary" onClick={onRetryTrees}>
            重试科技树
          </button>
        </div>
      )}
      {!treesError && treesPending && (
        <p className="econ-inline-note ds-inset ds-text2-xs" role="status">
          正在核实科技树可用文明，当前篷车显示「可研究文明暂未核实」。
        </p>
      )}

      <div className="econ-trade-table-wrap ds-surface">
        <table className="econ-trade-table">
          <thead>
            <tr>
              <th scope="col">机制</th>
              <th scope="col">归属 / 阶段</th>
              <th scope="col">费用 / 可用</th>
              <th scope="col">效果与口径</th>
              <th scope="col">详情</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id} data-trade-mechanic-id={row.id}>
                <th scope="row">
                  <span className="econ-trade-kind">{row.kindLabel}</span>
                  <strong>{row.title}</strong>
                </th>
                <td>
                  <div>{row.ownersLabel}</div>
                  <div className="ds-muted-xs">{row.ageLabel}</div>
                </td>
                <td>
                  <div className="num nw">{row.costLabel}</div>
                  <div className="ds-muted-xs"><NumText text={row.availabilityNote} /></div>
                </td>
                <td>
                  <div><NumText text={row.effectText} /></div>
                  {row.caveat && <p className="ds-muted-xs econ-trade-caveat"><NumText text={row.caveat} /></p>}
                </td>
                <td>
                  <Link className="btn btn-secondary econ-row-btn" to={row.href}>
                    <span className="econ-btn-label">查看详情</span>
                    <Icon name="arrow-right" />
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <ul className="econ-trade-cards ds-grid-sm ds-list-reset" aria-label="团战商路机制卡片列表">
        {rows.map((row) => (
          <li key={row.id} className="econ-trade-card ds-card" data-trade-mechanic-id={row.id}>
            <div className="econ-trade-card-head">
              <span className="econ-trade-kind">{row.kindLabel}</span>
              <strong>{row.title}</strong>
              <span className="ds-muted-xs">{row.ownersLabel} · {row.ageLabel}</span>
            </div>
            <p className="ds-text2-sm"><NumText text={row.effectText} /></p>
            <p className="ds-muted-xs">
              费用：<span className="num nw">{row.costLabel}</span> · <NumText text={row.availabilityNote} />
            </p>
            {row.caveat && <p className="ds-muted-xs econ-trade-caveat"><NumText text={row.caveat} /></p>}
            <Link className="btn btn-secondary econ-row-btn" to={row.href}>
              <span className="econ-btn-label">查看详情</span>
              <Icon name="arrow-right" />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
