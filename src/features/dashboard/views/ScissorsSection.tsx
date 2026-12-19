import { Fragment, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { civByEn, civs } from '../../../data';
import type { CivEvaluationState } from '../../../data/civEvaluation';
import { EVAL_AGE_SHORT_ZH } from '../../../domain/civEvaluationMeta';
import { LAND_AXES, type EvalAge } from '../../../domain/civEvaluationTypes';
import { formatAvgFromSum10, formatSignedAvgDelta, formatTenth, sliceTopWithTies, toTenth } from '../../../domain/dashboardRank';
import { computeScissorsRanking, type ScissorsResult, type ScissorsRow, type ScissorsSortKey } from '../../../domain/dashboardWindows';
import { buildAgeOptions } from '../../../shared/ui/AgePicker';
import { SectionFrame } from '../../../shared/ui/DashboardSectionShell';
import { useMediaQuery } from '../../../shared/utils/useMediaQuery';
import {
  collectLandSliceFailures,
  DashboardAgeSegmented,
  DashboardCivName,
  DashboardCivNames,
  DashboardDeltaVisual,
  DashboardScoreVisual,
  DashboardSegmented,
  DashboardSliceError,
  DashboardSliceSkeleton,
  landAxisZh,
} from '../components/DashboardPrimitives';
import { AxisEvidenceTable, DashboardRankTable, type RankTableColumn } from '../components/DashboardTable';
import { focusDashboardSortHeader, useDashboardEntryState, useDashboardRetryFocus } from '../components/useDashboardFocus';

const SORTS: readonly { key: ScissorsSortKey; label: string; mobileLabel: string; direction: 'ascending' | 'descending' }[] = [
  { key: 'drop', label: '落差', mobileLabel: '落差升序', direction: 'ascending' },
  { key: 'noneAvg', label: '缺金均分', mobileLabel: '缺金均分降序', direction: 'descending' },
  { key: 'noneMilPeak', label: '主力峰值', mobileLabel: '主力峰值降序', direction: 'descending' },
];

const landStatusText = (s: string) => (s === 'locked' ? '本时代未解锁 · 0.0 分' : s === 'no-free-unit' ? '无免金单位 · 0.0 分' : s === 'none' ? '缺线 · 0.0 分' : '');

function PeakText({ row }: { row: ScissorsRow }) {
  if (!row.noneMilPeakAxes.length) return <span className="num nw">{formatTenth(row.noneMilPeak10)}</span>;
  return (
    <span className="dash-inline-values">
      <strong className="num nw">{formatTenth(row.noneMilPeak10)}</strong>
      {row.noneMilPeakAxes.map((p) => {
        const label = p.unitZh ?? landAxisZh(p.axis);
        return p.unitId !== null ? <Link key={`${p.axis}-${p.unitId}`} className="dash-unit-link" to={`/unit/${p.unitId}`}>{label}</Link> : <span key={p.axis}>{label}</span>;
      })}
    </span>
  );
}

function NoGoldEvidence({ row, full, none }: { row: ScissorsRow; full: NonNullable<CivEvaluationState['data']>; none: NonNullable<CivEvaluationState['data']> }) {
  const fullEntry = full.civs[row.en]!;
  const noneEntry = none.civs[row.en]!;
  const cellOf = (entry: typeof fullEntry, axisKey: (typeof LAND_AXES)[number]['key'], idx: number) => {
    const st = landStatusText(entry.axes[axisKey].status);
    return st ? <span className="dash-status-badge">{st}</span> : <span className="num nw">{formatTenth(toTenth(entry.scores[idx] ?? 0))}</span>;
  };
  const rows = [
    ...LAND_AXES.map((axis, idx) => ({ key: axis.key, label: axis.zh, cells: [cellOf(fullEntry, axis.key, idx), cellOf(noneEntry, axis.key, idx)] })),
    {
      key: 'avg',
      label: '合计均分',
      cells: [<span key="f" className="num nw">{formatAvgFromSum10(row.fullSum10, 7)}</span>, <span key="n" className="num nw">{formatAvgFromSum10(row.noneSum10, 7)}</span>],
    },
  ];
  return (
    <AxisEvidenceTable
      title={`${civByEn(row.en)?.zh ?? row.en} · 有金 / 缺金分项`}
      firstColHeader="分项"
      colHeaders={['有金', '缺金']}
      rows={rows}
      summary={
        <>
          有金合计 <span className="num nw">{(row.fullSum10 / 10).toFixed(1)} 分</span>，除以 <span className="num nw">7</span> 得{' '}
          <span className="num nw">{formatAvgFromSum10(row.fullSum10, 7)} 分</span>；缺金合计 <span className="num nw">{(row.noneSum10 / 10).toFixed(1)} 分</span>，除以{' '}
          <span className="num nw">7</span> 得 <span className="num nw">{formatAvgFromSum10(row.noneSum10, 7)} 分</span>。缺线、未解锁与无免金单位均计 0.0 分。
        </>
      }
    />
  );
}

const SCISSORS_COLS: readonly RankTableColumn<ScissorsRow, ScissorsSortKey>[] = [
  { key: 'full', header: '有金均分', mobileLabel: '有金均分', renderCell: (r) => <DashboardScoreVisual value10={r.fullSum10 / 7}>{formatAvgFromSum10(r.fullSum10, 7)}</DashboardScoreVisual> },
  { key: 'none', header: '缺金均分', mobileLabel: '缺金均分', sort: { key: 'noneAvg', direction: 'descending' }, renderCell: (r) => <DashboardScoreVisual value10={r.noneSum10 / 7}>{formatAvgFromSum10(r.noneSum10, 7)}</DashboardScoreVisual> },
  { key: 'drop', header: '落差', mobileLabel: '落差', sort: { key: 'drop', direction: 'ascending' }, renderCell: (r) => <DashboardDeltaVisual delta10={r.diffSum10 / 7}>{formatSignedAvgDelta(r.diffSum10, 7)}</DashboardDeltaVisual> },
  { key: 'peak', header: '主力峰值', mobileLabel: '主力峰值', sort: { key: 'noneMilPeak', direction: 'descending' }, renderCell: (r) => <PeakText row={r} /> },
];

export default function ScissorsSection({
  full,
  none,
  age,
  sort,
  onAgeChange,
  onSortChange,
}: {
  full: CivEvaluationState;
  none: CivEvaluationState;
  age: EvalAge;
  sort: ScissorsSortKey;
  onAgeChange: (age: EvalAge) => void;
  onSortChange: (sort: ScissorsSortKey) => void;
}) {
  const [expandedAge, setExpandedAge] = useDashboardEntryState<EvalAge | null>('nogold.expandedAge', null);
  const [evidenceOpen, setEvidenceOpen] = useDashboardEntryState<Record<string, boolean>>('nogold.evidence', {});
  const narrow = useMediaQuery('(max-width: 720px)');
  const expanded = expandedAge === age;
  const failures = collectLandSliceFailures([{ key: 'full', state: full, label: '有金' }, { key: 'none', state: none, label: '缺金' }]);
  const failure = failures[0] ?? null;

  const computed = useMemo(() => {
    if (!full.data || !none.data) return { result: null as ScissorsResult | null, err: null as string | null };
    try {
      return { result: computeScissorsRanking(full.data, none.data, civs), err: null as string | null };
    } catch (e) {
      return { result: null, err: e instanceof Error ? e.message : String(e) };
    }
  }, [full.data, none.data]);
  const result = computed.result;
  const markRetryFocus = useDashboardRetryFocus('dash-scissors-title', Boolean(!failure && !computed.err && result));
  const changeSort = (next: ScissorsSortKey) => {
    if (next === sort) return;
    onSortChange(next);
    if (!narrow) focusDashboardSortHeader('dash-scissors');
  };
  const ageZh = EVAL_AGE_SHORT_ZH[age];

  return (
    <SectionFrame
      id="dash-scissors"
      className="dash-topic"
      headClassName="dash-topic-head dash-filter-row ds-wrap"
      kicker="01"
      title={`${ageZh}时代 · 陆战缺金`}
      controls={
        <DashboardAgeSegmented
          label="时代"
          value={String(age)}
          options={buildAgeOptions([4, 3, 2], { short: true })}
          onChange={(next) => { const parsed = Number(next) as EvalAge; if (parsed !== age) onAgeChange(parsed); }}
        />
      }
    >
      <div className="dash-warning-strip">
        <p>模型评分，不代表实战胜率。七项等权平均，缺线、未解锁或无免金单位均计零；落差 = 缺金均分 − 有金均分。</p>
      </div>
      {failure || computed.err ? (
        <DashboardSliceError
          sliceLabel={`${ageZh}陆战${failure?.label ?? '有金/缺金'}`}
          incomplete={Boolean(failure?.invalid ?? computed.err)}
          detail={failure?.invalid ?? computed.err}
          onRetry={() => { markRetryFocus(); for (const f of failures) f.state.retry(); }}
        />
      ) : !result ? (
        <DashboardSliceSkeleton label={`${ageZh}缺金榜`} />
      ) : (
        <div className="dash-rank-scope" data-dash-rank-scope data-dash-rank-origin-title="dash-scissors-title" data-rank-expanded={expanded ? 'true' : undefined}>
          {(() => {
            const ranked = result.rankings[sort];
            const initialCount = sliceTopWithTies(ranked, narrow ? 5 : 8).length;
            const shown = expanded ? ranked : sliceTopWithTies(ranked, narrow ? 5 : 8);
            const sortMeta = SORTS.find((i) => i.key === sort)!;
            const kpis = [
              { title: '落差最大', val: formatSignedAvgDelta(result.kpis.largestDrop.value10, 7), body: <DashboardCivNames ens={result.kpis.largestDrop.ens} /> },
              { title: '缺金均分最高', val: formatAvgFromSum10(result.kpis.bestNoneAvg.value10, 7), body: <DashboardCivNames ens={result.kpis.bestNoneAvg.ens} /> },
              {
                title: '无金主力最强',
                val: formatTenth(result.kpis.bestNoneMilPeak.value10),
                body: result.kpis.bestNoneMilPeak.leaders.map((leader, idx) => (
                  <Fragment key={leader.en}>
                    {idx > 0 && '；'}
                    <DashboardCivName en={leader.en} />
                    {leader.peaks.length > 0 && `（${leader.peaks.map((p) => p.unitZh ?? landAxisZh(p.axis)).join('、')}）`}
                  </Fragment>
                )),
              },
            ];
            return (
              <>
                <div className="dash-kpi-grid ds-grid-3">
                  {kpis.map((kpi) => (
                    <article key={kpi.title} className="dash-kpi-card ds-subcard">
                      <h3>{kpi.title}</h3>
                      <strong className="num nw">{kpi.val}</strong>
                      <p>{kpi.body}</p>
                    </article>
                  ))}
                </div>
                <div className="dash-mobile-sort">
                  <DashboardSegmented<ScissorsSortKey> label="排序" value={sort} options={SORTS.map((i) => ({ value: i.key, label: i.mobileLabel }))} onChange={changeSort} />
                </div>
                <p className="dash-list-note ds-muted-xs">
                  落差按缺金减有金计算，先求差再取两位小数。主力只看可用的骑兵、远程、步兵、攻城和僧侣。当前按{sortMeta.mobileLabel}。已显示{' '}
                  <span className="num nw">{shown.length} / {result.rows.length} 国</span>。
                </p>
                <DashboardRankTable
                  rows={shown}
                  total={result.rows.length}
                  initialCount={initialCount}
                  expanded={expanded}
                  onToggleExpand={() => setExpandedAge((cur) => (cur === age ? null : age))}
                  boardId="nogold"
                  tableClassName="dash-scissors-table"
                  columns={SCISSORS_COLS}
                  activeSort={sort}
                  onSortChange={changeSort}
                  rankBar={{ title: '陆战缺金', conditions: [`${ageZh}时代`, sortMeta.mobileLabel], onCollapse: () => setExpandedAge(null) }}
                  mobile={{ headClassName: 'dash-row-head' }}
                  evidence={
                    full.data && none.data
                      ? {
                          isOpen: (row) => evidenceOpen[`${age}:${row.en}`] === true,
                          onToggle: (row) => setEvidenceOpen((cur) => ({ ...cur, [`${age}:${row.en}`]: !cur[`${age}:${row.en}`] })),
                          render: (row) => <NoGoldEvidence row={row} full={full.data!} none={none.data!} />,
                        }
                      : undefined
                  }
                />
              </>
            );
          })()}
        </div>
      )}
    </SectionFrame>
  );
}
