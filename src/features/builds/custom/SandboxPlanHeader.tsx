/** 沙盘方案页头：浅色单卡、四格核心 KPI、唯一主卡点入口与默认折叠的方案核对详情。 */
import { useEffect, useRef, useState } from 'react';
import type { Core } from '../../../data';
import { BUILD_MAP_TIER_LABELS } from '../../../domain/buildMapEnv';
import {
  formatBfStatsLineZh,
  formatBfTierLabelZh,
  formatMapSampleSourceZh,
  formatRevealBreakdownZh,
  resolveMapCalibrationSummary,
} from '../../../domain/mapCalibrationSummary';
import type { DistanceTier } from '../../../domain/mapModelTypes';
import { radioKeyboard } from '../../../shared/ui/radioKeyboard';
import type { BuildTimeline, TimelineSeriesSample } from '../../../domain/buildSim';
import { findTimelineSeriesSampleAt, isTimelineCombatUnit } from '../../../domain/buildSimTimelineSeries';
import type { CustomBuildPlanResult, SteadyStateSummary } from '../../../domain/customBuildPlanner';
import type { MapPhysicalModel } from '../../../domain/mapModel';
import { formatSandboxClock } from '../../../domain/sandboxDuelCore';
import { khitanSandboxSummaryNote } from '../../../domain/khitanPasture';
import type { SandboxMilestoneItem } from '../../../domain/sandboxReadingModel';
import { Icon } from '../../../shared/ui/Icon';
import { mmss, rangeText, RES_ZH, summaryParts, type Bottleneck, type TimelineView } from '../timelineModel';
import type { CustomBuildDraft } from './customBuildCodec';
import type { targetAgeTiming } from './plannerAdapter';
import { SandboxDuelLaunchButton } from './SandboxDuelLaunchButton';
import { resolveEndPopBreakdown } from './sandboxEndPopBreakdown';
import { SandboxPlanKpiGrid } from './SandboxPlanKpiGrid';
import { RES4, SandboxOriginBanner } from './sandboxUiParts';

const fmtApprox = (t: number | null) => (t === null ? '不适用' : `约 ${mmss(t)}`);
const sameKindKey = (b: Pick<Bottleneck, 'type' | 'resource' | 'busy'>) => `${b.type}|${b.resource ?? ''}|${b.busy ?? ''}`;

function describeTopWait(top: Bottleneck, targetZh: string, isMultiStep: boolean) {
  if (top.type === 'timeout') {
    const startText = `超时起点约 ${mmss(top.from)} 起`;
    return { cause: `60 分钟内到不了${targetZh}`, shortRange: startText, detailRange: startText };
  }
  if (top.type === 'pop_block') {
    const startText = `等待起点约 ${mmss(top.from)} 起`;
    return { cause: '卡人口', shortRange: startText, detailRange: startText };
  }
  const cause = top.type === 'resource_short' ? (top.resource ? `等${RES_ZH[top.resource]}用时最多` : '等资源用时最多') : summaryParts(top, targetZh).reason;
  const durText = mmss(top.total ?? top.sec);
  return { cause, shortRange: `全程累计约 ${durText}`, detailRange: `${isMultiStep ? '全程多步累计约' : '全程累计约'} ${durText}` };
}

export interface SandboxPlanHeaderProps {
  readonly resultGeneration: number;
  readonly targetReachedInWindow: boolean;
  readonly draft: CustomBuildDraft;
  readonly result: CustomBuildPlanResult;
  readonly timeline: BuildTimeline | null;
  readonly v: TimelineView | null;
  readonly core: Core;
  readonly resultHeadingText: string;
  readonly targetZh: string;
  readonly walkLabel: string;
  readonly houseLabel: string;
  readonly overrideCount: number;
  readonly mapModel: MapPhysicalModel | null;
  readonly herdShortLabelZh: string | null;
  readonly isBfTrial: boolean;
  readonly isDefaultPreview?: boolean;
  readonly requestedTier?: DistanceTier;
  readonly onSelectResultTier?: (tier: DistanceTier) => void;
  readonly isSolving?: boolean;
  readonly solverError: boolean;
  readonly isDirty: boolean;
  readonly wasInfeasible: boolean;
  readonly blocked: boolean;
  readonly shareCopied: boolean;
  readonly shareDescribed: string | undefined;
  readonly shareStatus: string;
  readonly shareStatusProps: Record<string, unknown>;
  readonly shareManualLink: string | null;
  readonly textCopied: boolean;
  readonly textStatus: string;
  readonly textStatusProps: Record<string, unknown>;
  readonly textManual: string | null;
  readonly originBanner: string | null;
  readonly originHref: string | null;
  readonly milestones: readonly SandboxMilestoneItem[];
  readonly activeSec: number;
  readonly timing: ReturnType<typeof targetAgeTiming>;
  readonly startScouts: number;
  readonly targetSample: TimelineSeriesSample | null;
  readonly targetSteady: SteadyStateSummary | null;
  readonly buildingCostSummary: string;
  readonly onEdit: () => void;
  readonly onCopy: () => void;
  readonly onCopyText: () => void;
  readonly onCloseTextManual: () => void;
  readonly onOpenDuelCurrent: (triggerEl: HTMLElement | null) => void;
  readonly onSeekMilestone: (item: SandboxMilestoneItem) => void;
  readonly onJumpBottleneck: (stepIndex: number) => void;
}

function ManualOpeningText({ value, onClose }: { readonly value: string; readonly onClose: () => void }) {
  const ref = useRef<HTMLTextAreaElement | null>(null);
  useEffect(() => {
    ref.current?.focus({ preventScroll: true });
    ref.current?.select();
  }, [value]);
  return (
    <div className="sbx-opening-manual-wrap" data-testid="sbx-opening-manual-wrap">
      <textarea
        ref={ref}
        className="sbx-opening-manual"
        aria-label="手动复制开局清单"
        readOnly
        value={value}
        onFocus={(e) => e.currentTarget.select()}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault();
            onClose();
          }
        }}
      />
      <button type="button" className="sbx-opening-manual-close" onClick={onClose}>
        收起清单
      </button>
    </div>
  );
}

function firstBatchSummary(
  batches: readonly { readonly unitId: number; readonly buildingId: number; readonly doneAt: number | null }[],
  keys: ReadonlySet<string>,
  core: Core,
) {
  const completed = batches.filter((b) => b.doneAt !== null && keys.has(`${b.unitId}@${b.buildingId}`));
  const at = completed.length ? Math.min(...completed.map((b) => b.doneAt ?? Number.POSITIVE_INFINITY)) : null;
  const unitZh =
    at === null
      ? null
      : [...new Set(completed.filter((b) => Math.abs((b.doneAt ?? 0) - at) < 0.05).map((b) => core.unitById[b.unitId]?.zh ?? '单位'))].join('、');
  return { at, unitZh };
}

export function SandboxPlanHeader(props: SandboxPlanHeaderProps) {
  const {
    resultGeneration, targetReachedInWindow, draft, result, timeline, v, core, resultHeadingText, targetZh,
    walkLabel, houseLabel, overrideCount, mapModel, herdShortLabelZh, isBfTrial, isDefaultPreview = false,
    requestedTier, onSelectResultTier, isSolving = false, solverError, isDirty,
    wasInfeasible, blocked, shareCopied, shareDescribed, shareStatus, shareStatusProps, shareManualLink,
    textCopied, textStatus, textStatusProps, textManual, originBanner, originHref, milestones, activeSec,
    timing, startScouts, targetSample, targetSteady, buildingCostSummary,
    onEdit, onCopy, onCopyText, onCloseTextManual, onOpenDuelCurrent, onSeekMilestone, onJumpBottleneck,
  } = props;

  const goal = result.goal as { targetAge: 2 | 3 | 4; civ: string };
  const ageView = v?.ages.find((x) => x.age === (goal.targetAge === 2 ? 'feudal' : goal.targetAge === 3 ? 'castle' : 'imperial'));
  const feudalAgeView = v?.ages.find((x) => x.age === 'feudal');
  const milestone = result.milestones;
  const requiredIds = new Set(('requiredBuildings' in result.goal ? result.goal.requiredBuildings : []).map((row) => row.buildingId));
  const bldgEvents = (result.trace?.buildingEvents ?? []).filter((e) => requiredIds.has(e.building));
  const lastBldgAt = bldgEvents.length ? Math.max(...bldgEvents.map((e) => e.doneAt)) : null;
  const doneEvents = lastBldgAt === null ? [] : bldgEvents.filter((e) => Math.abs(e.doneAt - lastBldgAt) < 0.05);
  const builders = doneEvents.reduce((sum, e) => sum + e.builders, 0);
  const buildSeconds = doneEvents.length ? Math.round(Math.max(...doneEvents.map((e) => e.doneAt - e.startedAt))) : 0;

  const prodLines = result.goal.steadyProduction ?? [];
  const hasMilitaryLine = prodLines.some((line) => isTimelineCombatUnit(line.unitId));
  const auditKeys = new Set(prodLines.filter((l) => l.unitId !== 83).map((l) => `${l.unitId}@${l.buildingId}`));
  const combatKeys = new Set(prodLines.filter((l) => isTimelineCombatUnit(l.unitId)).map((l) => `${l.unitId}@${l.buildingId}`));
  const batches = timeline?.customTrace?.productionBatches ?? [];
  const firstOutput = firstBatchSummary(batches, auditKeys, core);
  const firstCombat = firstBatchSummary(batches, combatKeys, core);
  const firstOutputText = firstOutput.at !== null ? `首批${firstOutput.unitZh}` : auditKeys.size > 0 ? '首批尚未完成' : '只产村民，无首兵';

  const bonusCount = timeline?.bonusVillagerEvents?.reduce((s, x) => s + x.count, 0) ?? 0;
  const [summaryOpen, setSummaryOpen] = useState(false);
  const [summaryGen, setSummaryGen] = useState(resultGeneration);
  if (summaryGen !== resultGeneration) {
    setSummaryGen(resultGeneration);
    setSummaryOpen(false);
  }

  const effectiveEndSec = timeline?.timelineSeries?.endSec ?? timeline?.steps.at(-1)?.startAt ?? 0;
  const endSample = timeline?.timelineSeries ? findTimelineSeriesSampleAt(timeline.timelineSeries.samples, effectiveEndSec) : null;
  const clickSample = timeline?.timelineSeries && timing.click !== null ? findTimelineSeriesSampleAt(timeline.timelineSeries.samples, timing.click) : null;
  const endBreakdown = resolveEndPopBreakdown({ endSample, timeline, effectiveEndSec, isTimeout: v?.timeout });
  const lastUnitItem = milestones.find((item) => item.id === 'last_unit');
  const lastUnitAt = lastUnitItem?.atSec ?? null;
  const top = v?.top ?? null;
  const isMultiStepTop = Boolean(top && v && v.bottlenecks.filter((b) => sameKindKey(b) === sameKindKey(top)).length > 1);
  const waitCopy = top ? describeTopWait(top, targetZh, isMultiStepTop) : null;
  const isFeasible = result.status === 'feasible';
  const topPrefix = isDirty ? '旧方案' : !isFeasible ? '排查' : '主卡点';
  const copyTextBtnRef = useRef<HTMLButtonElement | null>(null);
  const closeTextManual = () => {
    onCloseTextManual();
    requestAnimationFrame(() => copyTextBtnRef.current?.focus({ preventScroll: true }));
  };

  const bfCal = isBfTrial && mapModel ? resolveMapCalibrationSummary(mapModel) : null;
  const bfSnapshotTierLabel = bfCal ? formatBfTierLabelZh(draft.tier, bfCal.canUseMultiSeedTiers) : BUILD_MAP_TIER_LABELS[draft.tier];
  const bfRequestedTier = requestedTier ?? draft.tier;
  const hasHeadFeedback = Boolean(shareStatus || shareManualLink || textStatus || textManual);
  const feasibleLabel = isBfTrial ? '林道开局估算' : '实算可行';
  const statusLabel = isFeasible ? feasibleLabel : result.status === 'no_legal_action' ? '没有可行的第一步' : '未通过可行性门槛 · 仅供排查';
  const statusNode = solverError ? (
    <span className="cbo-status is-bad">生成失败</span>
  ) : isDirty ? (
    <>
      <span className="cbo-status is-stale" data-testid="cbo-stale-badge">
        <Icon name="clock" /> 方案已过期 · 只读
      </span>
      {wasInfeasible && (
        <span className="cbo-status is-stale-prev" data-testid="cbo-stale-prev-status">
          原未通过门槛
        </span>
      )}
    </>
  ) : (
    <span className={`cbo-status ${isFeasible ? 'is-good' : 'is-bad'}`}>{statusLabel}</span>
  );

  const reachRange = isFeasible && ageView ? rangeText(ageView.reachAt, ageView.errSec) : null;
  const nonGatherReach = targetSample
    ? [
        targetSample.villagers.build > 0 ? `施工 ${targetSample.villagers.build} 人` : null,
        targetSample.villagers.harassed > 0 ? `受扰 ${targetSample.villagers.harassed} 人` : null,
        targetSample.villagers.idle > 0 ? `闲置 ${targetSample.villagers.idle} 人` : null,
      ].filter((x): x is string => Boolean(x))
    : [];
  const nonGatherEnd = endBreakdown
    ? [
        endBreakdown.build > 0 ? `施工 ${endBreakdown.build} 人` : null,
        endBreakdown.harassed > 0 ? `受扰 ${endBreakdown.harassed} 人` : null,
        ...(endBreakdown.splitVerified
          ? [
              endBreakdown.observerVils && endBreakdown.observerVils > 0 ? `验证期新出未分配 ${endBreakdown.observerVils} 人` : null,
              endBreakdown.otherIdleVils && endBreakdown.otherIdleVils > 0 ? `其余闲置 ${endBreakdown.otherIdleVils} 人` : null,
            ]
          : [endBreakdown.rawIdle > 0 ? `闲置 ${endBreakdown.rawIdle} 人` : null]),
      ].filter((x): x is string => Boolean(x))
    : [];

  const khitanNote = draft.civ === 'Khitans' ? khitanSandboxSummaryNote(draft.targetAge, draft.maintenance) : null;
  return (
    <>
      <header className={`cbo-result-head sbx-plan-head${hasHeadFeedback ? ' has-feedback' : ''}${isBfTrial ? ' has-trial' : ''}`}>
        <button type="button" className="cbo-edit" data-testid="sbx-edit-config-btn" onClick={onEdit}>
          <Icon name="arrow-left" /> 修改配置
        </button>
        <h3 id="cbo-result-heading" tabIndex={-1}>
          {resultHeadingText}
        </h3>
        <div className={`cbo-actions${isBfTrial ? ' is-bf' : ''}`}>
          <button
            ref={copyTextBtnRef}
            type="button"
            className="sbx-copy-text"
            data-testid="sbx-copy-text"
            disabled={blocked}
            aria-describedby={shareDescribed}
            onClick={onCopyText}
          >
            <Icon name={textCopied ? 'check' : 'copy'} /> {textCopied ? '已复制文字' : '复制为文字'}
          </button>
          <button type="button" className="cbo-copy" disabled={blocked} aria-describedby={shareDescribed} onClick={onCopy}>
            <Icon name={shareCopied ? 'check' : 'link'} /> {shareCopied ? '已复制链接' : isBfTrial ? '复制试算链接' : '复制链接'}
          </button>
          {!isBfTrial && (
            <SandboxDuelLaunchButton
              testId="cbo-steady-duel-btn"
              variant="action"
              label="送入单位 PK"
              disabled={blocked || !timeline}
              ariaDescribedBy={shareDescribed}
              onOpen={onOpenDuelCurrent}
            />
          )}
        </div>

        <div className="sbx-plan-conditions">
          {isDefaultPreview && !isDirty && !solverError && isFeasible ? (
            <div className="sbx-default-identity" data-testid="sbx-default-preview-badge">
              <span className="cbo-status is-good">默认基准方案</span>
              <span className="sbx-default-id-sep">通用文明 · 通用陆图 · 标准开局城堡</span>
              <span className="sbx-default-id-sep">点「修改配置」可自定义</span>
              {feudalAgeView && (
                <span className="sbx-default-id-sep num nw">封建 {formatSandboxClock(feudalAgeView.reachAt)}</span>
              )}
            </div>
          ) : (
            <>
              {statusNode}
              {(isBfTrial || overrideCount > 0) && (
                <span className="cbo-basis-badge ds-field-label" data-testid="cbo-calc-basis">
                  {isBfTrial ? `黑森林 1v1 · ${bfSnapshotTierLabel}` : `含手动微调（${overrideCount} 项）`}
                </span>
              )}
              {!isBfTrial && (
                <span className="sbx-condition-chip">
                  {mapModel ? (
                    <>
                      {mapModel.name} <span className="num nw">1v1</span>
                      {` · ${BUILD_MAP_TIER_LABELS[draft.tier]}`}
                    </>
                  ) : (
                    '通用地图'
                  )}
                </span>
              )}
              {herdShortLabelZh && <span className="sbx-condition-chip num nw">{herdShortLabelZh}</span>}
              <span className="sbx-condition-chip num nw">走距 {walkLabel}</span>
              <span className="sbx-condition-chip num nw">推鹿 {draft.deer}</span>
              <span className="sbx-condition-chip">{houseLabel}</span>
            </>
          )}
        </div>

        {khitanNote && (
          <div className="sbx-khitan-note" data-testid="sbx-khitan-pasture-note">
            <div className="sbx-khitan-note-body">
              <strong>{khitanNote.title}</strong>
              <p>
                {khitanNote.detailMetrics ? (
                  <>
                    稳态补种木耗已按 <span className="num nw">DE 188329</span> 牧场实数计入。{' '}
                    {khitanNote.detailMetrics.ageLabel}时代按 <span className="num nw">{khitanNote.detailMetrics.woodCost} 木</span> /{' '}
                    <span className="num nw">{khitanNote.detailMetrics.food} 食</span>，每 <span className="num nw">100 食</span>需{' '}
                    <span className="num nw">{khitanNote.detailMetrics.per100} 木</span>。
                  </>
                ) : (
                  khitanNote.primary
                )}
              </p>
              <p className="sbx-khitan-note-proxy">{khitanNote.proxy}</p>
            </div>
          </div>
        )}

        {hasHeadFeedback && (
          <div className="cbo-head-share-feedback" data-testid="cbo-head-share-feedback">
            {textStatus && <p {...textStatusProps} className="cbo-share-status sbx-share-inline-status">{textStatus}</p>}
            {shareStatus && <p {...shareStatusProps} className="cbo-share-status sbx-share-inline-status">{shareStatus}</p>}
            {textManual && <ManualOpeningText value={textManual} onClose={closeTextManual} />}
            {!textManual && shareManualLink && (
              <textarea className="sbx-share-manual" aria-label="手动复制开局链接" readOnly value={shareManualLink} onFocus={(e) => e.currentTarget.select()} />
            )}
          </div>
        )}

        {isBfTrial && bfCal && (
          <div className="sbx-bf-sample-strip" data-testid="sbx-bf-sample-strip" aria-busy={isSolving || undefined}>
            <span>
              {formatMapSampleSourceZh(bfCal)} · {formatRevealBreakdownZh(bfCal)} · {formatBfStatsLineZh(mapModel?.chokepointProfile, draft.tier)}
            </span>
            {bfCal.canUseMultiSeedTiers && onSelectResultTier && (
              <div className="sbx-seg is-compact" role="radiogroup" aria-label="布局档位" onKeyDown={radioKeyboard}>
                {(['min', 'typical', 'max'] as const).map((tier) => (
                  <button
                    key={tier}
                    type="button"
                    role="radio"
                    aria-checked={bfRequestedTier === tier}
                    tabIndex={bfRequestedTier === tier ? 0 : -1}
                    className={bfRequestedTier === tier ? 'is-on' : undefined}
                    data-testid={`sbx-result-tier-${tier}`}
                    onClick={() => onSelectResultTier(tier)}
                  >
                    {BUILD_MAP_TIER_LABELS[tier]}
                  </button>
                ))}
              </div>
            )}
            {isSolving && bfRequestedTier !== draft.tier && (
              <span className="note" role="status" aria-live="polite" data-testid="sbx-bf-tier-busy">
                正在按{BUILD_MAP_TIER_LABELS[bfRequestedTier]}档重新试算…
              </span>
            )}
          </div>
        )}

        {timeline && milestones.length > 0 && (
          <SandboxPlanKpiGrid
            milestones={milestones}
            clickSample={clickSample}
            reachSample={targetSample}
            endSample={endSample}
            effectiveEndSec={effectiveEndSec}
            hasMilitaryLine={hasMilitaryLine}
            firstUnitZh={firstCombat.unitZh}
            activeSec={activeSec}
            onJump={(sec) => {
              const item = milestones.find((x) => x.atSec !== null && Math.abs((x.atSec ?? 0) - sec) <= 0.05) ?? milestones.find((x) => x.id === 'end');
              if (item) onSeekMilestone(item);
            }}
          />
        )}

        {timeline && v && (
          <div className="sbx-plan-bottomline">
            <div className="sbx-bn-strip" data-testid="sbx-bn-strip">
              {top && waitCopy ? (
                <button type="button" className="sbx-bn-jump" data-testid="sbx-top-bottleneck-btn" onClick={() => onJumpBottleneck(top.step)}>
                  <Icon name="triangle-alert" />
                  <span className="sbx-bn-main">
                    <span className="sbx-bn-cause">{topPrefix} · {waitCopy.cause}</span>
                    <span className="sbx-bn-duration num nw">{waitCopy.shortRange}</span>
                  </span>
                  <span className="sbx-bn-step-wrap num nw">
                    首次 · 第 {top.step + 1} 步
                    <Icon name="arrow-right" />
                  </span>
                </button>
              ) : isFeasible ? (
                <span className="sbx-bn-none" data-testid="sbx-bn-none">
                  <Icon name="check" /> 全程无等待卡点
                </span>
              ) : (
                <span className="sbx-bn-infeasible-empty" data-testid="sbx-bn-infeasible-empty">
                  未通过门槛，仅供排查
                </span>
              )}
            </div>
            <button type="button" className="sbx-summary-toggle" data-testid="sbx-summary-toggle" aria-expanded={summaryOpen} onClick={() => setSummaryOpen((x) => !x)}>
              方案核对详情
              <Icon name="chevron-down" />
            </button>
          </div>
        )}

        {v && timeline && summaryOpen && (
          <div className="cbo-summary-grid ds-grid-2-sm sbx-plan-audit-open" data-testid="sbx-plan-audit">
            <section>
              <h4>升级时的村民</h4>
              <div className="sbx-audit-row">
                <span>点击{targetZh}</span>
                <strong className="num nw">{timing.click !== null ? formatSandboxClock(timing.click) : '不适用'}</strong>
                <span className="num nw">{timing.clickPop?.villagers ?? '?'} 村民</span>
              </div>
              <div className="sbx-audit-row">
                <span>到达{targetZh}</span>
                <strong className="num nw">{timing.at !== null ? formatSandboxClock(timing.at) : '不适用'}</strong>
                <span className="num nw">{targetSample ? `${Math.round(targetSample.aliveVillagers)} 村民` : isFeasible ? '未取得' : '不适用'}</span>
              </div>
              {reachRange && <span>误差带 <span className="num nw">{reachRange}</span></span>}
              {isFeasible && !targetReachedInWindow && <span>完整方案估算，观察期未到达{targetZh}。</span>}
              <span>
                点击时总人口 <span className="num nw">{timing.clickPop?.totalPop ?? '?'}</span>
                {timing.clickPop && timing.clickPop.military > startScouts ? (
                  <>（含 <span className="num nw">{timing.clickPop.military} 军事</span>{startScouts > 0 && <>，含 <span className="num nw">{startScouts} 侦察</span></>}）</>
                ) : startScouts > 0 ? (
                  <>（含 <span className="num nw">{startScouts} 侦察</span>）</>
                ) : null}
              </span>
            </section>
            <section>
              <h4>建筑与生产</h4>
              <span>最早开工{buildingCostSummary ? `（${buildingCostSummary}）` : ''} <span className="num nw">{fmtApprox(milestone?.milestonesStartedAt ?? null)}</span></span>
              <span>
                {builders ? (
                  <><span className="num nw">{builders} 民</span>施工，最后完工（<span className="num nw">{buildSeconds} 秒</span>） <span className="num nw">{fmtApprox(milestone?.milestonesCompletedAt ?? lastBldgAt)}</span></>
                ) : '施工竣工：不适用'}
              </span>
              <span>{firstOutputText}{firstOutput.at !== null && <> <span className="num nw">{fmtApprox(firstOutput.at)}</span></>}</span>
              <span>
                连续 3 批验证{' '}
                <span className={`cbo-status ${milestone?.steadyWindowVerified ? 'is-good' : 'is-bad'}`}>
                  {milestone?.steadyWindowVerified === undefined ? '未取得' : milestone.steadyWindowVerified ? '通过' : '未通过'}
                </span>
              </span>
              {hasMilitaryLine &&
                (lastUnitAt !== null && lastUnitItem ? (
                  <button type="button" className="sbx-ms-last-unit" data-testid="sbx-ms-last_unit" onClick={() => onSeekMilestone(lastUnitItem)}>
                    末兵完成 <span className="num nw">{formatSandboxClock(lastUnitAt)}</span>
                  </button>
                ) : (
                  <span className="sbx-ms-last-empty num nw" data-testid="sbx-ms-last_unit">
                    末兵完成 {lastUnitItem?.emptyTextZh ?? '未成可战兵'}
                  </span>
                ))}
            </section>
            <section>
              <h4>全程等待与闲置</h4>
              {top && waitCopy ? (
                <button type="button" className="sbx-audit-bn-btn" data-testid="sbx-audit-bn-btn" onClick={() => onJumpBottleneck(top.step)}>
                  <strong>{waitCopy.cause}</strong>
                  <span className="num nw">{waitCopy.detailRange}</span>
                  <span className="sbx-audit-bn-jump">
                    <span>{top.type === 'resource_short' ? `查看第 ${top.step + 1} 步缺口` : `查看第 ${top.step + 1} 步详情`}</span>
                    <Icon name="arrow-right" />
                  </span>
                </button>
              ) : isFeasible ? (
                <strong>全程无等待卡点</strong>
              ) : (
                <strong className="sbx-audit-infeasible-empty">未通过门槛，仅供排查</strong>
              )}
              <span>城镇中心总闲置 <span className="num nw">约 {mmss(v.tcIdleTotal)}</span></span>
              {bonusCount > 0 && <span>时代赠村 <span className="num nw">+{bonusCount} 村民</span></span>}
            </section>
            <section>
              <h4>分民核对 · 食 / 木 / 金 / 石</h4>
              <div className="sbx-audit-split-row">
                <span>维持生产所需 <span className="num nw">{targetSteady?.requiredTotalVillagers ?? '?'} 人</span></span>
                <strong className="num nw">{targetSteady ? RES4.map((r) => targetSteady.landingVillagers[r]).join(' / ') : '不适用'}</strong>
              </div>
              <div className="sbx-audit-split-row">
                <span>到达时 <span className="num nw">{targetSample ? `${Math.round(targetSample.aliveVillagers)} 人` : isFeasible ? '未取得' : '不适用'}</span></span>
                <strong className="num nw">{targetSample ? RES4.map((r) => targetSample.villagers[r]).join(' / ') : ''}</strong>
              </div>
              {nonGatherReach.length > 0 && (
                <span className="sbx-audit-nongather">到达非采集：{nonGatherReach.map((t, i) => <span key={t} className="num nw">{i > 0 ? ' · ' : ''}{t}</span>)}</span>
              )}
              {isFeasible && !targetReachedInWindow && <span className="sbx-audit-nongather">观察期未到达</span>}
              <div className="sbx-audit-split-row sbx-audit-end-head">
                <span>方案末村民 <span className="num nw">{endBreakdown ? `${Math.round(endBreakdown.total)} 人` : '未取得'}</span></span>
                {endBreakdown && <strong className="num nw">{formatSandboxClock(effectiveEndSec)}</strong>}
              </div>
              {endBreakdown && (
                <>
                  <div className="sbx-audit-split-row">
                    <span>采集 <span className="num nw">{endBreakdown.gathering} 人</span></span>
                    <strong className="num nw">{RES4.map((r) => endBreakdown[r]).join(' / ')}</strong>
                  </div>
                  {nonGatherEnd.length > 0 && (
                    <span className="sbx-audit-nongather" data-testid="sbx-audit-end-nongather">
                      {nonGatherEnd.map((t, i) => <span key={t} className="num nw">{i > 0 ? ' · ' : ''}{t}</span>)}
                    </span>
                  )}
                </>
              )}
              <span className={`cbo-status ${result.steadyState?.coversSteadySpend ? 'is-good' : 'is-bad'}`}>
                {result.steadyState?.coversSteadySpend ? '已接轨' : '存在缺口'}
              </span>
            </section>
          </div>
        )}
      </header>

      <SandboxOriginBanner banner={originBanner} href={originHref} testId="cbo-result-origin-banner" />
    </>
  );
}
