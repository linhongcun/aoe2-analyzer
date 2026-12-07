/**
 * Issue 1565: Pure presentational 6-axis naval evaluation board (table + hexagonal Radar + expandable evidence).
 */
import { useState } from 'react';
import { EVAL_AGE_ZH } from '../../../domain/civEvaluationMeta';
import type { NavalAxisKey, NavalAxisStatus, NavalEvaluationData } from '../../../domain/civEvaluationTypes';
import type { Civ } from '../../../domain/types';
import { Radar } from '../../../shared/ui/widgets';
import { EvalRadarLegend, EvalScoreTable } from './CompareBoardShared';
import { CompareNavalEvidence } from './CompareNavalEvidence';

export interface CompareNavalBoardProps {
  a: Civ;
  b: Civ;
  data: NavalEvaluationData;
  expanded?: Partial<Record<NavalAxisKey, boolean>>;
  onToggleAxis?: (key: NavalAxisKey) => void;
}

const navalEmptyProps = (status: NavalAxisStatus) =>
  status === 'age-locked'
    ? ({ emptyKind: 'locked' as const, emptyLabel: '未解锁' } as const)
    : status === 'missing-line'
      ? ({ emptyKind: 'dash' as const, emptyLabel: '无此舰种' } as const)
      : {};

export function CompareNavalBoard({ a, b, data, expanded: controlledExpanded, onToggleAxis }: CompareNavalBoardProps) {
  const [localExpanded, setLocalExpanded] = useState<Partial<Record<NavalAxisKey, boolean>>>({});
  const expanded = controlledExpanded ?? localExpanded;
  const toggleAxis = (key: NavalAxisKey) => (onToggleAxis ? onToggleAxis(key) : setLocalExpanded((prev) => ({ ...prev, [key]: !prev[key] })));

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
        <EvalScoreTable
          a={a}
          b={b}
          axes={data.axes}
          scoresA={entryA.scores}
          scoresB={entryB.scores}
          statusA={(k) => entryA.axes[k].status}
          statusB={(k) => entryB.axes[k].status}
          emptyProps={(st) => navalEmptyProps(st as NavalAxisStatus)}
          expanded={expanded}
          onToggle={toggleAxis}
          renderEvidence={(axis, _i, panelId) => <CompareNavalEvidence panelId={panelId} axis={axis} a={a} b={b} entryA={entryA} entryB={entryB} />}
        />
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
        <EvalRadarLegend a={a} b={b} />
        <p className="compare-radar-note ds-muted-xs" data-testid="compare-radar-note">
          {EVAL_AGE_ZH[age]} · 海战 <span className="num nw">6</span> 维（
          {hasEmptyAxis ? (
            <>
              空轴归 <span className="num nw">0</span>
            </>
          ) : (
            <>
              模型指数 <span className="num nw">0–10</span>
            </>
          )}
          ）
        </p>
      </div>
    </div>
  );
}

export default CompareNavalBoard;
