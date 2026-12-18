import { Link } from 'react-router-dom';
import type {
  FormationBatchProjection,
  FormationEntityLink,
  FormationRouteView,
} from '../../../domain/civFormations';
import { formatShareTenths } from '../../../domain/formationBatchAlloc';
import { Icon } from '../../../shared/ui/Icon';
import { DATA_PATCH } from '../../../data/sources';
import { fmtVal } from '../logic/formationQueryParams';
import type { BatchFormationActionsDescription } from '../logic/formationActions';
import { formationEntityDomId } from '../logic/useFormationsReturn';
import type { RememberEntityFn } from './FormationLineupCard';

const AGE_FULL = { 2: '封建时代', 3: '城堡时代', 4: '帝王时代' } as const;
const COST_SHORT: Record<string, string> = { Food: '食', Wood: '木', Gold: '金', Stone: '石' };

function compactCostParts(cost: Partial<Record<'Food' | 'Wood' | 'Gold' | 'Stone', number>> | null | undefined): string[] {
  if (!cost) return [];
  const order = ['Food', 'Wood', 'Gold', 'Stone'] as const;
  return order
    .filter((key) => (cost[key] ?? 0) > 0)
    .map((key) => `${fmtVal(cost[key]!)} ${COST_SHORT[key]}`);
}

function CompactCost({ cost, emptyText = '无需另付' }: { readonly cost: Partial<Record<'Food' | 'Wood' | 'Gold' | 'Stone', number>> | null | undefined; readonly emptyText?: string }) {
  const parts = compactCostParts(cost);
  if (!parts.length) return <span className="num nw">{emptyText}</span>;
  return (
    <span className="fm-cost-inline">
      {parts.map((part, index) => (
        <span key={part}>
          <span className="num nw">{part}</span>
          {index < parts.length - 1 ? ' ' : ''}
        </span>
      ))}
    </span>
  );
}

function entityForPrereq(prereq: { readonly id: number; readonly techId: number; readonly label: string; readonly href: string }): FormationEntityLink {
  const unitMatch = prereq.href.match(/^\/unit\/(\d+)/);
  const techMatch = prereq.href.match(/^\/tech\/(\d+)/);
  if (unitMatch) return { id: Number(unitMatch[1]), kind: 'unit', zh: prereq.label, href: prereq.href };
  if (techMatch) return { id: Number(techMatch[1]), kind: 'tech', zh: prereq.label, href: prereq.href };
  return { id: prereq.techId, kind: 'tech', zh: prereq.label, href: prereq.href };
}

interface FormationDetailsDrawerProps {
  readonly civ: string;
  readonly view: FormationRouteView;
  readonly batch: FormationBatchProjection;
  readonly actions: BatchFormationActionsDescription;
  readonly detailsOpen: boolean;
  readonly toolsDisabled: boolean;
  readonly onDetailsOpenChange: (open: boolean) => void;
  readonly onOpenProductionModal: () => void;
  readonly onNavigateTool: (href: string, domId: string) => void;
  readonly onEntityClick: RememberEntityFn;
}

export function FormationDetailsDrawer({
  civ,
  view,
  batch,
  actions,
  detailsOpen,
  toolsDisabled,
  onDetailsOpenChange,
  onOpenProductionModal,
  onNavigateTool,
  onEntityClick,
}: FormationDetailsDrawerProps) {
  const { route, readiness, guidance } = view;
  const { evaluation, goldTiers, displayTitle } = batch;
  const toggleId = `formation-${route.id}-details-toggle`;
  const bodyId = `formation-${route.id}-details-body`;

  const missingUnlockByUnit = new Map<number, string[]>();
  if (evaluation.pricingStatus === 'unlock-required') {
    for (const unlock of evaluation.missingUnlocks) {
      for (const uid of unlock.affectedUnitIds) {
        const list = missingUnlockByUnit.get(uid) ?? [];
        list.push(unlock.zh);
        missingUnlockByUnit.set(uid, list);
      }
    }
  }
  const freeUnlockNames = evaluation.freeUnlocks.map((u) => `${u.zh}（免费）`);
  const activePaidNames = evaluation.requiredUnlocks.filter((u) => u.selected).map((u) => u.zh);
  const activeCostNames = evaluation.costTechOptions.filter((t) => t.selected).map((t) => t.zh);
  const appliedTechSummary = [...freeUnlockNames, ...activePaidNames, ...activeCostNames];

  const relatedTechLinks: FormationEntityLink[] = [];
  const seenRelated = new Set<string>();
  for (const tech of view.presetUniqueTechs) {
    const key = `tech-${tech.techId}`;
    if (!seenRelated.has(key)) {
      seenRelated.add(key);
      relatedTechLinks.push({ id: tech.techId, kind: 'tech', zh: tech.label, href: tech.href });
    }
  }
  for (const entity of view.supportEntities) {
    if (entity.kind !== 'tech') continue;
    const key = `${entity.kind}-${entity.id}`;
    if (!seenRelated.has(key)) {
      seenRelated.add(key);
      relatedTechLinks.push(entity);
    }
  }

  const otherGoldSlots = goldTiers && !goldTiers.isCandidateView ? goldTiers.availableSlots.filter((s) => !s.active) : [];

  return (
    <>
      <div className="fm-card-footer" data-testid="fm-card-footer">
        <button
          type="button"
          id={toggleId}
          className="fm-details-toggle"
          data-testid="fm-details-toggle"
          aria-expanded={detailsOpen}
          aria-controls={bodyId}
          onClick={() => onDetailsOpenChange(!detailsOpen)}
        >
          <Icon name="book-open" className="ic fm-details-book-ico" />
          <span>配兵依据与费用明细</span>
          <Icon name="chevron-down" className="ic fm-details-chevron" />
        </button>

        <div className="fm-tool-actions" data-testid="fm-tool-actions">
          {!toolsDisabled && actions.duelHref ? (
            <Link
              id="fm-duel"
              className="fm-tool-btn"
              data-testid="fm-action-duel"
              to={actions.duelHref}
              onClick={(event) => {
                if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                event.preventDefault();
                onNavigateTool(actions.duelHref!, 'fm-duel');
              }}
            >
              <Icon name="swords" className="ic fm-tool-ico" />
              <span className="nw">{actions.duelLabel}</span>
            </Link>
          ) : (
            <button
              type="button"
              id="fm-duel"
              className="fm-tool-btn"
              data-testid="fm-action-duel"
              disabled
              title={actions.duelBlockedReason ?? undefined}
            >
              <Icon name="swords" className="ic fm-tool-ico" />
              <span className="nw">{actions.duelLabel}</span>
            </button>
          )}

          <button
            type="button"
            id="fm-production-confirm"
            className="fm-tool-btn"
            data-testid="fm-action-production"
            data-production-href={actions.productionHref ? `#${actions.productionHref}` : undefined}
            disabled={toolsDisabled || !actions.canOpenProductionModal}
            title={actions.productionBlockedReason ?? undefined}
            onClick={onOpenProductionModal}
          >
            <Icon name="factory" className="ic fm-tool-ico" />
            <span className="nw">{actions.queueError ? '重新确认生产建筑' : '持续生产'}</span>
          </button>

          {!toolsDisabled && actions.trainTotalHref ? (
            <Link
              id="fm-train-total"
              className="fm-tool-btn"
              data-testid="fm-action-train-total"
              to={actions.trainTotalHref}
              onClick={(event) => {
                if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                event.preventDefault();
                onNavigateTool(actions.trainTotalHref!, 'fm-train-total');
              }}
            >
              <Icon name="calculator" className="ic fm-tool-ico" />
              <span className="nw">核对训练总价</span>
            </Link>
          ) : (
            <button
              type="button"
              id="fm-train-total"
              className="fm-tool-btn"
              data-testid="fm-action-train-total"
              disabled
              title={actions.trainTotalBlockedReason ?? undefined}
            >
              <Icon name="calculator" className="ic fm-tool-ico" />
              <span className="nw">核对训练总价</span>
            </button>
          )}
        </div>
      </div>

      <section id={bodyId} className="fm-details-body" hidden={!detailsOpen} data-testid="fm-details-body" aria-label="配兵依据与费用明细">
        <div className="fm-details-col">
          <div className="fm-details-block">
            <h3>选用时机与转线</h3>
            {route.title !== displayTitle && <p className="fm-details-route-fullname">{route.title}</p>}
            <p>{guidance.when}</p>
            <p>{guidance.keepOrStop}</p>
            {guidance.civNote && <p>{guidance.civNote}</p>}
          </div>

          <div className="fm-details-block" data-testid="formation-readiness">
            <h3>训练点与研究</h3>
            {readiness.unavailableReason ? (
              <p className="fm-details-warn" role="alert">
                {readiness.unavailableReason}
              </p>
            ) : (
              <>
                <ul className="fm-queue-list" data-testid="formation-training-queues">
                  {readiness.queues.map((queue) => {
                    const unitDomId = formationEntityDomId(route.id, queue.unit, 'queue');
                    const buildingDomId = formationEntityDomId(route.id, queue.building, 'queue');
                    const missingUnlocks = missingUnlockByUnit.get(queue.unitId) ?? [];
                    return (
                      <li className="fm-queue-item" key={`${queue.unitId}-${queue.buildingId}`}>
                        <Link
                          id={unitDomId}
                          className="fm-entity-link"
                          to={queue.unit.href}
                          onClick={(event) => onEntityClick(event, civ, route.id, queue.unit, queue.unit.href, unitDomId)}
                        >
                          {queue.unitZh}
                        </Link>
                        <span className="fm-queue-arrow" aria-hidden="true">
                          <Icon name="arrow-right" />
                        </span>
                        <Link
                          id={buildingDomId}
                          className="fm-entity-link"
                          to={queue.building.href}
                          onClick={(event) => onEntityClick(event, civ, route.id, queue.building, queue.building.href, buildingDomId)}
                        >
                          {queue.buildingZh}
                        </Link>
                        {missingUnlocks.map((zh) => (
                          <span key={zh} className="fm-queue-tag" data-testid={`fm-queue-unlock-${queue.unitId}`}>
                            需先研究{zh}
                          </span>
                        ))}
                      </li>
                    );
                  })}
                </ul>

                {readiness.prerequisites.length > 0 && (
                  <p className="fm-prereq-line" data-testid="formation-prerequisites">
                    <strong className="fm-inline-heading">升级前置</strong>
                    {readiness.prerequisites.map((prereq) => {
                      const entity = entityForPrereq(prereq);
                      const domId = formationEntityDomId(route.id, entity, 'prereq');
                      return (
                        <span key={prereq.key} className="fm-inline-link-item">
                          <Link
                            id={domId}
                            className="fm-entity-link"
                            to={prereq.href}
                            onClick={(event) => onEntityClick(event, civ, route.id, entity, prereq.href, domId)}
                          >
                            {prereq.label}
                          </Link>
                          {prereq.free && <em className="fm-free-tag">（免费）</em>}
                        </span>
                      );
                    })}
                  </p>
                )}

                {relatedTechLinks.length > 0 && (
                  <p className="fm-prereq-line" data-testid="formation-unique-techs">
                    <strong className="fm-inline-heading">相关科技</strong>
                    {relatedTechLinks.map((tech) => {
                      const domId = `fm-unique-tech-${tech.id}`;
                      return (
                        <Link
                          key={tech.id}
                          id={domId}
                          className="fm-entity-link fm-inline-link-item"
                          to={tech.href}
                          onClick={(event) => onEntityClick(event, civ, route.id, tech, tech.href, domId)}
                        >
                          {tech.zh}
                        </Link>
                      );
                    })}
                  </p>
                )}

                <div className="fm-summary-box" data-testid="formation-cost-notes">
                  {readiness.upgradeFromZeroCost && (
                    <div className="fm-summary-row">
                      <span>另付研究费</span>
                      <span data-testid="formation-upgrade-cost">
                        <CompactCost cost={readiness.upgradeFromZeroCost} />
                      </span>
                    </div>
                  )}
                  {readiness.continuation && (
                    <div className="fm-summary-row" data-testid="formation-upgrade-continuation">
                      <span>沿用{readiness.continuation.priorLabels.join('、')}后还需约</span>
                      <span>
                        <CompactCost cost={readiness.continuation.remainingCost} />
                      </span>
                    </div>
                  )}
                  <div className="fm-summary-row">
                    <span>满产每分钟消耗</span>
                    <span data-testid="formation-sustain-cost">
                      <CompactCost cost={readiness.sustainPerMinute} />
                    </span>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>

        <div className="fm-details-col">
          <div className="fm-details-block" data-testid="fm-unit-price-breakdown">
            <h3>单价与配比</h3>
            <div className="fm-breakdown-list">
              {(evaluation.rows ?? []).map((row) => (
                <div key={row.unitId} className="fm-breakdown-item" data-testid={`fm-breakdown-row-${row.unitId}`}>
                  <div className="fm-breakdown-head">
                    <strong className="fm-breakdown-name">
                      {row.unitZh} · <span className="num nw">{formatShareTenths(row.shareTenths)}</span>
                    </strong>
                    <span className="fm-breakdown-unit-cost">
                      {row.unitBatchCost ? (
                        row.trainCount > 1 ? (
                          <>
                            <span className="num nw">每批 {row.trainCount} 名</span> <CompactCost cost={row.unitBatchCost} emptyText="0" />
                          </>
                        ) : (
                          <>
                            <span className="nw">每名</span> <CompactCost cost={row.unitBatchCost} emptyText="0" />
                          </>
                        )
                      ) : evaluation.pricingStatus === 'unlock-required' ? (
                        <span className="nw">待确认解锁</span>
                      ) : (
                        <span className="nw">估算</span>
                      )}
                    </span>
                  </div>
                  {row.trainCount > 1 && (
                    <div className="fm-batch-subbox" data-testid={`fm-batch-subbox-${row.unitId}`}>
                      <p>
                        实付 <span className="num nw">{row.billedBatches} 批</span>，产出 <span className="num nw">{row.deliveredQty} 名</span>，留余{' '}
                        <span className="num nw">{row.surplusQty} 名</span>。
                      </p>
                      {row.subtotal && (
                        <p>
                          <CompactCost cost={row.subtotal} emptyText="0" />
                        </p>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>

          {otherGoldSlots.length > 0 && (
            <div className="fm-details-block" data-testid="fm-gold-delta-list">
              <h3>其他档位用金差额</h3>
              <div className="fm-delta-rows">
                {otherGoldSlots.map((slot) => (
                  <div key={slot.tierId} className="fm-delta-row" data-testid={`fm-gold-delta-${slot.tierId}`}>
                    <span>{slot.label}</span>
                    <span className="fm-delta-val num nw">
                      {slot.fallbackTotal !== null
                        ? '兵量不足，暂不比较'
                        : slot.goldDelta === null
                          ? '无法精确比较'
                          : slot.goldDelta === 0
                            ? '用金相同'
                            : `${slot.goldDelta > 0 ? '多用 ' : '少用 '}${fmtVal(Math.abs(slot.goldDelta))} 金`}
                    </span>
                  </div>
                ))}
              </div>
              <p className="fm-details-footnote">按相同兵量，与各档默认搭配比较。</p>
            </div>
          )}

          <div className="fm-details-block" data-testid="formation-basis-note">
            <h3>费用口径</h3>
            <p>
              按{AGE_FULL[route.age]}的兵种职责分配人数。训练费不含研究、建筑与住房。<span className="num nw">DE {DATA_PATCH.build}</span>
              {appliedTechSummary.length > 0 ? ` · 已计：${appliedTechSummary.join('、')}` : ''}
            </p>
          </div>
        </div>

        <div className="fm-details-links">
          <Link
            id={`formation-${route.id}-techtree`}
            className="fm-ext-link"
            to={`/civ/${encodeURIComponent(civ)}#techtree`}
            onClick={(event) =>
              onEntityClick(
                event,
                civ,
                route.id,
                { id: 0, kind: 'tech', zh: '科技树', href: `/civ/${encodeURIComponent(civ)}#techtree` },
                `/civ/${encodeURIComponent(civ)}#techtree`,
                `formation-${route.id}-techtree`,
              )
            }
          >
            查看科技树
          </Link>
          <a className="fm-ext-link" href={guidance.strategyHref} target="_blank" rel="noreferrer">
            <span>查看完整打法</span>
            <Icon name="external-link" />
          </a>
          <a className="fm-ext-link" href={guidance.reviewHref} target="_blank" rel="noreferrer">
            <span>反馈数据或建议有误</span>
            <Icon name="external-link" />
          </a>
        </div>
      </section>
    </>
  );
}
