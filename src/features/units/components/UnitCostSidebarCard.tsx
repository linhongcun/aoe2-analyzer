/** 单位详情右栏造价、单建筑持续出兵与跨工具入口卡片（科技模拟器、单位 PK、持续生产、训练总价、驻军与拆建筑）。 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { civByEn, type Core } from '../../../data';
import type { Civ, Trees, Unit, UnitForm } from '../../../domain/types';
import type { discountView } from '../../../domain/unitDetailView';
import { computeUnitSustainedPreview } from '../../../domain/unitSustainedPreview';
import { CivIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import { unitGarrisonSummary } from '../garrisonSummary';
import type { UnitSiegeEntry } from '../siegeEntry';
import { focusUnitElementAfterRender, openUnitCivFrom } from '../unitCivGuide';
import type { UnitDetailToolLinksResult } from '../unitDetailToolLinks';
import { CatalogCostColumn, type CatalogTrainingRow } from './unitDetailParts';
import { FormAccess } from './UnitForms';
import { UnitSustainedPreview } from './UnitSustainedPreview';

interface UnitCostSidebarCardProps {
  readonly u: Unit; readonly owner: Unit; readonly alternate: UnitForm | undefined; readonly isE: boolean;
  readonly formHref: (id: number) => string; readonly discount: ReturnType<typeof discountView>;
  readonly displayAge: number; readonly routeAge?: number; readonly buildingLabel: string;
  readonly trainingRows?: readonly CatalogTrainingRow[]; readonly primaryTrainingLabel?: string;
  readonly context: Civ | undefined; readonly canTrain: boolean; readonly core: Core;
  readonly trees: Trees | null; readonly treesPending: boolean; readonly treesError: boolean;
  readonly retryTrees: () => void; readonly toolLinks: UnitDetailToolLinksResult;
  readonly setCiv: (en: string) => void; readonly siegeEntry: UnitSiegeEntry | null;
  readonly selectedTechIds?: readonly number[];
}

export function UnitCostSidebarCard({
  u, owner, alternate, isE, formHref, discount, displayAge, routeAge, buildingLabel,
  trainingRows, primaryTrainingLabel, context, canTrain, core, trees, treesPending, treesError,
  retryTrees, toolLinks, setCiv, siegeEntry, selectedTechIds,
}: UnitCostSidebarCardProps) {
  const effectiveCivKey = context && canTrain ? context.en : !context && owner.civs.length === 1 ? owner.civs[0] ?? '' : '';
  const siteScope = `${u.id}:${effectiveCivKey}`;
  const [siteSel, setSiteSel] = useState<{ scope: string; buildingId: number | null }>({ scope: siteScope, buildingId: null });
  const selectedBuildingId = siteSel.scope === siteScope ? siteSel.buildingId : null;
  const retryFocusRef = useRef(false);

  const sustainedPreview = computeUnitSustainedPreview({
    u, core, trees, treesPending, treesError, context, canTrain,
    isAlternateForm: Boolean(alternate), routeAge, selectedTechIds, selectedBuildingId,
  });

  useEffect(() => {
    if (!retryFocusRef.current || sustainedPreview?.kind !== 'ready') return;
    retryFocusRef.current = false;
    const target = document.querySelector<HTMLElement>('.usp-site-input:checked') ?? document.getElementById('unit-aside-production');
    target?.focus();
  }, [sustainedPreview?.kind]);

  const handleRetryTrees = () => {
    retryFocusRef.current = true;
    retryTrees();
  };

  const garrisonCiv = !alternate && context && canTrain ? context.en : '';
  const garrisonSummary = useMemo(() => (trees && garrisonCiv ? unitGarrisonSummary({ core, trees }, u.id, garrisonCiv) : null), [core, trees, u.id, garrisonCiv]);
  const firstGarrisonHost = garrisonSummary?.kind === 'hosts' ? garrisonSummary.rows.find((row) => Boolean(row.href)) : undefined;

  const isSingleTrain = sustainedPreview?.kind === 'single-train';
  const isProdUnready = sustainedPreview?.kind === 'loading' || sustainedPreview?.kind === 'error';
  const productionHref = sustainedPreview?.kind === 'ready' ? sustainedPreview.productionHref : '/production';
  const trainTotalHref = sustainedPreview?.kind === 'ready' || sustainedPreview?.kind === 'single-train' ? sustainedPreview.trainTotalHref : '/production?mode=train-total';
  const defaultProductionCiv = sustainedPreview?.kind === 'ready' && sustainedPreview.mode === 'generic' ? sustainedPreview.defaultProductionCiv : null;
  const sharedDefaultCiv = isProdUnready || isSingleTrain ? null : (defaultProductionCiv ?? toolLinks.defaultCiv);
  const hasSharedDefaultNote = Boolean(sharedDefaultCiv && !alternate);
  const blocked = Boolean(context && !canTrain);
  const isSingleCiv = owner.civs.length === 1;
  const ownerCiv = isSingleCiv ? owner.civs[0] : undefined;
  const ownerCivZh = ownerCiv ? (civByEn(ownerCiv)?.zh ?? '归属文明') : '归属文明';

  const simCta = (
    <Link className="ds-cta-primary" data-t="unit-aside-sim" to={toolLinks.simHref}>
      科技模拟器
    </Link>
  );

  const duelCta = toolLinks.duelHref ? (
    <Link
      className="ds-cta-secondary"
      data-t="unit-aside-duel"
      to={toolLinks.duelHref}
      aria-describedby={hasSharedDefaultNote ? 'unit-aside-production-default' : toolLinks.duelNote ? 'unit-aside-duel-note' : undefined}
    >
      <Icon name="swords" />单位 PK
    </Link>
  ) : (
    <button
      type="button"
      className="ds-cta-secondary"
      data-t="unit-aside-duel"
      disabled
      aria-describedby={toolLinks.duelNote ? 'unit-aside-duel-note' : undefined}
    >
      <Icon name="swords" />单位 PK
    </button>
  );

  const duelNote = toolLinks.duelNote ? (
    <p id="unit-aside-duel-note" className="ud-kicker ud-tool-note" data-t="unit-aside-duel-note">
      {toolLinks.duelNote}
    </p>
  ) : null;

  if (alternate) {
    return (
      <div className="ds-card" data-t="unit-aside">
        <FormAccess href={formHref} owner={owner} form={alternate} elite={isE} />
        <p className="ud-kicker">此形态不可直接训练，费用和工期取原单位。</p>
        <div className="ud-aside-ctas ds-stack-md">
          {simCta}
          {duelCta}
          {duelNote}
          <Link className="ds-cta-secondary" to={formHref(owner.id)} data-t="unit-aside-origin">回原单位查看训练工具 · {owner.zh}</Link>
        </div>
      </div>
    );
  }

  return (
    <div className="ud-cost-col ds-card" data-t="unit-aside">
      <CatalogCostColumn
        u={u} discount={discount} displayAge={displayAge} buildingLabel={buildingLabel}
        trainingRows={trainingRows} primaryTrainingLabel={primaryTrainingLabel}
      />
      {sustainedPreview && (
        <UnitSustainedPreview
          preview={sustainedPreview}
          onSelectBuilding={(buildingId) => setSiteSel({ scope: siteScope, buildingId })}
          onRetryTrees={handleRetryTrees}
        />
      )}
      <div className="ud-aside-ctas ds-stack-md">
        {simCta}
        {duelCta}
        {duelNote}
        {blocked && context ? (
          <div className="ud-prod-blocked ds-subcard ds-grid-sm" data-t="unit-aside-production-blocked">
            <p className="ud-prod-blocked-text ds-row">
              <Icon name="triangle-alert" />
              <span>{context.zh}无法训练{u.zh}，<span className="nw">无法带入持续生产。</span></span>
            </p>
            <button
              type="button" className="ud-btn" data-t="unit-aside-production-fix"
              onClick={(e) => {
                if (isSingleCiv) { if (ownerCiv) { setCiv(ownerCiv); focusUnitElementAfterRender('unit-aside-production'); } }
                else openUnitCivFrom('unit-aside-production', e.currentTarget);
              }}
            >
              {isSingleCiv ? `切回${ownerCivZh}` : '切换可用文明'}
            </button>
            <Link className="ud-prod-bare" data-t="unit-aside-production-bare" to="/production">不带单位，直接打开持续生产</Link>
          </div>
        ) : (
          <>
            {!isSingleTrain && (
              <Link id="unit-aside-production" className="ds-cta-secondary" data-t="unit-aside-production" aria-describedby={hasSharedDefaultNote ? 'unit-aside-production-default' : undefined} to={productionHref}>持续生产计算</Link>
            )}
            <Link id={isSingleTrain ? 'unit-aside-train-total' : undefined} className="ds-cta-secondary" data-t="unit-aside-train-total" to={trainTotalHref}>
              {isSingleTrain && sustainedPreview.kind === 'single-train' ? <>训练总价（<span className="num nw">{sustainedPreview.trainLimit} 名</span>）</> : '训练总价（数量待填）'}
            </Link>
            {hasSharedDefaultNote && sharedDefaultCiv && (
              <p id="unit-aside-production-default" className="ud-prod-default ds-text2-xs" data-t="unit-aside-production-default">
                未选文明，<span className="nw">默认按<span className="ud-prod-default-civ ds-inline-sm"><CivIcon c={sharedDefaultCiv} alt="" />{sharedDefaultCiv.zh}</span>带入；</span><span className="nw">进入后可改选。</span>
              </p>
            )}
            {firstGarrisonHost?.href ? (
              <Link className="ds-cta-secondary" data-t="unit-aside-garrison" to={firstGarrisonHost.href}><Icon name="castle" />驻军与火力 · {firstGarrisonHost.building.zh}</Link>
            ) : garrisonSummary?.kind === 'hosts' ? <p className="ud-kicker" data-t="unit-aside-garrison-empty">当前文明没有适用建筑</p> : null}
          </>
        )}
        {u.id !== 1942 && siegeEntry && (
          <nav className="ud-tools" aria-label="本页相关工具">
            <Link className="ud-btn ds-cta-secondary" to={siegeEntry.href} data-testid="unit-siege-entry"><Icon name="hammer" /> 算拆建筑</Link>
            <p className="ud-kicker ud-tool-note" data-testid="unit-siege-note">{siegeEntry.note}</p>
          </nav>
        )}
      </div>
    </div>
  );
}
