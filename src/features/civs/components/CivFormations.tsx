import { useEffect, useMemo, useState, type MouseEvent } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { DATA_PATCH } from '../../../data/sources';
import {
  formationRoutesFor,
  projectFormationRoutes,
  type FormationEntityLink,
  type FormationRouteView,
} from '../../../domain/civFormations';
import type { Core } from '../../../data/core';
import type { CoreTreesResources } from '../../../shared/utils/useCoreTrees';
import { AgeImg, BuildingIcon, TechIcon, UnitIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import { FormationRouteTabs, formationPanelId, formationTabId } from './FormationRouteTabs';
import { formationAnchor, useFormationNavigation } from './useFormationNavigation';
import { makeCivBrowseRestoreState, readLiveCivBrowseOrigin } from '../logic/browseReturnSnapshot';
import './civ-formations.css';

type Resources = CoreTreesResources;
type RememberFn = (event: MouseEvent<HTMLAnchorElement>, routeId: string, to: string) => void;

export const formationEntityDomId = (routeId: string, entity: Pick<FormationEntityLink, 'kind' | 'id'>) => `formation-${routeId}-${entity.kind}-${entity.id}`;

function TreeLink({ civ }: { civ: string }) {
  const { search, state } = useLocation();
  const origin = readLiveCivBrowseOrigin(state, civ);
  return <Link to={{ search, hash: '#techtree' }} state={origin && makeCivBrowseRestoreState({ ...origin, targetCiv: civ })}>查看科技树</Link>;
}

function EntityCard({ entity, routeId, core, remember }: { entity: FormationEntityLink; routeId: string; core: Core; remember: RememberFn }) {
  const item = entity.kind === 'unit' ? core.unitById[entity.id] : entity.kind === 'building' ? core.buildingById[entity.id] : core.techById[entity.id];
  const icon = entity.kind === 'unit' && item ? (
    <UnitIcon u={item as never} />
  ) : entity.kind === 'building' && item ? (
    <BuildingIcon b={item as never} />
  ) : item ? (
    <TechIcon t={item as never} />
  ) : null;
  return (
    <Link id={formationEntityDomId(routeId, entity)} className="formation-entity" to={entity.href} onClick={(event) => remember(event, routeId, entity.href)}>
      {icon}
      <b>{entity.zh}</b>
      {entity.kind !== 'unit' && <small>{entity.kind === 'building' ? '建筑' : '科技'}</small>}
    </Link>
  );
}

function EntityGrid({ entities, routeId, core, remember }: { entities: readonly FormationEntityLink[]; routeId: string; core: Core; remember: RememberFn }) {
  return (
    <div className="formation-entity-grid">
      {entities.map((entity) => (
        <EntityCard key={`${entity.kind}-${entity.id}`} entity={entity} routeId={routeId} core={core} remember={remember} />
      ))}
    </div>
  );
}

function RoutePanel({ view, civ, core, remember, multiRoute }: { view: FormationRouteView; civ: string; core: Core; remember: RememberFn; multiRoute: boolean }) {
  const { route } = view;
  const anchor = formationAnchor(route.id);
  const panelProps = multiRoute ? { id: formationPanelId(route.id), role: 'tabpanel' as const, 'aria-labelledby': formationTabId(route.id) } : {};
  if (view.unavailable)
    return (
      <article className="formation-card formation-warning" {...panelProps}>
        <div className="formation-card-heading">
          <h3 id={anchor} tabIndex={-1}>{route.title}</h3>
          <span className="formation-age-badge"><AgeImg age={route.age} />{view.ageLabel}</span>
        </div>
        <h4>当前数据版本暂不可用</h4>
        <p>该路线的核心主力单位在当前游戏数据版本中暂不可用，请以科技树与实时工具测算为准。</p>
        <TreeLink civ={civ} />
      </article>
    );

  const pureChoice = !route.units.core.length && Boolean(route.units.choices?.length);
  const mixedChoice = Boolean(route.units.core.length && route.units.choices?.length);
  return (
    <article className="formation-card" {...panelProps}>
      <header className="formation-route-head">
        <div className="formation-card-heading">
          <h3 id={anchor} tabIndex={-1}>{route.title}</h3>
          <span className="formation-head-meta">
            <span className="formation-age-badge"><AgeImg age={route.age} />{view.ageLabel}</span>
            {view.candidate && <span className="formation-candidate-badge">候选路线</span>}
          </span>
        </div>
      </header>
      <div className="formation-card-grid">
        <div className="formation-main-column">
          <section className="formation-block">
            <h4>{pureChoice ? '主力兵种（按局势择一，不同时必出）' : mixedChoice ? '必配主力' : '主力兵种'}</h4>
            {!!view.coreUnits.length && <EntityGrid entities={view.coreUnits} routeId={route.id} core={core} remember={remember} />}
            {!!view.choiceGroups.length && (
              <div className="formation-choice-groups">
                {mixedChoice && <h4 className="formation-choice-title">择一搭档（按局势选一组，不同时必出）</h4>}
                {view.choiceGroups.map((group, index) => (
                  <section className="formation-choice" key={index}>
                    <div className="formation-choice-head">
                      <b>方案 <span className="num">{index + 1}</span></b>
                      {index === 0 && <small>默认带入实算</small>}
                    </div>
                    <EntityGrid entities={group} routeId={route.id} core={core} remember={remember} />
                  </section>
                ))}
              </div>
            )}
          </section>
          {!!view.supportEntities.length && (
            <section className="formation-block">
              <h4>关键支点</h4>
              <EntityGrid entities={view.supportEntities} routeId={route.id} core={core} remember={remember} />
            </section>
          )}
        </div>
        <div className="formation-side-column">
          <section className="formation-weakness">
            <h4><Icon name="triangle-alert" className="formation-warning-icon" />核心短板</h4>
            <p>{route.weakness}</p>
          </section>
          <div className="formation-actions">
            <Link className="formation-action formation-action-primary" to={view.duelHref ?? '/duel'}>
              <Icon name="swords" />单位 PK 实算
            </Link>
            <Link className="formation-action formation-action-secondary" to={view.productionHref ?? '/production'}>
              <Icon name="factory" />持续生产测算
            </Link>
          </div>
          <p className="formation-action-hint">{view.actionHint}</p>
        </div>
      </div>
    </article>
  );
}

export function CivFormations({ civ, resources, suppressRestore }: { civ: string; resources: Resources; suppressRestore: boolean }) {
  const routes = useMemo(() => formationRoutesFor(civ), [civ]);
  const [activeRouteId, setActiveRouteId] = useState<string | null>(routes?.[0]?.id ?? null);
  const [views, setViews] = useState<FormationRouteView[] | null>(null);
  const [projectionError, setProjectionError] = useState(false);
  const [projectionAttempt, setProjectionAttempt] = useState(0);
  const [loadedNotice, setLoadedNotice] = useState(false);
  const routeIds = useMemo(() => routes?.map((route) => route.id) ?? [], [routes]);
  const core = resources.core.data;
  const trees = resources.trees.data;
  const resourcesPending = resources.core.pending || resources.trees.pending;
  const resourcesError = resources.core.error || resources.trees.error;
  const blocked = !core || !trees || !views;

  const restoreRoute = (routeId: string | null) => {
    if (routeId && routeIds.includes(routeId)) setActiveRouteId(routeId);
  };
  const { root, remember, switchRouteHash } = useFormationNavigation({
    civ,
    routeIds,
    blocked,
    suppressRestore,
    activeRouteId,
    onRestoreRoute: restoreRoute,
  });

  useEffect(() => {
    if (!routes?.length || !core || !trees) return;
    let live = true;
    projectFormationRoutes(civ, routes, { core, trees }).then(
      (projected) => {
        if (!live) return;
        setViews(projected);
        setProjectionError(false);
        if (projectionAttempt > 0) setLoadedNotice(true);
      },
      () => {
        if (!live) return;
        setViews(null);
        setProjectionError(true);
      },
    );
    return () => {
      live = false;
    };
  }, [civ, core, routes, trees, projectionAttempt]);

  const retry = () => {
    setLoadedNotice(false);
    resources.retry();
    if (!resourcesError) setProjectionAttempt((value) => value + 1);
  };
  const projectionPending = Boolean(routes?.length && core && trees && !views && !projectionError);
  const retrying = resourcesPending || projectionPending;
  const activeView = views?.find((view) => view.route.id === activeRouteId) ?? views?.[0];

  return (
    <section className="civ-formations ds-card" id="formations" data-testid="civ-formations" ref={root}>
      <div className="formation-section-head">
        <h2 id="formations-title" tabIndex={-1}>推荐阵容</h2>
        <p className="formation-meta">核对数据 <span className="num nw">DE {DATA_PATCH.build}（{DATA_PATCH.date}）</span></p>
      </div>
      <p className="formation-lead">以下为配兵骨架参考，点下方入口按当前游戏数据实时测算；深度推演与实战复盘见仓库策略档案。</p>
      <div className="sr-only" aria-live="polite">
        {loadedNotice ? '推荐阵容已读取' : resourcesPending || projectionPending ? '正在读取推荐阵容… 文明资料与科技树仍可继续查看。' : ''}
      </div>
      {!routes?.length && (
        <article className="formation-card formation-warning">
          <h3>暂无已整理阵容</h3>
          <p>这个文明尚未纳入当前整理范围。你仍可查看科技树和现有工具。</p>
          <div className="formation-state-links"><TreeLink civ={civ} /><Link to="/compare">查看现有工具</Link></div>
        </article>
      )}
      {!!routes?.length && (resourcesError || projectionError) && !retrying && (
        <article className="formation-card formation-warning" role="alert">
          <h3>推荐阵容读取失败</h3>
          <p>未能读取本页阵容，请重试。此状态不表示没有已整理内容。</p>
          <div className="formation-state-links">
            <button type="button" className="formation-retry" onClick={retry} disabled={retrying}>重试</button>
            <TreeLink civ={civ} />
          </div>
        </article>
      )}
      {!!routes?.length && retrying && !views && (
        <article className="formation-card formation-loading" aria-live="polite">
          <p>正在读取推荐阵容… 文明资料与科技树仍可继续查看。</p>
          {(resourcesError || projectionError) && <button type="button" className="formation-retry" disabled>正在重试…</button>}
        </article>
      )}
      {!!routes?.length && !!views?.length && !!activeView && core && (
        <>
          <FormationRouteTabs
            routes={views.map((view) => ({ id: view.route.id, title: view.route.title, ageLabel: view.ageLabel, candidate: view.candidate }))}
            activeId={activeView.route.id}
            onSelect={(id) => {
              setActiveRouteId(id);
              switchRouteHash(id);
            }}
          />
          <RoutePanel key={activeView.route.id} view={activeView} civ={civ} core={core} remember={remember} multiRoute={views.length > 1} />
        </>
      )}
    </section>
  );
}
