import { useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { civs } from '../../../data';
import { EVAL_AGE_SHORT_ZH } from '../../../domain/civEvaluationMeta';
import {
  formatAvgFromSum10,
  formatSignedAvgDelta,
  formatSignedTenth,
  formatTenth,
  sliceTopWithTies,
  type RankedRow,
} from '../../../domain/dashboardRank';
import { buildCompareEvalHref } from '../../../domain/dashboardUrl';
import {
  computeAgeWindows,
  computeLandEcoCliff,
  type AgeWindowRow,
  type AgeWindowsResult,
  type EcoCliffSpan,
  type LandEcoCliffResult,
} from '../../../domain/dashboardWindows';
import { Icon } from '../../../shared/ui/Icon';
import type { LandFullSliceStates } from './LandWindowsContent';
import {
  DashboardCivLink,
  DashboardCivName,
  DashboardExpandButton,
  DashboardListNote,
  DashboardRankBadge,
  DashboardRepresentativeLink,
  DashboardRowCompare,
  DashboardSegmented,
  DashboardSliceError,
  DashboardSliceSkeleton,
} from '../components/DashboardPrimitives';
import './windows-eco.css';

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
  const narrowCapCount = expanded ? shown.length : sliceTopWithTies(ranked, 5).length;
  const age = ageFor(kind);
  const scopeLabel = EVAL_AGE_SHORT_ZH[age];
  return (
    <article className="dash-subcard ds-card">
      <header className="dash-subcard-head ds-row-between">
        <h3>{title}</h3>
        <span className="dash-count-pill num nw">{ranked.length} 国</span>
      </header>
      <p className="dash-subcard-caption ds-muted-xs">{caption}</p>
      <ol className="dash-mini-ranking ds-grid-sm ds-list-reset">
        {shown.map(({ rank, tied, item: row }, index) => {
          const compareHref = buildCompareEvalHref({ a: row.en, age });
          return (
            <li key={row.en} className={!expanded && index >= narrowCapCount ? 'dash-row-wide-only' : undefined}>
              <div className="dash-mini-main ds-row-wrap">
                <DashboardRankBadge rank={rank} tied={tied} />
                <DashboardCivLink en={row.en} />
                <DashboardRowCompare en={row.en} href={compareHref} scopeLabel={scopeLabel} />
                <div className="dash-mini-metrics ds-text2-xs">{metricText(kind, row)}</div>
              </div>
            </li>
          );
        })}
      </ol>
      <DashboardExpandButton expanded={expanded} total={ranked.length} onToggle={onToggle} />
    </article>
  );
}

function EcoCliffDualLinks({ en, fromAge }: { en: string; fromAge: 2 | 3 }) {
  const fromLabel = fromAge === 2 ? '封建端' : '城堡端';
  return (
    <span className="win-dual-actions ds-wrap">
      <Link className="dash-action" to={buildCompareEvalHref({ a: en, age: fromAge })}>
        {fromLabel}
      </Link>
      <Link className="dash-action primary" to={buildCompareEvalHref({ a: en, age: 4 })}>
        帝王端
      </Link>
    </span>
  );
}

function deltaToneClass(delta10: number): string {
  if (delta10 > 0) return 'win-delta-good';
  if (delta10 < 0) return 'win-delta-bad';
  return 'win-delta-flat';
}

export default function AgeWindowsSection({ states }: { states: LandFullSliceStates }) {
  const [expanded, setExpanded] = useState<Record<WindowKind, boolean>>({ feudal: false, castlePeak: false, lateBloom: false });
  const [ecoSpan, setEcoSpan] = useState<EcoCliffSpan>('34');
  const [ecoExpanded, setEcoExpanded] = useState(false);

  const computed = useMemo(() => {
    if (!states.a2Full.data || !states.a3Full.data || !states.a4Full.data) {
      return {
        result: null as AgeWindowsResult | null,
        ecoCliff: null as LandEcoCliffResult | null,
        computeError: null as string | null,
      };
    }
    try {
      const result = computeAgeWindows(states.a2Full.data, states.a3Full.data, states.a4Full.data, civs);
      const fromSlice = ecoSpan === '24' ? states.a2Full.data : states.a3Full.data;
      const ecoCliff = computeLandEcoCliff(fromSlice, states.a4Full.data, ecoSpan, civs);
      return { result, ecoCliff, computeError: null as string | null };
    } catch (error) {
      return { result: null, ecoCliff: null, computeError: error instanceof Error ? error.message : String(error) };
    }
  }, [states.a2Full.data, states.a3Full.data, states.a4Full.data, ecoSpan]);

  const result = computed.result;
  const ecoCliff = computed.ecoCliff;
  const errorState = firstError(states);
  let body;
  if (errorState || computed.computeError) {
    body = <DashboardSliceError sliceLabel="陆战各时代" onRetry={(errorState ?? states.a4Full).retry} />;
  } else if (!result || !ecoCliff) {
    body = <DashboardSliceSkeleton label="陆战各时代" />;
  } else {
    const toggle = (kind: WindowKind) => setExpanded((current) => ({ ...current, [kind]: !current[kind] }));
    const cliffRows = ecoExpanded ? ecoCliff.ranked : ecoCliff.topWithTies;
    const fromShort = ecoCliff.fromAge === 2 ? '封建' : '城堡';
    const barHalfWidth = (delta10: number) => `${((Math.abs(delta10) / ecoCliff.maxAbsDelta10) * 50).toFixed(2)}%`;

    body = (
      <>
        <div className="dash-subcard-grid ds-grid-3">
          <WindowCard kind="feudal" title="封建早发力" caption="封建开局综合得分最高（攻城与僧侣未解锁计 0，按 7 项平均）。" ranked={result.feudal} expanded={expanded.feudal} onToggle={() => toggle('feudal')} />
          <WindowCard kind="castlePeak" title="城堡强势期" caption="城堡时代比封建和帝王都更占优；按升帝王后的回落幅度排序。" ranked={result.castlePeak} expanded={expanded.castlePeak} onToggle={() => toggle('castlePeak')} />
          <WindowCard kind="lateBloom" title="后期大核" caption="帝王时代明显强于城堡时代；按城堡升帝王的涨幅排序。" ranked={result.lateBloom} expanded={expanded.lateBloom} onToggle={() => toggle('lateBloom')} />
        </div>

        <div className="dash-mobile-rep">
          <DashboardRepresentativeLink href={buildCompareEvalHref({ a: result.representative.a, b: result.representative.b, age: 3 })} a={result.representative.a} b={result.representative.b} />
        </div>

        <div className="win-eco-cliff" id="dash-windows-eco-cliff">
          <div className="win-eco-head ds-wrap">
            <div>
              <h3>单看经济轴：跨时代断崖（满金）</h3>
              <p>
                仅比较有金状态下的单项经济轴评估分（满分 <span className="num nw">10</span>），定位升时代后经济优势下滑最陡的文明；与「后期缺金榜」同代缺金变化分属不同维度，不混排。
              </p>
            </div>
            <DashboardSegmented<EcoCliffSpan>
              label="比较跨度"
              value={ecoSpan}
              options={[
                { value: '34', label: '城堡至帝王' },
                { value: '24', label: '封建至帝王' },
              ]}
              onChange={(next) => {
                setEcoSpan(next);
                setEcoExpanded(false);
              }}
            />
          </div>

          <div className="dash-table-wrap ds-surface">
            <table className="dash-table">
              <thead>
                <tr>
                  <th>排名</th>
                  <th>文明</th>
                  <th>{fromShort}至帝王经济分</th>
                  <th>经济轴差值</th>
                  <th className="actions">双端核对</th>
                </tr>
              </thead>
              <tbody>
                {cliffRows.map(({ rank, tied, item: row }) => (
                  <tr key={row.en} data-eco-cliff-civ={row.en}>
                    <td><DashboardRankBadge rank={rank} tied={tied} /></td>
                    <td><DashboardCivName en={row.en} /></td>
                    <td>
                      <span className="win-eco-operands ds-inline-sm">
                        <span className="num nw">{formatTenth(row.from10)}</span>
                        <Icon name="arrow-right" />
                        <strong className="num nw">{formatTenth(row.to10)}</strong>
                      </span>
                    </td>
                    <td>
                      <span className={`win-eco-delta ${deltaToneClass(row.delta10)}`}>
                        <span className="num nw">{formatSignedTenth(row.delta10)}</span>
                        <span className={`dash-bar-track win-diverging-track${row.delta10 === 0 ? ' is-flat' : ''}`} aria-hidden="true">
                          <span className="win-bar-zero" />
                          {row.delta10 !== 0 && (
                            <span
                              className={`dash-bar-fill ${row.delta10 > 0 ? 'win-bar-fill-good' : 'win-bar-fill-bad'}`}
                              style={{ width: barHalfWidth(row.delta10) }}
                            />
                          )}
                        </span>
                      </span>
                    </td>
                    <td className="actions"><EcoCliffDualLinks en={row.en} fromAge={ecoCliff.fromAge} /></td>
                  </tr>
                ))}
              </tbody>
            </table>

            <ol className="dash-mobile-list">
              {cliffRows.map(({ rank, tied, item: row }) => (
                <li key={row.en}>
                  <div className="dash-mobile-head">
                    <DashboardRankBadge rank={rank} tied={tied} />
                    <DashboardCivName en={row.en} />
                    <span className={`num nw ${deltaToneClass(row.delta10)}`}>{formatSignedTenth(row.delta10)}</span>
                  </div>
                  <dl>
                    <div>
                      <dt>{fromShort}至帝王经济分</dt>
                      <dd className="num nw">{formatTenth(row.from10)} 至 {formatTenth(row.to10)}</dd>
                    </div>
                  </dl>
                  <EcoCliffDualLinks en={row.en} fromAge={ecoCliff.fromAge} />
                </li>
              ))}
            </ol>
          </div>

          <div className="dash-table-footer">
            <DashboardExpandButton
              expanded={ecoExpanded}
              total={ecoCliff.ranked.length}
              onToggle={() => setEcoExpanded((value) => !value)}
              collapseLabel={<>收起至 <span className="num nw">Top 5</span></>}
              expandLabel={<>展开全部 <span className="num nw">{ecoCliff.ranked.length} 国</span></>}
            />
          </div>

          <DashboardListNote>
            分数反映同一时代 <span className="num nw">56 国</span>的相对经济评估位置，不能换算成每分钟采集量或排位胜率；点双端入口分别在文明对比页核对起止时代经济明细。
          </DashboardListNote>
        </div>
      </>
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
          各时代分数反映同一时代 <span className="num nw">56 国</span>横向对比，涨跌不代表兵力倒退或实战必胜；封建时代攻城与僧侣尚未解锁（按 <span className="num nw">0</span> 分计，仍除以 <span className="num nw">7</span> 项求均分）。点文明名看文明详情；点行尾「去对比」会带入本行时代，可在对比页一键切换时代对照。
        </p>
      </div>
      {body}
    </section>
  );
}
