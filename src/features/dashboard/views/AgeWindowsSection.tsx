import { useMemo, useState, type ReactNode } from 'react';
import { civs } from '../../../data';
import { formatAvgFromSum10, formatSignedAvgDelta, formatTenth, sliceTopWithTies, type RankedRow } from '../../../domain/dashboardRank';
import { buildCompareEvalHref } from '../../../domain/dashboardUrl';
import { computeAgeWindows, type AgeWindowRow, type AgeWindowsResult } from '../../../domain/dashboardWindows';
import type { LandSliceStates } from './LandWindowsContent';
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

function firstError(states: LandSliceStates) {
  return states.a2Full.error ? states.a2Full : states.a3Full.error ? states.a3Full : states.a4Full.error ? states.a4Full : null;
}

function metricText(kind: WindowKind, row: AgeWindowRow) {
  if (kind === 'feudal') {
    return (
      <>
        <span className="num nw">均分 {formatAvgFromSum10(row.a2Sum10, 7)}</span>
        <span className="num nw">主战峰 {formatTenth(row.a2MilPeak10)}</span>
        <span className="num nw">经济 {formatTenth(row.a2Eco10)}</span>
        <span className="num nw">{row.a2LockedCount} 轴未解锁</span>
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

export default function AgeWindowsSection({ states }: { states: LandSliceStates }) {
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
    body = <DashboardSliceError sliceLabel="陆战跨时代满金" onRetry={(errorState ?? states.a4Full).retry} />;
  } else if (!result) {
    body = <DashboardSliceSkeleton label="陆战跨时代满金" />;
  } else {
    const toggle = (kind: WindowKind) => setExpanded((current) => ({ ...current, [kind]: !current[kind] }));
    body = (
      <div className="dash-subcard-grid">
        <WindowCard kind="feudal" title="封建早发力领跑" caption="封建切片含攻城与僧侣 2 轴未解锁（计 0），仍保留 7 轴分母。" ranked={result.feudal} expanded={expanded.feudal} onToggle={() => toggle('feudal')} />
        <WindowCard kind="castlePeak" title="城堡 Timing 窗口型" caption="严格满足城堡强于封建且强于帝王；按帝王相对城堡回落排序。" ranked={result.castlePeak} expanded={expanded.castlePeak} onToggle={() => toggle('castlePeak')} />
        <WindowCard kind="lateBloom" title="后期兑现型" caption="严格满足帝王强于城堡；按城堡至帝王跃升幅度排序。" ranked={result.lateBloom} expanded={expanded.lateBloom} onToggle={() => toggle('lateBloom')} />
      </div>
    );
  }
  return (
    <section id="dash-age-windows" className="dash-topic" aria-labelledby="dash-age-windows-title">
      <div className="dash-topic-head">
        <div>
          <p className="ds-kicker"><span className="ds-diamond" aria-hidden="true" /> 02</p>
          <h2 id="dash-age-windows-title">跨时代权力窗口（陆战满金）</h2>
        </div>
        {result && <DashboardRepresentativeLink href={buildCompareEvalHref({ a: result.representative.a, b: result.representative.b, age: 3 })} a={result.representative.a} b={result.representative.b} />}
      </div>
      <div className="dash-warning-strip">
        <p>
          跨时代差值反映同代 <span className="num nw">56 国</span>横向模型切片的相对位次变化，不代表实战兵力倒退或必胜；封建切片含攻城与僧侣{' '}
          <span className="num nw">2 轴</span>未解锁（计 <span className="num nw">0</span>），全轴均分保留 <span className="num nw">7</span> 轴分母。进入对比页后可在评估栏一键切换时代核对另一端。
        </p>
      </div>
      {body}
    </section>
  );
}
