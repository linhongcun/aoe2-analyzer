import { Link } from 'react-router-dom';
import { DATA_PATCH } from '../../../data/sources';
import type { FormationBatchProjection, FormationCatalog, FormationEntityLink, FormationRouteView } from '../../../domain/civFormations';
import { formatShareTenths } from '../../../domain/formationBatchAlloc';
import { BuildingIcon, UnitIcon } from '../../../shared/ui/art';
import { Icon, type IconName } from '../../../shared/ui/Icon';
import type { BatchFormationActionsDescription } from '../logic/formationActions';
import { renderProtectedCopy } from '../logic/formationCopyText';
import { fmtInt, fmtPopMilli, fmtPopValue, fmtVal } from '../logic/formationQueryParams';
import { formationEntityDomId } from '../logic/useFormationsReturn';
import { consumeSteadyDetailsTrigger, focusElementSafely, rememberSteadyDetailsTrigger } from '../logic/useSteadyFeedback';
import type { RememberEntityFn } from './FormationLineupCard';

const AGE_FULL = { 2: '封建时代', 3: '城堡时代', 4: '帝王时代' } as const;
const AGE_SHORT = { 2: '封建', 3: '城堡', 4: '帝王' } as const;
const COST_ORDER = [['Food', '食'], ['Wood', '木'], ['Gold', '金'], ['Stone', '石']] as const;

function CompactCost({ cost, emptyText = '无需另付' }: { readonly cost: Partial<Record<'Food' | 'Wood' | 'Gold' | 'Stone', number>> | null | undefined; readonly emptyText?: string }) {
  const parts = cost ? COST_ORDER.filter(([k]) => (cost[k] ?? 0) > 0).map(([k, zh]) => `${fmtVal(cost[k]!)} ${zh}`) : [];
  if (!parts.length) return <span className="num nw">{emptyText}</span>;
  return (
    <span className="fm-cost-inline">
      {parts.map((part, i) => <span key={part}><span className="num nw">{part}</span>{i < parts.length - 1 ? ' ' : ''}</span>)}
    </span>
  );
}

function entityForPrereq(prereq: { readonly id: number; readonly techId: number; readonly label: string; readonly href: string }): FormationEntityLink {
  const u = prereq.href.match(/^\/unit\/(\d+)/);
  if (u) return { id: Number(u[1]), kind: 'unit', zh: prereq.label, href: prereq.href };
  const t = prereq.href.match(/^\/tech\/(\d+)/);
  return { id: t ? Number(t[1]) : prereq.techId, kind: 'tech', zh: prereq.label, href: prereq.href };
}

function ToolLinkButton({ id, testId, icon, label, href, disabled, blockedReason, describedBy, metaParts, onNavigate }: {
  id: string; testId: string; icon: IconName; label: string; href?: string;
  disabled: boolean; blockedReason: string | null; describedBy?: string; metaParts?: readonly string[]; onNavigate: (href: string, domId: string) => void;
}) {
  if (!disabled && href) {
    return (
      <Link
        id={id} className={`fm-tool-btn${metaParts?.length ? ' fm-tool-btn-duel' : ''}`} data-testid={testId} to={href} aria-describedby={describedBy}
        onClick={(e) => {
          if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
          e.preventDefault();
          onNavigate(href, id);
        }}
      >
        <Icon name={icon} className="ic fm-tool-ico" />
        <span className="nw">{label}</span>
        {metaParts?.map((part) => (
          <span key={part} className="fm-duel-btn-meta-wrap">
            <span className="fm-duel-btn-sep" aria-hidden="true">·</span>
            <span className="fm-duel-btn-meta num nw">{part}</span>
          </span>
        ))}
      </Link>
    );
  }
  return (
    <button type="button" id={id} className="fm-tool-btn" data-testid={testId} disabled title={blockedReason ?? undefined} aria-describedby={describedBy}>
      <Icon name={icon} className="ic fm-tool-ico" /><span className="nw">{label}</span>
    </button>
  );
}

interface FormationDetailsDrawerProps {
  readonly civ: string; readonly view: FormationRouteView; readonly batch: FormationBatchProjection; readonly catalog: FormationCatalog;
  readonly actions: BatchFormationActionsDescription; readonly detailsOpen: boolean; readonly toolsDisabled: boolean;
  readonly productionDisabled?: boolean;
  readonly mainResultUsable?: boolean;
  readonly steadyBlockedText?: string | null;
  readonly onDetailsOpenChange: (open: boolean) => void; readonly onOpenProductionModal: () => void;
  readonly onNavigateTool: (href: string, domId: string) => void; readonly onEntityClick: RememberEntityFn;
}

export function FormationDetailsDrawer({
  civ, view, batch, catalog, actions, detailsOpen, toolsDisabled, productionDisabled = toolsDisabled, mainResultUsable = true, steadyBlockedText = null, onDetailsOpenChange, onOpenProductionModal, onNavigateTool, onEntityClick,
}: FormationDetailsDrawerProps) {
  const { route, readiness, guidance } = view;
  const { evaluation, goldTiers, displayTitle } = batch;
  const toggleId = `formation-${route.id}-details-toggle`, bodyId = `formation-${route.id}-details-body`;

  const missingUnlockByUnit = new Map<number, string[]>();
  if (evaluation.pricingStatus === 'unlock-required') {
    for (const u of evaluation.missingUnlocks) {
      for (const uid of u.affectedUnitIds) missingUnlockByUnit.set(uid, [...(missingUnlockByUnit.get(uid) ?? []), u.zh]);
    }
  }
  const appliedTechSummary = [
    ...evaluation.freeUnlocks.map((u) => `${u.zh}（免费）`),
    ...evaluation.requiredUnlocks.filter((u) => u.selected).map((u) => u.zh),
    ...evaluation.costTechOptions.filter((t) => t.selected).map((t) => t.zh),
  ];

  const seenRelated = new Set<string>();
  const relatedTechLinks: FormationEntityLink[] = [
    ...view.presetUniqueTechs.map((t): FormationEntityLink => ({ id: t.techId, kind: 'tech', zh: t.label, href: t.href })),
    ...view.supportEntities.filter((e) => e.kind === 'tech'),
  ].filter((t) => { const k = `${t.kind}-${t.id}`; if (seenRelated.has(k)) return false; seenRelated.add(k); return true; });

  const trainingBuildingIds = new Set<number>([
    ...readiness.queues.map((q) => q.buildingId),
    ...batch.production.rowSites.flatMap((site) => site.allowedSites),
  ]);
  type SupportGroupKey = 'aura' | 'training' | 'defense' | 'economy';
  const supportGroupMeta: Record<SupportGroupKey, string> = {
    aura: '阵地光环',
    training: '防御 · 兼训练点',
    defense: '防御 / 阵地',
    economy: '经济',
  };
  const supportGroupOf = (entity: FormationEntityLink): SupportGroupKey => {
    const building = catalog.core.buildingById[entity.id];
    if (entity.id === 1806) return 'aura';
    if (building?.type === 'economy') return 'economy';
    if (trainingBuildingIds.has(entity.id)) return 'training';
    return 'defense';
  };
  const supportBuildings = view.supportEntities.filter((e) => e.kind === 'building' && catalog.core.buildingById[e.id]);
  const supportGroups = (['aura', 'training', 'defense', 'economy'] as const)
    .map((key) => ({ key, label: supportGroupMeta[key], items: supportBuildings.filter((entity) => supportGroupOf(entity) === key) }))
    .filter((group) => group.items.length > 0);

  const otherGoldSlots = goldTiers && !goldTiers.isCandidateView ? goldTiers.availableSlots.filter((s) => !s.active) : [];
  const breakdownRows = mainResultUsable ? (evaluation.rows ?? []) : [];
  const techTreeHref = `/civ/${encodeURIComponent(civ)}#techtree`;
  const steadyDetail = mainResultUsable && evaluation.age === 4 && batch.production.steady?.ok && batch.production.steady.status === 'ok' ? batch.production.steady : null;
  const isPastureReseed = Boolean(steadyDetail?.farmReseed.kind === 'ok' && steadyDetail.farmReseed.isPasture);
  const steadyArmyBudgetMilli = steadyDetail ? steadyDetail.heroPopMilli + steadyDetail.remainingPopMilli : 0;
  const resLabels = { Food: '食', Wood: '木', Gold: '金', Stone: '石' } as const;
  const breakdownTitle = evaluation.age === 4
    ? `单价与配比 · 稳态 ${fmtPopValue(evaluation.total)} 人口`
    : '单价与配比';

  const duelReady = mainResultUsable && !toolsDisabled && Boolean(actions.duelHref) && batch.duel.aFieldRows.length > 0;
  const duelSource = evaluation.hasExplicitTotal ? '手动' : evaluation.age === 4 ? '稳态' : '推荐';
  const duelFastFallback = batch.duel.aFieldTotal > 120 && batch.duel.aFieldTotal <= 200;
  const duelMetaParts = duelReady
    ? [duelFastFallback ? duelSource : `${duelSource} ${fmtInt(batch.duel.aFieldTotal)} 名`, `含${AGE_SHORT[route.age]}战斗科技`]
    : undefined;
  const duelDescribedBy = actions.fastFallbackNotice
    ? 'fm-fast-fallback-note'
    : actions.duelOverCapNotice
      ? 'fm-duel-cap-note'
      : !duelReady && actions.duelBlockedReason
        ? 'fm-duel-blocked-reason'
        : undefined;

  return (
    <>
      <div className="fm-card-footer ds-row-wrap-between" data-testid="fm-card-footer">
        <button type="button" id={toggleId} className="fm-details-toggle" data-testid="fm-details-toggle" aria-expanded={detailsOpen} aria-controls={bodyId} onClick={(e) => {
          if (detailsOpen) {
            onDetailsOpenChange(false);
            const ret = consumeSteadyDetailsTrigger(e.currentTarget);
            if (ret) requestAnimationFrame(() => focusElementSafely(ret));
          } else {
            rememberSteadyDetailsTrigger(e.currentTarget);
            onDetailsOpenChange(true);
          }
        }}>
          <Icon name="book-open" className="ic fm-details-book-ico" />
          <span>配兵依据与费用明细</span>
          <Icon name="chevron-down" className="ic fm-details-chevron" />
        </button>

        <div className="fm-tool-zone">
          {duelReady && (
            <div className="fm-duel-roster-strip" data-testid="fm-duel-roster-strip">
              <span className="fm-duel-roster-label">本次参战</span>
              {batch.duel.aFieldRows.map((row) => {
                const unit = catalog.core.unitById[row.unitId];
                return (
                  <span key={row.unitId} className="fm-duel-roster-item">
                    {unit && <UnitIcon u={unit} />}
                    <span>{row.unitZh}</span>
                    <span className="num nw">×{fmtInt(row.qty)}</span>
                  </span>
                );
              })}
            </div>
          )}
          <div className="fm-tool-actions ds-row-wrap" data-testid="fm-tool-actions">
            <ToolLinkButton id="fm-duel" testId="fm-action-duel" icon="swords" label={actions.duelLabel} href={actions.duelHref} disabled={toolsDisabled} blockedReason={actions.duelBlockedReason} describedBy={duelDescribedBy} metaParts={duelMetaParts} onNavigate={onNavigateTool} />
            {!duelReady && actions.duelBlockedReason && !actions.fastFallbackNotice && !actions.duelOverCapNotice && (
              <span id="fm-duel-blocked-reason" className="sr-only">{actions.duelBlockedReason}</span>
            )}
            {route.age === 4 ? (
              <ToolLinkButton id="fm-production-confirm" testId="fm-action-production" icon="factory" label="持续生产" href={actions.productionHref} disabled={productionDisabled} blockedReason={actions.productionBlockedReason} onNavigate={onNavigateTool} />
            ) : (
              <button
                type="button" id="fm-production-confirm" className="fm-tool-btn" data-testid="fm-action-production"
                data-production-href={actions.productionHref ? `#${actions.productionHref}` : undefined}
                disabled={toolsDisabled || !actions.canOpenProductionModal} title={actions.productionBlockedReason ?? undefined} onClick={onOpenProductionModal}
              >
                <Icon name="factory" className="ic fm-tool-ico" />
                <span className="nw">{actions.queueError ? '重新确认生产建筑' : '持续生产'}</span>
              </button>
            )}
            <ToolLinkButton id="fm-train-total" testId="fm-action-train-total" icon="calculator" label="核对训练总价" href={actions.trainTotalHref} disabled={toolsDisabled} blockedReason={actions.trainTotalBlockedReason} onNavigate={onNavigateTool} />
          </div>
        </div>
      </div>

      <section
        id={bodyId}
        className="fm-details-body"
        hidden={!detailsOpen}
        data-testid="fm-details-body"
        aria-label="配兵依据与费用明细"
        onKeyDown={(e) => {
          if (e.key === 'Escape' && detailsOpen) {
            e.stopPropagation();
            onDetailsOpenChange(false);
            const ret = consumeSteadyDetailsTrigger(document.getElementById(toggleId));
            if (ret) requestAnimationFrame(() => focusElementSafely(ret));
          }
        }}
      >
        <div className="fm-details-col ds-stack-lg ds-min-0">
          {steadyDetail && (
            <div id="fm-details-steady" tabIndex={-1} className="fm-details-block" data-testid="fm-details-steady">
              <h3>稳态补兵 · <span className="num nw">{fmtPopMilli(steadyArmyBudgetMilli)} 人口</span></h3>
              {steadyDetail.actualRebuildMinutes !== null && (
                <p className="fm-details-steady-lead">
                  {steadyDetail.hasPausedRows ? '在产路补齐 ' : '整队补齐 '}
                  <span className="num nw">{fmtVal(steadyDetail.actualRebuildMinutes)} 分</span>
                  {steadyDetail.hasPausedRows ? '（不含暂停兵种）' : ''}
                  {steadyDetail.farmReseedClosed
                    ? steadyDetail.farmReseed.kind === 'ok'
                      ? <> · 已计入{isPastureReseed ? '牧场' : '农田'}补种闭环（含补种伐木工 <span className="num nw">{fmtInt(steadyDetail.reseedVillagersApplied)} 名</span>）</>
                      : ' · 农田补种闭环已开启（补种为 0）'
                    : isPastureReseed
                      ? ' · 不含牧场补种'
                      : ' · 不含农田补种'}
                </p>
              )}
              <div className="fm-breakdown-list ds-stack-sm">
                {steadyDetail.rows.map((sRow, idx) => {
                  const perMin = steadyDetail.productionResult.lines[idx]?.perMinute ?? 0;
                  return (
                    <div key={sRow.unitId} className="fm-details-steady-row" data-testid={`fm-details-steady-row-${sRow.unitId}`}>
                      <strong>{sRow.unitZh}</strong>
                      <p className="fm-breakdown-formula ds-muted-xs">
                        {sRow.theoreticalCount === null
                          ? <>{sRow.buildingZh} 实际 <span className="num nw">{fmtInt(sRow.count)} 座</span></>
                          : <>{sRow.buildingZh} 理论 <span className="num nw">{fmtVal(sRow.theoreticalCount)} 座</span> · 实际 <span className="num nw">{fmtInt(sRow.count)} 座</span></>}
                        {' · '}
                        {sRow.paused
                          ? '暂停产出'
                          : <>产速 <span className="num nw">{fmtVal(perMin)} / 分</span>{sRow.rebuildMinutes !== null ? <> · <span className="num nw">{fmtVal(sRow.rebuildMinutes)} 分补齐</span></> : null}</>}
                      </p>
                    </div>
                  );
                })}
              </div>
              <div className="fm-summary-box fm-breakdown-summary ds-stack-sm" data-testid="fm-details-steady-resources">
                <div className="fm-summary-row is-stacked">
                  <span>每分钟消耗与分工</span>
                  <span className="fm-details-res-list">
                    {steadyDetail.productionResult.resources.map((res) => (
                      <span key={res.key} className="num nw">{resLabels[res.key]} {fmtVal(res.spend)} / 分 · {fmtInt(res.rounded)} 人</span>
                    ))}
                  </span>
                </div>
                {steadyDetail.farmReseed.kind === 'ok' && (
                  <div className="fm-summary-row is-stacked" data-testid="fm-details-steady-reseed">
                    <span>
                      {steadyDetail.farmReseed.isPasture
                        ? steadyDetail.farmReseedClosed
                          ? '牧场补种 · 已计入总人数'
                          : '牧场补种 · 另计'
                        : steadyDetail.farmReseedClosed
                          ? '补种伐木工（已计入总人数）'
                          : '补种另计'}
                    </span>
                    <span>
                      {steadyDetail.farmReseed.isPasture ? (
                        <>
                          补种用木 <span className="num nw">{steadyDetail.farmReseed.woodPerMin.toFixed(2)} 木/分</span>。
                          {steadyDetail.farmReseedClosed ? (
                            <>
                              直产 <span className="num nw">{fmtInt(steadyDetail.baseVillagers)} 名</span> + 补种 <span className="num nw">{fmtInt(steadyDetail.reseedVillagersApplied)} 名</span> = <span className="num nw">{fmtInt(steadyDetail.villagers)} 名</span>村民。
                            </>
                          ) : (
                            <>
                              需约 <span className="num nw">{fmtVal(steadyDetail.farmReseed.villagersExact)} 名伐木工</span>，取整为 <span className="num nw">{fmtInt(steadyDetail.farmReseed.villagers)} 名</span>。
                            </>
                          )}
                          按 <span className="num nw">DE 188329</span> 实数 <span className="num nw">{fmtInt(steadyDetail.farmReseed.farmWoodCost)} 木</span> / <span className="num nw">{fmtInt(steadyDetail.farmReseed.foodPerFarm)} 食</span>（畜牧季移 <span className="num nw">{fmtInt(steadyDetail.farmReseed.pastureAnimals ?? 9)} 只</span>）。
                          产食村民人数暂以农田速率代理，双牧民实收待实测。只计补种木耗，不含建造时间和住房。
                        </>
                      ) : steadyDetail.farmReseedClosed ? (
                        <>
                          直产 <span className="num nw">{fmtInt(steadyDetail.baseVillagers)} 名</span> + 补种 <span className="num nw">{fmtInt(steadyDetail.reseedVillagersApplied)} 名</span> = 总计 <span className="num nw">{fmtInt(steadyDetail.villagers)} 名</span>。
                          仅估补种木耗，不含播种耗时与住房建造。{steadyDetail.farmReseed.polishNote ? '未计入大庄园即时收获。' : ''}
                          {steadyDetail.farmReseed.mayanDatNote ? <>按 .dat 资源持续 ×1.15（<span className="num nw">{fmtVal(steadyDetail.farmReseed.foodPerFarm)} 粮/田</span>）折算，客户端末次交粮取整未实测。</> : null}
                        </>
                      ) : (
                        <>
                          需约 <span className="num nw">{fmtVal(steadyDetail.farmReseed.villagersExact)} 名伐木工</span>，取整为 <span className="num nw">{fmtInt(steadyDetail.farmReseed.villagers)} 名</span>。
                          仅估补种木耗，不含播种耗时与住房建造。{steadyDetail.farmReseed.polishNote ? '未计入大庄园即时收获。' : ''}
                          {steadyDetail.farmReseed.mayanDatNote ? <>按 .dat 资源持续 ×1.15（<span className="num nw">{fmtVal(steadyDetail.farmReseed.foodPerFarm)} 粮/田</span>）折算，客户端末次交粮取整未实测。</> : null}
                        </>
                      )}
                    </span>
                  </div>
                )}
                {steadyDetail.farmReseed.kind === 'unmodeled-khitans' && (
                  <div className="fm-summary-row is-stacked" data-testid="fm-details-steady-reseed"><span>补种另计</span><span>缺少牧场储量数据，暂未估算补种木耗。</span></div>
                )}
                {steadyDetail.farmReseed.kind === 'unmodeled-pending' && (
                  <div className="fm-summary-row is-stacked" data-testid="fm-details-steady-reseed"><span>补种另计</span><span>持久农田实收待核，暂不估算补种木耗。</span></div>
                )}
                {steadyDetail.farmReseed.kind === 'unavailable' && (
                  <div className="fm-summary-row is-stacked" data-testid="fm-details-steady-reseed"><span>补种另计</span><span>暂无法估算补种木耗。</span></div>
                )}
              </div>
            </div>
          )}

          {breakdownRows.length > 0 && (() => {
            const unspentNote =
              evaluation.unspentPopMilli === 0
                ? null
                : evaluation.allocation.ok && evaluation.allocation.rows.every((r) => r.hitCap || r.lockedByTrainLimit)
                  ? '已达上限'
                  : '不足一整步';
            const totalStatusText =
              evaluation.pricingStatus === 'unlock-required'
                ? '待确认解锁'
                : evaluation.pricingStatus === 'estimate'
                  ? '估算，暂不显示精确总额'
                  : evaluation.pricingStatus === 'unavailable'
                    ? '暂不可核费'
                    : null;
            return (
              <div className="fm-details-block" data-testid="fm-unit-price-breakdown">
                <h3>{breakdownTitle}</h3>
                <div className="fm-breakdown-list ds-stack-md">
                  {breakdownRows.map((row) => (
                    <div key={row.unitId} className="fm-breakdown-item ds-stack-sm" data-testid={`fm-breakdown-row-${row.unitId}`}>
                      <div className="fm-breakdown-head">
                        <strong className="fm-breakdown-name">
                          {row.unitZh} · <span className="num nw">{row.qty} 只</span> · <span className="num nw">{row.popUsed} 人口</span> · <span className="num nw">{formatShareTenths(row.popShareTenths)}</span>
                        </strong>
                        <span className="fm-breakdown-unit-cost">
                          {row.unitBatchCost
                            ? <><span className={row.trainCount > 1 ? 'num nw' : 'nw'}>{row.trainCount > 1 ? `每批 ${row.trainCount} 只` : '每只'}</span> <CompactCost cost={row.unitBatchCost} emptyText="0" /></>
                            : <span className="nw">{evaluation.pricingStatus === 'unlock-required' ? '待确认解锁' : '估算'}</span>}
                        </span>
                      </div>
                      <p className="fm-breakdown-formula ds-muted-xs">
                        <span className="num nw">{row.qty} 只</span> × <span className="num nw">{row.popPerUnit} 人口</span> = <span className="num nw">{row.popUsed} 人口</span>
                      </p>
                      {(row.subtotal || row.trainCount > 1) && (
                        <div className="fm-batch-subbox" data-testid={`fm-batch-subbox-${row.unitId}`}>
                          {row.trainCount > 1 ? (
                            <p>实付 <span className="num nw">{row.billedBatches} 批</span>，产出 <span className="num nw">{row.deliveredQty} 只</span>，留余 <span className="num nw">{row.surplusQty} 只</span>。</p>
                          ) : (
                            <p>实付 <span className="num nw">{row.billedBatches} 批</span>（每批 <span className="num nw">1 只</span>）。</p>
                          )}
                          {row.subtotal && <p>小计：<CompactCost cost={row.subtotal} emptyText="0" /></p>}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
                <div className="fm-summary-box fm-breakdown-summary ds-stack-sm" data-testid="fm-breakdown-summary">
                  <div className="fm-summary-row">
                    <span>人口汇总</span>
                    <span>
                      预算 <span className="num nw">{evaluation.total} 人口</span> · 实占 <span className="num nw">{evaluation.totalPopUsed} 人口</span> ·{' '}
                      {evaluation.unspentPopMilli === 0
                        ? <>未用 <span className="num nw">0 人口</span></>
                        : <>未用 <span className="num nw">{evaluation.unspentPop} 人口</span>（{unspentNote}）</>}
                    </span>
                  </div>
                  <div className="fm-summary-row">
                    <span>数量汇总</span>
                    <span>
                      实编 <span className="num nw">{evaluation.totalQty} 只</span> · 交付 <span className="num nw">{evaluation.totalDeliveredQty} 只</span>
                      {(evaluation.totalSurplusQty > 0 || breakdownRows.some((r) => r.trainCount > 1)) && (
                        <> · 留余 <span className="num nw">{evaluation.totalSurplusQty} 只</span></>
                      )}
                    </span>
                  </div>
                  <div className="fm-summary-row">
                    <span>训练总费</span>
                    <span data-testid="fm-breakdown-total-cost">
                      {evaluation.pricingStatus === 'exact' && evaluation.totals
                        ? <CompactCost cost={evaluation.totals} emptyText="0" />
                        : <span className="nw">{totalStatusText ?? '暂不可核费'}</span>}
                    </span>
                  </div>
                </div>
              </div>
            );
          })()}

          {mainResultUsable && !steadyBlockedText && otherGoldSlots.length > 0 && (
            <div className="fm-details-block" data-testid="fm-gold-delta-list">
              <h3>其他档位用金差额</h3>
              <div className="fm-delta-rows ds-stack-sm">
                {otherGoldSlots.map((slot) => (
                  <div key={slot.tierId} className="fm-delta-row" data-testid={`fm-gold-delta-${slot.tierId}`}>
                    <span>{slot.label}</span>
                    <span className="fm-delta-val num nw">
                      {slot.fallbackTotal !== null ? '人口不足，暂不比较'
                        : slot.goldDelta === null ? '无法精确比较'
                        : slot.goldDelta === 0 ? '用金相同'
                        : `${slot.goldDelta > 0 ? '多用 ' : '少用 '}${fmtVal(Math.abs(slot.goldDelta))} 金`}
                    </span>
                  </div>
                ))}
              </div>
              <p className="fm-details-footnote ds-muted-xs">按相同人口预算，与各档默认搭配比较。</p>
            </div>
          )}

          <div className="fm-details-block" data-testid="formation-basis-note">
            <h3>费用口径</h3>
            <p>
              按{AGE_FULL[route.age]}的兵种职责分配军队人口。训练费不含研究、建筑与住房。<span className="num nw">DE {DATA_PATCH.build}</span>
              {appliedTechSummary.length > 0 ? ` · 已计：${appliedTechSummary.join('、')}` : ''}
            </p>
          </div>
        </div>

        <div className="fm-details-col ds-stack-lg ds-min-0">
          <div className="fm-details-block">
            <h3>选用时机与转线</h3>
            {route.title !== displayTitle && <p className="fm-details-route-fullname">{route.title}</p>}
            <p>{renderProtectedCopy(guidance.when)}</p>
            <p>{renderProtectedCopy(guidance.keepOrStop)}</p>
            {guidance.civNote && <p>{guidance.civNote}</p>}
          </div>

          <div className="fm-details-block" data-testid="formation-readiness">
            <h3>训练点与研究</h3>
            {readiness.unavailableReason ? <p className="fm-details-warn" role="alert">{readiness.unavailableReason}</p> : (
              <>
                <ul className="fm-queue-list ds-stack-sm ds-list-reset" data-testid="formation-training-queues">
                  {readiness.queues.map((q) => {
                    const uId = formationEntityDomId(route.id, q.unit, 'queue'), bId = formationEntityDomId(route.id, q.building, 'queue');
                    return (
                      <li className="fm-queue-item ds-row-wrap" key={`${q.unitId}-${q.buildingId}`}>
                        <Link id={uId} className="fm-entity-link" to={q.unit.href} onClick={(e) => onEntityClick(e, civ, route.id, q.unit, q.unit.href, uId)}>{q.unitZh}</Link>
                        <span className="fm-queue-arrow" aria-hidden="true"><Icon name="arrow-right" /></span>
                        <Link id={bId} className="fm-entity-link" to={q.building.href} onClick={(e) => onEntityClick(e, civ, route.id, q.building, q.building.href, bId)}>{q.buildingZh}</Link>
                        {(missingUnlockByUnit.get(q.unitId) ?? []).map((zh) => <span key={zh} className="fm-queue-tag ds-pill" data-testid={`fm-queue-unlock-${q.unitId}`}>需先研究{zh}</span>)}
                      </li>
                    );
                  })}
                </ul>
                {readiness.prerequisites.length > 0 && (
                  <p className="fm-prereq-line" data-testid="formation-prerequisites">
                    <strong className="fm-inline-heading">升级前置</strong>
                    {readiness.prerequisites.map((p) => {
                      const entity = entityForPrereq(p), domId = formationEntityDomId(route.id, entity, 'prereq');
                      return (
                        <span key={p.key} className="fm-inline-link-item">
                          <Link id={domId} className="fm-entity-link" to={p.href} onClick={(e) => onEntityClick(e, civ, route.id, entity, p.href, domId)}>{p.label}</Link>
                          {p.free && <em className="fm-free-tag">（免费）</em>}
                        </span>
                      );
                    })}
                  </p>
                )}
                {relatedTechLinks.length > 0 && (
                  <p className="fm-prereq-line" data-testid="formation-unique-techs">
                    <strong className="fm-inline-heading">相关科技</strong>
                    {relatedTechLinks.map((t) => {
                      const domId = `fm-unique-tech-${t.id}`;
                      return <Link key={t.id} id={domId} className="fm-entity-link fm-inline-link-item" to={t.href} onClick={(e) => onEntityClick(e, civ, route.id, t, t.href, domId)}>{t.zh}</Link>;
                    })}
                  </p>
                )}
                <div className="fm-summary-box ds-stack-sm" data-testid="formation-cost-notes">
                  {readiness.upgradeFromZeroCost && <div className="fm-summary-row"><span>另付研究费</span><span data-testid="formation-upgrade-cost"><CompactCost cost={readiness.upgradeFromZeroCost} /></span></div>}
                  {readiness.continuation && (
                    <div className="fm-summary-row" data-testid="formation-upgrade-continuation">
                      <span>沿用{readiness.continuation.priorLabels.join('、')}后还需约</span>
                      <span><CompactCost cost={readiness.continuation.remainingCost} /></span>
                    </div>
                  )}
                  <div className="fm-summary-row"><span>每路 1 座的每分钟消耗</span><span data-testid="formation-sustain-cost"><CompactCost cost={readiness.sustainPerMinute} /></span></div>
                </div>
              </>
            )}
          </div>
          {supportGroups.length > 0 && (
            <div className="fm-details-block" data-testid="formation-support-buildings">
              <h3>配套建筑（不计入训练费与人口）</h3>
              <div className="fm-support-groups ds-stack-sm">
                {supportGroups.map((group) => (
                  <div key={group.key} className="fm-support-group" data-testid={`fm-support-group-${group.key}`}>
                    <strong className="fm-inline-heading">{group.label}</strong>
                    <div className="fm-support-items ds-row-wrap">
                      {group.items.map((entity) => {
                        const building = catalog.core.buildingById[entity.id]!;
                        const domId = formationEntityDomId(route.id, entity, 'support');
                        return (
                          <Link key={entity.id} id={domId} className="fm-entity-link fm-support-link" to={entity.href} onClick={(e) => onEntityClick(e, civ, route.id, entity, entity.href, domId)}>
                            <BuildingIcon b={building} />
                            <span>{entity.zh}</span>
                          </Link>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
              <p className="fm-details-footnote ds-muted-xs">仅作阵容配套展示，不进入费用、生产与人口模型。</p>
            </div>
          )}
        </div>

        <div className="fm-details-links ds-row-wrap">
          <Link id={`formation-${route.id}-techtree`} className="fm-ext-link" to={techTreeHref} onClick={(e) => onEntityClick(e, civ, route.id, { id: 0, kind: 'tech', zh: '科技树', href: techTreeHref }, techTreeHref, `formation-${route.id}-techtree`)}>查看科技树</Link>
          <a className="fm-ext-link" href={guidance.strategyHref} target="_blank" rel="noreferrer"><span>查看完整打法</span><Icon name="external-link" /></a>
          <a className="fm-ext-link" href={guidance.reviewHref} target="_blank" rel="noreferrer"><span>反馈数据或建议有误</span><Icon name="external-link" /></a>
        </div>
      </section>
    </>
  );
}
