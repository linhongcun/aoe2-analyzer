/**
 * Issue 1565: Pure presentational 6-axis naval evaluation board (table + hexagonal Radar + expandable evidence).
 * Exported both as default (for React.lazy code splitting) and named CompareNavalBoard
 * (for direct synchronous SSR renderToStaticMarkup and unit test injection).
 */
import { Fragment, useState } from 'react';
import { Link } from 'react-router-dom';
import { EVAL_AGE_ZH } from '../../../domain/civEvaluationMeta';
import type { NavalAxisKey, NavalAxisStatus, NavalEvaluationData } from '../../../domain/civEvaluationTypes';
import type { Civ } from '../../../domain/types';
import { CivIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import { Radar } from '../../../shared/ui/widgets';
import { CompareNavalEvidence } from './CompareNavalEvidence';

export interface CompareNavalBoardProps {
  a: Civ;
  b: Civ;
  data: NavalEvaluationData;
  expanded?: Partial<Record<NavalAxisKey, boolean>>;
  onToggleAxis?: (key: NavalAxisKey) => void;
}

function isNavalLeading(ownStatus: NavalAxisStatus, otherStatus: NavalAxisStatus, ownScore: number, otherScore: number): boolean {
  if (ownStatus !== 'ok') return false;
  if (otherStatus !== 'ok') return true;
  return Math.round(ownScore * 10) > Math.round(otherScore * 10);
}

function NavalCivHead({ civ, side }: { civ: Civ; side: 'a' | 'b' }) {
  return (
    <th className={side === 'a' ? 'compare-side-a' : 'compare-side-b'}>
      <Link className="ctx-civ-link compare-civ-link" to={`/civ/${civ.en}`}>
        <CivIcon c={civ} />
        <span>{civ.zh}</span>
      </Link>
    </th>
  );
}

function NavalScoreCell({ score, status, leading, side }: { score: number; status: NavalAxisStatus; leading: boolean; side: 'a' | 'b' }) {
  if (status === 'age-locked') {
    return (
      <td className="compare-score-cell">
        <span className="compare-empty-state ds-center ds-field-label">未解锁</span>
      </td>
    );
  }
  if (status === 'missing-line') {
    return (
      <td className="compare-score-cell">
        <span className="compare-empty-state is-nofree ds-center ds-field-label">
          <span className="compare-nofree-dash">—</span>
          <span className="compare-nofree-paren">（</span>
          <span className="compare-nofree-label">无此舰种</span>
          <span className="compare-nofree-paren">）</span>
        </span>
      </td>
    );
  }
  const cls = `compare-score num nw${leading ? ` compare-higher compare-higher-${side}` : ''}`;
  return (
    <td className="compare-score-cell">
      <span className={cls}>{score.toFixed(1)}</span>
    </td>
  );
}

export function CompareNavalBoard({ a, b, data, expanded: controlledExpanded, onToggleAxis }: CompareNavalBoardProps) {
  const [localExpanded, setLocalExpanded] = useState<Partial<Record<NavalAxisKey, boolean>>>({});
  const expanded = controlledExpanded ?? localExpanded;
  const toggleAxis = (key: NavalAxisKey) => {
    if (onToggleAxis) onToggleAxis(key);
    else setLocalExpanded((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const entryA = data.civs[a.en];
  const entryB = data.civs[b.en];
  if (!entryA || !entryB) return null;

  const { age } = data.meta.slice;
  const hasEmptyAxis = data.axes.some((ax) => entryA.axes[ax.key].status !== 'ok' || entryB.axes[ax.key].status !== 'ok');

  return (
    <div className="compare-board is-naval" data-testid="compare-naval-board">
      <section className="compare-scores" aria-labelledby="compare-scores-title">
        <div className="compare-scores-head ds-row-wrap-between">
          <h3 id="compare-scores-title">
            海战 <span className="num nw">6</span> 维能力对照
          </h3>
          <span className="compare-scores-hint ds-muted-xs">点击任一维度展开当前时代双文明舰船证据</span>
        </div>
        <table id="ctab">
          <tbody>
            <tr>
              <th>维度</th>
              <NavalCivHead civ={a} side="a" />
              <NavalCivHead civ={b} side="b" />
            </tr>
            {data.axes.map((axis, index) => {
              const sa = entryA.scores[index] ?? 0;
              const sb = entryB.scores[index] ?? 0;
              const statusA = entryA.axes[axis.key].status;
              const statusB = entryB.axes[axis.key].status;
              const isOpen = !!expanded[axis.key];
              const panelId = `compare-ev-panel-${axis.key}`;
              return (
                <Fragment key={axis.key}>
                  <tr data-axis={axis.key} className={isOpen ? 'is-expanded' : undefined}>
                    <td>
                      <button type="button" className="compare-axis-btn" aria-expanded={isOpen} aria-controls={panelId} onClick={() => toggleAxis(axis.key)}>
                        <span className="compare-axis-name">{axis.zh}</span>
                        <span className="compare-axis-toggle ds-inline-sm ds-field-label">
                          <span className="compare-axis-toggle-text">{isOpen ? '收起' : '证据'}</span>
                          <Icon name={isOpen ? 'chevron-up' : 'chevron-down'} className="ic" />
                        </span>
                      </button>
                    </td>
                    <NavalScoreCell score={sa} status={statusA} leading={isNavalLeading(statusA, statusB, sa, sb)} side="a" />
                    <NavalScoreCell score={sb} status={statusB} leading={isNavalLeading(statusB, statusA, sb, sa)} side="b" />
                  </tr>
                  {isOpen && <CompareNavalEvidence panelId={panelId} axis={axis} a={a} b={b} entryA={entryA} entryB={entryB} />}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </section>
      <div className="compare-radar">
        <h3 className="compare-radar-title">
          海战 <span className="num nw">6</span> 轴雷达
        </h3>
        <Radar
          id="crd"
          axes={data.axes.map((axis) => axis.radarLines ?? axis.zh)}
          series={[
            { label: a.zh, values: entryA.scores },
            { label: b.zh, values: entryB.scores },
          ]}
          label={`${EVAL_AGE_ZH[age]} · 海战 6 轴客观能力模型指数雷达，不是胜率或精确战力`}
        />
        <p className="compare-legend ds-wrap ds-muted-sm" data-testid="compare-legend">
          <span>
            <span className="compare-swatch compare-swatch-a" aria-hidden="true" />
            琥珀 = 文明 A「{a.zh}」
          </span>
          <span>
            <span className="compare-swatch compare-swatch-b" aria-hidden="true" />
            蓝色 = 文明 B「{b.zh}」
          </span>
        </p>
        <p className="compare-radar-note ds-muted-xs" data-testid="compare-radar-note">
          {hasEmptyAxis ? (
            <>
              {EVAL_AGE_ZH[age]} · 海战 <span className="num nw">6</span> 维（空轴归 <span className="num nw">0</span>）
            </>
          ) : (
            <>
              {EVAL_AGE_ZH[age]} · 海战 <span className="num nw">6</span> 维（模型指数 <span className="num nw">0–10</span>）
            </>
          )}
        </p>
      </div>
    </div>
  );
}

export default CompareNavalBoard;
