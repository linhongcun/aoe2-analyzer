import { Link, useLocation } from 'react-router-dom';
import { sectionOf } from '../../shared/nav/sections';
import { Icon } from '../../shared/ui/Icon';
import { Breadcrumbs, BreadcrumbsRow } from '../../shared/ui/layout';
import { productionMode, PRODUCTION_MODE_LABELS, selectedProductionMode, TRAIN_COMPARE_ENTRY } from '../../domain/productionMode';
import { legacyHrefFromTotal, trainTotalHrefFrom } from './trainTotalCodec';
import { armyContextQuery } from './armyCostCodec';
import { decodeArmySupply } from './armySupplyCodec';
import { readProductionDrafts } from './productionDrafts';
import { buildProductionTargets } from './productionTargets';

export interface ProductionModeTransfer {
  to: string;
  state: unknown;
}
export type ProductionModeKey = 'legacy' | 'total' | 'compare' | 'army';

export function ProductionModeNav({
  transfer,
  targets: readyTargets,
}: {
  /** 兼容 v0.122.0 单注入点；新调用优先使用 targets。 */
  transfer?: ProductionModeTransfer;
  targets?: Partial<Record<ProductionModeKey, ProductionModeTransfer>>;
}) {
  const { pathname, search, state } = useLocation();
  const mode = productionMode(search);
  const here = { pathname, search };
  const current = selectedProductionMode(mode);
  // Loading and error pages can still link to the saved ledger without unit data. Supply owns its return URL.
  const targets = readyTargets ?? (mode.kind !== 'supply' ? buildProductionTargets({ ctx: null, current, search, drafts: readProductionDrafts() }) : undefined);
  const supply = mode.kind === 'supply' ? decodeArmySupply(search) : null;
  const noContext = current === 'compare' || mode.kind === 'error';
  const shared = noContext
    ? ''
    : supply?.kind === 'valid'
      ? new URLSearchParams({ civ: supply.source.civ, age: supply.source.age }).toString()
      : armyContextQuery(search);
  const legacyTo =
    current === 'legacy'
      ? here
      : noContext
        ? '/production'
        : current === 'army'
          ? shared
            ? '/production?' + shared
            : '/production'
          : mode.kind === 'total'
            ? legacyHrefFromTotal(search)
            : '/production';
  const totalTo =
    current === 'total'
      ? here
      : noContext
        ? '/production?mode=train-total'
        : current === 'army' || mode.kind === 'supply'
          ? '/production?mode=train-total' + (shared ? '&' + shared : '')
          : trainTotalHrefFrom(search);
  const compareTo = current === 'compare' ? here : TRAIN_COMPARE_ENTRY;
  const armyTo = noContext ? '/production?mode=army-cost' : '/production?mode=army-cost' + (shared ? '&' + shared : '');
  const needsTransfer = mode.kind === 'legacy' || mode.kind === 'total';
  const targetFor = (key: ProductionModeKey, fallback: string | { pathname: string; search: string }) => {
    if (current === key) return here;
    return targets?.[key]?.to ?? ((key === 'legacy' || key === 'total') && transfer ? transfer.to : fallback);
  };
  const stateFor = (key: ProductionModeKey) => {
    if (current === key) return state;
    return targets?.[key] ? targets[key]!.state : (key === 'legacy' || key === 'total') && transfer ? transfer.state : null;
  };
  const item = (key: ProductionModeKey, fallback: string | { pathname: string; search: string }) =>
    (key === 'legacy' || key === 'total') && current !== key && needsTransfer && !transfer && !targets?.[key] ? (
      <span key={key} className="community-tool-entry" aria-disabled="true">
        {PRODUCTION_MODE_LABELS[key]}
      </span>
    ) : (
      <Link
        key={key}
        className="community-tool-entry"
        to={targetFor(key, fallback)}
        state={stateFor(key)}
        replace={current === key}
        aria-current={current === key ? 'page' : undefined}
      >
        {PRODUCTION_MODE_LABELS[key]}
      </Link>
    );
  return (
    <nav className="bar team-sections" aria-label="生产模式">
      {item('legacy', legacyTo)}
      {item('total', totalTo)}
      {item('compare', compareTo)}
      {item('army', armyTo)}
    </nav>
  );
}

/** 生产页组面包屑：支持扁平（首页 / 页名）或沿栏目默认面包屑（Issue 1281 / Issue 2051）。 */
export function ProductionCrumbs({
  crumb,
  flat = false,
  legacyTarget,
}: {
  crumb?: string;
  flat?: boolean;
  legacyTarget?: ProductionModeTransfer;
}) {
  const { pathname } = useLocation();
  if (flat) {
    return (
      <BreadcrumbsRow>
        <nav className="crumbs" aria-label="面包屑">
          <Link to="/">
            <Icon name="home" /> 首页
          </Link>
          <Icon name="chevron-right" />
          <span>{crumb}</span>
        </nav>
      </BreadcrumbsRow>
    );
  }
  if (!crumb || !legacyTarget) return <Breadcrumbs current={crumb} />;
  const s = sectionOf(pathname);
  return (
    <BreadcrumbsRow>
      <nav className="crumbs" aria-label="面包屑">
        <Link to="/">
          <Icon name="home" /> 首页
        </Link>
        {s && (
          <>
            <Icon name="chevron-right" />
            <Link to={legacyTarget.to} state={legacyTarget.state}>
              {s.label}
            </Link>
          </>
        )}
        <Icon name="chevron-right" />
        <span>{crumb}</span>
      </nav>
    </BreadcrumbsRow>
  );
}
