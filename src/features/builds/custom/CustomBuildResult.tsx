import { useEffect, useMemo, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';
import { civByEn, type Core } from '../../../data';
import { getMapPhysicalModel } from '../../../data/mapModels';
import { BUILD_MAP_TIER_LABELS } from '../../../domain/buildMapEnv';
import { hasMapHerdChoice, resolveMapHerdPreset } from '../../../domain/mapHerdPresets';
import { evaluateBuildMineDepletion } from '../../../domain/buildMineDepletion';
import { AGE_SHORT_ZH } from '../../../domain/ratings';
import {
  extractSandboxSnapshotAt,
  netEcoSurplusOf,
  symmetricRound,
  total4Stock,
  type SandboxSnapshotLookup,
  type SandboxTimeSnapshot,
} from '../../../domain/sandboxSnapshot';
import type { CustomBuildOverrides as Overrides, CustomBuildPlanResult } from '../../../domain/customBuildPlanner';
import { Icon } from '../../../shared/ui/Icon';
import { useShareLink } from '../../../shared/ui/useShareLink';
import { BuildMineDepletionCard } from '../BuildMineDepletionCard';
import { HarassmentReceiptStrip } from '../HarassmentReceiptStrip';
import { TimelineChart } from '../TimelineChart';
import { TimelineSteps } from '../TimelineSteps';
import { buildView, mmss, rangeText, rowTime, summaryText } from '../timelineModel';
import { customBuildShareUrl, hasCustomOverrides, type CustomBuildDraft } from './customBuildCodec';
import { countDraftOverrides } from './buildCompareSlots';
import { targetAgeTiming, type BaselineRecommendations, type PlannerContext } from './plannerAdapter';
import { formatClockSec } from './sandboxHorizonCodec';
import { CustomBuildOverrides } from './CustomBuildOverrides';
import { ResultAdvancedNodes } from './ResultAdvancedNodes';
import { SandboxDuelExportModal } from './SandboxDuelExportModal';
import { SandboxDuelLaunchButton } from './SandboxDuelLaunchButton';
import { SaveBuildDialogBar } from './SaveBuildDialogBar';
import type { SavedCustomBuild } from './savedBuildsStore';
import { useSandboxDuelModal } from './useSandboxDuelModal';

const RES4 = ['food', 'wood', 'gold', 'stone'] as const;
const RES_SHORT = { food: '食', wood: '木', gold: '金', stone: '石' } as const;
const fmt = (t: number | null) => (t === null ? '不适用' : `约 ${mmss(t)}`);

/** 实算结果、异常诊断、四格摘要、条件石料轨与步骤明细。 */
export function CustomBuildResult({
  draft,
  result,
  baseline,
  recommendations,
  shareQuery,
  core,
  ctx,
  snapshotLookup,
  hasInvalidSplitInput,
  hasInvalidHarassment = false,
  hasInvalidHorizon = false,
  suppressAlert = false,
  renderSnapshotActions,
  updateOverrides,
  resetOverrides,
  markSplitInvalid,
  setStep,
  onEdit,
  onLockToAb,
  onCompareBaseline,
  onBuildSaved,
}: {
  draft: CustomBuildDraft;
  result: CustomBuildPlanResult;
  baseline: CustomBuildPlanResult;
  recommendations: BaselineRecommendations;
  shareQuery: string;
  core: Core;
  ctx: PlannerContext;
  snapshotLookup?: SandboxSnapshotLookup;
  hasInvalidSplitInput: boolean;
  hasInvalidHarassment?: boolean;
  hasInvalidHorizon?: boolean;
  suppressAlert?: boolean;
  renderSnapshotActions?: (ctx: { atSec: number; snapshot: SandboxTimeSnapshot }) => ReactNode;
  updateOverrides: (patch: Partial<Overrides>, message?: string) => void;
  resetOverrides: () => void;
  markSplitInvalid: (phase: string, message: string | null) => void;
  setStep: (step: number | null) => void;
  onEdit: () => void;
  onLockToAb?: () => void;
  onCompareBaseline?: () => void;
  onBuildSaved: (item: SavedCustomBuild, meta: { overwritten: boolean; memoryFallback: boolean; total: number }) => void;
}) {
  const timeline = result.timeline ?? null;
  const order = result.order ?? result.bestAttempt?.order ?? null;
  const unitNames = useMemo(() => Object.fromEntries(core.units.map((u) => [String(u.id), u.zh])), [core]);
  const v = useMemo(() => (timeline ? buildView(timeline, (id) => unitNames[id] ?? id) : null), [timeline, unitNames]);
  const [showAssume, setShowAssume] = useState(false);
  const [saveOpen, setSaveOpen] = useState(false);
  const [saveFeedback, setSaveFeedback] = useState<string | null>(null);
  const duel = useSandboxDuelModal();
  const blocked = result.status !== 'feasible' || hasInvalidSplitInput || hasInvalidHarassment || hasInvalidHorizon;
  const share = useShareLink({ stateKey: shareQuery, maxLength: 1000, successMessage: '链接已复制' });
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
  const timing = targetAgeTiming(result);
  const ageView = v?.ages.find((x) => x.age === (goal.targetAge === 2 ? 'feudal' : goal.targetAge === 3 ? 'castle' : 'imperial'));
  const milestone = result.milestones;
  const heavyEvents = (result.trace?.buildingEvents ?? []).filter((x) => [82, 109, 1251].includes(x.building));
  const builders = heavyEvents[0]?.builders ?? 0;
  const buildSeconds = heavyEvents[0] ? Math.round(heavyEvents[0].doneAt - heavyEvents[0].startedAt) : 0;
  const firstMilitary = draft.militaryProduction[0];
  const firstUnitZh = firstMilitary ? (core.unitById[firstMilitary.unitId]?.zh ?? '兵种') : '兵种';
  const sumT = v ? summaryText(v.top, targetZh) : { main: '没有卡点', sub: '' };
  const civ = civByEn(goal.civ);
  const degraded = result.civSupport && !result.civSupport.supported;
  const bonusCount = timeline?.bonusVillagerEvents?.reduce((s, x) => s + x.count, 0) ?? 0;
  const walkLabel = draft.dist === 2 ? '近 2 格' : draft.dist === 4 ? '中 4 格' : draft.dist === 7 ? '远 7 格' : `${draft.dist} 格`;
  const houseLabel = timeline?.noHouses || goal.civ === 'Huns' ? '匈奴不需要' : draft.house ? '开' : '关';
  const hasOverrides = hasCustomOverrides(draft.overrides);
  const overrideCount = countDraftOverrides(draft.overrides);
  const calcBasisLabel = overrideCount > 0 ? `自由推演 · 含手动微调（${overrideCount} 项）` : '自由推演 · 引擎求解';
  const mapModel = draft.mapId ? getMapPhysicalModel(draft.mapId) : null;
  const herdPreset = mapModel && hasMapHerdChoice(mapModel) ? resolveMapHerdPreset(mapModel, draft.herd) : null;
  const mineReport = useMemo(() => {
    if (!mapModel || !timeline?.mineralExtraction) return null;
    const observationEndAt = result.trace?.observationEndAt ?? timeline.steps.at(-1)?.doneAt ?? 0;
    const landingMiners = result.milestones?.landingVillagers ?? result.steadyState?.landingVillagers;
    return evaluateBuildMineDepletion({
      mapId: mapModel.mapId,
      mapName: mapModel.name,
      extraction: timeline.mineralExtraction,
      allowExtrapolation: true,
      observationEndAt,
      landingMiners,
      grossDrainPerVilPerMin: result.steadyState?.mineGrossDrainPerVilPerMin,
    });
  }, [mapModel, timeline, result]);
  const depletedSteps = useMemo(() => {
    if (!mineReport) return undefined;
    const goldStep = mineReport.gold.status === 'depleted' ? mineReport.gold.depletedStep : null;
    const stoneStep = mineReport.stone.status === 'depleted' ? mineReport.stone.depletedStep : null;
    return goldStep !== null || stoneStep !== null ? { goldStep, stoneStep, isOpenMap: mapModel?.topology.enclosedKind === 'open' } : undefined;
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
    return RES4.filter((r) => totals[r] > 0)
      .map((r) => `${totals[r]}${RES_SHORT[r]}`)
      .join(' ');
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
    if (event.key === 'Escape') {
      event.preventDefault();
      setStep(null);
      return;
    }
    if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    event.preventDefault();
    const next = Math.max(0, Math.min(order.steps.length - 1, index + (event.key === 'ArrowRight' ? 1 : -1)));
    document.querySelector<HTMLButtonElement>(chart ? `[data-node="${next}"]` : `[data-step="${next}"] .tl-step`)?.focus();
  };
  const nodeLabel = (i: number) => {
    const step = timeline?.steps[i];
    const note = order?.steps[i]?.note ?? '';
    return [String(i + 1), step ? `约 ${mmss(rowTime(step))}` : '', note].filter(Boolean).join(' ');
  };
  const horizonEndSnap = useMemo(() => {
    if (!timeline?.macroTrace) return null;
    return extractSandboxSnapshotAt(timeline, timeline.macroTrace.horizonSec, { lookup: snapshotLookup, civ: goal.civ });
  }, [timeline, snapshotLookup, goal.civ]);
  const shareDescribed = blocked ? 'cbo-share-disabled-note' : undefined;

  return (
    <section className="cbo-result" aria-labelledby="cbo-result-heading">
      <header className="cbo-result-head ds-row-wrap">
        <div>
          <h3 id="cbo-result-heading" tabIndex={-1}>
            {civ?.zh ?? '通用'} · {targetZh}自定义开局
          </h3>
          <p className="note">
            {mapModel && (
              <>
                {mapModel.name} 1v1 · {BUILD_MAP_TIER_LABELS[draft.tier]} ·{' '}
                {herdPreset && (
                  <>
                    <span className="num nw">{herdPreset.shortLabelZh}</span> ·{' '}
                  </>
                )}
              </>
            )}
            数据 <span className="num nw">DE {__DATA_SOURCES__.patch.build}</span> · 走距 <span className="num nw">{walkLabel}</span> ·{' '}
            <span className="num nw">{draft.deer} 鹿</span> · 自动造房 {houseLabel}
          </p>
        </div>
        <span className="cbo-basis-badge ds-field-label" data-testid="cbo-calc-basis">
          {calcBasisLabel}
        </span>
        <span className={`cbo-status ${result.status === 'feasible' ? 'is-good' : 'is-bad'}`}>
          {result.status === 'feasible' ? '实算可行' : '未通过可行性门槛'}
        </span>
        <div className="cbo-actions">
          {onLockToAb && (
            <button type="button" className="cbo-primary-sm" disabled={blocked} onClick={onLockToAb} data-testid="cbo-lock-ab">
              <Icon name="scale" /> 锁定为基线 A 发起 A/B 实验
            </button>
          )}
          <button type="button" onClick={onEdit}>
            修改目标
          </button>
          <button type="button" className="cbo-save-trigger" onClick={() => setSaveOpen((x) => !x)}>
            <Icon name="scroll" /> 保存方案
          </button>
          {!timeline?.macroTrace && (
            <SandboxDuelLaunchButton
              testId="cbo-steady-duel-btn"
              variant="action"
              label="取某时刻部队送入单位 PK"
              disabled={blocked || !timeline}
              onOpen={(el) => duel.openAt(el)}
            />
          )}
          <button type="button" className="cbo-copy" disabled={blocked} aria-describedby={shareDescribed} onClick={copy}>
            <Icon name="copy" /> 复制链接
          </button>
        </div>
      </header>
      {saveOpen && (
        <SaveBuildDialogBar
          draft={draft}
          defaultName={`${civ?.zh ?? '通用'} ${targetZh}自定义`}
          onClose={() => setSaveOpen(false)}
          onSaved={(item, meta) => {
            setSaveFeedback(
              meta.memoryFallback
                ? `已将「${item.name}」暂存至当前会话内存（本地存储受限，刷新后将丢失）。`
                : meta.overwritten
                  ? `已覆盖保存「${item.name}」（共 ${meta.total} 套收藏）。`
                  : `已保存「${item.name}」至本地收藏（共 ${meta.total} 套）。`,
            );
            onBuildSaved(item, meta);
          }}
        />
      )}
      {saveFeedback && (
        <p className="cbo-share-status" role="status">
          {saveFeedback}
        </p>
      )}
      {blocked && (
        <p id="cbo-share-disabled-note" className="note">
          {hasInvalidHorizon
            ? '推演观察终点参数有误，修正后可复制分享链接。'
            : hasInvalidHarassment
              ? '外部骚扰参数有误，修正后可复制分享链接。'
              : '当前方案阻断不可行，修正约束后可复制分享链接。'}
        </p>
      )}
      {share.status && (
        <p {...share.statusProps} className="cbo-share-status">
          {share.status}
        </p>
      )}
      {share.manualLink && <textarea aria-label="手动复制开局链接" readOnly value={share.manualLink} onFocus={(e) => e.currentTarget.select()} />}

      {degraded && (
        <div className="cbo-banner is-warn ds-row" role="status">
          <Icon name="triangle-alert" />
          <span>
            {(civ?.zh ?? goal.civ) +
              '部分经济机制未计入模拟（按通用经济估算）。未计入：' +
              result.civSupport!.reasons.join('；') +
              '。仍成立：' +
              result.civSupport!.stillValidNotes.join('；')}
          </span>
        </div>
      )}
      {result.status !== 'feasible' && (
        <div className="cbo-banner is-alert ds-row" role={suppressAlert ? 'status' : 'alert'}>
          <Icon name="circle-alert" />
          <div>
            <strong>
              {result.status === 'invalid_goal' ? '当前目标配置存在冲突，无法求解' : `当前约束下无法生成可行开局（已尝试 ${result.iterations} 轮收敛）`}
            </strong>
            <p>用户微调锁定的参数不会被静默覆盖；请放宽约束或恢复引擎推荐值。</p>
            <ul>
              {(result.errors.length ? result.errors.map((x) => x.messageZh) : result.blockers.map((x) => `${x.reasonZh} ${x.suggestionZh}`))
                .slice(0, 5)
                .map((x) => (
                  <li key={x}>{x}</li>
                ))}
            </ul>
            <div className="cbo-banner-actions ds-wrap">
              <button type="button" onClick={onEdit}>
                返回修改目标
              </button>
              {hasOverrides && (
                <button type="button" onClick={resetOverrides}>
                  恢复引擎推荐值
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {v && timeline && order && (
        <>
          {result.status !== 'feasible' && <p className="cbo-best-attempt">未通过可行性门槛（仅供排查卡点）</p>}
          <div className="cbo-summary-grid ds-grid-2-sm">
            <section>
              <h4>到达{targetZh}</h4>
              <strong className="num nw">{fmt(timing.at)}</strong>
              {ageView && rangeText(ageView.reachAt, ageView.errSec) && (
                <span>
                  误差带 <span className="num nw">{rangeText(ageView.reachAt, ageView.errSec)}</span>
                </span>
              )}
              <span>
                点{targetZh} <span className="num nw">{timing.clickPop?.villagers ?? '?'} 村民</span>
              </span>
              <span>
                总人口 <span className="num nw">{timing.clickPop?.totalPop ?? '?'}</span>
                {timing.clickPop && timing.clickPop.military > 1 ? (
                  <>
                    （含 <span className="num nw">{timing.clickPop.military} 军事</span>，含 <span className="num nw">1 斥候</span>）
                  </>
                ) : (
                  <>
                    （含 <span className="num nw">1 斥候</span>）
                  </>
                )}
              </span>
            </section>
            <section>
              <h4>落地里程碑</h4>
              <span>
                备齐开工{buildingCostSummary ? `（${buildingCostSummary}）` : ''} <span className="num nw">{fmt(milestone?.milestonesStartedAt ?? null)}</span>
              </span>
              <span>
                {builders ? (
                  <>
                    <span className="num nw">{builders} 民</span>施工竣工（<span className="num nw">{buildSeconds} 秒</span>）{' '}
                    <span className="num nw">{fmt(milestone?.milestonesCompletedAt ?? null)}</span>
                  </>
                ) : (
                  '施工竣工：不适用'
                )}
              </span>
              <span>
                {firstMilitary ? (
                  <>
                    首{firstUnitZh}与<span className="num nw">连续 3 批</span> <span className="num nw">{fmt(milestone?.firstUnitDoneAt ?? null)}</span>
                  </>
                ) : (
                  '持续产兵：不适用'
                )}
              </span>
            </section>
            <section>
              <h4>主要卡点与闲置</h4>
              {v.top ? (
                <button type="button" className="tl-jump" onClick={() => jump(v.top!.step)}>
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
              <h4>落地稳态分民核对</h4>
              <span>
                目标稳态 <span className="num nw">{RES4.map((r) => result.steadyState?.requiredVillagersCeil[r] ?? 0).join('/')}</span>
              </span>
              <span>
                末步实算 <span className="num nw">{RES4.map((r) => result.steadyState?.landingVillagers[r] ?? 0).join('/')}</span>
              </span>
              <span className={`cbo-status ${result.steadyState?.coversSteadySpend ? 'is-good' : 'is-bad'}`}>
                {result.steadyState?.coversSteadySpend ? '已接轨' : '存在缺口'}
              </span>
            </section>
          </div>
          {horizonEndSnap && timeline.macroTrace && (
            <section className="cbo-horizon-snap ds-card ds-grid" aria-labelledby="cbo-horizon-snap-title" data-testid="cbo-horizon-snap">
              <div className="cbo-horizon-snap-head ds-row-wrap">
                <h4 id="cbo-horizon-snap-title">
                  <Icon name="trending-up" />
                  <span>
                    中前期纵深终点快照（<span className="num nw">约 {formatClockSec(horizonEndSnap.atSec)}</span>）
                  </span>
                </h4>
                <div className="sbx-slot-actions ds-row-wrap" data-slot="result-snapshot-actions">
                  {renderSnapshotActions ? (
                    renderSnapshotActions({ atSec: horizonEndSnap.atSec, snapshot: horizonEndSnap })
                  ) : (
                    <SandboxDuelLaunchButton
                      testId="cbo-horizon-duel-btn"
                      sec={horizonEndSnap.atSec}
                      labelPrefix="将"
                      labelSuffix="部队送入单位 PK"
                      disabled={blocked}
                      onOpen={(el) => duel.openAt(el, horizonEndSnap.atSec)}
                    />
                  )}
                </div>
              </div>
              <dl className="cbo-horizon-snap-grid ds-grid-2-sm">
                <div className="cbo-horizon-snap-item ds-subcard">
                  <dt>终点活村民与运行 TC</dt>
                  <dd>
                    <span className="num nw">{horizonEndSnap.villagers.alive} 民</span> · <span className="num nw">{horizonEndSnap.activeTcCount} TC</span>
                  </dd>
                  <dd className="cbo-horizon-snap-sub">
                    食/木/金/石/建{' '}
                    <span className="num nw">
                      {horizonEndSnap.villagers.byTask.food}/{horizonEndSnap.villagers.byTask.wood}/{horizonEndSnap.villagers.byTask.gold}/
                      {horizonEndSnap.villagers.byTask.stone}/{horizonEndSnap.villagers.byTask.build}
                    </span>
                  </dd>
                </div>
                <div className="cbo-horizon-snap-item ds-subcard">
                  <dt>累计毛采集（第 1 层）</dt>
                  <dd className="num nw">{symmetricRound(total4Stock(horizonEndSnap.economy.cumulativeGathered)).toLocaleString('en-US')}</dd>
                  <dd className="cbo-horizon-snap-sub">
                    当刻可用库存 <span className="num nw">{symmetricRound(total4Stock(horizonEndSnap.economy.stock)).toLocaleString('en-US')}</span>
                  </dd>
                </div>
                <div className="cbo-horizon-snap-item ds-subcard">
                  <dt>扣除扩张净盈余（第 3 层）</dt>
                  <dd className="num nw">{symmetricRound(netEcoSurplusOf(horizonEndSnap.economy)).toLocaleString('en-US')}</dd>
                  <dd className="cbo-horizon-snap-sub">
                    经济投入 <span className="num nw">{symmetricRound(total4Stock(horizonEndSnap.economy.spentEco)).toLocaleString('en-US')}</span> · 自动新田{' '}
                    <span className="num nw">{timeline.macroTrace.autoFarmsBuilt}</span> / 补房{' '}
                    <span className="num nw">{timeline.macroTrace.autoHousesBuilt}</span>
                  </dd>
                </div>
                <div className="cbo-horizon-snap-item ds-subcard">
                  <dt>终点已成军战斗部队</dt>
                  <dd>
                    {horizonEndSnap.army.length > 0
                      ? horizonEndSnap.army.map((r, idx) => (
                          <span key={r.unitId}>
                            {idx > 0 ? '、' : ''}
                            {core.unitById[r.unitId]?.zh ?? `单位 ${r.unitId}`} <span className="num nw">×{r.count}</span>
                          </span>
                        ))
                      : '无战斗成军'}
                  </dd>
                  <dd className="cbo-horizon-snap-sub">
                    军事投入 <span className="num nw">{symmetricRound(total4Stock(horizonEndSnap.economy.spentMilitary)).toLocaleString('en-US')}</span>
                  </dd>
                </div>
              </dl>
            </section>
          )}
          {mineReport && <BuildMineDepletionCard report={mineReport} tier={draft.tier} allowExtrapolation />}
          <ResultAdvancedNodes result={result} timeline={timeline} core={core} />
          {result.feasibilityNotes.length > 0 && (
            <ol className="cbo-turning ds-grid-sm">
              {result.feasibilityNotes.slice(0, 3).map((x) => (
                <li key={x}>{x}</li>
              ))}
            </ol>
          )}
          <CustomBuildOverrides
            draft={draft}
            result={result}
            baseline={baseline}
            recommendations={recommendations}
            ctx={ctx}
            core={core}
            updateOverrides={updateOverrides}
            resetOverrides={resetOverrides}
            markSplitInvalid={markSplitInvalid}
          />
          {timeline.harassmentReport && !hasInvalidHarassment && (
            <HarassmentReceiptStrip
              report={timeline.harassmentReport}
              replayedLockedBaseline={Boolean(result.replayedLockedBaseline)}
              onCompareBaseline={onCompareBaseline}
            />
          )}
          <TimelineChart v={v} tl={timeline} selectedStep={draft.step} showAssume={showAssume} setShowAssume={setShowAssume} chartMode="custom" />
          <TimelineSteps
            bo={order}
            tl={timeline}
            v={v}
            q={{ bo: null, civ: draft.civ, dist: draft.dist, house: draft.house, step: draft.step, variant: null }}
            noHouses={timeline.noHouses}
            noNeedZh="匈奴不需要"
            hint={null}
            hideHint={() => undefined}
            nodeLabel={nodeLabel}
            roam={roam}
            jump={jump}
            set={(key, value) => key === 'step' && setStep(value === null ? null : Number(value) - 1)}
            depletedSteps={depletedSteps}
          />
          <p className="cbo-provenance ds-muted-xs">
            目标导向求解引擎实时推算 · 数据版本 <span className="num nw">DE {__DATA_SOURCES__.patch.build}</span> ·
            含自然食物腐损与多人施工模型假设。同一构建与同一数据版本下，分享链接可完整重现当前配置与实算时间线；跨补丁不承诺秒数一致。
          </p>
          <div className="cbo-mobile-actions">
            {onLockToAb && (
              <button type="button" disabled={blocked} onClick={onLockToAb}>
                <Icon name="scale" /> 发起 A/B 实验
              </button>
            )}
            <button type="button" onClick={onEdit}>
              改目标
            </button>
            <button type="button" onClick={() => setSaveOpen(true)}>
              保存方案
            </button>
            <button type="button" disabled={blocked} aria-describedby={shareDescribed} onClick={copy}>
              <Icon name="copy" /> 复制链接
            </button>
          </div>
        </>
      )}
      {duel.open && timeline && (
        <SandboxDuelExportModal
          {...duel.modalProps}
          mode="single"
          core={core}
          trees={ctx.trees}
          lookup={snapshotLookup ?? {}}
          timelineA={timeline}
          civA={goal.civ}
          labelA={`${civ?.zh ?? '通用'} · ${targetZh}自定义开局`}
        />
      )}
    </section>
  );
}
