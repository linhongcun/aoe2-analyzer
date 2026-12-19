import { useMemo } from 'react';
import { civs } from '../../../data';
import type { CivEvaluationState } from '../../../data/civEvaluation';
import { EVAL_AGE_SHORT_ZH } from '../../../domain/civEvaluationMeta';
import type { EvalAge } from '../../../domain/civEvaluationTypes';
import { formatSignedTenth, formatTenth, sliceTopWithTies, type RankedRow } from '../../../domain/dashboardRank';
import { computeNoGoldEcoShift, type NoGoldEcoShiftRow } from '../../../domain/dashboardWindows';
import { SectionFrame } from '../../../shared/ui/DashboardSectionShell';
import {
  collectLandSliceFailures,
  DashboardCivLink,
  DashboardDeltaVisual,
  DashboardListNote,
  DashboardRankBadge,
  DashboardSliceError,
  DashboardSliceSkeleton,
} from '../components/DashboardPrimitives';
import { DashboardRankTable, type RankTableColumn } from '../components/DashboardTable';
import { useDashboardEntryState, useDashboardRetryFocus } from '../components/useDashboardFocus';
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
            <span>有金 <span className="num nw">{formatTenth(row.full10)}</span> 至 缺金 <span className="num nw">{formatTenth(row.none10)}</span></span>
          </div>
        </li>
      ))}
    </ol>
  );
}

const ECO_SHIFT_COLS: readonly RankTableColumn<NoGoldEcoShiftRow>[] = [
  { key: 'full', header: '有金经济分', className: 'nogold-eco-split', renderCell: (r) => <span className="num nw">{formatTenth(r.full10)}</span> },
  { key: 'none', header: '缺金经济分', className: 'nogold-eco-split', renderCell: (r) => <span className="num nw">{formatTenth(r.none10)}</span> },
  {
    key: 'pair',
    header: '两期经济分',
    className: 'nogold-eco-pair',
    mobileLabel: '有金至缺金经济分',
    renderCell: (r) => <span className="num nw">{formatTenth(r.full10)} 至 {formatTenth(r.none10)}</span>,
  },
  { key: 'delta', header: '经济轴差值', renderCell: (r) => <DashboardDeltaVisual delta10={r.delta10}>{formatSignedTenth(r.delta10)}</DashboardDeltaVisual> },
];

export default function NoGoldEcoShiftSection({ full, none, age }: { full: CivEvaluationState; none: CivEvaluationState; age: EvalAge }) {
  const [expandedAge, setExpandedAge] = useDashboardEntryState<EvalAge | null>('nogold.eco.expandedAge', null);
  const expanded = expandedAge === age;
  const ageZh = EVAL_AGE_SHORT_ZH[age];
  const failures = collectLandSliceFailures([{ key: 'full', state: full, label: '满金' }, { key: 'none', state: none, label: '缺金' }]);
  const failure = failures[0] ?? null;

  const computed = useMemo(() => {
    if (failure || !full.data || !none.data) return { result: null, err: null as string | null };
    try {
      return { result: computeNoGoldEcoShift(full.data, none.data, civs), err: null as string | null };
    } catch (e) {
      return { result: null, err: e instanceof Error ? e.message : String(e) };
    }
  }, [failure, full.data, none.data]);
  const result = computed.result;
  const markRetryFocus = useDashboardRetryFocus('dash-nogold-eco-title', Boolean(!failure && !computed.err && result));

  return (
    <SectionFrame
      id="dash-nogold-eco"
      className="dash-topic"
      headClassName="dash-topic-head"
      kicker="02"
      title={`${ageZh}时代 · 经济分变化`}
      desc="只比同代经济单项，按缺金减有金计算。分数不变的文明只列在全榜。"
    >
      {failure || computed.err ? (
        <DashboardSliceError
          sliceLabel={`${ageZh}时代经济轴${failure?.label ?? '满金/缺金'}`}
          incomplete={Boolean(failure?.invalid ?? computed.err)}
          detail={failure?.invalid ?? computed.err}
          onRetry={() => { markRetryFocus(); for (const f of failures) f.state.retry(); }}
        />
      ) : !result ? (
        <DashboardSliceSkeleton label={`${ageZh}时代经济轴缺金变化`} />
      ) : (
        <div className="dash-rank-scope" data-dash-rank-scope data-dash-rank-origin-title="dash-nogold-eco-title" data-rank-expanded={expanded ? 'true' : undefined}>
          {(() => {
            const initialRows = sliceTopWithTies(result.allRanked, 5);
            const shownRows = expanded ? result.allRanked : initialRows;
            const columns = [
              { kind: 'gains' as const, title: <>上升最多（<span className="num nw">Δ &gt; 0</span>）</>, total: result.gains.length, rows: result.topGains, warnUnder5: true },
              { kind: 'drops' as const, title: <>下降最多（<span className="num nw">Δ &lt; 0</span>）</>, total: result.drops.length, rows: result.topDrops, warnUnder5: false },
            ];
            return (
              <>
                <div className="nogold-eco-grid ds-grid-2">
                  {columns.map((col) => (
                    <article key={col.kind} className={`nogold-eco-col ${col.kind} ds-card ds-grid`} data-testid={`nogold-eco-${col.kind}`}>
                      <header className="nogold-eco-col-head ds-row-wrap-between">
                        <h3>{col.title}</h3>
                        <span className={`nogold-eco-pill ${col.kind} num nw`}>{col.total} 国</span>
                      </header>
                      {col.total === 0 ? (
                        <p className="nogold-eco-boundary ds-inset ds-text2-xs">当前时代没有符合条件的文明。</p>
                      ) : (
                        <>
                          <ShiftColumnList rows={col.rows} />
                          {col.warnUnder5 && col.total < 5 && (
                            <p className="nogold-eco-boundary ds-inset ds-text2-xs">
                              当前{ageZh}时代仅 <span className="num nw">{col.total} 国</span>缺金经济轴上升，不把负值强塞进上涨榜。
                            </p>
                          )}
                        </>
                      )}
                    </article>
                  ))}
                </div>
                <p className="dash-list-note ds-muted-xs">
                  全表按经济轴差值降序，已显示 <span className="num nw">{shownRows.length} / {result.allRanked.length} 国</span>。
                </p>
                <DashboardRankTable
                  rows={shownRows}
                  total={result.allRanked.length}
                  initialCount={initialRows.length}
                  expanded={expanded}
                  onToggleExpand={() => setExpandedAge((cur) => (cur === age ? null : age))}
                  boardId="nogold-eco-all"
                  wrapClassName="nogold-eco-all-wrap"
                  wrapTestId="nogold-eco-all-table"
                  columns={ECO_SHIFT_COLS}
                  rankBar={{ title: '经济分变化', conditions: [`${ageZh}时代`, '缺金减有金', '差值降序'], onCollapse: () => setExpandedAge(null) }}
                  mobile={{ headExtra: (row) => <DashboardDeltaVisual delta10={row.delta10}>{formatSignedTenth(row.delta10)}</DashboardDeltaVisual> }}
                  expandLabel={<>查看全部 <span className="num nw">{result.allRanked.length} 国</span>经济分变化</>}
                  collapseLabel="收起经济分全榜"
                />
                <DashboardListNote>
                  分数仅反映同一时代 <span className="num nw">{civs.length} 国</span>经济轴的相对位置，不能换算成每分钟采集量或排位胜率。
                </DashboardListNote>
              </>
            );
          })()}
        </div>
      )}
    </SectionFrame>
  );
}
