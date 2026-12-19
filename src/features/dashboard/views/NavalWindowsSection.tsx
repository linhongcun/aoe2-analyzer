import { useMemo } from 'react';
import { civByEn, civs } from '../../../data';
import { useNavalEvaluation } from '../../../data/useNavalEvaluation';
import { EVAL_AGE_SHORT_ZH } from '../../../domain/civEvaluationMeta';
import { NAVAL_AXES, type EvalAge, type NavalAxisStatus } from '../../../domain/civEvaluationTypes';
import { formatAvgFromSum10, formatTenth, sliceTopWithTies } from '../../../domain/dashboardRank';
import { computeNavalWindow, type NavalOverallRow, type NavalWindowResult } from '../../../domain/dashboardWindows';
import { SectionFrame } from '../../../shared/ui/DashboardSectionShell';
import { useMediaQuery } from '../../../shared/utils/useMediaQuery';
import {
  DashboardCivName,
  DashboardScoreVisual,
  DashboardSliceError,
  DashboardSliceSkeleton,
  navalAxisZh,
} from '../components/DashboardPrimitives';
import { AxisEvidenceTable, DashboardRankTable, type RankTableColumn } from '../components/DashboardTable';
import { useDashboardEntryState, useDashboardRetryFocus } from '../components/useDashboardFocus';

const navalStatusText = (s: NavalAxisStatus) => (s === 'age-locked' ? '本时代未解锁 · 0.0 分' : s === 'missing-line' ? '缺线 · 0.0 分' : '');

function NavalEvidence({ result, row }: { result: NavalWindowResult; row: NavalOverallRow }) {
  const ageZh = EVAL_AGE_SHORT_ZH[result.age];
  const rows = [
    ...NAVAL_AXES.map((axis, idx) => {
      const missing = row.missingAxes.find((item) => item.key === axis.key);
      return {
        key: axis.key,
        label: axis.zh,
        cells: [missing ? <span className="dash-status-badge">{navalStatusText(missing.status)}</span> : <span className="num nw">{formatTenth(row.scores10[idx] ?? 0)} 分</span>],
      };
    }),
    { key: 'avg', label: '合计均分', cells: [<span key="avg" className="num nw">{formatAvgFromSum10(row.sum10, 6)} 分</span>] },
  ];
  return (
    <AxisEvidenceTable
      title={`${civByEn(row.en)?.zh ?? row.en} · 6 项等权平均`}
      firstColHeader="项目"
      colHeaders={[ageZh]}
      rows={rows}
      summary={
        <>
          {ageZh}合计 <span className="num nw">{(row.sum10 / 10).toFixed(1)} 分</span>，除以 <span className="num nw">6</span> 得{' '}
          <span className="num nw">{formatAvgFromSum10(row.sum10, 6)} 分</span>。{row.missingAxes.length ? '缺线或时代未解锁均按 0.0 分计入。' : '六项均可用。'}
        </>
      }
    />
  );
}

const NAVAL_COLS: readonly RankTableColumn<NavalOverallRow>[] = [
  {
    key: 'avg',
    header: '六项均分',
    mobileLabel: '六项均分',
    renderCell: (row) => <DashboardScoreVisual value10={row.sum10 / 6}>{formatAvgFromSum10(row.sum10, 6)}</DashboardScoreVisual>,
  },
  {
    key: 'max',
    header: '最高单项',
    mobileLabel: '最高单项',
    renderCell: (row) => <span className="num nw">{formatTenth(row.max10)}</span>,
  },
  {
    key: 'missing',
    header: '计零依据',
    mobileLabel: '计零依据',
    renderCell: (row) =>
      row.missingAxes.length
        ? row.missingAxes.map((a) => <span key={a.key} className="dash-status-badge">{navalAxisZh(a.key)} {navalStatusText(a.status)}</span>)
        : '六项均可用',
    renderMobile: (row) =>
      row.missingAxes.length ? row.missingAxes.map((a) => `${navalAxisZh(a.key)} ${navalStatusText(a.status)}`).join('；') : '六项均可用',
  },
];

export default function NavalWindowsSection({ age, onReturnLand }: { age: EvalAge; onReturnLand: () => void }) {
  const state = useNavalEvaluation(age, true);
  const [expandedAge, setExpandedAge] = useDashboardEntryState<EvalAge | null>('windows.naval.expandedAge', null);
  const [evidenceOpen, setEvidenceOpen] = useDashboardEntryState<Record<string, boolean>>('windows.naval.evidence', {});
  const narrow = useMediaQuery('(max-width: 720px)');
  const expanded = expandedAge === age;
  const computed = useMemo(() => {
    if (!state.data) return { result: null as NavalWindowResult | null, err: null as string | null };
    try {
      return { result: computeNavalWindow(state.data, civs), err: null as string | null };
    } catch (e) {
      return { result: null, err: e instanceof Error ? e.message : String(e) };
    }
  }, [state.data]);
  const result = computed.result;
  const markRetryFocus = useDashboardRetryFocus('dash-naval-title', Boolean(!state.error && !computed.err && result));

  const ageZh = EVAL_AGE_SHORT_ZH[age];
  const initialCount = result ? sliceTopWithTies(result.overall, narrow ? 5 : 8).length : 8;
  const shown = result ? (expanded ? result.overall : sliceTopWithTies(result.overall, narrow ? 5 : 8)) : [];

  return (
    <SectionFrame id="dash-naval" className="dash-topic" headClassName="dash-topic-head" kicker="01" title={`${ageZh}海战 · 固定有金`}>
      <div className="dash-info-strip">
        <p>模型评分，不代表实战胜率。海战主力需要黄金。各项只列可用文明中的最高分，缺线或未解锁计零，均分仍除以 <span className="num nw">6</span>。</p>
      </div>
      {state.error || computed.err ? (
        <DashboardSliceError
          sliceLabel={`${ageZh}海战`}
          incomplete={Boolean(computed.err)}
          detail={computed.err}
          onRetry={() => { markRetryFocus(); state.retry(); }}
          secondaryAction={{ label: '返回陆战', onClick: onReturnLand }}
        />
      ) : !result ? (
        <DashboardSliceSkeleton label={`${ageZh}海战`} />
      ) : (
        <div className="dash-rank-scope" data-dash-rank-scope data-dash-rank-origin-title="dash-naval-title" data-rank-expanded={expanded ? 'true' : undefined}>
          <div className="dash-naval-leaders ds-grid-2">
            {result.leaders.map((leader) => {
              const axis = NAVAL_AXES.find((i) => i.key === leader.axis)!;
              return (
                <article key={leader.axis} className={`ds-subcard ds-grid-sm dash-leader-card${leader.unlocked ? '' : ' locked'}`}>
                  <span className="dash-leader-axis ds-field-label">{axis.zh}</span>
                  {leader.unlocked ? (
                    <>
                      <strong className="num nw">{formatTenth(leader.score10)}</strong>
                      <div className="dash-leader-civs ds-wrap">
                        {leader.leaders.map((en) => <DashboardCivName key={en} en={en} />)}
                      </div>
                    </>
                  ) : (
                    <>
                      <strong className="dash-status-badge large">本时代未解锁</strong>
                      <span className="ds-muted-xs">计 0.0 分，不列第一</span>
                    </>
                  )}
                </article>
              );
            })}
          </div>
          <p className="dash-list-note ds-muted-xs">
            均分从高到低。最高单项只排同分组内的先后。已显示 <span className="num nw">{shown.length} / {result.overall.length} 国</span>。
          </p>
          <DashboardRankTable
            rows={shown}
            total={result.overall.length}
            initialCount={initialCount}
            expanded={expanded}
            onToggleExpand={() => setExpandedAge((cur) => (cur === age ? null : age))}
            boardId="naval"
            tableClassName="dash-naval-table"
            columns={NAVAL_COLS}
            rankBar={{ title: `${ageZh}海战`, conditions: ['固定有金', '6 项均分降序'], onCollapse: () => setExpandedAge(null) }}
            mobile={{ headClassName: 'dash-row-head' }}
            evidence={{
              isOpen: (row) => evidenceOpen[`${age}:${row.en}`] === true,
              onToggle: (row) => setEvidenceOpen((cur) => ({ ...cur, [`${age}:${row.en}`]: !cur[`${age}:${row.en}`] })),
              render: (row) => <NavalEvidence result={result} row={row} />,
            }}
          />
        </div>
      )}
    </SectionFrame>
  );
}
