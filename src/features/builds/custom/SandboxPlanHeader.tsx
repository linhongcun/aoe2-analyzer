/**
 * 沙盘方案阅读视图顶部：结果头、五定位里程碑条、主卡点一键定位与方案摘要四卡。
 */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { Core } from '../../../data';
import { BUILD_MAP_TIER_LABELS } from '../../../domain/buildMapEnv';
import type { MapPhysicalModel } from '../../../domain/mapModel';
import type { BuildTimeline, TimelineSeriesSample } from '../../../domain/buildSim';
import type { CustomBuildPlanResult, SteadyStateSummary } from '../../../domain/customBuildPlanner';
import { formatSandboxClock } from '../../../domain/sandboxDuelCore';
import type { SandboxMilestoneItem } from '../../../domain/sandboxReadingModel';
import { Icon } from '../../../shared/ui/Icon';
import { mmss, rangeText, summaryText, type TimelineView } from '../timelineModel';
import type { CustomBuildDraft } from './customBuildCodec';
import type { targetAgeTiming } from './plannerAdapter';
import { SandboxDuelLaunchButton } from './SandboxDuelLaunchButton';

const RES4 = ['food', 'wood', 'gold', 'stone'] as const;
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
  readonly onOpenDuelCurrent: (triggerEl: HTMLElement | null) => void;
  readonly onSeekMilestone: (item: SandboxMilestoneItem) => void;
  readonly onJumpBottleneck: (stepIndex: number) => void;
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
    onOpenDuelCurrent,
    onSeekMilestone,
    onJumpBottleneck,
  } = props;

  const goal = result.goal as { targetAge: 2 | 3 | 4; civ: string };
  const ageView = v?.ages.find((x) => x.age === (goal.targetAge === 2 ? 'feudal' : goal.targetAge === 3 ? 'castle' : 'imperial'));
  const milestone = result.milestones;
  const normalizedGoal = 'requiredBuildings' in result.goal ? result.goal : null;
  const requiredBuildingIds = new Set((normalizedGoal?.requiredBuildings ?? []).map((row) => row.buildingId));
  const targetBuildingEvents = (result.trace?.buildingEvents ?? []).filter((event) => requiredBuildingIds.has(event.building));
  const lastBuildingDoneAt = targetBuildingEvents.length ? Math.max(...targetBuildingEvents.map((event) => event.doneAt)) : null;
  const completionEvents = lastBuildingDoneAt === null ? [] : targetBuildingEvents.filter((event) => Math.abs(event.doneAt - lastBuildingDoneAt) < 0.05);
  const builders = completionEvents.reduce((sum, event) => sum + event.builders, 0);
  const buildSeconds = completionEvents.length ? Math.round(Math.max(...completionEvents.map((event) => event.doneAt - event.startedAt))) : 0;
  const targetProductionKeys = new Set(
    (result.goal.steadyProduction ?? []).filter((line) => line.unitId !== 83).map((line) => `${line.unitId}@${line.buildingId}`),
  );
  const completedBatches = (timeline?.customTrace?.productionBatches ?? []).filter(
    (batch) => batch.doneAt !== null && batch.unitId !== 83 && targetProductionKeys.has(`${batch.unitId}@${batch.buildingId}`),
  );
  const firstOutputAt = completedBatches.length ? Math.min(...completedBatches.map((batch) => batch.doneAt ?? Number.POSITIVE_INFINITY)) : null;
  const firstOutputBatches = firstOutputAt === null ? [] : completedBatches.filter((batch) => Math.abs((batch.doneAt ?? 0) - firstOutputAt) < 0.05);
  const firstOutputUnitZh = [...new Set(firstOutputBatches.map((batch) => core.unitById[batch.unitId]?.zh ?? '单位'))].join('、');
  const hasNonVillagerProduction = Boolean(result.goal.steadyProduction?.some((line) => line.unitId !== 83));
  const firstOutputText = firstOutputAt !== null ? `首批${firstOutputUnitZh}` : hasNonVillagerProduction ? '首批尚未完成' : '只产村民，无首兵';
  const sumT = v ? summaryText(v.top, targetZh) : { main: '没有卡点', sub: '' };
  const bonusCount = timeline?.bonusVillagerEvents?.reduce((s, x) => s + x.count, 0) ?? 0;
  const [summaryOpen, setSummaryOpen] = useState(false);
  const [summaryGeneration, setSummaryGeneration] = useState(resultGeneration);
  if (summaryGeneration !== resultGeneration) {
    setSummaryGeneration(resultGeneration);
    setSummaryOpen(false);
  }

  const steadyText = result.steadyState ? (result.steadyState.coversSteadySpend ? '已接轨' : '存在缺口') : '分民未知';
  const steadyWindowText =
    milestone?.steadyWindowVerified === undefined ? '连续 3 批未取得' : milestone.steadyWindowVerified ? '连续 3 批通过' : '连续 3 批未通过';
  const summaryPreviewItems =
    solverError || isDirty || result.status !== 'feasible' || !targetReachedInWindow
      ? [solverError ? '生成失败' : isDirty ? '旧方案快照' : result.status !== 'feasible' ? '未通过门槛' : `观察期内未到达${targetZh}`]
      : [
          targetSample ? `到达时 ${targetSample.aliveVillagers} 村民` : '到达人数未知',
          v ? `城镇中心闲置约 ${mmss(v.tcIdleTotal)}` : '城镇中心闲置未知',
          steadyWindowText,
          steadyText,
        ];

  return (
    <>
      <header className="cbo-result-head ds-row-wrap">
        <div>
          <h3 id="cbo-result-heading" tabIndex={-1}>
            {resultHeadingText}
          </h3>
          <p className="note">
            {mapModel && (
              <>
                {mapModel.name} <span className="num nw">1v1</span> ·{' '}
                {isBfTrial ? '单局中位 · 非排位 · 探索视野（对局 526233032）· 两个方向只算一局' : BUILD_MAP_TIER_LABELS[draft.tier]} ·{' '}
                {herdShortLabelZh && (
                  <>
                    <span className="num nw">{herdShortLabelZh}</span> ·{' '}
                  </>
                )}
              </>
            )}
            目标 {targetZh}时代 · 数据 <span className="num nw">DE {__DATA_SOURCES__.patch.build}</span> · 走距 <span className="num nw">{walkLabel}</span> ·{' '}
            <span className="num nw">{draft.deer} 鹿</span> · 自动造房 {houseLabel}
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
        <div className={`cbo-actions${isBfTrial ? ' is-bf' : ''}`}>
          <button type="button" className="cbo-edit" data-testid="sbx-edit-config-btn" onClick={onEdit}>
            <Icon name="filter" /> 修改配置
          </button>
          <button type="button" className="cbo-copy" disabled={blocked} aria-describedby={shareDescribed} onClick={onCopy}>
            <Icon name={shareCopied ? 'check' : 'copy'} /> {shareCopied ? '已复制' : isBfTrial ? '复制试算链接' : '复制链接'}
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
        {(shareStatus || shareManualLink) && (
          <div className="cbo-head-share-feedback" data-testid="cbo-head-share-feedback">
            {shareStatus && (
              <p {...shareStatusProps} className="cbo-share-status sbx-share-inline-status">
                {shareStatus}
              </p>
            )}
            {shareManualLink && (
              <textarea className="sbx-share-manual" aria-label="手动复制开局链接" readOnly value={shareManualLink} onFocus={(e) => e.currentTarget.select()} />
            )}
          </div>
        )}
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

      {timeline && milestones.length > 0 && (
        <div className="sbx-milestones-wrap" data-testid="sbx-milestones-wrap">
          <div className="sbx-milestones" role="group" aria-label="关键时刻定位">
            {milestones.map((item) => {
              const isCurrent = item.atSec !== null && Math.abs(activeSec - item.atSec) <= 0.05;
              return item.atSec !== null ? (
                <button
                  key={item.id}
                  type="button"
                  className={`sbx-mile-btn${isCurrent ? ' is-active' : ''}`}
                  data-testid={`sbx-ms-${item.id}`}
                  aria-pressed={isCurrent}
                  onClick={() => onSeekMilestone(item)}
                >
                  <span className="sbx-mile-lbl">{item.labelZh}</span>
                  <strong className="sbx-mile-time num nw">{formatSandboxClock(item.atSec)}</strong>
                </button>
              ) : (
                <div key={item.id} className="sbx-mile-btn is-empty" data-testid={`sbx-ms-${item.id}`}>
                  <span className="sbx-mile-lbl">{item.labelZh}</span>
                  <span className="sbx-mile-empty">{item.emptyTextZh}</span>
                </div>
              );
            })}
          </div>
          <div className="sbx-bn-strip" data-testid="sbx-bn-strip">
            {v?.top ? (
              <button type="button" className="sbx-bn-jump" data-testid="sbx-top-bottleneck-btn" onClick={() => onJumpBottleneck(v.top!.step)}>
                <Icon name="triangle-alert" />
                <span>
                  主卡点{'\u3000'}
                  <span className="num nw">第 {v.top.step + 1} 步</span>
                  {'\u3000'}
                  <span className="num nw">{formatSandboxClock(timeline.steps[v.top.step]?.startAt ?? v.top.from)}</span>
                  {'\u3000'}
                  {v.top.label.split(' · ').map((seg, idx) => (
                    <span key={idx}>
                      {idx > 0 ? '\u3000' : ''}
                      <span className="num nw">{seg}</span>
                    </span>
                  ))}
                </span>
                <Icon name="arrow-right" />
              </button>
            ) : (
              <span className="sbx-bn-none">
                <Icon name="check" /> 没有卡点
              </span>
            )}
          </div>
        </div>
      )}

      {v && timeline && (
        <details className="sbx-summary-details" open={summaryOpen} onToggle={(e) => setSummaryOpen(e.currentTarget.open)}>
          <summary className="sbx-summary-toggle" data-testid="sbx-summary-toggle">
            <span>方案摘要</span>
            <span className="sbx-summary-preview" data-testid="sbx-summary-preview">
              {summaryPreviewItems.map((item, idx) => (
                <span key={item} className={`num nw sbx-summary-preview-item sbx-summary-preview-item-${idx + 1}`}>
                  {item}
                </span>
              ))}
            </span>
            <Icon name="chevron-down" />
          </summary>
          <div className="cbo-summary-grid ds-grid-2-sm">
            <section>
              <h4>到达{targetZh}</h4>
              <strong className="num nw">{result.status === 'feasible' ? fmtApprox(timing.at) : '未通过门槛'}</strong>
              {result.status === 'feasible' && ageView && rangeText(ageView.reachAt, ageView.errSec) && (
                <span>
                  误差带 <span className="num nw">{rangeText(ageView.reachAt, ageView.errSec)}</span>
                </span>
              )}
              {result.status === 'feasible' && !targetReachedInWindow && <span>完整方案估算，观察期内未到达{targetZh}。</span>}
              <span>
                点击升级 <span className="num nw">{result.status === 'feasible' ? fmtApprox(timing.click) : '不适用'}</span> ·{' '}
                <span className="num nw">{timing.clickPop?.villagers ?? '?'} 村民</span>
              </span>
              <span>
                点击时总人口 <span className="num nw">{timing.clickPop?.totalPop ?? '?'}</span>
                {timing.clickPop && timing.clickPop.military > startScouts ? (
                  startScouts > 0 ? (
                    <>
                      （含 <span className="num nw">{timing.clickPop.military} 军事</span>，含 <span className="num nw">{startScouts} 侦察</span>）
                    </>
                  ) : (
                    <>
                      （含 <span className="num nw">{timing.clickPop.military} 军事</span>）
                    </>
                  )
                ) : startScouts > 0 ? (
                  <>
                    （含 <span className="num nw">{startScouts} 侦察</span>）
                  </>
                ) : null}
              </span>
            </section>
            <section>
              <h4>建筑与生产</h4>
              <span>
                最早开工{buildingCostSummary ? `（${buildingCostSummary}）` : ''}{' '}
                <span className="num nw">{fmtApprox(milestone?.milestonesStartedAt ?? null)}</span>
              </span>
              <span>
                {builders ? (
                  <>
                    <span className="num nw">{builders} 民</span>施工，最后完工（<span className="num nw">{buildSeconds} 秒</span>）{' '}
                    <span className="num nw">{fmtApprox(milestone?.milestonesCompletedAt ?? lastBuildingDoneAt)}</span>
                  </>
                ) : (
                  '施工竣工：不适用'
                )}
              </span>
              <span>
                {firstOutputText}
                {firstOutputAt !== null && (
                  <>
                    {' '}
                    <span className="num nw">{fmtApprox(firstOutputAt)}</span>
                  </>
                )}
              </span>
              <span>
                连续 3 批验证{' '}
                <span className={`cbo-status ${milestone?.steadyWindowVerified ? 'is-good' : 'is-bad'}`}>
                  {milestone?.steadyWindowVerified === undefined ? '未取得' : milestone.steadyWindowVerified ? '通过' : '未通过'}
                </span>
              </span>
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
              <span>
                城镇中心总闲置 <span className="num nw">约 {mmss(v.tcIdleTotal)}</span>
              </span>
              {bonusCount > 0 && (
                <span>
                  时代赠村 <span className="num nw">+{bonusCount} 村民</span>
                </span>
              )}
            </section>
            <section>
              <h4>分民核对 · 食/木/金/石</h4>
              <span>
                目标稳态 <span className="num nw">{targetSteady ? RES4.map((r) => targetSteady.landingVillagers[r]).join('/') : '不适用'}</span>
                {targetSteady && (
                  <>
                    {' '}
                    · 共 <span className="num nw">{targetSteady.requiredTotalVillagers} 人</span>
                  </>
                )}
              </span>
              <span>
                到达时{' '}
                <span className="num nw">
                  {targetSample ? RES4.map((r) => targetSample.villagers[r]).join('/') : result.status === 'feasible' ? '未取得' : '不适用'}
                </span>
                {targetSample && (
                  <>
                    {' '}
                    · 共 <span className="num nw">{targetSample.aliveVillagers} 人</span>
                  </>
                )}
              </span>
              <span>
                建造 <span className="num nw">{targetSample?.villagers.build ?? '?'}</span> · 受扰{' '}
                <span className="num nw">{targetSample?.villagers.harassed ?? '?'}</span> · 闲置{' '}
                <span className="num nw">{targetSample?.villagers.idle ?? '?'}</span>
              </span>
              <span>
                末步采集 <span className="num nw">{RES4.map((r) => result.steadyState?.landingVillagers[r] ?? 0).join('/')}</span>
              </span>
              <span className={`cbo-status ${result.steadyState?.coversSteadySpend ? 'is-good' : 'is-bad'}`}>
                {result.steadyState?.coversSteadySpend ? '已接轨' : '存在缺口'}
              </span>
            </section>
          </div>
        </details>
      )}
    </>
  );
}
