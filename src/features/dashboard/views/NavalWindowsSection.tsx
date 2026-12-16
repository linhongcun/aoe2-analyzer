import { Fragment, useMemo, useRef } from 'react';
import { civByEn, civs } from '../../../data';
import { useNavalEvaluation } from '../../../data/useNavalEvaluation';
import { EVAL_AGE_SHORT_ZH } from '../../../domain/civEvaluationMeta';
import { NAVAL_AXES, type EvalAge, type NavalAxisStatus } from '../../../domain/civEvaluationTypes';
import { formatAvgFromSum10, formatTenth, sliceTopWithTies } from '../../../domain/dashboardRank';
import { computeNavalWindow, type NavalOverallRow, type NavalWindowResult } from '../../../domain/dashboardWindows';
import { useMediaQuery } from '../../../shared/utils/useMediaQuery';
import { Icon } from '../../../shared/ui/Icon';
import {
  DashboardCivLink,
  DashboardCivName,
  DashboardExpandButton,
  DashboardRankBadge,
  DashboardScoreVisual,
  DashboardSliceError,
  DashboardSliceSkeleton,
  navalAxisZh,
} from '../components/DashboardPrimitives';
import { DashboardRankBar } from '../components/DashboardRankBar';
import { useDashboardEntryState, useDashboardExpandFocus, useDashboardRetryFocus } from '../components/useDashboardFocus';

function navalStatusText(status: NavalAxisStatus): string {
  if (status === 'age-locked') return '本时代未解锁 · 0.0 分';
  if (status === 'missing-line') return '缺线 · 0.0 分';
  return '';
}

function NavalEvidence({ result, row }: { result: NavalWindowResult; row: NavalOverallRow }) {
  const zh = civByEn(row.en)?.zh ?? row.en;
  const ageZh = EVAL_AGE_SHORT_ZH[result.age];
  return (
    <div className="dash-evidence-panel">
      <h4>{zh} · 6 项等权平均</h4>
      <div className="dash-evidence-scroll">
        <table className="dash-evidence-table">
          <thead>
            <tr>
              <th scope="col">项目</th>
              <th scope="col">{ageZh}</th>
            </tr>
          </thead>
          <tbody>
            {NAVAL_AXES.map((axis, index) => {
              const missing = row.missingAxes.find((item) => item.key === axis.key);
              return (
                <tr key={axis.key}>
                  <th scope="row">{axis.zh}</th>
                  <td>
                    {missing ? (
                      <span className="dash-status-badge">{navalStatusText(missing.status)}</span>
                    ) : (
                      <span className="num nw">{formatTenth(row.scores10[index] ?? 0)} 分</span>
                    )}
                  </td>
                </tr>
              );
            })}
            <tr>
              <th scope="row">合计均分</th>
              <td>
                <span className="num nw">{formatAvgFromSum10(row.sum10, 6)} 分</span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <p className="ds-muted-xs">
        {ageZh}合计 <span className="num nw">{(row.sum10 / 10).toFixed(1)} 分</span>，除以 <span className="num nw">6</span> 得{' '}
        <span className="num nw">{formatAvgFromSum10(row.sum10, 6)} 分</span>。{row.missingAxes.length ? '缺线或时代未解锁均按 0.0 分计入。' : '六项均可用。'}
      </p>
    </div>
  );
}

function EvidenceToggle({ row, open, controlId, onToggle }: { row: NavalOverallRow; open: boolean; controlId: string; onToggle: () => void }) {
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

export default function NavalWindowsSection({ age, onReturnLand }: { age: EvalAge; onReturnLand: () => void }) {
  const state = useNavalEvaluation(age, true);
  const [expandedAge, setExpandedAge] = useDashboardEntryState<EvalAge | null>('windows.naval.expandedAge', null);
  const [evidenceOpen, setEvidenceOpen] = useDashboardEntryState<Record<string, boolean>>('windows.naval.evidence', {});
  const tableRef = useRef<HTMLDivElement>(null);
  const expandFocus = useDashboardExpandFocus();
  const narrow = useMediaQuery('(max-width: 720px)');
  const expanded = expandedAge === age;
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
  const toggleEvidence = (row: NavalOverallRow) => {
    const key = `${age}:${row.en}`;
    setEvidenceOpen((current) => ({ ...current, [key]: !current[key] }));
  };
  const evidenceVisible = (row: NavalOverallRow) => evidenceOpen[`${age}:${row.en}`] === true;
  let body;
  if (state.error || computed.computeError) {
    body = (
      <DashboardSliceError
        sliceLabel={`${EVAL_AGE_SHORT_ZH[age]}海战`}
        incomplete={Boolean(computed.computeError)}
        detail={computed.computeError}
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
    const initialCount = sliceTopWithTies(result.overall, narrow ? 5 : 8).length;
    const shown = expanded ? result.overall : sliceTopWithTies(result.overall, narrow ? 5 : 8);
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
          均分从高到低。最高单项只排同分组内的先后。已显示{' '}
          <span className="num nw">
            {shown.length} / {result.overall.length} 国
          </span>
          。
        </p>
        {expanded && (
          <DashboardRankBar
            title={`${EVAL_AGE_SHORT_ZH[age]}海战`}
            count={result.overall.length}
            unit="国"
            conditions={['固定有金', '6 项均分降序']}
            onCollapse={() => setExpandedAge(null)}
          />
        )}
        <div ref={tableRef} className="dash-table-wrap ds-surface" data-dash-sticky-table>
          <table className="dash-table dash-naval-table">
            <thead>
              <tr>
                <th>名次</th>
                <th>文明</th>
                <th>六项均分</th>
                <th>最高单项</th>
                <th>计零依据</th>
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
                        <DashboardCivLink en={row.en} boardId="naval" />
                      </td>
                      <td>
                        <DashboardScoreVisual value10={row.sum10 / 6}>{formatAvgFromSum10(row.sum10, 6)}</DashboardScoreVisual>
                      </td>
                      <td>
                        <span className="num nw">{formatTenth(row.max10)}</span>
                      </td>
                      <td>
                        {row.missingAxes.length
                          ? row.missingAxes.map((axis) => (
                              <span key={axis.key} className="dash-status-badge">
                                {navalAxisZh(axis.key)} {navalStatusText(axis.status)}
                              </span>
                            ))
                          : '六项均可用'}
                      </td>
                      <td>
                        <EvidenceToggle row={row} open={open} controlId={`naval-${row.en}-evidence-desktop`} onToggle={() => toggleEvidence(row)} />
                      </td>
                    </tr>
                    {open && (
                      <tr className="dash-evidence-row" data-evidence-for={row.en}>
                        <td colSpan={6} id={`naval-${row.en}-evidence-desktop`}>
                          <NavalEvidence result={result} row={row} />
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
                    <DashboardCivLink en={row.en} boardId="naval" />
                    <EvidenceToggle row={row} open={open} controlId={`naval-${row.en}-evidence-mobile`} onToggle={() => toggleEvidence(row)} />
                  </div>
                  <dl>
                    <div>
                      <dt>六项均分</dt>
                      <dd>
                        <DashboardScoreVisual value10={row.sum10 / 6}>{formatAvgFromSum10(row.sum10, 6)}</DashboardScoreVisual>
                      </dd>
                    </div>
                    <div>
                      <dt>最高单项</dt>
                      <dd className="num nw">{formatTenth(row.max10)}</dd>
                    </div>
                    <div>
                      <dt>计零依据</dt>
                      <dd>
                        {row.missingAxes.length
                          ? row.missingAxes.map((axis) => `${navalAxisZh(axis.key)} ${navalStatusText(axis.status)}`).join('；')
                          : '六项均可用'}
                      </dd>
                    </div>
                  </dl>
                  {open && (
                    <div id={`naval-${row.en}-evidence-mobile`}>
                      <NavalEvidence result={result} row={row} />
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
            total={result.overall.length}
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
    <section id="dash-naval" className="dash-topic" aria-labelledby="dash-naval-title" data-dash-rank-scope data-rank-expanded={expanded ? 'true' : undefined}>
      <div className="dash-topic-head">
        <div>
          <p className="ds-kicker">
            <span className="ds-diamond" aria-hidden="true" /> 01
          </p>
          <h2 id="dash-naval-title" tabIndex={-1}>
            {EVAL_AGE_SHORT_ZH[age]}海战 · 固定有金
          </h2>
        </div>
      </div>
      <div className="dash-info-strip">
        <p>
          模型评分，不代表实战胜率。海战主力需要黄金。各项只列可用文明中的最高分，缺线或未解锁计零，均分仍除以 <span className="num nw">6</span>。
        </p>
      </div>
      {body}
    </section>
  );
}
