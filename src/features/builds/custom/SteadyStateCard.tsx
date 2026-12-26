/** 开局与生产摘要卡：生成前只给同源稳态参考，生成后仅在未改条件时标明归属并显示实算时间。 */
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import type { Core } from '../../../data';
import type { Res } from '../../../domain/buildSim';
import type { CustomBuildPlanResult } from '../../../domain/customBuildPlanner';
import { formatBfTierLabelZh, resolveMapCalibrationLightSummary, resolveMapCalibrationSummary } from '../../../domain/mapCalibrationSummary';
import { formatNomadClockSec, NOMAD_TIER_LABELS, type NomadFirstVillagerTrialResult } from '../../../domain/nomadTrial';
import { getSandboxEconomyMapModel } from '../../../domain/buildMapEnv';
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
  const bfCal = isBfTrial ? (getSandboxEconomyMapModel('black-forest') ? resolveMapCalibrationSummary(getSandboxEconomyMapModel('black-forest')!) : resolveMapCalibrationLightSummary('black-forest', '1v1')) : null;
  const bfTierZh = bfCal ? formatBfTierLabelZh(draft.tier, bfCal.canUseMultiSeedTiers) : '样本中位';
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
  const flowSectionRef = useRef<HTMLElement>(null);
  const flowDetailsRef = useRef<HTMLDivElement>(null);
  const [flowOverflowing, setFlowOverflowing] = useState(false);
  const [atFlowSection, setAtFlowSection] = useState(false);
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
      setAtFlowSection(false);
      return;
    }
    const measure = () => {
      const maxScroll = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
      const overflow = maxScroll > 4;
      setFlowOverflowing(overflow);
      if (!overflow) {
        setAtFlowSection(false);
        return;
      }
      const section = flowSectionRef.current;
      const targetTop = section ? Math.min(section.offsetTop, maxScroll) : maxScroll;
      setAtFlowSection(scroller.scrollTop >= Math.max(24, targetTop - 24) || scroller.scrollTop >= maxScroll - 8);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(scroller);
    observer.observe(inner);
    scroller.addEventListener('scroll', measure, { passive: true });
    return () => {
      observer.disconnect();
      scroller.removeEventListener('scroll', measure);
    };
  }, [model, inSheet, dirty, hasInvalidHorizon]);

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
        ? hasResult ? '重新生成林道试算' : '生成林道试算'
        : hasResult ? '重新生成方案' : '生成开局方案';

  const handleFlowToggle = () => {
    const scroller = scrollRef.current;
    if (!scroller) return;
    if (atFlowSection) {
      scroller.scrollTo({ top: 0, behavior: 'auto' });
      setAtFlowSection(false);
      scroller.focus({ preventScroll: true });
      return;
    }
    const maxScroll = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
    const section = flowSectionRef.current;
    if (section) scroller.scrollTo({ top: Math.min(section.offsetTop, maxScroll), behavior: 'auto' });
    else scroller.scrollTo({ top: maxScroll, behavior: 'auto' });
    setAtFlowSection(true);
    flowDetailsRef.current?.focus({ preventScroll: true });
  };

  return (
    <aside
      ref={rootRef}
      className={`cbo-steady cbo-goal-summary${inSheet ? ' is-sheet' : ''}`}
      aria-labelledby={ids.title}
      data-testid="cbo-goal-summary"
      style={!inSheet && adaptiveMaxHeight !== null ? { maxHeight: adaptiveMaxHeight } : undefined}
    >
      <div className="cbo-steady-head ds-row-wrap-between">
        <h3 id={ids.title}>开局与生产</h3>
        <span className="cbo-summary-map nw">{sandboxContextLabel(draft)} · {opening.displayTitleZh}</span>
      </div>

      <div className={`cbo-time-card is-${timeTone}`} data-testid="cbo-time-card">
        <Icon name="flag" className="ic cbo-time-flag" />
        <div className="cbo-time-meta">
          {timeTone === 'ready' && !isNomadPreview && !dirty && <span className="cbo-time-owner">上次已生成方案</span>}
          <span>{isNomadPreview ? '首名新训村民完成' : isBfTrial ? `林道试算 · ${targetZh}时代` : `预计到达${targetZh}时代`}</span>
          <strong className="num nw">{timeLabel}</strong>
          {timeTone === 'ready' && !isNomadPreview && !dirty && ageRange && <small className="num nw">误差带 {ageRange}</small>}
          {isBfTrial && bfCal && <small>非排位 · <span className="num nw">{bfCal.sampleMatchCount} 局</span> · {bfTierZh}</small>}
        </div>
        {headlineLine && !isNomadPreview && (
          <span className="cbo-time-production nw">
            {cleanBuildingName(core.buildingById[headlineLine.buildingId]?.zh ?? `建筑 ${headlineLine.buildingId}`)} × {headlineLine.count} {summaryUnitName(core, headlineLine.unitId)}
          </span>
        )}
      </div>

      {!preview.ok && <p id={ids.previewErr} className="cbo-inline-error">{preview.errors[0] ?? '目标配置有冲突，请修改后再生成。'}</p>}
      {dirty && <p className="cbo-summary-stale-note" id={ids.dirtyNote} role="status">条件已变更，旧结果已过期。刷新会还原链接中的方案。</p>}
      {hasInvalidHorizon && <p id={ids.horizonErr} className="cbo-inline-error">观察终点有误。请填写 12–30 分钟，帝王时代可至 35 分钟。仅可分享与当前配置一致的可行方案。</p>}

      {isNomadPreview && (
        <div className="cbo-start-target" data-testid="cbo-nomad-summary-scope">
          {(
            [
              ['map', '试算范围', '3 散民汇合、落城、首民完成'],
              ['footprints', '汇合距离', `${NOMAD_TIER_LABELS[draft.tier]} · ${preview.resolution.walkToTcMaxTiles.toFixed(2)} 格`],
              ['package', '扣前库存', SUMMARY_RES.map((r) => `${RES_SHORT[r]} ${fmtInt(start.stock[r])}`).join(' · ')],
            ] as const
          ).map(([icon, label, val]) => (
            <div className="cbo-compare-row" key={label}>
              <span className="cbo-compare-label"><Icon name={icon} /> {label}</span>
              <span className="num nw cbo-compare-values">{val}</span>
            </div>
          ))}
          <p className="ds-muted-xs" style={{ margin: 0 }}>本次只算到首名新训村民完成。{targetZh}时代与持续生产目标保留在草稿中。</p>
        </div>
      )}

      {steady && model && (
        <div className="cbo-steady-scroll" ref={scrollRef} tabIndex={-1} aria-label="开局与生产明细">
          <div className="cbo-steady-scroll-inner" ref={scrollInnerRef}>
            <div className="cbo-pop-pair" data-testid="cbo-pop-pair">
              <div className="cbo-pop-box">
                <span>开局村民</span>
                <strong className="num nw">{start.villagers} 人</strong>
              </div>
              <div className="cbo-pop-box is-accent">
                <span>维持生产所需</span>
                <strong className="num nw">{model.requiredTotalVillagers} 人</strong>
              </div>
            </div>

            <p className="cbo-maint-note" data-testid="cbo-maint-note">
              <Icon name="info" />
              <span>{draft.maintenance ? '含住房与续田木耗' : '不含住房与续田木耗'}</span>
            </p>

            <section className="cbo-split-section" aria-labelledby={`${pfx}-split-title`}>
              <h4 id={`${pfx}-split-title`} className="cbo-split-title">维持生产分工</h4>
              <table className="cbo-split-table" data-testid="sbx-production-split">
                <thead>
                  <tr>
                    <th scope="col">资源</th>
                    <th scope="col" className="is-num">起始库存</th>
                    <th scope="col" className="is-num">每分钟开销</th>
                    <th scope="col" className="is-num">分工</th>
                  </tr>
                </thead>
                <tbody>
                  {SUMMARY_RES.map((res) => {
                    const row = model.resources[res];
                    return (
                      <tr key={res} data-testid={`sbx-split-row-${res}`}>
                        <th scope="row">
                          <span className="cbo-split-res">
                            <StatIcon k={res} t={RES_ZH[res]} />
                            <span>{RES_ZH[res]}</span>
                          </span>
                        </th>
                        <td className="is-num num nw">{fmtInt(start.stock[res])}</td>
                        <td className="is-num num nw">{fmtDemand(row.needPerMin)}/分</td>
                        <td className="is-num num nw cbo-split-vil">{row.villagers} 人</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              <p className="cbo-wood-split ds-muted-xs" data-testid="cbo-wood-split">
                木材{' '}
                <span className="num nw">训练 {fmtDemand(model.woodSplit.training)}/分</span>{' '}
                <span className="num nw">住房 {fmtDemand(model.woodSplit.houses)}/分</span>{' '}
                <span className="num nw">续田 {fmtDemand(model.woodSplit.farms)}/分</span>
              </p>
            </section>

            <div className="cbo-start-target" data-testid="cbo-start-target">
              <div className="cbo-compare-row">
                <span className="cbo-compare-label"><Icon name="building-2" /> 关键建筑</span>
                <span className="cbo-compare-pair num nw">
                  开局 {startBuildingCount} 座 · 目标 {model.targetBuildingCount} 座
                </span>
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
                <span className="cbo-compare-pair is-production">
                  <span>{start.scoutCount > 0 ? <>{scoutText} <span className="num nw">{start.scoutCount} 个</span></> : '无侦察'}</span>
                  <span aria-hidden="true"> · </span>
                  <span className="cbo-production-target"><ProductionLineList core={core} lines={model.militaryLines} emptyLabel="无军队生产" /></span>
                </span>
                {model.economicLines.length > 0 && (
                  <small className="cbo-economic-lines"><span>经济产出 · </span><ProductionLineList core={core} lines={model.economicLines} emptyLabel="" /></small>
                )}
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

            <section ref={flowSectionRef} className="cbo-allocation" aria-labelledby={ids.allocationTitle} data-testid="cbo-steady-allocation">
              <div className="cbo-allocation-head">
                <h4 id={ids.allocationTitle}>每分钟收支 {model.requiredTotalVillagers <= 72 && <small>每点 1 人</small>}</h4>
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
              <details className="cbo-full-cover ds-disclosure ds-disclosure--inset" data-testid="cbo-full-cover">
                <summary>
                  <span className="ds-disclosure-title">各项全额覆盖</span>
                  <span className="ds-disclosure-end">
                    <strong className="num nw">{model.ceilTotalVillagers} 人</strong>
                    <Icon name="chevron-down" className="ic ds-disclosure-chevron" />
                  </span>
                </summary>
                <p>
                  食 / 木 / 金 / 石分别向上取整，需{' '}
                  {SUMMARY_RES.map((res, i) => <Fragment key={res}>{i > 0 ? ' / ' : ''}<span className="num nw">{model.ceilVillagers[res]}</span></Fragment>)}{' '}
                  人。维持生产分工按每项需求至少覆盖 98% 估算，仍可能有小额缺口。
                </p>
              </details>
              <details className="cbo-model-notes ds-disclosure ds-disclosure--inset">
                <summary>
                  <span className="ds-disclosure-lead">
                    <Icon name="info" />
                    <span>模型说明 <span className="num nw">DE {__DATA_SOURCES__.patch.build}</span> · <span className="cbo-model-notes-tail">确定性经济模拟与边界</span></span>
                  </span>
                  <Icon name="chevron-down" className="ic ds-disclosure-chevron" />
                </summary>
                <ul>{buildSteadyModelNotes(steady, draft.civ).map((line) => <li key={line}>{line}</li>)}</ul>
              </details>
            </section>
          </div>
        </div>
      )}

      <div className={`cbo-steady-foot${flowOverflowing && model ? ' has-flow' : ''}`}>
        {flowOverflowing && model && (
          <button
            type="button"
            className="cbo-flow-focus"
            data-testid="cbo-flow-focus-btn"
            onClick={handleFlowToggle}
          >
            <span>{atFlowSection ? '返回分工' : '下滑看收支'}</span>
            <Icon name={atFlowSection ? 'chevron-up' : 'chevron-down'} />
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
