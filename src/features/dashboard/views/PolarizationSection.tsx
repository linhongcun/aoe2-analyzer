import { useMemo } from 'react';
import { civs } from '../../../data';
import type { CivEvaluationState } from '../../../data/civEvaluation';
import { formatAvgFromSum10, formatTenth } from '../../../domain/dashboardRank';
import { computePolarization, type PolarizationResult, type PolarizationRow } from '../../../domain/dashboardWindows';
import { SectionFrame } from '../../../shared/ui/DashboardSectionShell';
import {
  DashboardMiniRankingCard,
  DashboardScoreVisual,
  DashboardSegmented,
  DashboardSliceError,
  DashboardSliceSkeleton,
  landAxisZh,
} from '../components/DashboardPrimitives';
import { dashboardOverviewFullSlots } from '../components/DashboardRankBar';
import { useDashboardEntryState, useDashboardExpandFocus, useDashboardRetryFocus } from '../components/useDashboardFocus';

type PolarKind = 'noShortage' | 'balanced' | 'polarized';
type Sample = 'allOk' | 'all';

const POLAR_CARDS: readonly {
  kind: PolarKind;
  boardId: string;
  title: string;
  rankTitle: string;
  className?: string;
}[] = [
  { kind: 'noShortage', boardId: 'polar-no-shortage', title: '最没短板（最弱项最高）', rankTitle: '最没短板' },
  { kind: 'balanced', boardId: 'polar-balanced', title: '最均衡（各项最接近）', rankTitle: '最均衡' },
  { kind: 'polarized', boardId: 'polar-polarized', title: '最偏科（强弱差距最大）', rankTitle: '最偏科', className: 'dash-polarized-card' },
];

function metricText(kind: PolarKind, row: PolarizationRow) {
  if (kind === 'noShortage') {
    return (
      <>
        <DashboardScoreVisual value10={row.min10}>最弱 {formatTenth(row.min10)}（{row.minAxes.map(landAxisZh).join('、')}）</DashboardScoreVisual>
        <span className="num nw">高低分差 {formatTenth(row.spread10)}</span>
        <span className="num nw">7 项均分 {formatAvgFromSum10(row.sum10, 7)}</span>
      </>
    );
  }
  if (kind === 'balanced') {
    return (
      <>
        <DashboardScoreVisual value10={row.spread10}>高低分差 {formatTenth(row.spread10)}</DashboardScoreVisual>
        <span className="num nw">最弱 {formatTenth(row.min10)}</span>
        <span className="num nw">7 项均分 {formatAvgFromSum10(row.sum10, 7)}</span>
      </>
    );
  }
  return (
    <>
      <DashboardScoreVisual value10={row.spread10}>高低分差 {formatTenth(row.spread10)}</DashboardScoreVisual>
      <span className="num nw">最强 {formatTenth(row.max10)}（{row.maxAxes.map(landAxisZh).join('、')}）</span>
      <span className="num nw">最弱 {formatTenth(row.min10)}（{row.minAxes.map(landAxisZh).join('、')}）</span>
    </>
  );
}

const renderMissingBadges = (row: PolarizationRow) =>
  row.missingAxes.length > 0 &&
  row.missingAxes.map((axis) => (
    <span key={axis.key} className="dash-status-badge">
      无骑兵线 · <span className="num nw">{formatTenth(0)}</span> 分
    </span>
  ));

export default function PolarizationSection({
  state,
  sample: urlSample,
  onSampleChange,
}: {
  state: CivEvaluationState;
  sample: 'full' | 'all';
  onSampleChange: (sample: 'full' | 'all') => void;
}) {
  const sample: Sample = urlSample === 'all' ? 'all' : 'allOk';
  const [noShortage, setNoShortage] = useDashboardEntryState('windows.polarization.expanded.noShortage', false);
  const [balanced, setBalanced] = useDashboardEntryState('windows.polarization.expanded.balanced', false);
  const [polarized, setPolarized] = useDashboardEntryState('windows.polarization.expanded.polarized', false);
  const expandFocus = useDashboardExpandFocus();
  const expandedMap: Record<PolarKind, boolean> = { noShortage, balanced, polarized };
  const setPolarExpanded = (kind: PolarKind, next: boolean) => {
    setNoShortage(next && kind === 'noShortage');
    setBalanced(next && kind === 'balanced');
    setPolarized(next && kind === 'polarized');
  };
  const selectPolar = (kind: PolarKind, boardId: string, viaKeyboard: boolean) => {
    expandFocus({ resolveContainer: () => document.querySelector<HTMLElement>(`[data-dash-board="${boardId}"]`), expanded: false, viaKeyboard, focusMode: 'title' });
    setPolarExpanded(kind, true);
  };
  const activeIdx = POLAR_CARDS.findIndex((c) => expandedMap[c.kind]);
  const fullSlots = dashboardOverviewFullSlots(POLAR_CARDS.length, activeIdx >= 0 ? activeIdx : null);

  const computed = useMemo(() => {
    if (!state.data) return { result: null as PolarizationResult | null, err: null as string | null };
    try {
      return { result: computePolarization(state.data, civs), err: null as string | null };
    } catch (e) {
      return { result: null, err: e instanceof Error ? e.message : String(e) };
    }
  }, [state.data]);
  const { result } = computed;
  const markRetryFocus = useDashboardRetryFocus('dash-polarization-title', Boolean(!state.error && !computed.err && result));

  return (
    <SectionFrame
      id="dash-polarization"
      className="dash-topic"
      headClassName="dash-topic-head"
      kicker="02"
      title="帝王全能与偏科 · 有金"
      desc="分开看最没短板、各项最接近与强弱最悬殊的文明：各项分数接近不代表综合一定强。团战分工各有所长，本项仅反映 1v1 无贸易覆盖面。"
    >
      {state.error || computed.err ? (
        <DashboardSliceError sliceLabel="帝王陆战" incomplete={Boolean(computed.err)} detail={computed.err} onRetry={() => { markRetryFocus(); state.retry(); }} />
      ) : !result ? (
        <DashboardSliceSkeleton label="帝王陆战" />
      ) : (
        <div className="dash-subcard-grid ds-grid-3">
          {POLAR_CARDS.map((card, idx) => {
            const isPolar = card.kind === 'polarized';
            const ranked = card.kind === 'noShortage' ? result.noShortage : card.kind === 'balanced' ? result.balanced : sample === 'allOk' ? result.polarizedAllOk : result.polarizedAll;
            const caption =
              card.kind === 'noShortage' ? '最弱的一项依然拿高分，最难被针对；不代表综合均分第一。'
              : card.kind === 'balanced' ? '同列展示 7 项均分。七项接近也可能整体偏低。'
              : sample === 'allOk' ? '默认排除 5 个无骑兵的美洲文明，方便看传统偏科强国。'
              : '无骑兵文明会明确标出「无骑兵线 · 0.0 分」，不隐藏缺线事实。';
            const cond = card.kind === 'noShortage' ? '最弱项最高' : card.kind === 'balanced' ? '各项最接近' : sample === 'allOk' ? '7 项齐全' : '含无骑兵文明';
            const switching = !expandedMap[card.kind] && POLAR_CARDS.some((o) => o.kind !== card.kind && expandedMap[o.kind]);
            return (
              <DashboardMiniRankingCard
                key={card.kind}
                className={[card.className, fullSlots[idx] ? 'dash-overview-full' : ''].filter(Boolean).join(' ')}
                title={card.title}
                rankTitle={card.rankTitle}
                rankConditions={['帝王陆战有金', cond]}
                switchTargets={POLAR_CARDS.filter((p) => p.kind !== card.kind).map((p) => ({
                  key: p.kind,
                  label: p.rankTitle,
                  onSelect: (kb) => selectPolar(p.kind, p.boardId, kb),
                }))}
                focusMode={switching ? 'title' : 'row'}
                headerExtra={
                  isPolar ? (
                    <DashboardSegmented<Sample>
                      label="范围"
                      value={sample}
                      options={[
                        { value: 'allOk', label: <>7 项齐全（<span className="num nw">{result.allOkCount}</span>）</> },
                        { value: 'all', label: <>含无骑兵全 <span className="num nw">{result.totalCount}</span> 国</> },
                      ]}
                      onChange={(next) => onSampleChange(next === 'all' ? 'all' : 'full')}
                    />
                  ) : undefined
                }
                caption={caption}
                ranked={ranked}
                expanded={expandedMap[card.kind]}
                onToggle={() => setPolarExpanded(card.kind, !expandedMap[card.kind])}
                boardId={card.boardId}
                renderExtraBadges={renderMissingBadges}
                renderMetrics={(r) => metricText(card.kind, r)}
              />
            );
          })}
        </div>
      )}
    </SectionFrame>
  );
}
