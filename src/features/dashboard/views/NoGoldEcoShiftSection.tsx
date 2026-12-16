import { useMemo, useRef } from 'react';
import { civs } from '../../../data';
import type { CivEvaluationState } from '../../../data/civEvaluation';
import { EVAL_AGE_SHORT_ZH } from '../../../domain/civEvaluationMeta';
import type { EvalAge } from '../../../domain/civEvaluationTypes';
import { formatSignedTenth, formatTenth, sliceTopWithTies, type RankedRow } from '../../../domain/dashboardRank';
import { assertCompleteLandSlice, computeNoGoldEcoShift, type NoGoldEcoShiftRow } from '../../../domain/dashboardWindows';
import {
  DashboardCivLink,
  DashboardDeltaVisual,
  DashboardExpandButton,
  DashboardListNote,
  DashboardRankBadge,
  DashboardSliceError,
  DashboardSliceSkeleton,
} from '../components/DashboardPrimitives';
import { DashboardRankBar } from '../components/DashboardRankBar';
import { useDashboardEntryState, useDashboardExpandFocus, useDashboardRetryFocus } from '../components/useDashboardFocus';
import './windows-eco.css';

function ShiftColumnList({ rows }: { rows: readonly RankedRow<NoGoldEcoShiftRow>[] }) {
  return (
    <ol className="nogold-eco-list ds-grid-sm ds-list-reset">
      {rows.map(({ rank, tied, item: row }) => (
        <li key={row.en} className="nogold-eco-item ds-subcard ds-grid-sm" data-nogold-eco-civ={row.en}>
          <div className="nogold-eco-item-top ds-row-wrap-between">
            <span className="nogold-eco-item-who ds-row-wrap">
              <DashboardRankBadge rank={rank} tied={tied} />
              <DashboardCivLink en={row.en} boardId="nogold-eco-shift" />
            </span>
            <DashboardDeltaVisual delta10={row.delta10}>{formatSignedTenth(row.delta10)}</DashboardDeltaVisual>
          </div>
          <div className="nogold-eco-item-bottom ds-row-wrap-between ds-text2-xs">
            <span>
              有金 <span className="num nw">{formatTenth(row.full10)}</span> 至 缺金 <span className="num nw">{formatTenth(row.none10)}</span>
            </span>
          </div>
        </li>
      ))}
    </ol>
  );
}

function validationError(state: CivEvaluationState): string | null {
  if (!state.data) return null;
  try {
    assertCompleteLandSlice(state.data, civs);
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

function sliceFailures(full: CivEvaluationState, none: CivEvaluationState) {
  const failures = [];
  const fullInvalid = validationError(full);
  if (full.error || fullInvalid) failures.push({ state: full, invalid: fullInvalid, label: '满金' });
  const noneInvalid = validationError(none);
  if (none.error || noneInvalid) failures.push({ state: none, invalid: noneInvalid, label: '缺金' });
  return failures;
}
function firstSliceFailure(full: CivEvaluationState, none: CivEvaluationState) {
  return sliceFailures(full, none)[0] ?? null;
}

export default function NoGoldEcoShiftSection({ full, none, age }: { full: CivEvaluationState; none: CivEvaluationState; age: EvalAge }) {
  const [expandedAge, setExpandedAge] = useDashboardEntryState<EvalAge | null>('nogold.eco.expandedAge', null);
  const allTableRef = useRef<HTMLDivElement>(null);
  const expandFocus = useDashboardExpandFocus();
  const expanded = expandedAge === age;
  const ageZh = EVAL_AGE_SHORT_ZH[age];
  const failure = firstSliceFailure(full, none);

  const computed = useMemo(() => {
    if (failure || !full.data || !none.data) return { result: null, computeError: null as string | null };
    try {
      return { result: computeNoGoldEcoShift(full.data, none.data, civs), computeError: null as string | null };
    } catch (error) {
      return { result: null, computeError: error instanceof Error ? error.message : String(error) };
    }
  }, [failure, full.data, none.data]);
  const result = computed.result;
  const markRetryFocus = useDashboardRetryFocus('dash-nogold-eco-title', Boolean(!failure && !computed.computeError && result));

  let body;
  if (failure || computed.computeError) {
    body = (
      <DashboardSliceError
        sliceLabel={`${ageZh}时代经济轴${failure?.label ?? '满金/缺金'}`}
        incomplete={Boolean(failure?.invalid ?? computed.computeError)}
        detail={failure?.invalid ?? computed.computeError}
        onRetry={() => {
          markRetryFocus();
          for (const item of sliceFailures(full, none)) item.state.retry();
        }}
      />
    );
  } else if (!result) {
    body = <DashboardSliceSkeleton label={`${ageZh}时代经济轴缺金变化`} />;
  } else {
    const initialRows = sliceTopWithTies(result.allRanked, 5);
    const shownRows = expanded ? result.allRanked : initialRows;
    body = (
      <>
        <div className="nogold-eco-grid ds-grid-2">
          <article className="nogold-eco-col gains ds-card ds-grid" data-testid="nogold-eco-gains">
            <header className="nogold-eco-col-head ds-row-wrap-between">
              <h3>
                上升最多（<span className="num nw">Δ &gt; 0</span>）
              </h3>
              <span className="nogold-eco-pill gains num nw">{result.gains.length} 国</span>
            </header>
            {result.gains.length === 0 ? (
              <p className="nogold-eco-boundary ds-inset ds-text2-xs">当前时代没有符合条件的文明。</p>
            ) : (
              <>
                <ShiftColumnList rows={result.topGains} />
                {result.gains.length < 5 && (
                  <p className="nogold-eco-boundary ds-inset ds-text2-xs">
                    当前{ageZh}时代仅 <span className="num nw">{result.gains.length} 国</span>缺金经济轴上升，不把负值强塞进上涨榜。
                  </p>
                )}
              </>
            )}
          </article>
          <article className="nogold-eco-col drops ds-card ds-grid" data-testid="nogold-eco-drops">
            <header className="nogold-eco-col-head ds-row-wrap-between">
              <h3>
                下降最多（<span className="num nw">Δ &lt; 0</span>）
              </h3>
              <span className="nogold-eco-pill drops num nw">{result.drops.length} 国</span>
            </header>
            {result.drops.length === 0 ? (
              <p className="nogold-eco-boundary ds-inset ds-text2-xs">当前时代没有符合条件的文明。</p>
            ) : (
              <ShiftColumnList rows={result.topDrops} />
            )}
          </article>
        </div>
        <p className="dash-list-note ds-muted-xs">
          全表按经济轴差值降序，已显示{' '}
          <span className="num nw">
            {shownRows.length} / {result.allRanked.length} 国
          </span>
          。
        </p>
        {expanded && (
          <DashboardRankBar
            title="经济分变化"
            count={result.allRanked.length}
            unit="国"
            conditions={[`${ageZh}时代`, '缺金减有金', '差值降序']}
            onCollapse={() => setExpandedAge(null)}
          />
        )}
        <div ref={allTableRef} className="dash-table-wrap nogold-eco-all-wrap ds-surface" data-testid="nogold-eco-all-table" data-dash-sticky-table>
          <table className="dash-table">
            <thead>
              <tr>
                <th>排名</th>
                <th>文明</th>
                <th className="nogold-eco-split">有金经济分</th>
                <th className="nogold-eco-split">缺金经济分</th>
                <th className="nogold-eco-pair">两期经济分</th>
                <th>经济轴差值</th>
              </tr>
            </thead>
            <tbody>
              {shownRows.map(({ rank, tied, item: row }) => (
                <tr key={row.en} data-en={row.en}>
                  <td>
                    <DashboardRankBadge rank={rank} tied={tied} />
                  </td>
                  <td>
                    <DashboardCivLink en={row.en} boardId="nogold-eco-all" />
                  </td>
                  <td className="nogold-eco-split">
                    <span className="num nw">{formatTenth(row.full10)}</span>
                  </td>
                  <td className="nogold-eco-split">
                    <span className="num nw">{formatTenth(row.none10)}</span>
                  </td>
                  <td className="nogold-eco-pair">
                    <span className="num nw">
                      {formatTenth(row.full10)} 至 {formatTenth(row.none10)}
                    </span>
                  </td>
                  <td>
                    <DashboardDeltaVisual delta10={row.delta10}>{formatSignedTenth(row.delta10)}</DashboardDeltaVisual>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <ol className="dash-mobile-list">
            {shownRows.map(({ rank, tied, item: row }) => (
              <li key={row.en} data-en={row.en}>
                <div className="dash-mobile-head">
                  <DashboardRankBadge rank={rank} tied={tied} />
                  <DashboardCivLink en={row.en} boardId="nogold-eco-all" />
                  <DashboardDeltaVisual delta10={row.delta10}>{formatSignedTenth(row.delta10)}</DashboardDeltaVisual>
                </div>
                <dl>
                  <div>
                    <dt>有金至缺金经济分</dt>
                    <dd className="num nw">
                      {formatTenth(row.full10)} 至 {formatTenth(row.none10)}
                    </dd>
                  </div>
                </dl>
              </li>
            ))}
          </ol>
        </div>
        <div className="dash-table-footer">
          <DashboardExpandButton
            expanded={expanded}
            total={result.allRanked.length}
            initialCount={initialRows.length}
            expandLabel={
              <>
                查看全部 <span className="num nw">{result.allRanked.length} 国</span>经济分变化
              </>
            }
            collapseLabel="收起经济分全榜"
            onToggle={(viaKeyboard) => {
              expandFocus({ resolveContainer: () => allTableRef.current, expanded, viaKeyboard });
              setExpandedAge((current) => (current === age ? null : age));
            }}
          />
        </div>
        <DashboardListNote>
          分数仅反映同一时代 <span className="num nw">{civs.length} 国</span>经济轴的相对位置，不能换算成每分钟采集量或排位胜率。
        </DashboardListNote>
      </>
    );
  }

  return (
    <section
      id="dash-nogold-eco"
      className="dash-topic"
      aria-labelledby="dash-nogold-eco-title"
      data-dash-rank-scope
      data-rank-expanded={expanded ? 'true' : undefined}
    >
      <div className="dash-topic-head">
        <div>
          <p className="ds-kicker">
            <span className="ds-diamond" aria-hidden="true" /> 02
          </p>
          <h2 id="dash-nogold-eco-title" tabIndex={-1}>
            {ageZh}时代 · 经济分变化
          </h2>
          <p>只比同代经济单项，按缺金减有金计算。分数不变的文明只列在全榜。</p>
        </div>
      </div>
      {body}
    </section>
  );
}
