import { lazy, Suspense, useEffect, useMemo, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { civByEn, type Core } from '../../../data';
import type { BlackForestChokeStatus } from '../../../domain/blackForestTrial';
import { BUILD_MAP_TIER_LABELS, clampStrategyAge, getSandboxEconomyMapModel, isSandboxFullPlanMapModel } from '../../../domain/buildMapEnv';
import { hasMapHerdChoice, resolveMapHerdPreset } from '../../../domain/mapHerdPresets';
import { evaluateBuildMineDepletion } from '../../../domain/buildMineDepletion';
import { AGE_SHORT_ZH } from '../../../domain/ratings';
import { findTimelineSeriesSampleAt } from '../../../domain/buildSim';
import { extractSandboxSnapshotAt, netEcoSurplusOf, symmetricRound, total4Stock, type SandboxSnapshotLookup, type SandboxTimeSnapshot } from '../../../domain/sandboxSnapshot';
import type { CustomBuildOverrides as Overrides, CustomBuildPlanResult, StartOverrideField } from '../../../domain/customBuildPlanner';
import { Icon } from '../../../shared/ui/Icon';
import { useShareLink } from '../../../shared/ui/useShareLink';
import { BuildMineDepletionCard } from '../BuildMineDepletionCard';
import { HarassmentReceiptStrip } from '../HarassmentReceiptStrip';
import { TimelineChart } from '../TimelineChart';
import { TimelineSteps } from '../TimelineSteps';
import { buildView, mmss, rangeText, rowTime, summaryText } from '../timelineModel';
import { countDraftOverrides, customBuildShareUrl, hasCustomOverrides, type CustomBuildDraft } from './customBuildCodec';
import { previewSteadyState, targetAgeTiming, type BaselineRecommendations, type PlannerContext } from './plannerAdapter';
import { formatClockSec } from './sandboxHorizonCodec';
import { resolveSandboxStartState } from './sandboxStartState';
import { BlackForestTrialPanel } from './BlackForestTrialPanel';
import { CustomBuildOverrides } from './CustomBuildOverrides';
import { ZeroTcNoLegalActionCard } from './OpeningLedgerSection';
import { ResultAdvancedNodes } from './ResultAdvancedNodes';
import { SandboxDuelExportModal } from './SandboxDuelExportModal';
import { SandboxDuelLaunchButton } from './SandboxDuelLaunchButton';
import { buildSandboxReturnMapHref, formatOriginBannerZh } from './sandboxMapCodec';
import { useSandboxDuelModal } from './useSandboxDuelModal';

const LazySandboxMapStrategySlot = lazy(() => import('../strategy/SandboxMapStrategySlot'));
const RES4 = ['food', 'wood', 'gold', 'stone'] as const;
const RES_SHORT = { food: '食', wood: '木', gold: '金', stone: '石' } as const;
const AGE_SHORT: Record<2 | 3 | 4, string> = { 2: '封建', 3: '城堡', 4: '帝王' };
const fmt = (t: number | null) => (t === null ? '不适用' : `约 ${mmss(t)}`);
const fmtInt = (n: number) => symmetricRound(n).toLocaleString('en-US');

/** 自由推演实算结果区：2 按钮精简页头与手机底栏、延展快照、默认折叠标量微调与三大硬红线锚点（issue 2004 / issue 2014）。 */
export function CustomBuildResult({
  draft,
  result,
  baseline,
  recommendations,
  trialKind = null,
  blackForestChoke = null,
  shareQuery,
  core,
  ctx,
  snapshotLookup,
  hasInvalidHorizon = false,
  hasOpeningBlocked = false,
  suppressAlert = false,
  isDirty = false, isSolving = false, solverError = false, previewOk = true,
  onGenerate,
  onAdjustStartField,
  onRecoverStandard,
  renderSnapshotActions,
  updateOverrides,
  resetOverrides,
  setStep,
  onEdit,
  summaryTotalVillagers = null,
  summaryTargetAge,
  onOpenSummary,
  onAddGoldRelocate,
  onRevealHarassment,
}: {
  draft: CustomBuildDraft;
  result: CustomBuildPlanResult;
  baseline: CustomBuildPlanResult;
  recommendations: BaselineRecommendations;
  trialKind?: 'bf_1v1' | null;
  blackForestChoke?: BlackForestChokeStatus | null;
  shareQuery: string;
  core: Core;
  ctx: PlannerContext;
  snapshotLookup?: SandboxSnapshotLookup;
  hasInvalidHorizon?: boolean; hasOpeningBlocked?: boolean; suppressAlert?: boolean;
  isDirty?: boolean; isSolving?: boolean; solverError?: boolean; previewOk?: boolean;
  onGenerate?: () => void;
  onAdjustStartField?: (field: StartOverrideField) => void;
  onRecoverStandard?: (triggerEl: HTMLElement | null) => void;
  renderSnapshotActions?: (ctx: { atSec: number; snapshot: SandboxTimeSnapshot }) => ReactNode;
  updateOverrides: (patch: Partial<Overrides>, message?: string) => void;
  resetOverrides: () => void;
  setStep: (step: number | null) => void;
  onEdit: () => void;
  summaryTotalVillagers?: number | null;
  summaryTargetAge?: 2 | 3 | 4;
  onOpenSummary?: () => void;
  onAddGoldRelocate?: () => void;
  onRevealHarassment?: () => void;
}) {
  const timeline = result.timeline ?? null;
  const order = result.order ?? result.bestAttempt?.order ?? null;
  const unitNames = useMemo(() => Object.fromEntries(core.units.map((u) => [String(u.id), u.zh])), [core]);
  const v = useMemo(() => (timeline ? buildView(timeline, (id) => unitNames[id] ?? id) : null), [timeline, unitNames]);
  const [showAssume, setShowAssume] = useState(false);
  const duel = useSandboxDuelModal();
  const previewInvalid = hasInvalidHorizon || hasOpeningBlocked || !previewOk;
  const blocked = result.status !== 'feasible' || previewInvalid || isDirty || isSolving || solverError;
  const canRegenerate = !isSolving && !previewInvalid && Boolean(onGenerate);
  const wasInfeasible = result.status !== 'feasible';
  const resultOpening = useMemo(
    () => resolveSandboxStartState(draft.civ, draft.mapId, core, ctx.trees, draft.opening).resolved,
    [draft.civ, draft.mapId, draft.opening, core, ctx.trees],
  );
  const startScouts = result.milestones?.startingMilitary ?? resultOpening.scouts;
  const resultHeadingText = `${civByEn(draft.civ)?.zh ?? '通用文明'} · ${AGE_SHORT[draft.targetAge]} · ${resultOpening.displayTitleZh}`;
  const staleTitle = wasInfeasible ? '上方条件已变更，下方旧方案未通过可行性门槛' : '条件已变更，旧结果已过期。';
  const staleBody = hasInvalidHorizon
    ? '观察终点有误。请修正分钟数后重新生成。导出与微调已暂停。'
    : !previewOk
      ? '当前上方配置存在冲突，请先修正目标配置后再重新生成；导出与微调已暂停。'
      : wasInfeasible
        ? '已暂停导出与结果内恢复操作，点击重新生成以验证修改后的条件是否可行。'
        : '刷新会还原链接中的方案。';
  const mobileStaleMessage = hasInvalidHorizon
    ? '观察终点有误，修正后可重算'
    : !previewOk
      ? '上方配置有冲突，修正后可重算'
      : '旧结果已过期';
  const isBfTrial = trialKind === 'bf_1v1';
  const share = useShareLink({
    stateKey: shareQuery,
    maxLength: 1000,
    successMessage: isBfTrial ? '已复制黑森林 1v1 单局样本试算。' : '已复制方案链接。',
    failureMessage: isBfTrial
      ? '未能自动复制。黑森林 1v1 单局样本试算。已选中完整链接，请手动复制。'
      : '未能自动复制。已选中完整链接，请手动复制。',
  });
  const shareReset = share.reset;
  const duelOpen = duel.open;
  const duelClose = duel.close;
  useEffect(() => {
    if (!blocked) return;
    shareReset();
    if (duelOpen) duelClose(false);
  }, [blocked, shareReset, duelOpen, duelClose]);
  useEffect(() => {
    if (!share.copied) return;
    const timer = setTimeout(share.reset, 2000);
    return () => clearTimeout(timer);
  }, [share.copied, share.reset]);
  const copy = () => {
    if (!blocked) void share.copy(customBuildShareUrl(shareQuery, document.baseURI));
  };

  const goal = result.goal as { targetAge: 2 | 3 | 4; civ: string };
  const targetZh = AGE_SHORT_ZH[goal.targetAge]!;
  const summaryTargetZh = AGE_SHORT_ZH[summaryTargetAge ?? goal.targetAge]!;
  const timing = targetAgeTiming(result);
  const ageView = v?.ages.find((x) => x.age === (goal.targetAge === 2 ? 'feudal' : goal.targetAge === 3 ? 'castle' : 'imperial'));
  const milestone = result.milestones;
  const normalizedGoal = 'requiredBuildings' in result.goal ? result.goal : null;
  const requiredBuildingIds = new Set((normalizedGoal?.requiredBuildings ?? []).map((row) => row.buildingId));
  const targetBuildingEvents = (result.trace?.buildingEvents ?? []).filter((event) => requiredBuildingIds.has(event.building));
  const lastBuildingDoneAt = targetBuildingEvents.length ? Math.max(...targetBuildingEvents.map((event) => event.doneAt)) : null;
  const completionEvents = lastBuildingDoneAt === null ? [] : targetBuildingEvents.filter((event) => Math.abs(event.doneAt - lastBuildingDoneAt) < 0.05);
  const builders = completionEvents.reduce((sum, event) => sum + event.builders, 0);
  const buildSeconds = completionEvents.length ? Math.round(Math.max(...completionEvents.map((event) => event.doneAt - event.startedAt))) : 0;
  const targetProductionKeys = new Set((result.goal.steadyProduction ?? []).filter((line) => line.unitId !== 83).map((line) => `${line.unitId}@${line.buildingId}`));
  const completedBatches = (timeline?.customTrace?.productionBatches ?? []).filter(
    (batch) => batch.doneAt !== null && batch.unitId !== 83 && targetProductionKeys.has(`${batch.unitId}@${batch.buildingId}`),
  );
  const firstOutputAt = completedBatches.length ? Math.min(...completedBatches.map((batch) => batch.doneAt ?? Number.POSITIVE_INFINITY)) : null;
  const firstOutputBatches = firstOutputAt === null ? [] : completedBatches.filter((batch) => Math.abs((batch.doneAt ?? 0) - firstOutputAt) < 0.05);
  const firstOutputUnitZh = [...new Set(firstOutputBatches.map((batch) => core.unitById[batch.unitId]?.zh ?? '单位'))].join('、');
  const hasNonVillagerProduction = Boolean(result.goal.steadyProduction?.some((line) => line.unitId !== 83));
  const firstOutputText = firstOutputAt !== null
    ? `首批${firstOutputUnitZh}`
    : hasNonVillagerProduction
      ? '首批尚未完成'
      : '只产村民，无首兵';
  const targetSample = timing.at !== null && timeline?.timelineSeries ? findTimelineSeriesSampleAt(timeline.timelineSeries.samples, timing.at) : null;
  const targetPreview = useMemo(() => previewSteadyState(ctx, draft), [ctx, draft]);
  const targetSteady = targetPreview.mode === 'plan' && targetPreview.ok ? targetPreview.steady : null;
  const sumT = v ? summaryText(v.top, targetZh) : { main: '没有卡点', sub: '' };
  const civ = civByEn(goal.civ);
  const bonusCount = timeline?.bonusVillagerEvents?.reduce((s, x) => s + x.count, 0) ?? 0;
  const walkLabel = draft.dist === 2 ? '近 2 格' : draft.dist === 4 ? '中 4 格' : draft.dist === 7 ? '远 7 格' : `${draft.dist} 格`;
  const houseLabel = timeline?.noHouses || goal.civ === 'Huns' ? '匈奴不需要' : draft.house ? '开' : '关';
  const overrideCount = countDraftOverrides(draft.overrides);
  const mapModel = getSandboxEconomyMapModel(draft.mapId);
  const isFullPlanMap = isSandboxFullPlanMapModel(mapModel);
  const herdPreset = mapModel && hasMapHerdChoice(mapModel) ? resolveMapHerdPreset(mapModel, draft.herd) : null;
  const originBanner = formatOriginBannerZh(draft.mapOrigin ?? null, draft.mapId);
  const originHref = draft.mapOrigin ? buildSandboxReturnMapHref({ origin: draft.mapOrigin, mapId: draft.mapId }) : null;

  const mineReport = useMemo(() => {
    if (!mapModel || !timeline?.mineralExtraction) return null;
    return evaluateBuildMineDepletion({
      mapId: mapModel.mapId, mapName: mapModel.name, extraction: timeline.mineralExtraction, allowExtrapolation: true,
      observationEndAt: result.trace?.observationEndAt ?? timeline.steps.at(-1)?.doneAt ?? 0,
      landingMiners: result.milestones?.landingVillagers ?? result.steadyState?.landingVillagers,
      grossDrainPerVilPerMin: result.steadyState?.mineGrossDrainPerVilPerMin,
    });
  }, [mapModel, timeline, result]);
  const depletedSteps = useMemo(() => {
    if (!mineReport) return undefined;
    const goldStep = mineReport.gold.status === 'depleted' ? mineReport.gold.depletedStep : null;
    const stoneStep = mineReport.stone.status === 'depleted' ? mineReport.stone.depletedStep : null;
    return goldStep !== null || stoneStep !== null
      ? { goldStep, stoneStep, isOpenMap: mapModel?.topology.enclosedKind === 'open', enclosedKind: mapModel?.topology.enclosedKind }
      : undefined;
  }, [mineReport, mapModel]);
  const buildingCostSummary = useMemo(() => {
    const totals = { food: 0, wood: 0, gold: 0, stone: 0 };
    for (const row of draft.buildings) {
      const c = core.buildingById[row.buildingId]?.cost;
      if (!c) continue;
      totals.food += (c.Food ?? 0) * row.count;
      totals.wood += (c.Wood ?? 0) * row.count;
      totals.gold += (c.Gold ?? 0) * row.count;
      totals.stone += (c.Stone ?? 0) * row.count;
    }
    return RES4.filter((r) => totals[r] > 0).map((r) => `${totals[r]}${RES_SHORT[r]}`).join(' ');
  }, [draft.buildings, core]);

  const jump = (index: number) => {
    setStep(index);
    requestAnimationFrame(() => {
      const el = document.querySelector<HTMLElement>(`[data-step="${index}"] .tl-step`);
      el?.scrollIntoView({ block: 'center' });
      el?.focus({ preventScroll: true });
    });
  };
  const roam = (event: ReactKeyboardEvent<HTMLButtonElement>, index: number, chart = false) => {
    if (!order) return;
    if (event.key === 'Escape') { event.preventDefault(); setStep(null); return; }
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    const next = Math.max(0, Math.min(order.steps.length - 1, index + (event.key === 'ArrowRight' ? 1 : -1)));
    document.querySelector<HTMLButtonElement>(chart ? `[data-node="${next}"]` : `[data-step="${next}"] .tl-step`)?.focus();
  };
  const nodeLabel = (i: number) => [String(i + 1), timeline?.steps[i] ? `约 ${mmss(rowTime(timeline.steps[i]!))}` : '', order?.steps[i]?.note ?? ''].filter(Boolean).join(' ');
  const horizonEndSnap = useMemo(
    () => (timeline?.macroTrace ? extractSandboxSnapshotAt(timeline, timeline.macroTrace.horizonSec, { lookup: snapshotLookup, civ: goal.civ }) : null),
    [timeline, snapshotLookup, goal.civ],
  );
  const shareDescribed = blocked ? 'cbo-share-disabled-note' : undefined;

  return (
    <section className={`cbo-result${isDirty ? ' is-stale' : ''}`} aria-labelledby="cbo-result-heading">
      <header className="cbo-result-head ds-row-wrap">
        <div>
          <h3 id="cbo-result-heading" tabIndex={-1}>{resultHeadingText}</h3>
          <p className="note">
            {mapModel && (
              <>
                {mapModel.name} <span className="num nw">1v1</span> · {isBfTrial ? '单局中位 · 非排位 · 探索视野（对局 526233032）· 两个方向只算一局' : BUILD_MAP_TIER_LABELS[draft.tier]} ·{' '}
                {herdPreset && (
                  <>
                    <span className="num nw">{herdPreset.shortLabelZh}</span> ·{' '}
                  </>
                )}
              </>
            )}
            目标 {targetZh}时代 · 数据 <span className="num nw">DE {__DATA_SOURCES__.patch.build}</span> · 走距 <span className="num nw">{walkLabel}</span> · <span className="num nw">{draft.deer} 鹿</span> · 自动造房 {houseLabel}
          </p>
        </div>
        <span className="cbo-basis-badge ds-field-label" data-testid="cbo-calc-basis">
          {isBfTrial ? '黑森林 1v1 · 单局样本试算' : overrideCount > 0 ? `自由推演 · 含手动微调（${overrideCount} 项）` : '自由推演 · 引擎求解'}
        </span>
        {solverError ? (
          <span className="cbo-status is-bad">生成失败</span>
        ) : isDirty ? (
          <>
            <span className="cbo-status is-stale" data-testid="cbo-stale-badge">
              <Icon name="clock" /> 方案已过期
            </span>
            {wasInfeasible && (
              <span className="cbo-status is-stale-prev" data-testid="cbo-stale-prev-status">
                原未通过门槛
              </span>
            )}
          </>
        ) : (
          <span className={`cbo-status ${result.status === 'feasible' ? 'is-good' : 'is-bad'}`}>
            {result.status === 'feasible'
              ? isBfTrial
                ? '单局样本下的开局估算'
                : '实算可行'
              : result.status === 'no_legal_action'
                ? '没有可行的第一步'
                : '未通过可行性门槛'}
          </span>
        )}
        <div className="cbo-actions">
          <button type="button" className="cbo-edit" onClick={onEdit}>
            <Icon name="filter" /> 修改配置
          </button>
          <button type="button" className="cbo-copy" disabled={blocked} aria-describedby={shareDescribed} onClick={copy}>
            <Icon name={share.copied ? 'check' : 'copy'} /> {share.copied ? '已复制' : isBfTrial ? '复制试算链接' : '复制链接'}
          </button>
          {!isBfTrial && (
            <SandboxDuelLaunchButton
              testId="cbo-steady-duel-btn"
              variant="action"
              label="送入单位 PK"
              disabled={blocked || !timeline}
              ariaDescribedBy={shareDescribed}
              onOpen={(el) => duel.openAt(el, horizonEndSnap?.atSec)}
            />
          )}
        </div>
      </header>
      {originBanner && (
        <div className="sbx-origin-bar" data-testid="cbo-result-origin-banner">
          <Icon name="git-branch" />
          <span>{originBanner}</span>
          {originHref && (
            <Link className="bo-map-model-link nw" to={originHref}>
              返回原资料
              <Icon name="arrow-right" />
            </Link>
          )}
        </div>
      )}

      {isDirty && (
        <div className="cbo-stale-banner" role="status" data-testid="cbo-stale-banner">
          <Icon name="clock" />
          <div className="cbo-stale-banner-content">
            <strong>{staleTitle}</strong>
            <p id="cbo-share-disabled-note">{staleBody}</p>
          </div>
          <button
            type="button"
            className="cbo-stale-regenerate"
            data-testid="cbo-stale-regenerate"
            disabled={!canRegenerate}
            aria-describedby={!canRegenerate ? 'cbo-share-disabled-note' : undefined}
            onClick={onGenerate}
          >
            <Icon name="refresh-cw" /> {isSolving ? '正在实算…' : '重新生成方案'}
          </button>
        </div>
      )}
      {!isDirty && blocked && (
        <p id="cbo-share-disabled-note" className="note">
          {isSolving
            ? isBfTrial
              ? '正在按当前配置实算，完成前暂停复制链接。'
              : '正在按当前配置实算，完成前暂停复制链接与单位 PK。'
            : solverError
              ? isBfTrial
                ? '试算失败，重试成功前暂停复制链接。'
                : '方案生成失败，重试成功前暂停复制链接与单位 PK。'
              : hasInvalidHorizon
                ? '推演观察终点参数有误，修正后可复制分享链接。'
                : '当前方案阻断不可行，修正约束后可复制分享链接。'}
        </p>
      )}
      {!isDirty && !blocked && share.status && <p {...share.statusProps} className="cbo-share-status">{share.status}</p>}
      {!isDirty && !blocked && share.manualLink && <textarea aria-label="手动复制开局链接" readOnly value={share.manualLink} onFocus={(e) => e.currentTarget.select()} />}

      <div className={`cbo-result-body${isDirty ? ' is-stale' : ''}`} data-testid="cbo-result-body">
        {isDirty && <p className="cbo-stale-body-note">旧方案快照（仅供参考，仍可滚动查阅曲线与步骤）</p>}
        {result.civSupport && !result.civSupport.supported && (
        <div className="cbo-banner is-warn ds-row" role="status">
          <Icon name="triangle-alert" />
          <span>{`${civ?.zh ?? goal.civ}部分经济机制未计入模拟（按通用经济估算）。未计入：${result.civSupport.reasons.join('；')}。仍成立：${result.civSupport.stillValidNotes.join('；')}`}</span>
        </div>
      )}
      {result.status === 'no_legal_action' && result.noLegalAction ? (
        <ZeroTcNoLegalActionCard
          diagnosis={result.noLegalAction}
          suppressAlert={suppressAlert}
          onAdjustField={(field) => onAdjustStartField?.(field)}
          onRecoverStandard={(el) => onRecoverStandard?.(el)}
        />
      ) : result.status !== 'feasible' ? (
        <div className="cbo-banner is-alert ds-row" role={suppressAlert ? 'status' : 'alert'}>
          <Icon name="circle-alert" />
          <div>
            <strong>{result.status === 'invalid_goal' ? '当前目标配置存在冲突，无法求解' : `当前约束下无法生成可行开局（已尝试 ${result.iterations} 轮收敛）`}</strong>
            <p>用户微调锁定的参数不会被静默覆盖；请放宽约束或恢复引擎推荐值。</p>
            <ul>
              {(result.errors.length ? result.errors.map((x) => x.messageZh) : result.blockers.map((x) => `${x.reasonZh} ${x.suggestionZh}`)).slice(0, 5).map((x) => <li key={x}>{x}</li>)}
            </ul>
            <div className="cbo-banner-actions ds-wrap">
              <button type="button" onClick={onEdit}>返回修改目标</button>
              {hasCustomOverrides(draft.overrides) && (
                <button type="button" disabled={isDirty} aria-describedby={isDirty ? 'cbo-share-disabled-note' : undefined} onClick={resetOverrides}>
                  恢复引擎推荐值
                </button>
              )}
            </div>
          </div>
        </div>
      ) : null}

      {v && timeline && order && (
        <>
          {result.status !== 'feasible' && <p className="cbo-best-attempt">未通过可行性门槛（仅供排查卡点）</p>}
          <div className="cbo-summary-grid ds-grid-2-sm">
            <section>
              <h4>到达{targetZh}</h4>
              <strong className="num nw">{result.status === 'feasible' ? fmt(timing.at) : '未通过门槛'}</strong>
              {result.status === 'feasible' && ageView && rangeText(ageView.reachAt, ageView.errSec) && <span>误差带 <span className="num nw">{rangeText(ageView.reachAt, ageView.errSec)}</span></span>}
              <span>点击升级 <span className="num nw">{result.status === 'feasible' ? fmt(timing.click) : '不适用'}</span> · <span className="num nw">{timing.clickPop?.villagers ?? '?'} 村民</span></span>
              <span>
                点击时总人口 <span className="num nw">{timing.clickPop?.totalPop ?? '?'}</span>
                {timing.clickPop && timing.clickPop.military > startScouts ? (
                  startScouts > 0 ? <>（含 <span className="num nw">{timing.clickPop.military} 军事</span>，含 <span className="num nw">{startScouts} 侦察</span>）</> : <>（含 <span className="num nw">{timing.clickPop.military} 军事</span>）</>
                ) : startScouts > 0 ? (
                  <>（含 <span className="num nw">{startScouts} 侦察</span>）</>
                ) : null}
              </span>
            </section>
            <section>
              <h4>建筑与生产</h4>
              <span>最早开工{buildingCostSummary ? `（${buildingCostSummary}）` : ''} <span className="num nw">{fmt(milestone?.milestonesStartedAt ?? null)}</span></span>
              <span>{builders ? <><span className="num nw">{builders} 民</span>施工，最后完工（<span className="num nw">{buildSeconds} 秒</span>） <span className="num nw">{fmt(milestone?.milestonesCompletedAt ?? lastBuildingDoneAt)}</span></> : '施工竣工：不适用'}</span>
              <span>{firstOutputText}{firstOutputAt !== null && <> <span className="num nw">{fmt(firstOutputAt)}</span></>}</span>
              <span>连续 3 批验证 <span className={`cbo-status ${milestone?.steadyWindowVerified ? 'is-good' : 'is-bad'}`}>{milestone?.steadyWindowVerified === undefined ? '未取得' : milestone.steadyWindowVerified ? '通过' : '未通过'}</span></span>
            </section>
            <section>
              <h4>主要卡点与闲置</h4>
              {v.top ? <button type="button" className="tl-jump" onClick={() => jump(v.top!.step)}>{sumT.main}<small>{sumT.sub}</small></button> : <strong>没有卡点</strong>}
              <span>城镇中心总闲置 <span className="num nw">约 {mmss(v.tcIdleTotal)}</span></span>
              {bonusCount > 0 && <span>时代赠村 <span className="num nw">+{bonusCount} 村民</span></span>}
            </section>
            <section>
              <h4>分民核对 · 食/木/金/石</h4>
              <span>目标稳态 <span className="num nw">{targetSteady ? RES4.map((r) => targetSteady.landingVillagers[r]).join('/') : '不适用'}</span>{targetSteady && <> · 共 <span className="num nw">{targetSteady.requiredTotalVillagers} 人</span></>}</span>
              <span>到达时 <span className="num nw">{targetSample ? RES4.map((r) => targetSample.villagers[r]).join('/') : '不适用'}</span>{targetSample && <> · 共 <span className="num nw">{targetSample.aliveVillagers} 人</span></>}</span>
              <span>
                建造 <span className="num nw">{targetSample?.villagers.build ?? '?'}</span> · 受扰 <span className="num nw">{targetSample?.villagers.harassed ?? '?'}</span> · 闲置 <span className="num nw">{targetSample?.villagers.idle ?? '?'}</span>
              </span>
              <span>末步采集 <span className="num nw">{RES4.map((r) => result.steadyState?.landingVillagers[r] ?? 0).join('/')}</span></span>
              <span className={`cbo-status ${result.steadyState?.coversSteadySpend ? 'is-good' : 'is-bad'}`}>{result.steadyState?.coversSteadySpend ? '已接轨' : '存在缺口'}</span>
            </section>
          </div>

          {horizonEndSnap && timeline.macroTrace && (
            <section className="cbo-horizon-snap ds-card ds-grid" aria-labelledby="cbo-horizon-snap-title" data-testid="cbo-horizon-snap">
              <div className="cbo-horizon-snap-head ds-row-wrap">
                <h4 id="cbo-horizon-snap-title">
                  <Icon name="trending-up" />
                  <span>延展终点状态（<span className="num nw">约 {formatClockSec(horizonEndSnap.atSec)}</span>）</span>
                </h4>
                {(renderSnapshotActions || !isBfTrial) && (
                  <div className="sbx-slot-actions ds-row-wrap" data-slot="result-snapshot-actions">
                    {renderSnapshotActions ? renderSnapshotActions({ atSec: horizonEndSnap.atSec, snapshot: horizonEndSnap }) : (
                      <SandboxDuelLaunchButton testId="cbo-horizon-duel-btn" sec={horizonEndSnap.atSec} labelPrefix="将" labelSuffix="部队送入单位 PK" disabled={blocked} ariaDescribedBy={shareDescribed} onOpen={(el) => duel.openAt(el, horizonEndSnap.atSec)} />
                    )}
                  </div>
                )}
              </div>
              <dl className="cbo-horizon-snap-grid ds-grid-2-sm">
                <div className="cbo-horizon-snap-item ds-subcard">
                  <dt>村民与城镇中心</dt>
                  <dd><span className="num nw">{horizonEndSnap.villagers.alive} 民</span> · <span className="num nw">{horizonEndSnap.activeTcCount} TC</span></dd>
                  <dd className="cbo-horizon-snap-sub">食/木/金/石/建 <span className="num nw">{`${horizonEndSnap.villagers.byTask.food}/${horizonEndSnap.villagers.byTask.wood}/${horizonEndSnap.villagers.byTask.gold}/${horizonEndSnap.villagers.byTask.stone}/${horizonEndSnap.villagers.byTask.build}`}</span></dd>
                </div>
                <div className="cbo-horizon-snap-item ds-subcard">
                  <dt>累计总采集</dt>
                  <dd className="num nw">{fmtInt(total4Stock(horizonEndSnap.economy.cumulativeGathered))}</dd>
                  <dd className="cbo-horizon-snap-sub">当前可用库存 <span className="num nw">{fmtInt(total4Stock(horizonEndSnap.economy.stock))}</span></dd>
                </div>
                <div className="cbo-horizon-snap-item ds-subcard">
                  <dt>扣除经济投入后净余</dt>
                  <dd className="num nw">{fmtInt(netEcoSurplusOf(horizonEndSnap.economy))}</dd>
                  <dd className="cbo-horizon-snap-sub">经济投入 <span className="num nw">{fmtInt(total4Stock(horizonEndSnap.economy.spentEco))}</span> · 新田 <span className="num nw">{timeline.macroTrace.autoFarmsBuilt}</span> / 补房 <span className="num nw">{timeline.macroTrace.autoHousesBuilt}</span></dd>
                </div>
                <div className="cbo-horizon-snap-item ds-subcard">
                  <dt>已成军部队</dt>
                  <dd>
                    {horizonEndSnap.army.length > 0 ? horizonEndSnap.army.map((r, i) => (
                      <span key={r.unitId}>{i > 0 ? '、' : ''}{core.unitById[r.unitId]?.zh ?? `单位 ${r.unitId}`} <span className="num nw">×{r.count}</span></span>
                    )) : '无战斗成军'}
                  </dd>
                  <dd className="cbo-horizon-snap-sub">军事投入 <span className="num nw">{fmtInt(total4Stock(horizonEndSnap.economy.spentMilitary))}</span></dd>
                </div>
              </dl>
            </section>
          )}
          {isBfTrial && mapModel && blackForestChoke && (
            <BlackForestTrialPanel model={mapModel} choke={blackForestChoke} deerCount={draft.deer} civZh={civ?.zh ?? '通用文明'} />
          )}
          {mineReport && <BuildMineDepletionCard report={mineReport} tier={draft.tier} allowExtrapolation />}
          <ResultAdvancedNodes result={result} timeline={timeline} core={core} />
          {result.feasibilityNotes.length > 0 && <ol className="cbo-turning ds-grid-sm">{result.feasibilityNotes.slice(0, 3).map((x) => <li key={x}>{x}</li>)}</ol>}
          <CustomBuildOverrides draft={draft} result={result} baseline={baseline} recommendations={recommendations} disabled={isDirty} updateOverrides={updateOverrides} resetOverrides={resetOverrides} />
          {timeline.harassmentReport && <HarassmentReceiptStrip report={timeline.harassmentReport} replayedLockedBaseline={Boolean(result.replayedLockedBaseline)} />}
          <TimelineChart v={v} tl={timeline} selectedStep={draft.step} showAssume={showAssume} setShowAssume={setShowAssume} chartMode="custom" onSelectStep={jump} />
          <TimelineSteps
            bo={order} tl={timeline} v={v} q={{ bo: null, civ: draft.civ, dist: draft.dist, house: draft.house, step: draft.step, variant: null }}
            noHouses={timeline.noHouses} noNeedZh="匈奴不需要" hint={null} hideHint={() => undefined} nodeLabel={nodeLabel} roam={roam} jump={jump}
            set={(key, value) => key === 'step' && setStep(value === null ? null : Number(value) - 1)} depletedSteps={depletedSteps}
            openingLedger={result.openingLedger ?? timeline.openingLedger ?? null}
          />
          {isFullPlanMap && mapModel && (
            <Suspense fallback={<div className="sbx-ms-skeleton" role="status" aria-label="正在加载地图策略摘要" />}>
              <LazySandboxMapStrategySlot
                model={mapModel}
                core={core}
                trees={ctx.trees}
                civ={goal.civ}
                tier={draft.tier}
                herd={draft.herd}
                planTargetAge={clampStrategyAge(draft.targetAge)}
                startingScoutCount={startScouts}
                suppressAlert={suppressAlert || result.status !== 'feasible'}
                hasInvalidHarassment={false}
                harassmentEvents={draft.harassmentEvents}
                onAddGoldRelocate={onAddGoldRelocate}
                onRevealHarassment={onRevealHarassment}
              />
            </Suspense>
          )}
          <p className="cbo-provenance ds-muted-xs">
            目标导向求解引擎实时推算 · 数据版本 <span className="num nw">DE {__DATA_SOURCES__.patch.build}</span>。同一构建与同一数据版本下，分享链接可完整重现当前配置与实算时间线；跨补丁不承诺秒数一致。
          </p>
        </>
      )}
      </div>
      <div className={`cbo-mobile-actions${isDirty ? ' is-stale' : ''}${previewInvalid ? ' is-invalid' : ''}${solverError ? ' is-error' : ''}${!isBfTrial && duel.open ? ' is-popup-open' : ''}`} data-testid={isDirty ? 'cbo-mobile-stale-bar' : undefined}>
        {previewInvalid ? (
          <>
            <button type="button" className="cbo-mobile-secondary" data-testid="cbo-mobile-fix" onClick={onEdit}>
              {hasInvalidHorizon ? '观察终点有误' : '待修正'}<small>去修正</small>
            </button>
            <span id="cbo-mobile-stale-msg" className="sr-only">{hasInvalidHorizon ? '观察终点有误，修正后可重算' : '上方配置有冲突，修正后可重算'}</span>
            <button type="button" className="cbo-mobile-primary" data-testid="cbo-mobile-regenerate" disabled aria-describedby="cbo-mobile-stale-msg" onClick={onGenerate}>
              <Icon name="refresh-cw" /> 重新生成方案
            </button>
          </>
        ) : solverError ? (
          <>
            <button type="button" className="cbo-mobile-secondary" onClick={onEdit}>
              方案生成失败<small>返回修改</small>
            </button>
            <button type="button" className="cbo-mobile-primary" disabled={!canRegenerate} onClick={onGenerate}>
              <Icon name="refresh-cw" /> {isSolving ? '正在实算…' : '重试生成'}
            </button>
          </>
        ) : isDirty ? (
          <>
            <span className="cbo-mobile-stale-copy">
              <Icon name="clock" />
              <span>
                <span id="cbo-mobile-stale-msg">{mobileStaleMessage}</span>
                {onOpenSummary && (
                  <button type="button" className="cbo-mobile-summary-inline num nw" onClick={onOpenSummary}>
                    {summaryTargetZh} · {summaryTotalVillagers ?? '—'} 人 · 摘要
                  </button>
                )}
              </span>
            </span>
            <button
              type="button"
              className="cbo-mobile-primary"
              data-testid="cbo-mobile-regenerate"
              disabled={!canRegenerate}
              aria-describedby={!canRegenerate ? 'cbo-mobile-stale-msg' : undefined}
              onClick={onGenerate}
            >
              <Icon name="refresh-cw" /> {isSolving ? '正在实算…' : '重新生成方案'}
            </button>
          </>
        ) : result.status !== 'feasible' ? (
          <>
            <button type="button" className="cbo-mobile-secondary" onClick={onEdit}>
              未生成可行方案<small>返回修改</small>
            </button>
            <button type="button" className="cbo-mobile-primary" disabled={!canRegenerate} onClick={onGenerate}>
              <Icon name="refresh-cw" /> 重新生成方案
            </button>
          </>
        ) : isBfTrial ? (
          <>
            <button type="button" className="cbo-mobile-secondary" onClick={onEdit}>
              修改配置<small>返回黑森林试算</small>
            </button>
            <button type="button" className="cbo-mobile-primary" disabled={blocked} aria-describedby={shareDescribed} onClick={copy}>
              <Icon name={share.copied ? 'check' : 'copy'} /> {share.copied ? '已复制' : '复制试算链接'}
            </button>
          </>
        ) : (
          <>
            <button type="button" disabled={blocked} aria-describedby={shareDescribed} onClick={copy}><Icon name="copy" /> 复制链接</button>
            <button type="button" className="cbo-mobile-primary" disabled={blocked || !timeline} aria-describedby={shareDescribed} onClick={(e) => duel.openAt(e.currentTarget, horizonEndSnap?.atSec)}><Icon name="swords" /> 送入 PK</button>
          </>
        )}
      </div>
      {!isBfTrial && !isDirty && duel.open && timeline && (
        <SandboxDuelExportModal {...duel.modalProps} core={core} trees={ctx.trees} lookup={snapshotLookup ?? {}} timelineA={timeline} civA={goal.civ} labelA={resultHeadingText} />
      )}
    </section>
  );
}
