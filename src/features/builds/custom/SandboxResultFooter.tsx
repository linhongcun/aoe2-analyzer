/** 沙盘方案阅读视图底部：状态横幅、延展终点折叠快照卡（严守黑森林无 PK 按钮）与移动端单底栏。 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Core } from '../../../data';
import type { MapPhysicalModel } from '../../../domain/mapModel';
import { evaluateBuildMineDepletion } from '../../../domain/buildMineDepletion';
import type { BuildTimeline } from '../../../domain/buildSim';
import { isKhmerCiv } from '../../../domain/buildSimFarmRings';
import type { CustomBuildPlanResult, StartOverrideField } from '../../../domain/customBuildPlanner';
import {
  formatCampZoneNameZh,
  formatWholeClockMmSs,
  runWoodlineCounterfactual,
  summarizeWoodlineChipText,
  type WoodlineCounterfactualResult,
} from '../../../domain/sandboxCounterfactual';
import { formatSandboxClock } from '../../../domain/sandboxDuelCore';
import { netEcoSurplusOf, symmetricRound, total4Stock, type SandboxTimeSnapshot } from '../../../domain/sandboxSnapshot';
import { Icon } from '../../../shared/ui/Icon';
import { hasCustomOverrides, type CustomBuildDraft } from './customBuildCodec';
import { ZeroTcNoLegalActionCard } from './OpeningLedgerSection';
import type { PlannerContext } from './plannerAdapter';
import { localizeBlockerText } from './sandboxBlockerCopy';
import { SandboxDuelLaunchButton } from './SandboxDuelLaunchButton';
import { RES4, RES_SHORT, SandboxStaleBanner } from './sandboxUiParts';

const fmtInt = (n: number) => symmetricRound(n).toLocaleString('en-US');
const isNonNeg = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;

export function summarizeDraftBuildingCost(buildings: CustomBuildDraft['buildings'], core: Core): string {
  const totals = { food: 0, wood: 0, gold: 0, stone: 0 };
  for (const row of buildings) {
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
}

export function evaluateSandboxMineDepletion(mapModel: MapPhysicalModel | null, timeline: BuildTimeline | null, result: CustomBuildPlanResult) {
  if (!mapModel || !timeline?.mineralExtraction) return { mineReport: null, depletedSteps: undefined };
  const mineReport = evaluateBuildMineDepletion({
    mapId: mapModel.mapId,
    mapName: mapModel.name,
    extraction: timeline.mineralExtraction,
    allowExtrapolation: true,
    observationEndAt: result.trace?.observationEndAt ?? timeline.steps.at(-1)?.doneAt ?? 0,
    landingMiners: result.milestones?.landingVillagers ?? result.steadyState?.landingVillagers,
    grossDrainPerVilPerMin: result.steadyState?.mineGrossDrainPerVilPerMin,
  });
  const goldStep = mineReport.gold.status === 'depleted' ? mineReport.gold.depletedStep : null;
  const stoneStep = mineReport.stone.status === 'depleted' ? mineReport.stone.depletedStep : null;
  const depletedSteps =
    goldStep !== null || stoneStep !== null
      ? { goldStep, stoneStep, isOpenMap: mapModel.topology.enclosedKind === 'open', enclosedKind: mapModel.topology.enclosedKind }
      : undefined;
  return { mineReport, depletedSteps };
}

export function SandboxResultBanners(props: {
  readonly draft: CustomBuildDraft;
  readonly result: CustomBuildPlanResult;
  readonly civZh: string;
  readonly isBfTrial: boolean;
  readonly isDirty: boolean;
  readonly isSolving: boolean;
  readonly solverError: boolean;
  readonly hasInvalidHorizon: boolean;
  readonly previewOk: boolean;
  readonly blocked: boolean;
  readonly canRegenerate: boolean;
  readonly suppressAlert: boolean;
  readonly outOfRangeNotice: string | null;
  readonly shareStatus: string;
  readonly shareStatusProps: Record<string, unknown>;
  readonly shareManualLink: string | null;
  readonly onGenerate?: () => void;
  readonly onEdit: () => void;
  readonly onResetOverrides: () => void;
  readonly onAdjustStartField?: (field: StartOverrideField) => void;
  readonly onRecoverStandard?: (el: HTMLElement | null) => void;
}) {
  const { draft, result, civZh, isBfTrial, isDirty, isSolving, solverError, hasInvalidHorizon, previewOk, blocked, canRegenerate, suppressAlert, outOfRangeNotice, shareStatus, shareStatusProps, shareManualLink, onGenerate, onEdit, onResetOverrides, onAdjustStartField, onRecoverStandard } = props;
  const wasInfeasible = result.status !== 'feasible';
  const staleTitle = wasInfeasible ? '上方条件已变更，下方旧方案未通过可行性门槛' : '条件已变更，旧结果已过期。';
  const staleBody = hasInvalidHorizon
    ? '观察终点有误。请修正分钟数后重新生成。导出与微调已暂停。'
    : !previewOk
      ? '当前上方配置存在冲突，请先修正目标配置后再重新生成；导出与微调已暂停。'
      : wasInfeasible
        ? '已暂停导出与结果内恢复操作，点击重新生成以验证修改后的条件是否可行。'
        : '刷新会还原链接中的方案。';
  const blockedNote = isSolving
    ? isBfTrial ? '正在按当前配置实算，完成前暂停复制链接。' : '正在按当前配置实算，完成前暂停复制链接与单位 PK。'
    : solverError
      ? isBfTrial ? '试算失败，重试成功前暂停复制链接。' : '方案生成失败，重试成功前暂停复制链接与单位 PK。'
      : hasInvalidHorizon ? '推演观察终点参数有误，修正后可复制分享链接。' : '当前方案阻断不可行，修正约束后可复制分享链接。';

  return (
    <>
      {outOfRangeNotice && (
        <p className="cbo-banner is-link ds-row" role="status" data-testid="sbx-step-out-of-range">
          <Icon name="info" />
          <span>{outOfRangeNotice}</span>
        </p>
      )}
      {isDirty && (
        <SandboxStaleBanner
          title={staleTitle}
          body={staleBody}
          bodyId="cbo-share-disabled-note"
          buttonLabel={isSolving ? '正在实算…' : '重新生成方案'}
          disabled={!canRegenerate}
          ariaDescribedBy={!canRegenerate ? 'cbo-share-disabled-note' : undefined}
          onRegenerate={onGenerate}
        />
      )}
      {!isDirty && blocked && <p id="cbo-share-disabled-note" className="note">{blockedNote}</p>}
      {!isDirty && !blocked && shareStatus && <p {...shareStatusProps} className="cbo-share-status">{shareStatus}</p>}
      {!isDirty && !blocked && shareManualLink && (
        <textarea aria-label="手动复制开局链接" readOnly value={shareManualLink} onFocus={(e) => e.currentTarget.select()} />
      )}
      {result.civSupport && !result.civSupport.supported && (
        <div className="cbo-banner is-warn ds-row" role="status">
          <Icon name="triangle-alert" />
          <span>{`${civZh}部分经济机制未计入模拟（按通用经济估算）。未计入：${result.civSupport.reasons.join('；')}。仍成立：${result.civSupport.stillValidNotes.join('；')}`}</span>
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
            <strong>{result.status === 'invalid_goal' ? '当前目标配置存在冲突，无法求解' : `已尝试 ${result.iterations} 轮，未找到可行方案。仅供排查卡点。`}</strong>
            <p>用户微调锁定的参数不会被静默覆盖；请放宽约束或恢复引擎推荐值。</p>
            <ul>
              {(result.errors.length ? result.errors.map((x) => x.messageZh) : result.blockers.map((x) => `${x.reasonZh} ${x.suggestionZh}`)).slice(0, 5).map((x) => (
                <li key={x}>{localizeBlockerText(x)}</li>
              ))}
            </ul>
            <div className="cbo-banner-actions ds-wrap">
              <button type="button" onClick={onEdit}>返回修改目标</button>
              {hasCustomOverrides(draft.overrides) && (
                <button type="button" disabled={isDirty} aria-describedby={isDirty ? 'cbo-share-disabled-note' : undefined} onClick={onResetOverrides}>
                  恢复引擎推荐值
                </button>
              )}
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}

function buildHorizonActionParts(timeline: BuildTimeline): { readonly text: string; readonly hasData: boolean } {
  const mt = timeline.macroTrace;
  if (!mt) return { text: '营地动作未知', hasData: false };
  const autoCamps = isNonNeg(mt.autoCampsBuilt) ? Math.floor(mt.autoCampsBuilt) : null;
  const refreshes = isNonNeg(mt.woodlineRefreshes) ? Math.floor(mt.woodlineRefreshes) : null;
  const muleRelocs = isNonNeg(mt.muleRelocations) ? Math.floor(mt.muleRelocations) : null;
  if (autoCamps === null && refreshes === null && muleRelocs === null) return { text: '营地动作未知', hasData: false };
  const parts: string[] = [];
  if ((autoCamps ?? 0) > 0) parts.push(`增营 ${autoCamps}`);
  if ((refreshes ?? 0) > 0) parts.push(`刷新 ${refreshes}`);
  if ((muleRelocs ?? 0) > 0) parts.push(`骡车前移 ${muleRelocs}`);
  return { text: parts.length > 0 ? parts.join(' / ') : '无自动营地动作', hasData: true };
}

function buildHorizonFarmChipText(timeline: BuildTimeline): string {
  const fs = timeline.macroTrace?.farmRingSummary;
  if (!fs) return '在岗农田未知';
  if (fs.activeFarmers <= 0) return '当前无在岗农田';
  return `在岗农田 1圈 ${fs.ringCounts[0]} / 2圈 ${fs.ringCounts[1]} / 3圈 ${fs.ringCounts[2]}`;
}

function fmtSignedInt(val: number): string {
  const rounded = symmetricRound(val);
  if (rounded === 0) return '0';
  return rounded > 0 ? `+${rounded.toLocaleString('en-US')}` : `−${Math.abs(rounded).toLocaleString('en-US')}`;
}

function buildHorizonPhase2Counts(timeline: BuildTimeline) {
  const mt = timeline.macroTrace;
  if (!mt || isKhmerCiv(timeline.civ)) return [];
  if (!isNonNeg(mt.autoFarmAnchorsBuilt)) return [{ key: 'farm-anchor', testId: 'cbo-horizon-farm-anchors', text: '补农田交存点 缺记录' }];
  const n = Math.floor(mt.autoFarmAnchorsBuilt);
  return n > 0 ? [{ key: 'farm-anchor', testId: 'cbo-horizon-farm-anchors', text: `补农田交存点 ${n} 座` }] : [];
}

export function SandboxHorizonSnapCard({
  horizonEndSnap,
  timeline,
  core,
  result,
  ctx,
  resultGeneration,
  configKey,
  isBfTrial,
  blocked,
  shareDescribed,
  renderSnapshotActions,
  onOpenDuelEndpoint,
}: {
  readonly horizonEndSnap: SandboxTimeSnapshot;
  readonly timeline: BuildTimeline;
  readonly core: Core;
  readonly result?: CustomBuildPlanResult;
  readonly ctx?: PlannerContext;
  readonly resultGeneration?: number;
  readonly configKey?: string;
  readonly isBfTrial: boolean;
  readonly blocked: boolean;
  readonly shareDescribed: string | undefined;
  readonly renderSnapshotActions?: (ctx: { atSec: number; snapshot: SandboxTimeSnapshot }) => ReactNode;
  readonly onOpenDuelEndpoint: (el: HTMLElement | null) => void;
}) {
  const cacheKey = `${resultGeneration ?? 0}|${configKey ?? ''}`;
  const reqIdRef = useRef(0);
  const rafRef = useRef<number | null>(null);
  const headingRef = useRef<HTMLElement | null>(null);
  const [openKey, setOpenKey] = useState<string | null>(null);
  const cfOpen = !blocked && openKey === cacheKey;
  const [cfState, setCfState] = useState<{
    readonly key: string;
    readonly status: 'idle' | 'loading' | 'done' | 'error';
    readonly data: WoodlineCounterfactualResult | null;
  }>({ key: cacheKey, status: 'idle', data: null });

  const activeCf = !blocked && cfState.key === cacheKey ? cfState : { key: cacheKey, status: 'idle' as const, data: null };

  useEffect(() => {
    return () => {
      reqIdRef.current += 1;
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, [cacheKey, blocked]);

  if (!timeline.macroTrace) return null;
  const phase2Counts = buildHorizonPhase2Counts(timeline);
  const tasks = horizonEndSnap.villagers.byTask;
  const woodChip = summarizeWoodlineChipText(timeline.macroTrace.woodlineEndZones);
  const actionChip = buildHorizonActionParts(timeline);
  const farmChip = buildHorizonFarmChipText(timeline);

  const runAttribution = (focusOnDone = false) => {
    if (blocked || !result || !ctx || activeCf.status === 'loading') return;
    const myReq = ++reqIdRef.current;
    const myKey = cacheKey;
    setCfState({ key: myKey, status: 'loading', data: null });
    if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = null;
        if (reqIdRef.current !== myReq) return;
        try {
          const out = runWoodlineCounterfactual({ ctx, result, timeline });
          if (reqIdRef.current !== myReq) return;
          setCfState({ key: myKey, status: 'done', data: out });
          if (focusOnDone) headingRef.current?.focus({ preventScroll: true });
        } catch {
          if (reqIdRef.current !== myReq) return;
          setCfState({ key: myKey, status: 'error', data: null });
        }
      });
    });
  };

  const handleToggleDetails = (nextOpen: boolean) => {
    setOpenKey(nextOpen ? cacheKey : null);
    if (nextOpen && !blocked && activeCf.status === 'idle') runAttribution(false);
  };

  const cfData = activeCf.data;
  const mt = timeline.macroTrace;
  const endZones = cfData?.endZones ?? mt.woodlineEndZones ?? [];

  return (
    <section className="cbo-horizon-snap ds-card ds-grid" aria-labelledby="cbo-horizon-snap-title" data-testid="cbo-horizon-snap">
      <div className="cbo-horizon-snap-head ds-row-wrap">
        <h4 id="cbo-horizon-snap-title">
          <Icon name="trending-up" />
          <span>延展终点 · <span className="num nw">{formatSandboxClock(horizonEndSnap.atSec)}</span></span>
        </h4>
        {(renderSnapshotActions || !isBfTrial) && (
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
                ariaDescribedBy={shareDescribed}
                onOpen={onOpenDuelEndpoint}
              />
            )}
          </div>
        )}
      </div>
      <details className="sbx-horizon-details">
        <summary data-testid="sbx-horizon-snap-toggle">
          <span>查看终点快照</span>
          <Icon name="chevron-down" />
        </summary>
        <dl className="cbo-horizon-snap-grid ds-grid-2-sm">
          <div className="cbo-horizon-snap-item ds-subcard">
            <dt>村民与城镇中心</dt>
            <dd><span className="num nw">{horizonEndSnap.villagers.alive} 民</span> · <span className="num nw">{horizonEndSnap.activeTcCount} TC</span></dd>
            <dd className="cbo-horizon-snap-sub">食/木/金/石/建 <span className="num nw">{`${tasks.food}/${tasks.wood}/${tasks.gold}/${tasks.stone}/${tasks.build}`}</span></dd>
          </div>
          <div className="cbo-horizon-snap-item ds-subcard">
            <dt>累计总采集</dt>
            <dd className="num nw">{fmtInt(total4Stock(horizonEndSnap.economy.cumulativeGathered))}</dd>
            <dd className="cbo-horizon-snap-sub">终点可用库存 <span className="num nw">{fmtInt(total4Stock(horizonEndSnap.economy.stock))}</span></dd>
          </div>
          <div className="cbo-horizon-snap-item ds-subcard">
            <dt>扣除经济投入后净余</dt>
            <dd className="num nw">{fmtInt(netEcoSurplusOf(horizonEndSnap.economy))}</dd>
            <dd className="cbo-horizon-snap-sub cbo-horizon-snap-eco-sub" data-testid="cbo-horizon-eco-sub">
              <span className="cbo-horizon-snap-group">经济投入 <span className="num nw">{fmtInt(total4Stock(horizonEndSnap.economy.spentEco))}</span></span>
              <span className="cbo-horizon-snap-group cbo-horizon-snap-counts">
                <span className="num nw">新田 {mt.autoFarmsBuilt}</span>
                <span className="num nw">补房 {mt.autoHousesBuilt}</span>
              </span>
              {phase2Counts.length > 0 && (
                <span className="cbo-horizon-snap-group cbo-horizon-snap-counts" data-testid="cbo-horizon-phase2-counts">
                  {phase2Counts.map((item) => <span key={item.key} className="num nw" data-testid={item.testId}>{item.text}</span>)}
                </span>
              )}
            </dd>
          </div>
          <div className="cbo-horizon-snap-item ds-subcard">
            <dt>已成军部队</dt>
            <dd>
              {horizonEndSnap.army.length > 0
                ? horizonEndSnap.army.map((r, i) => (
                    <span key={r.unitId}>{i > 0 ? '、' : ''}{core.unitById[r.unitId]?.zh ?? `单位 ${r.unitId}`} <span className="num nw">×{r.count}</span></span>
                  ))
                : '无战斗成军'}
            </dd>
            <dd className="cbo-horizon-snap-sub">军事投入 <span className="num nw">{fmtInt(total4Stock(horizonEndSnap.economy.spentMilitary))}</span></dd>
          </div>
        </dl>
      </details>

      <div className="sbx-bill-chips" data-testid="sbx-bill-chips">
        <span className="sbx-bill-chip num nw" data-testid="sbx-bill-woodline">
          <Icon name="tree-deciduous" />
          <span>{woodChip}</span>
        </span>
        <span className="sbx-bill-chip num nw" data-testid="sbx-bill-actions">
          <Icon name="hammer" />
          <span>{actionChip.text}</span>
        </span>
        <span className="sbx-bill-chip num nw" data-testid="sbx-bill-farms">
          <Icon name="wheat" />
          <span>{farmChip}</span>
        </span>
      </div>

      <details
        className="ds-disclosure sbx-bill-details"
        open={cfOpen}
        aria-busy={activeCf.status === 'loading'}
        onToggle={(e) => handleToggleDetails(e.currentTarget.open)}
      >
        <summary ref={headingRef} data-testid="sbx-bill-toggle">
          <span>查看林线收益与动作时刻</span>
          <Icon name="chevron-down" className="ic sbx-fold-chevron" />
        </summary>
        <div className="sbx-bill-body" data-testid="sbx-bill-body">
          {blocked && <p className="sbx-bill-note">配置已更改，请重新生成方案。</p>}
          {!blocked && activeCf.status === 'loading' && (
            <p className="sbx-bill-note" role="status" aria-live="polite">正在核算林线收益…</p>
          )}
          {!blocked && activeCf.status === 'error' && (
            <div className="sbx-compare-actions">
              <p id="sbx-bill-err" className="sbx-inline-status is-warn" role="status" aria-live="polite">核算失败。请重试。</p>
              <button type="button" className="sbx-compare-btn" aria-describedby="sbx-bill-err" onClick={() => runAttribution(true)}>重试</button>
            </div>
          )}
          {!blocked && activeCf.status === 'done' && cfData && (
            <>
              {cfData.status === 'missing_observation' && (
                <p className="sbx-bill-note" role="status" aria-live="polite">缺少观测记录，暂无法核算。请重新生成方案。</p>
              )}
              {cfData.status === 'endpoint_mismatch' && (
                <p className="sbx-bill-note" role="status" aria-live="polite">核算失败。请重试。</p>
              )}
              {cfData.status === 'computed' && cfData.woodDelta !== null && cfData.netEcoSurplusDelta !== null && (
                <>
                  <p className="sbx-bill-note" role="status" aria-live="polite">
                    关闭自动刷新和骡车前移作对照，估算至 <span className="num nw">{formatWholeClockMmSs(cfData.horizonSec)}</span>。
                  </p>
                  <div className="sbx-bill-metrics">
                    <div className="sbx-bill-metric">
                      <span className="sbx-bill-metric-label">累计采木差（估算）</span>
                      <span className={`sbx-bill-metric-val num nw${cfData.woodDelta > 0 ? ' is-good' : ''}`}>
                        {fmtSignedInt(cfData.woodDelta)} 木
                      </span>
                      <span className="sbx-bill-metric-sub">已计停工影响</span>
                    </div>
                    <div className="sbx-bill-metric">
                      <span className="sbx-bill-metric-label">扣投入净差</span>
                      <span className={`sbx-bill-metric-val num nw${cfData.netEcoSurplusDelta > 0 ? ' is-good' : cfData.netEcoSurplusDelta < 0 ? ' is-warn' : ''}`}>
                        {fmtSignedInt(cfData.netEcoSurplusDelta)} 资
                      </span>
                      <span className="sbx-bill-metric-sub">已扣经济投入</span>
                    </div>
                  </div>
                </>
              )}
              {cfData.status === 'no_refresh_or_relocate' && (
                <p className="sbx-bill-note" role="status" aria-live="polite">
                  本局未触发自动刷新或骡车前移（可能未退格、余时不足回本或木材未达保留线）。
                </p>
              )}
              {(endZones.length > 0 || cfData.actions.length > 0) && (
                <div className="sbx-bill-subgrid">
                  {endZones.length > 0 && (
                    <div className="sbx-bill-list-box">
                      <h5>终点各林区</h5>
                      <ul className="sbx-bill-list" data-testid="sbx-bill-zones">
                        {endZones.map((z) => (
                          <li key={`zone-${z.zoneIndex}-${z.campId}`}>
                            <span>{formatCampZoneNameZh(z.zoneIndex, 'wood')}</span>
                            <span className="num nw">{Math.round(z.extraTiles * 10) / 10} 格</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {cfData.actions.length > 0 && (
                    <div className="sbx-bill-list-box">
                      <h5>动作开始时刻</h5>
                      <ul className="sbx-bill-list" data-testid="sbx-bill-action-list">
                        {cfData.actions.map((a) => (
                          <li key={a.key}>
                            <span><span className="num nw">{a.clockMmSs}</span> {a.kindLabelZh}</span>
                            <span className="nw">{a.zoneNameZh}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}
              {cfData.status === 'computed' && (
                <p className="sbx-bill-note">按全局采集与投入估算，包含后续铺田和人手变化。</p>
              )}
            </>
          )}
        </div>
      </details>
    </section>
  );
}

export function SandboxMobileResultBar({
  isDirty,
  previewInvalid,
  hasInvalidHorizon,
  solverError,
  isSolving,
  canRegenerate,
  resultStatus,
  mobileStaleMessage,
  summaryTargetZh,
  summaryTotalVillagers,
  onEdit,
  onGenerate,
  onOpenSummary,
}: {
  readonly isDirty: boolean;
  readonly previewInvalid: boolean;
  readonly hasInvalidHorizon: boolean;
  readonly solverError: boolean;
  readonly isSolving: boolean;
  readonly canRegenerate: boolean;
  readonly resultStatus: CustomBuildPlanResult['status'];
  readonly mobileStaleMessage: string;
  readonly summaryTargetZh: string;
  readonly summaryTotalVillagers: number | null;
  readonly onEdit: () => void;
  readonly onGenerate?: () => void;
  readonly onOpenSummary?: () => void;
}) {
  if (!previewInvalid && !solverError && !isDirty && resultStatus === 'feasible') return null;
  const regenText = isSolving ? '正在实算…' : solverError ? '重试生成' : '重新生成方案';
  const invalidMsg = hasInvalidHorizon ? '观察终点有误，修正后可重算' : '上方配置有冲突，修正后可重算';

  return (
    <div
      className={`cbo-mobile-actions${isDirty ? ' is-stale' : ''}${previewInvalid ? ' is-invalid' : ''}${solverError ? ' is-error' : ''}`}
      data-testid={isDirty ? 'cbo-mobile-stale-bar' : undefined}
    >
      {isDirty && !previewInvalid && !solverError ? (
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
          <button type="button" className="cbo-mobile-primary" data-testid="cbo-mobile-regenerate" disabled={!canRegenerate} aria-describedby={!canRegenerate ? 'cbo-mobile-stale-msg' : undefined} onClick={onGenerate}>
            <Icon name="refresh-cw" /> {regenText}
          </button>
        </>
      ) : (
        <>
          <button type="button" className="cbo-mobile-secondary" data-testid={previewInvalid ? 'cbo-mobile-fix' : undefined} onClick={onEdit}>
            {previewInvalid ? (hasInvalidHorizon ? '观察终点有误' : '待修正') : solverError ? '方案生成失败' : '未生成可行方案'}
            <small>{previewInvalid ? '去修正' : '返回修改'}</small>
          </button>
          {previewInvalid && <span id="cbo-mobile-stale-msg" className="sr-only">{invalidMsg}</span>}
          <button
            type="button"
            className="cbo-mobile-primary"
            data-testid={previewInvalid ? 'cbo-mobile-regenerate' : undefined}
            disabled={previewInvalid || !canRegenerate}
            aria-describedby={previewInvalid ? 'cbo-mobile-stale-msg' : undefined}
            onClick={onGenerate}
          >
            <Icon name="refresh-cw" /> {regenText}
          </button>
        </>
      )}
    </div>
  );
}
