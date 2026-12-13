import { useMemo, type MouseEvent } from 'react';
import { Link } from 'react-router-dom';
import type { Core } from '../../../data/core';
import type { FormationCatalog, FormationEntityLink, FormationRouteView } from '../../../domain/civFormations';
import { formationAnchor } from '../../../domain/formationRoute';
import { AgeImg, BuildingIcon, TechIcon, UnitIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import { describeFormationActions } from '../logic/formationActions';
import { formationEntityDomId } from '../logic/useFormationsReturn';
import { formationPanelId, formationTabId } from './FormationRouteTabs';

type RememberEntityFn = (event: MouseEvent<HTMLAnchorElement>, civ: string, routeId: string, entity: FormationEntityLink) => void;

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
  const item =
    entity.kind === 'unit'
      ? core.unitById[entity.id]
      : entity.kind === 'building'
        ? core.buildingById[entity.id]
        : core.techById[entity.id];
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
        <EntityCard
          key={`${entity.kind}-${entity.id}`}
          entity={entity}
          civ={civ}
          routeId={routeId}
          core={core}
          onEntityClick={onEntityClick}
        />
      ))}
    </div>
  );
}

export function FormationRoutePanel({
  view,
  civ,
  catalog,
  multiRoute,
  onEntityClick,
}: {
  view: FormationRouteView;
  civ: string;
  catalog: FormationCatalog;
  multiRoute: boolean;
  onEntityClick: RememberEntityFn;
}) {
  const { route } = view;
  const anchor = formationAnchor(route.id);
  const panelProps = multiRoute ? { id: formationPanelId(route.id), role: 'tabpanel' as const, 'aria-labelledby': formationTabId(route.id) } : {};
  const actions = useMemo(() => describeFormationActions(civ, view, catalog), [catalog, civ, view]);

  if (view.unavailable) {
    return (
      <article className="formation-card formation-warning" data-testid="formation-route-panel" {...panelProps}>
        <div className="formation-card-heading">
          <h3 id={anchor} tabIndex={-1}>
            {route.title}
          </h3>
          <span className="formation-age-badge">
            <AgeImg age={route.age} />
            {view.ageLabel}
          </span>
        </div>
        <h4 className="formation-unavailable-title">当前数据版本暂不可用</h4>
        <p className="formation-unavailable-body">该路线的核心主力单位在当前游戏数据版本中暂不可用，请以科技树与实时工具测算为准。</p>
        <div className="formation-state-actions">
          <Link className="formation-secondary-link" to={`/civ/${civ}#techtree`}>
            <Icon name="git-branch" />
            <span>查看科技树</span>
          </Link>
        </div>
      </article>
    );
  }

  const pureChoice = !route.units.core.length && Boolean(route.units.choices?.length);
  const mixedChoice = Boolean(route.units.core.length && route.units.choices?.length);
  const hasAnyAction = Boolean(actions.duelHref || actions.productionHref);

  return (
    <article className="formation-card" data-testid="formation-route-panel" {...panelProps}>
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
      <div className="formation-card-grid">
        <div className="formation-main-column">
          <section className="formation-block">
            <h4>{pureChoice ? '主力兵种（按局势择一，不同时必出）' : mixedChoice ? '必配主力' : '主力兵种'}</h4>
            {!!view.coreUnits.length && (
              <EntityGrid entities={view.coreUnits} civ={civ} routeId={route.id} core={catalog.core} onEntityClick={onEntityClick} />
            )}
            {!!view.choiceGroups.length && (
              <div className="formation-choice-groups">
                {mixedChoice && <h4 className="formation-choice-title">择一搭档（按局势选一组，不同时必出）</h4>}
                {view.choiceGroups.map((group, index) => (
                  <section className="formation-choice" key={index}>
                    <div className="formation-choice-head">
                      <b>
                        方案 <span className="num">{index + 1}</span>
                      </b>
                      {index === 0 && <small>默认带入实算</small>}
                    </div>
                    <EntityGrid entities={group} civ={civ} routeId={route.id} core={catalog.core} onEntityClick={onEntityClick} />
                  </section>
                ))}
              </div>
            )}
          </section>
          {!!view.supportEntities.length && (
            <section className="formation-block">
              <h4>关键支点</h4>
              <EntityGrid entities={view.supportEntities} civ={civ} routeId={route.id} core={catalog.core} onEntityClick={onEntityClick} />
            </section>
          )}
        </div>
        <div className="formation-side-column">
          <section className="formation-weakness">
            <h4>
              <Icon name="triangle-alert" className="formation-warning-icon" />
              核心短板
            </h4>
            <p>{route.weakness}</p>
          </section>
          <div className={`formation-actions${actions.duelHref && actions.productionHref ? ' has-two' : ''}`}>
            {actions.duelHref && (
              <Link className="formation-action formation-action-primary" to={actions.duelHref}>
                <Icon name="swords" />
                <span>单位 PK 实算</span>
              </Link>
            )}
            {actions.productionHref && (
              <Link className="formation-action formation-action-secondary" to={actions.productionHref}>
                <Icon name="factory" />
                <span>持续生产测算</span>
              </Link>
            )}
            {!hasAnyAction && (
              <Link className="formation-secondary-link" to={`/civ/${civ}#techtree`}>
                <Icon name="git-branch" />
                <span>查看科技树</span>
              </Link>
            )}
          </div>
          {actions.partialNotes.length > 0 && (
            <ul className="formation-partial-notes" role="status">
              {actions.partialNotes.map((note) => (
                <li key={note}>{note}</li>
              ))}
            </ul>
          )}
          <p className="formation-action-hint">
            {actions.trebuchetNote}
            {view.actionHint}
            {actions.duelMode === 'mix' ? (
              <>
                混编每种默认 <span className="num nw">10 名</span>。对手仅作示例。生产按各行建筑数估算，兵数不代表推荐配比。
              </>
            ) : actions.duelMode === 'single' ? (
              '单兵按等资源测算。对手仅作示例。生产按各行建筑数估算，兵数不代表推荐配比。'
            ) : actions.productionHref ? (
              '生产按各行建筑数估算，兵数不代表推荐配比。'
            ) : null}
          </p>
        </div>
      </div>
    </article>
  );
}
