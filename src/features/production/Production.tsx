import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useLocation, useNavigate, useNavigationType } from 'react-router-dom';
import { Loading } from '../../shared/ui/widgets';
import { Icon } from '../../shared/ui/Icon';
import { CostView } from '../../shared/ui/art';
import { CalcDock } from '../../shared/ui/CalcDock';
import { CivPicker } from '../../shared/ui/CivPicker';
import { ToolPageHeader } from '../../shared/ui/ToolPageHeader';
import { ToolFooter, ToolGrid } from '../../shared/ui/ToolShell';
import { UnitPicker } from '../../shared/ui/UnitPicker';
import { civAgeRelatedItems } from '../../domain/civAgeHandoff';
import { AGE_ZH, RES_ZH } from '../../domain/ratings';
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
  mapucheSettlementFooterSummary,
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
import { AppliedText } from './AppliedText';
import { ProductionCrumbs, ProductionModeNav } from './ProductionModeNav';
import { ProductionTechs } from './ProductionTechs';
import { ProductionTrainCompare } from './ProductionTrainCompare';
import { QtyStepper } from './QtyStepper';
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
import { captureVisibleFieldIds, revealVisibleFieldErrors, type FieldErrorTarget } from './revealFieldError';
import './production.css';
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
  const decoded = useMemo(() => decodeProduction(location.search), [location.search]);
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

function FieldError({ id, children }: { id: string; children: ReactNode }) {
  return (
    <p className="production-field-error" id={id}>
      <Icon name="triangle-alert" />
      <span>{children}</span>
    </p>
  );
}

function ProductionBody({
  context: ctx,
  migration,
  config,
  linkErrors,
  update,
  share,
  shareStatus,
  manualLink,
}: {
  context: ProductionContext;
  migration?: ProductionDrafts['lastContextChange'];
  config: ProductionConfig;
  linkErrors: string[];
  update: (next: ProductionConfig, reset?: boolean) => void;
  share: () => Promise<void>;
  shareStatus: string;
  manualLink: string;
}) {
  const location = useLocation();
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
  const result = calculateProduction(ctx, config);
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
  const prevInvalidRef = useRef<Set<string> | null>(null);
  const pendingInteractionRef = useRef<{ visibleBefore: Set<string>; forceKey?: string } | null>(null);
  const applyUpdate = (next: ProductionConfig, forceKey?: string) => {
    const fieldIds = config.rows.flatMap((_, i) => [`production-unit-${i}`, `production-building-${i}`, `production-count-${i}`]);
    pendingInteractionRef.current = { visibleBefore: captureVisibleFieldIds(fieldIds), forceKey };
    update(next);
  };
  useLayoutEffect(() => {
    const currentTargets: FieldErrorTarget[] = [];
    for (const s of rowStates) {
      if (s.unitInvalid) currentTargets.push({ key: `unit:${s.index}`, fieldId: `production-unit-${s.index}`, errorId: `production-unit-error-${s.index}` });
      if (s.buildingInvalid)
        currentTargets.push({ key: `building:${s.index}`, fieldId: `production-building-${s.index}`, errorId: `production-building-error-${s.index}` });
      if (s.countInvalid)
        currentTargets.push({ key: `count:${s.index}`, fieldId: `production-count-${s.index}`, errorId: `production-count-error-${s.index}` });
    }
    const prev = prevInvalidRef.current;
    const interaction = pendingInteractionRef.current;
    pendingInteractionRef.current = null;
    prevInvalidRef.current = new Set(currentTargets.map((t) => t.key));
    if (!prev || !interaction) return;
    revealVisibleFieldErrors(
      currentTargets.filter((t) => !prev.has(t.key) || interaction.forceKey === t.key),
      interaction.visibleBefore,
    );
  }, [config, rowStates]);
  useLayoutEffect(() => {
    pendingInteractionRef.current = null;
  });
  const available = productionTechs(ctx, config),
    free = freeProductionTechs(ctx, config);
  const errors = [...linkErrors, ...result.errors];
  const dockNote = linkErrors.length > 0 ? '请先修正链接错误，再复制方案。' : result.errors.length > 0 ? '请先修正生产需求中的错误，再复制方案。' : shareStatus;
  const selected = effectiveProductionTechs(ctx, config);
  const editRow = (index: number, fields: Partial<ProductionRow>, forceKey?: string) =>
    applyUpdate({ ...config, rows: config.rows.map((r, i) => (i === index ? { ...r, ...fields } : r)) }, forceKey);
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
      <ToolGrid>
        <div className="production-conditions">
          <div className="production-settings">
            <div className="production-field">
              <label htmlFor="production-civ">文明</label>
              <CivPicker id="production-civ" label="生产文明" value={config.civ} onChange={(civ) => applyUpdate({ ...config, civ })} />
            </div>
            <label>
              时代
              <select aria-label="生产时代" value={config.age} onChange={(e) => applyUpdate({ ...config, age: Number(e.target.value) })}>
                {[1, 2, 3, 4].map((a) => (
                  <option key={a} value={a}>
                    {AGE_ZH[a]}
                  </option>
                ))}
              </select>
            </label>
            <label>
              木金石单程距离
              <select aria-label="木金石单程距离" value={config.walk} onChange={(e) => update({ ...config, walk: Number(e.target.value) })}>
                {[0, 1, 2, 3, 4, 5, 7, 10].map((d) => (
                  <option key={d} value={d}>
                    {d} 格
                  </option>
                ))}
              </select>
            </label>
            <label>
              农田单程距离
              <select aria-label="农田单程距离" value={config.farm} onChange={(e) => update({ ...config, farm: Number(e.target.value) })}>
                {[0, 0.5, 1, 2, 3, 5, 10].map((d) => (
                  <option key={d} value={d}>
                    {d} 格
                  </option>
                ))}
              </select>
            </label>
          </div>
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
            {rowStates.map(({ row, index, unit, buildings, unitInvalid, buildingInvalid, countInvalid }) => {
              const line = result.lines.find((l) => l.unit.id === row.unit && l.building === row.building && l.count === +row.count);
              return (
                <article className="production-row" key={index} data-testid="production-row">
                  <div className="production-section-title">
                    <h3>需求 {index + 1}</h3>
                    <button
                      type="button"
                      className="btn production-delete"
                      aria-label={`删除需求 ${index + 1}`}
                      onClick={() => update({ ...config, rows: config.rows.filter((_, i) => i !== index) })}
                    >
                      <Icon name="x" />
                      删除
                    </button>
                  </div>
                  <div className="production-field">
                    <label htmlFor={`production-unit-${index}`}>单位</label>
                    <UnitPicker
                      id={`production-unit-${index}`}
                      label={`需求 ${index + 1} 单位`}
                      value={unit}
                      rawValue={row.unit}
                      civ={config.civ}
                      allowUnavailable={false}
                      list={unitEntries}
                      invalid={unitInvalid}
                      describedBy={unitInvalid ? `production-unit-error-${index}` : undefined}
                      unavailableText={unitInvalid ? `当前不可用：${unit?.zh ?? row.unit}` : undefined}
                      onChange={(u) => {
                        if (u.id === row.unit) return;
                        editRow(index, { unit: u.id, building: productionBuildings(ctx, config, u)[0]! });
                      }}
                    />
                    {unitInvalid && <FieldError id={`production-unit-error-${index}`}>单位在当前文明、时代和科技方案下不可用，请重新选择。</FieldError>}
                  </div>
                  <div className="production-row-controls">
                    <div className="production-field">
                      <label htmlFor={`production-building-${index}`}>专用生产建筑</label>
                      <select
                        id={`production-building-${index}`}
                        aria-label={`需求 ${index + 1} 建筑`}
                        aria-invalid={buildingInvalid || undefined}
                        aria-describedby={buildingInvalid ? `production-building-error-${index}` : undefined}
                        value={row.building}
                        onChange={(e) => editRow(index, { building: Number(e.target.value) })}
                      >
                        {buildingInvalid && <option value={row.building}>当前不可用：{ctx.core.buildingById[row.building]?.zh ?? row.building}</option>}
                        {buildings.map((id) => (
                          <option key={id} value={id}>
                            {ctx.core.buildingById[id]?.zh}
                          </option>
                        ))}
                      </select>
                      {buildingInvalid && (
                        <FieldError id={`production-building-error-${index}`}>生产建筑在当前单位、文明、时代和科技方案下不可用，请重新选择。</FieldError>
                      )}
                    </div>
                    <div className="production-field">
                      <label htmlFor={`production-count-${index}`}>建筑数量</label>
                      <QtyStepper
                        id={`production-count-${index}`}
                        value={row.count}
                        bounds={{ min: 0, max: BUILDING_LIMIT }}
                        inputLabel={`需求 ${index + 1} 建筑数量`}
                        decrementLabel={`需求 ${index + 1} 建筑数减 1`}
                        incrementLabel={`需求 ${index + 1} 建筑数加 1`}
                        invalid={countInvalid}
                        describedBy={countInvalid ? `production-count-error-${index}` : undefined}
                        onChange={(count) => editRow(index, { count }, !/^\d+$/.test(count) || +count > BUILDING_LIMIT ? `count:${index}` : undefined)}
                      />
                      {countInvalid && (
                        <FieldError id={`production-count-error-${index}`}>
                          建筑数量须为 <span className="num nw">0–{BUILDING_LIMIT}</span> 的整数。
                        </FieldError>
                      )}
                    </div>
                  </div>
                  {line && (
                    <div className="production-line-result">
                      <div>
                        <span>{line.trainCount > 1 ? '每对造价' : '单个造价'}</span>
                        <CostView c={line.cost} />
                      </div>
                      <div>
                        <span>实际训练</span>
                        <b className="production-number">
                          {num(line.seconds)} 秒 / {line.trainCount > 1 ? '对' : '个'}
                        </b>
                      </div>
                      <div>
                        <span>产量</span>
                        <b className="production-number">{num(line.perMinute)} 个 / 分钟</b>
                      </div>
                      {line.count === 0 && <span className="note">已暂停</span>}
                      {line.applied.length > 0 && (
                        <small>
                          已计入：
                          <AppliedText items={line.applied} />
                        </small>
                      )}
                      {line.rowWarnings.map((note) => (
                        <small key={note} className="production-line-warn">
                          {note}
                        </small>
                      ))}
                      <small>
                        {line.trainCount > 1 && (
                          <>
                            每次训练 <span className="num nw">{line.trainCount} 只</span>，合{' '}
                            <span className="num nw">{num(line.batchesPerMinute)} 对 / 分钟</span>；
                          </>
                        )}
                        {result.resources
                          .filter((r) => line.spend[r.key] > 0)
                          .map((r) => `${RES_ZH[r.key]} ${num(line.spend[r.key])}/分钟`)
                          .join('；') || '当前没有资源开销'}
                      </small>
                    </div>
                  )}
                </article>
              );
            })}
          </section>
          <ProductionTechs
            available={available}
            free={free}
            selected={selected}
            onSelectEco={(techs) => applyUpdate({ ...config, techs })}
            onClear={() => applyUpdate({ ...config, techs: [] })}
            onToggle={(id) => applyUpdate({ ...config, techs: toggleProductionTech(ctx, config, id) })}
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
                  onClick={() => update({ ...config, techs: config.techs.filter((id) => available.some((t) => t.id === id)) })}
                >
                  清除无效链接与不可用科技
                </button>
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
      <ToolFooter related={{ links: related }}>
        {(() => {
          const settlementSummary = config.civ === 'Mapuche' ? mapucheSettlementFooterSummary() : null;
          if (!settlementSummary) return null;
          return (
            <p data-testid="production-mapuche-settlement-note">
              马普切在聚落训练掷矛手系、长矛兵系时，训练时间按时代倍率计算：封建时代 <span className="num nw">×{num(settlementSummary.feudal)}</span>
              ，城堡时代累计 <span className="num nw">×{num(settlementSummary.castle)}</span>，帝王时代累计
              {settlementSummary.imperialApproxOne ? (
                <span className="num nw">约 ×{num(settlementSummary.imperial)}</span>
              ) : (
                <>
                  {' '}
                  <span className="num nw">×{num(settlementSummary.imperial)}</span>
                </>
              )}
              ；征招不作用于聚落。兵营、靶场不受这些倍率影响。
            </p>
          );
        })()}
        <p>
          <strong>计算口径与未计入项。</strong>
          每条产量等于建筑数乘每分钟秒数，再除以实际训练时间。实际时间按单位训练倍率和建筑工作效率计算；同资源先合计，再除以每村民的有效分钟采集量。
        </p>
        <p>
          采集包含所选往返距离、携带量和移速，不模拟碰撞、农田布局或整趟交付。农田距离为 0
          时，模型不体现推车移速和携带量对农田的实际收益，不能据此认定推车科技无用。
        </p>
        <p>
          仅估算持续训练：不含农田补种、住房扩建、建筑建设和研究投入；不计资源耗尽、自动赠送单位及额外资源产出。按所选单位形态已解锁计算。数据：DE Update{' '}
          {__DATA_SOURCES__.patch.build}。
        </p>
        {result.applied.length > 0 && <p>已计入采集加成：{result.applied.join('；')}</p>}
        {result.warnings.length === 0 && <p>当前方案没有额外的已知未支持机制。仍受上述训练与采集模型限制。</p>}
      </ToolFooter>
    </section>
  );
}
