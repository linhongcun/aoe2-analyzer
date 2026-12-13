import { useMemo, useRef, useState } from 'react';
import { civs } from '../../../data';
import type { CivEvaluationState } from '../../../data/civEvaluation';
import { EVAL_AGE_SHORT_ZH } from '../../../domain/civEvaluationMeta';
import type { EvalAge } from '../../../domain/civEvaluationTypes';
import { formatSignedTenth, formatTenth, type RankedRow } from '../../../domain/dashboardRank';
import { computeNoGoldEcoShift, type NoGoldEcoShiftRow } from '../../../domain/dashboardWindows';
import {
  DashboardCivName,
  DashboardExpandButton,
  DashboardListNote,
  DashboardRankBadge,
  DashboardSliceSkeleton,
  deltaToneClass,
} from '../components/DashboardPrimitives';
import { useDashboardExpandFocus } from '../components/useDashboardFocus';
import './windows-eco.css';

function ShiftColumnList({ rows, tone }: { rows: readonly RankedRow<NoGoldEcoShiftRow>[]; tone: 'gains' | 'drops' }) {
  return (
    <ol className="nogold-eco-list ds-grid-sm ds-list-reset">
      {rows.map(({ rank, tied, item: row }) => (
        <li key={row.en} className="nogold-eco-item ds-subcard ds-grid-sm" data-nogold-eco-civ={row.en}>
          <div className="nogold-eco-item-top ds-row-wrap-between">
            <span className="nogold-eco-item-who ds-row-wrap">
              <DashboardRankBadge rank={rank} tied={tied} />
              <DashboardCivName en={row.en} />
            </span>
            <span className={`num nw ${tone === 'gains' ? 'win-delta-good' : 'win-delta-bad'}`}>{formatSignedTenth(row.delta10)}</span>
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

export default function NoGoldEcoShiftSection({ full, none, age }: { full: CivEvaluationState; none: CivEvaluationState; age: EvalAge }) {
  const [expandedAge, setExpandedAge] = useState<EvalAge | null>(null);
  const allTableRef = useRef<HTMLDivElement>(null);
  const expandFocus = useDashboardExpandFocus();
  const expanded = expandedAge === age;
  const ageZh = EVAL_AGE_SHORT_ZH[age];

  const computed = useMemo(() => {
    if (!full.data || !none.data) return { result: null, computeError: null as string | null };
    try {
      return { result: computeNoGoldEcoShift(full.data, none.data, civs), computeError: null as string | null };
    } catch (error) {
      return { result: null, computeError: error instanceof Error ? error.message : String(error) };
    }
  }, [full.data, none.data]);

  if (full.error || none.error || computed.computeError) return null;
  const result = computed.result;
  const gainsPill = !result
    ? ''
    : result.gains.length === 0
      ? '0 国正增幅'
      : result.gains.length <= 5
        ? `仅 ${result.gains.length} 国正增幅`
        : `${result.gains.length} 国正增幅 · 显 Top 5`;
  const dropsPill = !result ? '' : result.drops.length <= 5 ? `仅 ${result.drops.length} 国下降` : '显 Top 5（含并列）';

  return (
    <section id="dash-nogold-eco" className="dash-topic" aria-labelledby="dash-nogold-eco-title">
      <div className="dash-topic-head">
        <div>
          <p className="ds-kicker">
            <span className="ds-diamond" aria-hidden="true" /> 02
          </p>
          <h2 id="dash-nogold-eco-title">单看经济轴：同代缺金变化（{ageZh}时代 · 满金至缺金）</h2>
          <p>随上方时代切换同步更新，仅比较同一时代经济轴的满金与缺金分差；左栏只列真正反超的文明，右栏看断金下滑最狠的文明。</p>
        </div>
      </div>

      {!result ? (
        <DashboardSliceSkeleton label={`${ageZh}时代经济轴缺金变化`} />
      ) : (
        <>
          <div className="nogold-eco-grid ds-grid-2">
            <article className="nogold-eco-col gains ds-card ds-grid" data-testid="nogold-eco-gains">
              <header className="nogold-eco-col-head ds-row-wrap-between">
                <h3>
                  缺金经济逆转（<span className="num nw">Δ &gt; 0</span>）
                </h3>
                <span className="nogold-eco-pill gains num nw">{gainsPill}</span>
              </header>
              {result.gains.length === 0 ? (
                <p className="nogold-eco-boundary ds-inset ds-text2-xs">当前{ageZh}时代暂无缺金后经济轴上升的文明。</p>
              ) : (
                <>
                  <ShiftColumnList rows={result.topGains} tone="gains" />
                  {result.gains.length < 5 && (
                    <p className="nogold-eco-boundary ds-inset ds-text2-xs">
                      当前{ageZh}时代仅 <span className="num nw">{result.gains.length} 国</span>缺金经济轴上升，不把负值强塞进逆转榜。
                    </p>
                  )}
                </>
              )}
            </article>
            <article className="nogold-eco-col drops ds-card ds-grid" data-testid="nogold-eco-drops">
              <header className="nogold-eco-col-head ds-row-wrap-between">
                <h3>
                  缺金经济崩盘（<span className="num nw">Δ &lt; 0</span>）
                </h3>
                <span className="nogold-eco-pill drops num nw">{dropsPill}</span>
              </header>
              {result.drops.length === 0 ? (
                <p className="nogold-eco-boundary ds-inset ds-text2-xs">当前{ageZh}时代暂无缺金后经济轴下降的文明。</p>
              ) : (
                <ShiftColumnList rows={result.topDrops} tone="drops" />
              )}
            </article>
          </div>
          <div className="dash-table-footer">
            <DashboardExpandButton
              expanded={expanded}
              total={result.allRanked.length}
              onToggle={(viaKeyboard) => {
                expandFocus({ resolveContainer: () => allTableRef.current, expanded, viaKeyboard });
                setExpandedAge((c) => (c === age ? null : age));
              }}
              collapseLabel={
                <>
                  收起至 <span className="num nw">Top 5</span>
                </>
              }
              expandLabel={
                <>
                  展开全部 <span className="num nw">{result.allRanked.length} 国</span>经济轴变化
                </>
              }
            />
          </div>
          {expanded && (
            <div ref={allTableRef} className="dash-table-wrap nogold-eco-all-wrap ds-surface" data-testid="nogold-eco-all-table">
              <table className="dash-table">
                <thead>
                  <tr>
                    <th>排名</th>
                    <th>文明</th>
                    <th>有金经济分</th>
                    <th>缺金经济分</th>
                    <th>经济轴差值</th>
                  </tr>
                </thead>
                <tbody>
                  {result.allRanked.map(({ rank, tied, item: row }) => (
                    <tr key={row.en}>
                      <td>
                        <DashboardRankBadge rank={rank} tied={tied} />
                      </td>
                      <td>
                        <DashboardCivName en={row.en} />
                      </td>
                      <td>
                        <span className="num nw">{formatTenth(row.full10)}</span>
                      </td>
                      <td>
                        <span className="num nw">{formatTenth(row.none10)}</span>
                      </td>
                      <td>
                        <span className={`num nw ${deltaToneClass(row.delta10)}`}>{formatSignedTenth(row.delta10)}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <ol className="dash-mobile-list">
                {result.allRanked.map(({ rank, tied, item: row }) => (
                  <li key={row.en}>
                    <div className="dash-mobile-head">
                      <DashboardRankBadge rank={rank} tied={tied} />
                      <DashboardCivName en={row.en} />
                      <span className={`num nw ${deltaToneClass(row.delta10)}`}>{formatSignedTenth(row.delta10)}</span>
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
          )}
          <DashboardListNote>
            分数仅反映同一时代 <span className="num nw">{civs.length} 国</span>经济轴的相对位置，不能换算成每分钟采集量或排位胜率。
          </DashboardListNote>
        </>
      )}
    </section>
  );
}
