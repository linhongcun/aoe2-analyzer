import type { MouseEvent, ReactNode, RefObject } from 'react';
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
import { renderProtectedCopy } from '../logic/formationCopyText';
import { fmtInt, fmtPopValue } from '../logic/formationQueryParams';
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
  readonly hideAllocation?: boolean;
  readonly steadyConclusion?: ReactNode;
  readonly funTopicHref?: string;
  readonly funTopicRouteId?: string;
  readonly funTopicTitle?: string;
  readonly onOpenAltModal: () => void;
  readonly onOpenCandidate: (routeId: string) => void;
  readonly onBackToFormal: () => void;
  readonly onEntityClick: RememberEntityFn;
}

export function FormationLineupCard({
  civ, view, batch, catalog, candidateRoutes, lineupOptions, altTriggerRef, disabled, hideAllocation = false, steadyConclusion,
  funTopicHref, funTopicRouteId, funTopicTitle, onOpenAltModal, onOpenCandidate, onBackToFormal, onEntityClick,
}: FormationLineupCardProps) {
  const { route, readiness } = view;
  const { evaluation, production, displayTitle } = batch;
  const headingId = formationAnchor(route.id);
  const rowByUnit = new Map((evaluation.rows ?? []).map((r) => [r.unitId, r]));
  const buildingByUnit = new Map<number, string>();
  const siteByUnit = new Map(production.rowSites.map((s) => [s.unitId, s]));
  const activeByUnit = new Map(production.activeQueue.map((r) => [r.unit, r]));
  const queueByUnit = new Map<number, string>();
  for (const q of readiness.queues) if (!queueByUnit.has(q.unitId)) queueByUnit.set(q.unitId, q.buildingZh);
  // issue 2625：优先读取已校验 activeQueue，与默认地点偏离时显式标注默认地点
  for (const uLink of view.activeUnits) {
    const uid = uLink.id;
    const site = siteByUnit.get(uid);
    const active = activeByUnit.get(uid);
    const activeZh = active && active.building > 0 ? (production.buildingZhById[active.building] ?? catalog.core.buildingById[active.building]?.zh) : undefined;
    const defaultZh = site && site.defaultBuildingId > 0 ? (production.buildingZhById[site.defaultBuildingId] ?? catalog.core.buildingById[site.defaultBuildingId]?.zh) : undefined;
    if (active && site && activeZh && defaultZh && active.building !== site.defaultBuildingId) {
      buildingByUnit.set(uid, `${activeZh}（默认${defaultZh}）`);
    } else if (activeZh) {
      buildingByUnit.set(uid, activeZh);
    } else if (defaultZh) {
      buildingByUnit.set(uid, defaultZh);
    } else {
      const qZh = queueByUnit.get(uid);
      if (qZh) buildingByUnit.set(uid, qZh);
    }
  }

  return (
    <section className="fm-roster-section ds-stack-lg" aria-labelledby={headingId} data-testid="fm-lineup-card">
      <div className="fm-roster-head">
        <h2 id={headingId} className="fm-lineup-title" tabIndex={-1} data-testid="fm-lineup-title">{displayTitle}</h2>
        {!route.candidate && lineupOptions.length >= 2 && (
          <button ref={altTriggerRef} id="fm-alt-trigger" type="button" className="fm-alt-trigger" data-testid="fm-alt-trigger" aria-haspopup="dialog" disabled={disabled} onClick={onOpenAltModal}>
            <Icon name="arrow-left-right" /><span className="nw">换搭配</span>
          </button>
        )}
      </div>

      {route.candidate ? (
        <div className="fm-candidate-bar ds-row-wrap" data-testid="fm-candidate-bar">
          <span className="fm-pill ds-pill fm-pill-candidate" data-testid="fm-candidate-badge">候选路线</span>
          <button type="button" className="fm-candidate-link" data-testid="fm-back-to-formal-route" onClick={onBackToFormal}>
            <span>返回正式路线</span><Icon name="chevron-right" />
          </button>
        </div>
      ) : candidateRoutes.length > 0 ? (
        <div className="fm-candidate-bar ds-row-wrap" data-testid="fm-candidate-bar">
          {candidateRoutes.map((cand) => (
            <button key={cand.id} type="button" className="fm-candidate-link" data-testid={`fm-open-candidate-${cand.id}`} onClick={() => onOpenCandidate(cand.id)}>
              <span>候选路线</span><Icon name="chevron-right" />
            </button>
          ))}
        </div>
      ) : null}

      {steadyConclusion}

      <div className="fm-roster-list" data-testid="fm-roster-list">
        {view.activeUnits.map((uLink) => {
          const unit = catalog.core.unitById[uLink.id];
          const domId = formationEntityDomId(route.id, uLink);
          const row = rowByUnit.get(uLink.id);
          const buildingZh = buildingByUnit.get(uLink.id);
          return (
            <div className="fm-roster-row" key={uLink.id} data-testid={`fm-roster-row-${uLink.id}`}>
              {unit && <UnitIcon u={unit} big />}
              <div className="fm-roster-who">
                <Link id={domId} className="fm-roster-unit-link" to={uLink.href} onClick={(e) => onEntityClick(e, civ, route.id, uLink, uLink.href, domId)}>{uLink.zh}</Link>
                {buildingZh && <span className="fm-roster-building">{buildingZh}</span>}
              </div>
              <div className="fm-roster-qty" data-testid={`fm-roster-qty-${uLink.id}`}>
                {row && !hideAllocation ? (
                  <>
                    <span className="num nw"><b>{fmtInt(row.qty)}</b> 只</span>
                    {row.popPerUnit !== 1 && <span className="fm-roster-pop num nw">{fmtPopValue(row.popUsed)} 人口</span>}
                  </>
                ) : <b className="num nw">—</b>}
              </div>
            </div>
          );
        })}
      </div>

      {(() => {
        if (hideAllocation || evaluation.rows === null) return null;
        const alloc = evaluation.allocation;
        if (!alloc.ok) return null;
        const unitName = (uid: number) => catalog.core.unitById[uid]?.zh ?? `单位 ${uid}`;
        const uncappedRows = alloc.rows.filter((r) => !r.lockedByTrainLimit && (r.role === 'field' || r.role === 'field-heavy'));
        const cappedRows = alloc.rows.filter((r) => !r.lockedByTrainLimit && r.hitCap);
        const heroRows = alloc.rows.filter((r) => r.lockedByTrainLimit);
        const notices: string[] = [];
        if (heroRows.length > 0) {
          const rem = alloc.unspentPopMilli > 0 && uncappedRows.length === 0 ? `剩余 ${alloc.unspentPop} 人口无法再编入本队。` : '';
          for (const h of heroRows) notices.push(`${unitName(h.unitId)}为唯一英雄，全队限 ${h.maxQty ?? h.qty} 名。${rem}`);
        }
        if (alloc.siegeCapApplied) {
          notices.push('攻城兵合计最多占预算的 35%，其余人口优先分给主力。');
        }
        if (cappedRows.length > 0) {
          const names = cappedRows.map((r) => unitName(r.unitId)).join('和');
          const dest = uncappedRows.length > 0
            ? `剩下的 ${Math.round(uncappedRows.reduce((s, r) => s + r.popUsedMilli, 0)) / 1000} 人口分给${uncappedRows.map((r) => unitName(r.unitId)).join('和')}。`
            : '';
          notices.push(
            cappedRows.length === 1 && cappedRows[0]!.role === 'aura-support'
              ? `${names}提供光环，最多配 ${cappedRows[0]!.maxQty ?? cappedRows[0]!.qty} 名。${dest}`
              : cappedRows.length === 1 && cappedRows[0]!.role === 'siege-shield'
                ? `${names}掩护主力，最多配 ${cappedRows[0]!.maxQty ?? cappedRows[0]!.qty} 辆。${dest}`
                : cappedRows.length === 1 && cappedRows[0]!.role === 'siege-anchor-ranged'
                  ? `${names}远程攻城，最多配 ${cappedRows[0]!.maxQty ?? cappedRows[0]!.qty} 架。${dest}`
                  : `${names}${cappedRows.length > 1 ? '都' : ''}已达到上限。${dest}`,
          );
        }
        if (!notices.length) return null;
        return (
          <div className="fm-cap-notices ds-stack-xs" data-testid="fm-cap-notices">
            {notices.map((text) => <p key={text} className="ds-muted-xs">{text}</p>)}
          </div>
        );
      })()}

      <div className="fm-weakness-bar" data-testid="fm-weakness-bar">
        <Icon name="lightbulb" />
        <p>{renderProtectedCopy(view.guidance.weakness)}</p>
      </div>

      {funTopicHref && (
        <div className="fm-standard-fun-link" data-testid="fm-standard-fun-link">
          <span>同题有对应的趣味阵地：{funTopicTitle ?? '趣味玩法'}</span>
          <Link
            to={funTopicHref}
            state={funTopicRouteId ? { focusFormationRoute: funTopicRouteId } : undefined}
            className="fm-fun-topic-link"
            data-testid="fm-standard-fun-link-anchor"
          >
            <span>去趣味版试打</span>
            <Icon name="chevron-right" />
          </Link>
        </div>
      )}
    </section>
  );
}
