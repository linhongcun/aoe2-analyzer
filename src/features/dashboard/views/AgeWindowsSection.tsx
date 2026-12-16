import { useMemo, useRef } from 'react';
import { civByEn, civs } from '../../../data';
import type { CivEvaluationState } from '../../../data/civEvaluation';
import { LAND_AXES } from '../../../domain/civEvaluationTypes';
import { formatAvgFromSum10, formatSignedAvgDelta, formatSignedTenth, formatTenth, sumTenths } from '../../../domain/dashboardRank';
import { assertCompleteLandSlice, computeAgeWindows, computeLandEcoCliff, type AgeWindowRow, type EcoCliffSpan } from '../../../domain/dashboardWindows';
import { Icon } from '../../../shared/ui/Icon';
import {
  DashboardCivLink,
  DashboardExpandButton,
  DashboardListNote,
  DashboardMiniRankingCard,
  DashboardRankBadge,
  DashboardScoreVisual,
  DashboardDeltaVisual,
  DashboardSegmented,
  DashboardSliceError,
  DashboardSliceSkeleton,
  deltaToneClass,
} from '../components/DashboardPrimitives';
import { DashboardRankBar, dashboardOverviewFullSlots } from '../components/DashboardRankBar';
import { useDashboardEntryState, useDashboardExpandFocus, useDashboardRetryFocus } from '../components/useDashboardFocus';
import type { LandFullSliceStates } from './LandWindowsContent';
import './windows-eco.css';

type WindowKind = 'feudal' | 'castlePeak' | 'lateBloom';
type SliceKey = keyof LandFullSliceStates;
const sliceKeys: readonly SliceKey[] = ['a2Full', 'a3Full', 'a4Full'];

const metricText = (kind: WindowKind, row: AgeWindowRow) =>
  kind === 'feudal' ? (
    <DashboardScoreVisual value10={row.a2Sum10 / 7}>{formatAvgFromSum10(row.a2Sum10, 7)} 分</DashboardScoreVisual>
  ) : (
    <DashboardDeltaVisual delta10={row.delta34Sum10 / 7}>{formatSignedAvgDelta(row.delta34Sum10, 7)} 分</DashboardDeltaVisual>
  );

const WINDOW_CARDS: readonly [WindowKind, string, string][] = [
  ['feudal', '封建早发力', '封建开局综合得分最高；攻城与僧侣未解锁计 0，按 7 项平均。'],
  ['castlePeak', '城堡达峰后回落', '城堡高于封建和帝王；按升帝王后的回落幅度排序。'],
  ['lateBloom', '升帝王增幅', '帝王明显强于城堡；按城堡升帝王的涨幅排序。'],
];

function axisStatusText(status: string): string {
  if (status === 'locked') return '本时代未解锁 · 0.0 分';
  if (status === 'no-free-unit') return '无免金单位 · 0.0 分';
  if (status === 'none') return '缺线 · 0.0 分';
  return '';
}

function LandWindowEvidence({ en, states }: { en: string; states: LandFullSliceStates }) {
  const zh = civByEn(en)?.zh ?? en;
  const slices = [
    ['封建', states.a2Full.data],
    ['城堡', states.a3Full.data],
    ['帝王', states.a4Full.data],
  ] as const;
  const entries = slices.map(([age, slice]) => ({ age, slice, entry: slice?.civs[en] }));
  return (
    <div className="dash-evidence-panel">
      <h4>{zh} · 7 项等权平均</h4>
      <div className="dash-evidence-scroll">
        <table className="dash-evidence-table">
          <thead>
            <tr>
              <th scope="col">项目</th>
              {entries.map(({ age }) => (
                <th key={age} scope="col">
                  {age}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {LAND_AXES.map((axis, axisIndex) => (
              <tr key={axis.key}>
                <th scope="row">{axis.zh}</th>
                {entries.map(({ age, entry }) => {
                  if (!entry) return <td key={age} />;
                  const evidence = entry.axes[axis.key];
                  const status = axisStatusText(evidence.status);
                  return (
                    <td key={age}>
                      {status ? <span className="dash-status-badge">{status}</span> : <span className="num nw">{entry.scores[axisIndex]!.toFixed(1)} 分</span>}
                    </td>
                  );
                })}
              </tr>
            ))}
            <tr>
              <th scope="row">合计均分</th>
              {entries.map(({ age, entry }) => (
                <td key={age}>{entry ? <span className="num nw">{formatAvgFromSum10(sumTenths(entry.scores), 7)} 分</span> : null}</td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
      <p className="ds-muted-xs">
        {entries
          .flatMap(({ age, entry }) =>
            entry ? [`${age}合计 ${(sumTenths(entry.scores) / 10).toFixed(1)} 分，除以 7 得 ${formatAvgFromSum10(sumTenths(entry.scores), 7)} 分`] : [],
          )
          .join('；')}
        。
      </p>
    </div>
  );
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

function failuresFor(states: LandFullSliceStates, keys: readonly SliceKey[]) {
  return keys.flatMap((key) => {
    const state = states[key];
    const invalid = validationError(state);
    return state.error || invalid ? [{ key, state, invalid }] : [];
  });
}
function firstFailure(states: LandFullSliceStates, keys: readonly SliceKey[]) {
  return failuresFor(states, keys)[0] ?? null;
}

export default function AgeWindowsSection({
  states,
  ecoSpan,
  onEcoSpanChange,
}: {
  states: LandFullSliceStates;
  ecoSpan: EcoCliffSpan;
  onEcoSpanChange: (span: EcoCliffSpan) => void;
}) {
  const [expanded, setExpanded] = useDashboardEntryState<Record<WindowKind, boolean>>('windows.age.expanded', {
    feudal: false,
    castlePeak: false,
    lateBloom: false,
  });
  const [evidenceOpen, setEvidenceOpen] = useDashboardEntryState<Record<string, boolean>>('windows.age.evidence', {});
  const [ecoExpanded, setEcoExpanded] = useDashboardEntryState('windows.eco.expanded', false);
  const ecoTableRef = useRef<HTMLDivElement>(null);
  const expandFocus = useDashboardExpandFocus();
  const setWindowExpanded = (kind: WindowKind, next: boolean) => {
    setExpanded((current) => (next ? { feudal: false, castlePeak: false, lateBloom: false, [kind]: true } : { ...current, [kind]: false }));
  };
  const selectWindow = (kind: WindowKind, viaKeyboard: boolean) => {
    expandFocus({
      resolveContainer: () => document.querySelector<HTMLElement>(`[data-dash-board="${kind}"]`),
      expanded: false,
      viaKeyboard,
      focusMode: 'title',
    });
    setWindowExpanded(kind, true);
  };

  const windowsFailure = firstFailure(states, sliceKeys);
  const windowsComputed = useMemo(() => {
    if (windowsFailure || !states.a2Full.data || !states.a3Full.data || !states.a4Full.data) return { result: null, computeError: null as string | null };
    try {
      return { result: computeAgeWindows(states.a2Full.data, states.a3Full.data, states.a4Full.data, civs), computeError: null as string | null };
    } catch (error) {
      return { result: null, computeError: error instanceof Error ? error.message : String(error) };
    }
  }, [windowsFailure, states.a2Full.data, states.a3Full.data, states.a4Full.data]);

  const ecoFromKey: SliceKey = ecoSpan === '24' ? 'a2Full' : 'a3Full';
  const ecoFailure = firstFailure(states, [ecoFromKey, 'a4Full']);
  const ecoComputed = useMemo(() => {
    const from = states[ecoFromKey].data;
    if (ecoFailure || !from || !states.a4Full.data) return { result: null, computeError: null as string | null };
    try {
      return { result: computeLandEcoCliff(from, states.a4Full.data, ecoSpan, civs), computeError: null as string | null };
    } catch (error) {
      return { result: null, computeError: error instanceof Error ? error.message : String(error) };
    }
  }, [ecoFailure, ecoFromKey, ecoSpan, states]);

  const result = windowsComputed.result;
  const ecoCliff = ecoComputed.result;
  const dataReady = Boolean(!windowsFailure && !windowsComputed.computeError && result);
  const ecoReady = Boolean(!ecoFailure && !ecoComputed.computeError && ecoCliff);
  const markRetryFocus = useDashboardRetryFocus('dash-age-windows-title', dataReady);
  const markEcoRetryFocus = useDashboardRetryFocus('dash-windows-eco-title', ecoReady);
  const cliffRows = ecoCliff ? (ecoExpanded ? ecoCliff.ranked : ecoCliff.topWithTies) : [];
  const fromShort = ecoCliff?.fromAge === 2 ? '封建' : '城堡';
  const evidenceKeys = (kind: WindowKind) =>
    new Set(
      Object.entries(evidenceOpen)
        .filter(([key, open]) => open && key.startsWith(`${kind}:`))
        .map(([key]) => key.slice(kind.length + 1)),
    );
  const toggleEvidence = (kind: WindowKind, row: AgeWindowRow) => {
    const key = `${kind}:${row.en}`;
    setEvidenceOpen((current) => ({ ...current, [key]: !current[key] }));
  };
  const retryFailures = (keys: readonly SliceKey[], markFocus: () => void) => {
    markFocus();
    for (const failure of failuresFor(states, keys)) failure.state.retry();
  };

  return (
    <section id="dash-age-windows" className="dash-topic" aria-labelledby="dash-age-windows-title">
      <div className="dash-topic-head">
        <div>
          <p className="ds-kicker">
            <span className="ds-diamond" aria-hidden="true" /> 01
          </p>
          <h2 id="dash-age-windows-title" tabIndex={-1}>
            陆战各时代强弱走势（有金）
          </h2>
        </div>
      </div>
      <div className="dash-warning-strip">
        <p>
          模型评分，不代表实战胜率。各时代分数反映同一时代 <span className="num nw">{civs.length} 国</span>
          横向对比，涨跌不代表兵力倒退；封建时代攻城与僧侣尚未解锁（按 <span className="num nw">0 分</span>计，仍除以 <span className="num nw">7 项</span>
          求均分）。
        </p>
      </div>
      {windowsFailure || windowsComputed.computeError ? (
        <DashboardSliceError
          sliceLabel="陆战有金"
          incomplete={Boolean(windowsFailure?.invalid ?? windowsComputed.computeError)}
          detail={windowsFailure?.invalid ?? windowsComputed.computeError}
          onRetry={() => retryFailures(sliceKeys, markRetryFocus)}
        />
      ) : !result ? (
        <DashboardSliceSkeleton label="陆战各时代" />
      ) : (
        <div className="dash-subcard-grid ds-grid-3">
          {WINDOW_CARDS.map(([kind, title, caption], cardIndex) => {
            const ranked = result[kind];
            const notIn = kind === 'feudal' ? 0 : civs.length - ranked.length;
            const activeIndex = WINDOW_CARDS.findIndex(([other]) => expanded[other]);
            const fullSlots = dashboardOverviewFullSlots(WINDOW_CARDS.length, activeIndex >= 0 ? activeIndex : null);
            const switching = !expanded[kind] && WINDOW_CARDS.some(([other]) => other !== kind && expanded[other]);
            return (
              <DashboardMiniRankingCard
                key={kind}
                className={fullSlots[cardIndex] ? 'dash-overview-full' : ''}
                title={title}
                rankTitle={title}
                rankConditions={['陆战有金', kind === 'feudal' ? '封建 7 项均分' : kind === 'castlePeak' ? '升帝王回落幅度' : '城堡至帝王涨幅']}
                switchTargets={WINDOW_CARDS.filter(([peer]) => peer !== kind).map(([peer, peerTitle]) => ({
                  key: peer,
                  label: peerTitle,
                  onSelect: (viaKeyboard) => selectWindow(peer, viaKeyboard),
                }))}
                focusMode={switching ? 'title' : 'row'}
                caption={
                  <>
                    {caption} 入选 <span className="num nw">{ranked.length} 国</span>
                    {notIn > 0 && (
                      <>
                        ，另有 <span className="num nw">{notIn} 国</span>未入选
                      </>
                    )}
                    。
                  </>
                }
                ranked={ranked}
                expanded={expanded[kind]}
                onToggle={() => setWindowExpanded(kind, !expanded[kind])}
                boardId={kind}
                renderMetrics={(row) => metricText(kind, row)}
                renderEvidence={(row) => <LandWindowEvidence en={row.en} states={states} />}
                evidenceKeys={evidenceKeys(kind)}
                evidenceKey={(row) => row.en}
                onEvidenceToggle={(row) => toggleEvidence(kind, row)}
              />
            );
          })}
        </div>
      )}

      <div className="win-eco-cliff" id="dash-windows-eco-cliff" data-dash-rank-scope data-rank-expanded={ecoExpanded && ecoCliff ? 'true' : undefined}>
        <div className="win-eco-head ds-wrap">
          <div>
            <h3 id="dash-windows-eco-title" tabIndex={-1}>
              升帝王后，经济分怎么变
            </h3>
            <p>分差反映两个时代的相对位置变化；仅比较满金经济单项，不与缺金变化混排。</p>
          </div>
          <DashboardSegmented<EcoCliffSpan>
            label="比较跨度"
            value={ecoSpan}
            options={[
              { value: '34', label: '城堡至帝王' },
              { value: '24', label: '封建至帝王' },
            ]}
            onChange={onEcoSpanChange}
          />
        </div>
        {ecoFailure || ecoComputed.computeError ? (
          <DashboardSliceError
            sliceLabel={`${fromShort}至帝王经济分`}
            incomplete={Boolean(ecoFailure?.invalid ?? ecoComputed.computeError)}
            detail={ecoFailure?.invalid ?? ecoComputed.computeError}
            onRetry={() => retryFailures([ecoFromKey, 'a4Full'], markEcoRetryFocus)}
          />
        ) : !ecoCliff ? (
          <DashboardSliceSkeleton label={`${fromShort}至帝王经济分`} />
        ) : (
          <>
            {ecoExpanded && (
              <DashboardRankBar
                title="升帝王经济分变化"
                count={ecoCliff.ranked.length}
                unit="国"
                conditions={[`${fromShort}至帝王`, '有金经济分差升序']}
                onCollapse={() => setEcoExpanded(false)}
              />
            )}
            <div ref={ecoTableRef} className="dash-table-wrap ds-surface" data-dash-sticky-table>
              <table className="dash-table">
                <thead>
                  <tr>
                    <th>排名</th>
                    <th>文明</th>
                    <th>{fromShort}至帝王经济分</th>
                    <th>经济轴差值</th>
                  </tr>
                </thead>
                <tbody>
                  {cliffRows.map(({ rank, tied, item: row }) => (
                    <tr key={row.en} data-en={row.en}>
                      <td>
                        <DashboardRankBadge rank={rank} tied={tied} />
                      </td>
                      <td>
                        <DashboardCivLink en={row.en} boardId="windows-eco-cliff" />
                      </td>
                      <td>
                        <span className="win-eco-operands ds-inline-sm">
                          <span className="num nw">{formatTenth(row.from10)}</span>
                          <Icon name="arrow-right" />
                          <strong className="num nw">{formatTenth(row.to10)}</strong>
                        </span>
                      </td>
                      <td>
                        <span className={`win-eco-delta ${deltaToneClass(row.delta10)}`}>
                          <DashboardDeltaVisual delta10={row.delta10}>{formatSignedTenth(row.delta10)}</DashboardDeltaVisual>
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <ol className="dash-mobile-list">
                {cliffRows.map(({ rank, tied, item: row }) => (
                  <li key={row.en} data-en={row.en}>
                    <div className="dash-mobile-head">
                      <DashboardRankBadge rank={rank} tied={tied} />
                      <DashboardCivLink en={row.en} boardId="windows-eco-cliff" />
                      <DashboardDeltaVisual delta10={row.delta10}>{formatSignedTenth(row.delta10)}</DashboardDeltaVisual>
                    </div>
                    <dl>
                      <div>
                        <dt>{fromShort}至帝王经济分</dt>
                        <dd className="num nw">
                          {formatTenth(row.from10)} 至 {formatTenth(row.to10)}
                        </dd>
                      </div>
                    </dl>
                  </li>
                ))}
              </ol>
            </div>
            <div className="dash-table-footer">
              <DashboardExpandButton
                expanded={ecoExpanded}
                total={ecoCliff.ranked.length}
                initialCount={ecoCliff.topWithTies.length}
                onToggle={(viaKeyboard) => {
                  expandFocus({ resolveContainer: () => ecoTableRef.current, expanded: ecoExpanded, viaKeyboard });
                  setEcoExpanded((value) => !value);
                }}
                expandLabel={
                  <>
                    展开全部 <span className="num nw">{ecoCliff.ranked.length} 国</span>
                  </>
                }
              />
            </div>
            <DashboardListNote>
              分数反映同一时代 <span className="num nw">{civs.length} 国</span>的相对经济评估位置，不能换算成每分钟采集量或排位胜率。
            </DashboardListNote>
          </>
        )}
      </div>
    </section>
  );
}
