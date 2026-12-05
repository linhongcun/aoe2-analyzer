import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate, useNavigationType } from 'react-router-dom';
import { Loading } from '../../shared/ui/widgets';
import { Icon } from '../../shared/ui/Icon';
import { CalcDock } from '../../shared/ui/CalcDock';
import { ToolPageHeader } from '../../shared/ui/ToolPageHeader';
import { ToolGrid } from '../../shared/ui/ToolShell';
import { civAgeRelatedItems } from '../../domain/civAgeHandoff';
import {
  BUILDING_LIMIT,
  DEFAULT_PRODUCTION,
  DEFAULT_PRODUCTION_COUNT,
  PRODUCTION_LIMIT,
  calculateProduction,
  decodeProduction,
  effectiveProductionTechs,
  encodeProduction,
  freeProductionTechs,
  productionBuildings,
  productionTechs,
  productionUnits,
  toggleProductionTech,
  type ProductionConfig,
  type ProductionContext,
  type ProductionRow,
} from '../../domain/production';
import { useShareLink } from '../../shared/ui/useShareLink';
import { productionMode, PRODUCTION_MODE_LABELS, selectedProductionMode } from '../../domain/productionMode';
import { decodeTrainCompare } from './trainCompareCodec';
import { ProductionCompareError } from './ProductionCompareError';
import { ProductionCrumbs, ProductionModeNav } from './ProductionModeNav';
import { ProductionTechs } from './ProductionTechs';
import { ProductionTrainCompare } from './ProductionTrainCompare';
import { ProductionFooter, ProductionRowCard, ProductionSettingsCard, type ProductionRowState } from './ProductionRowCard';
import { ProductionSupplyLedger } from './ProductionSupplyLedger';
import { ProductionCivSupplySection } from './ProductionCivSupplySection';
import { ProductionSupplyPanel, SupplyUrlNotice, useAutoExpandSupply } from './ProductionSupplyPanel';
import { useRelicIncomeData } from './useRelicIncomeData';
import { TrainTotal, TrainTotalLinkError } from './TrainTotal';
import { useProductionContext } from './useProductionContext';
import {
  resetProductionDraft,
  markLegacyProductionEdit,
  readProductionDrafts,
  saveProductionDraft,
  syncProductionControlledArrival,
  type ProductionDrafts,
} from './productionDrafts';
import { buildProductionTargets } from './productionTargets';
import { useProductionMigration } from './useProductionMigration';
import { ProductionTransferBanner } from '../../shared/ui/ProductionTransferBanner';
import { ProductionWarningText } from '../../shared/ui/ProductionWarningText';
import { formatProductionNumber as num, ProductionResources } from './ProductionResources';
import { isCivSupplyTech } from '../../domain/productionCivSupply';
import { pruneCivSupplyForContext } from '../../domain/productionCivSupplyCodec';
import { normalizeProductionSupplyForContext } from '../../domain/productionSupplyCodec';
import { validateProductionSupply } from '../../domain/productionSupply';
import { DEFAULT_PRODUCTION_SUPPLY } from '../../domain/productionSupplyTypes';
import { useProductionFieldReveal } from './useProductionFieldReveal';
import './production.css';
import './productionSupply.css';
import './trainCompare.css';

export { ProductionModeNav };
const ArmyCost = lazy(() => import('./ArmyCost'));
const ArmySupply = lazy(() => import('./ArmySupply'));
export default function Production() {
  const location = useLocation();
  const migration = useProductionMigration();
  const mode = useMemo(() => productionMode(location.search), [location.search]);
  const decoded = useMemo(() => (mode.kind === 'compare' ? decodeTrainCompare(location.search) : null), [mode, location.search]);
  const { context, error } = useProductionContext();
  const errors = mode.kind === 'error' ? mode.errors : (decoded?.errors ?? []);
  const title = PRODUCTION_MODE_LABELS[selectedProductionMode(mode)];
  return mode.kind === 'army' ? (
    <Suspense fallback={<Loading />}>
      <ArmyCost context={context} loadingError={error} />
    </Suspense>
  ) : mode.kind === 'supply' ? (
    <Suspense fallback={<Loading />}>
      <ArmySupply context={context} loadingError={error} />
    </Suspense>
  ) : mode.kind === 'error' && mode.subject === 'total' ? (
    <TrainTotalLinkError key={location.search} errors={errors} />
  ) : errors.length ? (
    <ProductionCompareError key={location.search} errors={errors} />
  ) : error ? (
    <section className="pane train-compare-page">
      <ToolPageHeader kicker="PRODUCTION & COST" title={title} top={<ProductionCrumbs />} subnav={<ProductionModeNav />} />
      <p role="alert">生产资料加载失败，请刷新页面重试。</p>
      <button className="btn" type="button" onClick={() => window.location.reload()}>
        刷新重试
      </button>
    </section>
  ) : !context ? (
    <section className="pane train-compare-page">
      <ToolPageHeader kicker="PRODUCTION & COST" title={title} top={<ProductionCrumbs />} subnav={<ProductionModeNav />} />
      <Loading />
      <p className="note" role="status">
        正在加载文明、单位与生产资料。
      </p>
    </section>
  ) : mode.kind === 'legacy' ? (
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
        : {
            ...decoded.config,
            rows: decoded.config.rows.map((r, i) => (Object.hasOwn(activeDrafts, i) ? { ...r, count: activeDrafts[i]! } : r)),
          },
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
  useEffect(() => {
    if (!decoded.errors.length) saveProductionDraft(config);
  }, [config, decoded.errors.length]);
  const update = (next: ProductionConfig, reset = false) => {
    const nextDrafts: Record<number, string> = {};
    const urlConfig: ProductionConfig = {
      ...next,
      rows: next.rows.map((r, i) => {
        if (/[,:]/.test(r.count)) {
          nextDrafts[i] = r.count;
          return { ...r, count: '' };
        }
        return r;
      }),
    };
    const nextSearch = '?' + encodeProduction(urlConfig);
    if (reset) resetProductionDraft(config);
    else markLegacyProductionEdit(nextSearch, config, next);
    setRawCounts({ search: nextSearch, drafts: nextDrafts });
    if (nextSearch !== location.search) {
      navigate({ pathname: '/production', search: nextSearch }, { replace: true, state: location.state });
    } else {
      syncProductionControlledArrival(nextSearch);
    }
    resetShare();
  };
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
          const url = new URL(window.location.href);
          url.hash = '/production?' + encodeProduction(config);
          return url.href;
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
  update: (next: ProductionConfig, reset?: boolean) => void;
  share: () => Promise<void>;
  shareStatus: string;
  manualLink: string;
}) {
  const location = useLocation();
  const navigationType = useNavigationType();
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
  const [supplyExpanded, setSupplyExpanded] = useAutoExpandSupply(config.supply?.enabled === true, location.search, navigationType);
  const [noticeClear, setNoticeClear] = useState({ search: '', cleared: false });
  const noticeCleared = noticeClear.search === location.search && noticeClear.cleared;
  const relic = useRelicIncomeData(supplyExpanded || config.supply?.enabled === true);
  const result = calculateProduction(ctx, config, { relicData: relic.data, relicLoadError: relic.error });
  const supplyValidation = useMemo(
    () => (config.supply?.enabled ? validateProductionSupply(ctx, config, config.supply) : { errors: [], fieldErrors: {} }),
    [ctx, config],
  );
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
  const applyUpdate = useProductionFieldReveal(config, rowStates, supplyValidation.fieldErrors, update);
  const available = productionTechs(ctx, config),
    free = freeProductionTechs(ctx, config);
  const errors = [...linkErrors, ...result.errors];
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
  const stripSupplyGtr = (supply: ProductionConfig['supply'] | undefined): ProductionConfig['supply'] | undefined => {
    if (!supply || supply.grandTrunkRoad === undefined) return supply;
    const next = { ...supply };
    delete next.grandTrunkRoad;
    return next;
  };
  const editRow = (index: number, fields: Partial<ProductionRow>, forceKey?: string) =>
    applyUpdate({ ...config, rows: config.rows.map((r, i) => (i === index ? { ...r, ...fields } : r)) }, forceKey);
  const updateSupply = (supply: ProductionConfig['supply'] | undefined) => {
    const next: ProductionConfig = { ...config };
    if (supply?.enabled) next.supply = supply;
    else delete next.supply;
    applyUpdate(next);
  };
  const normalizeContextUpdate = (part: Partial<ProductionConfig>) => {
    const merged = { ...config, ...part };
    applyUpdate(normalizeProductionSupplyForContext(ctx, merged).config);
  };
  const toggleTechWithSupply = (id: number) => {
    if (id === 506 && gtrSyncedOnly) {
      updateSupply(stripSupplyGtr(config.supply));
      return;
    }
    const nextTechs = toggleProductionTech(ctx, config, id);
    const turnedOnCiv = isCivSupplyTech(id, config.civ) && nextTechs.includes(id);
    const baseSupply = turnedOnCiv ? { ...(config.supply ?? DEFAULT_PRODUCTION_SUPPLY), enabled: true } : config.supply;
    const cleanedSupply = id === 506 ? stripSupplyGtr(baseSupply) : baseSupply;
    const pruned = pruneCivSupplyForContext(config.civ, config.age, nextTechs, cleanedSupply).supply;
    const next: ProductionConfig = { ...config, techs: nextTechs };
    if (pruned?.enabled) next.supply = pruned;
    else delete next.supply;
    applyUpdate(next);
  };
  const related = [
    { to: '/market', label: '市场买卖预算' },
    ...civAgeRelatedItems('/eco-payoff', '经济科技收益：固定村民对比研究投入与增量', config.civ, config.age, errors.length === 0),
    { to: '/relic-income', label: '另查固定圣物收益' },
  ];
  return (
    <section className="pane production-page" data-testid="production-page">
      <ToolPageHeader
        kicker="PRODUCTION & COST"
        title={PRODUCTION_MODE_LABELS.legacy}
        description="按专用生产建筑座数，估算每分钟资源用量和所需村民。"
        top={<ProductionCrumbs />}
        subnav={<ProductionModeNav targets={productionTargets} />}
        dock={
          <CalcDock
            note={dockNote}
            resultId="production-summary-title"
            actions={[{ label: '复制方案链接', icon: 'copy', primary: true, disabled: errors.length > 0, onClick: () => void share() }]}
          />
        }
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
      <ToolGrid>
        <div className="production-conditions">
          <ProductionSettingsCard config={config} onContextChange={normalizeContextUpdate} onDistanceChange={(part) => update({ ...config, ...part })} />
          <section className="production-demands" aria-labelledby="production-demands-title">
            <div className="production-section-title">
              <h2 id="production-demands-title">生产需求</h2>
              <button
                type="button"
                className="btn"
                disabled={config.rows.length >= PRODUCTION_LIMIT}
                onClick={() => update({ ...config, rows: [...config.rows, { unit: 83, building: 109, count: DEFAULT_PRODUCTION_COUNT }] })}
              >
                <Icon name="plus" />
                添加需求
              </button>
            </div>
            <p className="note">
              最多 {PRODUCTION_LIMIT} 条，每条建筑数量上限 {BUILDING_LIMIT}；填 0 可暂停。单位列表随文明、时代和解锁科技变化。
            </p>
            {rowStates.map((state) => {
              const line = result.lines.find((l) => l.unit.id === state.row.unit && l.building === state.row.building && l.count === +state.row.count);
              return (
                <ProductionRowCard
                  key={state.index}
                  ctx={ctx}
                  config={config}
                  state={state as ProductionRowState}
                  line={line}
                  unitEntries={unitEntries}
                  onEdit={editRow}
                  onDelete={(index) => update({ ...config, rows: config.rows.filter((_, i) => i !== index) })}
                />
              );
            })}
          </section>
          <ProductionSupplyPanel
            ctx={ctx}
            config={config}
            ledger={errors.length === 0 ? result.supply : undefined}
            relic={relic}
            expanded={supplyExpanded}
            onExpandedChange={setSupplyExpanded}
            onSupply={updateSupply}
            mode="legacy"
            extraSection={
              <ProductionCivSupplySection
                ctx={ctx}
                config={config}
                selected={selected}
                ledger={errors.length === 0 ? result.supply : undefined}
                onSupply={updateSupply}
                onToggleCivTech={(id) => toggleTechWithSupply(id)}
                mode="legacy"
              />
            }
          />
          <ProductionTechs
            available={available}
            free={free}
            selected={techSelected}
            syncedSupplyTechs={syncedSupplyTechs}
            onSelectEco={(techs) =>
              normalizeContextUpdate({
                techs,
                ...(config.supply && techs.includes(506) ? { supply: stripSupplyGtr(config.supply) } : {}),
              })
            }
            onClear={() => normalizeContextUpdate({ techs: [], ...(config.supply ? { supply: stripSupplyGtr(config.supply) } : {}) })}
            onToggle={toggleTechWithSupply}
          />
        </div>
        <section
          className={`production-summary is-sticky${errors.length > 0 ? ' is-error' : result.warnings.length > 0 ? ' is-warn' : ''}`}
          aria-labelledby="production-summary-title"
        >
          <div className="production-section-title">
            <h2 id="production-summary-title" className="calc-dock-target" tabIndex={-1}>
              村民配置摘要
            </h2>
            {!errors.length && (
              <strong data-testid="production-total" className="production-number">
                合计 {num(result.total)} 人
              </strong>
            )}
          </div>
          {errors.length > 0 ? (
            <div className="production-errors" role="alert">
              <p>当前方案无法计算，请先修正以下项目：</p>
              <ul>
                {errors.map((e, i) => (
                  <li key={i}>{e}</li>
                ))}
              </ul>
              <div className="production-actions">
                <button
                  type="button"
                  className="btn"
                  onClick={() =>
                    update(
                      normalizeProductionSupplyForContext(ctx, { ...config, techs: config.techs.filter((id) => available.some((t) => t.id === id)) }).config,
                    )
                  }
                >
                  清除无效链接与不可用科技
                </button>
                {config.supply?.enabled && (
                  <button type="button" className="btn" onClick={() => updateSupply({ ...DEFAULT_PRODUCTION_SUPPLY, enabled: true })}>
                    恢复供给默认值
                  </button>
                )}
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    update({ ...DEFAULT_PRODUCTION }, true);
                  }}
                >
                  重置方案
                </button>
              </div>
            </div>
          ) : !config.rows.length ? (
            <p className="note" data-testid="production-empty">
              添加生产需求后查看配置。
            </p>
          ) : result.supply && config.supply ? (
            <ProductionSupplyLedger result={result.supply} supply={config.supply} />
          ) : (
            <ProductionResources resources={result.resources} />
          )}
          <p className="note">先合计每种资源的开销，再分别向上取整。每行建筑专用于该单位，不模拟同一建筑混排。</p>
          {result.warnings.length > 0 && (
            <ul className="production-warnings">
              {result.warnings.map((w) => (
                <li key={w}>
                  <ProductionWarningText text={w} />
                </li>
              ))}
            </ul>
          )}
        </section>
      </ToolGrid>
      <ProductionFooter config={config} result={result} related={related} />
    </section>
  );
}
