import { Fragment, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { civByEn, civs } from '../../../data';
import type { CivEvaluationState } from '../../../data/civEvaluation';
import { EVAL_AGE_SHORT_ZH } from '../../../domain/civEvaluationMeta';
import type { EvalAge } from '../../../domain/civEvaluationTypes';
import { formatAvgFromSum10, formatSignedAvgDelta, formatTenth, sliceTopWithTies } from '../../../domain/dashboardRank';
import {
  computeScissorsRanking,
  type ScissorsPeakLeader,
  type ScissorsPeakUnit,
  type ScissorsResult,
  type ScissorsRow,
  type ScissorsSortKey,
} from '../../../domain/dashboardWindows';
import { buildAgeOptions } from '../../../shared/ui/AgePicker';
import { Icon } from '../../../shared/ui/Icon';
import {
  DashboardAgeSegmented,
  DashboardCivLink,
  DashboardCivNames,
  DashboardExpandButton,
  DashboardListNote,
  DashboardRankBadge,
  DashboardSegmented,
  DashboardSliceError,
  DashboardSliceSkeleton,
  landAxisZh,
} from '../components/DashboardPrimitives';
import { useDashboardExpandFocus, useDashboardRetryFocus } from '../components/useDashboardFocus';

const sliceLabel = (age: EvalAge) => `${EVAL_AGE_SHORT_ZH[age]}陆战缺金`;

function peakUnitLabel(peak: ScissorsPeakUnit): string {
  return peak.unitZh ?? landAxisZh(peak.axis);
}

function ScissorsPeakLeaders({ leaders }: { leaders: readonly ScissorsPeakLeader[] }) {
  return (
    <span className="dash-civ-list">
      {leaders.map((leader, index) => {
        const civZh = civByEn(leader.en)?.zh ?? leader.en;
        const unitText = leader.peaks.map(peakUnitLabel).join('、');
        const hasNext = index < leaders.length - 1;
        return (
          <Fragment key={leader.en}>
            <span className="dash-kpi-entry nw">
              <span className="dash-civ-item">{civZh}</span>
              {unitText ? <span className="dash-kpi-unit">（{unitText}）</span> : null}
              {hasNext ? '、' : null}
            </span>
            {hasNext ? <wbr /> : null}
          </Fragment>
        );
      })}
    </span>
  );
}

function ScissorsPeakCell({ score10, peaks }: { score10: number; peaks: readonly ScissorsPeakUnit[] }) {
  return (
    <span className="dash-peak-cell ds-row">
      <span className="dash-peak-score num nw">{formatTenth(score10)}</span>
      <span className="dash-peak-units">
        {peaks.length === 0 ? (
          <span className="dash-peak-empty ds-muted-xs">暂无免金主力</span>
        ) : (
          peaks.map((peak, index) => {
            const axisZh = landAxisZh(peak.axis);
            const hasNext = index < peaks.length - 1;
            const showAxis = peak.unitZh !== axisZh;
            return (
              <Fragment key={peak.axis}>
                <span className="dash-peak-item nw">
                  {peak.unitZh ? (
                    <>
                      <span className="dash-peak-unit">{peak.unitZh}</span>
                      {showAxis ? <span className="dash-peak-axis ds-muted-xs">（{axisZh}）</span> : null}
                    </>
                  ) : (
                    <span className="dash-peak-axis ds-muted-xs">{axisZh}</span>
                  )}
                  {hasNext ? '、' : null}
                </span>
                {hasNext ? <wbr /> : null}
              </Fragment>
            );
          })
        )}
      </span>
    </span>
  );
}

export default function ScissorsSection({
  full,
  none,
  age,
  onAgeChange,
}: {
  full: CivEvaluationState;
  none: CivEvaluationState;
  age: EvalAge;
  onAgeChange: (age: EvalAge) => void;
}) {
  const navigate = useNavigate();
  const [sortKey, setSortKey] = useState<ScissorsSortKey>('drop');
  const [expanded, setExpanded] = useState(false);
  const tableRef = useRef<HTMLDivElement>(null);
  const expandFocus = useDashboardExpandFocus();
  const computed = useMemo(() => {
    if (!full.data || !none.data) return { result: null as ScissorsResult | null, computeError: null as string | null };
    try {
      return { result: computeScissorsRanking(full.data, none.data, civs), computeError: null as string | null };
    } catch (error) {
      return { result: null, computeError: error instanceof Error ? error.message : String(error) };
    }
  }, [full.data, none.data]);
  const result = computed.result;
  const markRetryFocus = useDashboardRetryFocus('dash-scissors-title', Boolean(!full.error && !none.error && !computed.computeError && result));
  const openGoldFreeTechs = () => navigate({ pathname: '/dashboard', search: '?tab=economy' }, { state: { focusSection: 'dash-econ-a2' } });

  let body;
  if (full.error || none.error || computed.computeError) {
    body = (
      <DashboardSliceError
        sliceLabel={sliceLabel(age)}
        onRetry={() => {
          markRetryFocus();
          (none.error ? none : full).retry();
        }}
        secondaryAction={age !== 4 ? { label: '切回帝王时代', onClick: () => onAgeChange(4) } : undefined}
      />
    );
  } else if (!result) {
    body = <DashboardSliceSkeleton label={sliceLabel(age)} />;
  } else {
    const ranked = result.rankings[sortKey];
    const desktopShown = expanded ? ranked : sliceTopWithTies(ranked);
    const mobileShown = expanded ? ranked : sliceTopWithTies(ranked, 5);
    const widthFor = (row: ScissorsRow) =>
      `${Math.max(4, Math.round((Math.abs(row.diffSum10) / Math.max(1, Math.abs(result.kpis.largestDrop.value10))) * 100))}%`;
    const toRow = ({ rank, tied, item: row }: (typeof ranked)[number]) => ({ rank, tied, row });
    const desktopRows = desktopShown.map(toRow);
    const mobileRows = mobileShown.map(toRow);
    body = (
      <>
        <div className="dash-kpi-grid ds-grid-2" aria-label="缺金对比摘要指标">
          <div className="dash-kpi ds-card">
            <span>断金后均分掉最多</span>
            <strong className="num nw">{formatSignedAvgDelta(result.kpis.largestDrop.value10, 7)}</strong>
            <small>
              <DashboardCivNames ens={result.kpis.largestDrop.ens} />
            </small>
          </div>
          <div className="dash-kpi ds-card">
            <span>没金时 7 项均分最高</span>
            <strong className="num nw">{formatAvgFromSum10(result.kpis.bestNoneAvg.value10, 7)}</strong>
            <small>
              <DashboardCivNames ens={result.kpis.bestNoneAvg.ens} />
            </small>
          </div>
          <div className="dash-kpi ds-card">
            <span>没金时主力最高分</span>
            <strong className="num nw">{formatTenth(result.kpis.bestNoneMilPeak.value10)}</strong>
            <small>
              <ScissorsPeakLeaders leaders={result.kpis.bestNoneMilPeak.leaders} />
            </small>
          </div>
        </div>
        <div className="dash-cross-link ds-card ds-row-between">
          <p>想看哪些科技能让金兵训练不再花金？</p>
          <button type="button" className="dash-cross-link-btn ds-row-sm" onClick={openGoldFreeTechs}>
            去「经济与爆兵」看 <span className="num nw">4 项</span>免金转化科技 <Icon name="arrow-right" />
          </button>
        </div>
        <div ref={tableRef} className="dash-table-wrap ds-surface">
          <table className="dash-table dash-scissors-table">
            <thead>
              <tr>
                <th>排名</th>
                <th>文明</th>
                <th>有金均分</th>
                <th>缺金均分</th>
                <th>缺金落差</th>
                <th>无金最强主力</th>
              </tr>
            </thead>
            <tbody>
              {desktopRows.map(({ rank, tied, row }) => (
                <tr key={row.en}>
                  <td>
                    <DashboardRankBadge rank={rank} tied={tied} />
                  </td>
                  <td>
                    <DashboardCivLink en={row.en} boardId="scissors" />
                  </td>
                  <td>
                    <span className="num nw">{formatAvgFromSum10(row.fullSum10, 7)}</span>
                  </td>
                  <td>
                    <span className="num nw">{formatAvgFromSum10(row.noneSum10, 7)}</span>
                  </td>
                  <td>
                    <span className="dash-delta-pill">
                      <span className="num nw">{formatSignedAvgDelta(row.diffSum10, 7)}</span>
                      <span className="dash-bar-track">
                        <span className="dash-bar-fill" style={{ width: widthFor(row) }} />
                      </span>
                    </span>
                  </td>
                  <td>
                    <ScissorsPeakCell score10={row.noneMilPeak10} peaks={row.noneMilPeakAxes} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <ol className="dash-mobile-list">
            {mobileRows.map(({ rank, tied, row }) => (
              <li key={row.en}>
                <div className="dash-mobile-head dash-row-head">
                  <DashboardRankBadge rank={rank} tied={tied} />
                  <DashboardCivLink en={row.en} boardId="scissors" />
                </div>
                <dl>
                  <div>
                    <dt>有金至缺金均分</dt>
                    <dd className="num nw">
                      {formatAvgFromSum10(row.fullSum10, 7)} 至 {formatAvgFromSum10(row.noneSum10, 7)}（{formatSignedAvgDelta(row.diffSum10, 7)}）
                    </dd>
                  </div>
                  <div>
                    <dt>无金最强主力</dt>
                    <dd className="dash-peak-dd">
                      <ScissorsPeakCell score10={row.noneMilPeak10} peaks={row.noneMilPeakAxes} />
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
            total={ranked.length}
            onToggle={(viaKeyboard) => {
              expandFocus({ resolveContainer: () => tableRef.current, expanded, viaKeyboard });
              setExpanded((value) => !value);
            }}
          />
        </div>
        <DashboardListNote>主力列兵种为该轴首推免金代表，分数反映整条轴无金表现；免金转化科技按已研究生效计。点击榜单中的文明链接查看详情。</DashboardListNote>
      </>
    );
  }

  return (
    <section id="dash-scissors" className="dash-topic" aria-labelledby="dash-scissors-title">
      <div className="dash-topic-head">
        <div>
          <p className="ds-kicker">
            <span className="ds-diamond" aria-hidden="true" /> 01
          </p>
          <h2 id="dash-scissors-title" tabIndex={-1}>
            没金时谁最能打（{EVAL_AGE_SHORT_ZH[age]}时代）
          </h2>
          <p className="dash-scissors-desc">对比同一时代有金与缺金时的 7 项表现，定位断金掉分最狠的文明与后期垃圾兵强国。</p>
        </div>
      </div>
      <div className="dash-filter-row ds-wrap">
        <DashboardAgeSegmented
          label="时代"
          value={String(age)}
          options={buildAgeOptions([4, 3, 2], { short: true })}
          onChange={(v) => {
            setExpanded(false);
            onAgeChange(Number(v) as EvalAge);
          }}
        />
        <DashboardSegmented<ScissorsSortKey>
          label="排序"
          value={sortKey}
          options={[
            { value: 'drop', label: '最怕没金' },
            { value: 'noneAvg', label: '无金均分最强' },
            { value: 'noneMilPeak', label: '无金主力最强' },
          ]}
          onChange={(next) => {
            setExpanded(false);
            setSortKey(next);
          }}
        />
      </div>
      {body}
    </section>
  );
}
