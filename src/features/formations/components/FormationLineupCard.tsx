import type { MouseEvent, RefObject } from 'react';
import { Link } from 'react-router-dom';
import type {
  CivFormationRoute,
  FormalLineupOption,
  FormationBatchProjection,
  FormationCatalog,
  FormationEntityLink,
  FormationRouteView,
} from '../../../domain/civFormations';
import { formationAnchor } from '../../../domain/formationRoute';
import { UnitIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import { formationEntityDomId } from '../logic/useFormationsReturn';

export type RememberEntityFn = (
  event: MouseEvent<HTMLAnchorElement>,
  civ: string,
  routeId: string,
  entity: FormationEntityLink,
  to?: string,
  domId?: string,
) => void;

interface FormationLineupCardProps {
  readonly civ: string;
  readonly view: FormationRouteView;
  readonly batch: FormationBatchProjection;
  readonly catalog: FormationCatalog;
  readonly candidateRoutes: readonly CivFormationRoute[];
  readonly lineupOptions: readonly FormalLineupOption[];
  readonly altTriggerRef: RefObject<HTMLButtonElement>;
  readonly disabled: boolean;
  readonly onOpenAltModal: () => void;
  readonly onOpenCandidate: (routeId: string) => void;
  readonly onBackToFormal: () => void;
  readonly onEntityClick: RememberEntityFn;
}

export function FormationLineupCard({
  civ,
  view,
  batch,
  catalog,
  candidateRoutes,
  lineupOptions,
  altTriggerRef,
  disabled,
  onOpenAltModal,
  onOpenCandidate,
  onBackToFormal,
  onEntityClick,
}: FormationLineupCardProps) {
  const { route, readiness } = view;
  const { evaluation, production, displayTitle } = batch;
  const headingId = formationAnchor(route.id);
  const canSwitchLineup = !route.candidate && lineupOptions.length >= 2;

  const qtyByUnit = new Map<number, number>();
  if (evaluation.rows) {
    for (const row of evaluation.rows) qtyByUnit.set(row.unitId, row.qty);
  }

  const buildingByUnit = new Map<number, string>();
  for (const queue of readiness.queues) {
    if (!buildingByUnit.has(queue.unitId)) buildingByUnit.set(queue.unitId, queue.buildingZh);
  }
  for (const site of production.rowSites) {
    if (!buildingByUnit.has(site.unitId) && site.defaultBuildingId > 0) {
      const zh = production.buildingZhById[site.defaultBuildingId];
      if (zh) buildingByUnit.set(site.unitId, zh);
    }
  }

  return (
    <section className="fm-roster-section" aria-labelledby={headingId} data-testid="fm-lineup-card">
      <div className="fm-roster-head">
        <h2 id={headingId} className="fm-lineup-title" tabIndex={-1} data-testid="fm-lineup-title">
          {displayTitle}
        </h2>
        {canSwitchLineup && (
          <button
            ref={altTriggerRef}
            id="fm-alt-trigger"
            type="button"
            className="fm-alt-trigger"
            data-testid="fm-alt-trigger"
            aria-haspopup="dialog"
            disabled={disabled}
            onClick={onOpenAltModal}
          >
            <Icon name="arrow-left-right" />
            <span className="nw">换搭配</span>
          </button>
        )}
      </div>

      {route.candidate ? (
        <div className="fm-candidate-bar" data-testid="fm-candidate-bar">
          <span className="fm-pill fm-pill-candidate" data-testid="fm-candidate-badge">
            候选路线
          </span>
          <button
            type="button"
            className="fm-candidate-link"
            data-testid="fm-back-to-formal-route"
            onClick={onBackToFormal}
          >
            <span>返回正式路线</span>
            <Icon name="chevron-right" />
          </button>
        </div>
      ) : candidateRoutes.length > 0 ? (
        <div className="fm-candidate-bar" data-testid="fm-candidate-bar">
          {candidateRoutes.map((cand) => (
            <button
              key={cand.id}
              type="button"
              className="fm-candidate-link"
              data-testid={`fm-open-candidate-${cand.id}`}
              onClick={() => onOpenCandidate(cand.id)}
            >
              <span>候选路线</span>
              <Icon name="chevron-right" />
            </button>
          ))}
        </div>
      ) : null}

      <div className="fm-roster-list" data-testid="fm-roster-list">
        {view.activeUnits.map((unitLink) => {
          const unit = catalog.core.unitById[unitLink.id];
          const domId = formationEntityDomId(route.id, unitLink);
          const qty = qtyByUnit.get(unitLink.id);
          const buildingZh = buildingByUnit.get(unitLink.id);
          return (
            <div className="fm-roster-row" key={unitLink.id} data-testid={`fm-roster-row-${unitLink.id}`}>
              {unit && <UnitIcon u={unit} big />}
              <div className="fm-roster-who">
                <Link
                  id={domId}
                  className="fm-roster-unit-link"
                  to={unitLink.href}
                  onClick={(event) => onEntityClick(event, civ, route.id, unitLink, unitLink.href, domId)}
                >
                  {unitLink.zh}
                </Link>
                {buildingZh && <span className="fm-roster-building">{buildingZh}</span>}
              </div>
              <div className="fm-roster-qty" data-testid={`fm-roster-qty-${unitLink.id}`}>
                {qty !== undefined ? (
                  <span className="num nw">
                    <b>{qty}</b> 名
                  </span>
                ) : (
                  <b className="num nw">—</b>
                )}
              </div>
            </div>
          );
        })}
      </div>

      <div className="fm-weakness-bar" data-testid="fm-weakness-bar">
        <Icon name="lightbulb" />
        <p>{route.weakness}</p>
      </div>
    </section>
  );
}
