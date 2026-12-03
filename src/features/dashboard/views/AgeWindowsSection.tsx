import { useMemo, useState, type ReactNode } from 'react';
import { civs } from '../../../data';
import { formatAvgFromSum10, formatSignedAvgDelta, formatTenth, sliceTopWithTies, type RankedRow } from '../../../domain/dashboardRank';
import { buildCompareEvalHref } from '../../../domain/dashboardUrl';
import { computeAgeWindows, type AgeWindowRow, type AgeWindowsResult } from '../../../domain/dashboardWindows';
import type { LandFullSliceStates } from './LandWindowsContent';
import {
  DashboardCivActions,
  DashboardCivName,
  DashboardExpandButton,
  DashboardRankBadge,
  DashboardRepresentativeLink,
  DashboardSliceError,
  DashboardSliceSkeleton,
} from '../components/DashboardPrimitives';

type WindowKind = 'feudal' | 'castlePeak' | 'lateBloom';

function firstError(states: LandFullSliceStates) {
  return states.a2Full.error ? states.a2Full : states.a3Full.error ? states.a3Full : states.a4Full.error ? states.a4Full : null;
}

function metricText(kind: WindowKind, row: AgeWindowRow) {
  if (kind === 'feudal') {
    return (
      <>
        <span className="num nw">均分 {formatAvgFromSum10(row.a2Sum10, 7)}</span>
        <span className="num nw">主力最高 {formatTenth(row.a2MilPeak10)}</span>
        <span className="num nw">经济 {formatTenth(row.a2Eco10)}</span>
        <span className="num nw">{row.a2LockedCount} 项未解锁</span>
      </>
    );
  }
  if (kind === 'castlePeak') {
    return (
      <>
        <span className="num nw">城堡 {formatAvgFromSum10(row.a3Sum10, 7)}</span>
        <span className="num nw">至 帝王 {formatAvgFromSum10(row.a4Sum10, 7)}</span>
        <span className="num nw">{formatSignedAvgDelta(row.delta34Sum10, 7)}</span>
      </>
    );
  }
  return (
    <>
      <span className="num nw">城堡 {formatAvgFromSum10(row.a3Sum10, 7)}</span>
      <span className="num nw">至 帝王 {formatAvgFromSum10(row.a4Sum10, 7)}</span>
      <span className="num nw">{formatSignedAvgDelta(row.delta34Sum10, 7)}</span>
    </>
  );
}

function ageFor(kind: WindowKind): 2 | 3 | 4 {
  return kind === 'feudal' ? 2 : kind === 'castlePeak' ? 3 : 4;
}

function WindowCard({
  kind,
  title,
  caption,
  ranked,
  expanded,
  onToggle,
}: {
  kind: WindowKind;
  title: string;
  caption: ReactNode;
  ranked: readonly RankedRow<AgeWindowRow>[];
  expanded: boolean;
  onToggle: () => void;
}) {
  const shown = expanded ? ranked : sliceTopWithTies(ranked);
  return (
    <article className="dash-subcard">
      <header className="dash-subcard-head">
        <h3>{title}</h3>
        <span className="dash-count-pill num nw">{ranked.length} 国</span>
      </header>
      <p className="dash-subcard-caption">{caption}</p>
      <ol className="dash-mini-ranking">
        {shown.map(({ rank, tied, item: row }) => {
          const compareHref = buildCompareEvalHref({ a: row.en, age: ageFor(kind) });
          return (
            <li key={row.en}>
              <div className="dash-mini-main">
                <DashboardRankBadge rank={rank} tied={tied} />
                <DashboardCivName en={row.en} />
                <div className="dash-mini-metrics">{metricText(kind, row)}</div>
              </div>
              <DashboardCivActions en={row.en} compareHref={compareHref} />
            </li>
          );
        })}
      </ol>
      <DashboardExpandButton expanded={expanded} total={ranked.length} onToggle={onToggle} />
    </article>
  );
}

export default function AgeWindowsSection({ states }: { states: LandFullSliceStates }) {
  const [expanded, setExpanded] = useState<Record<WindowKind, boolean>>({ feudal: false, castlePeak: false, lateBloom: false });
  const computed = useMemo(() => {
    if (!states.a2Full.data || !states.a3Full.data || !states.a4Full.data) return { result: null as AgeWindowsResult | null, computeError: null as string | null };
    try {
      return { result: computeAgeWindows(states.a2Full.data, states.a3Full.data, states.a4Full.data, civs), computeError: null as string | null };
    } catch (error) {
      return { result: null, computeError: error instanceof Error ? error.message : String(error) };
    }
  }, [states.a2Full.data, states.a3Full.data, states.a4Full.data]);
  const result = computed.result;
  const errorState = firstError(states);
  let body;
  if (errorState || computed.computeError) {
    body = <DashboardSliceError sliceLabel="陆战各时代" onRetry={(errorState ?? states.a4Full).retry} />;
  } else if (!result) {
    body = <DashboardSliceSkeleton label="陆战各时代" />;
  } else {
    const toggle = (kind: WindowKind) => setExpanded((current) => ({ ...current, [kind]: !current[kind] }));
    body = (
      <div className="dash-subcard-grid">
        <WindowCard kind="feudal" title="封建早发力" caption="封建开局综合得分最高（攻城与僧侣未解锁计 0，按 7 项平均）。" ranked={result.feudal} expanded={expanded.feudal} onToggle={() => toggle('feudal')} />
        <WindowCard kind="castlePeak" title="城堡强势期" caption="城堡时代比封建和帝王都更占优；按升帝王后的回落幅度排序。" ranked={result.castlePeak} expanded={expanded.castlePeak} onToggle={() => toggle('castlePeak')} />
        <WindowCard kind="lateBloom" title="后期大核" caption="帝王时代明显强于城堡时代；按城堡升帝王的涨幅排序。" ranked={result.lateBloom} expanded={expanded.lateBloom} onToggle={() => toggle('lateBloom')} />
      </div>
    );
  }
  return (
    <section id="dash-age-windows" className="dash-topic" aria-labelledby="dash-age-windows-title">
      <div className="dash-topic-head">
        <div>
          <p className="ds-kicker"><span className="ds-diamond" aria-hidden="true" /> 01</p>
          <h2 id="dash-age-windows-title">陆战各时代强弱走势（有金）</h2>
        </div>
        {result && <DashboardRepresentativeLink href={buildCompareEvalHref({ a: result.representative.a, b: result.representative.b, age: 3 })} a={result.representative.a} b={result.representative.b} />}
      </div>
      <div className="dash-warning-strip">
        <p>
          各时代分数反映同一时代 <span className="num nw">56 国</span>横向对比，涨跌不代表兵力倒退或实战必胜；封建时代攻城与僧侣尚未解锁（按 <span className="num nw">0</span> 分计，仍除以 <span className="num nw">7</span> 项求均分）。点「去对比」后可在对比页一键切换时代对照。
        </p>
      </div>
      {body}
    </section>
  );
}
