import { useMemo } from 'react';
import { civs } from '../../../data';
import type { CivEvaluationState } from '../../../data/civEvaluation';
import { formatAvgFromSum10, formatTenth } from '../../../domain/dashboardRank';
import { computePolarization, type PolarizationResult, type PolarizationRow } from '../../../domain/dashboardWindows';
import {
  DashboardMiniRankingCard,
  DashboardScoreVisual,
  DashboardSegmented,
  DashboardSliceError,
  DashboardSliceSkeleton,
  landAxisZh,
} from '../components/DashboardPrimitives';
import { useDashboardEntryState, useDashboardRetryFocus } from '../components/useDashboardFocus';

type PolarKind = 'noShortage' | 'balanced' | 'polarized';
type Sample = 'allOk' | 'all';
type UrlSample = 'full' | 'all';

function metricText(kind: PolarKind, row: PolarizationRow) {
  if (kind === 'noShortage') {
    return (
      <>
        <DashboardScoreVisual value10={row.min10}>
          最弱 {formatTenth(row.min10)}（{row.minAxes.map(landAxisZh).join('、')}）
        </DashboardScoreVisual>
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
      <span className="num nw">
        最强 {formatTenth(row.max10)}（{row.maxAxes.map(landAxisZh).join('、')}）
      </span>
      <span className="num nw">
        最弱 {formatTenth(row.min10)}（{row.minAxes.map(landAxisZh).join('、')}）
      </span>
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
  sample: UrlSample;
  onSampleChange: (sample: UrlSample) => void;
}) {
  const sample: Sample = urlSample === 'all' ? 'all' : 'allOk';
  const [noShortageExpanded, setNoShortageExpanded] = useDashboardEntryState('windows.polarization.expanded.noShortage', false);
  const [balancedExpanded, setBalancedExpanded] = useDashboardEntryState('windows.polarization.expanded.balanced', false);
  const [polarizedExpanded, setPolarizedExpanded] = useDashboardEntryState('windows.polarization.expanded.polarized', false);
  const computed = useMemo(() => {
    if (!state.data) return { result: null as PolarizationResult | null, computeError: null as string | null };
    try {
      return { result: computePolarization(state.data, civs), computeError: null as string | null };
    } catch (error) {
      return { result: null, computeError: error instanceof Error ? error.message : String(error) };
    }
  }, [state.data]);
  const { result } = computed;
  const markRetryFocus = useDashboardRetryFocus('dash-polarization-title', Boolean(!state.error && !computed.computeError && result));

  return (
    <section id="dash-polarization" className="dash-topic" aria-labelledby="dash-polarization-title">
      <div className="dash-topic-head">
        <div>
          <p className="ds-kicker">
            <span className="ds-diamond" aria-hidden="true" /> 02
          </p>
          <h2 id="dash-polarization-title" tabIndex={-1}>
            帝王全能与偏科 · 有金
          </h2>
          <p>分开看最没短板、各项最接近与强弱最悬殊的文明：各项分数接近不代表综合一定强。</p>
        </div>
      </div>
      {state.error || computed.computeError ? (
        <DashboardSliceError
          sliceLabel="帝王陆战"
          incomplete={Boolean(computed.computeError)}
          detail={computed.computeError}
          onRetry={() => {
            markRetryFocus();
            state.retry();
          }}
        />
      ) : !result ? (
        <DashboardSliceSkeleton label="帝王陆战" />
      ) : (
        <div className="dash-subcard-grid ds-grid-3">
          <DashboardMiniRankingCard
            title="最没短板（最弱项最高）"
            caption="最弱的一项依然拿高分，最难被针对；不代表综合均分第一。"
            ranked={result.noShortage}
            expanded={noShortageExpanded}
            onToggle={() => setNoShortageExpanded((current) => !current)}
            boardId="polar-no-shortage"
            renderExtraBadges={renderMissingBadges}
            renderMetrics={(r) => metricText('noShortage', r)}
          />
          <DashboardMiniRankingCard
            title="最均衡（各项最接近）"
            caption="同列展示 7 项均分。七项接近也可能整体偏低。"
            ranked={result.balanced}
            expanded={balancedExpanded}
            onToggle={() => setBalancedExpanded((current) => !current)}
            boardId="polar-balanced"
            renderExtraBadges={renderMissingBadges}
            renderMetrics={(r) => metricText('balanced', r)}
          />
          <DashboardMiniRankingCard
            className="dash-polarized-card"
            title="最偏科（强弱差距最大）"
            headerExtra={
              <DashboardSegmented<Sample>
                label="范围"
                value={sample}
                options={[
                  {
                    value: 'allOk',
                    label: (
                      <>
                        7 项齐全（<span className="num nw">{result.allOkCount}</span>）
                      </>
                    ),
                  },
                  {
                    value: 'all',
                    label: (
                      <>
                        含无骑兵全 <span className="num nw">{result.totalCount}</span> 国
                      </>
                    ),
                  },
                ]}
                onChange={(next) => onSampleChange(next === 'all' ? 'all' : 'full')}
              />
            }
            caption={sample === 'allOk' ? '默认排除 5 个无骑兵的美洲文明，方便看传统偏科强国。' : '无骑兵文明会明确标出「无骑兵线 · 0.0 分」，不隐藏缺线事实。'}
            ranked={sample === 'allOk' ? result.polarizedAllOk : result.polarizedAll}
            expanded={polarizedExpanded}
            onToggle={() => setPolarizedExpanded((current) => !current)}
            boardId="polar-polarized"
            renderExtraBadges={renderMissingBadges}
            renderMetrics={(r) => metricText('polarized', r)}
          />
        </div>
      )}
    </section>
  );
}
