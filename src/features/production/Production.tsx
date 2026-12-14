import { lazy, Suspense, useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { useLocation, useNavigate, useNavigationType } from 'react-router-dom';
import { civByEn } from '../../data';
import { civAgeRelatedItems } from '../../domain/civAgeHandoff';
import {
  BUILDING_LIMIT,
  DEFAULT_PRODUCTION,
  calculateProduction,
  decodeProduction,
  effectiveProductionTechs,
  encodeProduction,
  freeProductionTechs,
  productionBuildings,
  productionTechs,
  productionUnits,
  type ProductionConfig,
  type ProductionContext,
} from '../../domain/production';
import { productionMode, PRODUCTION_MODE_LABELS, selectedProductionMode } from '../../domain/productionMode';
import { validateProductionSupply } from '../../domain/productionSupply';
import { normalizeProductionSupplyForContext } from '../../domain/productionSupplyCodec';
import { DEFAULT_PRODUCTION_SUPPLY, type SupplyFieldErrors } from '../../domain/productionSupplyTypes';
import { CalcDock, type CalcDockAction } from '../../shared/ui/CalcDock';
import { ProductionTransferBanner } from '../../shared/ui/ProductionTransferBanner';
import { ToolPageHeader } from '../../shared/ui/ToolPageHeader';
import { ToolGrid, useMediaQuery } from '../../shared/ui/ToolShell';
import { useBelowViewport } from '../../shared/ui/useBelowViewport';
import { useShareLink } from '../../shared/ui/useShareLink';
import { Loading } from '../../shared/ui/widgets';
import { ProductionCivSupplySection } from './ProductionCivSupplySection';
import { ProductionCompareError } from './ProductionCompareError';
import { ProductionDemandsSection } from './ProductionDemandsSection';
import {
  markLegacyProductionEdit,
  readProductionDrafts,
  resetProductionDraft,
  saveProductionDraft,
  syncProductionControlledArrival,
  type ProductionDrafts,
} from './productionDrafts';
import { ProductionCrumbs, ProductionModeNav } from './ProductionModeNav';
import { ProductionFooter, ProductionSettingsCard, type ProductionRowState } from './ProductionRowCard';
import { matchProductionLines } from './productionStepDiff';
import { ProductionSummaryPanel } from './ProductionSummaryPanel';
import { relicSupplyReadiness } from './productionSupplyCopy';
import { ProductionSupplyPanel, SupplyUrlNotice, useAutoExpandSupply } from './ProductionSupplyPanel';
import { buildProductionTargets } from './productionTargets';
import { ProductionTechs } from './ProductionTechs';
import { ProductionTrainCompare } from './ProductionTrainCompare';
import { decodeTrainCompare } from './trainCompareCodec';
import { TrainTotal, TrainTotalLinkError } from './TrainTotal';
import { stripSupplyGtr, useProductionActions } from './useProductionActions';
import { useProductionContext } from './useProductionContext';
import { useProductionFieldReveal } from './useProductionFieldReveal';
import { useProductionMigration } from './useProductionMigration';
import { useProductionStepHistory, type ProductionFieldJumpTarget } from './useProductionStepHistory';
import { useRelicIncomeData } from './useRelicIncomeData';
import { useRelicRetryFocus } from './useRelicRetryFocus';
import './production.css';
import './productionSupply.css';
import './trainCompare.css';
import './production-d2.css';
import './production-workspace.css';
import './productionQtyStepper.css';

export { ProductionModeNav };
const ArmyCost = lazy(() => import('./ArmyCost'));
const ArmySupply = lazy(() => import('./ArmySupply'));

const SUPPLY_JUMP_LABELS: readonly [keyof SupplyFieldErrors, string, string][] = [
  ['relics', 'production-supply-relics', '修正圣物数量'],
  ['ships', 'production-supply-ships', '修正捕鱼船数量'],
  ['feitoria', 'production-supply-feitoria', '修正大商站座数'],
  ['millSheep', 'production-supply-mill-sheep', '修正磨坊绵羊数量'],
  ['millCows', 'production-supply-mill-cows', '修正磨坊牛数量'],
  ['tuntianSoldiers', 'production-supply-tuntian-soldiers', '修正屯田陆军存量'],
];

function useElementById(id: string): HTMLElement | null {
  const subscribe = useCallback(
    (onStoreChange: () => void) => {
      if (typeof document === 'undefined') return () => {};
      let current = document.getElementById(id);
      const check = () => {
        const next = document.getElementById(id);
        if (next !== current) {
          current = next;
          onStoreChange();
        }
      };
      const observer = new MutationObserver(check);
      observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['id'] });
      return () => observer.disconnect();
    },
    [id],
  );
  return useSyncExternalStore(
    subscribe,
    () => (typeof document !== 'undefined' ? document.getElementById(id) : null),
    () => null,
  );
}

export default function Production() {
  const location = useLocation();
  const migration = useProductionMigration();
  const mode = useMemo(() => productionMode(location.search), [location.search]);
  const decoded = useMemo(() => (mode.kind === 'compare' ? decodeTrainCompare(location.search) : null), [mode, location.search]);
  const { context, error } = useProductionContext();
  const errors = mode.kind === 'error' ? mode.errors : (decoded?.errors ?? []);
  const title = PRODUCTION_MODE_LABELS[selectedProductionMode(mode)];
  if (mode.kind === 'army')
    return (
      <Suspense fallback={<Loading />}>
        <ArmyCost context={context} loadingError={error} />
      </Suspense>
    );
  if (mode.kind === 'supply')
    return (
      <Suspense fallback={<Loading />}>
        <ArmySupply context={context} loadingError={error} />
      </Suspense>
    );
  if (mode.kind === 'error' && mode.subject === 'total') return <TrainTotalLinkError key={location.search} errors={errors} />;
  if (errors.length) return <ProductionCompareError key={location.search} errors={errors} />;
  if (error || !context) {
    return (
      <section className="pane train-compare-page">
        <ToolPageHeader className="prod-head" title={title} top={<ProductionCrumbs />} subnav={<ProductionModeNav />} />
        {error ? (
          <>
            <p role="alert">生产资料加载失败，请刷新页面重试。</p>
            <button className="btn" type="button" onClick={() => window.location.reload()}>
              刷新重试
            </button>
          </>
        ) : (
          <>
            <Loading />
            <p className="note" role="status">
              正在加载文明、单位与生产资料。
            </p>
          </>
        )}
      </section>
    );
  }
  return mode.kind === 'legacy' ? (
    <LegacyProduction context={context} migration={migration} />
  ) : mode.kind === 'total' ? (
    <TrainTotal context={context} migration={migration} />
  ) : (
    <ProductionTrainCompare context={context} config={decoded!.config!} />
  );
}

function LegacyProduction({ context, migration }: { context: ProductionContext; migration?: ProductionDrafts['lastContextChange'] }) {
  const location = useLocation(),
    navigate = useNavigate(),
    navigationType = useNavigationType();
  const decodedRaw = useMemo(() => decodeProduction(location.search), [location.search]);
  const normalized = useMemo(() => normalizeProductionSupplyForContext(context, decodedRaw.config), [context, decodedRaw.config]);
  const decoded = useMemo(() => ({ ...decodedRaw, config: normalized.config }), [decodedRaw, normalized.config]);
  const [observed, setObserved] = useState({ key: location.key, search: location.search });
  const [rawCounts, setRawCounts] = useState<{ search: string; drafts: Record<number, string> }>({ search: location.search, drafts: {} });
  if (observed.key !== location.key || observed.search !== location.search) {
    setObserved({ key: location.key, search: location.search });
    if (navigationType !== 'REPLACE' || rawCounts.search !== location.search) setRawCounts({ search: location.search, drafts: {} });
  }
  const activeDrafts = useMemo(
    () => (observed.key === location.key && rawCounts.search === location.search ? rawCounts.drafts : {}),
    [observed.key, location.key, rawCounts, location.search],
  );
  const config = useMemo(
    () =>
      Object.keys(activeDrafts).length === 0
        ? decoded.config
        : { ...decoded.config, rows: decoded.config.rows.map((r, i) => (Object.hasOwn(activeDrafts, i) ? { ...r, count: activeDrafts[i]! } : r)) },
    [decoded.config, activeDrafts],
  );
  const {
    copy,
    status: shareStatus,
    manualLink,
    reset: resetShare,
  } = useShareLink({
    stateKey: JSON.stringify([location.search, config]),
    successMessage: '链接已复制，包含当前全部设置。',
    failureMessage: '自动复制失败，请手动复制下方链接。',
  });
  const update = useCallback(
    (next: ProductionConfig, reset = false, explicitSearch?: string) => {
      const nextDrafts: Record<number, string> = {};
      const urlConfig: ProductionConfig = {
        ...next,
        rows: next.rows.map((r, i) => (/[,:]/.test(r.count) ? ((nextDrafts[i] = r.count), { ...r, count: '' }) : r)),
      };
      const nextSearch = explicitSearch !== undefined ? explicitSearch : '?' + encodeProduction(urlConfig);
      if (reset) resetProductionDraft(config);
      else markLegacyProductionEdit(nextSearch, config, next);
      setRawCounts({ search: nextSearch, drafts: nextDrafts });
      if (nextSearch !== location.search) navigate({ pathname: '/production', search: nextSearch }, { replace: true, state: location.state });
      else syncProductionControlledArrival(nextSearch);
      resetShare();
    },
    [config, location.search, location.state, navigate, resetShare],
  );
  return (
    <ProductionBody
      context={context}
      migration={migration}
      config={config}
      linkErrors={decoded.errors}
      supplyNotices={normalized.supplyNotices}
      update={update}
      shareStatus={shareStatus}
      manualLink={manualLink}
      share={async () => {
        await copy(() => {
          const u = new URL(window.location.href);
          u.hash = '/production?' + encodeProduction(config);
          return u.href;
        });
      }}
    />
  );
}

function ProductionBody({
  context: ctx,
  migration,
  config,
  linkErrors,
  supplyNotices,
  update,
  share,
  shareStatus,
  manualLink,
}: {
  context: ProductionContext;
  migration?: ProductionDrafts['lastContextChange'];
  config: ProductionConfig;
  linkErrors: string[];
  supplyNotices: string[];
  update: (next: ProductionConfig, reset?: boolean, explicitSearch?: string) => void;
  share: () => Promise<void>;
  shareStatus: string;
  manualLink: string;
}) {
  const location = useLocation();
  const navigationType = useNavigationType();
  const isNarrow = useMediaQuery('(max-width: 720px)');
  const [supplyExpanded, setSupplyExpanded] = useAutoExpandSupply(config.supply?.enabled === true, location.search, navigationType);
  const [noticeClear, setNoticeClear] = useState({ search: '', cleared: false });
  const noticeCleared = noticeClear.search === location.search && noticeClear.cleared;
  const relic = useRelicIncomeData(supplyExpanded || config.supply?.enabled === true);
  const result = calculateProduction(ctx, config, { relicData: relic.data, relicLoadError: relic.error });
  const supplyValidation = useMemo(
    () => (config.supply?.enabled ? validateProductionSupply(ctx, config, config.supply) : { errors: [], fieldErrors: {} }),
    [ctx, config],
  );
  const relicReadiness = relicSupplyReadiness(config.supply, relic, supplyValidation.errors.length === 0);
  const relicSurfaceState =
    relicReadiness.state === 'pending' || relicReadiness.state === 'loading' || relicReadiness.state === 'retrying' || relicReadiness.state === 'error'
      ? relicReadiness.state
      : undefined;
  const errors = useMemo(() => [...linkErrors, ...result.errors], [linkErrors, result.errors]);

  useEffect(() => {
    if (!linkErrors.length && !result.errors.length) saveProductionDraft(config);
  }, [config, linkErrors.length, result.errors.length]);

  const productionTargets = useMemo(
    () =>
      buildProductionTargets({
        ctx,
        current: 'legacy',
        search: location.search,
        productionConfig: config,
        drafts: { ...readProductionDrafts(), lastContextChange: migration },
      }),
    [ctx, config, location.search, migration],
  );
  const relicRetryHandlers = useRelicRetryFocus({ relic, expanded: supplyExpanded, search: location.search, summaryTitleId: 'production-summary-title' });
  const units = useMemo(() => productionUnits(ctx, config), [ctx, config]);
  const unitEntries = useMemo(() => units.map((u) => ({ u })), [units]);
  const rowStates = useMemo(
    () =>
      config.rows.map((row, index) => {
        const unit = ctx.core.unitById[row.unit];
        const buildings = unit ? productionBuildings(ctx, config, unit) : [];
        return {
          row,
          index,
          unit,
          buildings,
          unitInvalid: !units.some((u) => u.id === row.unit),
          buildingInvalid: !buildings.includes(row.building),
          countInvalid: !/^\d+$/.test(row.count) || +row.count > BUILDING_LIMIT,
        };
      }),
    [ctx, config, units],
  );
  const rowLines = useMemo(() => matchProductionLines(config, result, rowStates), [config, result, rowStates]);
  const applyUpdate = useProductionFieldReveal(config, rowStates, supplyValidation.fieldErrors, (next) => update(next));

  const stepHistory = useProductionStepHistory({
    ctx,
    config,
    locationSearch: location.search,
    locationKey: location.key,
    navigationType,
    linkErrors,
    relicData: relic.data,
    relicBlocked: Boolean(relicSurfaceState),
    onRestoreUndo: (prevConfig, prevSearch) => update(prevConfig, false, prevSearch),
    onExpandSupply: () => setSupplyExpanded(true),
  });

  const available = productionTechs(ctx, config),
    free = freeProductionTechs(ctx, config);
  const availableIdSet = useMemo(() => new Set(available.map((t) => t.id)), [available]);
  const invalidTechNames = useMemo(
    () => config.techs.filter((id) => !availableIdSet.has(id)).map((id) => ctx.core.techById[id]?.zh ?? `科技 ${id}`),
    [availableIdSet, config.techs, ctx.core.techById],
  );

  const fieldErrorTargets = useMemo<ProductionFieldJumpTarget[]>(() => {
    const list: ProductionFieldJumpTarget[] = [];
    if (civByEn(config.civ) === undefined) list.push({ id: 'production-civ', label: '修正文明' });
    if (![1, 2, 3, 4].includes(config.age)) list.push({ id: 'production-age', label: '修正时代' });
    for (const s of rowStates) {
      if (s.unitInvalid) list.push({ id: `production-unit-${s.index}`, label: `修正需求 ${s.index + 1} 单位` });
      if (s.buildingInvalid) list.push({ id: `production-building-${s.index}`, label: `修正需求 ${s.index + 1} 专用生产建筑` });
      if (s.countInvalid) list.push({ id: `production-count-${s.index}`, label: `修正需求 ${s.index + 1} 建筑数量` });
    }
    for (const [key, id, label] of SUPPLY_JUMP_LABELS) {
      if (supplyValidation.fieldErrors[key]) list.push({ id, label, inSupply: true });
    }
    if (invalidTechNames.length > 0) list.push({ id: 'production-techs-remove-invalid', label: '移除不可用科技' });
    return list;
  }, [config.age, config.civ, invalidTechNames.length, rowStates, supplyValidation.fieldErrors]);

  const summaryTitleEl = useElementById('production-summary-title');
  const summaryBelowViewport = useBelowViewport(summaryTitleEl, isNarrow);
  const ledgerVisible = errors.length === 0 && !relicSurfaceState ? result.supply : undefined;
  const hasDemandErrors = result.errors.some((e) => !supplyValidation.errors.includes(e));
  const dockNote =
    linkErrors.length > 0
      ? '请先修正链接错误，再复制方案。'
      : hasDemandErrors
        ? '请先修正生产需求中的错误，再复制方案。'
        : supplyValidation.errors.length > 0
          ? '请先修正多元供给设置中的错误，再复制方案。'
          : shareStatus;
  const selected = effectiveProductionTechs(ctx, config);
  const gtrSyncedOnly =
    config.civ === 'Hindustanis' && config.age >= 3 && config.supply?.enabled === true && config.supply.grandTrunkRoad === true && !selected.has(506);
  const techSelected = gtrSyncedOnly ? new Set([...selected, 506]) : selected;
  const syncedSupplyTechs = gtrSyncedOnly ? new Set([506]) : undefined;

  const actions = useProductionActions({
    ctx,
    config,
    locationSearch: location.search,
    gtrSyncedOnly,
    stepHistory,
    update,
    applyUpdate,
  });

  const related = [
    { to: '/market', label: '市场买卖预算' },
    ...civAgeRelatedItems('/eco-payoff', '经济科技收益：固定村民对比研究投入与增量', config.civ, config.age, errors.length === 0),
    { to: '/relic-income', label: '另查固定圣物收益' },
  ];
  const handleReturnEdit = () => stepHistory.focusReturnEdit(fieldErrorTargets);
  const dockActions: CalcDockAction[] = [
    ...(isNarrow && !summaryBelowViewport
      ? [{ label: errors.length > 0 ? '去修正' : '返回编辑', icon: (errors.length > 0 ? 'triangle-alert' : 'arrow-up') as CalcDockAction['icon'], onClick: handleReturnEdit }]
      : []),
    { label: '复制方案链接', icon: 'copy', primary: true, disabled: errors.length > 0, onClick: () => void share() },
  ];

  return (
    <section className="pane production-page" data-testid="production-page">
      <ToolPageHeader
        className="prod-head"
        title={PRODUCTION_MODE_LABELS.legacy}
        description="按专用生产建筑座数，估算每分钟资源用量和所需村民。"
        top={<ProductionCrumbs />}
        subnav={<ProductionModeNav targets={productionTargets} />}
        dock={<CalcDock note={dockNote} resultId="production-summary-title" actions={dockActions} />}
      />
      <ProductionTransferBanner />
      {manualLink && (
        <label className="production-manual">
          方案链接
          <input readOnly value={manualLink} onFocus={(e) => e.currentTarget.select()} />
        </label>
      )}
      {supplyNotices.length > 0 && !noticeCleared && (
        <SupplyUrlNotice
          notices={supplyNotices}
          onClear={() => {
            setNoticeClear({ search: location.search, cleared: true });
            update(config);
            requestAnimationFrame(() => document.getElementById('production-supply-toggle')?.focus());
          }}
        />
      )}
      <ProductionSettingsCard
        config={config}
        onContextChange={actions.normalizeContextUpdate}
        onDistanceChange={(part) => actions.applyGlobalUpdate({ ...config, ...part })}
      />
      {actions.activeContextNotice && (
        <p className="production-context-notice" role="status">
          {actions.activeContextNotice}
        </p>
      )}
      <ToolGrid className="production-workspace-grid">
        <div className="production-conditions">
          <ProductionDemandsSection
            ctx={ctx}
            config={config}
            rowStates={rowStates as ProductionRowState[]}
            rowKeys={stepHistory.rowKeys}
            rowLines={rowLines}
            unitEntries={unitEntries}
            buildingHints={actions.activeBuildingHints}
            onAddRow={actions.handleAddRow}
            onUnitChange={actions.handleUnitChange}
            onBuildingChange={actions.handleBuildingChange}
            onCountStep={actions.handleCountStep}
            onCountInput={actions.handleCountInput}
            onCountCommit={stepHistory.commitManualCount}
            onControlFocus={(idx, control) => stepHistory.recordFocusTarget(idx, control)}
            onDelete={actions.handleDeleteRow}
          />
          <ProductionSupplyPanel
            ctx={ctx}
            config={config}
            ledger={ledgerVisible}
            relic={relic}
            expanded={supplyExpanded}
            onExpandedChange={setSupplyExpanded}
            onSupply={actions.updateSupply}
            mode="legacy"
            relicRetryHandlers={relicRetryHandlers}
            extraSection={
              <ProductionCivSupplySection
                ctx={ctx}
                config={config}
                selected={selected}
                ledger={ledgerVisible}
                netLedgerUnknown={Boolean(relicSurfaceState)}
                onSupply={actions.updateSupply}
                onToggleCivTech={actions.toggleTechWithSupply}
                mode="legacy"
              />
            }
          />
          <ProductionTechs
            available={available}
            free={free}
            selected={techSelected}
            syncedSupplyTechs={syncedSupplyTechs}
            invalidTechNames={invalidTechNames}
            techNotice={actions.activeTechNotice}
            onSelectEco={(techs) =>
              actions.applyGlobalUpdate(
                normalizeProductionSupplyForContext(ctx, {
                  ...config,
                  techs,
                  ...(config.supply && techs.includes(506) ? { supply: stripSupplyGtr(config.supply) } : {}),
                }).config,
              )
            }
            onClear={() =>
              actions.applyGlobalUpdate(
                normalizeProductionSupplyForContext(ctx, {
                  ...config,
                  techs: [],
                  ...(config.supply ? { supply: stripSupplyGtr(config.supply) } : {}),
                }).config,
              )
            }
            onRemoveInvalid={() =>
              actions.applyGlobalUpdate(
                normalizeProductionSupplyForContext(ctx, { ...config, techs: config.techs.filter((id) => availableIdSet.has(id)) }).config,
              )
            }
            onToggle={actions.toggleTechWithSupply}
          />
        </div>
        <ProductionSummaryPanel
          config={config}
          result={result}
          errors={errors}
          fieldErrorTargets={fieldErrorTargets}
          relic={relic}
          relicReadiness={relicReadiness}
          relicSurfaceState={relicSurfaceState}
          relicRetryHandlers={relicRetryHandlers}
          stepDiff={stepHistory.stepDiff}
          stepAnnouncement={stepHistory.announcement}
          onUndoStep={stepHistory.undo}
          onJumpError={stepHistory.focusFieldTarget}
          onReturnEdit={handleReturnEdit}
          onClearInvalid={() =>
            actions.applyGlobalUpdate(
              normalizeProductionSupplyForContext(ctx, { ...config, techs: config.techs.filter((id) => availableIdSet.has(id)) }).config,
            )
          }
          onResetSupply={() => actions.updateSupply({ ...DEFAULT_PRODUCTION_SUPPLY, enabled: true })}
          onResetAll={() => actions.applyGlobalUpdate({ ...DEFAULT_PRODUCTION }, { reset: true })}
        />
      </ToolGrid>
      <ProductionFooter config={config} result={result} related={related} />
    </section>
  );
}
