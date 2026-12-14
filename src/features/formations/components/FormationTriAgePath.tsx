import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import type { CivFormationRoute, FormationCatalog } from '../../../domain/civFormations';
import type { EnemyIntel } from '../../../domain/formationEnemyCatalog';
import { AgeImg, BuildingIcon, UnitIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import {
  getCachedProjectedBundle,
  projectFormationWithEnemyCached,
  type CivFormationsModule,
  type ProjectedFormationBundle,
} from '../logic/formationsLoader';
import type { RememberEntityFn } from './FormationTakeawayCard';

const STAGES: readonly (2 | 3 | 4)[] = [2, 3, 4];
const AGE_FULL = { 2: '封建时代', 3: '城堡时代', 4: '帝王时代' } as const;

interface FormationTriAgePathProps {
  readonly civEn: string;
  readonly civZh: string;
  readonly effectiveAge: 2 | 3 | 4;
  readonly allRoutes: readonly CivFormationRoute[];
  readonly currentBundle: ProjectedFormationBundle;
  readonly catalog: FormationCatalog;
  readonly formationsData: CivFormationsModule;
  readonly enemy: EnemyIntel;
  readonly enemyKey: string;
  readonly tightActive: boolean;
  readonly expandedAges: readonly (2 | 3 | 4)[];
  readonly onTogglePreviewAge: (age: 2 | 3 | 4) => void;
  readonly onReturnToCurrent: () => void;
  readonly onSwitchAge: (age: 2 | 3 | 4) => void;
  readonly onEntityClick: RememberEntityFn;
}

function defaultRouteUnitIds(route: CivFormationRoute): readonly number[] {
  return [...new Set([...route.units.core, ...(route.units.choices?.[0] ?? [])])];
}

function hasSharedBuildingLine(
  catalog: FormationCatalog,
  leftIds: readonly number[],
  rightIds: readonly number[],
): boolean {
  const leftBuildings = new Set(leftIds.map((id) => catalog.core.unitById[id]?.b).filter((b): b is number => typeof b === 'number'));
  return rightIds.some((id) => {
    const b = catalog.core.unitById[id]?.b;
    return typeof b === 'number' && leftBuildings.has(b);
  });
}

export function FormationTriAgePath({
  civEn,
  civZh,
  effectiveAge,
  allRoutes,
  currentBundle,
  catalog,
  formationsData,
  enemy,
  enemyKey,
  tightActive,
  expandedAges,
  onTogglePreviewAge,
  onReturnToCurrent,
  onSwitchAge,
  onEntityClick,
}: FormationTriAgePathProps) {
  const previewEnemy: EnemyIntel = useMemo(
    () => (enemy.mode === 'kind' ? { ...enemy, exampleActive: false } : enemy),
    [enemy],
  );
  const previewEnemyKey = useMemo(
    () => (previewEnemy.mode === 'kind' ? `k:${previewEnemy.kind}:${previewEnemy.wing ?? ''}:0` : enemyKey),
    [enemyKey, previewEnemy],
  );

  const stageInfo = useMemo(
    () =>
      STAGES.map((age) => {
        const routes = allRoutes.filter((r) => r.age === age);
        const formal = routes.filter((r) => r.candidate !== true);
        const candidates = routes.filter((r) => r.candidate === true);
        return { age, routes, formal, candidates, primary: formal[0] ?? null };
      }),
    [allRoutes],
  );

  const [previewMap, setPreviewMap] = useState<Record<string, ProjectedFormationBundle>>({});
  const seqRef = useRef(0);

  useEffect(() => {
    const targets = stageInfo.filter(
      (stage) => stage.age !== effectiveAge && expandedAges.includes(stage.age) && stage.primary !== null,
    );
    if (!targets.length) return;
    let live = true;
    const seq = ++seqRef.current;

    for (const stage of targets) {
      const route = stage.primary!;
      const cacheKey = `${civEn}|${route.age}|${route.id}|${previewEnemyKey}`;
      const syncCached = getCachedProjectedBundle(civEn, route.age, route.id, '', previewEnemyKey, '0||0||', catalog);
      if (syncCached) continue;
      void projectFormationWithEnemyCached(
        formationsData,
        civEn,
        route,
        '',
        null,
        previewEnemyKey,
        '0||0||',
        { enemy: previewEnemy, selection: {} },
        catalog,
      ).then(
        (bundle) => {
          if (!live || seqRef.current !== seq) return;
          setPreviewMap((prev) => ({ ...prev, [cacheKey]: bundle }));
        },
        () => {
          // Preview failures stay isolated and never disturb the active selection
        },
      );
    }

    return () => {
      live = false;
    };
  }, [catalog, civEn, effectiveAge, expandedAges, formationsData, previewEnemy, previewEnemyKey, stageInfo]);

  const selectionTag = currentBundle.directed.adopted
    ? '已选调整'
    : currentBundle.directed.holdActive
      ? '保留组合'
      : '原组合';
  const currentUnitIds = currentBundle.directed.effectiveOurUnits;
  const exampleOnlyCurrent = enemy.mode === 'kind' && enemy.exampleActive;

  return (
    <section className="fm-tri-section ds-panel" data-testid="fm-tri-age-path" aria-labelledby="fm-tri-heading">
      <div className="fm-tri-head">
        <div className="fm-tri-head-copy">
          <h2 id="fm-tri-heading">三时代转型路线</h2>
          <p className="fm-tri-lead">展开预览不改变当前阵容和测算。点「切换到某时代」才真正切代并重置条件。</p>
        </div>
        <p id="fm-tri-switch-hint" className="fm-tri-switch-hint">
          切换时代只留我方文明，换文明只留时代。请重选路线、重报敌情，再确认调整和研究。
        </p>
      </div>

      <div className="fm-tri-grid">
        {stageInfo.map((stage) => {
          const isCurrent = stage.age === effectiveAge;
          const isOpen = expandedAges.includes(stage.age);
          const previewId = `fm-tri-preview-${stage.age}`;

          if (isCurrent) {
            return (
              <article
                key={stage.age}
                className="fm-tri-card is-current"
                aria-current="step"
                data-testid={`fm-tri-age-${stage.age}`}
              >
                <div className="fm-tri-card-head">
                  <span className="fm-tri-age-title">
                    <AgeImg age={stage.age} />
                    <strong>{AGE_FULL[stage.age]}</strong>
                  </span>
                  <div className="fm-tri-badges">
                    <span className="fm-tri-badge is-current">当前</span>
                    <span className="fm-tri-badge">本次测算 · {selectionTag}</span>
                  </div>
                </div>

                <h3 className="fm-tri-route-title">{currentBundle.view.route.title}</h3>

                <div className="fm-tri-units">
                  {currentBundle.directed.effectiveOurEntities.map((entity) => {
                    const unit = catalog.core.unitById[entity.id];
                    return (
                      <span key={entity.id} className="fm-tri-unit-chip">
                        {unit && <UnitIcon u={unit} />}
                        <span>{entity.zh}</span>
                      </span>
                    );
                  })}
                </div>

                <div className="fm-tri-current-notes">
                  <p className="fm-tri-note-line">
                    <b>当前成型条件：</b>
                    {currentBundle.directed.readiness.queues.length
                      ? currentBundle.directed.readiness.queues
                          .map((q) => `${q.unitZh}（${q.buildingZh}）`)
                          .join('、')
                      : '查看右栏生产与研究条件'}
                  </p>
                  <p className="fm-tri-note-line">
                    <b>{currentBundle.view.guidance.nextLabel}：</b>
                    {currentBundle.view.guidance.next}
                  </p>
                </div>
              </article>
            );
          }

          const route = stage.primary;
          const cacheKey = route ? `${civEn}|${route.age}|${route.id}|${previewEnemyKey}` : '';
          const previewBundle = cacheKey
            ? (previewMap[cacheKey] ?? getCachedProjectedBundle(civEn, route!.age, route!.id, '', previewEnemyKey, '0||0||', catalog))
            : undefined;
          const routeUnitIds = route ? defaultRouteUnitIds(route) : [];
          const hasDirectLink =
            route !== null &&
            (Math.abs(stage.age - effectiveAge) === 1 || hasSharedBuildingLine(catalog, currentUnitIds, routeUnitIds));
          const techTreeHref = `/civ/${civEn}#techtree`;
          const techTreeDomId = `fm-tri-${stage.age}-techtree`;

          return (
            <article key={stage.age} className="fm-tri-card is-preview" data-testid={`fm-tri-age-${stage.age}`}>
              <div className="fm-tri-card-head">
                <span className="fm-tri-age-title">
                  <AgeImg age={stage.age} />
                  <strong>{AGE_FULL[stage.age]}</strong>
                </span>
                <span className="fm-tri-badge is-preview" data-testid={`fm-tri-preview-badge-${stage.age}`}>
                  预览 · 不计入本次测算
                </span>
              </div>

              {route ? (
                <>
                  <div className="fm-tri-route-meta">
                    <h3 className="fm-tri-route-title">{route.title}</h3>
                    {stage.formal.length > 1 && (
                      <span className="fm-tri-count num nw">共 {stage.formal.length} 条正式路线</span>
                    )}
                  </div>
                  {!hasDirectLink && <p className="fm-tri-independent">独立参考 · 暂无明确衔接。</p>}
                  <div className="fm-tri-units">
                    {routeUnitIds.map((uid) => {
                      const unit = catalog.core.unitById[uid];
                      return (
                        <span key={uid} className="fm-tri-unit-chip">
                          {unit && <UnitIcon u={unit} />}
                          <span>{unit?.zh ?? `单位 ${uid}`}</span>
                        </span>
                      );
                    })}
                  </div>

                  <div className="fm-tri-actions">
                    <button
                      type="button"
                      className={`fm-btn fm-btn-sm${isOpen ? ' is-selected' : ''}`}
                      data-testid={`fm-tri-preview-toggle-${stage.age}`}
                      aria-expanded={isOpen}
                      aria-controls={previewId}
                      aria-label={`${isOpen ? '收起预览' : '查看条件'} · ${AGE_FULL[stage.age]}，不计入本次测算`}
                      onClick={() => onTogglePreviewAge(stage.age)}
                    >
                      <span>{isOpen ? '收起预览' : '查看条件'}</span>
                      <Icon name={isOpen ? 'chevron-up' : 'chevron-down'} />
                    </button>
                    <button
                      type="button"
                      className="fm-btn fm-btn-sm"
                      data-testid={`fm-tri-switch-${stage.age}`}
                      aria-describedby="fm-tri-switch-hint"
                      onClick={() => onSwitchAge(stage.age)}
                    >
                      <span>切换到{AGE_FULL[stage.age]}</span>
                      <Icon name="arrow-right" />
                    </button>
                  </div>

                  {isOpen && (
                    <div id={previewId} className="fm-tri-preview-body" data-testid={`fm-tri-preview-body-${stage.age}`}>
                      {previewBundle ? (
                        <>
                          {previewBundle.directed.readiness.queues.length > 0 && (
                            <div className="fm-tri-preview-queues">
                              {previewBundle.directed.readiness.queues.map((q, idx) => {
                                const b = catalog.core.buildingById[q.buildingId];
                                return (
                                  <span key={`${q.unitId}-${q.buildingId}-${idx}`} className="fm-tri-queue-chip">
                                    {b && <BuildingIcon b={b} />}
                                    <span>
                                      {q.unitZh} · {q.buildingZh} <span className="num nw">1 座</span>
                                    </span>
                                  </span>
                                );
                              })}
                            </div>
                          )}
                          <p className="fm-tri-note-line">
                            <b>何时补兵：</b>
                            {previewBundle.view.guidance.when}
                          </p>
                          <p className="fm-tri-note-line">
                            <b>保留与停补：</b>
                            {previewBundle.view.guidance.keepOrStop}
                          </p>
                          <p className="fm-tri-note-line">
                            <b>{previewBundle.view.guidance.nextLabel}：</b>
                            {previewBundle.view.guidance.next}
                          </p>

                          {exampleOnlyCurrent && (
                            <p className="fm-tri-enemy-note">示例只用于当前试算，不随预览换成其他时代的示例。</p>
                          )}

                          {enemy.mode !== 'none' && (
                            <div className="fm-tri-enemy-check" data-testid={`fm-tri-enemy-check-${stage.age}`}>
                              {previewBundle.directed.match && previewBundle.directed.match.coverage !== 'none' ? (
                                <>
                                  <p className="fm-tri-enemy-title">
                                    <b>同敌情参考（只读预览）：</b>
                                    {previewBundle.directed.match.headline}
                                  </p>
                                  <p className="fm-tri-enemy-reason">{previewBundle.directed.match.reason}</p>
                                </>
                              ) : (
                                <p className="fm-tri-enemy-note">暂无这组敌情的专门衔接建议。</p>
                              )}
                              {tightActive && !previewBundle.directed.match?.proposal?.tightFallback && (
                                <p className="fm-tri-enemy-note">该代没有对应的金紧方案。</p>
                              )}
                            </div>
                          )}
                        </>
                      ) : (
                        <p className="fm-tri-loading" role="status">
                          正在核对{AGE_FULL[stage.age]}条件…
                        </p>
                      )}

                      <div className="fm-tri-preview-foot">
                        <button
                          type="button"
                          className="fm-btn fm-btn-sm fm-btn-ghost"
                          data-testid={`fm-tri-collapse-${stage.age}`}
                          onClick={() => onTogglePreviewAge(stage.age)}
                        >
                          收起
                        </button>
                        <button
                          type="button"
                          className="fm-btn fm-btn-sm"
                          data-testid={`fm-tri-return-current-${stage.age}`}
                          onClick={onReturnToCurrent}
                        >
                          返回当前路线
                        </button>
                      </div>
                    </div>
                  )}
                </>
              ) : stage.candidates.length > 0 ? (
                <>
                  <p className="fm-tri-empty-text">仅有候选路线，切换后可主动查看。</p>
                  <div className="fm-tri-actions">
                    <button
                      type="button"
                      className="fm-btn fm-btn-sm"
                      data-testid={`fm-tri-switch-${stage.age}`}
                      aria-describedby="fm-tri-switch-hint"
                      onClick={() => onSwitchAge(stage.age)}
                    >
                      <span>切换到{AGE_FULL[stage.age]}</span>
                      <Icon name="arrow-right" />
                    </button>
                    <button type="button" className="fm-btn fm-btn-sm fm-btn-ghost" onClick={onReturnToCurrent}>
                      返回当前路线
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <p className="fm-tri-empty-title">
                    {civZh} · {AGE_FULL[stage.age]}暂无正式推荐
                  </p>
                  <p className="fm-tri-empty-text">当前时代的配兵依据尚未收录。可以切换时代，或先查看科技树。</p>
                  <div className="fm-tri-actions">
                    <Link
                      id={techTreeDomId}
                      className="formation-secondary-link"
                      to={techTreeHref}
                      onClick={(event) =>
                        onEntityClick(
                          event,
                          civEn,
                          currentBundle.view.route.id,
                          { id: 0, kind: 'tech', zh: '科技树', href: techTreeHref },
                          techTreeHref,
                          techTreeDomId,
                        )
                      }
                    >
                      <Icon name="git-branch" />
                      <span>查看科技树</span>
                    </Link>
                    <button type="button" className="fm-btn fm-btn-sm fm-btn-ghost" onClick={onReturnToCurrent}>
                      返回当前路线
                    </button>
                  </div>
                </>
              )}
            </article>
          );
        })}
      </div>
    </section>
  );
}
