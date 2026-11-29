/**
 * Issue 1563 / Issue 1564 / Issue 1565: Objective civilization capability evaluation section for #/compare.
 * Coordinates Land 7-axis (6 slices) and independent Naval 6-axis (3 lazy-loaded slices) with:
 * - Zero static bundle impact on default land #/compare (React.lazy CompareNavalBoard + dynamic useNavalEvaluation);
 * - Optional NavalBoardComponent injection for synchronous React 18 renderToStaticMarkup SSR/unit testing;
 * - Theater-isolated expanded axis states, dual fallback notices, skeletons, and error recovery cards.
 */
import { Fragment, lazy, Suspense, useState, type ComponentType } from 'react';
import { Link } from 'react-router-dom';
import { useCivEvaluation } from '../../../data/civEvaluation';
import { useNavalEvaluation } from '../../../data/useNavalEvaluation';
import { buildLandRubric, buildNavalRubric, EVAL_AGE_ZH, EVAL_GOLD_ZH, formatEvalDelta } from '../../../domain/civEvaluationMeta';
import type {
  AxisStatus,
  CivEvaluationData,
  EvalAge,
  EvalTheater,
  GoldState,
  LandAxisKey,
  NavalAxisKey,
  NavalEvaluationData,
} from '../../../domain/civEvaluationTypes';
import type { Civ } from '../../../domain/types';
import { CivIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import { RatingHelp } from '../../../shared/ui/RatingHelp';
import { Radar } from '../../../shared/ui/widgets';
import { DATA_SOURCES } from '../../../shared/utils/dataInfo';
import {
  CompareEvalControls,
  CompareEvalInvalidNote,
  CompareNavalGoldIgnoredNote,
  CompareSliceBadge,
  CompareSliceSummary,
  CompareTheaterInvalidNote,
} from './CompareEvalControls';
import { EvaluationError, EvaluationSkeleton, NavalEvaluationError, NavalEvaluationSkeleton } from './CompareEvalStates';
import { CompareEvidence } from './CompareEvidence';
import type { CompareNavalBoardProps } from './CompareNavalBoard';
import { CompareRubric } from './CompareRubric';
import './compare-evidence.css';

const LazyCompareNavalBoard = lazy(() => import('./CompareNavalBoard'));

function isLeading(ownStatus: AxisStatus, otherStatus: AxisStatus, ownScore: number, otherScore: number): boolean {
  if (ownStatus !== 'ok') return false;
  if (otherStatus !== 'ok') return true;
  return Math.round(ownScore * 10) > Math.round(otherScore * 10);
}

function EvalCivHead({ civ, side }: { civ: Civ; side: 'a' | 'b' }) {
  return (
    <th className={side === 'a' ? 'compare-side-a' : 'compare-side-b'}>
      <Link className="ctx-civ-link compare-civ-link" to={`/civ/${civ.en}`}>
        <CivIcon c={civ} />
        <span>{civ.zh}</span>
      </Link>
    </th>
  );
}

function ScoreCell({
  score,
  status,
  leading,
  side,
  goldState,
  delta,
}: {
  score: number;
  status: AxisStatus;
  leading: boolean;
  side: 'a' | 'b';
  goldState: GoldState;
  delta?: number | null;
}) {
  if (status === 'locked') {
    return (
      <td className="compare-score-cell">
        <span className="compare-empty-state">未解锁</span>
      </td>
    );
  }
  if (status === 'no-free-unit') {
    return (
      <td className="compare-score-cell">
        <span className="compare-empty-state is-nofree">
          <span className="compare-nofree-dash">—</span>
          <span className="compare-nofree-paren">（</span>
          <span className="compare-nofree-label">无免金单位</span>
          <span className="compare-nofree-paren">）</span>
        </span>
      </td>
    );
  }
  const cls = `compare-score num nw${leading ? ` compare-higher compare-higher-${side}` : ''}`;
  if (goldState !== 'none' || delta === null || delta === undefined) {
    return (
      <td className="compare-score-cell">
        <span className={cls}>{score.toFixed(1)}</span>
      </td>
    );
  }
  const fd = formatEvalDelta(delta);
  return (
    <td className="compare-score-cell">
      <span className="compare-score-wrap">
        <span className={cls}>{score.toFixed(1)}</span>
        <span className={`compare-delta num nw is-${fd.kind}`} aria-label={fd.ariaLabel}>
          <span className="compare-delta-paren">(</span>
          {fd.text}
          <span className="compare-delta-paren">)</span>
        </span>
      </span>
    </td>
  );
}

/** Pure presentational land board (compatible with SSR renderToStaticMarkup and standalone rendering). */
export function CompareEvaluationBoard({
  a,
  b,
  data,
  expanded: controlledExpanded,
  onToggleAxis,
}: {
  a: Civ;
  b: Civ;
  data: CivEvaluationData;
  expanded?: Partial<Record<LandAxisKey, boolean>>;
  onToggleAxis?: (key: LandAxisKey) => void;
}) {
  const [localExpanded, setLocalExpanded] = useState<Partial<Record<LandAxisKey, boolean>>>({});
  const expanded = controlledExpanded ?? localExpanded;
  const toggleAxis = (key: LandAxisKey) => {
    if (onToggleAxis) onToggleAxis(key);
    else setLocalExpanded((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const entryA = data.civs[a.en];
  const entryB = data.civs[b.en];
  if (!entryA || !entryB) return null;

  const { age, goldState } = data.meta.slice;
  const isNoneGold = goldState === 'none';

  return (
    <div className="compare-board">
      <section className="compare-scores" aria-labelledby="compare-scores-title">
        <div className="compare-scores-head">
          <h3 id="compare-scores-title">
            陆战 <span className="num nw">7</span> 维能力对照
          </h3>
          {isNoneGold ? (
            <span className="compare-scores-hint">
              <span className="compare-scores-hint-desktop">括号内为较同年代黄金充足态变化（+ 抬升 / − 回落 / 0.0 持平）；点击维度核对零金单位与前置条件</span>
              <span className="compare-scores-hint-mobile">次行为较同年代黄金充足态变化（+ 抬升 / − 回落）；点击维度核对零金单位与前置条件</span>
            </span>
          ) : (
            <span className="compare-scores-hint">点击任一维度展开当前时代双文明客观证据</span>
          )}
        </div>
        <table id="ctab">
          <tbody>
            <tr>
              <th>维度</th>
              <EvalCivHead civ={a} side="a" />
              <EvalCivHead civ={b} side="b" />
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
                        <span className="compare-axis-toggle">
                          <span className="compare-axis-toggle-text">{isOpen ? '收起' : '证据'}</span>
                          <Icon name={isOpen ? 'chevron-up' : 'chevron-down'} className="ic" />
                        </span>
                      </button>
                    </td>
                    <ScoreCell
                      score={sa}
                      status={statusA}
                      leading={isLeading(statusA, statusB, sa, sb)}
                      side="a"
                      goldState={goldState}
                      delta={entryA.deltas?.[index]}
                    />
                    <ScoreCell
                      score={sb}
                      status={statusB}
                      leading={isLeading(statusB, statusA, sb, sa)}
                      side="b"
                      goldState={goldState}
                      delta={entryB.deltas?.[index]}
                    />
                  </tr>
                  {isOpen && (
                    <CompareEvidence panelId={panelId} axis={axis} axisIndex={index} goldState={goldState} a={a} b={b} entryA={entryA} entryB={entryB} />
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </section>
      <div className="compare-radar">
        <h3 className="compare-radar-title">
          陆战 <span className="num nw">7</span> 轴雷达
        </h3>
        <Radar
          id="crd"
          axes={data.axes.map((axis) => axis.zh)}
          series={[
            { label: a.zh, values: entryA.scores },
            { label: b.zh, values: entryB.scores },
          ]}
          label={`${EVAL_AGE_ZH[age]} · ${EVAL_GOLD_ZH[goldState]} 陆战 7 轴客观能力模型指数雷达，不是胜率或精确战力`}
        />
        <p className="compare-legend" data-testid="compare-legend">
          <span>
            <span className="compare-swatch compare-swatch-a" aria-hidden="true" />
            琥珀 = 文明 A「{a.zh}」
          </span>
          <span>
            <span className="compare-swatch compare-swatch-b" aria-hidden="true" />
            蓝色 = 文明 B「{b.zh}」
          </span>
        </p>
        <p className="compare-radar-note">
          {isNoneGold ? (
            <>
              {EVAL_AGE_ZH[age]} · 后期缺金（无贸易线）· 陆战 <span className="num nw">7</span> 维（空轴归 <span className="num nw">0</span>）
            </>
          ) : (
            <>
              {EVAL_AGE_ZH[age]} · 黄金充足 · 陆战 <span className="num nw">7</span> 维（模型指数 <span className="num nw">0–10</span>）
            </>
          )}
        </p>
      </div>
    </div>
  );
}

export function CompareEvaluation({
  a,
  b,
  theater = 'land',
  age = 4,
  goldState = 'full',
  evalInvalidNote = false,
  theaterInvalidNote = false,
  navalGoldIgnoredNote = false,
  onSliceChange,
  initialData,
  initialNavalData,
  NavalBoardComponent = LazyCompareNavalBoard,
}: {
  a: Civ;
  b: Civ;
  theater?: EvalTheater;
  age?: EvalAge;
  goldState?: GoldState;
  evalInvalidNote?: boolean;
  theaterInvalidNote?: boolean;
  navalGoldIgnoredNote?: boolean;
  onSliceChange?: (next: Partial<{ theater: EvalTheater; age: EvalAge; gold: GoldState }>) => void;
  initialData?: CivEvaluationData;
  initialNavalData?: NavalEvaluationData;
  NavalBoardComponent?: ComponentType<CompareNavalBoardProps>;
}) {
  const isNaval = theater === 'naval';
  const { data: landData, error: landError, retry: retryLand } = useCivEvaluation({ age, goldState, enabled: !isNaval }, initialData);
  const { data: navalData, error: navalError, retry: retryNaval } = useNavalEvaluation(age, isNaval, initialNavalData);
  const [basisOpen, setBasisOpen] = useState(false);
  const [expandedLand, setExpandedLand] = useState<Partial<Record<LandAxisKey, boolean>>>({});
  const [expandedNaval, setExpandedNaval] = useState<Partial<Record<NavalAxisKey, boolean>>>({});

  const activeData = isNaval ? navalData : landData;
  const patch = activeData?.meta.patch ?? String(DATA_SOURCES.patch?.build ?? '');
  const patchDate = String(DATA_SOURCES.patch?.date ?? '');
  const rubric = isNaval
    ? (navalData?.rubric ?? buildNavalRubric(patch, patchDate, age))
    : (landData?.rubric ?? buildLandRubric(patch, patchDate, { age, goldState, theater: 'land' }));

  const toggleLandAxis = (key: LandAxisKey) => {
    setExpandedLand((prev) => ({ ...prev, [key]: !prev[key] }));
  };
  const toggleNavalAxis = (key: NavalAxisKey) => {
    setExpandedNaval((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  return (
    <section className="compare-eval" id="compare-eval" aria-labelledby="compare-eval-title">
      <div className="compare-eval-head ratehead">
        <h2 id="compare-eval-title" className="compare-section-title" tabIndex={-1}>
          {isNaval ? (
            <>
              客观能力评估（海战 <span className="num nw">6</span> 维）
            </>
          ) : (
            <>
              客观能力评估（陆战 <span className="num nw">7</span> 维）
            </>
          )}
        </h2>
        <span className="compare-data-badge">
          <Icon name="database" className="ic" />
          DE <span className="num nw">{patch}</span> 数据派生
        </span>
        <CompareSliceBadge theater={theater} age={age} goldState={goldState} />
        <RatingHelp patch={patch} />
      </div>
      <CompareEvalControls theater={theater} age={age} goldState={goldState} onSliceChange={onSliceChange} />
      <CompareTheaterInvalidNote visible={theaterInvalidNote} />
      <CompareNavalGoldIgnoredNote visible={navalGoldIgnoredNote} />
      <CompareEvalInvalidNote visible={evalInvalidNote} theater={theater} />
      <div className="compare-basis" data-testid="compare-rating-basis">
        <div className="compare-basis-bar">
          <p className="compare-summary" data-testid="compare-rating-summary">
            <CompareSliceSummary patch={patch} theater={theater} age={age} goldState={goldState} />
          </p>
          <button
            type="button"
            className="compare-basis-toggle"
            aria-expanded={basisOpen}
            aria-controls="compare-basis-full"
            onClick={() => setBasisOpen((open) => !open)}
          >
            <span>{basisOpen ? '收起完整计算口径' : '查看完整计算口径'}</span>
            <Icon name={basisOpen ? 'chevron-up' : 'chevron-down'} className="ic" />
          </button>
        </div>
        {basisOpen && <CompareRubric rubric={rubric} civCount={activeData?.meta.civCount ?? 56} />}
      </div>
      {isNaval ? (
        navalError && !navalData ? (
          <NavalEvaluationError age={age} onRetry={retryNaval} onSwitchLand={onSliceChange ? () => onSliceChange({ theater: 'land' }) : undefined} />
        ) : navalData ? (
          <Suspense fallback={<NavalEvaluationSkeleton age={age} />}>
            <NavalBoardComponent a={a} b={b} data={navalData} expanded={expandedNaval} onToggleAxis={toggleNavalAxis} />
          </Suspense>
        ) : (
          <NavalEvaluationSkeleton age={age} />
        )
      ) : landError && !landData ? (
        <EvaluationError
          age={age}
          goldState={goldState}
          onRetry={retryLand}
          onResetDefault={onSliceChange ? () => onSliceChange({ age: 4, gold: 'full' }) : undefined}
        />
      ) : landData ? (
        <CompareEvaluationBoard a={a} b={b} data={landData} expanded={expandedLand} onToggleAxis={toggleLandAxis} />
      ) : (
        <EvaluationSkeleton age={age} goldState={goldState} />
      )}
    </section>
  );
}
