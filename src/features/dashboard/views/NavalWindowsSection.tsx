import { useMemo, useRef, useState } from 'react';
import { civs } from '../../../data';
import { useNavalEvaluation } from '../../../data/useNavalEvaluation';
import { EVAL_AGE_SHORT_ZH } from '../../../domain/civEvaluationMeta';
import { NAVAL_AXES, type EvalAge } from '../../../domain/civEvaluationTypes';
import { formatAvgFromSum10, formatTenth, sliceTopWithTies } from '../../../domain/dashboardRank';
import { computeNavalWindow, type NavalWindowResult } from '../../../domain/dashboardWindows';
import {
  DashboardCivLink,
  DashboardCivName,
  DashboardExpandButton,
  DashboardRankBadge,
  DashboardSliceError,
  DashboardSliceSkeleton,
  navalAxisZh,
} from '../components/DashboardPrimitives';
import { useDashboardExpandFocus, useDashboardRetryFocus } from '../components/useDashboardFocus';

export default function NavalWindowsSection({ age, onReturnLand }: { age: EvalAge; onReturnLand: () => void }) {
  const state = useNavalEvaluation(age, true);
  const [expanded, setExpanded] = useState(false);
  const tableRef = useRef<HTMLDivElement>(null);
  const expandFocus = useDashboardExpandFocus();
  const computed = useMemo(() => {
    if (!state.data) return { result: null as NavalWindowResult | null, computeError: null as string | null };
    try {
      return { result: computeNavalWindow(state.data, civs), computeError: null as string | null };
    } catch (error) {
      return { result: null, computeError: error instanceof Error ? error.message : String(error) };
    }
  }, [state.data]);
  const result = computed.result;
  const markRetryFocus = useDashboardRetryFocus('dash-naval-title', Boolean(!state.error && !computed.computeError && result));
  let body;
  if (state.error || computed.computeError) {
    body = (
      <DashboardSliceError
        sliceLabel={`${EVAL_AGE_SHORT_ZH[age]}海战`}
        onRetry={() => {
          markRetryFocus();
          state.retry();
        }}
        secondaryAction={{ label: '返回陆战', onClick: onReturnLand }}
      />
    );
  } else if (!result) {
    body = <DashboardSliceSkeleton label={`${EVAL_AGE_SHORT_ZH[age]}海战`} />;
  } else {
    const desktopShown = expanded ? result.overall : sliceTopWithTies(result.overall);
    const mobileShown = expanded ? result.overall : sliceTopWithTies(result.overall, 5);
    body = (
      <>
        <div className="dash-naval-leaders ds-grid-2">
          {result.leaders.map((leader) => {
            const axis = NAVAL_AXES.find((item) => item.key === leader.axis)!;
            return (
              <article key={leader.axis} className={`ds-subcard ds-grid-sm dash-leader-card${leader.unlocked ? '' : ' locked'}`}>
                <span className="dash-leader-axis ds-field-label">{axis.zh}</span>
                {leader.unlocked ? (
                  <>
                    <strong className="num nw">{formatTenth(leader.score10)}</strong>
                    <div className="dash-leader-civs ds-wrap">
                      {leader.leaders.map((en) => (
                        <DashboardCivName key={en} en={en} />
                      ))}
                    </div>
                  </>
                ) : (
                  <strong className="dash-status-badge large">本时代未解锁</strong>
                )}
              </article>
            );
          })}
        </div>
        <div ref={tableRef} className="dash-table-wrap ds-surface">
          <table className="dash-table dash-naval-table">
            <thead>
              <tr>
                <th>排名</th>
                <th>文明</th>
                <th>6 项均分</th>
                <th>最高单项</th>
                <th>缺线说明</th>
              </tr>
            </thead>
            <tbody>
              {desktopShown.map(({ rank, tied, item: row }) => {
                return (
                  <tr key={row.en}>
                    <td>
                      <DashboardRankBadge rank={rank} tied={tied} />
                    </td>
                    <td>
                      <DashboardCivLink en={row.en} boardId="naval" />
                    </td>
                    <td>
                      <span className="num nw">{formatAvgFromSum10(row.sum10, 6)}</span>
                    </td>
                    <td>
                      <span className="num nw">{formatTenth(row.max10)}</span>
                    </td>
                    <td>
                      {row.missingAxes.length
                        ? row.missingAxes.map((axis) => (
                            <span key={axis.key} className="dash-status-badge">
                              {navalAxisZh(axis.key)} {axis.status === 'age-locked' ? '本时代未解锁' : '缺线'} (<span className="num nw">{formatTenth(0)}</span>
                              )
                            </span>
                          ))
                        : '—'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <ol className="dash-mobile-list">
            {mobileShown.map(({ rank, tied, item: row }) => {
              return (
                <li key={row.en}>
                  <div className="dash-mobile-head dash-row-head">
                    <DashboardRankBadge rank={rank} tied={tied} />
                    <DashboardCivLink en={row.en} boardId="naval" />
                  </div>
                  <dl>
                    <div>
                      <dt>6 项均分</dt>
                      <dd className="num nw">{formatAvgFromSum10(row.sum10, 6)}</dd>
                    </div>
                    <div>
                      <dt>最高单项</dt>
                      <dd className="num nw">{formatTenth(row.max10)}</dd>
                    </div>
                  </dl>
                </li>
              );
            })}
          </ol>
        </div>
        <div className="dash-table-footer">
          <DashboardExpandButton
            expanded={expanded}
            total={result.overall.length}
            onToggle={(viaKeyboard) => {
              expandFocus({ resolveContainer: () => tableRef.current, expanded, viaKeyboard });
              setExpanded((value) => !value);
            }}
          />
        </div>
      </>
    );
  }
  return (
    <section id="dash-naval" className="dash-topic" aria-labelledby="dash-naval-title">
      <div className="dash-topic-head">
        <div>
          <p className="ds-kicker">
            <span className="ds-diamond" aria-hidden="true" /> 01
          </p>
          <h2 id="dash-naval-title" tabIndex={-1}>
            海战各时代强弱与船线领跑（{EVAL_AGE_SHORT_ZH[age]}时代）
          </h2>
        </div>
      </div>
      <div className="dash-info-strip">
        <p>
          海战主力战船都消耗黄金，本榜固定按有金状态评估（无缺金切换）；封建与城堡全 <span className="num nw">56 国</span>尚未解锁攻城战船（计{' '}
          <span className="num nw">0</span>），全时代有 <span className="num nw">6 国</span>缺少爆破船线（计 <span className="num nw">0</span>），
          <span className="num nw">6</span> 项均分保留完整分母。
        </p>
      </div>
      {body}
    </section>
  );
}
