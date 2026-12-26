import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useNavigationType } from 'react-router-dom';
import type { Core } from '../../data';
import { isRamUnitId, parseRamGarrisonCount } from '../../domain/ramGarrison';
import {
  calculateSiege,
  decideSiegeCanonical,
  decodeSiegeWithTrim,
  defaultSiegeTargetAge,
  encodeSiege,
  isSiegeSelectableUnit,
  minSiegeAttackerAge,
  normalizeSiegeConfig,
  parseSiegeBudgetInput,
  parseSiegeCountInput,
  siegeArmorTechs,
  siegeAttackerTechs,
  siegeUnitCounter,
  SIEGE_MAX_COUNT,
  type SiegeAgeAdjustment,
  type SiegeConfig,
  type SiegeTargetAge,
  type SiegeUnitParamIssue,
} from '../../domain/siege';
import type { SiegeBudgetBreakableRow, SiegeBudgetUnbreakableRow } from '../../domain/siegeBudgetCompare';
import { buildSiegeDuelHref } from '../../domain/siegeDuelLink';
import { hasGarrisonHealing } from '../../domain/garrisonHealingData';
import type { Trees } from '../../domain/types';
import { useCoreTreesContext } from '../../shared/hooks/useCoreTreesContext';
import { CalculatorPageShell } from '../../shared/ui/CalculatorPageShell';
import { Icon } from '../../shared/ui/Icon';
import { focusCalculatorControl, ManualShareLink, useMediaQuery } from '../../shared/ui/ToolShell';
import { useShareLink } from '../../shared/ui/useShareLink';
import { SiegeAttackerPanel } from './SiegeAttackerPanel';
import { BudgetChunkBoundary, SiegeErrorSummary, SiegeInvalidCard } from './SiegeChrome';
import { SiegeCompareTable } from './SiegeCompareTable';
import {
  describeSiegeIncomingSource,
  resolveSiegeInterval,
  siegeArmorEmptyNote,
  siegeCivNote,
  siegeConditionSummary,
  siegeSharePolicy,
  siegeTargetAgeNote,
  siegeTechsHint,
  siegeUrlNoticeLines,
  tractionSiegeTechHint,
} from './siegeDisplay';
import { SiegeResultCard } from './SiegeResultCard';
import { buildSiegeGarNotice } from './SiegeRamGarrisonField';
import { SiegeTargetPanel } from './SiegeTargetPanel';
import './siege.css';

interface DraftState {
  search: string;
  fromSearch?: string;
  value: string;
}

interface TrimNoticeState {
  search: string;
  techIds: number[];
  armorIds: number[];
}

interface UrlNoticeState {
  search: string;
  unitIssue: SiegeUnitParamIssue;
  aageAdjusted: SiegeAgeAdjustment | null;
}

const SIEGE_HEADER = {
  title: '攻城拆建筑',
  description: '按轮次估算拆除用时，换建筑或训练预算再对照。',
};

const loadBudgetCompare = () => import('./SiegeBudgetCompare').then((m) => ({ default: m.SiegeBudgetCompare }));
const LazySiegeBudgetCompare = lazy(loadBudgetCompare);

const syncDraft = (draft: DraftState | null, changed: boolean, navType: string, search: string): DraftState | null =>
  changed ? (navType === 'REPLACE' && draft?.search === search ? { search, value: draft.value } : null) : draft;
const readDraft = (draft: DraftState | null, search: string) =>
  draft && (draft.search === search || draft.fromSearch === search) ? draft.value : null;
const makeDraft = (search: string, currentSearch: string, value: string): DraftState =>
  search !== currentSearch ? { search, fromSearch: currentSearch, value } : { search, value };

export default function Siege() {
  const { context, error, retry } = useCoreTreesContext();

  useEffect(() => {
    if (context) void loadBudgetCompare().catch(() => {});
  }, [context]);

  if (!context || error) {
    return (
      <CalculatorPageShell
        className="siege-page"
        loadingTestId="siege-loading"
        header={SIEGE_HEADER}
        loadState={
          error
            ? {
                status: 'error',
                title: '计算资料加载失败',
                message: '已保留当前条件。重新加载后再计算和分享。',
                retryLabel: '重新加载',
                onRetry: retry,
                testId: 'siege-load-error',
              }
            : { status: 'loading', label: '正在加载计算资料', skeleton: false, testId: 'siege-loading' }
        }
      />
    );
  }
  return <SiegeTool core={context.core} trees={context.trees} />;
}

function SiegeTool({ core, trees }: { core: Core; trees: Trees }) {
  const location = useLocation();
  const navigate = useNavigate();
  const navigationType = useNavigationType();
  const isCompactLayout = useMediaQuery('(max-width: 1023px)');

  const catalog = useMemo(() => ({ ...core, trees }), [core, trees]);
  const gctx = useMemo(() => ({ core, trees }), [core, trees]);
  const selectableUnits = useMemo(
    () => core.units.filter(isSiegeSelectableUnit).map((unit) => ({ u: unit })),
    [core.units],
  );
  const decoded = useMemo(() => decodeSiegeWithTrim(location.search, catalog), [location.search, catalog]);
  const config = decoded.config;
  const u = core.unitById[config.unit]!;
  const b = core.buildingById[config.bldg]!;
  const defaultBage = defaultSiegeTargetAge(u);
  const defaultAage = minSiegeAttackerAge(u, config.civ);
  const canonical = '?' + encodeSiege(config, defaultBage, defaultAage);

  const [observed, setObserved] = useState({ key: location.key, search: location.search });
  const [countDraft, setCountDraft] = useState<DraftState | null>(() =>
    decoded.invalidCountRaw !== null ? makeDraft(canonical, location.search, decoded.invalidCountRaw) : null,
  );
  const [budgetDraft, setBudgetDraft] = useState<DraftState | null>(null);
  const [garDraft, setGarDraft] = useState<DraftState | null>(null);
  const [trimNotice, setTrimNotice] = useState<TrimNoticeState | null>(null);
  const [garNotice, setGarNotice] = useState<{ search: string; text: string } | null>(() => buildSiegeGarNotice(decoded, canonical));
  const [urlNotice, setUrlNotice] = useState<UrlNoticeState | null>(() =>
    decoded.unitIssue === 'invalid-format' || decoded.unitIssue === 'unknown-id' || decoded.aageAdjusted !== null
      ? { search: canonical, unitIssue: decoded.unitIssue, aageAdjusted: decoded.aageAdjusted }
      : null,
  );
  const [incomingRawSearch, setIncomingRawSearch] = useState<string | null>(location.search);
  const [conditionsOpen, setConditionsOpen] = useState(false);
  const [filterRevision, setFilterRevision] = useState(0);
  const [budgetRetryKey, setBudgetRetryKey] = useState(0);

  const lastEditedIdRef = useRef<string | null>(null);
  const condToggleBtnRef = useRef<HTMLButtonElement>(null);

  const locationChanged = observed.key !== location.key || observed.search !== location.search;
  const nextExternalCountDraft =
    locationChanged && navigationType !== 'REPLACE'
      ? decoded.invalidCountRaw !== null
        ? makeDraft(canonical, location.search, decoded.invalidCountRaw)
        : null
      : null;
  const syncedDraft =
    locationChanged && navigationType !== 'REPLACE'
      ? nextExternalCountDraft
      : syncDraft(countDraft, locationChanged, navigationType, location.search);
  const syncedBudgetDraft = syncDraft(budgetDraft, locationChanged, navigationType, location.search);
  const syncedGarDraft = syncDraft(garDraft, locationChanged, navigationType, location.search);
  const syncedGarNotice = locationChanged
    ? navigationType === 'REPLACE' && garNotice?.search === location.search
      ? garNotice
      : buildSiegeGarNotice(decoded, canonical)
    : garNotice;
  const syncedTrimNotice = locationChanged
    ? navigationType === 'REPLACE' && trimNotice?.search === location.search
      ? trimNotice
      : null
    : trimNotice;
  const hasNewUrlNotice =
    decoded.unitIssue === 'invalid-format' || decoded.unitIssue === 'unknown-id' || decoded.aageAdjusted !== null;
  const syncedUrlNotice = locationChanged
    ? navigationType === 'REPLACE' && urlNotice?.search === location.search
      ? urlNotice
      : hasNewUrlNotice
        ? { search: canonical, unitIssue: decoded.unitIssue, aageAdjusted: decoded.aageAdjusted }
        : null
    : urlNotice;

  if (locationChanged) {
    setObserved({ key: location.key, search: location.search });
    if (syncedDraft !== countDraft) setCountDraft(syncedDraft);
    if (syncedBudgetDraft !== budgetDraft) setBudgetDraft(syncedBudgetDraft);
    if (syncedGarDraft !== garDraft) setGarDraft(syncedGarDraft);
    if (syncedGarNotice !== garNotice) setGarNotice(syncedGarNotice);
    if (syncedTrimNotice !== trimNotice) setTrimNotice(syncedTrimNotice);
    if (syncedUrlNotice !== urlNotice) setUrlNotice(syncedUrlNotice);
    if (navigationType !== 'REPLACE') setIncomingRawSearch(location.search);
  }
  const hasUrlTrim = decoded.trimmedTechs.length > 0 || decoded.trimmedArmor.length > 0;
  if (!locationChanged && hasUrlTrim && canonical !== location.search && trimNotice?.search !== canonical) {
    setTrimNotice({ search: canonical, techIds: decoded.trimmedTechs, armorIds: decoded.trimmedArmor });
  }
  if (!locationChanged && hasNewUrlNotice && canonical !== location.search && urlNotice?.search !== canonical) {
    setUrlNotice({ search: canonical, unitIssue: decoded.unitIssue, aageAdjusted: decoded.aageAdjusted });
  }

  const activeDraft = readDraft(syncedDraft, location.search);
  const isCountInvalid = activeDraft !== null;
  const activeBudgetDraft = readDraft(syncedBudgetDraft, location.search);
  const isBudgetInvalid = activeBudgetDraft !== null;
  const activeGarDraft = readDraft(syncedGarDraft, location.search);
  const isGarInvalid = activeGarDraft !== null && isRamUnitId(config.unit);

  useEffect(() => {
    if (decideSiegeCanonical(window.location.hash, canonical).kind === 'replace') {
      navigate({ pathname: '/siege', search: canonical }, { replace: true });
    }
  }, [canonical, location.search, navigate]);

  const share = useShareLink({
    stateKey: JSON.stringify([canonical, activeDraft, activeBudgetDraft, filterRevision]),
    successMessage: '链接已复制。',
    failureMessage: '自动复制失败，请手动复制下方完整链接。',
  });

  const attackerTechs = useMemo(() => siegeAttackerTechs(u, config.civ, catalog, config.aage), [u, config.civ, catalog, config.aage]);
  const armorTechs = useMemo(() => siegeArmorTechs(b, config.dciv, catalog), [b, config.dciv, catalog]);
  const result = isCountInvalid || isGarInvalid ? null : calculateSiege(u, b, config.n, config.civ, config.armor, config.techs, catalog, config.bage, config.aage, config.dciv, config.gar);
  const resultCode = result && !result.verified ? result.code : undefined;
  const interval = useMemo(
    () => (result?.verified ? resolveSiegeInterval(u, b, config, result, catalog) : null),
    [u, b, config, result, catalog],
  );
  const duelHref = useMemo(
    () =>
      buildSiegeDuelHref({
        result,
        isCountInvalid,
        unit: u,
        building: b,
        count: config.n,
        attackerCiv: config.civ,
        attackerAge: config.aage,
        attackerTechs: config.techs,
        defenderCiv: config.dciv,
        defenderAge: config.bage,
        defenderArmorTechs: config.armor,
        gctx,
        trees,
      }),
    [result, isCountInvalid, u, b, config, gctx, trees],
  );

  const counter = siegeUnitCounter(u);
  const isTraction = u.id === 1942;
  const civNote = siegeCivNote(u, config.civ, attackerTechs, config.techs);
  const techsHint = isTraction ? tractionSiegeTechHint(attackerTechs, config.techs) : siegeTechsHint(u, attackerTechs, core.techById);
  const targetAgeNote = useMemo(() => siegeTargetAgeNote(b), [b]);
  const conditions = siegeConditionSummary(u, config.civ, attackerTechs, config.techs, armorTechs, config.armor, core.techById, config.bage, config.aage, config.dciv);
  const attackTechNames = attackerTechs.filter((t) => config.techs.includes(t.id)).map((t) => t.zh);
  const armorTechNames = armorTechs.filter((t) => config.armor.includes(t.id)).map((t) => core.techById[t.id]!.zh);
  const trimmedTechIds = syncedTrimNotice?.search === location.search ? syncedTrimNotice.techIds : undefined;
  const trimmedArmorIds = syncedTrimNotice?.search === location.search ? syncedTrimNotice.armorIds : undefined;
  const urlNoticeLines = useMemo(() => {
    const base =
      syncedUrlNotice && syncedUrlNotice.search === location.search
        ? siegeUrlNoticeLines(u, syncedUrlNotice.unitIssue, syncedUrlNotice.aageAdjusted)
        : [];
    const garLine = syncedGarNotice && syncedGarNotice.search === location.search ? syncedGarNotice.text : null;
    return garLine ? [...base, garLine] : base;
  }, [syncedUrlNotice, syncedGarNotice, location.search, u]);
  const sourceNote = incomingRawSearch !== null ? describeSiegeIncomingSource(incomingRawSearch, config, counter).text : null;
  const sharePolicy = siegeSharePolicy({ isCountInvalid: isCountInvalid || isGarInvalid, isBudgetInvalid, result, ready: true });

  const update = (patch: Partial<SiegeConfig>) => {
    setIncomingRawSearch(null);
    const nextUnit = core.unitById[patch.unit ?? config.unit] ?? u;
    const nextCiv = patch.civ ?? config.civ;
    const nextMinAage = minSiegeAttackerAge(nextUnit, nextCiv);
    // issue 2613：换兵保留守方时代与仍合法的攻方时代，仅按新条件裁剪失效科技。
    const nextBage = patch.bage ?? config.bage;
    const nextAage = Math.max(nextMinAage, patch.aage ?? config.aage) as SiegeTargetAge;
    const nextDecoded = normalizeSiegeConfig({ ...config, ...patch, aage: nextAage, bage: nextBage }, catalog);
    const next = nextDecoded.config;
    const resolvedNextUnit = core.unitById[next.unit] ?? nextUnit;
    const nextSearch = '?' + encodeSiege(next, defaultSiegeTargetAge(resolvedNextUnit), minSiegeAttackerAge(resolvedNextUnit, next.civ));

    if (patch.n !== undefined) setCountDraft(null);
    else if (activeDraft !== null) setCountDraft(makeDraft(nextSearch, location.search, activeDraft));
    if (patch.budget !== undefined) setBudgetDraft(null);
    else if (activeBudgetDraft !== null) setBudgetDraft(makeDraft(nextSearch, location.search, activeBudgetDraft));
    if (patch.gar !== undefined || (patch.unit !== undefined && !isRamUnitId(resolvedNextUnit.id))) setGarDraft(null);
    else if (activeGarDraft !== null && isRamUnitId(resolvedNextUnit.id)) setGarDraft(makeDraft(nextSearch, location.search, activeGarDraft));
    if (garNotice) setGarNotice(null);
    if (nextDecoded.trimmedTechs.length > 0 || nextDecoded.trimmedArmor.length > 0) {
      setTrimNotice({ search: nextSearch, techIds: nextDecoded.trimmedTechs, armorIds: nextDecoded.trimmedArmor });
    } else if (trimNotice) setTrimNotice(null);
    if (urlNotice) setUrlNotice(null);
    if (nextSearch !== location.search) navigate({ pathname: '/siege', search: nextSearch }, { replace: true });
  };

  const onCountChange = (raw: string) => {
    setIncomingRawSearch(null);
    const parsed = parseSiegeCountInput(raw);
    if (parsed === null) setCountDraft(makeDraft(canonical, location.search, raw));
    else update({ n: parsed });
  };

  const onBudgetChange = (raw: string) => {
    setIncomingRawSearch(null);
    const parsed = parseSiegeBudgetInput(raw);
    if (parsed === null) setBudgetDraft(makeDraft(canonical, location.search, raw));
    else update({ budget: parsed });
  };

  const onGarInputChange = (raw: string) => {
    setIncomingRawSearch(null);
    const parsed = parseRamGarrisonCount(raw);
    if (parsed === null) setGarDraft(makeDraft(canonical, location.search, raw));
    else update({ gar: parsed });
  };

  const handleApplyBudgetRow = (row: SiegeBudgetBreakableRow | SiegeBudgetUnbreakableRow) =>
    update({ unit: row.unitId, n: row.count, civ: row.repCiv, aage: row.attackerAge, techs: [...row.techIds], bage: config.bage, gar: 0 });

  const openUnitPicker = useCallback(() => {
    const trigger = document.getElementById('siege-unit');
    if (trigger instanceof HTMLButtonElement) {
      trigger.scrollIntoView({ block: 'center', behavior: 'auto' });
      trigger.focus({ preventScroll: true });
      trigger.click();
    }
  }, []);

  const handleReselectUnit = useCallback(() => {
    lastEditedIdRef.current = 'siege-unit';
    if (isCompactLayout && !conditionsOpen) {
      setConditionsOpen(true);
      requestAnimationFrame(() => requestAnimationFrame(openUnitPicker));
    } else openUnitPicker();
  }, [isCompactLayout, conditionsOpen, openUnitPicker]);

  const handleFocusTarget = useCallback(
    (fieldId: 'siege-building' | 'siege-defender-civ') => {
      lastEditedIdRef.current = fieldId;
      if (isCompactLayout && !conditionsOpen) {
        setConditionsOpen(true);
        requestAnimationFrame(() => focusCalculatorControl(fieldId));
      } else focusCalculatorControl(fieldId);
    },
    [isCompactLayout, conditionsOpen],
  );

  const focusConditionTarget = useCallback(() => {
    const ids = [
      isCountInvalid ? 'siege-count' : '',
      isBudgetInvalid && !isCountInvalid ? 'sbg-budget' : '',
      ...(resultCode === 'untrainable' ? ['siege-civ', 'siege-unit'] : []),
      ...(resultCode === 'unbuildable' ? ['siege-building', 'siege-defender-civ'] : []),
      lastEditedIdRef.current ?? '',
      'siege-unit',
    ];
    for (const id of ids) {
      if (id && focusCalculatorControl(id)) return;
    }
  }, [isBudgetInvalid, isCountInvalid, resultCode]);

  const handleOpenOrReturnConditions = () => {
    if (isBudgetInvalid && !isCountInvalid) {
      focusCalculatorControl('sbg-budget');
      return;
    }
    if (isCompactLayout && !conditionsOpen) {
      setConditionsOpen(true);
      requestAnimationFrame(() => focusConditionTarget());
    } else focusConditionTarget();
  };

  const handleCollapseConditions = () => {
    setConditionsOpen(false);
    requestAnimationFrame(() => {
      condToggleBtnRef.current?.scrollIntoView({ block: 'nearest', behavior: 'auto' });
      condToggleBtnRef.current?.focus({ preventScroll: true });
    });
  };

  const resultHeadingId = isCountInvalid ? 'siege-invalid-title' : result?.verified ? 'siege-result-title' : 'siege-unverified-why';
  const handleJumpToResult = useCallback(() => {
    focusCalculatorControl(resultHeadingId, { block: 'start' });
  }, [resultHeadingId]);

  const showCompareTable = !isCountInvalid && !isGarInvalid && Boolean(result?.verified || resultCode === 'unbuildable' || resultCode === 'unbreakable');
  const hasPauseError = isCountInvalid || isGarInvalid || isBudgetInvalid || resultCode === 'untrainable' || resultCode === 'unbuildable';
  const condBtnLabel = conditionsOpen ? '回到条件' : hasPauseError ? '修正条件' : '调整条件';

  const actionsSlot = (
    <div className="siege-actions-wrap ds-stack-sm">
      <div className="siege-actions ds-row-wrap">
        <button
          type="button"
          className={sharePolicy.mode === 'disabled' ? 'siege-action-btn' : 'siege-action-btn is-primary'}
          disabled={sharePolicy.mode === 'disabled'}
          data-testid="siege-share-btn"
          onClick={() => {
            if (sharePolicy.mode !== 'disabled') void share.copy(`${window.location.href.split('#')[0]}#/siege${canonical}`);
          }}
        >
          <Icon name={share.copied ? 'check' : 'copy'} />
          <span>{share.copied ? '链接已复制' : sharePolicy.buttonLabel}</span>
        </button>
        {isCompactLayout && (
          <button
            ref={condToggleBtnRef}
            type="button"
            className="siege-action-btn"
            data-testid="siege-conditions-toggle"
            aria-expanded={conditionsOpen}
            aria-controls="siege-conditions-drawer"
            onClick={handleOpenOrReturnConditions}
          >
            <Icon name="filter" />
            <span>{condBtnLabel}</span>
          </button>
        )}
      </div>
      {sharePolicy.hint && <p className="siege-note siege-share-hint" data-testid="siege-share-hint">{sharePolicy.hint}</p>}
      {share.status && <p className="siege-note siege-share-status" data-testid="siege-share-status" {...share.statusProps}>{share.status}</p>}
      {share.manualLink && (
        <div className="siege-share">
          <ManualShareLink label={sharePolicy.manualLabel} value={share.manualLink} className="siege-field" />
        </div>
      )}
    </div>
  );

  const resultBlock = (
    <div className="siege-output-main">
      {urlNoticeLines.length > 0 && (
        <div className="siege-url-notice" role="status" aria-live="polite" data-testid="siege-url-notice">
          <Icon name="info" />
          <div className="siege-url-notice-lines">
            {urlNoticeLines.map((line) => (
              <p key={line}>{line}</p>
            ))}
          </div>
        </div>
      )}
      {isCountInvalid || isGarInvalid ? (
        <SiegeInvalidCard actionsSlot={actionsSlot} />
      ) : (
        result && (
          <SiegeResultCard
            u={u} b={b} config={config} counter={counter} result={result} interval={interval} conditions={conditions}
            attackTechNames={attackTechNames} armorTechNames={armorTechNames} sourceNote={sourceNote} duelHref={duelHref}
            actionsSlot={actionsSlot} traction={isTraction} onReselectUnit={handleReselectUnit}
            onClearCiv={() => update({ civ: '' })} onFocusTarget={handleFocusTarget}
          />
        )
      )}
    </div>
  );

  const compactDrawerButtons = (btnClass: string, primaryJump = false, withTestId = false) => (
    <>
      <button type="button" className={primaryJump ? `${btnClass} is-primary` : btnClass} onClick={handleJumpToResult}>
        <Icon name="arrow-up" /><span>看结果</span>
      </button>
      <button type="button" className={btnClass} data-testid={withTestId ? 'siege-conditions-collapse' : undefined} onClick={handleCollapseConditions}>
        <Icon name="chevron-up" /><span>收起条件</span>
      </button>
    </>
  );

  const conditionsBlock = (
    <div id="siege-conditions-drawer" className="siege-inputs" data-testid="siege-conditions-form">
      {isCompactLayout && (
        <div className="siege-drawer-bar ds-row-wrap-between">
          <span className="siege-drawer-title">编辑攻守条件</span>
          <div className="ds-row-sm">{compactDrawerButtons('siege-mini-btn', false, true)}</div>
        </div>
      )}
      <SiegeAttackerPanel
        unit={u} selectableUnits={selectableUnits} techById={core.techById} config={config} counter={counter}
        countInputValue={activeDraft ?? String(config.n)} isCountInvalid={isCountInvalid}
        garInputValue={activeGarDraft ?? String(config.gar)} isGarInvalid={isGarInvalid}
        civNote={civNote}
        attackerTechs={attackerTechs} attackTechNames={attackTechNames} techsHint={techsHint} trimmedTechIds={trimmedTechIds}
        onUnitChange={(unit) => update({ unit })} onCountInputChange={onCountChange}
        onCountChange={(value) => update({ n: Math.max(1, Math.min(SIEGE_MAX_COUNT, value)) })}
        onGarInputChange={onGarInputChange}
        onGarChange={(gar) => update({ gar })}
        onCivChange={(civ) => update({ civ })} onAttackerAgeChange={(aage) => update({ aage })} onTechsChange={(techs) => update({ techs })}
        onFieldTouch={(id) => { lastEditedIdRef.current = id; }}
      />
      <SiegeTargetPanel
        buildings={core.buildings} selectedBuilding={b} defenderCiv={config.dciv} targetAge={config.bage}
        targetAgeNote={targetAgeNote} emptyArmorNote={siegeArmorEmptyNote(u, b, config.dciv)} armorTechs={armorTechs}
        selectedArmor={config.armor} armorTechNames={armorTechNames} trimmedArmorIds={trimmedArmorIds} techById={core.techById}
        onBuildingChange={(bldg) => update({ bldg })} onDefenderCivChange={(dciv) => update({ dciv })}
        onTargetAgeChange={(bage) => update({ bage })} onArmorChange={(armor) => update({ armor })}
        onFieldTouch={(id) => { lastEditedIdRef.current = id; }}
      />
      {isCompactLayout && <div className="siege-drawer-foot ds-row-wrap-between">{compactDrawerButtons('siege-action-btn', true)}</div>}
    </div>
  );

  const compareBlock = showCompareTable ? (
    <SiegeCompareTable
      unit={u} counter={counter} config={config} buildingById={core.buildingById} techById={core.techById}
      catalog={catalog} currentGameSeconds={result?.verified ? result.gameSeconds : null}
      hitsLabel={isTraction ? '齐射' : '轮'} integerZeroReal={isTraction} onSelectBuilding={(bldg) => update({ bldg })}
    />
  ) : null;

  return (
    <CalculatorPageShell
      className="siege-page"
      pageTestId="siege-page"
      header={SIEGE_HEADER}
      banners={<SiegeErrorSummary isCountInvalid={isCountInvalid} isBudgetInvalid={isBudgetInvalid} />}
      gridClassName="siege-tool-grid"
      gridChildren={
        isCompactLayout ? (
          <>
            {resultBlock}
            {conditionsOpen && conditionsBlock}
            {compareBlock}
          </>
        ) : (
          <>
            {conditionsBlock}
            <div className="siege-output">
              {resultBlock}
              {compareBlock}
            </div>
          </>
        )
      }
      afterGrid={
        <BudgetChunkBoundary retryKey={budgetRetryKey} onRetry={() => setBudgetRetryKey((n) => n + 1)}>
          <Suspense
            fallback={
              <section className="siege-panel sbg-section ds-card-lg siege-load-card" aria-label="同预算换攻方" aria-busy="true">
                <p className="ds-row"><Icon name="clock" /><span>正在加载计算资料</span></p>
              </section>
            }
          >
            <LazySiegeBudgetCompare
              config={config} targetBuilding={b}
              targetHpFallback={result?.verified ? result.targetHp : result?.unbreakable ? result.unbreakable.targetHp : null}
              armorTechNames={armorTechNames} catalog={catalog}
              budgetInputValue={activeBudgetDraft ?? String(config.budget)}
              isBudgetInvalid={isBudgetInvalid} isCountInvalid={isCountInvalid}
              mainGameSeconds={!isCountInvalid && result?.verified ? result.gameSeconds : null}
              onBudgetChange={onBudgetChange} onBudgetChip={(budget) => update({ budget })}
              onApplyRow={handleApplyBudgetRow} onFilterChange={() => setFilterRevision((n) => n + 1)}
              onJumpToResult={handleJumpToResult}
            />
          </Suspense>
        </BudgetChunkBoundary>
      }
      footer={{
        related: {
          label: '相关工具',
          links: [
            { to: `/unit/${u.id}`, label: `查看${u.zh}详情` },
            { to: `/building/${b.id}`, label: `查看${b.zh}详情` },
            {
              to: hasGarrisonHealing(b.id)
                ? (() => {
                    const q = new URLSearchParams({ tab: 'garrison', gmode: 'heal' });
                    if (config.dciv && b.civs.includes(config.dciv)) q.set('civ', config.dciv);
                    if (config.bage) q.set('age', String(config.bage));
                    return `/building/${b.id}?${q.toString()}`;
                  })()
                : '/building/82?tab=garrison&gmode=heal',
              label: '建筑驻军回血',
              spanFull: true,
            },
          ],
        },
        notes: (
          <details className="siege-model-details ds-disclosure" data-testid="siege-model-details">
            <summary>
              <span>模型说明</span>
              <Icon name="chevron-down" className="ic ds-disclosure-chevron" />
            </summary>
            <p>
              固定数据版本：DE Update {__DATA_SOURCES__.patch.build}。按理想射击间隔与完整命中逐轮求解，首轮在 t = 0 发生，游戏秒 = (轮数 − 1) × 间隔，现实秒按标准 1.7 倍速换算。
            </p>
            <p>不含行军走位、打包或展开切换、攻击前摇、弹道飞行时间、村民维修与敌方反击。可驻军的防御建筑和港口均按未驻军计算，分享链接不含驻军信息。</p>
            <p><Link className="ulink" to="/about-data">查看本站数据来源</Link></p>
          </details>
        ),
      }}
    />
  );
}
