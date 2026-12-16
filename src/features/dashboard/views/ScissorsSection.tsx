import { Fragment, useMemo, useRef } from 'react';
import { Link } from 'react-router-dom';
import { civByEn, civs } from '../../../data';
import type { CivEvaluationState } from '../../../data/civEvaluation';
import { EVAL_AGE_SHORT_ZH } from '../../../domain/civEvaluationMeta';
import { LAND_AXES, type EvalAge } from '../../../domain/civEvaluationTypes';
import { formatAvgFromSum10, formatSignedAvgDelta, formatTenth, sliceTopWithTies, toTenth } from '../../../domain/dashboardRank';
import { assertCompleteLandSlice, computeScissorsRanking, type ScissorsResult, type ScissorsRow, type ScissorsSortKey } from '../../../domain/dashboardWindows';
import { buildAgeOptions } from '../../../shared/ui/AgePicker';
import { useMediaQuery } from '../../../shared/utils/useMediaQuery';
import { Icon } from '../../../shared/ui/Icon';
import {
  DashboardCivLink,
  DashboardCivName,
  DashboardCivNames,
  DashboardExpandButton,
  DashboardRankBadge,
  DashboardScoreVisual,
  DashboardDeltaVisual,
  DashboardAgeSegmented,
  DashboardSegmented,
  DashboardSliceError,
  DashboardSliceSkeleton,
  landAxisZh,
} from '../components/DashboardPrimitives';
import { DashboardRankBar } from '../components/DashboardRankBar';
import { focusDashboardSortHeader, useDashboardEntryState, useDashboardExpandFocus, useDashboardRetryFocus } from '../components/useDashboardFocus';

const SORTS: readonly { key: ScissorsSortKey; label: string; mobileLabel: string; direction: 'ascending' | 'descending' }[] = [
  { key: 'drop', label: '落差', mobileLabel: '落差升序', direction: 'ascending' },
  { key: 'noneAvg', label: '缺金均分', mobileLabel: '缺金均分降序', direction: 'descending' },
  { key: 'noneMilPeak', label: '主力峰值', mobileLabel: '主力峰值降序', direction: 'descending' },
];

function landStatusText(status: string): string {
  if (status === 'locked') return '本时代未解锁 · 0.0 分';
  if (status === 'no-free-unit') return '无免金单位 · 0.0 分';
  if (status === 'none') return '缺线 · 0.0 分';
  return '';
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
  if (full.error || fullInvalid) failures.push({ state: full, invalid: fullInvalid, label: '有金' });
  const noneInvalid = validationError(none);
  if (none.error || noneInvalid) failures.push({ state: none, invalid: noneInvalid, label: '缺金' });
  return failures;
}
function firstSliceFailure(full: CivEvaluationState, none: CivEvaluationState) {
  return sliceFailures(full, none)[0] ?? null;
}

function PeakText({ row }: { row: ScissorsRow }) {
  if (!row.noneMilPeakAxes.length) return <span className="num nw">{formatTenth(row.noneMilPeak10)}</span>;
  return (
    <span className="dash-inline-values">
      <strong className="num nw">{formatTenth(row.noneMilPeak10)}</strong>
      {row.noneMilPeakAxes.map((peak) => {
        const label = peak.unitZh ?? landAxisZh(peak.axis);
        return peak.unitId !== null ? (
          <Link key={`${peak.axis}-${peak.unitId}`} className="dash-unit-link" to={`/unit/${peak.unitId}`}>
            {label}
          </Link>
        ) : (
          <span key={peak.axis}>{label}</span>
        );
      })}
    </span>
  );
}

function EvidenceToggle({ row, age, open, controlId, onToggle }: { row: ScissorsRow; age: EvalAge; open: boolean; controlId: string; onToggle: () => void }) {
  void age;
  const zh = civByEn(row.en)?.zh ?? row.en;
  return (
    <button
      type="button"
      className="dash-evidence-toggle"
      aria-expanded={open}
      aria-controls={controlId}
      aria-label={`${zh}${open ? '收起依据' : '查看依据'}`}
      onClick={onToggle}
    >
      {open ? '收起' : '依据'}
      <Icon name={open ? 'chevron-up' : 'chevron-down'} />
    </button>
  );
}

function NoGoldEvidence({
  row,
  full,
  none,
}: {
  row: ScissorsRow;
  full: NonNullable<CivEvaluationState['data']>;
  none: NonNullable<CivEvaluationState['data']>;
}) {
  const zh = civByEn(row.en)?.zh ?? row.en;
  const fullEntry = full.civs[row.en]!;
  const noneEntry = none.civs[row.en]!;
  return (
    <div className="dash-evidence-panel">
      <h4>{zh} · 有金 / 缺金分项</h4>
      <div className="dash-evidence-scroll">
        <table className="dash-evidence-table">
          <thead>
            <tr>
              <th scope="col">分项</th>
              <th scope="col">有金</th>
              <th scope="col">缺金</th>
            </tr>
          </thead>
          <tbody>
            {LAND_AXES.map((axis, index) => {
              const fullScore = toTenth(fullEntry.scores[index] ?? 0);
              const noneScore = toTenth(noneEntry.scores[index] ?? 0);
              const fullStatus = landStatusText(fullEntry.axes[axis.key].status);
              const noneStatus = landStatusText(noneEntry.axes[axis.key].status);
              return (
                <tr key={axis.key}>
                  <th scope="row">{axis.zh}</th>
                  <td>{fullStatus ? <span className="dash-status-badge">{fullStatus}</span> : <span className="num nw">{formatTenth(fullScore)}</span>}</td>
                  <td>{noneStatus ? <span className="dash-status-badge">{noneStatus}</span> : <span className="num nw">{formatTenth(noneScore)}</span>}</td>
                </tr>
              );
            })}
            <tr>
              <th scope="row">合计均分</th>
              <td>
                <span className="num nw">{formatAvgFromSum10(row.fullSum10, 7)}</span>
              </td>
              <td>
                <span className="num nw">{formatAvgFromSum10(row.noneSum10, 7)}</span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <p className="ds-muted-xs">
        有金合计 <span className="num nw">{(row.fullSum10 / 10).toFixed(1)} 分</span>，除以 <span className="num nw">7</span> 得{' '}
        <span className="num nw">{formatAvgFromSum10(row.fullSum10, 7)} 分</span>；缺金合计 <span className="num nw">{(row.noneSum10 / 10).toFixed(1)} 分</span>
        ，除以 <span className="num nw">7</span> 得 <span className="num nw">{formatAvgFromSum10(row.noneSum10, 7)} 分</span>。缺线、未解锁与无免金单位均计 0.0
        分。
      </p>
    </div>
  );
}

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
  const tableRef = useRef<HTMLDivElement>(null);
  const expandFocus = useDashboardExpandFocus();
  const narrow = useMediaQuery('(max-width: 720px)');
  const expanded = expandedAge === age;
  const computed = useMemo(() => {
    if (!full.data || !none.data) return { result: null as ScissorsResult | null, computeError: null as string | null };
    try {
      return { result: computeScissorsRanking(full.data, none.data, civs), computeError: null as string | null };
    } catch (error) {
      return { result: null, computeError: error instanceof Error ? error.message : String(error) };
    }
  }, [full.data, none.data]);
  const result = computed.result;
  const failure = firstSliceFailure(full, none);
  const markRetryFocus = useDashboardRetryFocus('dash-scissors-title', Boolean(!failure && !computed.computeError && result));
  const evidenceVisible = (row: ScissorsRow) => evidenceOpen[`${age}:${row.en}`] === true;
  const toggleEvidence = (row: ScissorsRow) => {
    const key = `${age}:${row.en}`;
    setEvidenceOpen((current) => ({ ...current, [key]: !current[key] }));
  };
  const changeSort = (next: ScissorsSortKey) => {
    if (next === sort) return;
    onSortChange(next);
    if (!narrow) focusDashboardSortHeader('dash-scissors');
  };

  let body;
  if (failure || computed.computeError) {
    body = (
      <DashboardSliceError
        sliceLabel={`${EVAL_AGE_SHORT_ZH[age]}陆战${failure?.label ?? '有金/缺金'}`}
        incomplete={Boolean(failure?.invalid ?? computed.computeError)}
        detail={failure?.invalid ?? computed.computeError}
        onRetry={() => {
          markRetryFocus();
          for (const item of sliceFailures(full, none)) item.state.retry();
        }}
      />
    );
  } else if (!result) {
    body = <DashboardSliceSkeleton label={`${EVAL_AGE_SHORT_ZH[age]}缺金榜`} />;
  } else {
    const initialCount = sliceTopWithTies(result.rankings[sort], narrow ? 5 : 8).length;
    const shown = expanded ? result.rankings[sort] : sliceTopWithTies(result.rankings[sort], narrow ? 5 : 8);
    const sortMeta = SORTS.find((item) => item.key === sort)!;
    body = (
      <>
        <div className="dash-kpi-grid ds-grid-3">
          <article className="dash-kpi-card ds-subcard">
            <h3>落差最大</h3>
            <strong className="num nw">{formatSignedAvgDelta(result.kpis.largestDrop.value10, 7)}</strong>
            <p>
              <DashboardCivNames ens={result.kpis.largestDrop.ens} />
            </p>
          </article>
          <article className="dash-kpi-card ds-subcard">
            <h3>缺金均分最高</h3>
            <strong className="num nw">{formatAvgFromSum10(result.kpis.bestNoneAvg.value10, 7)}</strong>
            <p>
              <DashboardCivNames ens={result.kpis.bestNoneAvg.ens} />
            </p>
          </article>
          <article className="dash-kpi-card ds-subcard">
            <h3>无金主力最强</h3>
            <strong className="num nw">{formatTenth(result.kpis.bestNoneMilPeak.value10)}</strong>
            <p>
              {result.kpis.bestNoneMilPeak.leaders.map((leader, index) => (
                <Fragment key={leader.en}>
                  {index > 0 && '；'}
                  <DashboardCivName en={leader.en} />
                  {leader.peaks.length > 0 && `（${leader.peaks.map((peak) => peak.unitZh ?? landAxisZh(peak.axis)).join('、')}）`}
                </Fragment>
              ))}
            </p>
          </article>
        </div>
        <div className="dash-mobile-sort">
          <DashboardSegmented<ScissorsSortKey>
            label="排序"
            value={sort}
            options={SORTS.map((item) => ({ value: item.key, label: item.mobileLabel }))}
            onChange={changeSort}
          />
        </div>
        <p className="dash-list-note ds-muted-xs">
          落差按缺金减有金计算，先求差再取两位小数。主力只看可用的骑兵、远程、步兵、攻城和僧侣。当前按{sortMeta.mobileLabel}。已显示{' '}
          <span className="num nw">
            {shown.length} / {result.rows.length} 国
          </span>
          。
        </p>
        {expanded && (
          <DashboardRankBar
            title="陆战缺金"
            count={result.rows.length}
            unit="国"
            conditions={[`${EVAL_AGE_SHORT_ZH[age]}时代`, sortMeta.mobileLabel]}
            onCollapse={() => setExpandedAge(null)}
          />
        )}
        <div ref={tableRef} className="dash-table-wrap ds-surface" data-dash-sticky-table>
          <table className="dash-table dash-scissors-table">
            <thead>
              <tr>
                <th>名次</th>
                <th>文明</th>
                <th>有金均分</th>
                {[SORTS[1]!, SORTS[0]!, SORTS[2]!].map((item) => (
                  <th key={item.key} aria-sort={sort === item.key ? item.direction : undefined}>
                    <button type="button" className="dash-sort-btn" onClick={() => changeSort(item.key)} disabled={sort === item.key}>
                      {item.label}
                      {sort === item.key && <Icon name={item.direction === 'ascending' ? 'arrow-up' : 'arrow-down'} />}
                    </button>
                  </th>
                ))}
                <th>分项</th>
              </tr>
            </thead>
            <tbody>
              {shown.map(({ rank, tied, item: row }) => {
                const open = evidenceVisible(row);
                return (
                  <Fragment key={row.en}>
                    <tr data-en={row.en}>
                      <td>
                        <DashboardRankBadge rank={rank} tied={tied} />
                      </td>
                      <td>
                        <DashboardCivLink en={row.en} boardId="nogold" />
                      </td>
                      <td>
                        <DashboardScoreVisual value10={row.fullSum10 / 7}>{formatAvgFromSum10(row.fullSum10, 7)}</DashboardScoreVisual>
                      </td>
                      <td>
                        <DashboardScoreVisual value10={row.noneSum10 / 7}>{formatAvgFromSum10(row.noneSum10, 7)}</DashboardScoreVisual>
                      </td>
                      <td>
                        <DashboardDeltaVisual delta10={row.diffSum10 / 7}>{formatSignedAvgDelta(row.diffSum10, 7)}</DashboardDeltaVisual>
                      </td>
                      <td>
                        <PeakText row={row} />
                      </td>
                      <td>
                        <EvidenceToggle row={row} age={age} open={open} controlId={`nogold-${row.en}-evidence-desktop`} onToggle={() => toggleEvidence(row)} />
                      </td>
                    </tr>
                    {open && full.data && none.data && (
                      <tr className="dash-evidence-row" data-evidence-for={row.en}>
                        <td colSpan={7} id={`nogold-${row.en}-evidence-desktop`}>
                          <NoGoldEvidence row={row} full={full.data} none={none.data} />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
          <ol className="dash-mobile-list">
            {shown.map(({ rank, tied, item: row }) => {
              const open = evidenceVisible(row);
              return (
                <li key={row.en} data-en={row.en}>
                  <div className="dash-mobile-head dash-row-head">
                    <DashboardRankBadge rank={rank} tied={tied} />
                    <DashboardCivLink en={row.en} boardId="nogold" />
                    <EvidenceToggle row={row} age={age} open={open} controlId={`nogold-${row.en}-evidence-mobile`} onToggle={() => toggleEvidence(row)} />
                  </div>
                  <dl>
                    <div>
                      <dt>有金均分</dt>
                      <dd>
                        <DashboardScoreVisual value10={row.fullSum10 / 7}>{formatAvgFromSum10(row.fullSum10, 7)}</DashboardScoreVisual>
                      </dd>
                    </div>
                    <div>
                      <dt>缺金均分</dt>
                      <dd>
                        <DashboardScoreVisual value10={row.noneSum10 / 7}>{formatAvgFromSum10(row.noneSum10, 7)}</DashboardScoreVisual>
                      </dd>
                    </div>
                    <div>
                      <dt>落差</dt>
                      <dd>
                        <DashboardDeltaVisual delta10={row.diffSum10 / 7}>{formatSignedAvgDelta(row.diffSum10, 7)}</DashboardDeltaVisual>
                      </dd>
                    </div>
                    <div>
                      <dt>主力峰值</dt>
                      <dd>
                        <PeakText row={row} />
                      </dd>
                    </div>
                  </dl>
                  {open && full.data && none.data && (
                    <div id={`nogold-${row.en}-evidence-mobile`}>
                      <NoGoldEvidence row={row} full={full.data} none={none.data} />
                    </div>
                  )}
                </li>
              );
            })}
          </ol>
        </div>
        <div className="dash-table-footer">
          <DashboardExpandButton
            expanded={expanded}
            total={result.rows.length}
            initialCount={initialCount}
            onToggle={(viaKeyboard) => {
              expandFocus({ resolveContainer: () => tableRef.current, expanded, viaKeyboard });
              setExpandedAge((current) => (current === age ? null : age));
            }}
          />
        </div>
      </>
    );
  }

  return (
    <section
      id="dash-scissors"
      className="dash-topic"
      aria-labelledby="dash-scissors-title"
      data-dash-rank-scope
      data-rank-expanded={expanded ? 'true' : undefined}
    >
      <div className="dash-topic-head dash-filter-row ds-wrap">
        <div>
          <p className="ds-kicker">
            <span className="ds-diamond" aria-hidden="true" /> 01
          </p>
          <h2 id="dash-scissors-title" tabIndex={-1}>
            {EVAL_AGE_SHORT_ZH[age]}时代 · 陆战缺金
          </h2>
        </div>
        <DashboardAgeSegmented
          label="时代"
          value={String(age)}
          options={buildAgeOptions([4, 3, 2], { short: true })}
          onChange={(next) => {
            const parsed = Number(next) as EvalAge;
            if (parsed !== age) onAgeChange(parsed);
          }}
        />
      </div>
      <div className="dash-warning-strip">
        <p>模型评分，不代表实战胜率。七项等权平均，缺线、未解锁或无免金单位均计零；落差 = 缺金均分 − 有金均分。</p>
      </div>
      {body}
    </section>
  );
}
