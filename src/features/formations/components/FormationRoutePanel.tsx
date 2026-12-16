import type { ReactNode, RefObject } from 'react';
import { Link } from 'react-router-dom';
import type {
  CivFormationRoute,
  DirectedFormationProjection,
  FormationBatchProjection,
  FormationCatalog,
  FormationEntityLink,
  FormationRouteView,
} from '../../../domain/civFormations';
import { formationAnchor } from '../../../domain/formationRoute';
import { Icon } from '../../../shared/ui/Icon';
import type { useFormationsBatchControls } from '../logic/useFormationsBatchControls';
import type { useFormationsEnemyControls } from '../logic/useFormationsEnemyControls';
import type { useFormationGoldTierSwitch } from '../logic/useFormationGoldTierSwitch';
import { formationEntityDomId } from '../logic/useFormationsReturn';
import { FormationAdviceCard } from './FormationAdviceCard';
import { FormationBatchCostCard } from './FormationBatchCostCard';
import { FormationGoldTiersPanel } from './FormationGoldTiersPanel';
import { FormationProductionModal } from './FormationProductionModal';
import { FormationRosterCard } from './FormationRosterCard';
import { formationPanelId, formationTabId } from './FormationRouteTabs';
import { FormationSquadLockPanel } from './FormationSquadLockPanel';
import { FormationTakeawayCard, type RememberEntityFn } from './FormationTakeawayCard';

type EnemyControls = ReturnType<typeof useFormationsEnemyControls>;
type BatchControls = ReturnType<typeof useFormationsBatchControls>;
type GoldTierControls = ReturnType<typeof useFormationGoldTierSwitch>;

interface FormationRoutePanelProps {
  readonly route: CivFormationRoute;
  readonly view?: FormationRouteView;
  readonly directed?: DirectedFormationProjection;
  readonly batch?: FormationBatchProjection;
  readonly stateContent?: ReactNode;
  readonly preserveMinHeight?: number;
  readonly civ: string;
  readonly catalog: FormationCatalog;
  readonly multiRoute: boolean;
  readonly showRouteTitle: boolean;
  readonly headerControls?: ReactNode;
  readonly editorOpen: boolean;
  readonly projectionPending?: boolean;
  readonly adviceHeadingRef?: RefObject<HTMLHeadingElement>;
  readonly pickAnnouncement?: string;
  readonly adviceAnnouncement?: string;
  readonly batchCostOpen: boolean;
  readonly costNotesOpen: boolean;
  readonly onBatchCostOpenChange: (open: boolean) => void;
  readonly onCostNotesOpenChange: (open: boolean) => void;
  readonly onEntityClick: RememberEntityFn;
  readonly onSelectGroup: (groupIndex: number, unitIds: readonly number[], unitNames: string) => void;
  readonly enemyControls: EnemyControls;
  readonly batchControls: BatchControls;
  readonly goldTierControls: GoldTierControls;
}

function UnavailableEntityLinks({
  entities,
  civ,
  routeId,
  onEntityClick,
}: {
  readonly entities: readonly FormationEntityLink[];
  readonly civ: string;
  readonly routeId: string;
  readonly onEntityClick: RememberEntityFn;
}) {
  return (
    <div className="fm-unavailable-entity-links">
      {entities.map((entity) => {
        const domId = formationEntityDomId(routeId, entity);
        return (
          <Link
            key={`${entity.kind}-${entity.id}`}
            id={domId}
            className="fm-unit-link"
            to={entity.href}
            onClick={(event) => onEntityClick(event, civ, routeId, entity, entity.href, domId)}
          >
            {entity.zh}
          </Link>
        );
      })}
    </div>
  );
}

export function FormationRoutePanel({
  route,
  view,
  directed,
  batch,
  stateContent,
  preserveMinHeight,
  civ,
  catalog,
  multiRoute,
  showRouteTitle,
  headerControls,
  editorOpen,
  projectionPending = false,
  adviceHeadingRef,
  pickAnnouncement = '',
  adviceAnnouncement = '',
  batchCostOpen,
  costNotesOpen,
  onBatchCostOpenChange,
  onCostNotesOpenChange,
  onEntityClick,
  onSelectGroup,
  enemyControls,
  batchControls,
  goldTierControls,
}: FormationRoutePanelProps) {
  const anchor = formationAnchor(route.id);
  const panelProps = multiRoute ? { id: formationPanelId(route.id), role: 'tabpanel' as const, 'aria-labelledby': formationTabId(route.id) } : {};
  const unavailable = Boolean(view && directed && (view.unavailable || directed.readiness.status === 'unavailable'));
  const evaluation = batch?.evaluation;
  const ready = Boolean(view && directed) && !unavailable;

  const handleCloseProductionModal = () => {
    batchControls.setProductionModalOpen(false);
    requestAnimationFrame(() => document.getElementById('fm-production-confirm')?.focus());
  };

  return (
    <div
      className="fm-route-panel-root"
      data-testid="formation-route-panel"
      style={preserveMinHeight ? { minHeight: preserveMinHeight } : undefined}
      {...panelProps}
    >
      {view && directed && (
        <h3 id={anchor} tabIndex={-1} className="fm-route-anchor-heading">
          {route.title}
        </h3>
      )}

      <div className="fm-route-layout">
        <div className="fm-route-main">
          {headerControls}

          {!ready && stateContent}

          {unavailable && view && directed && (
            <div className="formation-card formation-warning">
              <div role="alert">
                <h4 className="formation-unavailable-title">这组兵暂时无法测算</h4>
                <p className="formation-unavailable-body">
                  {directed.readiness.unavailableReason ?? '该路线的核心主力单位在当前游戏数据版本中暂不可用。'}原始兵种：
                  {view.activeUnits.map((unit) => unit.zh).join('、') || '未收录'}。
                </p>
              </div>
              <UnavailableEntityLinks entities={view.activeUnits} civ={civ} routeId={route.id} onEntityClick={onEntityClick} />
              <div className="formation-state-actions">
                <Link className="fm-btn fm-btn-sm" to={`/civ/${civ}#techtree`}>
                  <Icon name="git-branch" />
                  查看科技树
                </Link>
              </div>
            </div>
          )}

          {ready && view && directed && !editorOpen && directed.match && (
            <FormationAdviceCard
              directed={directed}
              catalog={catalog}
              lowTierGoldWarning={batch?.lowTierGoldWarning}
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

          {ready && view && directed && (
            <section className="formation-card fm-roster-shell" aria-label="本批配兵与临时锁定">
              {evaluation && (
                <FormationRosterCard
                  view={view}
                  directed={directed}
                  evaluation={evaluation}
                  civ={civ}
                  catalog={catalog}
                  projectionPending={projectionPending}
                  showRouteTitle={showRouteTitle}
                  pickAnnouncement={pickAnnouncement}
                  onSelectGroup={onSelectGroup}
                  onUnlockSquad={batchControls.handleUnlockSquad}
                  onEntityClick={onEntityClick}
                />
              )}

              {evaluation && !editorOpen && (
                <FormationSquadLockPanel
                  key={`squad-${route.id}`}
                  directed={directed}
                  evaluation={evaluation}
                  catalog={catalog}
                  onApplySquadLock={batchControls.handleApplySquadLock}
                />
              )}
            </section>
          )}
        </div>

        <aside className="formation-side-column" aria-label={route.age === 4 ? '黄金档位与成型费用' : '成型费用'}>
          {evaluation && route.age === 4 && batch?.goldTiers && (
            <FormationGoldTiersPanel
              evaluation={evaluation}
              goldTiers={batch.goldTiers}
              projectionPending={projectionPending}
              editorOpen={editorOpen}
              hasTotalError={Boolean(batchControls.totalDraftError || evaluation.inPlaceError?.kind === 'total-out-of-range')}
              receipts={goldTierControls.tierReceipts}
              onSelectTier={goldTierControls.handleSelectTier}
            />
          )}

          {batch && evaluation && (
            <FormationBatchCostCard
              routeId={route.id}
              civ={civ}
              evaluation={evaluation}
              trainTotal={batch.trainTotal}
              projectionPending={projectionPending}
              hasLocalDraftError={Boolean(batchControls.totalDraftError)}
              batchCostOpen={batchCostOpen}
              totalDraft={batchControls.totalDraft}
              totalDraftError={batchControls.totalDraftError}
              onTotalInputChange={batchControls.handleTotalInputChange}
              onStepTotal={batchControls.handleStepTotal}
              onResetTotalTo={batchControls.handleResetTotalTo}
              onBatchCostOpenChange={onBatchCostOpenChange}
              onToggleUnlockTech={batchControls.handleToggleUnlockTech}
              onToggleCostTech={batchControls.handleToggleCostTech}
              onEntityClick={onEntityClick}
              announcement={batchControls.batchAnnouncement}
            />
          )}
        </aside>

        {batch && view && directed && (
          <div className="fm-route-insights">
            <FormationTakeawayCard
              view={view}
              directed={directed}
              batch={batch}
              civ={civ}
              catalog={catalog}
              editorOpen={editorOpen}
              projectionPending={projectionPending}
              hasLocalDraftError={Boolean(batchControls.totalDraftError)}
              costNotesOpen={costNotesOpen}
              onCostNotesOpenChange={onCostNotesOpenChange}
              onToggleExample={enemyControls.handleToggleExample}
              onOpenProductionModal={() => batchControls.setProductionModalOpen(true)}
              onEntityClick={onEntityClick}
            />
          </div>
        )}
      </div>

      {batch && evaluation && (
        <FormationProductionModal
          key={`production-${route.id}`}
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
