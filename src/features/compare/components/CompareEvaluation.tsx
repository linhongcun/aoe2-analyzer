/**
 * Issue 1563 / Issue 1564 / Issue 1565: Objective civilization capability evaluation section for #/compare.
 */
import { lazy, Suspense, useState, type ComponentType } from 'react';
import { useCivEvaluation } from '../../../data/civEvaluation';
import { useNavalEvaluation } from '../../../data/useNavalEvaluation';
import { buildLandRubric, buildNavalRubric, EVAL_AGE_ZH } from '../../../domain/civEvaluationMeta';
import { buildLandRadarModel } from '../../../domain/compareRadar';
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
import { Icon } from '../../../shared/ui/Icon';
import { RatingHelp } from '../../../shared/ui/RatingHelp';
import { Radar } from '../../../shared/ui/widgets';
import { DATA_SOURCES } from '../../../shared/utils/dataInfo';
import { EvalRadarLegend, EvalScoreTable } from './CompareBoardShared';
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

const landEmptyProps = (status: AxisStatus) =>
  status === 'locked'
    ? ({ emptyKind: 'locked' as const, emptyLabel: '未解锁' } as const)
    : status === 'no-free-unit'
      ? ({ emptyKind: 'dash' as const, emptyLabel: '无免金单位' } as const)
      : {};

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
  const toggleAxis = (key: LandAxisKey) => (onToggleAxis ? onToggleAxis(key) : setLocalExpanded((prev) => ({ ...prev, [key]: !prev[key] })));

  const entryA = data.civs[a.en];
  const entryB = data.civs[b.en];
  if (!entryA || !entryB) return null;

  const { age, goldState } = data.meta.slice;
  const isNoneGold = goldState === 'none';
  const radarModel = buildLandRadarModel({ a, b, data });
  const hasSingleEmpty = radarModel.singleEmptyA.length > 0 || radarModel.singleEmptyB.length > 0;
  const dirLabel = (
    <>
      <span className="compare-radar-dir-desktop">左侧对照表</span>
      <span className="compare-radar-dir-mobile">上方对照表</span>
    </>
  );

  return (
    <div className="compare-board">
      <section className="compare-scores" aria-labelledby="compare-scores-title">
        <div className="compare-scores-head ds-row-wrap-between">
          <h3 id="compare-scores-title">
            陆战 <span className="num nw">7</span> 维能力对照
          </h3>
          {isNoneGold ? (
            <span className="compare-scores-hint ds-muted-xs">
              <span className="compare-scores-hint-desktop">括号内为较同年代黄金充足态变化（+ 抬升 / − 回落 / 0.0 持平）；点击维度核对零金单位与前置条件</span>
              <span className="compare-scores-hint-mobile">次行为较同年代黄金充足态变化（+ 抬升 / − 回落）；点击维度核对零金单位与前置条件</span>
            </span>
          ) : (
            <span className="compare-scores-hint ds-muted-xs">点击任一维度展开当前时代双文明客观证据</span>
          )}
        </div>
        <EvalScoreTable
          a={a}
          b={b}
          axes={data.axes}
          scoresA={entryA.scores}
          scoresB={entryB.scores}
          statusA={(k) => entryA.axes[k].status}
          statusB={(k) => entryB.axes[k].status}
          emptyProps={(st) => landEmptyProps(st as AxisStatus)}
          expanded={expanded}
          onToggle={toggleAxis}
          deltaA={isNoneGold ? (i) => entryA.deltas?.[i] : undefined}
          deltaB={isNoneGold ? (i) => entryB.deltas?.[i] : undefined}
          renderEvidence={(axis, index, panelId) => (
            <CompareEvidence panelId={panelId} axis={axis} axisIndex={index} goldState={goldState} a={a} b={b} entryA={entryA} entryB={entryB} />
          )}
        />
      </section>
      <div className="compare-radar">
        <h3 className="compare-radar-title">
          陆战 <span className="num nw">{radarModel.axisCount}</span> 轴{radarModel.isDynamic && !radarModel.isFallback7 ? '有效' : ''}雷达
        </h3>
        <Radar
          id="crd"
          axes={radarModel.axes}
          series={radarModel.series}
          label={radarModel.ariaLabel}
          showVertexDots={radarModel.showVertexDots}
          emptySideBadges={radarModel.emptySideBadges}
        />
        <EvalRadarLegend a={a} b={b} showEmpty={radarModel.hasEmptyLegend} />
        <p className="compare-radar-note ds-muted-xs" data-testid="compare-radar-note">
          {isNoneGold ? (
            radarModel.isFallback7 ? (
              <>
                {EVAL_AGE_ZH[age]} · 后期缺金（无贸易线）· 有效轴不足 <span className="num nw">3 维</span>，已回退固定 <span className="num nw">7 轴</span>
                （模型指数 <span className="num nw">0–10</span>）
              </>
            ) : (
              <>
                {EVAL_AGE_ZH[age]} · 后期缺金（无贸易线）· 仅绘双方任一有效的 <span className="num nw">{radarModel.axisCount} 轴</span>（模型指数{' '}
                <span className="num nw">0–10</span>）
              </>
            )
          ) : (
            <>
              {EVAL_AGE_ZH[age]} · 黄金充足 · 陆战 <span className="num nw">7</span> 维（模型指数 <span className="num nw">0–10</span>）
            </>
          )}
        </p>
        {isNoneGold && (radarModel.hiddenAxes.length > 0 || hasSingleEmpty || radarModel.isFallback7) && (
          <div className="compare-radar-hidden-note ds-surface-2 ds-text2-xs" data-testid="compare-radar-hidden-note">
            <Icon name="info" className="ic" />
            <div className="compare-radar-hidden-copy">
              {radarModel.hiddenAxes.length > 0 && (
                <p>
                  已暂隐{radarModel.hiddenHasLocked ? '双方均未解锁或无免金单位的' : '双方均无免金单位的'}{' '}
                  <span className="num nw">{radarModel.hiddenAxes.length} 轴</span>：{radarModel.hiddenAxes.map((axis) => axis.zh).join('、')}；完整{' '}
                  <span className="num nw">7 维</span>空态与原因请展开{dirLabel}查看。
                </p>
              )}
              {hasSingleEmpty && (
                <p>
                  单边空态：
                  {radarModel.singleEmptyA.length > 0 && `${a.zh}「${radarModel.singleEmptyA.join('、')}」`}
                  {radarModel.singleEmptyA.length > 0 && radarModel.singleEmptyB.length > 0 && '、'}
                  {radarModel.singleEmptyB.length > 0 && `${b.zh}「${radarModel.singleEmptyB.join('、')}」`}
                  无免金单位（跨轴虚线跳过，非 <span className="num nw">0.0</span> 分）。
                </p>
              )}
              {radarModel.isFallback7 && (
                <p>
                  无免金单位轴以空心环标示（非 <span className="num nw">0.0</span> 分）；完整 <span className="num nw">7 维</span>空态与原因请展开
                  {dirLabel}查看。
                </p>
              )}
            </div>
          </div>
        )}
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

  return (
    <section className="compare-eval" id="compare-eval" aria-labelledby="compare-eval-title">
      <div className="compare-eval-head ratehead ds-row-wrap">
        <h2 id="compare-eval-title" className="compare-section-title" tabIndex={-1}>
          客观能力评估（{isNaval ? '海战 ' : '陆战 '}
          <span className="num nw">{isNaval ? 6 : 7}</span> 维）
        </h2>
        <span className="compare-data-badge ds-surface-2 ds-inline-sm ds-field-label">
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
      <div className="compare-basis ds-subcard" data-testid="compare-rating-basis">
        <div className="compare-basis-bar ds-row-between">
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
            <NavalBoardComponent
              a={a}
              b={b}
              data={navalData}
              expanded={expandedNaval}
              onToggleAxis={(key) => setExpandedNaval((prev) => ({ ...prev, [key]: !prev[key] }))}
            />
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
        <CompareEvaluationBoard
          a={a}
          b={b}
          data={landData}
          expanded={expandedLand}
          onToggleAxis={(key) => setExpandedLand((prev) => ({ ...prev, [key]: !prev[key] }))}
        />
      ) : (
        <EvaluationSkeleton age={age} goldState={goldState} />
      )}
    </section>
  );
}
