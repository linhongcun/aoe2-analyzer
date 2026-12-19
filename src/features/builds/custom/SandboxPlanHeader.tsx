/** 沙盘方案页头：浅色单卡、四格核心 KPI、唯一主卡点入口与默认折叠的方案核对详情。 */
import { useEffect, useRef, useState } from 'react';
import type { Core } from '../../../data';
import { BLACK_FOREST_1V1_SAMPLE_MATCH_ID } from '../../../domain/blackForestTrial';
import { BUILD_MAP_TIER_LABELS } from '../../../domain/buildMapEnv';
import type { MapPhysicalModel } from '../../../domain/mapModel';
import type { BuildTimeline, TimelineSeriesSample } from '../../../domain/buildSim';
import { findTimelineSeriesSampleAt, isTimelineCombatUnit } from '../../../domain/buildSimTimelineSeries';
import type { CustomBuildPlanResult, SteadyStateSummary } from '../../../domain/customBuildPlanner';
import { formatSandboxClock } from '../../../domain/sandboxDuelCore';
import type { SandboxMilestoneItem } from '../../../domain/sandboxReadingModel';
import { Icon } from '../../../shared/ui/Icon';
import { mmss, rangeText, summaryParts, summaryText, type TimelineView } from '../timelineModel';
import type { CustomBuildDraft } from './customBuildCodec';
import type { targetAgeTiming } from './plannerAdapter';
import { SandboxDuelLaunchButton } from './SandboxDuelLaunchButton';
import { SandboxPlanKpiGrid } from './SandboxPlanKpiGrid';
import { RES4, SandboxOriginBanner } from './sandboxUiParts';

const fmtApprox = (t: number | null) => (t === null ? '不适用' : `约 ${mmss(t)}`);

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
    resultGeneration,
    targetReachedInWindow,
    draft,
    result,
    timeline,
    v,
    core,
    resultHeadingText,
    targetZh,
    walkLabel,
    houseLabel,
    overrideCount,
    mapModel,
    herdShortLabelZh,
    isBfTrial,
    solverError,
    isDirty,
    wasInfeasible,
    blocked,
    shareCopied,
    shareDescribed,
    shareStatus,
    shareStatusProps,
    shareManualLink,
    textCopied,
    textStatus,
    textStatusProps,
    textManual,
    originBanner,
    originHref,
    milestones,
    activeSec,
    timing,
    startScouts,
    targetSample,
    targetSteady,
    buildingCostSummary,
    onEdit,
    onCopy,
    onCopyText,
    onCloseTextManual,
    onOpenDuelCurrent,
    onSeekMilestone,
    onJumpBottleneck,
  } = props;

  const goal = result.goal as { targetAge: 2 | 3 | 4; civ: string };
  const ageView = v?.ages.find((x) => x.age === (goal.targetAge === 2 ? 'feudal' : goal.targetAge === 3 ? 'castle' : 'imperial'));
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

  const sumT = v ? summaryText(v.top, targetZh) : { main: '没有卡点', sub: '' };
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
  const lastUnitItem = milestones.find((item) => item.id === 'last_unit');
  const lastUnitAt = lastUnitItem?.atSec ?? null;
  const top = v?.top ?? null;
  const topCause = top ? summaryParts(top, targetZh).reason : '';
  const topDuration = !top ? '' : top.type === 'pop_block' ? `约 ${mmss(top.from)} 起` : top.type === 'timeout' ? '' : `同类累计约 ${mmss(top.total ?? top.sec)}`;
  const copyTextBtnRef = useRef<HTMLButtonElement | null>(null);
  const closeTextManual = () => {
    onCloseTextManual();
    requestAnimationFrame(() => copyTextBtnRef.current?.focus({ preventScroll: true }));
  };

  const hasHeadFeedback = Boolean(shareStatus || shareManualLink || textStatus || textManual);
  const feasibleLabel = isBfTrial ? '单局样本下的开局估算' : '实算可行';
  const statusLabel = result.status === 'feasible' ? feasibleLabel : result.status === 'no_legal_action' ? '没有可行的第一步' : '未通过可行性门槛';
  const statusNode = solverError ? (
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
    <span className={`cbo-status ${result.status === 'feasible' ? 'is-good' : 'is-bad'}`}>{statusLabel}</span>
  );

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
          {statusNode}
          {(isBfTrial || overrideCount > 0) && (
            <span className="cbo-basis-badge ds-field-label" data-testid="cbo-calc-basis">
              {isBfTrial ? '黑森林 1v1 · 单局样本试算' : `含手动微调（${overrideCount} 项）`}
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
        </div>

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

        {isBfTrial && (
          <div className="sbx-bf-sample-strip" data-testid="sbx-bf-sample-strip">
            单局中位 · 非排位 · 探索视野（对局 <span className="num nw">{BLACK_FOREST_1V1_SAMPLE_MATCH_ID}</span>）· 两个方向只算一局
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
            lastCombatUnitAt={lastUnitAt}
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
              {top ? (
                <button type="button" className="sbx-bn-jump" data-testid="sbx-top-bottleneck-btn" onClick={() => onJumpBottleneck(top.step)}>
                  <Icon name="triangle-alert" />
                  <span>
                    主卡点 · <span className="nw">{topCause}</span>
                    {topDuration && <span className="sbx-bn-duration"> · <span className="num nw">{topDuration}</span></span>} · 第{' '}
                    <span className="num nw">{top.step + 1}</span> 步
                  </span>
                  <Icon name="arrow-right" />
                </button>
              ) : (
                <span className="sbx-bn-none">
                  <Icon name="check" /> 无卡点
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
              <h4>到达{targetZh}</h4>
              <strong className="num nw">{result.status === 'feasible' ? fmtApprox(timing.at) : '未通过门槛'}</strong>
              {result.status === 'feasible' && ageView && rangeText(ageView.reachAt, ageView.errSec) && (
                <span>误差带 <span className="num nw">{rangeText(ageView.reachAt, ageView.errSec)}</span></span>
              )}
              {result.status === 'feasible' && !targetReachedInWindow && <span>完整方案估算，观察期内未到达{targetZh}。</span>}
              <span>
                点击升级 <span className="num nw">{result.status === 'feasible' ? fmtApprox(timing.click) : '不适用'}</span> ·{' '}
                <span className="num nw">{timing.clickPop?.villagers ?? '?'} 村民</span>
              </span>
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
              <h4>主要卡点与闲置</h4>
              {v.top ? (
                <button type="button" className="tl-jump" onClick={() => onJumpBottleneck(v.top!.step)}>
                  {sumT.main}
                  <small>{sumT.sub}</small>
                </button>
              ) : (
                <strong>没有卡点</strong>
              )}
              <span>城镇中心总闲置 <span className="num nw">约 {mmss(v.tcIdleTotal)}</span></span>
              {bonusCount > 0 && <span>时代赠村 <span className="num nw">+{bonusCount} 村民</span></span>}
            </section>
            <section>
              <h4>分民核对 · 食/木/金/石</h4>
              <span>
                目标稳态 <span className="num nw">{targetSteady ? RES4.map((r) => targetSteady.landingVillagers[r]).join('/') : '不适用'}</span>
                {targetSteady && <> · 共 <span className="num nw">{targetSteady.requiredTotalVillagers} 人</span></>}
              </span>
              <span>
                到达时 <span className="num nw">{targetSample ? RES4.map((r) => targetSample.villagers[r]).join('/') : result.status === 'feasible' ? '未取得' : '不适用'}</span>
                {targetSample && <> · 共 <span className="num nw">{targetSample.aliveVillagers} 人</span></>}
              </span>
              <span>
                建造 <span className="num nw">{targetSample?.villagers.build ?? '?'}</span> · 受扰 <span className="num nw">{targetSample?.villagers.harassed ?? '?'}</span> · 闲置{' '}
                <span className="num nw">{targetSample?.villagers.idle ?? '?'}</span>
              </span>
              <span>末步采集 <span className="num nw">{RES4.map((r) => result.steadyState?.landingVillagers[r] ?? 0).join('/')}</span></span>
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
