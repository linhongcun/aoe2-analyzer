import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useNavigationType } from 'react-router-dom';
import { civByEn } from '../../data';
import { civAgeRelatedItems } from '../../domain/civAgeHandoff';
import {
  BUILDING_LIMIT, DEFAULT_PRODUCTION, calculateProduction, effectiveProductionTechs,
  encodeProduction, freeProductionTechs, productionBuildings, productionTechs, productionUnits,
  decodeProductionWithDiagnostics,
  type ProductionConfig, type ProductionContext,
} from '../../domain/production';
import { productionMode, PRODUCTION_MODE_LABELS, selectedProductionMode } from '../../domain/productionMode';
import { stripProductionFmFromLegacySearch } from '../../domain/formationProductionOrigin';
import { buildApplyBackfillHref, buildFormationBackfillReceipt, buildReturnOriginalHref, evaluateProductionBackfill } from '../../domain/formationProductionBackfill';
import { evaluateFrontlineBuildings, quoteFrontlineSpend } from '../../domain/frontlineBuildings';
import { clampSaxonControlled } from '../../domain/frontlineRoute';
import { gatherModel } from '../../domain/realCost';
import { ratePerMinute } from '../../domain/formatTime';
import { validateProductionSupply } from '../../domain/productionSupply';
import { encodeProductionPreservingUnfixed, normalizeProductionSupplyForContext, type ProductionEditAction, type SupplyParamKey } from '../../domain/productionSupplyCodec';
import { DEFAULT_PRODUCTION_SUPPLY, type SupplyFieldErrors } from '../../domain/productionSupplyTypes';
import { useCoreTreesContext } from '../../shared/hooks/useCoreTreesContext';
import { useRelicIncomeData } from '../../shared/hooks/useRelicIncomeData';
import { CalcDock, type CalcDockAction } from '../../shared/ui/CalcDock';
import { ProductionTransferBanner } from '../../shared/ui/ProductionTransferBanner';
import { SupplySaxonsControlled } from '../../shared/ui/supply';
import { ToolPageHeader, type ToolRelatedLayout, type ToolRelatedLink } from '../../shared/ui/ToolPageHeader';
import { hashShareUrl, ManualShareLink, renderNumText, ToolGrid } from '../../shared/ui/ToolShell';
import { useShareLink } from '../../shared/ui/useShareLink';
import { Loading } from '../../shared/ui/widgets';
import { FrontlineBuildingsSection } from './FrontlineBuildingsSection';
import { ProductionCivSupplySection } from './ProductionCivSupplySection';
import { ProductionOriginBanner } from './ProductionOriginBanner';
import { useProductionFormationOrigin } from './useProductionFormationOrigin';
import { ProductionCompareError } from './ProductionCompareError';
import {
  markLegacyProductionEdit, readProductionDrafts, resetProductionDraft, saveProductionDraft,
  syncProductionControlledArrival, type ProductionDrafts,
} from './productionDrafts';
import { ProductionCrumbs, ProductionLoadPane, ProductionModeNav } from './ProductionModeNav';
import { ProductionDemandsSection, ProductionFooter, ProductionSettingsCard, type ProductionRowState } from './ProductionRowCard';
import { matchProductionLines } from './productionStepDiff';
import { ProductionSummaryPanel } from './ProductionSummaryPanel';
import { relicSupplyReadiness, relicSurfaceStateOf } from './productionSupplyCopy';
import { ProductionSupplyPanel, SupplyUrlNotice, useAutoExpandSupply } from './ProductionSupplyPanel';
import { buildProductionTargets } from './productionTargets';
import { ProductionTechs } from './ProductionTechs';
import { ProductionTrainCompare } from './ProductionTrainCompare';
import { decodeTrainCompare } from './trainCompareCodec';
import { TrainTotal, TrainTotalLinkError } from './TrainTotal';
import { stripSupplyGtr, useProductionActions } from './useProductionActions';
import { useProductionFieldReveal } from './useProductionFieldReveal';
import { useProductionStepHistory, type ProductionFieldJumpTarget } from './useProductionStepHistory';
import { useRelicRetryFocus } from './useRelicRetryFocus';
import { evaluateLegacyHeroRows, filterSustainedProductionUnits } from './productionHeroPolicy';
import './production-workspace.css';
import './productionSupply.css';
import './productionModes.css';
import './productionOrigin.css';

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
  ['saxonsDropOffRate', 'production-supply-sdrop', '修正资源点建成节奏'],
];

export default function Production() {
  const location = useLocation();
  const [migration, setMigration] = useState<ProductionDrafts['lastContextChange']>();
  const settledRef = useRef<typeof location>();
  useLayoutEffect(() => {
    if (settledRef.current === location) return;
    settledRef.current = location;
    syncProductionControlledArrival(location.search);
    setMigration(readProductionDrafts().lastContextChange);
  }, [location]);
  const mode = useMemo(() => productionMode(location.search), [location.search]);
  const decoded = useMemo(() => (mode.kind === 'compare' ? decodeTrainCompare(location.search) : null), [mode, location.search]);
  const { context, error } = useCoreTreesContext();
  const errors = mode.kind === 'error' ? mode.errors : (decoded?.errors ?? []);
  const title = PRODUCTION_MODE_LABELS[selectedProductionMode(mode)];
  if (mode.kind === 'army') return <Suspense fallback={<Loading />}><ArmyCost context={context} loadingError={error} /></Suspense>;
  if (mode.kind === 'supply') return <Suspense fallback={<Loading />}><ArmySupply context={context} loadingError={error} /></Suspense>;
  if (mode.kind === 'error' && mode.subject === 'total') return <TrainTotalLinkError key={location.search} errors={errors} />;
  if (errors.length) return <ProductionCompareError key={location.search} errors={errors} />;
  if (error || !context) {
    return <ProductionLoadPane title={title} error={Boolean(error)} errorText="生产资料加载失败，请刷新页面重试。" loadingText="正在加载文明、单位与生产资料。" />;
  }
  return mode.kind === 'legacy' ? <LegacyProduction context={context} migration={migration} />
    : mode.kind === 'total' ? <TrainTotal context={context} migration={migration} />
    : <ProductionTrainCompare context={context} config={decoded!.config!} />;
}

const sameTechIds = (a: readonly number[], b: readonly number[]) => a.length === b.length && a.every((id, index) => id === b[index]);
const sameRows = (a: ProductionConfig['rows'], b: ProductionConfig['rows']) =>
  a.length === b.length && a.every((row, index) => row.unit === b[index]?.unit && row.building === b[index]?.building && row.count === b[index]?.count);

function supplyDiffAction(prev: ProductionConfig['supply'], next: ProductionConfig['supply']): ProductionEditAction | null {
  if (prev?.enabled !== true && next?.enabled !== true) return null;
  if (next?.enabled !== true) return { kind: 'supply-reset-all' };
  if (prev?.enabled !== true) return { kind: 'supply-keys', keys: ['sup'] };
  const keys = new Set<SupplyParamKey>();
  if (prev.relics !== next.relics) keys.add('relics');
  if (prev.atheism !== next.atheism) keys.add('ath');
  if (prev.ships !== next.ships) keys.add('ships');
  if (prev.fishSource !== next.fishSource) keys.add('fsrc');
  if (prev.fishWalk !== next.fishWalk) keys.add('fwalk');
  if (!sameTechIds(prev.fishTechs, next.fishTechs)) keys.add('ftech');
  if (prev.foodTask !== next.foodTask) keys.add('ftask');
  if (prev.mahayana !== next.mahayana) keys.add('maha');
  if (prev.grandTrunkRoad !== next.grandTrunkRoad) keys.add('gtr');
  const pa = prev.civSpecific ?? {}, na = next.civSpecific ?? {};
  if (pa.feitoria !== na.feitoria) keys.add('feit');
  if (JSON.stringify(pa.churchAura ?? []) !== JSON.stringify(na.churchAura ?? [])) keys.add('fc');
  if (pa.millSheep !== na.millSheep) keys.add('msheep');
  if (pa.millCows !== na.millCows) keys.add('mcow');
  if (pa.tuntianSoldiers !== na.tuntianSoldiers || pa.tuntian !== na.tuntian) keys.add('tunt');
  if (pa.saxonsDropOffRate !== na.saxonsDropOffRate) keys.add('sdrop');
  return keys.size ? { kind: 'supply-keys', keys: [...keys] } : null;
}

const sameFrontline = (a: ProductionConfig['frontline'], b: ProductionConfig['frontline']) => {
  const aa = a ?? [], bb = b ?? [];
  return aa.length === bb.length && aa.every((r, i) => r.buildingId === bb[i]?.buildingId && r.periodMin === bb[i]?.periodMin);
};

function inferProductionEditAction(prev: ProductionConfig, next: ProductionConfig, reset: boolean): ProductionEditAction {
  if (reset) return { kind: 'reset-all' };
  if (prev.civ !== next.civ) return { kind: 'civ' };
  if (prev.age !== next.age) return { kind: 'age' };
  if (prev.walk !== next.walk) return { kind: 'walk' };
  if (prev.farm !== next.farm) return { kind: 'farm' };
  if (clampSaxonControlled(prev.saxonTcCastles) !== clampSaxonControlled(next.saxonTcCastles)) return { kind: 'stc' };
  if (!sameFrontline(prev.frontline, next.frontline) || Boolean(prev.frontlineDetinets) !== Boolean(next.frontlineDetinets)) return { kind: 'frontline' };
  if (!sameTechIds(prev.techs, next.techs)) return { kind: 'techs' };
  const supplyAction = supplyDiffAction(prev.supply, next.supply);
  if (supplyAction) return supplyAction;
  if (!sameRows(prev.rows, next.rows)) return { kind: 'rows-edit' };
  return { kind: 'rows-edit' };
}

function LegacyProduction({ context, migration }: { context: ProductionContext; migration?: ProductionDrafts['lastContextChange'] }) {
  const location = useLocation(), navigate = useNavigate(), navigationType = useNavigationType();
  const legacySearch = useMemo(() => stripProductionFmFromLegacySearch(location.search), [location.search]);
  const decodedRaw = useMemo(() => decodeProductionWithDiagnostics(legacySearch), [legacySearch]);
  const originState = useProductionFormationOrigin(context, location.search);
  const normalized = useMemo(() => normalizeProductionSupplyForContext(context, decodedRaw.config), [context, decodedRaw.config]);
  const decoded = useMemo(() => ({ ...decodedRaw, config: normalized.config }), [decodedRaw, normalized.config]);
  const [observed, setObserved] = useState({ key: location.key, search: location.search, navSeq: 0 });
  const [rawCounts, setRawCounts] = useState<{ search: string; drafts: Record<number, string> }>({ search: location.search, drafts: {} });
  let navResetToken = observed.navSeq;
  if (observed.key !== location.key || observed.search !== location.search) {
    const isExternal = navigationType !== 'REPLACE' || rawCounts.search !== location.search;
    navResetToken = isExternal ? observed.navSeq + 1 : observed.navSeq;
    setObserved({ key: location.key, search: location.search, navSeq: navResetToken });
    if (isExternal) setRawCounts({ search: location.search, drafts: {} });
  }
  const activeDrafts = useMemo(
    () => (observed.key === location.key && rawCounts.search === location.search ? rawCounts.drafts : {}),
    [observed.key, location.key, rawCounts, location.search],
  );
  const config = useMemo(
    () => Object.keys(activeDrafts).length === 0 ? decoded.config
      : { ...decoded.config, rows: decoded.config.rows.map((r, i) => (Object.hasOwn(activeDrafts, i) ? { ...r, count: activeDrafts[i]! } : r)) },
    [decoded.config, activeDrafts],
  );
  const share = useShareLink({
    stateKey: JSON.stringify([location.search, config]),
    successMessage: '链接已复制，包含当前全部设置。',
    failureMessage: '自动复制失败，请手动复制下方链接。',
  });
  const resetShare = share.reset;
  const carryRawFm = originState.kind === 'loading' || originState.kind === 'verified' ? originState.rawFm : null;
  const update = useCallback((next: ProductionConfig, reset = false, explicitSearch?: string, explicitAction?: ProductionEditAction) => {
    const nextDrafts: Record<number, string> = {};
    const urlConfig: ProductionConfig = { ...next, rows: next.rows.map((r, i) => (/[,:]/.test(r.count) ? ((nextDrafts[i] = r.count), { ...r, count: '' }) : r)) };
    const nextSearch = explicitSearch !== undefined
      ? explicitSearch
      : encodeProductionPreservingUnfixed(urlConfig, decodedRaw.rawInvalid, explicitAction ?? inferProductionEditAction(config, urlConfig, reset), carryRawFm);
    if (reset) resetProductionDraft(config);
    else markLegacyProductionEdit(nextSearch, config, next);
    setRawCounts({ search: nextSearch, drafts: nextDrafts });
    if (nextSearch !== location.search) navigate({ pathname: '/production', search: nextSearch }, { replace: true, state: location.state });
    else syncProductionControlledArrival(nextSearch);
    resetShare();
  }, [carryRawFm, config, decodedRaw.rawInvalid, location.search, location.state, navigate, resetShare]);

  return (
    <ProductionBody
      context={context} migration={migration} config={config} linkErrors={decoded.errors}
      supplyNotices={normalized.supplyNotices} update={update} shareStatus={share.status} manualLink={share.manualLink}
      originState={originState} rawInvalid={decodedRaw.rawInvalid} carryRawFm={carryRawFm} navResetToken={navResetToken}
      share={() => share.copy(() => hashShareUrl('/production', encodeProduction(config)))}
    />
  );
}

function ProductionBody({
  context: ctx, migration, config, linkErrors, supplyNotices, update, share, shareStatus, manualLink, originState, rawInvalid, carryRawFm, navResetToken,
}: {
  context: ProductionContext;
  migration?: ProductionDrafts['lastContextChange'];
  config: ProductionConfig;
  linkErrors: string[];
  supplyNotices: string[];
  update: (next: ProductionConfig, reset?: boolean, explicitSearch?: string, action?: ProductionEditAction) => void;
  share: () => Promise<unknown>;
  shareStatus: string;
  manualLink: string;
  originState: ReturnType<typeof useProductionFormationOrigin>;
  rawInvalid: Parameters<typeof encodeProductionPreservingUnfixed>[1];
  carryRawFm: string | null;
  navResetToken: number;
}) {
  const location = useLocation();
  const navigationType = useNavigationType();
  const [supplyExpanded, setSupplyExpanded] = useAutoExpandSupply(config.supply?.enabled === true, location.search, navigationType);
  const [noticeClear, setNoticeClear] = useState({ search: '', cleared: false });
  const rawSdropRate = config.supply?.civSpecific?.saxonsDropOffRate ?? '0';
  const [sdropDraftState, setSdropDraftState] = useState<{ token: number; rawRate: string; draft: string | null; error: string | null; pendingCommit: string | null }>({
    token: navResetToken, rawRate: rawSdropRate, draft: null, error: null, pendingCommit: null,
  });
  if (sdropDraftState.token !== navResetToken || config.civ !== 'Saxons' || config.supply?.enabled !== true) {
    if (sdropDraftState.draft !== null || sdropDraftState.error !== null || sdropDraftState.token !== navResetToken || sdropDraftState.rawRate !== rawSdropRate) {
      setSdropDraftState({ token: navResetToken, rawRate: rawSdropRate, draft: null, error: null, pendingCommit: null });
    }
  } else if (sdropDraftState.rawRate !== rawSdropRate) {
    const isSelfCommit = sdropDraftState.pendingCommit !== null && sdropDraftState.pendingCommit === rawSdropRate;
    setSdropDraftState(isSelfCommit
      ? { ...sdropDraftState, rawRate: rawSdropRate, pendingCommit: null }
      : { token: navResetToken, rawRate: rawSdropRate, draft: null, error: null, pendingCommit: null });
  }
  const [flDraftState, setFlDraftState] = useState<{ token: number; errors: Record<number, string> }>({ token: navResetToken, errors: {} });
  const handleSdropDraftStateChange = useCallback((next: { draft: string | null; error: string | null; pendingCommit: string | null }) => {
    setSdropDraftState({ token: navResetToken, rawRate: rawSdropRate, ...next });
  }, [navResetToken, rawSdropRate]);
  const handleFlDraftErrors = useCallback((errs: Record<number, string>) => {
    setFlDraftState((prev) => (prev.token === navResetToken && JSON.stringify(prev.errors) === JSON.stringify(errs) ? prev : { token: navResetToken, errors: errs }));
  }, [navResetToken]);
  const activeSdropDraftError = sdropDraftState.token === navResetToken && config.civ === 'Saxons' && config.supply?.enabled === true ? sdropDraftState.error : null;
  const activeFlDraftErrors = useMemo(() => (flDraftState.token === navResetToken ? flDraftState.errors : {}), [flDraftState, navResetToken]);
  const noticeCleared = noticeClear.search === location.search && noticeClear.cleared;
  const relic = useRelicIncomeData(supplyExpanded || config.supply?.enabled === true);
  const frontlineQuote = useMemo(() => quoteFrontlineSpend(ctx, config), [ctx, config]);
  const calcOptions = useMemo(
    () => ({ relicData: relic.data, relicLoadError: relic.error, ...(frontlineQuote ? { frontline: frontlineQuote } : {}) }),
    [frontlineQuote, relic.data, relic.error],
  );
  const result = calculateProduction(ctx, config, calcOptions);
  const frontlineEval = useMemo(() => {
    const gather = gatherModel(config.age, config.civ, { techIds: result.techs, walkTiles: config.walk, farmTiles: config.farm, includeCivEcoTechs: true });
    const rates = {
      Food: ratePerMinute(gather.rate.farm, 1),
      Wood: ratePerMinute(gather.rate.wood, 1),
      Gold: ratePerMinute(gather.rate.gold, 1),
      Stone: ratePerMinute(gather.rate.stone, 1),
    };
    return evaluateFrontlineBuildings(ctx, config, rates);
  }, [config, ctx, result.techs]);
  const netFrontlineDelta = useMemo(() => {
    if (!config.frontline?.length || result.errors.length > 0) return null;
    const baseCfg: ProductionConfig = { ...config };
    delete baseCfg.frontline;
    delete baseCfg.frontlineDetinets;
    const baseRes = calculateProduction(ctx, baseCfg, { relicData: relic.data, relicLoadError: relic.error });
    if (baseRes.errors.length > 0) return null;
    return result.total - baseRes.total;
  }, [config, ctx, relic.data, relic.error, result.errors.length, result.total]);
  const saxonFootNoHit = useMemo(() => {
    if (config.civ !== 'Saxons' || !config.rows.length) return false;
    return !result.lines.some((line) => line.applied.some((label) => label.includes('徒步士兵')));
  }, [config.civ, config.rows.length, result.lines]);
  const saxonGuideText = useMemo(() => {
    if (config.civ !== 'Saxons' || clampSaxonControlled(config.saxonTcCastles) !== 0) return undefined;
    const hasCastle = config.rows.some((r) => r.building === 82);
    const hasTc = config.rows.some((r) => r.building === 109);
    if (hasCastle) return '已有出兵城堡，当前仍按原价。可按实际控制数选档。';
    if (hasTc) return '已有出兵城镇中心，当前仍按原价。可按实际控制数选档。';
    return undefined;
  }, [config.civ, config.rows, config.saxonTcCastles]);
  const supplyValidation = useMemo(
    () => (config.supply?.enabled ? validateProductionSupply(ctx, config, config.supply) : { errors: [], fieldErrors: {} }),
    [ctx, config],
  );
  const relicReadiness = relicSupplyReadiness(config.supply, relic, supplyValidation.errors.length === 0);
  const relicSurfaceState = relicSurfaceStateOf(relicReadiness);
  const draftErrorList = useMemo(
    () => [
      ...Object.values(activeFlDraftErrors),
      ...(activeSdropDraftError ? [activeSdropDraftError] : []),
    ],
    [activeFlDraftErrors, activeSdropDraftError],
  );
  useEffect(() => { if (!linkErrors.length && !result.errors.length) saveProductionDraft(config); }, [config, linkErrors.length, result.errors.length]);

  const productionTargets = useMemo(
    () => buildProductionTargets({ ctx, current: 'legacy', search: location.search, productionConfig: config, drafts: { ...readProductionDrafts(), lastContextChange: migration } }),
    [ctx, config, location.search, migration],
  );
  const relicRetryHandlers = useRelicRetryFocus({ relic, expanded: supplyExpanded, search: location.search, summaryTitleId: 'production-summary-title' });
  const units = useMemo(() => filterSustainedProductionUnits(productionUnits(ctx, config)), [ctx, config]);
  const heroIssues = useMemo(() => evaluateLegacyHeroRows(ctx, config), [ctx, config]);
  const heroErrors = useMemo(() => [...heroIssues.values()].map((h) => h.summaryText), [heroIssues]);
  const errors = useMemo(() => [...new Set([...linkErrors, ...result.errors, ...draftErrorList, ...heroErrors])], [draftErrorList, heroErrors, linkErrors, result.errors]);
  const unitEntries = useMemo(() => units.map((u) => ({ u })), [units]);
  const rowStates = useMemo(
    () => config.rows.map((row, index) => {
      const unit = ctx.core.unitById[row.unit];
      const heroIssue = heroIssues.get(index);
      const buildings = unit ? productionBuildings(ctx, config, unit) : [];
      return {
        row, index, unit, buildings, heroIssue,
        unitInvalid: !heroIssue && !units.some((u) => u.id === row.unit),
        buildingInvalid: !heroIssue && !buildings.includes(row.building),
        countInvalid: !heroIssue && (!/^\d+$/.test(row.count) || +row.count > BUILDING_LIMIT),
      };
    }),
    [ctx, config, units, heroIssues],
  );
  const rowLines = useMemo(() => matchProductionLines(config, result, rowStates), [config, result, rowStates]);
  const hasInvalidProductionInput = rowStates.some((row) => row.countInvalid) || draftErrorList.length > 0;
  const formationBackfill = useMemo(
    () => evaluateProductionBackfill({ ctx, originState, currentConfig: config, currentResult: result, linkErrors, hasInvalidDraft: hasInvalidProductionInput, carryExtendedSupply: true }),
    [ctx, originState, config, result, linkErrors, hasInvalidProductionInput],
  );
  const formationApplyHref = originState.kind === 'verified' && formationBackfill.canApply
    ? buildApplyBackfillHref(ctx, originState.verified, formationBackfill, { carryExtendedSupply: true })
    : undefined;
  const formationApplyReceipt = useMemo(
    () => (originState.kind === 'verified' && formationBackfill.canApply
      ? buildFormationBackfillReceipt(ctx, originState.verified, formationBackfill, { carryExtendedSupply: true })
      : undefined),
    [ctx, originState, formationBackfill],
  );
  const formationReturnHref = originState.kind === 'verified' ? buildReturnOriginalHref(originState.verified) : undefined;
  const encodeRepairSearch = useCallback(
    (nextConfig: ProductionConfig, action: ProductionEditAction) => encodeProductionPreservingUnfixed(nextConfig, rawInvalid, action, carryRawFm),
    [carryRawFm, rawInvalid],
  );
  const droppedRowCount = rawInvalid.droppedRows?.length ?? 0;
  const applyUpdate = useProductionFieldReveal(config, rowStates, supplyValidation.fieldErrors, (next, action) => update(next, false, undefined, action));

  const stepHistory = useProductionStepHistory({
    ctx, config, locationSearch: location.search, locationKey: location.key, navigationType, linkErrors,
    relicData: relic.data, relicBlocked: Boolean(relicSurfaceState), encodeSearch: encodeRepairSearch,
    onRestoreUndo: (prevConfig, prevSearch) => update(prevConfig, false, prevSearch),
    onExpandSupply: () => setSupplyExpanded(true),
  });

  const available = productionTechs(ctx, config), free = freeProductionTechs(ctx, config);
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
      if (s.heroIssue) list.push({ id: `production-unit-${s.index}`, label: `修正需求 ${s.index + 1} 单位` });
      if (s.unitInvalid) list.push({ id: `production-unit-${s.index}`, label: `修正需求 ${s.index + 1} 单位` });
      if (s.buildingInvalid) list.push({ id: `production-building-${s.index}`, label: `修正需求 ${s.index + 1} 专用生产建筑` });
      if (s.countInvalid) list.push({ id: `production-count-${s.index}`, label: `修正需求 ${s.index + 1} 建筑数量` });
    }
    for (const [key, id, label] of SUPPLY_JUMP_LABELS) {
      if (supplyValidation.fieldErrors[key] || (key === 'saxonsDropOffRate' && activeSdropDraftError)) {
        list.push({ id, label, inSupply: true });
      }
    }
    for (const idxStr of Object.keys(activeFlDraftErrors)) {
      list.push({ id: `frontline-period-${idxStr}`, label: `修正前线建筑 ${Number(idxStr) + 1} 周期` });
    }
    if (invalidTechNames.length > 0) list.push({ id: 'production-techs-remove-invalid', label: '移除不可用科技' });
    return list;
  }, [activeFlDraftErrors, activeSdropDraftError, config.age, config.civ, invalidTechNames.length, rowStates, supplyValidation.fieldErrors]);

  const ledgerVisible = errors.length === 0 && !relicSurfaceState ? result.supply : undefined;
  const hasDemandErrors = result.errors.some((e) => !supplyValidation.errors.includes(e));
  const dockNote = linkErrors.length > 0 ? '请先修正链接错误，再复制方案。'
    : hasDemandErrors ? '请先修正生产需求中的错误，再复制方案。'
    : supplyValidation.errors.length > 0 ? '请先修正多元供给设置中的错误，再复制方案。'
    : shareStatus;
  const selected = effectiveProductionTechs(ctx, config);
  const gtrSyncedOnly = config.civ === 'Hindustanis' && config.age >= 3 && config.supply?.enabled === true && config.supply.grandTrunkRoad === true && !selected.has(506);
  const techSelected = gtrSyncedOnly ? new Set([...selected, 506]) : selected;
  const syncedSupplyTechs = gtrSyncedOnly ? new Set([506]) : undefined;
  const actions = useProductionActions({
    ctx, config, locationSearch: location.search, gtrSyncedOnly, droppedRowCount, encodeSearch: encodeRepairSearch, stepHistory, update, applyUpdate,
  });

  const ecoHandoff = civAgeRelatedItems('/eco-payoff', '经济科技收益', config.civ, config.age, errors.length === 0, {
    walk: config.walk,
    farm: config.farm,
  });
  const ecoHandoffLink = ecoHandoff[0];
  const ecoHandoffNote = ecoHandoff[1];
  const isFallbackEcoHandoff = ecoHandoffLink?.fallback === true;
  const hasEcoHandoff = Boolean(ecoHandoffLink?.to && ecoHandoffNote && !isFallbackEcoHandoff);
  const relatedLayout: ToolRelatedLayout = hasEcoHandoff ? 'default' : 'compact-3';
  const related: ToolRelatedLink[] = [
    ...(ecoHandoffLink?.to
      ? [
          {
            to: ecoHandoffLink.to,
            label: '经济科技收益',
            ...(isFallbackEcoHandoff ? { suffix: '（默认条件）' } : {}),
            ...(ecoHandoffNote ? { note: renderNumText(ecoHandoffNote.label) } : {}),
          },
        ]
      : []),
    { to: '/market', label: '市场买卖预算', suffix: '（默认条件）' },
  ];
  const handleReturnEdit = () => stepHistory.focusReturnEdit(fieldErrorTargets);
  const applyTechs = (techs: number[], stripSupply = false) =>
    actions.applyGlobalUpdate(
      normalizeProductionSupplyForContext(ctx, { ...config, techs, ...(stripSupply && config.supply ? { supply: stripSupplyGtr(config.supply) } : {}) }).config,
      { editAction: { kind: 'techs' } },
    );
  const removeInvalidTechs = () => applyTechs(config.techs.filter((id) => availableIdSet.has(id)));
  const dockActions: CalcDockAction[] = [{ label: '复制方案链接', actionId: 'copy-link', icon: 'copy', primary: true, disabled: errors.length > 0, onClick: () => void share() }];
  const dockReturnAction: CalcDockAction = {
    label: errors.length > 0 ? '去修正' : '返回编辑', actionId: 'return-edit',
    icon: (errors.length > 0 ? 'triangle-alert' : 'arrow-up') as CalcDockAction['icon'], onClick: handleReturnEdit,
  };
  const handleDiscardDamagedRows = () => update(config, false, encodeRepairSearch(config, { kind: 'rows-discard-dropped' }));
  const handleRestoreOriginRows = () => {
    if (originState.kind !== 'verified') return;
    const nextConfig: ProductionConfig = {
      ...config,
      rows: originState.verified.origin.sentRows.map((row) => ({ unit: row.unit, building: row.building, count: String(row.count) })),
    };
    update(nextConfig, false, encodeRepairSearch(nextConfig, { kind: 'rows-restore-origin' }));
  };

  return (
    <section className="pane production-page" data-testid="production-page">
      <ToolPageHeader
        className="prod-head" title={PRODUCTION_MODE_LABELS.legacy} description="按专用建筑座数，估算每分钟资源用量和所需村民。"
        top={<ProductionCrumbs />} subnav={<ProductionModeNav targets={productionTargets} />}
        dock={
          <CalcDock
            note={dockNote} resultId="production-summary-title" alignId="production-summary"
            criticalSelector=".production-errors ul > li:first-child, .production-empty-box, .supply-pending-main, .production-hero-main"
            returnAction={dockReturnAction} actions={dockActions}
          />
        }
      />
      <ProductionTransferBanner />
      <ManualShareLink label="方案链接" value={manualLink} className="production-manual" />
      <ProductionOriginBanner
        ctx={ctx}
        originState={originState}
        evaluation={formationBackfill}
        {...(formationApplyHref ? { applyHref: formationApplyHref } : {})}
        {...(formationApplyReceipt ? { applyReceipt: formationApplyReceipt } : {})}
        {...(formationReturnHref ? { returnHref: formationReturnHref } : {})}
        showDamagedRowActions={Boolean(rawInvalid.droppedRows?.length || rawInvalid.rowsOverflowRaw)}
        onDiscardDamagedRows={handleDiscardDamagedRows}
        onRestoreOriginRows={handleRestoreOriginRows}
        suppressAlert={errors.length > 0}
      />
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
      <ProductionSettingsCard config={config} onContextChange={actions.normalizeContextUpdate} onDistanceChange={(part) => actions.applyGlobalUpdate({ ...config, ...part }, { editAction: part.walk !== undefined ? { kind: 'walk' } : { kind: 'farm' } })} />
      {config.civ === 'Saxons' && (
        <SupplySaxonsControlled
          idPrefix="production"
          value={clampSaxonControlled(config.saxonTcCastles)}
          errorText={rawInvalid.stc !== undefined ? '已控数量请选择 0 至 4 座。' : undefined}
          guideText={saxonGuideText}
          noHitText={clampSaxonControlled(config.saxonTcCastles) > 0 && saxonFootNoHit ? '当前没有享受折扣的徒步士兵。' : undefined}
          onChange={(nextStc) => {
            const nextCfg: ProductionConfig = { ...config };
            if (nextStc > 0) nextCfg.saxonTcCastles = nextStc;
            else delete nextCfg.saxonTcCastles;
            actions.applyGlobalUpdate(nextCfg, { editAction: { kind: 'stc' } });
          }}
        />
      )}
      {actions.activeContextNotice && <p className="production-context-notice" role="status">{actions.activeContextNotice}</p>}
      <ToolGrid className="production-workspace-grid">
        <div className="production-conditions">
          <ProductionDemandsSection
            ctx={ctx} config={config} rowStates={rowStates as ProductionRowState[]} rowKeys={stepHistory.rowKeys}
            rowLines={rowLines} unitEntries={unitEntries} buildingHints={actions.activeBuildingHints} droppedRowCount={droppedRowCount}
            onAddRow={actions.handleAddRow} onUnitChange={actions.handleUnitChange} onBuildingChange={actions.handleBuildingChange}
            onCountStep={actions.handleCountStep} onCountInput={actions.handleCountInput} onCountCommit={stepHistory.commitManualCount}
            onControlFocus={(idx, control) => stepHistory.recordFocusTarget(idx, control)} onDelete={actions.handleDeleteRow}
          />
          <FrontlineBuildingsSection
            ctx={ctx}
            config={config}
            evaluation={frontlineEval}
            rawInvalidFb={rawInvalid.fb}
            rawInvalidFb455={rawInvalid.fb455}
            rawInvalidPeriods={rawInvalid.fbPeriods}
            navResetToken={navResetToken}
            onDraftErrorsChange={handleFlDraftErrors}
            onChange={(nextRows, nextDetinets) => {
              const nextCfg: ProductionConfig = { ...config };
              if (nextRows.length) nextCfg.frontline = nextRows;
              else delete nextCfg.frontline;
              if (nextDetinets) nextCfg.frontlineDetinets = true;
              else delete nextCfg.frontlineDetinets;
              actions.applyGlobalUpdate(nextCfg, { editAction: { kind: 'frontline' } });
            }}
          />
          <ProductionSupplyPanel
            ctx={ctx} config={config} ledger={ledgerVisible} relic={relic} expanded={supplyExpanded}
            onExpandedChange={setSupplyExpanded}
            onSupply={(next, action) => {
              if (action?.kind === 'supply-reset-all' || next?.enabled !== true) {
                setSdropDraftState({ token: navResetToken, rawRate: '0', draft: null, error: null, pendingCommit: null });
              }
              actions.updateSupply(next, action);
            }}
            mode="legacy" relicRetryHandlers={relicRetryHandlers}
            fromFormationOrigin={originState.kind === 'verified'}
            extraHasError={Boolean(activeSdropDraftError)}
            extraSection={
              <ProductionCivSupplySection
                ctx={ctx} config={config} selected={selected} ledger={ledgerVisible} netLedgerUnknown={Boolean(relicSurfaceState)}
                onSupply={(next, action) => {
                  if (action?.kind === 'supply-reset-all' || next?.enabled !== true) {
                    setSdropDraftState({ token: navResetToken, rawRate: '0', draft: null, error: null, pendingCommit: null });
                  }
                  actions.updateSupply(next, action);
                }}
                onToggleCivTech={actions.toggleTechWithSupply} mode="legacy"
                fromFormationOrigin={originState.kind === 'verified'}
                sdropDraftState={sdropDraftState}
                onSdropDraftStateChange={handleSdropDraftStateChange}
              />
            }
          />
          <ProductionTechs
            available={available} free={free} selected={techSelected} syncedSupplyTechs={syncedSupplyTechs}
            invalidTechNames={invalidTechNames} techNotice={actions.activeTechNotice}
            onSelectEco={(techs) => applyTechs(techs, techs.includes(506))} onClear={() => applyTechs([], true)}
            onRemoveInvalid={removeInvalidTechs} onToggle={actions.toggleTechWithSupply}
          />
        </div>
        <ProductionSummaryPanel
          config={config} result={result} errors={errors} fieldErrorTargets={fieldErrorTargets} relic={relic}
          relicReadiness={relicReadiness} relicSurfaceState={relicSurfaceState} relicRetryHandlers={relicRetryHandlers}
          frontlineEval={frontlineEval} netFrontlineDelta={netFrontlineDelta}
          stepDiff={stepHistory.stepDiff} stepAnnouncement={stepHistory.announcement} onUndoStep={stepHistory.undo}
          onJumpError={stepHistory.focusFieldTarget} onReturnEdit={handleReturnEdit} onClearInvalid={removeInvalidTechs}
          onResetSupply={() => actions.updateSupply({ ...DEFAULT_PRODUCTION_SUPPLY, enabled: true }, { kind: 'supply-reset-all' })}
          onResetAll={() => actions.applyGlobalUpdate({ ...DEFAULT_PRODUCTION }, { reset: true })}
        />
      </ToolGrid>
      <ProductionFooter config={config} result={result} related={related} relatedLayout={relatedLayout} />
    </section>
  );
}
