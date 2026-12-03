import { useMemo, useState } from 'react';
import { civs } from '../../../data';
import { useNavalEvaluation } from '../../../data/useNavalEvaluation';
import { EVAL_AGE_SHORT_ZH } from '../../../domain/civEvaluationMeta';
import { NAVAL_AXES, type EvalAge } from '../../../domain/civEvaluationTypes';
import { formatAvgFromSum10, formatTenth, sliceTopWithTies } from '../../../domain/dashboardRank';
import { buildCompareEvalHref } from '../../../domain/dashboardUrl';
import { computeNavalWindow, type NavalWindowResult } from '../../../domain/dashboardWindows';
import {
  DashboardCivActions,
  DashboardCivName,
  DashboardExpandButton,
  DashboardRankBadge,
  DashboardRepresentativeLink,
  DashboardSliceError,
  DashboardSliceSkeleton,
  navalAxisZh,
} from '../components/DashboardPrimitives';

export default function NavalWindowsSection({ age, onReturnLand }: { age: EvalAge; onReturnLand: () => void }) {
  const state = useNavalEvaluation(age, true);
  const [expanded, setExpanded] = useState(false);
  const computed = useMemo(() => {
    if (!state.data) return { result: null as NavalWindowResult | null, computeError: null as string | null };
    try {
      return { result: computeNavalWindow(state.data, civs), computeError: null as string | null };
    } catch (error) {
      return { result: null, computeError: error instanceof Error ? error.message : String(error) };
    }
  }, [state.data]);
  const result = computed.result;
  let body;
  if (state.error || computed.computeError) {
    body = <DashboardSliceError sliceLabel={`${EVAL_AGE_SHORT_ZH[age]}海战`} onRetry={state.retry} secondaryAction={{ label: '返回陆战视图', onClick: onReturnLand }} />;
  } else if (!result) {
    body = <DashboardSliceSkeleton label={`${EVAL_AGE_SHORT_ZH[age]}海战`} />;
  } else {
    const shown = expanded ? result.overall : sliceTopWithTies(result.overall);
    body = (
      <>
        <div className="dash-naval-leaders">
          {result.leaders.map((leader) => {
            const axis = NAVAL_AXES.find((item) => item.key === leader.axis)!;
            return (
              <article key={leader.axis} className={`dash-leader-card${leader.unlocked ? '' : ' locked'}`}>
                <span className="dash-leader-axis">{axis.zh}</span>
                {leader.unlocked ? (
                  <>
                    <strong className="num nw">{formatTenth(leader.score10)}</strong>
                    <div className="dash-leader-civs">
                      {leader.leaders.map((en) => <DashboardCivName key={en} en={en} />)}
                    </div>
                  </>
                ) : (
                  <strong className="dash-status-badge large">本时代未解锁</strong>
                )}
              </article>
            );
          })}
        </div>
        <div className="dash-table-wrap">
          <table className="dash-table dash-naval-table">
            <thead><tr><th>排名</th><th>文明</th><th>6 维综合</th><th>最高单轴</th><th>状态标注</th><th className="actions">验证动作</th></tr></thead>
            <tbody>
              {shown.map(({ rank, tied, item: row }) => {
                const href = buildCompareEvalHref({ a: row.en, theater: 'naval', age });
                return (
                  <tr key={row.en}>
                    <td><DashboardRankBadge rank={rank} tied={tied} /></td>
                    <td><DashboardCivName en={row.en} /></td>
                    <td><span className="num nw">{formatAvgFromSum10(row.sum10, 6)}</span></td>
                    <td><span className="num nw">{formatTenth(row.max10)}</span></td>
                    <td>{row.missingAxes.length ? row.missingAxes.map((axis) => <span key={axis.key} className="dash-status-badge">{navalAxisZh(axis.key)} {axis.status === 'age-locked' ? '本时代未解锁' : '缺线'} (<span className="num nw">{formatTenth(0)}</span>)</span>) : '—'}</td>
                    <td className="actions"><DashboardCivActions en={row.en} compareHref={href} naval /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <ol className="dash-mobile-list">
            {shown.map(({ rank, tied, item: row }) => {
              const href = buildCompareEvalHref({ a: row.en, theater: 'naval', age });
              return (
                <li key={row.en}>
                  <div className="dash-mobile-head"><DashboardRankBadge rank={rank} tied={tied} /><DashboardCivName en={row.en} /></div>
                  <dl><div><dt>6 维综合</dt><dd className="num nw">{formatAvgFromSum10(row.sum10, 6)}</dd></div><div><dt>最高单轴</dt><dd className="num nw">{formatTenth(row.max10)}</dd></div></dl>
                  <DashboardCivActions en={row.en} compareHref={href} naval />
                </li>
              );
            })}
          </ol>
        </div>
        <div className="dash-table-footer"><DashboardExpandButton expanded={expanded} total={result.overall.length} onToggle={() => setExpanded((value) => !value)} /></div>
      </>
    );
  }
  return (
    <section id="dash-naval" className="dash-topic" aria-labelledby="dash-naval-title">
      <div className="dash-topic-head">
        <div>
          <p className="ds-kicker"><span className="ds-diamond" aria-hidden="true" /> 04</p>
          <h2 id="dash-naval-title">海战 6 维时代窗口与单项领跑（{EVAL_AGE_SHORT_ZH[age]}时代）</h2>
        </div>
        {result && <DashboardRepresentativeLink href={buildCompareEvalHref({ a: result.representative.a, b: result.representative.b, theater: 'naval', age })} a={result.representative.a} b={result.representative.b} />}
      </div>
      <div className="dash-info-strip">
        <p>海战全部战斗舰船均消耗黄金，固定按黄金充足口径评估（不设无金切换）；封建与城堡时代全 <span className="num nw">56 国</span>攻城舰船线未解锁（计 <span className="num nw">0</span>），全时代有 <span className="num nw">6</span> 个文明缺少爆破船线（计 <span className="num nw">0</span>），<span className="num nw">6</span> 轴均分保留全分母。</p>
      </div>
      {body}
    </section>
  );
}
