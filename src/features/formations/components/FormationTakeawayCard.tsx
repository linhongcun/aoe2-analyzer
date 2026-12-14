import { Fragment, type MouseEvent } from 'react';
import { Link } from 'react-router-dom';
import { civByEn } from '../../../data';
import { DATA_PATCH } from '../../../data/sources';
import type {
  DirectedFormationProjection,
  FormationBatchProjection,
  FormationCatalog,
  FormationEntityLink,
  FormationReadinessContinuation,
  FormationRouteView,
} from '../../../domain/civFormations';
import { entityCivLink } from '../../../domain/civRoute';
import type { Cost } from '../../../domain/types';
import { BuildingIcon, RK, StatIcon, UnitIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import { describeBatchFormationActions } from '../logic/formationActions';
import { formationEntityDomId } from '../logic/useFormationsReturn';

export type RememberEntityFn = (
  event: MouseEvent<HTMLAnchorElement>,
  civ: string,
  routeId: string,
  entity: FormationEntityLink,
  to?: string,
  domId?: string,
) => void;

const RESOURCES = ['Food', 'Wood', 'Gold', 'Stone'] as const;
const RES_SHORT: Record<(typeof RESOURCES)[number], string> = { Food: '食', Wood: '木', Gold: '金', Stone: '石' };
const COST_ZH: Record<(typeof RESOURCES)[number], string> = { Food: '食物', Wood: '木材', Gold: '黄金', Stone: '石料' };
const AGE_FULL = { 2: '封建时代', 3: '城堡时代', 4: '帝王时代' } as const;
const COVERAGE_LABEL = { full: '完整覆盖', partial: '部分覆盖', insufficient: '条件不足', none: '暂无专解' } as const;
const COST_BASIS_NOTE = '同一座建筑不能同时训练两行。升级费不含升代、建筑和未选强化。每分钟按所列建筑持续训练估算。';
const MODEL_BOUNDARY_NOTE = 'PK 按当前顺序进入混编。开阔平地自动接战，未模拟持续后撤、补兵和实际操作。行序、研究和人数改变后，请重新试算。';
const fmt = (value: number) => value.toLocaleString('zh-CN', { maximumFractionDigits: 2 });

function CostChips({ cost, suffix = '', unavailable = '暂无法核算' }: { cost: Cost | null | undefined; suffix?: string; unavailable?: string }) {
  if (cost === null || cost === undefined) return <span className="formation-cost-missing">{unavailable}</span>;
  const entries = RESOURCES.map((key) => [key, cost[key] ?? 0] as const).filter(([, value]) => value > 0);
  if (!entries.length) return <span className="formation-cost-zero">无需另付</span>;
  return (
    <span className="formation-cost-chips">
      {entries.map(([key, value]) => (
        <span className="formation-cost-item num nw" key={key}>
          <StatIcon k={RK[key] ?? ''} t="" />
          {fmt(value)} {RES_SHORT[key]}
          {suffix}
        </span>
      ))}
    </span>
  );
}

function ContinuationNote({ continuation }: { continuation: FormationReadinessContinuation }) {
  const entries = RESOURCES.map((key) => [key, continuation.remainingCost[key] ?? 0] as const).filter(([, value]) => value > 0);
  return (
    <p className="formation-continuation-note">
      若已完成{continuation.priorLabels.join('、')}升级，
      {entries.length ? (
        <>
          还需{' '}
          {entries.map(([key, value], index) => (
            <Fragment key={key}>
              {index > 0 ? ' ' : null}
              <span className="num nw">
                {fmt(value)} {COST_ZH[key]}
              </span>
            </Fragment>
          ))}
          。
        </>
      ) : (
        '无需另付升级费用。'
      )}
    </p>
  );
}

function entityFromHref(href: string, zh: string): FormationEntityLink {
  const match = href.match(/^\/(unit|building|tech)\/(\d+)/);
  if (match) return { id: Number(match[2]), kind: match[1] as 'unit' | 'building' | 'tech', zh, href };
  return { id: 0, kind: 'tech', zh, href };
}

interface FormationTakeawayCardProps {
  readonly view: FormationRouteView;
  readonly directed: DirectedFormationProjection;
  readonly batch: FormationBatchProjection;
  readonly civ: string;
  readonly catalog: FormationCatalog;
  readonly editorOpen: boolean;
  readonly projectionPending?: boolean;
  readonly hasLocalDraftError?: boolean;
  readonly costNotesOpen: boolean;
  readonly onCostNotesOpenChange: (open: boolean) => void;
  readonly onToggleExample: () => void;
  readonly onOpenProductionModal: () => void;
  readonly onToggleUnlockTech: (techId: number, zh: string) => void;
  readonly onEntityClick: RememberEntityFn;
}

export function FormationTakeawayCard({
  view,
  directed,
  batch,
  civ,
  catalog,
  editorOpen,
  projectionPending = false,
  hasLocalDraftError = false,
  costNotesOpen,
  onCostNotesOpenChange,
  onToggleExample,
  onOpenProductionModal,
  onToggleUnlockTech,
  onEntityClick,
}: FormationTakeawayCardProps) {
  const { route } = view;
  const { readiness, exampleSpec } = directed;
  const { evaluation, duel, production } = batch;
  const actions = describeBatchFormationActions(batch);
  const ourCivZh = civByEn(civ)?.zh ?? civ;
  const notesId = `formation-${route.id}-cost-notes`;
  const notesButtonId = `formation-${route.id}-cost-notes-button`;
  const techTreeHref = `/civ/${civ}#techtree`;
  const techTreeDomId = `formation-${route.id}-techtree`;

  const selectionTag = directed.adopted ? '已选调整' : directed.holdActive ? '保留了你选用的组合' : '原组合';
  const supportTag = actions.duelHref
    ? duel.trebuchetExcluded
      ? '仅测野战单位 · 生产完整'
      : 'PK 与生产均可带入'
    : actions.canOpenProductionModal
      ? '仅持续生产'
      : '暂不可测算';

  const bSide = duel.bSide;
  const bCivZh = bSide ? (civByEn(bSide.civ)?.zh ?? bSide.civ) : '';
  const exampleActive = directed.enemy.mode === 'kind' && directed.enemy.exampleActive;
  const activeTier = evaluation.activeTier;
  const qtyByUnit = new Map(activeTier?.rows.map((r) => [r.unitId, r.qty]) ?? []);
  const missingUnlockByUnit = new Map<number, string>();
  if (evaluation.pricingStatus === 'unlock-required') {
    for (const unlock of evaluation.missingUnlocks) {
      for (const uid of unlock.affectedUnitIds) missingUnlockByUnit.set(uid, unlock.zh);
    }
  }

  const ourTechText = duel.aTechIds.length
    ? `我方已研${duel.aTechIds.map((tid) => catalog.core.techById[tid]?.zh ?? tid).join('、')}，对手未选战斗科技。`
    : '双方均未选战斗科技。';
  const canLaunchDuel = Boolean(actions.duelHref && !hasLocalDraftError && !projectionPending);
  const canLaunchProd = Boolean(actions.canOpenProductionModal && !hasLocalDraftError && !projectionPending);

  return (
    <div className="fm-takeaway-wrap" data-testid="fm-takeaway-card">
      <section className="fm-takeaway-box">
        <div className="fm-takeaway-head">
          <h4>本次带入</h4>
          <div className="fm-takeaway-tags">
            <span className="fm-tag" data-testid="fm-selection-tag">
              {selectionTag}
            </span>
            {directed.match && (
              <span className="fm-tag" data-testid="fm-coverage-tag">
                {COVERAGE_LABEL[directed.match.coverage]}
              </span>
            )}
            <span className="fm-tag" data-testid="fm-support-tag">
              {supportTag}
            </span>
          </div>
        </div>

        <div className="fm-side-summary">
          <div className="fm-side-label">
            我方 · {ourCivZh} · {AGE_FULL[directed.ourAge]}
            {activeTier && (
              <>
                {' · '}
                <span className="num nw">
                  {activeTier.shortLabel}档 {evaluation.total} 名
                </span>
              </>
            )}
          </div>
          <div className="fm-side-units">
            {directed.effectiveOurEntities.map((entity) => {
              const unit = catalog.core.unitById[entity.id];
              const domId = formationEntityDomId(route.id, entity, 'takeaway-our');
              const qty = qtyByUnit.get(entity.id);
              return (
                <Link
                  key={entity.id}
                  id={domId}
                  className="fm-unit-link"
                  to={entity.href}
                  onClick={(event) => onEntityClick(event, civ, route.id, entity, entity.href, domId)}
                >
                  {unit && <UnitIcon u={unit} />}
                  <span>{entity.zh}</span>
                  {qty !== undefined && <b className="num nw">{qty} 名</b>}
                </Link>
              );
            })}
          </div>
          {activeTier && activeTier.totalSurplusQty > 0 && !projectionPending && (
            <p className="fm-side-meta" data-testid="fm-takeaway-surplus-note">
              目标 <span className="num nw">{evaluation.total} 名</span>，实际训练{' '}
              <span className="num nw">{activeTier.totalDeliveredQty} 名</span>。多出的{' '}
              <span className="num nw">{activeTier.totalSurplusQty} 名</span>留队，不进 PK。
            </p>
          )}
        </div>

        {projectionPending ? (
          <div className="fm-batch-pending" role="status" data-testid="fm-takeaway-pending">
            <p>正在核对兵种和训练费…</p>
            <p className="fm-batch-pending-sub">已保留你的选择，核对完成后再测算。</p>
          </div>
        ) : !editorOpen ? (
          <div className="fm-destinations-grid">
            <div className="fm-dest-card" data-testid="fm-dest-duel">
              <h5>单位 PK</h5>
              {bSide ? (
                <div className="fm-side-summary fm-side-enemy" data-testid="fm-takeaway-enemy">
                  <div className="fm-side-label">
                    {bSide.isExample ? '示例对手' : bSide.seenOnly ? '敌方（仅测所见）' : '敌方'} · {bCivZh} · {AGE_FULL[bSide.age]}
                  </div>
                  <div className="fm-side-units">
                    {bSide.unitIds.map((uid) => {
                      const unit = catalog.core.unitById[uid];
                      const href = entityCivLink('unit', uid, bSide.civ);
                      const entity: FormationEntityLink = { id: uid, kind: 'unit', zh: unit?.zh ?? String(uid), href };
                      const domId = formationEntityDomId(route.id, entity, 'takeaway-enemy');
                      return (
                        <Link
                          key={uid}
                          id={domId}
                          className="fm-unit-link"
                          to={href}
                          onClick={(event) => onEntityClick(event, civ, route.id, entity, href, domId)}
                        >
                          {unit && <UnitIcon u={unit} />}
                          <span>{entity.zh}</span>
                        </Link>
                      );
                    })}
                  </div>
                  <p className="fm-side-meta">
                    按每行 <span className="num nw">10 名</span>试算
                    {bSide.isExample ? ' · 侦察信息未知' : ''}
                    {bSide.seenOnly ? ' · 只测所见主力，未计未知搭档。' : ''}
                  </p>
                </div>
              ) : (
                <div className="fm-side-summary fm-side-unknown" data-testid="fm-takeaway-unknown-enemy">
                  <div className="fm-side-label">对手 · 未知</div>
                  <p className="fm-side-meta">
                    {actions.enemyGateHint ?? '尚未确认对手主力，暂不能定向 PK。'}
                  </p>
                </div>
              )}

              <p className="fm-side-meta">{ourTechText}</p>

              {exampleSpec && (
                <div className="fm-example-box" data-testid="fm-example-box">
                  <div className="fm-example-copy">
                    <b>
                      示例 · {civByEn(exampleSpec.civ)?.zh ?? exampleSpec.civ} · {AGE_FULL[exampleSpec.age]} · {exampleSpec.unitZh}
                    </b>
                    <span>
                      {exampleSpec.limited
                        ? '封建攻城仅限库曼攻城锤，不能外推到其他文明。'
                        : exampleActive
                          ? '已启用示例对手，仍标记侦察信息未知。'
                          : '只知道对手类型。选用具名示例后才能试算。'}
                    </span>
                  </div>
                  <button
                    type="button"
                    className={`fm-btn fm-btn-sm${exampleActive ? ' is-selected' : ''}`}
                    data-testid={exampleActive ? 'fm-remove-example' : 'fm-use-example'}
                    aria-pressed={exampleActive}
                    onClick={onToggleExample}
                  >
                    {exampleActive ? '移除示例' : '选用这个示例'}
                  </button>
                </div>
              )}

              {actions.trebuchetNote && (
                <div className="fm-trebuchet-box" data-testid="fm-trebuchet-note">
                  <p className="fm-trebuchet-field-list">
                    上场：
                    {duel.aFieldRows.map((r) => `${r.unitZh} ${r.qty} 名`).join('、')}
                  </p>
                  <p id="fm-trebuchet-note" className="fm-trebuchet-note" role="status">
                    {actions.trebuchetNote}
                  </p>
                </div>
              )}

              {actions.fastFallbackNotice && (
                <p className="fm-fast-fallback-note" role="status" data-testid="fm-fast-fallback-note">
                  {actions.fastFallbackNotice}
                </p>
              )}

              {actions.partialNotes.length > 0 && (
                <div role="status">
                  <ul className="formation-partial-notes" data-testid="fm-partial-notes">
                    {actions.partialNotes.map((note) => (
                      <li key={note}>{note}</li>
                    ))}
                  </ul>
                </div>
              )}

              {!canLaunchDuel && actions.duelBlockedReason && !actions.partialNotes.length && (
                <p id="fm-empty-duel-hint" className="fm-empty-duel-hint" data-testid="fm-empty-duel-hint">
                  {actions.duelBlockedReason}
                </p>
              )}
              {!canLaunchDuel && !actions.duelBlockedReason && actions.enemyGateHint && !actions.partialNotes.length && (
                <p id="fm-empty-duel-hint" className="fm-empty-duel-hint" data-testid="fm-empty-duel-hint">
                  {actions.enemyGateHint}
                </p>
              )}

              {duel.needsUnlock && evaluation.missingUnlocks.length > 0 && (
                <div className="fm-dest-fix-row">
                  {evaluation.missingUnlocks
                    .filter((u) => u.selectable)
                    .map((u) => (
                      <button
                        key={u.techId}
                        type="button"
                        className="fm-btn fm-btn-sm"
                        onClick={() => onToggleUnlockTech(u.techId, u.zh)}
                      >
                        假设已研究{u.zh}
                      </button>
                    ))}
                </div>
              )}

              {canLaunchDuel && actions.duelHref && (
                <Link
                  id="fm-duel"
                  className="formation-action formation-action-primary"
                  data-testid="fm-duel-link"
                  to={actions.duelHref}
                  onClick={(event) =>
                    onEntityClick(
                      event,
                      civ,
                      route.id,
                      { id: 0, kind: 'unit', zh: actions.duelLabel, href: actions.duelHref! },
                      actions.duelHref,
                      'fm-duel',
                    )
                  }
                >
                  <Icon name="swords" />
                  <span>{actions.duelLabel}</span>
                </Link>
              )}
            </div>

            <div className="fm-dest-card" data-testid="fm-dest-production">
              <h5>持续生产</h5>
              <p className="fm-dest-copy">按我方专用建筑测算。只带兵种、训练点、座数和适用科技。</p>
              <p className="fm-side-meta">默认每行 1 座，可调整或暂停。满产比例可能与本批不同。</p>

              {production.queueError && (
                <p className="fm-inline-error-text" role="alert" data-testid="fm-queue-error">
                  {production.queueError}
                </p>
              )}

              {!production.queueError && production.blockedReason && (
                <p className="fm-empty-duel-hint" data-testid="fm-prod-blocked-hint">
                  {production.blockedReason}
                </p>
              )}

              {production.needsUnlock && evaluation.missingUnlocks.length > 0 && (
                <div className="fm-dest-fix-row">
                  {evaluation.missingUnlocks
                    .filter((u) => u.selectable)
                    .map((u) => (
                      <button
                        key={u.techId}
                        type="button"
                        className="fm-btn fm-btn-sm"
                        onClick={() => onToggleUnlockTech(u.techId, u.zh)}
                      >
                        假设已研究{u.zh}
                      </button>
                    ))}
                </div>
              )}

              {canLaunchProd && (
                <button
                  type="button"
                  id="fm-production-confirm"
                  className="formation-action formation-action-secondary"
                  data-testid="fm-production-confirm"
                  data-production-href={actions.productionHref ? `#${actions.productionHref}` : undefined}
                  onClick={onOpenProductionModal}
                >
                  <Icon name="factory" />
                  <span>{production.queueError ? '重新确认生产建筑' : '确认生产建筑'}</span>
                </button>
              )}
            </div>
          </div>
        ) : null}

        {!editorOpen && !projectionPending && (
          <p className="fm-takeaway-foot">
            持续生产按专用建筑测算 · 游戏数据 <span className="num nw">DE {DATA_PATCH.build}</span> · 测算页改动不回写
          </p>
        )}
      </section>

      <section className="formation-readiness" data-testid="formation-readiness" aria-labelledby={`formation-${route.id}-readiness-title`}>
        <h4 id={`formation-${route.id}-readiness-title`}>生产与研究条件</h4>
        <div className="formation-readiness-queues">
          {readiness.queues.map((queue, index) => {
            const building = catalog.core.buildingById[queue.buildingId];
            const entity: FormationEntityLink = { id: queue.buildingId, kind: 'building', zh: queue.buildingZh, href: queue.href };
            const domId = `formation-${route.id}-queue-${queue.unitId}-building-${queue.buildingId}`;
            const needUnlockZh = missingUnlockByUnit.get(queue.unitId);
            return (
              <Link
                key={`${queue.unitId}-${queue.buildingId}-${index}`}
                id={domId}
                className="formation-queue-item"
                to={queue.href}
                onClick={(event) => onEntityClick(event, civ, route.id, entity, queue.href, domId)}
              >
                {building && <BuildingIcon b={building} />}
                <span>
                  {queue.unitZh} · {queue.buildingZh} <span className="num nw">1 座</span>
                </span>
                {needUnlockZh && (
                  <small className="fm-queue-unlock-tag" data-testid={`fm-queue-unlock-${queue.unitId}`}>
                    需先研究{needUnlockZh}
                  </small>
                )}
                {queue.trainCount > 1 && <small className="num nw">每批 {queue.trainCount} 名</small>}
              </Link>
            );
          })}
        </div>

        <div className="formation-cost-notes-wrap">
          <button
            type="button"
            id={notesButtonId}
            className="formation-cost-notes-toggle"
            data-testid="fm-cost-notes-toggle"
            aria-expanded={costNotesOpen}
            aria-controls={notesId}
            onClick={() => onCostNotesOpenChange(!costNotesOpen)}
          >
            查看费用与依据 <Icon name="chevron-down" />
          </button>
          <div id={notesId} className="formation-cost-notes" hidden={!costNotesOpen} role="group" aria-labelledby={notesButtonId}>
            <dl className="formation-cost-rows">
              <div>
                <dt>各训一批</dt>
                <dd data-testid="formation-train-batch-cost">
                  <CostChips cost={readiness.trainBatchCost} />
                </dd>
              </div>
              <div>
                <dt>另付研究</dt>
                <dd data-testid="formation-upgrade-cost">
                  <CostChips cost={readiness.upgradeFromZeroCost} />
                  {readiness.continuation && <ContinuationNote continuation={readiness.continuation} />}
                </dd>
              </div>
              <div>
                <dt>满产每分钟</dt>
                <dd data-testid="formation-sustain-cost">
                  <CostChips cost={readiness.sustainPerMinute} suffix="/分" />
                </dd>
              </div>
            </dl>
            <p className="formation-prereq-line" data-testid="formation-prerequisites">
              {readiness.prerequisites.length ? '需先完成：' : '无需额外升级前置。'}
              {readiness.prerequisites.map((prereq, index) => {
                const label = `${prereq.label}${prereq.free ? '（免费）' : ''}`;
                const entity = entityFromHref(prereq.href, prereq.label);
                const domId = `formation-${route.id}-prereq-${prereq.techId}`;
                return (
                  <span key={prereq.techId}>
                    <Link id={domId} to={prereq.href} onClick={(event) => onEntityClick(event, civ, route.id, entity, prereq.href, domId)}>
                      {label}
                    </Link>
                    {index < readiness.prerequisites.length - 1 ? '、' : '。'}
                  </span>
                );
              })}
            </p>
            <p>{COST_BASIS_NOTE}</p>
            <p>{MODEL_BOUNDARY_NOTE}</p>
            <p>
              依据：
              <a href={view.guidance.strategyHref} target="_blank" rel="noreferrer">
                策略条目
              </a>
              {' · '}
              <a href={view.guidance.reviewHref} target="_blank" rel="noreferrer">
                查看评审记录
              </a>
              {view.guidance.playbookLabel ? ` · 通用模板：${view.guidance.playbookLabel}` : ''}
              {directed.match ? ` · ${directed.match.evidenceNote}` : ''}
            </p>
            <div className="formation-cost-notes-techtree">
              <Link
                id={techTreeDomId}
                className="formation-secondary-link"
                to={techTreeHref}
                onClick={(event) =>
                  onEntityClick(event, civ, route.id, { id: 0, kind: 'tech', zh: '科技树', href: techTreeHref }, techTreeHref, techTreeDomId)
                }
              >
                <Icon name="git-branch" />
                <span>查看科技树</span>
              </Link>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
