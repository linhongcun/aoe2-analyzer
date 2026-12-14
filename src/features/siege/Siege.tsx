import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useNavigationType } from 'react-router-dom';
import { coreCache, loadCore, loadTrees, treesCache, type Core } from '../../data';
import {
  calculateSiege,
  decideSiegeCanonical,
  decodeSiegeWithTrim,
  defaultSiegeAttackerAge,
  defaultSiegeTargetAge,
  encodeSiege,
  normalizeSiegeConfig,
  parseSiegeBudgetInput,
  parseSiegeCountInput,
  siegeArmorTechs,
  siegeAttackerTechs,
  siegeUnitCounter,
  SIEGE_MAX_COUNT,
  type SiegeConfig,
  type SiegeTargetAge,
} from '../../domain/siege';
import type { SiegeBudgetBreakableRow, SiegeBudgetUnbreakableRow } from '../../domain/siegeBudgetCompare';
import type { Trees } from '../../domain/types';
import { Icon } from '../../shared/ui/Icon';
import { ToolPageHeader } from '../../shared/ui/ToolPageHeader';
import { ManualShareLink, ToolGrid, useMediaQuery } from '../../shared/ui/ToolShell';
import { useShareLink } from '../../shared/ui/useShareLink';
import { SiegeAttackerPanel } from './SiegeAttackerPanel';
import { BudgetChunkBoundary, SiegeErrorSummary, SiegeInvalidCard, SiegeLoadingShell, SiegePageFooter } from './SiegeChrome';
import { SiegeCompareTable } from './SiegeCompareTable';
import { SiegeResultCard } from './SiegeResultCard';
import { SiegeTargetPanel } from './SiegeTargetPanel';
import { TractionSiegeResult } from './TractionSiegeResult';
import {
  describeSiegeIncomingSource,
  resolveSiegeInterval,
  siegeArmorEmptyNote,
  siegeCivNote,
  siegeConditionSummary,
  siegeSharePolicy,
  siegeTargetAgeNote,
  siegeTechsHint,
  tractionSiegeTechHint,
} from './siegeDisplay';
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

const loadBudgetCompare = () => import('./SiegeBudgetCompare').then((m) => ({ default: m.SiegeBudgetCompare }));
const LazySiegeBudgetCompare = lazy(loadBudgetCompare);

const syncDraft = (draft: DraftState | null, changed: boolean, navType: string, search: string): DraftState | null =>
  changed ? (navType === 'REPLACE' && draft?.search === search ? { search, value: draft.value } : null) : draft;
const readDraft = (draft: DraftState | null, search: string) =>
  draft && (draft.search === search || draft.fromSearch === search) ? draft.value : null;
const makeDraft = (search: string, currentSearch: string, value: string): DraftState =>
  search !== currentSearch ? { search, fromSearch: currentSearch, value } : { search, value };

export default function Siege() {
  const [data, setData] = useState<{ core: Core | null; trees: Trees | null; error: boolean }>(() => ({
    core: coreCache,
    trees: treesCache,
    error: false,
  }));
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (data.core && data.trees) {
      void loadBudgetCompare().catch(() => {});
      return;
    }
    let alive = true;
    Promise.all([loadCore(), loadTrees()])
      .then(([core, trees]) => {
        if (alive) setData({ core, trees, error: false });
      })
      .catch(() => {
        if (alive) setData((prev) => ({ ...prev, error: true }));
      });
    return () => {
      alive = false;
    };
  }, [attempt, data.core, data.trees]);

  if (!data.core || !data.trees) {
    return (
      <SiegeLoadingShell
        error={data.error}
        onRetry={() => {
          setData({ core: coreCache, trees: treesCache, error: false });
          setAttempt((n) => n + 1);
        }}
      />
    );
  }
  return <SiegeTool core={data.core} trees={data.trees} />;
}

function SiegeTool({ core, trees }: { core: Core; trees: Trees }) {
  const location = useLocation();
  const navigate = useNavigate();
  const navigationType = useNavigationType();
  const isCompactLayout = useMediaQuery('(max-width: 1023px)');

  const catalog = useMemo(() => ({ ...core, trees }), [core, trees]);
  const decoded = useMemo(() => decodeSiegeWithTrim(location.search, catalog), [location.search, catalog]);
  const config = decoded.config;
  const u = core.unitById[config.unit]!;
  const b = core.buildingById[config.bldg]!;
  const defaultBage = defaultSiegeTargetAge(u);
  const defaultAage = defaultSiegeAttackerAge(u);
  const canonical = '?' + encodeSiege(config, defaultBage, defaultAage);

  const [observed, setObserved] = useState({ key: location.key, search: location.search });
  const [countDraft, setCountDraft] = useState<DraftState | null>(null);
  const [budgetDraft, setBudgetDraft] = useState<DraftState | null>(null);
  const [trimNotice, setTrimNotice] = useState<TrimNoticeState | null>(null);
  const [incomingRawSearch, setIncomingRawSearch] = useState<string | null>(location.search);
  const [conditionsOpen, setConditionsOpen] = useState(false);
  const [filterRevision, setFilterRevision] = useState(0);
  const [budgetRetryKey, setBudgetRetryKey] = useState(0);
  const [garrison, setGarrison] = useState(false);

  const lastEditedIdRef = useRef<string | null>(null);
  const condToggleBtnRef = useRef<HTMLButtonElement>(null);

  const locationChanged = observed.key !== location.key || observed.search !== location.search;
  const syncedDraft = syncDraft(countDraft, locationChanged, navigationType, location.search);
  const syncedBudgetDraft = syncDraft(budgetDraft, locationChanged, navigationType, location.search);
  const syncedTrimNotice = locationChanged ? (navigationType === 'REPLACE' && trimNotice?.search === location.search ? trimNotice : null) : trimNotice;

  if (locationChanged) {
    setObserved({ key: location.key, search: location.search });
    if (syncedDraft !== countDraft) setCountDraft(syncedDraft);
    if (syncedBudgetDraft !== budgetDraft) setBudgetDraft(syncedBudgetDraft);
    if (syncedTrimNotice !== trimNotice) setTrimNotice(syncedTrimNotice);
    if (navigationType !== 'REPLACE') setIncomingRawSearch(location.search);
  }
  const hasUrlTrim = decoded.trimmedTechs.length > 0 || decoded.trimmedArmor.length > 0;
  if (!locationChanged && hasUrlTrim && canonical !== location.search && trimNotice?.search !== canonical) {
    setTrimNotice({ search: canonical, techIds: decoded.trimmedTechs, armorIds: decoded.trimmedArmor });
  }

  const activeDraft = readDraft(syncedDraft, location.search);
  const isCountInvalid = activeDraft !== null;
  const activeBudgetDraft = readDraft(syncedBudgetDraft, location.search);
  const isBudgetInvalid = activeBudgetDraft !== null;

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
  const result = isCountInvalid ? null : calculateSiege(u, b, config.n, config.civ, config.armor, config.techs, catalog, config.bage, config.aage, config.dciv);
  const resultCode = result && !result.verified ? result.code : undefined;
  const interval = useMemo(
    () => (result?.verified ? resolveSiegeInterval(u, b, config, result, catalog) : null),
    [u, b, config, result, catalog],
  );

  const counter = siegeUnitCounter(u.id);
  const isTraction = u.id === 1942;
  const civNote = siegeCivNote(u, config.civ, attackerTechs, config.techs);
  const techsHint = isTraction ? tractionSiegeTechHint(attackerTechs, config.techs) : siegeTechsHint(u, attackerTechs, core.techById);
  const targetAgeNote = useMemo(() => siegeTargetAgeNote(b), [b]);
  const conditions = siegeConditionSummary(u, config.civ, attackerTechs, config.techs, armorTechs, config.armor, core.techById, config.bage, config.aage, config.dciv);
  const attackTechNames = attackerTechs.filter((t) => config.techs.includes(t.id)).map((t) => t.zh);
  const armorTechNames = armorTechs.filter((t) => config.armor.includes(t.id)).map((t) => core.techById[t.id]!.zh);
  const trimmedTechIds = syncedTrimNotice?.search === location.search ? syncedTrimNotice.techIds : undefined;
  const trimmedArmorIds = syncedTrimNotice?.search === location.search ? syncedTrimNotice.armorIds : undefined;
  const sourceNote = incomingRawSearch !== null ? describeSiegeIncomingSource(incomingRawSearch, config, counter).text : null;
  const sharePolicy = siegeSharePolicy({ isCountInvalid, isBudgetInvalid, result, ready: true });

  const update = (patch: Partial<SiegeConfig>) => {
    setIncomingRawSearch(null);
    const nextUnit = core.unitById[patch.unit ?? config.unit] ?? u;
    const nextDefaultBage = defaultSiegeTargetAge(nextUnit);
    const nextDefaultAage = defaultSiegeAttackerAge(nextUnit);
    const unitChanged = patch.unit !== undefined && patch.unit !== config.unit;
    const nextBage = patch.bage ?? (unitChanged && config.bage === defaultBage ? nextDefaultBage : config.bage);
    const nextAage = (
      patch.aage !== undefined ? Math.max(nextDefaultAage, patch.aage) : unitChanged && config.aage === defaultAage ? nextDefaultAage : Math.max(nextDefaultAage, config.aage)
    ) as SiegeTargetAge;
    const nextDecoded = normalizeSiegeConfig({ ...config, ...patch, aage: nextAage, bage: nextBage }, catalog);
    const next = nextDecoded.config;
    const resolvedNextUnit = core.unitById[next.unit] ?? nextUnit;
    const nextSearch = '?' + encodeSiege(next, defaultSiegeTargetAge(resolvedNextUnit), defaultSiegeAttackerAge(resolvedNextUnit));

    if (patch.n !== undefined) setCountDraft(null);
    else if (activeDraft !== null) setCountDraft(makeDraft(nextSearch, location.search, activeDraft));
    if (patch.budget !== undefined) setBudgetDraft(null);
    else if (activeBudgetDraft !== null) setBudgetDraft(makeDraft(nextSearch, location.search, activeBudgetDraft));
    if (nextDecoded.trimmedTechs.length > 0 || nextDecoded.trimmedArmor.length > 0) {
      setTrimNotice({ search: nextSearch, techIds: nextDecoded.trimmedTechs, armorIds: nextDecoded.trimmedArmor });
    } else if (trimNotice) setTrimNotice(null);
    if (next.bldg !== config.bldg) setGarrison(false);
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

  const handleApplyBudgetRow = (row: SiegeBudgetBreakableRow | SiegeBudgetUnbreakableRow) =>
    update({ unit: row.unitId, n: row.count, civ: row.repCiv, aage: row.attackerAge, techs: [...row.techIds], bage: config.bage });

  const focusFieldById = useCallback((id: string) => {
    const el = document.getElementById(id);
    if (!el) return false;
    const focusable = el.matches('input, select, button, textarea, [tabindex]')
      ? (el as HTMLElement)
      : el.querySelector<HTMLElement>('input:not(:disabled), select:not(:disabled), button:not(:disabled)');
    const target = focusable ?? (el as HTMLElement);
    target.scrollIntoView({ block: 'center', behavior: 'auto' });
    target.focus({ preventScroll: true });
    return true;
  }, []);

  const focusConditionTarget = useCallback(() => {
    if (isCountInvalid && focusFieldById('siege-count')) return;
    if (isBudgetInvalid && !isCountInvalid && focusFieldById('sbg-budget')) return;
    if (resultCode === 'untrainable' && (focusFieldById('siege-civ') || focusFieldById('siege-unit'))) return;
    if (resultCode === 'unbuildable' && (focusFieldById('siege-building') || focusFieldById('siege-defender-civ'))) return;
    if (lastEditedIdRef.current && focusFieldById(lastEditedIdRef.current)) return;
    focusFieldById('siege-count');
  }, [focusFieldById, isBudgetInvalid, isCountInvalid, resultCode]);

  const handleOpenOrReturnConditions = () => {
    if (isBudgetInvalid && !isCountInvalid) {
      focusFieldById('sbg-budget');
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
    const target = document.getElementById(resultHeadingId);
    if (!target) return;
    target.scrollIntoView({ block: 'start', behavior: 'auto' });
    target.focus({ preventScroll: true });
  }, [resultHeadingId]);

  const showCompareTable = !isCountInvalid && Boolean(result?.verified || resultCode === 'unbuildable' || resultCode === 'unbreakable');
  const hasPauseError = isCountInvalid || isBudgetInvalid || resultCode === 'untrainable' || resultCode === 'unbuildable';
  const condBtnLabel = conditionsOpen ? '回到条件' : hasPauseError ? '修正条件' : '调整条件';

  const actionsSlot = (
    <div className="siege-actions-wrap">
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
      {sharePolicy.hint && (
        <p className="siege-note siege-share-hint" data-testid="siege-share-hint">
          {sharePolicy.hint}
        </p>
      )}
      {share.status && (
        <p className="siege-note siege-share-status" data-testid="siege-share-status" {...share.statusProps}>
          {share.status}
        </p>
      )}
      {share.manualLink && (
        <div className="siege-share">
          <ManualShareLink label={sharePolicy.manualLabel} value={share.manualLink} className="siege-field" />
        </div>
      )}
    </div>
  );

  const resultBlock = (
    <div className="siege-output-main">
      {u.id === 331 && (
        <p className="siege-note siege-treb-note" data-t="trebuchet-siege">
          按展开态持续攻击；不含打包／展开切换，耗时待确认。
        </p>
      )}
      {isCountInvalid ? (
        <SiegeInvalidCard actionsSlot={actionsSlot} />
      ) : (
        result &&
        (isTraction ? (
          <TractionSiegeResult
            u={u}
            b={b}
            config={config}
            counter={counter}
            result={result}
            interval={interval}
            attackTechNames={attackTechNames}
            armorTechNames={armorTechNames}
            sourceNote={sourceNote}
            actionsSlot={actionsSlot}
          />
        ) : (
          <SiegeResultCard
            u={u}
            b={b}
            config={config}
            counter={counter}
            result={result}
            interval={interval}
            conditions={conditions}
            attackTechNames={attackTechNames}
            armorTechNames={armorTechNames}
            sourceNote={sourceNote}
            actionsSlot={actionsSlot}
          />
        ))
      )}
    </div>
  );

  const conditionsBlock = (
    <div id="siege-conditions-drawer" className="siege-inputs" data-testid="siege-conditions-form">
      {isCompactLayout && (
        <div className="siege-drawer-bar ds-row-wrap-between">
          <span className="siege-drawer-title">编辑攻守条件</span>
          <div className="ds-row-sm">
            <button type="button" className="siege-mini-btn" onClick={handleJumpToResult}>
              <Icon name="arrow-up" />
              <span>看结果</span>
            </button>
            <button type="button" className="siege-mini-btn" data-testid="siege-conditions-collapse" onClick={handleCollapseConditions}>
              <Icon name="chevron-up" />
              <span>收起条件</span>
            </button>
          </div>
        </div>
      )}
      <SiegeAttackerPanel
        unit={u}
        unitById={core.unitById}
        techById={core.techById}
        fam={core.fam}
        config={config}
        counter={counter}
        countInputValue={activeDraft ?? String(config.n)}
        isCountInvalid={isCountInvalid}
        civNote={civNote}
        attackerTechs={attackerTechs}
        attackTechNames={attackTechNames}
        techsHint={techsHint}
        trimmedTechIds={trimmedTechIds}
        onUnitChange={(unit) => update({ unit })}
        onCountInputChange={onCountChange}
        onCountChange={(value) => update({ n: Math.max(1, Math.min(SIEGE_MAX_COUNT, value)) })}
        onCivChange={(civ) => update({ civ })}
        onAttackerAgeChange={(aage) => update({ aage })}
        onTechsChange={(techs) => update({ techs })}
        onFieldTouch={(id) => {
          lastEditedIdRef.current = id;
        }}
      />
      <SiegeTargetPanel
        buildings={core.buildings}
        selectedBuilding={b}
        defenderCiv={config.dciv}
        targetAge={config.bage}
        targetAgeNote={targetAgeNote}
        emptyArmorNote={siegeArmorEmptyNote(u, b, config.dciv)}
        armorTechs={armorTechs}
        selectedArmor={config.armor}
        armorTechNames={armorTechNames}
        trimmedArmorIds={trimmedArmorIds}
        techById={core.techById}
        garrison={garrison}
        onBuildingChange={(bldg) => update({ bldg })}
        onDefenderCivChange={(dciv) => update({ dciv })}
        onTargetAgeChange={(bage) => update({ bage })}
        onArmorChange={(armor) => update({ armor })}
        onGarrisonChange={setGarrison}
        onFieldTouch={(id) => {
          lastEditedIdRef.current = id;
        }}
      />
      {isCompactLayout && (
        <div className="siege-drawer-foot ds-row-wrap-between">
          <button type="button" className="siege-action-btn is-primary" onClick={handleJumpToResult}>
            <Icon name="arrow-up" />
            <span>看结果</span>
          </button>
          <button type="button" className="siege-action-btn" onClick={handleCollapseConditions}>
            <Icon name="chevron-up" />
            <span>收起条件</span>
          </button>
        </div>
      )}
    </div>
  );

  const compareBlock = showCompareTable ? (
    <SiegeCompareTable
      unit={u}
      counter={counter}
      config={config}
      buildingById={core.buildingById}
      techById={core.techById}
      catalog={catalog}
      currentGameSeconds={result?.verified ? result.gameSeconds : null}
      hitsLabel={isTraction ? '齐射' : '轮'}
      integerZeroReal={isTraction}
      onSelectBuilding={(bldg) => update({ bldg })}
    />
  ) : null;

  return (
    <section className="pane siege-page" data-testid="siege-page">
      <ToolPageHeader kicker="SIEGE CALCULATOR" title="攻城拆建筑" description="按轮次估算拆除用时，换建筑或训练预算再对照。" />
      <SiegeErrorSummary isCountInvalid={isCountInvalid} isBudgetInvalid={isBudgetInvalid} />

      <ToolGrid className="siege-tool-grid">
        {isCompactLayout ? (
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
        )}
      </ToolGrid>

      <BudgetChunkBoundary retryKey={budgetRetryKey} onRetry={() => setBudgetRetryKey((n) => n + 1)}>
        <Suspense
          fallback={
            <section className="siege-panel sbg-section ds-panel siege-load-card" aria-label="同预算换攻方" aria-busy="true">
              <p className="ds-row">
                <Icon name="clock" />
                <span>正在加载计算资料</span>
              </p>
            </section>
          }
        >
          <LazySiegeBudgetCompare
            config={config}
            targetBuilding={b}
            targetHpFallback={result?.verified ? result.targetHp : result?.unbreakable ? result.unbreakable.targetHp : null}
            armorTechNames={armorTechNames}
            catalog={catalog}
            budgetInputValue={activeBudgetDraft ?? String(config.budget)}
            isBudgetInvalid={isBudgetInvalid}
            isCountInvalid={isCountInvalid}
            mainGameSeconds={!isCountInvalid && result?.verified ? result.gameSeconds : null}
            onBudgetChange={onBudgetChange}
            onBudgetChip={(budget) => update({ budget })}
            onApplyRow={handleApplyBudgetRow}
            onFilterChange={() => setFilterRevision((n) => n + 1)}
            onJumpToResult={handleJumpToResult}
          />
        </Suspense>
      </BudgetChunkBoundary>

      <SiegePageFooter u={u} b={b} />
    </section>
  );
}
