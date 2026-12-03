import { useMemo, useState, type ReactNode } from 'react';
import { civs } from '../../../data';
import type { CivEvaluationState } from '../../../data/civEvaluation';
import { formatAvgFromSum10, formatTenth, sliceTopWithTies, type RankedRow } from '../../../domain/dashboardRank';
import { buildCompareEvalHref } from '../../../domain/dashboardUrl';
import { computePolarization, type PolarizationResult, type PolarizationRow } from '../../../domain/dashboardWindows';
import {
  DashboardCivActions,
  DashboardCivName,
  DashboardExpandButton,
  DashboardRankBadge,
  DashboardRepresentativeLink,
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
        <span className="num nw">最低 {formatTenth(row.min10)}（{row.minAxes.map(landAxisZh).join('、')}）</span>
        <span className="num nw">极差 {formatTenth(row.spread10)}</span>
        <span className="num nw">均分 {formatAvgFromSum10(row.sum10, 7)}</span>
      </>
    );
  }
  if (kind === 'balanced') {
    return (
      <>
        <span className="num nw">极差 {formatTenth(row.spread10)}</span>
        <span className="num nw">最低 {formatTenth(row.min10)}</span>
        <span className="num nw">均分 {formatAvgFromSum10(row.sum10, 7)}</span>
      </>
    );
  }
  return (
    <>
      <span className="num nw">极差 {formatTenth(row.spread10)}</span>
      <span className="num nw">最高 {formatTenth(row.max10)}（{row.maxAxes.map(landAxisZh).join('、')}）</span>
      <span className="num nw">最低 {formatTenth(row.min10)}（{row.minAxes.map(landAxisZh).join('、')}）</span>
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
  return (
    <article className="dash-subcard">
      <header className="dash-subcard-head"><h3>{title}</h3><span className="dash-count-pill num nw">{ranked.length} 国</span></header>
      <p className="dash-subcard-caption">{caption}</p>
      <ol className="dash-mini-ranking">
        {shown.map(({ rank, tied, item: row }) => (
          <li key={row.en}>
            <div className="dash-mini-main">
              <DashboardRankBadge rank={rank} tied={tied} />
              <DashboardCivName en={row.en} />
              {row.missingAxes.length > 0 && row.missingAxes.map((axis) => <span key={axis.key} className="dash-status-badge">无骑兵线 (<span className="num nw">{formatTenth(0)}</span>)</span>)}
              <div className="dash-mini-metrics">{metricText(kind, row)}</div>
            </div>
            <DashboardCivActions en={row.en} compareHref={buildCompareEvalHref({ a: row.en })} />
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
  if (state.error || computed.computeError) body = <DashboardSliceError sliceLabel="帝王陆战满金" onRetry={state.retry} />;
  else if (!result) body = <DashboardSliceSkeleton label="帝王陆战满金" />;
  else {
    const toggle = (kind: PolarKind) => setExpanded((current) => ({ ...current, [kind]: !current[kind] }));
    const polarized = sample === 'allOk' ? result.polarizedAllOk : result.polarizedAll;
    body = (
      <div className="dash-subcard-grid">
        <PolarCard kind="noShortage" title="最无短板（最低轴最高）" caption="最低轴越高越不易出现明显破口；不等于综合强度最高。" ranked={result.noShortage} expanded={expanded.noShortage} onToggle={() => toggle('noShortage')} />
        <PolarCard kind="balanced" title="最均衡（极差最小）" caption="同行并列展示 7 维均分：极差小不等于综合强度高。" ranked={result.balanced} expanded={expanded.balanced} onToggle={() => toggle('balanced')} />
        <article className="dash-subcard dash-polarized-card">
          <header className="dash-subcard-head"><h3>极致偏科单核（极差最大）</h3><span className="dash-count-pill num nw">{polarized.length} 国</span></header>
          <DashboardSegmented<Sample>
            label="样本口径"
            value={sample}
            options={[
              { value: 'allOk', label: <>7 轴全有效 (<span className="num nw">{result.allOkCount}</span>)</> },
              { value: 'all', label: <>含缺轴全 <span className="num nw">{result.totalCount}</span> 国</> },
            ]}
            onChange={(next) => {
              setExpanded((current) => ({ ...current, polarized: false }));
              setSample(next);
            }}
          />
          <p className="dash-subcard-caption">
            {sample === 'allOk' ? '默认排除 5 个无骑兵线美洲文明，避免缺轴掩盖传统单核。' : '缺轴行显式贴出中性状态胶囊，不隐藏真实缺轴数据。'}
          </p>
          <ol className="dash-mini-ranking">
            {(expanded.polarized ? polarized : sliceTopWithTies(polarized)).map(({ rank, tied, item: row }) => (
              <li key={row.en}>
                <div className="dash-mini-main">
                  <DashboardRankBadge rank={rank} tied={tied} />
                  <DashboardCivName en={row.en} />
                  {row.missingAxes.length > 0 && row.missingAxes.map((axis) => <span key={axis.key} className="dash-status-badge">无骑兵线 (<span className="num nw">{formatTenth(0)}</span>)</span>)}
                  <div className="dash-mini-metrics">{metricText('polarized', row)}</div>
                </div>
                <DashboardCivActions en={row.en} compareHref={buildCompareEvalHref({ a: row.en })} />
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
          <p className="ds-kicker"><span className="ds-diamond" aria-hidden="true" /> 03</p>
          <h2 id="dash-polarization-title">7 维极化度矩阵（帝王满金）</h2>
          <p>强制拆清最低轴、极差与偏科口径：极差小不等于综合强度高。</p>
        </div>
        {representative && <DashboardRepresentativeLink href={buildCompareEvalHref({ a: representative.a, b: representative.b })} a={representative.a} b={representative.b} />}
      </div>
      {body}
    </section>
  );
}
