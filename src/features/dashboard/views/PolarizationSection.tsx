import { useMemo, useState, type ReactNode } from 'react';
import { civs } from '../../../data';
import type { CivEvaluationState } from '../../../data/civEvaluation';
import { formatAvgFromSum10, formatTenth, sliceTopWithTies, type RankedRow } from '../../../domain/dashboardRank';
import { buildCompareEvalHref } from '../../../domain/dashboardUrl';
import { computePolarization, type PolarizationResult, type PolarizationRow } from '../../../domain/dashboardWindows';
import {
  DashboardCivLink,
  DashboardExpandButton,
  DashboardRankBadge,
  DashboardRepresentativeLink,
  DashboardRowCompare,
  DashboardSegmented,
  DashboardSliceError,
  DashboardSliceSkeleton,
  landAxisZh,
} from '../components/DashboardPrimitives';

type PolarKind = 'noShortage' | 'balanced' | 'polarized';
type Sample = 'allOk' | 'all';

function metricText(kind: PolarKind, row: PolarizationRow) {
  if (kind === 'noShortage') {
    return (
      <>
        <span className="num nw">最弱 {formatTenth(row.min10)}（{row.minAxes.map(landAxisZh).join('、')}）</span>
        <span className="num nw">高低分差 {formatTenth(row.spread10)}</span>
        <span className="num nw">7 项均分 {formatAvgFromSum10(row.sum10, 7)}</span>
      </>
    );
  }
  if (kind === 'balanced') {
    return (
      <>
        <span className="num nw">高低分差 {formatTenth(row.spread10)}</span>
        <span className="num nw">最弱 {formatTenth(row.min10)}</span>
        <span className="num nw">7 项均分 {formatAvgFromSum10(row.sum10, 7)}</span>
      </>
    );
  }
  return (
    <>
      <span className="num nw">高低分差 {formatTenth(row.spread10)}</span>
      <span className="num nw">最强 {formatTenth(row.max10)}（{row.maxAxes.map(landAxisZh).join('、')}）</span>
      <span className="num nw">最弱 {formatTenth(row.min10)}（{row.minAxes.map(landAxisZh).join('、')}）</span>
    </>
  );
}

function PolarCard({
  kind,
  title,
  caption,
  ranked,
  expanded,
  onToggle,
}: {
  kind: PolarKind;
  title: string;
  caption: ReactNode;
  ranked: readonly RankedRow<PolarizationRow>[];
  expanded: boolean;
  onToggle: () => void;
}) {
  const shown = expanded ? ranked : sliceTopWithTies(ranked);
  const narrowCapCount = expanded ? shown.length : sliceTopWithTies(ranked, 5).length;
  return (
    <article className="dash-subcard ds-card">
      <header className="dash-subcard-head ds-row-between"><h3>{title}</h3><span className="dash-count-pill num nw">{ranked.length} 国</span></header>
      <p className="dash-subcard-caption ds-muted-xs">{caption}</p>
      <ol className="dash-mini-ranking ds-grid-sm ds-list-reset">
        {shown.map(({ rank, tied, item: row }, index) => (
          <li key={row.en} className={!expanded && index >= narrowCapCount ? 'dash-row-wide-only' : undefined}>
            <div className="dash-mini-main ds-row-wrap">
              <DashboardRankBadge rank={rank} tied={tied} />
              <DashboardCivLink en={row.en} />
              {row.missingAxes.length > 0 && row.missingAxes.map((axis) => <span key={axis.key} className="dash-status-badge">无骑兵线 (<span className="num nw">{formatTenth(0)}</span>)</span>)}
              <DashboardRowCompare en={row.en} href={buildCompareEvalHref({ a: row.en })} scopeLabel="帝王" />
              <div className="dash-mini-metrics ds-text2-xs">{metricText(kind, row)}</div>
            </div>
          </li>
        ))}
      </ol>
      <DashboardExpandButton expanded={expanded} total={ranked.length} onToggle={onToggle} />
    </article>
  );
}

export default function PolarizationSection({ state }: { state: CivEvaluationState }) {
  const [sample, setSample] = useState<Sample>('allOk');
  const [expanded, setExpanded] = useState<Record<PolarKind, boolean>>({ noShortage: false, balanced: false, polarized: false });
  const computed = useMemo(() => {
    if (!state.data) return { result: null as PolarizationResult | null, computeError: null as string | null };
    try {
      return { result: computePolarization(state.data, civs), computeError: null as string | null };
    } catch (error) {
      return { result: null, computeError: error instanceof Error ? error.message : String(error) };
    }
  }, [state.data]);
  const result = computed.result;
  let body;
  if (state.error || computed.computeError) body = <DashboardSliceError sliceLabel="帝王陆战" onRetry={state.retry} />;
  else if (!result) body = <DashboardSliceSkeleton label="帝王陆战" />;
  else {
    const toggle = (kind: PolarKind) => setExpanded((current) => ({ ...current, [kind]: !current[kind] }));
    const polarized = sample === 'allOk' ? result.polarizedAllOk : result.polarizedAll;
    const polarizedShown = expanded.polarized ? polarized : sliceTopWithTies(polarized);
    const polarizedNarrowCapCount = expanded.polarized ? polarizedShown.length : sliceTopWithTies(polarized, 5).length;
    body = (
      <div className="dash-subcard-grid ds-grid-3">
        <PolarCard kind="noShortage" title="最没短板（最弱项最高）" caption="最弱的一项依然拿高分，最难被针对；不代表综合均分第一。" ranked={result.noShortage} expanded={expanded.noShortage} onToggle={() => toggle('noShortage')} />
        <PolarCard kind="balanced" title="最均衡（各项最接近）" caption="同列展示 7 项均分：分数接近也可能整体偏低。" ranked={result.balanced} expanded={expanded.balanced} onToggle={() => toggle('balanced')} />
        <article className="dash-subcard dash-polarized-card ds-card">
          <header className="dash-subcard-head ds-row-between"><h3>最偏科（强弱差距最大）</h3><span className="dash-count-pill num nw">{polarized.length} 国</span></header>
          <DashboardSegmented<Sample>
            label="范围"
            value={sample}
            options={[
              { value: 'allOk', label: <>7 项齐全 (<span className="num nw">{result.allOkCount}</span>)</> },
              { value: 'all', label: <>含无骑兵全 <span className="num nw">{result.totalCount}</span> 国</> },
            ]}
            onChange={(next) => {
              setExpanded((current) => ({ ...current, polarized: false }));
              setSample(next);
            }}
          />
          <p className="dash-subcard-caption ds-muted-xs">
            {sample === 'allOk' ? '默认排除 5 个无骑兵的美洲文明，方便看传统偏科强国。' : '无骑兵文明会明确标出「无骑兵线 (0.0)」，不隐藏缺线事实。'}
          </p>
          <ol className="dash-mini-ranking ds-grid-sm ds-list-reset">
            {polarizedShown.map(({ rank, tied, item: row }, index) => (
              <li key={row.en} className={!expanded.polarized && index >= polarizedNarrowCapCount ? 'dash-row-wide-only' : undefined}>
                <div className="dash-mini-main ds-row-wrap">
                  <DashboardRankBadge rank={rank} tied={tied} />
                  <DashboardCivLink en={row.en} />
                  {row.missingAxes.length > 0 && row.missingAxes.map((axis) => <span key={axis.key} className="dash-status-badge">无骑兵线 (<span className="num nw">{formatTenth(0)}</span>)</span>)}
                  <DashboardRowCompare en={row.en} href={buildCompareEvalHref({ a: row.en })} scopeLabel="帝王" />
                  <div className="dash-mini-metrics ds-text2-xs">{metricText('polarized', row)}</div>
                </div>
              </li>
            ))}
          </ol>
          <DashboardExpandButton expanded={expanded.polarized} total={polarized.length} onToggle={() => toggle('polarized')} />
        </article>
      </div>
    );
  }
  const representative = result ? (sample === 'allOk' ? result.representativeAllOk : result.representativeAll) : null;
  return (
    <section id="dash-polarization" className="dash-topic" aria-labelledby="dash-polarization-title">
      <div className="dash-topic-head">
        <div>
          <p className="ds-kicker"><span className="ds-diamond" aria-hidden="true" /> 02</p>
          <h2 id="dash-polarization-title">帝王全能与偏科排行（有金）</h2>
          <p>分开看最没短板、各项最接近与强弱最悬殊的文明：各项分数接近不代表综合一定强。</p>
        </div>
        {representative && <DashboardRepresentativeLink href={buildCompareEvalHref({ a: representative.a, b: representative.b })} a={representative.a} b={representative.b} />}
      </div>
      {body}
    </section>
  );
}
