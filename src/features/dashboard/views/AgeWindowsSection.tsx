import { Fragment, useMemo } from 'react';
import { civByEn, civs } from '../../../data';
import { LAND_AXES } from '../../../domain/civEvaluationTypes';
import { formatAvgFromSum10, formatSignedAvgDelta, formatSignedTenth, formatTenth, sumTenths } from '../../../domain/dashboardRank';
import { computeAgeWindows, computeLandEcoCliff, type AgeWindowRow, type EcoCliffSpan, type LandEcoCliffRow } from '../../../domain/dashboardWindows';
import { SectionFrame } from '../../../shared/ui/DashboardSectionShell';
import { Icon } from '../../../shared/ui/Icon';
import {
  collectLandSliceFailures,
  DashboardDeltaVisual,
  DashboardListNote,
  DashboardMiniRankingCard,
  DashboardScoreVisual,
  DashboardSegmented,
  DashboardSliceError,
  DashboardSliceSkeleton,
  deltaToneClass,
} from '../components/DashboardPrimitives';
import { dashboardOverviewFullSlots } from '../components/DashboardRankBar';
import { AxisEvidenceTable, DashboardRankTable, type RankTableColumn } from '../components/DashboardTable';
import { useDashboardEntryState, useDashboardExpandFocus, useDashboardRetryFocus } from '../components/useDashboardFocus';
import type { LandFullSliceStates } from './LandWindowsContent';
import './windows-eco.css';

type WindowKind = 'feudal' | 'castlePeak' | 'lateBloom';
type SliceKey = keyof LandFullSliceStates;
const SLICE_KEYS: readonly SliceKey[] = ['a2Full', 'a3Full', 'a4Full'];

const WINDOW_CARDS: readonly { kind: WindowKind; title: string; condition: string; caption: string }[] = [
  { kind: 'feudal', title: '封建早发力', condition: '封建 7 项均分', caption: '封建开局综合得分最高；攻城与僧侣未解锁计 0，按 7 项平均。' },
  { kind: 'castlePeak', title: '城堡达峰后回落', condition: '升帝王回落幅度', caption: '城堡高于封建和帝王；按升帝王后的回落幅度排序。' },
  { kind: 'lateBloom', title: '升帝王增幅', condition: '城堡至帝王涨幅', caption: '帝王明显强于城堡；按城堡升帝王的涨幅排序。' },
];

const axisStatusParts = (s: string): readonly [string, string] | null =>
  s === 'locked' ? ['本时代未解锁 ·', '0.0 分'] : s === 'no-free-unit' ? ['无免金单位 ·', '0.0 分'] : s === 'none' ? ['缺线 ·', '0.0 分'] : null;

function LandWindowEvidence({ en, states }: { en: string; states: LandFullSliceStates }) {
  const entries = ([['封建', states.a2Full.data], ['城堡', states.a3Full.data], ['帝王', states.a4Full.data]] as const).map(([age, slice]) => ({ age, entry: slice?.civs[en] }));
  const rows = [
    ...LAND_AXES.map((axis, idx) => ({
      key: axis.key,
      label: axis.zh,
      cells: entries.map(({ entry }) => {
        if (!entry) return null;
        const st = axisStatusParts(entry.axes[axis.key].status);
        return st ? (
          <span className="dash-status-badge">
            <span>{st[0]}</span>
            <span className="num nw">{st[1]}</span>
          </span>
        ) : (
          <span className="num nw">{entry.scores[idx]!.toFixed(1)} 分</span>
        );
      }),
    })),
    {
      key: 'avg',
      label: '合计均分',
      cells: entries.map(({ entry }) => (entry ? <span className="num nw">{formatAvgFromSum10(sumTenths(entry.scores), 7)} 分</span> : null)),
    },
  ];
  const validEntries = entries.filter((item): item is { age: '封建' | '城堡' | '帝王'; entry: NonNullable<typeof item.entry> } => Boolean(item.entry));
  const summary = (
    <>
      {validEntries.map(({ age, entry }, idx) => (
        <Fragment key={age}>
          {idx > 0 ? '；' : ''}
          {age}合计 <span className="num nw">{(sumTenths(entry.scores) / 10).toFixed(1)} 分</span>，除以 <span className="num nw">7</span> 得 <span className="num nw">{formatAvgFromSum10(sumTenths(entry.scores), 7)} 分</span>
        </Fragment>
      ))}
      。
    </>
  );
  return <AxisEvidenceTable title={`${civByEn(en)?.zh ?? en} · 7 项等权平均`} firstColHeader="项目" colHeaders={['封建', '城堡', '帝王']} rows={rows} summary={summary} />;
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
  const [expanded, setExpanded] = useDashboardEntryState<Record<WindowKind, boolean>>('windows.age.expanded', { feudal: false, castlePeak: false, lateBloom: false });
  const [evidenceOpen, setEvidenceOpen] = useDashboardEntryState<Record<string, boolean>>('windows.age.evidence', {});
  const [ecoExpanded, setEcoExpanded] = useDashboardEntryState('windows.eco.expanded', false);
  const expandFocus = useDashboardExpandFocus();

  const setWindowExpanded = (kind: WindowKind, next: boolean) =>
    setExpanded((cur) => (next ? { feudal: false, castlePeak: false, lateBloom: false, [kind]: true } : { ...cur, [kind]: false }));
  const selectWindow = (kind: WindowKind, viaKeyboard: boolean) => {
    expandFocus({ resolveContainer: () => document.querySelector<HTMLElement>(`[data-dash-board="${kind}"]`), expanded: false, viaKeyboard, focusMode: 'title' });
    setWindowExpanded(kind, true);
  };
  const toggleEvidence = (kind: WindowKind, en: string) => {
    // issue 2572：481–720px 下补偿依据开合引发的浏览器自动滚动位移。
    const active = document.activeElement;
    const rowEl = active instanceof HTMLButtonElement && active.classList.contains('dash-evidence-toggle') ? active.closest<HTMLElement>('#dash-age-windows [data-dash-board] li[data-en]') : null;
    const trigger =
      rowEl && rowEl.dataset.en === en && rowEl.closest<HTMLElement>('[data-dash-board]')?.dataset.dashBoard === kind && window.matchMedia('(min-width: 481px) and (max-width: 720px)').matches
        ? (active as HTMLButtonElement)
        : null;
    const beforeTop = trigger ? trigger.getBoundingClientRect().top : 0;
    setEvidenceOpen((cur) => ({ ...cur, [`${kind}:${en}`]: !cur[`${kind}:${en}`] }));
    if (trigger) {
      window.requestAnimationFrame(() => {
        if (!trigger.isConnected || document.activeElement !== trigger) return;
        const delta = trigger.getBoundingClientRect().top - beforeTop;
        if (Math.abs(delta) > 1) window.scrollBy(0, delta);
      });
    }
  };

  const failuresFor = (keys: readonly SliceKey[]) => collectLandSliceFailures(keys.map((key) => ({ key, state: states[key] })));
  const windowsFailure = failuresFor(SLICE_KEYS)[0] ?? null;
  const windowsComputed = useMemo(() => {
    if (windowsFailure || !states.a2Full.data || !states.a3Full.data || !states.a4Full.data) return { result: null, err: null as string | null };
    try {
      return { result: computeAgeWindows(states.a2Full.data, states.a3Full.data, states.a4Full.data, civs), err: null as string | null };
    } catch (e) {
      return { result: null, err: e instanceof Error ? e.message : String(e) };
    }
  }, [windowsFailure, states.a2Full.data, states.a3Full.data, states.a4Full.data]);

  const ecoFromKey: SliceKey = ecoSpan === '24' ? 'a2Full' : 'a3Full';
  const ecoFailure = failuresFor([ecoFromKey, 'a4Full'])[0] ?? null;
  const ecoComputed = useMemo(() => {
    const from = states[ecoFromKey].data;
    if (ecoFailure || !from || !states.a4Full.data) return { result: null, err: null as string | null };
    try {
      return { result: computeLandEcoCliff(from, states.a4Full.data, ecoSpan, civs), err: null as string | null };
    } catch (e) {
      return { result: null, err: e instanceof Error ? e.message : String(e) };
    }
  }, [ecoFailure, ecoFromKey, ecoSpan, states]);

  const result = windowsComputed.result;
  const ecoCliff = ecoComputed.result;
  const markRetryFocus = useDashboardRetryFocus('dash-age-windows-title', Boolean(!windowsFailure && !windowsComputed.err && result));
  const markEcoRetryFocus = useDashboardRetryFocus('dash-windows-eco-title', Boolean(!ecoFailure && !ecoComputed.err && ecoCliff));
  const fromShort = ecoCliff?.fromAge === 2 ? '封建' : '城堡';
  const activeIdx = WINDOW_CARDS.findIndex((c) => expanded[c.kind]);
  const fullSlots = dashboardOverviewFullSlots(WINDOW_CARDS.length, activeIdx >= 0 ? activeIdx : null);

  const ecoCols: readonly RankTableColumn<LandEcoCliffRow>[] = [
    {
      key: 'span',
      header: `${fromShort}至帝王经济分`,
      renderCell: (row) => (
        <span className="win-eco-operands ds-inline-sm">
          <span className="num nw">{formatTenth(row.from10)}</span>
          <Icon name="arrow-right" />
          <strong className="num nw">{formatTenth(row.to10)}</strong>
        </span>
      ),
      mobileLabel: `${fromShort}至帝王经济分`,
      renderMobile: (row) => <span className="num nw">{formatTenth(row.from10)} 至 {formatTenth(row.to10)}</span>,
    },
    {
      key: 'delta',
      header: '经济轴差值',
      renderCell: (row) => (
        <span className={`win-eco-delta ${deltaToneClass(row.delta10)}`}>
          <DashboardDeltaVisual delta10={row.delta10}>{formatSignedTenth(row.delta10)}</DashboardDeltaVisual>
        </span>
      ),
    },
  ];

  return (
    <SectionFrame id="dash-age-windows" className="dash-topic" headClassName="dash-topic-head" kicker="01" title="陆战各时代强弱走势（有金）">
      <div className="dash-warning-strip">
        <p>
          模型评分，不代表实战胜率。各时代分数反映同一时代 <span className="num nw">{civs.length} 国</span>
          横向对比，涨跌不代表兵力倒退；封建时代攻城与僧侣尚未解锁（按 <span className="num nw">0 分</span>计，仍除以 <span className="num nw">7 项</span>求均分）。
        </p>
      </div>
      {windowsFailure || windowsComputed.err ? (
        <DashboardSliceError
          sliceLabel="陆战有金"
          incomplete={Boolean(windowsFailure?.invalid ?? windowsComputed.err)}
          detail={windowsFailure?.invalid ?? windowsComputed.err}
          onRetry={() => { markRetryFocus(); for (const f of failuresFor(SLICE_KEYS)) f.state.retry(); }}
        />
      ) : !result ? (
        <DashboardSliceSkeleton label="陆战各时代" />
      ) : (
        <div className="dash-subcard-grid ds-grid-3">
          {WINDOW_CARDS.map((card, idx) => {
            const ranked = result[card.kind];
            const notIn = card.kind === 'feudal' ? 0 : civs.length - ranked.length;
            const switching = !expanded[card.kind] && WINDOW_CARDS.some((o) => o.kind !== card.kind && expanded[o.kind]);
            return (
              <DashboardMiniRankingCard
                key={card.kind}
                className={fullSlots[idx] ? 'dash-overview-full' : ''}
                title={card.title}
                rankTitle={card.title}
                rankConditions={['陆战有金', card.condition]}
                switchTargets={WINDOW_CARDS.filter((p) => p.kind !== card.kind).map((p) => ({
                  key: p.kind,
                  label: p.title,
                  onSelect: (kb) => selectWindow(p.kind, kb),
                }))}
                focusMode={switching ? 'title' : 'row'}
                caption={
                  <>
                    {card.caption} 入选 <span className="num nw">{ranked.length} 国</span>
                    {notIn > 0 && <>，另有 <span className="num nw">{notIn} 国</span>未入选</>}。
                  </>
                }
                ranked={ranked}
                expanded={expanded[card.kind]}
                onToggle={() => setWindowExpanded(card.kind, !expanded[card.kind])}
                boardId={card.kind}
                renderMetrics={(row: AgeWindowRow) =>
                  card.kind === 'feudal' ? (
                    <DashboardScoreVisual value10={row.a2Sum10 / 7}>{formatAvgFromSum10(row.a2Sum10, 7)} 分</DashboardScoreVisual>
                  ) : (
                    <DashboardDeltaVisual delta10={row.delta34Sum10 / 7}>{formatSignedAvgDelta(row.delta34Sum10, 7)} 分</DashboardDeltaVisual>
                  )
                }
                renderEvidence={(row) => <LandWindowEvidence en={row.en} states={states} />}
                evidenceKeys={new Set(Object.entries(evidenceOpen).filter(([k, open]) => open && k.startsWith(`${card.kind}:`)).map(([k]) => k.slice(card.kind.length + 1)))}
                evidenceKey={(row) => row.en}
                onEvidenceToggle={(row) => toggleEvidence(card.kind, row.en)}
              />
            );
          })}
        </div>
      )}

      <div className="win-eco-cliff" id="dash-windows-eco-cliff" data-dash-rank-scope data-rank-expanded={ecoExpanded && ecoCliff ? 'true' : undefined}>
        <div className="win-eco-head ds-wrap">
          <div>
            <h3 id="dash-windows-eco-title" tabIndex={-1}>升帝王后，经济分怎么变</h3>
            <p>分差反映两个时代的相对位置变化；仅比较满金经济单项，不与缺金变化混排。</p>
          </div>
          <DashboardSegmented<EcoCliffSpan>
            label="比较跨度"
            value={ecoSpan}
            options={[{ value: '34', label: '城堡至帝王' }, { value: '24', label: '封建至帝王' }]}
            onChange={onEcoSpanChange}
          />
        </div>
        {ecoFailure || ecoComputed.err ? (
          <DashboardSliceError
            sliceLabel={`${fromShort}至帝王经济分`}
            incomplete={Boolean(ecoFailure?.invalid ?? ecoComputed.err)}
            detail={ecoFailure?.invalid ?? ecoComputed.err}
            onRetry={() => { markEcoRetryFocus(); for (const f of failuresFor([ecoFromKey, 'a4Full'])) f.state.retry(); }}
          />
        ) : !ecoCliff ? (
          <DashboardSliceSkeleton label={`${fromShort}至帝王经济分`} />
        ) : (
          <>
            <DashboardRankTable
              rows={ecoExpanded ? ecoCliff.ranked : ecoCliff.topWithTies}
              total={ecoCliff.ranked.length}
              initialCount={ecoCliff.topWithTies.length}
              expanded={ecoExpanded}
              onToggleExpand={() => setEcoExpanded((v) => !v)}
              boardId="windows-eco-cliff"
              columns={ecoCols}
              rankBar={{ title: '升帝王经济分变化', conditions: [`${fromShort}至帝王`, '有金经济分差升序'], onCollapse: () => setEcoExpanded(false) }}
              mobile={{ headExtra: (row) => <DashboardDeltaVisual delta10={row.delta10}>{formatSignedTenth(row.delta10)}</DashboardDeltaVisual> }}
            />
            <DashboardListNote>
              分数反映同一时代 <span className="num nw">{civs.length} 国</span>的相对经济评估位置，不能换算成每分钟采集量或排位胜率。
            </DashboardListNote>
          </>
        )}
      </div>
    </SectionFrame>
  );
}
