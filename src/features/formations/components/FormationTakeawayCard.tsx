import { type MouseEvent } from 'react';
import { Link } from 'react-router-dom';
import { civByEn } from '../../../data';
import { ENEMY_THREAT_LABELS } from '../../../domain/formationEnemyCatalog';
import type {
  DirectedFormationProjection,
  FormationBatchProjection,
  FormationCatalog,
  FormationEntityLink,
  FormationRouteView,
} from '../../../domain/civFormations';
import { UnitIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import { describeBatchFormationActions } from '../logic/formationActions';
import { formationEntityDomId } from '../logic/useFormationsReturn';
import { FormationResearchDetails } from './FormationResearchDetails';

export type RememberEntityFn = (
  event: MouseEvent<HTMLAnchorElement>,
  civ: string,
  routeId: string,
  entity: FormationEntityLink,
  to?: string,
  domId?: string,
) => void;

const AGE_FULL = { 2: '封建时代', 3: '城堡时代', 4: '帝王时代' } as const;

function entityFromHref(href: string, zh: string): FormationEntityLink {
  const match = href.match(/^\/(unit|building|tech)\/(\d+)/);
  if (match) return { id: Number(match[2]), kind: match[1] as 'unit' | 'building' | 'tech', zh, href };
  return { id: 0, kind: 'tech', zh, href };
}

function exactEnemyGateHint(directed: DirectedFormationProjection, fallback: string | null): string {
  if (directed.enemy.mode === 'none') return '尚未确认对手主力，请先填写敌情。';
  if (directed.enemy.mode === 'kind' && directed.enemy.wing !== undefined) return '只报两个大类时不配示例，请改填具体敌方兵种后再试算对战。';
  if (directed.enemy.mode === 'kind' && !directed.enemy.exampleActive) return '只知道对手类型。选用具名示例后才能试算。';
  if (directed.enemy.mode === 'specific' && directed.enemy.partnerMode === 'unknown' && !directed.enemy.testSeenOnly) {
    return '还不清楚对手的搭档。只测所见主力会漏算搭档。';
  }
  return fallback ?? '填写敌情后可试算对战。';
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
  onEntityClick,
}: FormationTakeawayCardProps) {
  const { route, readiness, guidance } = view;
  const { exampleSpec } = directed;
  const { evaluation, duel, production } = batch;
  const actions = describeBatchFormationActions(batch);
  const ourCivZh = civByEn(civ)?.zh ?? civ;
  const bSide = duel.bSide;
  const bCivZh = bSide ? (civByEn(bSide.civ)?.zh ?? bSide.civ) : '';
  const exampleActive = directed.enemy.mode === 'kind' && directed.enemy.exampleActive;

  const ourTechText = duel.aTechIds.length
    ? `我方已研${duel.aTechIds.map((tid) => catalog.core.techById[tid]?.zh ?? tid).join('、')}，对手未选战斗科技。`
    : '双方均未选战斗科技。';

  const canLaunchDuel = Boolean(actions.duelHref && !hasLocalDraftError && !projectionPending);
  const canLaunchProd = Boolean(actions.canOpenProductionModal && !hasLocalDraftError && !projectionPending);
  const duelLabel = exampleActive ? '用示例试算 PK' : duel.trebuchetExcluded ? '仅测野战单位' : '单位 PK 实算';
  const productionLabel = actions.queueError ? '重新确认生产建筑' : '持续生产';

  const primaryHint = (() => {
    if (projectionPending || editorOpen) return null;
    if (hasLocalDraftError) return actions.duelBlockedReason ?? '请先更正冲突或越界参数后再带入单位 PK。';
    if (!actions.duelHref && actions.enemyGateHint) return exactEnemyGateHint(directed, actions.enemyGateHint);
    if (!actions.duelHref && actions.duelBlockedReason) return actions.duelBlockedReason;
    if (actions.partialNotes.length > 0) return actions.partialNotes[0]!;
    if (!actions.canOpenProductionModal && actions.productionBlockedReason) return actions.productionBlockedReason;
    return null;
  })();

  const supportPills: FormationEntityLink[] = [];
  const seenSupport = new Set<string>();
  const pushPill = (entity: FormationEntityLink) => {
    const key = `${entity.kind}:${entity.id}:${entity.href}`;
    if (!seenSupport.has(key)) {
      seenSupport.add(key);
      supportPills.push(entity);
    }
  };
  for (const prereq of readiness.prerequisites) pushPill(entityFromHref(prereq.href, prereq.label));
  for (const tech of view.presetUniqueTechs) pushPill({ id: tech.techId, kind: 'tech', zh: tech.label, href: tech.href });
  for (const entity of view.supportEntities) pushPill(entity);

  const renderEnemySummary = () => {
    if (!bSide || bSide.isExample) return null;
    return (
      <div className="fm-enemy-mini is-known" data-testid="fm-takeaway-enemy">
        <b>
          {bSide.isExample ? '示例对手 · 侦察信息未知' : bSide.seenOnly ? '敌方（仅测所见）' : '敌方'}{!bSide.isExample && ` · ${bCivZh} · ${AGE_FULL[bSide.age]}`}
        </b>
        <span className="fm-enemy-mini-units">
          {bSide.unitIds.map((uid) => {
            const unit = catalog.core.unitById[uid];
            const href = `/unit/${uid}?civ=${encodeURIComponent(bSide.civ)}`;
            const entity: FormationEntityLink = { id: uid, kind: 'unit', zh: unit?.zh ?? String(uid), href };
            const domId = formationEntityDomId(route.id, entity, 'takeaway-enemy');
            return (
              <Link key={uid} id={domId} className="fm-unit-link" to={href} onClick={(event) => onEntityClick(event, civ, route.id, entity, href, domId)}>
                {unit && <UnitIcon u={unit} />}
                <span>{entity.zh}</span>
              </Link>
            );
          })}
        </span>
        <span>
          按每行 <span className="num nw">10 名</span>试算
          {bSide.seenOnly ? '，未计未知搭档。' : ''}
        </span>
      </div>
    );
  };

  const renderActionZone = () => {
    if (editorOpen) return null;
    if (projectionPending) {
      return (
        <div className="fm-batch-pending" role="status" data-testid="fm-takeaway-pending">
          <p>正在核对兵种和训练费…</p>
          <p className="fm-batch-pending-sub">已保留你的选择，核对完成后再测算。</p>
        </div>
      );
    }

    return (
      <div className="fm-action-zone" data-testid="fm-action-zone">
        {renderEnemySummary()}
        {duel.aTechIds.length > 0 && (
          <p className="fm-action-tech-note" data-testid="fm-takeaway-techs">
            {ourTechText}
          </p>
        )}

        {exampleSpec && directed.enemy.mode === 'kind' && (
          <div className="fm-example-box" data-testid="fm-example-box">
            {exampleActive ? (
              <div className="fm-example-active-row">
                <p className="fm-example-title">示例对手 · 侦察信息未知</p>
                <button type="button" className="fm-btn fm-btn-sm" data-testid="fm-remove-example" aria-pressed="true" onClick={onToggleExample}>
                  移除示例
                </button>
              </div>
            ) : (
              <>
                <p className="fm-example-title">
                  {ENEMY_THREAT_LABELS[directed.enemy.kind]}常见示例 · {civByEn(exampleSpec.civ)?.zh ?? exampleSpec.civ} {AGE_FULL[exampleSpec.age]}{' '}
                  {exampleSpec.unitZh}
                  <span className="num nw">（×10）</span>。侦察信息未知。
                </p>
                {exampleSpec.limited && <p className="fm-example-note">示例尚未完全核实，仅用于试算。</p>}
                <button type="button" className="fm-btn fm-btn-sm fm-btn-primary" data-testid="fm-use-example" onClick={onToggleExample}>
                  选用示例
                </button>
              </>
            )}
          </div>
        )}

        {actions.trebuchetNote && (
          <div className="fm-trebuchet-box" data-testid="fm-trebuchet-note">
            <p>{actions.trebuchetNote}</p>
          </div>
        )}

        {actions.fastFallbackNotice && (
          <p className="fm-fast-fallback-note" data-testid="fm-fast-fallback-note">
            {actions.fastFallbackNotice}
          </p>
        )}

        {actions.queueError && (
          <p className="fm-queue-error" role="alert" data-testid="fm-queue-error">
            {actions.queueError}
          </p>
        )}

        {primaryHint && (
          <p className="fm-action-primary-hint" id="fm-empty-duel-hint" data-testid="fm-empty-duel-hint">
            {primaryHint}
          </p>
        )}

        <div className="fm-action-row">
          {canLaunchDuel && actions.duelHref ? (
            <Link
              id="fm-duel"
              className="fm-btn fm-btn-primary"
              data-testid="fm-duel-link"
              to={actions.duelHref}
              onClick={(event) =>
                onEntityClick(event, civ, route.id, { id: 0, kind: 'unit', zh: duelLabel, href: actions.duelHref! }, actions.duelHref, 'fm-duel')
              }
            >
              {duelLabel}
            </Link>
          ) : (
            <button type="button" id="fm-duel" className="fm-btn fm-btn-primary" data-testid="fm-duel-disabled" disabled aria-describedby={primaryHint ? 'fm-empty-duel-hint' : undefined}>
              {duelLabel}
            </button>
          )}
          <button
            type="button"
            id="fm-production-confirm"
            className="fm-btn fm-btn-secondary"
            data-testid="fm-production-confirm"
            data-production-href={production.href ?? undefined}
            disabled={!canLaunchProd}
            onClick={onOpenProductionModal}
          >
            {productionLabel}
          </button>
        </div>

        {production.href && (
          <p className="fm-production-caption" data-testid="fm-production-caption">
            按专用建筑算每分钟消耗
          </p>
        )}
        <p className="fm-takeaway-foot" data-testid="fm-takeaway-foot">
          {ourCivZh} · <span className="num nw">{evaluation.total} 名</span> · 测算页改动不回写
        </p>
      </div>
    );
  };

  return (
    <>
      <div className="fm-main-insights" data-testid="fm-takeaway-card">
        <section className="fm-insight-card fm-why-card" data-testid="fm-why-card" aria-labelledby="fm-why-heading">
          <h4 id="fm-why-heading">为什么这样配</h4>
          <p>{guidance.when}</p>
          <p>{guidance.keepOrStop}</p>
          {guidance.civNote && <p>{guidance.civNote}</p>}
          <div className="fm-support-block" data-testid="fm-support-pills">
            <h5>升级前置与关键支点</h5>
            {supportPills.length > 0 ? (
              <div className="fm-support-pill-list">
                {supportPills.map((entity) => {
                  const domId = formationEntityDomId(route.id, entity, 'support');
                  return (
                    <Link
                      key={`${entity.kind}-${entity.id}-${entity.href}`}
                      id={domId}
                      className="fm-prereq-pill"
                      to={entity.href}
                      onClick={(event) => onEntityClick(event, civ, route.id, entity, entity.href, domId)}
                    >
                      {entity.zh}
                    </Link>
                  );
                })}
              </div>
            ) : (
              <p className="fm-support-empty">无需额外升级前置。</p>
            )}
          </div>
        </section>

        <section className="formation-weakness fm-insight-card fm-action-card" data-testid="fm-action-card" aria-labelledby="fm-weakness-heading">
          <h4 id="fm-weakness-heading">
            <Icon name="triangle-alert" />
            最怕什么 · 核心短板
          </h4>
          <p className="fm-weakness-text">{route.weakness}</p>
          {renderActionZone()}
        </section>
      </div>

      <FormationResearchDetails
        view={view}
        evaluation={evaluation}
        civ={civ}
        costNotesOpen={costNotesOpen}
        onCostNotesOpenChange={onCostNotesOpenChange}
        onEntityClick={onEntityClick}
      />
    </>
  );
}
