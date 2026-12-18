/**
 * 沙盘方案阅读视图底部：延展终点折叠快照卡（严守黑森林单局试算无 PK 按钮）与移动端单底栏。
 */
import type { ReactNode } from 'react';
import type { Core } from '../../../data';
import type { MapPhysicalModel } from '../../../domain/mapModel';
import { evaluateBuildMineDepletion } from '../../../domain/buildMineDepletion';
import type { BuildTimeline } from '../../../domain/buildSim';
import { isKhmerCiv, isMuleCartCiv, isSettlementCiv } from '../../../domain/buildSimFarmRings';
import { isSettlementBuilding } from '../../../domain/buildSimWoodline';
import type { CustomBuildPlanResult } from '../../../domain/customBuildPlanner';
import { formatSandboxClock } from '../../../domain/sandboxDuelCore';
import { netEcoSurplusOf, symmetricRound, total4Stock, type SandboxTimeSnapshot } from '../../../domain/sandboxSnapshot';
import { Icon } from '../../../shared/ui/Icon';
import { hasCustomOverrides, type CustomBuildDraft } from './customBuildCodec';
import { ZeroTcNoLegalActionCard } from './OpeningLedgerSection';
import { SandboxDuelLaunchButton } from './SandboxDuelLaunchButton';
import type { StartOverrideField } from '../../../domain/customBuildPlanner';

const RES4_FOOTER = ['food', 'wood', 'gold', 'stone'] as const;
const RES_SHORT_FOOTER = { food: '食', wood: '木', gold: '金', stone: '石' } as const;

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
  return RES4_FOOTER.filter((r) => totals[r] > 0)
    .map((r) => `${totals[r]}${RES_SHORT_FOOTER[r]}`)
    .join(' ');
}

export function evaluateSandboxMineDepletion(
  mapModel: MapPhysicalModel | null,
  timeline: BuildTimeline | null,
  result: CustomBuildPlanResult,
) {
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

export function SandboxResultBanners({
  draft,
  result,
  civZh,
  isBfTrial,
  isDirty,
  isSolving,
  solverError,
  hasInvalidHorizon,
  previewOk,
  blocked,
  canRegenerate,
  suppressAlert,
  outOfRangeNotice,
  shareStatus,
  shareStatusProps,
  shareManualLink,
  onGenerate,
  onEdit,
  onResetOverrides,
  onAdjustStartField,
  onRecoverStandard,
}: {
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
  const wasInfeasible = result.status !== 'feasible';
  const staleTitle = wasInfeasible ? '上方条件已变更，下方旧方案未通过可行性门槛' : '条件已变更，旧结果已过期。';
  const staleBody = hasInvalidHorizon
    ? '观察终点有误。请修正分钟数后重新生成。导出与微调已暂停。'
    : !previewOk
      ? '当前上方配置存在冲突，请先修正目标配置后再重新生成；导出与微调已暂停。'
      : wasInfeasible
        ? '已暂停导出与结果内恢复操作，点击重新生成以验证修改后的条件是否可行。'
        : '刷新会还原链接中的方案。';

  return (
    <>
      {outOfRangeNotice && (
        <p className="cbo-banner is-link ds-row" role="status" data-testid="sbx-step-out-of-range">
          <Icon name="info" />
          <span>{outOfRangeNotice}</span>
        </p>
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
      {!isDirty && !blocked && shareStatus && (
        <p {...shareStatusProps} className="cbo-share-status">
          {shareStatus}
        </p>
      )}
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
                <li key={x}>{x}</li>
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

const fmtInt = (n: number) => symmetricRound(n).toLocaleString('en-US');

interface HorizonPhase2CountItem {
  readonly key: string;
  readonly testId: string;
  readonly text: string;
}

function buildHorizonPhase2Counts(timeline: BuildTimeline): HorizonPhase2CountItem[] {
  const mt = timeline.macroTrace;
  if (!mt) return [];
  const items: HorizonPhase2CountItem[] = [];
  const civ = timeline.civ;
  const isKhmer = isKhmerCiv(civ);
  const isValidCount = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;
  const hasObservedMuleReloc =
    (isValidCount(mt.muleRelocations) && Math.floor(mt.muleRelocations) > 0) ||
    Boolean(timeline.observationTrace?.muleRelocations?.length);
  const isMule = isMuleCartCiv(civ) || hasObservedMuleReloc;

  if (!isMule) {
    const useSettlement =
      mt.woodlineRefreshBuildingId !== undefined && mt.woodlineRefreshBuildingId !== null
        ? isSettlementBuilding(mt.woodlineRefreshBuildingId)
        : isSettlementCiv(civ);
    const refreshLabel = useSettlement ? '刷新聚落' : '刷新伐木场';
    if (!isValidCount(mt.woodlineRefreshes)) {
      items.push({ key: 'wood-refresh', testId: 'cbo-horizon-wood-refreshes', text: `${refreshLabel} 缺记录` });
    } else if (Math.floor(mt.woodlineRefreshes) > 0) {
      items.push({
        key: 'wood-refresh',
        testId: 'cbo-horizon-wood-refreshes',
        text: `${refreshLabel} ${Math.floor(mt.woodlineRefreshes)} 次`,
      });
    }
  }

  if (isMule) {
    if (!isValidCount(mt.muleRelocations)) {
      items.push({ key: 'mule-reloc', testId: 'cbo-horizon-mule-relocations', text: '骡车前移 缺记录' });
    } else if (Math.floor(mt.muleRelocations) > 0) {
      items.push({
        key: 'mule-reloc',
        testId: 'cbo-horizon-mule-relocations',
        text: `骡车前移 ${Math.floor(mt.muleRelocations)} 次`,
      });
    }
  }

  if (!isKhmer) {
    if (!isValidCount(mt.autoFarmAnchorsBuilt)) {
      items.push({ key: 'farm-anchor', testId: 'cbo-horizon-farm-anchors', text: '补农田交存点 缺记录' });
    } else if (Math.floor(mt.autoFarmAnchorsBuilt) > 0) {
      items.push({
        key: 'farm-anchor',
        testId: 'cbo-horizon-farm-anchors',
        text: `补农田交存点 ${Math.floor(mt.autoFarmAnchorsBuilt)} 座`,
      });
    }
  }

  return items;
}

export function SandboxHorizonSnapCard({
  horizonEndSnap,
  timeline,
  core,
  isBfTrial,
  blocked,
  shareDescribed,
  renderSnapshotActions,
  onOpenDuelEndpoint,
}: {
  readonly horizonEndSnap: SandboxTimeSnapshot;
  readonly timeline: BuildTimeline;
  readonly core: Core;
  readonly isBfTrial: boolean;
  readonly blocked: boolean;
  readonly shareDescribed: string | undefined;
  readonly renderSnapshotActions?: (ctx: { atSec: number; snapshot: SandboxTimeSnapshot }) => ReactNode;
  readonly onOpenDuelEndpoint: (el: HTMLElement | null) => void;
}) {
  if (!timeline.macroTrace) return null;
  const phase2Counts = buildHorizonPhase2Counts(timeline);
  return (
    <section className="cbo-horizon-snap ds-card ds-grid" aria-labelledby="cbo-horizon-snap-title" data-testid="cbo-horizon-snap">
      <div className="cbo-horizon-snap-head ds-row-wrap">
        <h4 id="cbo-horizon-snap-title">
          <Icon name="trending-up" />
          <span>
            延展终点 · <span className="num nw">{formatSandboxClock(horizonEndSnap.atSec)}</span>
          </span>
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
            <dd>
              <span className="num nw">{horizonEndSnap.villagers.alive} 民</span> ·{' '}
              <span className="num nw">{horizonEndSnap.activeTcCount} TC</span>
            </dd>
            <dd className="cbo-horizon-snap-sub">
              食/木/金/石/建{' '}
              <span className="num nw">{`${horizonEndSnap.villagers.byTask.food}/${horizonEndSnap.villagers.byTask.wood}/${horizonEndSnap.villagers.byTask.gold}/${horizonEndSnap.villagers.byTask.stone}/${horizonEndSnap.villagers.byTask.build}`}</span>
            </dd>
          </div>
          <div className="cbo-horizon-snap-item ds-subcard">
            <dt>累计总采集</dt>
            <dd className="num nw">{fmtInt(total4Stock(horizonEndSnap.economy.cumulativeGathered))}</dd>
            <dd className="cbo-horizon-snap-sub">
              终点可用库存 <span className="num nw">{fmtInt(total4Stock(horizonEndSnap.economy.stock))}</span>
            </dd>
          </div>
          <div className="cbo-horizon-snap-item ds-subcard">
            <dt>扣除经济投入后净余</dt>
            <dd className="num nw">{fmtInt(netEcoSurplusOf(horizonEndSnap.economy))}</dd>
            <dd className="cbo-horizon-snap-sub cbo-horizon-snap-eco-sub" data-testid="cbo-horizon-eco-sub">
              <span className="cbo-horizon-snap-group">
                经济投入 <span className="num nw">{fmtInt(total4Stock(horizonEndSnap.economy.spentEco))}</span>
              </span>
              <span className="cbo-horizon-snap-group cbo-horizon-snap-counts">
                <span className="num nw">新田 {timeline.macroTrace.autoFarmsBuilt}</span>
                <span className="num nw">补房 {timeline.macroTrace.autoHousesBuilt}</span>
                <span className="num nw" data-testid="cbo-horizon-auto-camps">
                  自动增营{' '}
                  {typeof timeline.macroTrace.autoCampsBuilt === 'number' &&
                  Number.isFinite(timeline.macroTrace.autoCampsBuilt) &&
                  timeline.macroTrace.autoCampsBuilt >= 0
                    ? Math.floor(timeline.macroTrace.autoCampsBuilt)
                    : '缺记录'}
                </span>
              </span>
              {phase2Counts.length > 0 && (
                <span className="cbo-horizon-snap-group cbo-horizon-snap-counts" data-testid="cbo-horizon-phase2-counts">
                  {phase2Counts.map((item) => (
                    <span key={item.key} className="num nw" data-testid={item.testId}>
                      {item.text}
                    </span>
                  ))}
                </span>
              )}
            </dd>
          </div>
          <div className="cbo-horizon-snap-item ds-subcard">
            <dt>已成军部队</dt>
            <dd>
              {horizonEndSnap.army.length > 0
                ? horizonEndSnap.army.map((r, i) => (
                    <span key={r.unitId}>
                      {i > 0 ? '、' : ''}
                      {core.unitById[r.unitId]?.zh ?? `单位 ${r.unitId}`} <span className="num nw">×{r.count}</span>
                    </span>
                  ))
                : '无战斗成军'}
            </dd>
            <dd className="cbo-horizon-snap-sub">
              军事投入 <span className="num nw">{fmtInt(total4Stock(horizonEndSnap.economy.spentMilitary))}</span>
            </dd>
          </div>
        </dl>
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
  const shouldRender = previewInvalid || solverError || isDirty || resultStatus !== 'feasible';
  if (!shouldRender) return null;

  return (
    <div
      className={`cbo-mobile-actions${isDirty ? ' is-stale' : ''}${previewInvalid ? ' is-invalid' : ''}${solverError ? ' is-error' : ''}`}
      data-testid={isDirty ? 'cbo-mobile-stale-bar' : undefined}
    >
      {previewInvalid ? (
        <>
          <button type="button" className="cbo-mobile-secondary" data-testid="cbo-mobile-fix" onClick={onEdit}>
            {hasInvalidHorizon ? '观察终点有误' : '待修正'}
            <small>去修正</small>
          </button>
          <span id="cbo-mobile-stale-msg" className="sr-only">
            {hasInvalidHorizon ? '观察终点有误，修正后可重算' : '上方配置有冲突，修正后可重算'}
          </span>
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
          <button type="button" className="cbo-mobile-primary" data-testid="cbo-mobile-regenerate" disabled={!canRegenerate} aria-describedby={!canRegenerate ? 'cbo-mobile-stale-msg' : undefined} onClick={onGenerate}>
            <Icon name="refresh-cw" /> {isSolving ? '正在实算…' : '重新生成方案'}
          </button>
        </>
      ) : resultStatus !== 'feasible' ? (
        <>
          <button type="button" className="cbo-mobile-secondary" onClick={onEdit}>
            未生成可行方案<small>返回修改</small>
          </button>
          <button type="button" className="cbo-mobile-primary" disabled={!canRegenerate} onClick={onGenerate}>
            <Icon name="refresh-cw" /> 重新生成方案
          </button>
        </>
      ) : null}
    </div>
  );
}
