import { Fragment, useMemo, type MouseEvent } from 'react';
import { Link } from 'react-router-dom';
import type { Core } from '../../../data/core';
import type { FormationCatalog, FormationEntityLink, FormationReadinessContinuation, FormationRouteView } from '../../../domain/civFormations';
import { formationAnchor } from '../../../domain/formationRoute';
import type { Cost } from '../../../domain/types';
import { AgeImg, BuildingIcon, StatIcon, TechIcon, UnitIcon, RK } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import { describeFormationActions } from '../logic/formationActions';
import { formationEntityDomId } from '../logic/useFormationsReturn';
import { formationPanelId, formationTabId } from './FormationRouteTabs';

type RememberEntityFn = (event: MouseEvent<HTMLAnchorElement>, civ: string, routeId: string, entity: FormationEntityLink, to?: string, domId?: string) => void;

const RESOURCES = ['Food', 'Wood', 'Gold', 'Stone'] as const;
const RES_SHORT: Record<(typeof RESOURCES)[number], string> = { Food: '食', Wood: '木', Gold: '金', Stone: '石' };
const COST_ZH: Record<(typeof RESOURCES)[number], string> = { Food: '食物', Wood: '木材', Gold: '黄金', Stone: '石料' };
const COST_BASIS_NOTE = '同一座建筑不能同时训练两行。升级费只计当前组合的必要前置，不含升时代、建造、可选科技和战斗强化。每分钟按所列建筑持续训练估算。';
const fmt = (value: number) => value.toLocaleString('zh-CN', { maximumFractionDigits: 2 });
const queueBuildingDomId = (routeId: string, unitId: number, buildingId: number) => `formation-${routeId}-queue-${unitId}-building-${buildingId}`;
const prereqDomId = (routeId: string, techId: number) => `formation-${routeId}-prereq-${techId}`;
const uniqueTechDomId = (routeId: string, techId: number) => `formation-${routeId}-unique-tech-${techId}`;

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

function ReadinessSection({
  view,
  civ,
  catalog,
  onEntityClick,
}: {
  view: FormationRouteView;
  civ: string;
  catalog: FormationCatalog;
  onEntityClick: RememberEntityFn;
}) {
  const { readiness, route } = view;
  return (
    <section className="formation-readiness" data-testid="formation-readiness" aria-labelledby={`formation-${route.id}-readiness-title`}>
      <h4 id={`formation-${route.id}-readiness-title`}>成型条件与费用</h4>
      <div className="formation-readiness-queues">
        {readiness.queues.map((queue, index) => {
          const building = catalog.core.buildingById[queue.buildingId];
          const entity: FormationEntityLink = { id: queue.buildingId, kind: 'building', zh: queue.buildingZh, href: queue.href };
          const domId = queueBuildingDomId(route.id, queue.unitId, queue.buildingId);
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
              {queue.trainCount > 1 && <small className="num nw">每批 {queue.trainCount} 名</small>}
            </Link>
          );
        })}
      </div>
      <dl className="formation-cost-rows">
        <div>
          <dt>各训一批</dt>
          <dd data-testid="formation-train-batch-cost">
            <CostChips cost={readiness.trainBatchCost} />
          </dd>
        </div>
        <div>
          <dt>从零升级</dt>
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
        {readiness.prerequisites.length ? '需先完成' : '无需额外升级前置。'}
        {readiness.prerequisites.map((prereq, index) => {
          const label = `${prereq.label}${prereq.free ? '（免费）' : ''}`;
          const entity = entityFromHref(prereq.href, prereq.label);
          const domId = prereqDomId(route.id, prereq.techId);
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
    </section>
  );
}

function ChoiceGroups({
  view,
  civ,
  catalog,
  onEntityClick,
  onSelectGroup,
  pickAnnouncement,
}: {
  view: FormationRouteView;
  civ: string;
  catalog: FormationCatalog;
  onEntityClick: RememberEntityFn;
  onSelectGroup: (groupIndex: number, unitIds: readonly number[], unitNames: string) => void;
  pickAnnouncement: string;
}) {
  const { route } = view;
  const pureChoice = !route.units.core.length;
  const groupKindLabel = pureChoice ? '主力' : '搭档';
  return (
    <div className="formation-choice-groups">
      {!pureChoice && <h4 className="formation-choice-title">择一搭档（按局势选一组，不同时必出）</h4>}
      {view.choiceGroups.map((group, index) => {
        const selected = index === view.selectedGroupIndex;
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

export function FormationRoutePanel({
  view,
  civ,
  catalog,
  multiRoute,
  onEntityClick,
  onSelectGroup,
  pickAnnouncement = '',
  costNotesOpen,
  onCostNotesOpenChange,
}: {
  view: FormationRouteView;
  civ: string;
  catalog: FormationCatalog;
  multiRoute: boolean;
  onEntityClick: RememberEntityFn;
  onSelectGroup: (groupIndex: number, unitIds: readonly number[], unitNames: string) => void;
  pickAnnouncement?: string;
  costNotesOpen: boolean;
  onCostNotesOpenChange: (open: boolean) => void;
}) {
  const { route } = view;
  const anchor = formationAnchor(route.id);
  const panelProps = multiRoute ? { id: formationPanelId(route.id), role: 'tabpanel' as const, 'aria-labelledby': formationTabId(route.id) } : {};
  const actions = useMemo(() => describeFormationActions(civ, view, catalog), [catalog, civ, view]);
  const notesId = `formation-${route.id}-cost-notes`;
  const notesButtonId = `formation-${route.id}-cost-notes-button`;
  const unavailable = view.unavailable || view.readiness.status === 'unavailable';

  if (unavailable) {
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
        <div role="alert">
          <h4 className="formation-unavailable-title">这组兵暂时无法测算</h4>
          <p className="formation-unavailable-body">
            {view.readiness.unavailableReason ?? '该路线的核心主力单位在当前游戏数据版本中暂不可用。'}原始兵种：
            {view.activeUnits.map((unit) => unit.zh).join('、') || '未收录'}。
          </p>
        </div>
        <EntityGrid entities={view.activeUnits} civ={civ} routeId={route.id} core={catalog.core} onEntityClick={onEntityClick} />
        <div className="formation-state-actions">
          <TechTreeLink civ={civ} routeId={route.id} onEntityClick={onEntityClick} />
        </div>
      </article>
    );
  }

  const pureChoice = !route.units.core.length && Boolean(route.units.choices?.length);
  const mixedChoice = Boolean(route.units.core.length && route.units.choices?.length);
  const hasAnyAction = Boolean(actions.duelHref || actions.productionHref);
  const actionNotes = [
    ...(actions.trebuchetNote ? ['巨型投石机只带入生产。'] : []),
    actions.duelMode === 'mix' ? '混编按每种十名试算，数量可调整。' : actions.duelMode === 'single' ? '单兵按等资源试算。' : '',
    '对手仅作示例。进入工具后，请核对研究条件。',
    ...(view.presetUniqueTechs.length ? ['示例预设可能含未研究独科，未研究或无城堡时请在目标页取消勾选。'] : []),
  ].filter(Boolean);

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
            <h4>{pureChoice ? '现在出什么 · 主力兵种（按局势择一，不同时必出）' : mixedChoice ? '现在出什么 · 必配主力' : '现在出什么 · 主力兵种'}</h4>
            {!!view.coreUnits.length && <EntityGrid entities={view.coreUnits} civ={civ} routeId={route.id} core={catalog.core} onEntityClick={onEntityClick} />}
            {!!view.choiceGroups.length && (
              <ChoiceGroups
                view={view}
                civ={civ}
                catalog={catalog}
                onEntityClick={onEntityClick}
                onSelectGroup={onSelectGroup}
                pickAnnouncement={pickAnnouncement}
              />
            )}
          </section>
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
        <div className="formation-side-column">
          <ReadinessSection view={view} civ={civ} catalog={catalog} onEntityClick={onEntityClick} />
          <section className="formation-weakness">
            <h4>
              <Icon name="triangle-alert" className="formation-warning-icon" />
              最怕什么 · 核心短板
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
            {!hasAnyAction && <TechTreeLink civ={civ} routeId={route.id} onEntityClick={onEntityClick} domId={`formation-${route.id}-techtree-actions`} />}
          </div>
          {hasAnyAction && (
            <div className="formation-action-hint" data-testid="formation-action-hint">
              <p>{view.actionHint}</p>
              {actionNotes.map((note) => (
                <p key={note}>{note}</p>
              ))}
            </div>
          )}
          {actions.partialNotes.length > 0 && (
            <ul className="formation-partial-notes" role="status">
              {actions.partialNotes.map((note) => (
                <li key={note}>{note}</li>
              ))}
            </ul>
          )}
          <div className="formation-cost-notes-wrap">
            <button
              type="button"
              id={notesButtonId}
              className="formation-cost-notes-toggle"
              aria-expanded={costNotesOpen}
              aria-controls={notesId}
              onClick={() => onCostNotesOpenChange(!costNotesOpen)}
            >
              费用口径与依据 <Icon name="chevron-down" />
            </button>
            <div id={notesId} className="formation-cost-notes" hidden={!costNotesOpen} role="group" aria-labelledby={notesButtonId}>
              <p>{COST_BASIS_NOTE}</p>
              {view.presetUniqueTechs.length > 0 && (
                <p>
                  本次预设带入的独科：
                  {view.presetUniqueTechs.map((tech, index) => {
                    const domId = uniqueTechDomId(route.id, tech.techId);
                    const entity: FormationEntityLink = { id: tech.techId, kind: 'tech', zh: tech.label, href: tech.href };
                    return (
                      <span key={tech.techId}>
                        <Link id={domId} to={tech.href} onClick={(event) => onEntityClick(event, civ, route.id, entity, tech.href, domId)}>
                          {tech.label}
                        </Link>
                        {index < view.presetUniqueTechs.length - 1 ? '、' : '。'}
                      </span>
                    );
                  })}
                  可选城堡独科，非训练必需。
                </p>
              )}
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
              </p>
              <div className="formation-cost-notes-techtree">
                <TechTreeLink civ={civ} routeId={route.id} onEntityClick={onEntityClick} />
              </div>
            </div>
          </div>
        </div>
      </div>
    </article>
  );
}
