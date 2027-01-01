import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useNavigationType } from 'react-router-dom';
import { civByEn } from '../../data';
import { armySupplyResearch, projectArmySupply, type ArmySupplyRow, type ArmySupplySettings } from '../../domain/armySupply';
import { BUILDING_LIMIT, calculateProduction, type ProductionContext } from '../../domain/production';
import { PRODUCTION_MODE_LABELS } from '../../domain/productionMode';
import { validateProductionSupply } from '../../domain/productionSupply';
import { DEFAULT_PRODUCTION_SUPPLY } from '../../domain/productionSupplyTypes';
import { AGE_ZH } from '../../domain/ratings';
import { useRelicIncomeData } from '../../shared/hooks/useRelicIncomeData';
import { CalcDock } from '../../shared/ui/CalcDock';
import { ProductionWarningText } from '../../shared/ui/ProductionWarningText';
import { ToolPageHeader } from '../../shared/ui/ToolPageHeader';
import { hashShareUrl, ManualShareLink, ToolFooter, ToolGrid } from '../../shared/ui/ToolShell';
import { useShareLink } from '../../shared/ui/useShareLink';
import { decodeArmyCost } from './armyCostCodec';
import { decodeArmySupply, encodeArmySupply, SUPPLY_FARM_DISTANCES, SUPPLY_WALK_DISTANCES } from './armySupplyCodec';
import {
  deriveArmySupplyResultBlockers,
  renderCountText,
  ResearchScope,
  SupplyRow,
  type SupplyProjection,
} from './ArmySupplySections';
import { ProductionCivSupplySection } from './ProductionCivSupplySection';
import { ProductionCrumbs, ProductionLoadPane, ProductionModeNav, resolveArmySupplyReturnTarget } from './ProductionModeNav';
import { ProductionRelicPendingCard, RelicLiveAnnouncement, SUPPLY_PENDING_BADGE } from './ProductionRelicStatus';
import { formatProductionNumber as num, ProductionResources } from './ProductionResources';
import { cloneProductionConfig, computeProductionStepDiff, formatSignedDelta, type ProductionStepRecord } from './productionStepDiff';
import { ProductionStepDiffCard } from './ProductionStepDiffCard';
import { relicSupplyReadiness, relicSurfaceStateOf } from './productionSupplyCopy';
import { ProductionSupplyLedger } from './ProductionSupplyLedger';
import { ProductionSupplyPanel, SupplyDistanceFields, SupplyUrlNotice, useAutoExpandSupply } from './ProductionSupplyPanel';
import { useArmySupplyCivSync } from './useArmySupplyCivSync';
import { useRelicRetryFocus } from './useRelicRetryFocus';
import './production-workspace.css';
import './productionSupply.css';
import './armySupply.css';

interface SupplyPendingEdit {
  sourceRowIndex: number;
  configRowIndex: number;
  prevSearch: string;
  prevSettings: ArmySupplySettings;
  prevConfig: NonNullable<SupplyProjection['config']>;
  prevCount: string;
}

function computeSupplyStepDiff(
  ctx: ProductionContext,
  record: ProductionStepRecord,
  sourceRowIndex: number,
  currentConfig: NonNullable<SupplyProjection['config']>,
  relicData: Parameters<typeof computeProductionStepDiff>[3],
  relicBlocksLedger: boolean,
) {
  const diff = computeProductionStepDiff(ctx, record, currentConfig, relicData, relicBlocksLedger);
  if (!diff) return null;
  const rowLabel = `第 ${sourceRowIndex + 1} 行`;
  const deltaText = formatSignedDelta(diff.totalDelta);
  return { ...diff, rowLabel, announcement: `${rowLabel}已调整，配置 ${num(diff.afterTotal)} 人，变化 ${deltaText} 人。` };
}

const cloneSupplySettings = (s: ArmySupplySettings): ArmySupplySettings => ({
  ...s,
  planned: [...s.planned],
  rows: s.rows.map((r) => ({ ...r })),
  ...(s.supply ? { supply: { ...s.supply, fishTechs: [...s.supply.fishTechs] } } : {}),
});

export default function ArmySupply({ context, loadingError }: { context: ProductionContext | null; loadingError: boolean }) {
  const { search } = useLocation();
  const decoded = useMemo(() => decodeArmySupply(search), [search]);
  if (decoded.kind === 'valid' && context) return <SupplyPlanner context={context} sourceQuery={decoded.sourceQuery} settings={decoded.settings} />;
  const returnTarget = resolveArmySupplyReturnTarget(search);
  const backLink = returnTarget.hasVerifiedSource ? (
    <Link className="community-tool-entry" to={returnTarget.to} state={returnTarget.state}>返回原阵容账本</Link>
  ) : null;
  if (decoded.kind === 'empty') {
    return (
      <section className="pane production-page army-supply" data-testid="army-supply-page">
        <ToolPageHeader className="prod-head" title={PRODUCTION_MODE_LABELS.legacy} top={<ProductionCrumbs />} subnav={<ProductionModeNav />} />
        <div className="supply-empty-card ds-surface" data-testid="army-supply-empty">
          <h2>先从阵容账本带入兵种</h2>
          <p>在「阵容新增费用」选好兵种，再点「用这些兵种规划持续生产」，就能查看阵容补给。</p>
          <div className="supply-empty-actions">
            <Link className="btn btn-primary" to="/production?mode=army-cost">去阵容新增费用建账</Link>
            <Link className="btn btn-secondary" to="/production">去持续生产直接配建筑</Link>
            <Link className="btn btn-secondary" to="/formations">去阵容推荐选文明方案</Link>
          </div>
        </div>
      </section>
    );
  }
  if (decoded.kind === 'invalid') {
    return (
      <section className="pane production-page army-supply" data-testid="army-supply-page">
        <ToolPageHeader className="prod-head" title={PRODUCTION_MODE_LABELS.legacy} top={<ProductionCrumbs />} subnav={<ProductionModeNav />} />
        {backLink}
        <p role="alert">{decoded.reason}</p>
        {!backLink && (
          <div className="supply-invalid-actions">
            <Link className="btn btn-secondary" to="/production?mode=army-cost">去阵容新增费用新建账本</Link>
          </div>
        )}
      </section>
    );
  }
  return (
    <ProductionLoadPane
      className="pane production-page" testId="army-supply-page" title={PRODUCTION_MODE_LABELS.legacy}
      error={loadingError} errorText="生产资料加载失败。原账本和供给设置已保留。" loadingText="正在加载持续生产资料。" beforeBody={backLink}
    />
  );
}

function SupplyPlanner({ context, sourceQuery, settings }: { context: ProductionContext; sourceQuery: string; settings: ArmySupplySettings }) {
  const location = useLocation(), navigate = useNavigate(), navigationType = useNavigationType();
  const source = useMemo(() => decodeArmyCost(sourceQuery).config!, [sourceQuery]);
  const research = useMemo(() => armySupplyResearch(context, source), [context, source]);
  const [noticeClear, setNoticeClear] = useState({ search: '', cleared: false });
  const noticeCleared = noticeClear.search === location.search && noticeClear.cleared;

  const controlledSearchRef = useRef<string | null>(null);
  const prevNavRef = useRef({ key: location.key, search: location.search });
  const pendingEditRef = useRef<SupplyPendingEdit | null>(null);
  const [isTypingCount, setIsTypingCount] = useState(false);
  const [stepUndo, setStepUndo] = useState<{ record: ProductionStepRecord; sourceRowIndex: number; prevSettings: ArmySupplySettings } | null>(null);
  const [stepAnnouncement, setStepAnnouncement] = useState('');

  useEffect(() => {
    if (prevNavRef.current.key === location.key && prevNavRef.current.search === location.search) return;
    prevNavRef.current = { key: location.key, search: location.search };
    const isControlled = navigationType === 'REPLACE' && controlledSearchRef.current === location.search;
    controlledSearchRef.current = null;
    if (!isControlled) { pendingEditRef.current = null; setIsTypingCount(false); setStepUndo(null); }
  }, [location.key, location.search, navigationType]);

  const navigateSupply = useCallback((next: ArmySupplySettings, keepStep = false, explicitSearch?: string) => {
    const nextSearch = explicitSearch ?? '?' + encodeArmySupply(source, next);
    if (keepStep) controlledSearchRef.current = nextSearch;
    else { pendingEditRef.current = null; setIsTypingCount(false); setStepUndo(null); }
    navigate({ pathname: '/production', search: nextSearch }, { replace: true });
  }, [navigate, source]);

  const { supplyContext, supplyNotices, normalizedSettings, syncedSet, updateSupply, editResearch } = useArmySupplyCivSync({
    context, source, settings, research, onUpdate: (next) => navigateSupply(next, false),
  });
  const [supplyExpanded, setSupplyExpanded] = useAutoExpandSupply(normalizedSettings.supply?.enabled === true, location.search, navigationType);
  const relic = useRelicIncomeData(supplyExpanded || normalizedSettings.supply?.enabled === true);
  const projected = projectArmySupply(context, source, normalizedSettings, research);
  const heroError = projected.heroError;
  const allHeroExempt = projected.allHeroExempt;
  const result = projected.config && !heroError && !allHeroExempt ? calculateProduction(context, projected.config, { relicData: relic.data, relicLoadError: relic.error }) : null;
  const supplyValidation = normalizedSettings.supply?.enabled ? validateProductionSupply(context, supplyContext, normalizedSettings.supply) : { errors: [], fieldErrors: {} };
  const supplyErrors = result ? result.errors.filter((e) => supplyValidation.errors.includes(e)) : supplyValidation.errors;
  const nonSupplyErrors = result ? result.errors.filter((e) => !supplyErrors.includes(e)) : [];
  const complete = Boolean(result && !result.errors.length);
  const relicReadiness = relicSupplyReadiness(normalizedSettings.supply, relic, supplyValidation.errors.length === 0);
  const relicSurfaceState = relicSurfaceStateOf(relicReadiness);
  const relicBlocksLedger = complete && relicSurfaceState !== undefined;
  const ledgerVisible = complete && !relicSurfaceState ? result!.supply : undefined;
  const relicRetryHandlers = useRelicRetryFocus({ relic, expanded: supplyExpanded, search: location.search, summaryTitleId: 'army-supply-result-title' });
  const share = useShareLink({ stateKey: location.search });

  const latestRef = useRef({ settings: normalizedSettings, projected, complete, search: location.search, relicData: relic.data, relicBlocksLedger });
  useEffect(() => { latestRef.current = { settings: normalizedSettings, projected, complete, search: location.search, relicData: relic.data, relicBlocksLedger }; });

  const editRow = (sourceRowIndex: number, patch: Partial<ArmySupplyRow>) => {
    const mappedIndex = projected.rows[sourceRowIndex]?.configRowIndex ?? null;
    const nextSettings: ArmySupplySettings = { ...normalizedSettings, rows: normalizedSettings.rows.map((row, i) => (i === sourceRowIndex ? { ...row, ...patch } : row)) };
    if (Object.keys(patch).length === 1 && Object.hasOwn(patch, 'count')) {
      if (!pendingEditRef.current || pendingEditRef.current.sourceRowIndex !== sourceRowIndex) {
        pendingEditRef.current = !allHeroExempt && mappedIndex !== null && complete && projected.config && !relicBlocksLedger
          ? { sourceRowIndex, configRowIndex: mappedIndex, prevSearch: location.search, prevSettings: cloneSupplySettings(normalizedSettings), prevConfig: cloneProductionConfig(projected.config), prevCount: normalizedSettings.rows[sourceRowIndex]?.count ?? '' }
          : null;
      }
      setIsTypingCount(true);
      navigateSupply(nextSettings, true);
      return;
    }
    navigateSupply(nextSettings, false);
  };

  const commitRowCount = (sourceRowIndex: number) => {
    setIsTypingCount(false);
    const pending = pendingEditRef.current;
    if (!pending || pending.sourceRowIndex !== sourceRowIndex) return;
    pendingEditRef.current = null;
    const latest = latestRef.current;
    if ((latest.settings.rows[sourceRowIndex]?.count ?? '') === pending.prevCount) return;
    if (latest.projected.allHeroExempt || latest.projected.heroError || !latest.complete || !latest.projected.config || latest.relicBlocksLedger) { setStepUndo(null); return; }
    const record: ProductionStepRecord = {
      kind: 'count', rowIndex: pending.configRowIndex, rowKey: null, prevSearch: pending.prevSearch, prevConfig: pending.prevConfig,
      prevRowKeys: [], afterSearch: latest.search, afterConfig: cloneProductionConfig(latest.projected.config),
      focusAfterUndo: { rowKey: null, rowIndex: pending.sourceRowIndex, control: 'count-input' }, labelPrefix: '第',
    };
    setStepUndo({ record, sourceRowIndex: pending.sourceRowIndex, prevSettings: pending.prevSettings });
    const diff = computeSupplyStepDiff(context, record, pending.sourceRowIndex, latest.projected.config, latest.relicData, latest.relicBlocksLedger);
    if (diff) setStepAnnouncement(diff.announcement);
  };

  const stepDiff = !isTypingCount && stepUndo && !allHeroExempt && complete && projected.config && !relicBlocksLedger
    ? computeSupplyStepDiff(context, stepUndo.record, stepUndo.sourceRowIndex, projected.config, relic.data, relicBlocksLedger)
    : null;

  const handleUndoStep = () => {
    if (!stepUndo) return;
    const { record, sourceRowIndex, prevSettings } = stepUndo;
    pendingEditRef.current = null; setIsTypingCount(false); setStepUndo(null); setStepAnnouncement('已撤销上一步。');
    navigateSupply(prevSettings, true, record.prevSearch);
    requestAnimationFrame(() => document.getElementById(`army-supply-count-${sourceRowIndex}`)?.focus());
  };

  const trainTotalHeroHref = useMemo(() => {
    const p = new URLSearchParams({ mode: 'train-total', civ: source.civ, age: source.age });
    if (source.rows.length) p.set('units', source.rows.map((r) => `${r.unit}:${r.qty}`).join(','));
    return `/production?${p.toString()}`;
  }, [source]);

  const civ = civByEn(source.civ)!;
  const activeConfig = projected.config ?? supplyContext;
  const selectedTechs = new Set(activeConfig.techs);
  const returnTarget = resolveArmySupplyReturnTarget(location.search);
  const researchBlocked = Boolean(projected.researchIssue);
  const resultBlockers = !projected.config ? deriveArmySupplyResultBlockers(projected, normalizedSettings) : [];

  // issue 2699：仅滚动并聚焦到真实受阻目标，不改 URL、历史或选中状态。
  const locateResearchScope = () => {
    const targetId =
      normalizedSettings.stance === 'plan' && projected.invalidPlan
        ? 'army-supply-clear-invalid'
        : normalizedSettings.stance === 'plan'
          ? 'army-supply-stance-plan'
          : 'army-supply-stance-current';
    const target = document.getElementById(targetId);
    if (!target) return;
    const reduced = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    target.scrollIntoView({ block: 'center', behavior: reduced ? 'auto' : 'smooth' });
    target.focus({ preventScroll: true });
  };

  return (
    <section className="pane production-page army-supply" data-testid="army-supply-page">
      <ToolPageHeader
        className="prod-head" title={PRODUCTION_MODE_LABELS.legacy} top={<ProductionCrumbs />} subnav={<ProductionModeNav />}
        description="按原阵容确认科技口径、形态和专用生产建筑。"
        dock={
          <CalcDock
            note={heroError ? '请先返回原阵容账本修正英雄数量。' : allHeroExempt ? '当前阵容仅含唯一英雄，无需持续补给。' : supplyErrors.length ? '请先修正多元供给设置中的错误，再复制方案。' : share.status}
            resultId={heroError || allHeroExempt ? undefined : 'army-supply-result-title'}
            actions={[{ label: '复制方案链接', icon: 'copy', primary: true, disabled: Boolean(heroError) || supplyErrors.length > 0, onClick: () => void share.copy(hashShareUrl('/production', encodeArmySupply(source, normalizedSettings))) }]}
          />
        }
      />
      <div className="supply-source">
        <Link className="community-tool-entry" to={returnTarget.to} state={returnTarget.state}>返回原阵容账本</Link>
        <span>{civ.zh} · {AGE_ZH[Number(source.age)]} · 阵容补给</span>
        <span className="supply-source-note">来源人数仅供对照，修改不会写回原账。</span>
      </div>
      <ManualShareLink label="方案链接" value={share.manualLink} className="production-manual" />
      {supplyNotices.length > 0 && !noticeCleared && (
        <SupplyUrlNotice
          notices={supplyNotices}
          onClear={() => {
            setNoticeClear({ search: location.search, cleared: true });
            navigateSupply(normalizedSettings, false);
            requestAnimationFrame(() => document.getElementById('production-supply-toggle')?.focus());
          }}
        />
      )}
      {heroError ? (
        <div className="production-errors" role="alert" data-testid="army-supply-hero-error">
          <p>{heroError}</p>
          <div className="supply-empty-actions">
            <Link className="btn btn-primary" to={returnTarget.to} state={returnTarget.state}>返回原阵容账本</Link>
          </div>
        </div>
      ) : allHeroExempt ? (
        <div className="supply-empty-card ds-surface" data-testid="army-supply-hero-only">
          <h2>当前阵容无需持续补给。</h2>
          <p>来源兵种均为同场限 1 名的唯一英雄，阵亡后可再训练，不计入持续补给。</p>
          <div className="supply-empty-actions">
            <Link className="btn btn-primary" to={returnTarget.to} state={returnTarget.state}>返回原阵容账本</Link>
            <Link className="btn btn-secondary" to={trainTotalHeroHref}>查看训练总价</Link>
          </div>
        </div>
      ) : (
      <ToolGrid>
        <section className="production-demands" aria-labelledby="army-supply-rows-title">
          <h2 id="army-supply-rows-title">逐行设置生产建筑</h2>
          <p className="note">
            仅为常规兵种确认形态和生产建筑。每行 <span className="num nw">0–{BUILDING_LIMIT} 座</span>，<span className="num nw">0 座</span>暂停本行。
          </p>
          {projected.rows.map((row, index) => (
            <SupplyRow key={index} context={context} row={row} index={index} update={(patch) => editRow(index, patch)} onCommitCount={() => commitRowCount(index)} line={complete && row.configRowIndex !== null ? result!.lines[row.configRowIndex] : undefined} />
          ))}
        </section>
        <div className="production-conditions">
          <ResearchScope
            projected={projected}
            settings={normalizedSettings}
            editResearch={editResearch}
            returnTarget={returnTarget}
            syncedSet={syncedSet}
          />
          <ProductionSupplyPanel
            ctx={context} config={activeConfig} ledger={ledgerVisible} relic={relic} expanded={supplyExpanded}
            onExpandedChange={setSupplyExpanded} onSupply={updateSupply} mode="army" syncedTechs={syncedSet} relicRetryHandlers={relicRetryHandlers}
            extraSection={
              <ProductionCivSupplySection
                ctx={context} config={activeConfig} selected={selectedTechs} ledger={ledgerVisible}
                netLedgerUnknown={relicBlocksLedger} onSupply={updateSupply} mode="army" syncedTechs={syncedSet}
              />
            }
          />
          <section className={`production-summary${supplyErrors.length > 0 || nonSupplyErrors.length > 0 ? ' is-error' : complete && result!.warnings.length > 0 ? ' is-warn' : ''}`} aria-labelledby="army-supply-result-title">
            <div className="production-section-title">
              <h2 id="army-supply-result-title" className="calc-dock-target" tabIndex={-1}>持续供给估算</h2>
              {complete && (relicBlocksLedger
                ? <strong className="production-number production-pending-badge" data-testid="production-pending-badge">{SUPPLY_PENDING_BADGE}</strong>
                : <strong className="production-number" data-testid="production-total">合计 {num(result!.total)} 人</strong>)}
              <RelicLiveAnnouncement state={complete ? relicReadiness.state : 'not-required'} count={relicReadiness.count} total={complete ? result!.total : 0} />
              <div className="sr-only" aria-live="polite" aria-atomic="true">{complete && !relicBlocksLedger ? stepAnnouncement : ''}</div>
            </div>
            {!complete && (!projected.config ? (
              <div className="supply-missing-wrap">
                <div className="supply-missing" role="status">
                  <ul className="supply-missing-list">
                    {resultBlockers.map((item) => (
                      <li key={item.kind === 'research' ? 'research' : item.label} className="supply-missing-item">
                        <strong className="supply-missing-label num nw">{item.label}</strong>
                        <span className="supply-missing-text">{renderCountText(item.message)}</span>
                      </li>
                    ))}
                  </ul>
                </div>
                {researchBlocked && (
                  <button type="button" className="supply-locate-btn" onClick={locateResearchScope}>
                    定位到科技口径
                  </button>
                )}
              </div>
            ) : (
              <p className="supply-missing-simple" role="status">暂不显示完整供给。请查看下方错误。</p>
            ))}
            <SupplyDistanceFields
              className="production-settings supply-distances" walk={normalizedSettings.walk} farm={normalizedSettings.farm}
              walkOptions={SUPPLY_WALK_DISTANCES} farmOptions={SUPPLY_FARM_DISTANCES}
              onWalk={(walk) => navigateSupply({ ...normalizedSettings, walk }, false)} onFarm={(farm) => navigateSupply({ ...normalizedSettings, farm }, false)}
            />
            {complete && result ? (
              <>
                <p className="supply-result-scope">{normalizedSettings.stance === 'plan' ? '计划情景 · 按所选研究完成后估算' : '当前口径 · 按已确认研究与形态估算'}</p>
                {stepDiff && <ProductionStepDiffCard diff={stepDiff} onUndo={handleUndoStep} />}
                {relicBlocksLedger && relicSurfaceState && relicReadiness.count !== null ? (
                  <ProductionRelicPendingCard state={relicSurfaceState} count={relicReadiness.count} resources={result.resources} relic={relic} handlers={relicRetryHandlers} />
                ) : result.supply && normalizedSettings.supply?.enabled ? (
                  <ProductionSupplyLedger result={result.supply} supply={normalizedSettings.supply} />
                ) : (
                  <ProductionResources resources={result.resources} passiveByproducts={result.passiveByproducts} />
                )}
                {result.warnings.length > 0 && <ul className="production-warnings">{result.warnings.map((w) => <li key={w}><ProductionWarningText text={w} /></li>)}</ul>}
              </>
            ) : (
              <>
                {supplyErrors.length > 0 && (
                  <div className="production-errors" role="alert">
                    <p>当前方案无法计算，请先修正以下项目：</p>
                    <ul>{supplyErrors.map((e) => <li key={e}>{e}</li>)}</ul>
                    <div className="production-actions">
                      <button type="button" className="btn" onClick={() => updateSupply({ ...DEFAULT_PRODUCTION_SUPPLY, enabled: true })}>恢复供给默认值</button>
                    </div>
                  </div>
                )}
                {nonSupplyErrors.length > 0 && <ul className="production-errors">{nonSupplyErrors.map((e) => <li key={e}>{e}</li>)}</ul>}
              </>
            )}
          </section>
        </div>
      </ToolGrid>
      )}
      <ToolFooter><p>本页估算稳态每分钟开销与采集供给。每行建筑专用于该单位，按资源分别向上取整。</p></ToolFooter>
    </section>
  );
}
