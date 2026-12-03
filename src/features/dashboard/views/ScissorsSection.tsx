import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { civs } from '../../../data';
import type { CivEvaluationState } from '../../../data/civEvaluation';
import { EVAL_AGE_SHORT_ZH } from '../../../domain/civEvaluationMeta';
import type { EvalAge } from '../../../domain/civEvaluationTypes';
import { formatAvgFromSum10, formatSignedAvgDelta, formatSignedTenth, formatTenth, sliceTopWithTies } from '../../../domain/dashboardRank';
import { buildCompareEvalHref } from '../../../domain/dashboardUrl';
import { computeScissorsRanking, type ScissorsResult, type ScissorsRow, type ScissorsSortKey } from '../../../domain/dashboardWindows';
import { Icon } from '../../../shared/ui/Icon';
import {
  DashboardCivActions,
  DashboardCivName,
  DashboardCivNames,
  DashboardExpandButton,
  DashboardListNote,
  DashboardRankBadge,
  DashboardRepresentativeLink,
  DashboardSegmented,
  DashboardSliceError,
  DashboardSliceSkeleton,
  landAxisZh,
} from '../components/DashboardPrimitives';

const sliceLabel = (age: EvalAge) => `${EVAL_AGE_SHORT_ZH[age]}陆战缺金`;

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
  const computed = useMemo(() => {
    if (!full.data || !none.data) return { result: null as ScissorsResult | null, computeError: null as string | null };
    try {
      return { result: computeScissorsRanking(full.data, none.data, civs), computeError: null as string | null };
    } catch (error) {
      return { result: null, computeError: error instanceof Error ? error.message : String(error) };
    }
  }, [full.data, none.data]);
  const result = computed.result;
  const openGoldFreeTechs = () => navigate({ pathname: '/dashboard', search: '?tab=economy' }, { state: { focusSection: 'dash-econ-a2' } });

  let body;
  if (full.error || none.error || computed.computeError) {
    body = (
      <DashboardSliceError
        sliceLabel={sliceLabel(age)}
        onRetry={(none.error ? none : full).retry}
        secondaryAction={age !== 4 ? { label: '切回帝王时代', onClick: () => onAgeChange(4) } : undefined}
      />
    );
  } else if (!result) {
    body = <DashboardSliceSkeleton label={sliceLabel(age)} />;
  } else {
    const ranked = result.rankings[sortKey];
    const shown = expanded ? ranked : sliceTopWithTies(ranked);
    const widthFor = (row: ScissorsRow) => `${Math.max(4, Math.round((Math.abs(row.diffSum10) / Math.max(1, Math.abs(result.kpis.largestDrop.value10))) * 100))}%`;
    const rows = shown.map(({ rank, tied, item: row }) => ({ rank, tied, row, compareHref: buildCompareEvalHref({ a: row.en, age, gold: 'none' }) }));
    body = (
      <>
        <div className="dash-kpi-grid" aria-label="缺金对比摘要指标">
          <div className="dash-kpi">
            <span>断金后均分掉最多</span>
            <strong className="num nw">{formatSignedAvgDelta(result.kpis.largestDrop.value10, 7)}</strong>
            <small><DashboardCivNames ens={result.kpis.largestDrop.ens} /></small>
          </div>
          <div className="dash-kpi">
            <span>没金时 7 项均分最高</span>
            <strong className="num nw">{formatAvgFromSum10(result.kpis.bestNoneAvg.value10, 7)}</strong>
            <small><DashboardCivNames ens={result.kpis.bestNoneAvg.ens} /></small>
          </div>
          <div className="dash-kpi">
            <span>断金后主力最高分掉最多</span>
            <strong className="num nw">{formatSignedTenth(result.kpis.largestMilPeakDrop.value10)}</strong>
            <small><DashboardCivNames ens={result.kpis.largestMilPeakDrop.ens} /></small>
          </div>
        </div>
        <div className="dash-cross-link">
          <p>想看哪些科技能让金兵训练不再花金？</p>
          <button type="button" className="dash-cross-link-btn" onClick={openGoldFreeTechs}>
            去「经济与爆兵」看 <span className="num nw">4 项</span>免金转化科技 <Icon name="arrow-right" />
          </button>
        </div>
        <div className="dash-table-wrap">
          <table className="dash-table dash-scissors-table">
            <thead>
              <tr><th>排名</th><th>文明</th><th>有金均分</th><th>缺金均分</th><th>缺金落差</th><th>无金最强主力</th><th className="actions">核对</th></tr>
            </thead>
            <tbody>
              {rows.map(({ rank, tied, row, compareHref }) => (
                <tr key={row.en}>
                  <td><DashboardRankBadge rank={rank} tied={tied} /></td>
                  <td><DashboardCivName en={row.en} /></td>
                  <td><span className="num nw">{formatAvgFromSum10(row.fullSum10, 7)}</span></td>
                  <td><span className="num nw">{formatAvgFromSum10(row.noneSum10, 7)}</span></td>
                  <td><span className="dash-delta-pill"><span className="num nw">{formatSignedAvgDelta(row.diffSum10, 7)}</span><span className="dash-bar-track"><span className="dash-bar-fill" style={{ width: widthFor(row) }} /></span></span></td>
                  <td><span className="num nw">{formatTenth(row.noneMilPeak10)}</span><small>（{row.noneMilPeakAxes.map(landAxisZh).join('、')}，{formatSignedTenth(row.milPeakDiff10)}）</small></td>
                  <td className="actions"><DashboardCivActions en={row.en} compareHref={compareHref} /></td>
                </tr>
              ))}
            </tbody>
          </table>
          <ol className="dash-mobile-list">
            {rows.map(({ rank, tied, row, compareHref }) => (
              <li key={row.en}>
                <div className="dash-mobile-head"><DashboardRankBadge rank={rank} tied={tied} /><DashboardCivName en={row.en} /></div>
                <dl>
                  <div><dt>有金至缺金均分</dt><dd className="num nw">{formatAvgFromSum10(row.fullSum10, 7)} 至 {formatAvgFromSum10(row.noneSum10, 7)}（{formatSignedAvgDelta(row.diffSum10, 7)}）</dd></div>
                  <div><dt>无金最强主力</dt><dd className="num nw">{formatTenth(row.noneMilPeak10)}（{row.noneMilPeakAxes.map(landAxisZh).join('、')}，{formatSignedTenth(row.milPeakDiff10)}）</dd></div>
                </dl>
                <DashboardCivActions en={row.en} compareHref={compareHref} />
              </li>
            ))}
          </ol>
        </div>
        <div className="dash-table-footer"><DashboardExpandButton expanded={expanded} total={ranked.length} onToggle={() => setExpanded((value) => !value)} /></div>
        <DashboardListNote>点「去对比」会直接带入缺金状态；进入文明对比页后可在顶部评估栏查看相对有金的分差变化，对侧文明自动补齐。</DashboardListNote>
        <div className="dash-mobile-rep"><DashboardRepresentativeLink href={buildCompareEvalHref({ a: result.representative.a, b: result.representative.b, age, gold: 'none' })} a={result.representative.a} b={result.representative.b} /></div>
      </>
    );
  }

  return (
    <section id="dash-scissors" className="dash-topic" aria-labelledby="dash-scissors-title">
      <div className="dash-topic-head">
        <div>
          <p className="ds-kicker"><span className="ds-diamond" aria-hidden="true" /> 01</p>
          <h2 id="dash-scissors-title">没金时谁最能打（{EVAL_AGE_SHORT_ZH[age]}时代）</h2>
          <p className="dash-scissors-desc">对比同一时代有金与缺金时的 7 项表现，定位断金掉分最狠的文明与后期垃圾兵强国。</p>
        </div>
        {result && <DashboardRepresentativeLink href={buildCompareEvalHref({ a: result.representative.a, b: result.representative.b, age, gold: 'none' })} a={result.representative.a} b={result.representative.b} />}
      </div>
      <div className="dash-filter-row">
        <DashboardSegmented<EvalAge>
          label="时代"
          value={age}
          options={[{ value: 4, label: '帝王' }, { value: 3, label: '城堡' }, { value: 2, label: '封建' }]}
          onChange={(next) => {
            setExpanded(false);
            onAgeChange(next);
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
