import { useId, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { sectionOf } from '../../shared/nav/sections';
import { Icon } from '../../shared/ui/Icon';
import { Breadcrumbs, BreadcrumbsRow } from '../../shared/ui/layout';
import { ToolPageHeader } from '../../shared/ui/ToolPageHeader';
import { Loading } from '../../shared/ui/widgets';
import { productionMode, PRODUCTION_MODE_LABELS, selectedProductionMode, TRAIN_COMPARE_ENTRY } from '../../domain/productionMode';
import { legacyHrefFromTotal, trainTotalHrefFrom } from './trainTotalCodec';
import { armyContextQuery } from './armyCostCodec';
import { decodeArmySupply } from './armySupplyCodec';
import { readProductionDrafts } from './productionDrafts';
import { buildProductionTargets } from './productionTargets';

export interface ProductionModeTransfer {
  to: string;
  state: unknown;
  subtitle?: string;
  disabled?: boolean;
}
export type ProductionModeKey = 'legacy' | 'total' | 'compare' | 'army';

const CURRENT_MODE_SUBTITLES: Record<ProductionModeKey, string> = {
  legacy: '按建筑座数',
  total: '按训练人数',
  compare: '独立条件',
  army: '含新增研究',
};

export function resolveArmySupplyReturnTarget(search: string): {
  to: string;
  state: unknown;
  subtitle: string;
  hasVerifiedSource: boolean;
} {
  const supply = decodeArmySupply(search);
  if (supply.kind === 'valid') {
    return {
      to: '/production?' + supply.sourceQuery,
      state: { fromArmySupply: true },
      subtitle: '回原账',
      hasVerifiedSource: true,
    };
  }
  if (supply.kind === 'invalid' && supply.returnTo) {
    return {
      to: supply.returnTo,
      state: { fromArmySupply: true },
      subtitle: '回原账',
      hasVerifiedSource: true,
    };
  }
  return {
    to: '/production?mode=army-cost',
    state: null,
    subtitle: '新开空账',
    hasVerifiedSource: false,
  };
}

export function ProductionModeNav({
  transfer,
  targets: readyTargets,
}: {
  transfer?: ProductionModeTransfer;
  targets?: Partial<Record<ProductionModeKey, ProductionModeTransfer>>;
}) {
  const navUid = useId();
  const { pathname, search, state } = useLocation();
  const mode = productionMode(search);
  const here = { pathname, search };
  const current = selectedProductionMode(mode);
  const drafts = readProductionDrafts();
  const targets = readyTargets ?? (mode.kind !== 'supply' ? buildProductionTargets({ ctx: null, current, search, drafts }) : undefined);
  const supply = mode.kind === 'supply' ? decodeArmySupply(search) : null;
  const supplyReturn = mode.kind === 'supply' ? resolveArmySupplyReturnTarget(search) : null;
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
  const armyTo =
    mode.kind === 'supply' && supplyReturn
      ? supplyReturn.to
      : noContext
        ? '/production?mode=army-cost'
        : '/production?mode=army-cost' + (shared ? '&' + shared : '');
  const needsTransfer = mode.kind === 'legacy' || mode.kind === 'total';
  const targetFor = (key: ProductionModeKey, fallback: string | { pathname: string; search: string }) => {
    if (current === key) return here;
    if (mode.kind === 'supply' && key === 'army' && supplyReturn) return supplyReturn.to;
    return targets?.[key]?.to ?? ((key === 'legacy' || key === 'total') && transfer ? transfer.to : fallback);
  };
  const stateFor = (key: ProductionModeKey) => {
    if (current === key) return state;
    if (mode.kind === 'supply' && key === 'army' && supplyReturn) return supplyReturn.state;
    return targets?.[key] ? targets[key]!.state : (key === 'legacy' || key === 'total') && transfer ? transfer.state : null;
  };
  const subtitleFor = (key: ProductionModeKey, disabled: boolean): string => {
    if (current === key) {
      if (key === 'legacy' && mode.kind === 'supply') return '阵容补给';
      return CURRENT_MODE_SUBTITLES[key];
    }
    if (disabled) return targets?.[key]?.subtitle ?? CURRENT_MODE_SUBTITLES[key];
    if (mode.kind === 'supply') {
      if (key === 'army' && supplyReturn) return supplyReturn.subtitle;
      if (key === 'total') return shared ? '仅文明和时代' : '新开空表';
      if (key === 'compare') return drafts.trainCompare ? '恢复对照' : '10 骑士起算';
    }
    if (targets?.[key]?.subtitle) return targets[key]!.subtitle!;
    if (key === 'compare') return '10 骑士起算';
    if (key === 'army') return shared ? '同文明时代新账' : '新开空账';
    if (key === 'total') return shared ? '仅文明和时代' : '新开空表';
    return shared ? '仅文明和时代' : '默认生产';
  };
  const item = (key: ProductionModeKey, fallback: string | { pathname: string; search: string }) => {
    const isCurrent = current === key;
    const isDisabled = Boolean(targets?.[key]?.disabled) || ((key === 'legacy' || key === 'total') && !isCurrent && needsTransfer && !transfer && !targets?.[key]);
    const subId = `${navUid}-${key}-sub`;
    const subtitle = subtitleFor(key, isDisabled);
    return (
      <div key={key} className={`prod-mode-item${isCurrent ? ' is-current' : ''}${isDisabled ? ' is-disabled' : ''}`}>
        {isDisabled ? (
          <span className="community-tool-entry" aria-disabled="true" aria-describedby={subId}>
            {PRODUCTION_MODE_LABELS[key]}
          </span>
        ) : (
          <Link
            className="community-tool-entry"
            to={targetFor(key, fallback)}
            state={stateFor(key)}
            replace={isCurrent}
            aria-current={isCurrent ? 'page' : undefined}
            aria-describedby={subId}
          >
            {PRODUCTION_MODE_LABELS[key]}
          </Link>
        )}
        <span id={subId} className="prod-mode-sub">
          {subtitle}
        </span>
      </div>
    );
  };
  return (
    <nav className="bar team-sections" aria-label="生产模式">
      {item('legacy', legacyTo)}
      {item('total', totalTo)}
      {item('compare', compareTo)}
      {item('army', armyTo)}
    </nav>
  );
}

export function ProductionLoadPane({
  className = 'pane train-compare-page',
  testId,
  title,
  error,
  errorText,
  loadingText,
  beforeBody,
}: {
  className?: string;
  testId?: string;
  title: string;
  error: boolean;
  errorText: string;
  loadingText: string;
  beforeBody?: ReactNode;
}) {
  return (
    <section className={className} data-testid={testId}>
      <ToolPageHeader className="prod-head" title={title} top={<ProductionCrumbs />} subnav={<ProductionModeNav />} />
      {beforeBody}
      {error ? (
        <div role="alert">
          <p>{errorText}</p>
          <button className="btn" type="button" onClick={() => window.location.reload()}>刷新重试</button>
        </div>
      ) : (
        <>
          <Loading />
          <p className="note" role="status">{loadingText}</p>
        </>
      )}
    </section>
  );
}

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
