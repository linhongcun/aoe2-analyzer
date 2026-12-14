import type { RefObject } from 'react';
import { Link } from 'react-router-dom';
import type { Core } from '../../../data/core';
import type {
  DirectedFormationProjection,
  FormationBatchProjection,
  FormationCatalog,
  FormationEntityLink,
  FormationRouteView,
} from '../../../domain/civFormations';
import { formationAnchor } from '../../../domain/formationRoute';
import { AgeImg, BuildingIcon, TechIcon, UnitIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import type { useFormationsBatchControls } from '../logic/useFormationsBatchControls';
import type { useFormationsEnemyControls } from '../logic/useFormationsEnemyControls';
import { formationEntityDomId } from '../logic/useFormationsReturn';
import { FormationAdviceCard } from './FormationAdviceCard';
import { FormationBatchCostCard } from './FormationBatchCostCard';
import { FormationEnemyBar } from './FormationEnemyBar';
import { FormationEnemyEditor } from './FormationEnemyEditor';
import { FormationGoldTiersPanel } from './FormationGoldTiersPanel';
import { FormationProductionModal } from './FormationProductionModal';
import { FormationRosterCard } from './FormationRosterCard';
import { formationPanelId, formationTabId } from './FormationRouteTabs';
import { FormationSquadLockPanel } from './FormationSquadLockPanel';
import { InvalidAdjustmentBanner, InvalidBatchLinkBanner, InvalidEnemyBanner } from './FormationStateCards';
import { FormationTakeawayCard, type RememberEntityFn } from './FormationTakeawayCard';

function EntityCard({
  entity,
  civ,
  routeId,
  core,
  onEntityClick,
}: {
  entity: FormationEntityLink;
  civ: string;
  routeId: string;
  core: Core;
  onEntityClick: RememberEntityFn;
}) {
  const item = entity.kind === 'unit' ? core.unitById[entity.id] : entity.kind === 'building' ? core.buildingById[entity.id] : core.techById[entity.id];
  const icon =
    entity.kind === 'unit' && item ? (
      <UnitIcon u={item as never} />
    ) : entity.kind === 'building' && item ? (
      <BuildingIcon b={item as never} />
    ) : item ? (
      <TechIcon t={item as never} />
    ) : null;

  return (
    <Link
      id={formationEntityDomId(routeId, entity)}
      className="formation-entity"
      to={entity.href}
      onClick={(event) => onEntityClick(event, civ, routeId, entity)}
    >
      {icon}
      <b>{entity.zh}</b>
      {entity.kind !== 'unit' && <small>{entity.kind === 'building' ? '建筑' : '科技'}</small>}
    </Link>
  );
}

function EntityGrid({
  entities,
  civ,
  routeId,
  core,
  onEntityClick,
}: {
  entities: readonly FormationEntityLink[];
  civ: string;
  routeId: string;
  core: Core;
  onEntityClick: RememberEntityFn;
}) {
  return (
    <div className="formation-entity-grid">
      {entities.map((entity) => (
        <EntityCard key={`${entity.kind}-${entity.id}`} entity={entity} civ={civ} routeId={routeId} core={core} onEntityClick={onEntityClick} />
      ))}
    </div>
  );
}

function TechTreeLink({ civ, routeId, onEntityClick, domId }: { civ: string; routeId: string; onEntityClick: RememberEntityFn; domId?: string }) {
  const href = `/civ/${civ}#techtree`;
  const id = domId ?? `formation-${routeId}-techtree`;
  const entity: FormationEntityLink = { id: 0, kind: 'tech', zh: '科技树', href };
  return (
    <Link id={id} className="formation-secondary-link" to={href} onClick={(event) => onEntityClick(event, civ, routeId, entity, href, id)}>
      <Icon name="git-branch" />
      <span>查看科技树</span>
    </Link>
  );
}

function ChoiceGroups({
  view,
  effectiveIds,
  civ,
  catalog,
  onEntityClick,
  onSelectGroup,
  pickAnnouncement,
}: {
  view: FormationRouteView;
  effectiveIds: readonly number[];
  civ: string;
  catalog: FormationCatalog;
  onEntityClick: RememberEntityFn;
  onSelectGroup: (groupIndex: number, unitIds: readonly number[], unitNames: string) => void;
  pickAnnouncement: string;
}) {
  const { route } = view;
  const pureChoice = !route.units.core.length;
  const groupKindLabel = pureChoice ? '主力' : '搭档';
  const matchedChoiceIndex = (route.units.choices ?? []).findIndex((group) => {
    const full = [...new Set([...route.units.core, ...group])];
    return full.length === effectiveIds.length && full.every((id, idx) => id === effectiveIds[idx]);
  });
  const activeChoiceIdx = matchedChoiceIndex >= 0 ? matchedChoiceIndex : view.selectedGroupIndex;

  return (
    <div className="formation-choice-groups">
      {!pureChoice && <h4 className="formation-choice-title">择一搭档（按局势选一组，不同时必出）</h4>}
      {view.choiceGroups.map((group, index) => {
        const selected = index === activeChoiceIdx;
        const unitNames = group.map((unit) => unit.zh).join('＋');
        const unitIds = group.map((unit) => unit.id);
        return (
          <section className={`formation-choice${selected ? ' is-selected' : ''}`} key={unitIds.join('.')}>
            <div className="formation-choice-head">
              <b>
                方案 <span className="num">{index + 1}</span>
              </b>
              {index === 0 && <small>默认</small>}
              <button
                type="button"
                className="formation-choice-select"
                aria-pressed={selected}
                aria-label={`${selected ? '已选' : '选用'}${groupKindLabel}方案 ${index + 1}：${unitNames}`}
                onClick={() => onSelectGroup(index, unitIds, unitNames)}
              >
                {selected ? (
                  <>
                    <Icon name="check" /> 已选
                  </>
                ) : (
                  '选用'
                )}
              </button>
            </div>
            <EntityGrid entities={group} civ={civ} routeId={route.id} core={catalog.core} onEntityClick={onEntityClick} />
          </section>
        );
      })}
      <span className="sr-only" role="status" aria-live="polite" data-testid="formation-pick-live">
        {pickAnnouncement}
      </span>
    </div>
  );
}

type EnemyControls = ReturnType<typeof useFormationsEnemyControls>;
type BatchControls = ReturnType<typeof useFormationsBatchControls>;

interface FormationRoutePanelProps {
  readonly view: FormationRouteView;
  readonly directed: DirectedFormationProjection;
  readonly batch?: FormationBatchProjection;
  readonly civ: string;
  readonly catalog: FormationCatalog;
  readonly multiRoute: boolean;
  readonly editorOpen: boolean;
  readonly projectionPending?: boolean;
  readonly enemyHeadingRef?: RefObject<HTMLHeadingElement>;
  readonly enemyTriggerRef?: RefObject<HTMLButtonElement>;
  readonly adviceHeadingRef?: RefObject<HTMLHeadingElement>;
  readonly pickAnnouncement?: string;
  readonly adviceAnnouncement?: string;
  readonly costNotesOpen: boolean;
  readonly onCostNotesOpenChange: (open: boolean) => void;
  readonly onEntityClick: RememberEntityFn;
  readonly onSelectGroup: (groupIndex: number, unitIds: readonly number[], unitNames: string) => void;
  readonly enemyControls: EnemyControls;
  readonly batchControls: BatchControls;
}

export function FormationRoutePanel({
  view,
  directed,
  batch,
  civ,
  catalog,
  multiRoute,
  editorOpen,
  projectionPending = false,
  enemyHeadingRef,
  enemyTriggerRef,
  adviceHeadingRef,
  pickAnnouncement = '',
  adviceAnnouncement = '',
  costNotesOpen,
  onCostNotesOpenChange,
  onEntityClick,
  onSelectGroup,
  enemyControls,
  batchControls,
}: FormationRoutePanelProps) {
  const { route } = view;
  const anchor = formationAnchor(route.id);
  const panelProps = multiRoute ? { id: formationPanelId(route.id), role: 'tabpanel' as const, 'aria-labelledby': formationTabId(route.id) } : {};
  const unavailable = view.unavailable || directed.readiness.status === 'unavailable';

  if (unavailable) {
    return (
      <div className="formation-card formation-warning" data-testid="formation-route-panel" {...panelProps}>
        <div className="formation-card-heading">
          <h3 id={anchor} tabIndex={-1}>
            {route.title}
          </h3>
          <span className="formation-age-badge">
            <AgeImg age={route.age} />
            {view.ageLabel}
          </span>
        </div>
        <div role="alert">
          <h4 className="formation-unavailable-title">这组兵暂时无法测算</h4>
          <p className="formation-unavailable-body">
            {directed.readiness.unavailableReason ?? '该路线的核心主力单位在当前游戏数据版本中暂不可用。'}原始兵种：
            {view.activeUnits.map((unit) => unit.zh).join('、') || '未收录'}。
          </p>
        </div>
        <EntityGrid entities={view.activeUnits} civ={civ} routeId={route.id} core={catalog.core} onEntityClick={onEntityClick} />
        <div className="formation-state-actions">
          <TechTreeLink civ={civ} routeId={route.id} onEntityClick={onEntityClick} />
        </div>
      </div>
    );
  }

  const pureChoice = !route.units.core.length && Boolean(route.units.choices?.length);
  const mixedChoice = Boolean(route.units.core.length && route.units.choices?.length);
  const hasActiveEnemy = directed.enemy.mode !== 'none' && !directed.enemyError;
  const evaluation = batch?.evaluation;

  const handleCloseProductionModal = () => {
    batchControls.setProductionModalOpen(false);
    requestAnimationFrame(() => document.getElementById('fm-production-confirm')?.focus());
  };

  return (
    <div className={`formation-card${hasActiveEnemy ? ' has-enemy-intel' : ''}`} data-testid="formation-route-panel" {...panelProps}>
      <header className="formation-route-head">
        <div className="formation-card-heading">
          <h3 id={anchor} tabIndex={-1}>
            {route.title}
          </h3>
          <span className="formation-head-meta">
            <span className="formation-age-badge">
              <AgeImg age={route.age} />
              {view.ageLabel}
            </span>
            {view.candidate && <span className="formation-candidate-badge">候选路线</span>}
          </span>
        </div>
      </header>

      <FormationEnemyBar
        enemy={directed.enemy}
        catalog={catalog}
        holdActive={directed.holdActive}
        editorOpen={editorOpen}
        headingRef={enemyHeadingRef}
        triggerRef={enemyTriggerRef}
        onOpenEditor={enemyControls.handleOpenEnemyEditor}
        onSubmitKind={enemyControls.handleSubmitKind}
        onClearEnemy={enemyControls.handleClearEnemy}
        onRestoreOriginal={enemyControls.handleRestoreOriginal}
      />

      {directed.enemyError && !editorOpen && (
        <InvalidEnemyBanner reason={directed.enemyError} onClear={enemyControls.handleClearInvalidEnemy} onEdit={enemyControls.handleOpenEnemyEditor} />
      )}

      {directed.adjustmentError && !editorOpen && (
        <InvalidAdjustmentBanner reason={directed.adjustmentError} onRestore={enemyControls.handleRestoreOriginal} />
      )}

      {evaluation?.linkError && !editorOpen && (
        <InvalidBatchLinkBanner reason={evaluation.linkError} onReset={batchControls.handleResetBadBatchLink} />
      )}

      {editorOpen && (
        <FormationEnemyEditor
          initialEnemy={directed.enemy}
          catalog={catalog}
          onSubmitKind={enemyControls.handleSubmitKind}
          onSubmitSpecific={enemyControls.handleSubmitSpecific}
          onCancel={enemyControls.handleCancelEnemyEditor}
        />
      )}

      <div className="fm-batch-grid">
        <div className="fm-grid-roster">
          {!editorOpen && directed.match && (
            <FormationAdviceCard
              directed={directed}
              catalog={catalog}
              headingRef={adviceHeadingRef}
              announcement={adviceAnnouncement}
              onAdopt={enemyControls.handleAdoptProposal}
              onUndo={enemyControls.handleUndoProposal}
              onToggleTight={enemyControls.handleToggleTight}
              onToggleFieldDrop={enemyControls.handleToggleFieldDrop}
              onToggleDeclaredTech={enemyControls.handleToggleDeclaredTech}
              onToggleSeenOnly={enemyControls.handleToggleSeenOnly}
            />
          )}

          {evaluation && (
            <FormationRosterCard
              view={view}
              directed={directed}
              evaluation={evaluation}
              civ={civ}
              catalog={catalog}
              projectionPending={projectionPending}
              totalDraft={batchControls.totalDraft}
              totalDraftError={batchControls.totalDraftError}
              onTotalInputChange={batchControls.handleTotalInputChange}
              onStepTotal={batchControls.handleStepTotal}
              onResetTotalTo={batchControls.handleResetTotalTo}
              onUnlockSquad={batchControls.handleUnlockSquad}
              onEntityClick={onEntityClick}
            />
          )}

          {evaluation && !editorOpen && (
            <FormationSquadLockPanel
              directed={directed}
              evaluation={evaluation}
              catalog={catalog}
              onApplySquadLock={batchControls.handleApplySquadLock}
            />
          )}

          <section className="formation-block">
            <h4>{pureChoice ? '现在出什么 · 主力兵种（按局势择一，不同时必出）' : mixedChoice ? '现在出什么 · 必配主力' : '现在出什么 · 主力兵种'}</h4>
            {!!view.coreUnits.length && <EntityGrid entities={view.coreUnits} civ={civ} routeId={route.id} core={catalog.core} onEntityClick={onEntityClick} />}
            {!!view.choiceGroups.length && (
              <ChoiceGroups
                view={view}
                effectiveIds={directed.effectiveOurUnits}
                civ={civ}
                catalog={catalog}
                onEntityClick={onEntityClick}
                onSelectGroup={onSelectGroup}
                pickAnnouncement={pickAnnouncement}
              />
            )}
          </section>
        </div>

        <div className="fm-grid-tiers">
          {evaluation && (
            <FormationGoldTiersPanel
              evaluation={evaluation}
              projectionPending={projectionPending}
              shiftDraft={batchControls.shiftDraft}
              shiftDraftError={batchControls.shiftDraftError}
              hasTotalError={Boolean(batchControls.totalDraftError || evaluation.inPlaceError?.kind === 'total-out-of-range')}
              announcement={batchControls.batchAnnouncement}
              onShiftInputChange={batchControls.handleShiftInputChange}
              onStepShift={batchControls.handleStepShift}
              onResetShiftToOne={batchControls.handleResetShiftToOne}
              onSelectTier={batchControls.handleSelectTier}
            />
          )}
        </div>

        <div className="fm-grid-cost">
          {batch && evaluation && (
            <FormationBatchCostCard
              routeId={route.id}
              civ={civ}
              catalog={catalog}
              evaluation={evaluation}
              trainTotal={batch.trainTotal}
              projectionPending={projectionPending}
              hasLocalDraftError={batchControls.hasLocalDraftError}
              batchCostOpen={batchControls.batchCostOpen}
              onBatchCostOpenChange={batchControls.setBatchCostOpen}
              onToggleUnlockTech={batchControls.handleToggleUnlockTech}
              onToggleCostTech={batchControls.handleToggleCostTech}
              onEntityClick={onEntityClick}
            />
          )}
        </div>

        <div className="fm-grid-takeaway">
          {batch && (
            <FormationTakeawayCard
              view={view}
              directed={directed}
              batch={batch}
              civ={civ}
              catalog={catalog}
              editorOpen={editorOpen}
              projectionPending={projectionPending}
              hasLocalDraftError={batchControls.hasLocalDraftError}
              costNotesOpen={costNotesOpen}
              onCostNotesOpenChange={onCostNotesOpenChange}
              onToggleExample={enemyControls.handleToggleExample}
              onOpenProductionModal={() => batchControls.setProductionModalOpen(true)}
              onToggleUnlockTech={batchControls.handleToggleUnlockTech}
              onEntityClick={onEntityClick}
            />
          )}
          <section className="formation-weakness">
            <h4>
              <Icon name="triangle-alert" className="formation-warning-icon" />
              最怕什么 · 核心短板
            </h4>
            <p>{route.weakness}</p>
          </section>
        </div>

        <div className="fm-grid-extra">
          {!!view.supportEntities.length && (
            <section className="formation-block">
              <h4>关键支点</h4>
              <EntityGrid entities={view.supportEntities} civ={civ} routeId={route.id} core={catalog.core} onEntityClick={onEntityClick} />
            </section>
          )}
          <section className="formation-guidance" data-testid="formation-guidance">
            <h4>升级、保留与换兵</h4>
            <div className="formation-guidance-grid">
              <div>
                <b>何时补兵</b>
                <p>{view.guidance.when}</p>
              </div>
              <div>
                <b>留哪些兵，何时停补</b>
                <p>{view.guidance.keepOrStop}</p>
              </div>
              <div>
                <b>{view.guidance.nextLabel}（不计入本次测算）</b>
                <p>{view.guidance.next}</p>
              </div>
            </div>
            {view.guidance.civNote && <p className="formation-civ-note">{view.guidance.civNote}</p>}
          </section>
        </div>
      </div>

      {batch && evaluation && (
        <FormationProductionModal
          open={batchControls.productionModalOpen}
          evaluation={evaluation}
          production={batch.production}
          catalog={catalog}
          onClose={handleCloseProductionModal}
          onConfirm={batchControls.handleConfirmProduction}
        />
      )}
    </div>
  );
}
