import { useMemo, useState } from 'react';
import { civs } from '../../../data';
import { EVAL_AGE_SHORT_ZH } from '../../../domain/civEvaluationMeta';
import type { EvalAge } from '../../../domain/civEvaluationTypes';
import { formatAvgFromSum10, formatSignedAvgDelta, formatSignedTenth, formatTenth, sliceTopWithTies } from '../../../domain/dashboardRank';
import { buildCompareEvalHref } from '../../../domain/dashboardUrl';
import { computeScissorsRanking, type ScissorsResult, type ScissorsRow, type ScissorsSortKey } from '../../../domain/dashboardWindows';
import type { LandSliceStates } from './LandWindowsContent';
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

const AGE_KEY = {
  4: ['a4Full', 'a4None'],
  3: ['a3Full', 'a3None'],
  2: ['a2Full', 'a2None'],
} as const;

const sliceLabel = (age: EvalAge) => `${EVAL_AGE_SHORT_ZH[age]}陆战缺金`;

function fullFor(states: LandSliceStates, age: EvalAge) {
  return states[AGE_KEY[age][0]];
}
function noneFor(states: LandSliceStates, age: EvalAge) {
  return states[AGE_KEY[age][1]];
}

export default function ScissorsSection({ states, age, onAgeChange }: { states: LandSliceStates; age: EvalAge; onAgeChange: (age: EvalAge) => void }) {
  const [sortKey, setSortKey] = useState<ScissorsSortKey>('drop');
  const [expanded, setExpanded] = useState(false);
  const full = fullFor(states, age);
  const none = noneFor(states, age);
  const computed = useMemo(() => {
    if (!full.data || !none.data) return { result: null as ScissorsResult | null, computeError: null as string | null };
    try {
      return { result: computeScissorsRanking(full.data, none.data, civs), computeError: null as string | null };
    } catch (error) {
      return { result: null, computeError: error instanceof Error ? error.message : String(error) };
    }
  }, [full.data, none.data]);
  const result = computed.result;

  let body;
  if (full.error || none.error || computed.computeError) {
    body = (
      <DashboardSliceError
        sliceLabel={sliceLabel(age)}
        onRetry={(none.error ? none : full).retry}
        secondaryAction={age !== 4 ? { label: '切回帝王时代切片', onClick: () => onAgeChange(4) } : undefined}
      />
    );
  } else if (!result) {
    body = <DashboardSliceSkeleton label={sliceLabel(age)} />;
  } else {
    const ranked = result.rankings[sortKey];
    const shown = expanded ? ranked : sliceTopWithTies(ranked);
    const widthFor = (row: ScissorsRow) => `${Math.max(4, Math.round((Math.abs(row.diffSum10) / Math.max(1, Math.abs(result.kpis.largestDrop.value10))) * 100))}%`;
    const rows = shown.map(({ rank, tied, item: row }) => {
      const compareHref = buildCompareEvalHref({ a: row.en, age, gold: 'none' });
      return { rank, tied, row, compareHref };
    });
    body = (
      <>
        <div className="dash-kpi-grid" aria-label="剪刀差摘要指标">
          <div className="dash-kpi">
            <span>7 维均分最大落差</span>
            <strong className="num nw">{formatSignedAvgDelta(result.kpis.largestDrop.value10, 7)}</strong>
            <small><DashboardCivNames ens={result.kpis.largestDrop.ens} /></small>
          </div>
          <div className="dash-kpi">
            <span>缺金 7 维均分最高</span>
            <strong className="num nw">{formatAvgFromSum10(result.kpis.bestNoneAvg.value10, 7)}</strong>
            <small><DashboardCivNames ens={result.kpis.bestNoneAvg.ens} /></small>
          </div>
          <div className="dash-kpi">
            <span>主战 4 轴峰值最大降幅</span>
            <strong className="num nw">{formatSignedTenth(result.kpis.largestMilPeakDrop.value10)}</strong>
            <small><DashboardCivNames ens={result.kpis.largestMilPeakDrop.ens} /></small>
          </div>
        </div>
        <div className="dash-table-wrap">
          <table className="dash-table dash-scissors-table">
            <thead>
              <tr>
                <th>排名</th>
                <th>文明</th>
                <th>满金均分</th>
                <th>缺金均分</th>
                <th>剪刀差</th>
                <th>缺金主战峰</th>
                <th className="actions">验证动作</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ rank, tied, row, compareHref }) => (
                <tr key={row.en}>
                  <td><DashboardRankBadge rank={rank} tied={tied} /></td>
                  <td><DashboardCivName en={row.en} /></td>
                  <td><span className="num nw">{formatAvgFromSum10(row.fullSum10, 7)}</span></td>
                  <td><span className="num nw">{formatAvgFromSum10(row.noneSum10, 7)}</span></td>
                  <td>
                    <span className="dash-delta-pill">
                      <span className="num nw">{formatSignedAvgDelta(row.diffSum10, 7)}</span>
                      <span className="dash-bar-track"><span className="dash-bar-fill" style={{ width: widthFor(row) }} /></span>
                    </span>
                  </td>
                  <td>
                    <span className="num nw">{formatTenth(row.noneMilPeak10)}</span>
                    <small>（{row.noneMilPeakAxes.map(landAxisZh).join('、')}，{formatSignedTenth(row.milPeakDiff10)}）</small>
                  </td>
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
                  <div><dt>满金至缺金均分</dt><dd className="num nw">{formatAvgFromSum10(row.fullSum10, 7)} 至 {formatAvgFromSum10(row.noneSum10, 7)}（{formatSignedAvgDelta(row.diffSum10, 7)}）</dd></div>
                  <div><dt>缺金主战峰</dt><dd className="num nw">{formatTenth(row.noneMilPeak10)}（{row.noneMilPeakAxes.map(landAxisZh).join('、')}，{formatSignedTenth(row.milPeakDiff10)}）</dd></div>
                </dl>
                <DashboardCivActions en={row.en} compareHref={compareHref} />
              </li>
            ))}
          </ol>
        </div>
        <div className="dash-table-footer">
          <DashboardExpandButton expanded={expanded} total={ranked.length} onToggle={() => setExpanded((value) => !value)} />
        </div>
        <DashboardListNote>
          点击「对比验证」默认落到缺金切片；对比页评估栏内建的相对满金 deltas 可立即核对另一端，对侧文明由对比页自动补齐。
        </DashboardListNote>
      </>
    );
  }

  return (
    <section id="dash-scissors" className="dash-topic" aria-labelledby="dash-scissors-title">
      <div className="dash-topic-head">
        <div>
          <p className="ds-kicker"><span className="ds-diamond" aria-hidden="true" /> 01</p>
          <h2 id="dash-scissors-title">有金至缺金剪刀差（{EVAL_AGE_SHORT_ZH[age]}时代）</h2>
          <p>横向对比同代黄金充足与后期缺金切片，定位黄金耗尽即断崖的文明与无金垃圾兵强国。</p>
        </div>
        {result && <DashboardRepresentativeLink href={buildCompareEvalHref({ a: result.representative.a, b: result.representative.b, age, gold: 'none' })} a={result.representative.a} b={result.representative.b} />}
      </div>
      <div className="dash-filter-row">
        <DashboardSegmented<EvalAge>
          label="时代切片"
          value={age}
          options={[{ value: 4, label: '帝王' }, { value: 3, label: '城堡' }, { value: 2, label: '封建' }]}
          onChange={(next) => {
            setExpanded(false);
            onAgeChange(next);
          }}
        />
        <DashboardSegmented<ScissorsSortKey>
          label="排序维度"
          value={sortKey}
          options={[
            { value: 'drop', label: '黄金依赖断崖' },
            { value: 'noneAvg', label: '缺金综合均分' },
            { value: 'noneMilPeak', label: '缺金主战 4 轴峰值' },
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
