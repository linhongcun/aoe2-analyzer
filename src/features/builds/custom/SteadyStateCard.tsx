/** 起点到目标摘要卡：生成前只给同源稳态预览，生成后只显示与当前配置匹配的结果时间。 */
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import type { Core } from '../../../data';
import type { Res } from '../../../domain/buildSim';
import type { CustomBuildPlanResult } from '../../../domain/customBuildPlanner';
import { formatNomadClockSec, NOMAD_TIER_LABELS, type NomadFirstVillagerTrialResult } from '../../../domain/nomadTrial';
import { AGE_SHORT_ZH } from '../../../domain/ratings';
import type { Trees } from '../../../domain/types';
import { cleanBuildingName } from '../../../domain/unitOrder';
import { StatIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import { buildView, mmss, rangeText } from '../timelineModel';
import type { CustomBuildDraft } from './customBuildCodec';
import { targetAgeTiming, type PlannerPreview } from './plannerAdapter';
import { resolveSandboxStartState, sandboxContextLabel } from './sandboxStartState';
import { buildSteadyModelNotes } from './sandboxSteadyNotes';
import { buildSandboxGoalSummary, SUMMARY_RES, summaryUnitName, type SummaryProductionLine } from './sandboxSummaryModel';
import { fmtDemand, RES_SHORT, RES_ZH } from './sandboxUiParts';

const ARROW = String.fromCharCode(0x2192);
const fmtShortage = (n: number) => (n > 0 && n < 0.01 ? '<0.01' : fmtDemand(n));
const fmtInt = (n: number) => String(Math.round(n));

function ProductionLineList({ core, lines, emptyLabel }: { core: Pick<Core, 'unitById'>; lines: SummaryProductionLine[]; emptyLabel: string }) {
  if (!lines.length) return <span>{emptyLabel}</span>;
  return (
    <span className="cbo-production-list">
      {lines.map((line, i) => (
        <span key={`${line.unitId}-${line.buildingId}`} className="cbo-production-entry num nw">
          {i > 0 ? <span className="cbo-production-separator">、</span> : null}
          <span>{summaryUnitName(core, line.unitId)}</span>{' '}
          <span className="num nw">{fmtDemand(line.perMinute)} {line.unitId === 83 ? '人' : '个'}/分</span>
        </span>
      ))}
    </span>
  );
}

function resolveTimeCardState(opts: {
  solving: boolean;
  solveFailed: boolean;
  hasMapRequestError: boolean;
  openingKind: string;
  previewOk: boolean;
  hasInvalidHorizon: boolean;
  hasOpeningDraftErrors: boolean;
  hasOpeningDecodeError: boolean;
  dirty: boolean;
  isNomadPreview: boolean;
  nomadResult: NomadFirstVillagerTrialResult | null;
  result: CustomBuildPlanResult | null;
  timingAt: number | null;
}): { label: string; tone: string } {
  if (opts.solving) return { label: '正在实算…', tone: 'solving' };
  if (opts.solveFailed) return { label: '试算失败', tone: 'bad' };
  if (opts.hasMapRequestError) return { label: '待处理地图条件', tone: 'bad' };
  if (opts.openingKind === 'restricted_nomad') return { label: '游牧暂不可算', tone: 'bad' };
  if (opts.openingKind === 'missing_evidence') return { label: '缺少试算依据', tone: 'bad' };
  if (!opts.previewOk || opts.hasInvalidHorizon || opts.hasOpeningDraftErrors || opts.hasOpeningDecodeError || opts.openingKind === 'map_conflict') {
    return { label: '请先修正', tone: 'bad' };
  }
  if (opts.dirty) return { label: '等待重算', tone: 'stale' };
  if (opts.nomadResult) {
    if (opts.nomadResult.status === 'completed' && opts.nomadResult.firstVilCompleteAtSec !== null) {
      return { label: formatNomadClockSec(opts.nomadResult.firstVilCompleteAtSec), tone: 'ready' };
    }
    return { label: opts.nomadResult.status === 'cannot_drop_tc' ? '无法落基' : '首民未入列', tone: 'bad' };
  }
  if (opts.result) {
    if (opts.result.status === 'no_legal_action') return { label: '没有可行的第一步', tone: 'bad' };
    if (opts.result.status !== 'feasible') return { label: '无可行方案', tone: 'bad' };
    return { label: opts.timingAt == null ? '未取得时间' : `约 ${mmss(opts.timingAt)}`, tone: 'ready' };
  }
  return { label: opts.isNomadPreview ? '算至首民查看' : '生成后查看', tone: 'idle' };
}

export function SteadyStateCard({
  draft,
  preview,
  core,
  trees,
  dirty,
  solving,
  hasInvalidHorizon = false,
  hasMapRequestError = false,
  hasOpeningDraftErrors = false,
  hasOpeningDecodeError = false,
  onGenerate,
  hasResult,
  result = null,
  nomadResult = null,
  solveFailed = false,
  inSheet = false,
}: {
  draft: CustomBuildDraft;
  preview: PlannerPreview;
  core: Core;
  trees: Trees;
  dirty: boolean;
  solving: boolean;
  hasInvalidHorizon?: boolean;
  hasMapRequestError?: boolean;
  hasOpeningDraftErrors?: boolean;
  hasOpeningDecodeError?: boolean;
  hasResult: boolean;
  result?: CustomBuildPlanResult | null;
  nomadResult?: NomadFirstVillagerTrialResult | null;
  solveFailed?: boolean;
  inSheet?: boolean;
  onGenerate: () => void;
}) {
  const steady = preview.mode === 'plan' && preview.ok ? preview.steady : null;
  const isNomadPreview = preview.mode === 'nomad_trial' && preview.ok;
  const isBfTrial = !hasMapRequestError && draft.mapId === 'black-forest';
  const start = useMemo(() => resolveSandboxStartState(draft.civ, hasMapRequestError ? null : draft.mapId, core, trees, draft.opening, draft.tier), [draft.civ, draft.mapId, hasMapRequestError, core, trees, draft.opening, draft.tier]);
  const opening = start.resolved;
  const openingBlocked =
    hasMapRequestError ||
    hasOpeningDraftErrors ||
    hasOpeningDecodeError ||
    opening.playability.kind === 'restricted_nomad' ||
    opening.playability.kind === 'missing_evidence' ||
    opening.playability.kind === 'map_conflict';
  const model = useMemo(() => (preview.mode === 'plan' && preview.ok ? buildSandboxGoalSummary({ draft, normalized: preview.normalized, steady: preview.steady, start, core }) : null), [preview, draft, start, core]);
  const targetZh = AGE_SHORT_ZH[draft.targetAge]!;
  const pfx = inSheet ? 'cbo-sheet-steady' : 'cbo-steady';
  const ids = { title: `${pfx}-title`, previewErr: `${pfx}-preview-err`, horizonErr: `${pfx}-horizon-err`, dirtyNote: `${pfx}-dirty-note`, allocationTitle: `${pfx}-allocation-title` };
  const generateDescribedBy = [!preview.ok ? ids.previewErr : '', hasInvalidHorizon ? ids.horizonErr : '', dirty ? ids.dirtyNote : ''].filter(Boolean).join(' ') || undefined;

  const rootRef = useRef<HTMLElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const scrollInnerRef = useRef<HTMLDivElement>(null);
  const flowDetailsRef = useRef<HTMLDivElement>(null);
  const [flowOverflowing, setFlowOverflowing] = useState(false);
  const [adaptiveMaxHeight, setAdaptiveMaxHeight] = useState<number | null>(null);

  useEffect(() => {
    if (inSheet) return;
    let frame = 0;
    const schedule = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        const root = rootRef.current;
        if (!root) return;
        const next = Math.max(320, Math.floor(window.innerHeight - root.getBoundingClientRect().top - 12));
        setAdaptiveMaxHeight((prev) => (prev !== null && Math.abs(prev - next) <= 1 ? prev : next));
      });
    };
    schedule();
    window.addEventListener('resize', schedule);
    window.addEventListener('scroll', schedule, { passive: true });
    return () => {
      if (frame) cancelAnimationFrame(frame);
      window.removeEventListener('resize', schedule);
      window.removeEventListener('scroll', schedule);
    };
  }, [inSheet]);

  useEffect(() => {
    const scroller = scrollRef.current;
    const inner = scrollInnerRef.current;
    if (!scroller || !inner) {
      setFlowOverflowing(false);
      return;
    }
    const measure = () => setFlowOverflowing(scroller.scrollHeight - scroller.clientHeight > 4);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(scroller);
    observer.observe(inner);
    return () => observer.disconnect();
  }, [model, inSheet]);

  const timing = result ? targetAgeTiming(result) : null;
  const ageRange = useMemo(() => {
    if (!result?.timeline || timing?.at == null) return null;
    const names = Object.fromEntries(core.units.map((u) => [String(u.id), u.zh]));
    const key = draft.targetAge === 2 ? 'feudal' : draft.targetAge === 3 ? 'castle' : 'imperial';
    const age = buildView(result.timeline, (id) => names[id] ?? id).ages.find((x) => x.age === key);
    return age ? rangeText(age.reachAt, age.errSec) : null;
  }, [result, timing?.at, core.units, draft.targetAge]);

  const { label: timeLabel, tone: timeTone } = resolveTimeCardState({
    solving,
    solveFailed,
    hasMapRequestError,
    openingKind: opening.playability.kind,
    previewOk: preview.ok,
    hasInvalidHorizon,
    hasOpeningDraftErrors,
    hasOpeningDecodeError,
    dirty,
    isNomadPreview,
    nomadResult,
    result,
    timingAt: timing?.at ?? null,
  });

  const headlineLine = steady?.productionLines.find((line) => line.unitId !== 83) ?? steady?.productionLines[0] ?? null;
  const manualCostParts = model ? SUMMARY_RES.filter((res) => model.manualCost[res] > 0).map((res) => `${fmtInt(model.manualCost[res])} ${RES_SHORT[res]}`) : [];
  const dots: Res[] = model && model.requiredTotalVillagers <= 72 ? SUMMARY_RES.flatMap((res) => Array.from({ length: model.landingVillagers[res] }, () => res)) : [];
  const startBuildingCount = start.townCenterCount + start.extraBuildings.reduce((sum, row) => sum + row.count, 0);
  const scoutText = start.scoutUnitId !== null ? summaryUnitName(core, start.scoutUnitId) : '初始侦察单位';
  const actionLabel = solving
    ? '正在实算…'
    : isNomadPreview
      ? hasResult ? '重新算至首民' : '算至首名新训村民'
      : isBfTrial
        ? hasResult ? '重新生成单局试算' : '生成单局样本试算'
        : hasResult ? '重新生成方案' : '生成开局方案';

  return (
    <aside
      ref={rootRef}
      className={`cbo-steady cbo-goal-summary${inSheet ? ' is-sheet' : ''}`}
      aria-labelledby={ids.title}
      data-testid="cbo-goal-summary"
      style={!inSheet && adaptiveMaxHeight !== null ? { maxHeight: adaptiveMaxHeight } : undefined}
    >
      <div className="cbo-steady-head ds-row-wrap-between">
        <h3 id={ids.title}>起点 {ARROW} 目标</h3>
        <span className="cbo-summary-map nw">{sandboxContextLabel(draft)} · {opening.displayTitleZh}</span>
      </div>

      <div className={`cbo-time-card is-${timeTone}`} data-testid="cbo-time-card">
        <Icon name="flag" className="ic cbo-time-flag" />
        <div className="cbo-time-meta">
          <span>{isNomadPreview ? '首名新训村民完成' : isBfTrial ? `单局样本试算 · ${targetZh}时代` : `预计到达${targetZh}时代`}</span>
          <strong className="num nw">{timeLabel}</strong>
          {timeTone === 'ready' && !isNomadPreview && ageRange && <small className="num nw">误差带 {ageRange}</small>}
          {isBfTrial && <small>单局样本试算 · 1 局观测</small>}
        </div>
        {headlineLine && !isNomadPreview && (
          <span className="cbo-time-production nw">
            {cleanBuildingName(core.buildingById[headlineLine.buildingId]?.zh ?? `建筑 ${headlineLine.buildingId}`)} × {headlineLine.count} {summaryUnitName(core, headlineLine.unitId)}
          </span>
        )}
      </div>

      {!preview.ok && <p id={ids.previewErr} className="cbo-inline-error">{preview.errors[0] ?? '目标配置有冲突，请修改后再生成。'}</p>}
      {isNomadPreview && (
        <div className="cbo-start-target" data-testid="cbo-nomad-summary-scope">
          {(
            [
              ['map', '试算范围', `3 散民汇合 ${ARROW} 落城 ${ARROW} 首民完成`],
              ['footprints', '汇合距离', `${NOMAD_TIER_LABELS[draft.tier]} · ${preview.resolution.walkToTcMaxTiles.toFixed(2)} 格`],
              ['package', '扣前库存', SUMMARY_RES.map((r) => `${RES_SHORT[r]} ${fmtInt(start.stock[r])}`).join(' · ')],
            ] as const
          ).map(([icon, label, val]) => (
            <div className="cbo-compare-row" key={label}>
              <span className="cbo-compare-label"><Icon name={icon} /> {label}</span>
              <span className="num nw cbo-compare-values">{val}</span>
            </div>
          ))}
          <p className="ds-muted-xs" style={{ margin: 0 }}>本次只算到首名新训村民。{targetZh}时代与持续生产目标保留在草稿中。</p>
        </div>
      )}
      {dirty && <p className="cbo-summary-stale-note" id={ids.dirtyNote} role="status">条件已变更，旧结果已过期。刷新会还原链接中的方案。</p>}
      {hasInvalidHorizon && <p id={ids.horizonErr} className="cbo-inline-error">观察终点有误。请填写 12–30 分钟，帝王时代可至 35 分钟。仅可分享与当前配置一致的可行方案。</p>}

      {steady && model && (
        <div className="cbo-steady-scroll" ref={scrollRef}>
          <div className="cbo-steady-scroll-inner" ref={scrollInnerRef}>
            <div className="cbo-start-target" data-testid="cbo-start-target">
              <div className="cbo-compare-row">
                <span className="cbo-compare-label"><Icon name="users" /> 村民</span>
                <span className="num nw cbo-compare-values"><span>{start.villagers} 人</span><b> {ARROW} </b><span>{model.requiredTotalVillagers} 人</span></span>
              </div>
              <div className="cbo-compare-row">
                <span className="cbo-compare-label"><Icon name="building-2" /> 关键建筑</span>
                <span className="num nw cbo-compare-values"><span>{startBuildingCount} 座</span><b> {ARROW} </b><span>{model.targetBuildingCount} 座</span></span>
                <small>
                  {model.targetBuildings.map((row, idx) => (
                    <span key={row.buildingId}>
                      {idx > 0 ? '、' : ''}
                      {cleanBuildingName(core.buildingById[row.buildingId]?.zh ?? `建筑 ${row.buildingId}`)} <span className="num nw">×{row.count}</span>
                      {row.buildingId === 109 && model.firstTcRequired ? '（含所需首城）' : ''}
                    </span>
                  ))}
                </small>
              </div>
              <div className="cbo-compare-row">
                <span className="cbo-compare-label"><Icon name="swords" /> 军队</span>
                <span className="cbo-compare-values is-production">
                  <span>{start.scoutCount > 0 ? <>{scoutText} <span className="num nw">{start.scoutCount} 个</span></> : '无侦察'}</span>
                  <b> {ARROW} </b>
                  <span className="cbo-production-target"><ProductionLineList core={core} lines={model.militaryLines} emptyLabel="无军队生产" /></span>
                </span>
                {model.economicLines.length > 0 && (
                  <small className="cbo-economic-lines"><span>经济产出 · </span><ProductionLineList core={core} lines={model.economicLines} emptyLabel="" /></small>
                )}
              </div>
              <div className="cbo-compare-row is-resources">
                <span className="cbo-compare-label"><Icon name="package" /> 资源</span>
                <span className="cbo-resource-head">起始库存 <b>{ARROW}</b> 每分钟需求</span>
                <div className="cbo-resource-compare">
                  {SUMMARY_RES.map((res) => (
                    <span key={res} className="num nw cbo-resource-cell">
                      <span className="num nw">{RES_SHORT[res]} {fmtInt(start.stock[res])}</span><b> {ARROW} </b><span className="num nw">{fmtDemand(model.resources[res].needPerMin)}</span>
                    </span>
                  ))}
                </div>
              </div>
            </div>

            <div className="cbo-manual-cost ds-row-wrap-between">
              <span>手选建筑一次性目录价</span>
              <strong>
                {model.manualBuildingCount === 0
                  ? '未手选'
                  : manualCostParts.length
                    ? manualCostParts.map((part, i) => <Fragment key={part}>{i > 0 ? ' ' : ''}<span className="num nw">{part}</span></Fragment>)
                    : '0'}
              </strong>
            </div>

            <section className="cbo-allocation" aria-labelledby={ids.allocationTitle} data-testid="cbo-steady-allocation">
              <div className="cbo-allocation-head">
                <h4 id={ids.allocationTitle}>稳态分民 {model.requiredTotalVillagers <= 72 && <small>每点 1 人</small>}</h4>
                <strong className="num nw">{model.requiredTotalVillagers} 人</strong>
              </div>
              {dots.length > 0 ? (
                <div className="cbo-dot-matrix" aria-hidden="true">
                  {dots.map((res, i) => <span key={`${res}-${i}`} className={`is-${res}`} />)}
                </div>
              ) : model.requiredTotalVillagers > 72 ? (
                <p className="cbo-dot-note ds-muted-xs">超过 72 人，已省略点阵与点注。</p>
              ) : null}
              <div className="cbo-share-bar" aria-hidden="true">
                {SUMMARY_RES.map((res) => (
                  <span key={res} className={`is-${res}`} style={{ width: `${(model.landingVillagers[res] / Math.max(1, model.requiredTotalVillagers)) * 100}%` }} />
                ))}
              </div>
              <div className="cbo-allocation-rows" ref={flowDetailsRef} tabIndex={-1} aria-label="每分钟收支明细">
                {SUMMARY_RES.map((res) => {
                  const row = model.resources[res];
                  return (
                    <div className={`cbo-allocation-row is-${res}`} key={res} data-testid={`cbo-allocation-${res}`}>
                      <span className="cbo-allocation-name">
                        <StatIcon k={res} t={RES_ZH[res]} />
                        <span>
                          <strong>{RES_ZH[res]}</strong> <small>{row.uses}</small>
                          <span className="cbo-allocation-rate">
                            <span className="num nw">需 {fmtDemand(row.needPerMin)}/分</span> · <span className="num nw">产 {fmtDemand(row.outputPerMin)}/分</span>
                          </span>
                          {row.needPerMin > 0 && row.shortagePerMin > 0.0001 && (
                            <span className={`cbo-shortage${row.below98 ? ' is-below' : ''}`}>
                              <span className="num nw">缺 {fmtShortage(row.shortagePerMin)}/分</span> · <span className="num nw">覆盖 {row.coveragePct?.toFixed(2)}%</span>
                              {row.below98 ? '，低于 98% 下限' : ''}
                            </span>
                          )}
                        </span>
                      </span>
                      <strong className="num nw">{row.villagers} 人</strong>
                    </div>
                  );
                })}
              </div>
              <p className="cbo-wood-split ds-muted-xs">
                木材每分钟 · <span className="num nw">训练 {fmtDemand(model.woodSplit.training)}</span>、<span className="num nw">住房 {fmtDemand(model.woodSplit.houses)}</span>、<span className="num nw">续田 {fmtDemand(model.woodSplit.farms)}</span>
              </p>
              <details className="cbo-full-cover" data-testid="cbo-full-cover">
                <summary><span>各项全额覆盖</span><strong className="num nw">{model.ceilTotalVillagers} 人</strong></summary>
                <p>
                  食 / 木 / 金 / 石分别向上取整，需{' '}
                  {SUMMARY_RES.map((res, i) => <Fragment key={res}>{i > 0 ? ' / ' : ''}<span className="num nw">{model.ceilVillagers[res]}</span></Fragment>)}{' '}
                  人。稳态分民按每项需求至少覆盖 98% 估算，仍可能有小额缺口。
                </p>
              </details>
              <details className="cbo-model-notes">
                <summary><Icon name="info" /> 模型说明 <span className="num nw">DE {__DATA_SOURCES__.patch.build}</span> · 确定性经济模拟与边界</summary>
                <ul>{buildSteadyModelNotes(steady, draft.civ).map((line) => <li key={line}>{line}</li>)}</ul>
              </details>
            </section>
          </div>
        </div>
      )}

      <div className={`cbo-steady-foot${!inSheet && flowOverflowing && model ? ' has-flow' : ''}`}>
        {!inSheet && flowOverflowing && model && (
          <button
            type="button"
            className="cbo-flow-focus"
            onClick={() => {
              flowDetailsRef.current?.scrollIntoView({ block: 'start' });
              flowDetailsRef.current?.focus({ preventScroll: true });
            }}
          >
            <span>每分钟收支</span>
            <Icon name="chevron-down" />
          </button>
        )}
        <button
          type="button"
          className="cbo-generate"
          data-testid="cbo-generate"
          disabled={solving || !preview.ok || hasInvalidHorizon || openingBlocked}
          aria-describedby={generateDescribedBy}
          onClick={onGenerate}
        >
          <Icon name={solving ? 'refresh-cw' : 'play'} />
          {actionLabel}
        </button>
      </div>
    </aside>
  );
}
