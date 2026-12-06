/** 单位详情首屏「实时战力画像」主工作卡编排壳（issue 1850 / issue 1932 / issue 1941）。 */
import { useMemo, useState } from 'react';
import { civByEn } from '../../../data';
import { militaryTechAge } from '../../../domain/availabilityAge';
import { applicableSimCostTechs, mergeSimCostTechs } from '../../../domain/simEffectiveCost';
import { baseStats, makeSimContext, simTechs, type SimRoute } from '../../../domain/simulator';
import type { Civ, Tech, Trees, Unit, UnitForm } from '../../../domain/types';
import { AGE_SHORT_ZH } from '../../../domain/ratings';
import {
  buildUnitCorePreview,
  resolveUnitCoreFullTechIds,
  unitCoreAvailableAges,
  unitCoreNaturalAge,
  type UnitCoreMode,
  type UnitCorePreviewResult,
} from '../../../domain/unitCorePreview';
import { buildSelectableTechGroups, buildUnitPortraitDps } from '../../../domain/unitPortrait';
import { AgeImg, CivIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import { radioKeyboard } from '../../../shared/ui/radioKeyboard';
import { openUnitCivFrom } from '../unitCivGuide';
import { computeTechToggleOutcome, splitTechsForTargetAge, type CivSwitchNotice } from '../unitCoreRoute';
import { FormDifference } from './UnitForms';
import { UnitCharge } from './UnitCharge';
import { UnitCoreBanner } from './UnitCoreBanners';
import { UnitCoreFooter } from './UnitCoreFooter';
import { UnitCoreLiveSummaryBar } from './UnitCoreLiveSummaryBar';
import { UnitCoreTechConfig } from './UnitCoreTechConfig';
import { UnitTransportCapacity } from './UnitTransportCapacity';
import { CatalogStats } from './unitDetailParts';
import './unit-core-preview.css';
import './unit-core-portrait.css';

const MODES: readonly { id: Exclude<UnitCoreMode, 'custom'>; label: string }[] = [
  { id: 'base', label: '基础属性' },
  { id: 'civ-bonus', label: '文明加成' },
  { id: 'full-tech', label: '帝王满科技' },
];
const ageShort = (age: number): string => AGE_SHORT_ZH[age as keyof typeof AGE_SHORT_ZH] ?? String(age);

export interface UnitCorePanelProps {
  u: Unit;
  owner: Unit;
  base: Unit;
  alternate: UnitForm | null;
  isE: boolean;
  context?: Civ;
  canTrain: boolean;
  invalidCombatProjection: boolean;
  route: SimRoute;
  techs: Tech[];
  techById: Record<number, Tech>;
  resources: { trees: Trees | null; treesPending: boolean; treesError: boolean; retryTrees: () => void };
  civSwitchNotice: CivSwitchNotice | null;
  onClearCivSwitchNotice: () => void;
  setCiv: (en: string) => void;
  syncCoreRoute: (civ: string, age: number, techIds: readonly number[]) => void;
  resetCoreToBase: (civ: string | null, isSingleCiv: boolean) => void;
  openSimWithPreset: (civ: string, age: number, techIds: readonly number[]) => void;
}

export function UnitCorePanel({
  u,
  owner,
  base,
  alternate,
  isE,
  context,
  canTrain,
  invalidCombatProjection,
  route,
  techs,
  techById,
  resources,
  civSwitchNotice,
  onClearCivSwitchNotice,
  setCiv,
  syncCoreRoute,
  resetCoreToBase,
  openSimWithPreset,
}: UnitCorePanelProps) {
  const [modeState, setModeState] = useState<{ familyId: number; mode: Exclude<UnitCoreMode, 'custom'> }>({ familyId: base.id, mode: 'base' });
  const [ageState, setAgeState] = useState<{ unitId: number; civ: string; age: number } | null>(null);
  const [zeroTechFullTieBreak, setZeroTechFullTieBreak] = useState<{ unitId: number; civ: string } | null>(null);
  const [localStatus, setLocalStatus] = useState<{ unitId: number; text: string } | null>(null);

  const isSingleCiv = Boolean(alternate) || u.civs.length === 1;
  const cannotTrain = !alternate && Boolean(context) && !canTrain;
  const effectiveCiv = cannotTrain ? null : isSingleCiv ? (u.civs[0] ?? null) : context && canTrain ? context.en : null;
  const lockedCiv = civByEn(isSingleCiv ? (u.civs[0] ?? '') : (effectiveCiv ?? '')) ?? null;
  const { trees, treesPending, treesError, retryTrees } = resources;
  const simCtx = useMemo(() => (trees ? makeSimContext(techs, trees) : null), [techs, trees]);
  const treesReady = Boolean(trees) && !treesPending && !treesError;
  const hasEncodedRoute = route.age !== undefined || route.ids.length > 0;
  const routeReady = hasEncodedRoute && Boolean(effectiveCiv) && !cannotTrain && treesReady && !invalidCombatProjection;
  const natAge = effectiveCiv ? unitCoreNaturalAge(effectiveCiv, owner) : Math.max(1, Math.min(4, owner.age));

  const fullTechIds = useMemo(
    () => (simCtx && effectiveCiv ? resolveUnitCoreFullTechIds(simCtx, u, owner, effectiveCiv) : []),
    [simCtx, u, owner, effectiveCiv],
  );
  const pool = useMemo(() => {
    if (!simCtx || !effectiveCiv) return null;
    const avail = simTechs(simCtx, u, effectiveCiv);
    const costTechs = u.formOrigin ? [] : applicableSimCostTechs(simCtx, u, effectiveCiv);
    const costIds = new Set(costTechs.map((item) => item.tech.id));
    const merged = mergeSimCostTechs(avail, costTechs);
    const selectableTechs = merged.filter((row) => row.ef !== null || costIds.has(row.t.id)).map((row) => row.t);
    return { avail, costTechs, selectableTechs, selectableIdSet: new Set(selectableTechs.map((t) => t.id)) };
  }, [simCtx, u, effectiveCiv]);

  const sameFamily = modeState.familyId === base.id;
  const tieBreakFull = Boolean(zeroTechFullTieBreak && effectiveCiv && zeroTechFullTieBreak.unitId === u.id && zeroTechFullTieBreak.civ === effectiveCiv);

  const routeIdsKey = route.ids.join(',');
  const resolved = useMemo(() => {
    if (invalidCombatProjection) {
      return { effectiveMode: 'base' as UnitCoreMode, activeAge: natAge, activeSelIds: [] as number[] };
    }
    if (routeReady && effectiveCiv && pool) {
      const nextAge = Math.max(natAge, Math.min(4, Math.floor(route.age ?? natAge)));
      const ids = [...new Set(route.ids)]
        .filter((id) => {
          const tech = techById[id];
          return Boolean(tech && pool.selectableIdSet.has(id) && militaryTechAge(effectiveCiv, id, tech.age) <= nextAge);
        })
        .sort((a, b) => a - b);
      let mode: UnitCoreMode;
      if (ids.length === 0) {
        mode = fullTechIds.length === 0 && nextAge === 4 && tieBreakFull ? 'full-tech' : 'civ-bonus';
      } else if (nextAge === 4 && fullTechIds.length > 0 && ids.length === fullTechIds.length && ids.every((id, i) => id === fullTechIds[i])) {
        mode = 'full-tech';
      } else {
        mode = 'custom';
      }
      return { effectiveMode: mode, activeAge: nextAge, activeSelIds: ids };
    }
    const mode: UnitCoreMode = sameFamily ? modeState.mode : 'base';
    const localAge = ageState && effectiveCiv && ageState.unitId === u.id && ageState.civ === effectiveCiv ? ageState.age : natAge;
    const nextAge = mode === 'full-tech' ? 4 : mode === 'base' ? natAge : Math.max(natAge, Math.min(4, Math.floor(localAge)));
    return { effectiveMode: mode, activeAge: nextAge, activeSelIds: mode === 'full-tech' ? fullTechIds : ([] as number[]) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [invalidCombatProjection, natAge, routeReady, effectiveCiv, pool, route.age, routeIdsKey, techById, fullTechIds, tieBreakFull, sameFamily, modeState.mode, ageState, u.id]);

  const { effectiveMode, activeAge, activeSelIds } = resolved;
  const previewReady = Boolean(effectiveCiv && simCtx) && treesReady && !cannotTrain && !invalidCombatProjection;
  const preview = useMemo<UnitCorePreviewResult | null>(() => {
    if (!previewReady || !effectiveCiv || !simCtx || effectiveMode === 'base') return null;
    return buildUnitCorePreview({ ctx: simCtx, unit: u, owner, civ: effectiveCiv, mode: effectiveMode, requestedAge: activeAge, selectedTechIds: activeSelIds });
  }, [previewReady, effectiveCiv, simCtx, u, owner, effectiveMode, activeAge, activeSelIds]);

  const baseStatSet = useMemo(() => baseStats(u), [u]);
  const summaryDps = useMemo(
    () => (preview ? preview.dps : buildUnitPortraitDps(u, baseStatSet, baseStatSet, undefined, false)),
    [preview, u, baseStatSet],
  );
  const configGroups = useMemo(() => {
    if (preview) return preview.selectableGroups;
    if (!pool || !effectiveCiv || !treesReady || cannotTrain || invalidCombatProjection) return [];
    return buildSelectableTechGroups(pool.avail, pool.costTechs, effectiveCiv, activeAge, new Set<number>());
  }, [preview, pool, effectiveCiv, treesReady, cannotTrain, invalidCombatProjection, activeAge]);
  const configAvailableAges = effectiveCiv ? unitCoreAvailableAges(natAge) : [];
  const totalSelectable = pool?.selectableTechs.length ?? 0;
  const selectedCount = preview ? preview.selectedTechIds.length : 0;

  const activeCivNotice = civSwitchNotice && civSwitchNotice.unitId === u.id && civSwitchNotice.civ === effectiveCiv ? civSwitchNotice.text : null;
  const activeLocalStatus = localStatus && localStatus.unitId === u.id ? localStatus.text : null;
  const statusMessage = activeCivNotice ?? activeLocalStatus;

  const clearNotices = () => {
    onClearCivSwitchNotice();
    setLocalStatus(null);
  };
  const announce = (text: string) => {
    onClearCivSwitchNotice();
    setLocalStatus({ unitId: u.id, text });
  };

  const selectMode = (target: Exclude<UnitCoreMode, 'custom'>) => {
    if (invalidCombatProjection && target !== 'base') return;
    clearNotices();
    if (target === 'base') {
      setZeroTechFullTieBreak(null);
      setModeState({ familyId: base.id, mode: 'base' });
      if (hasEncodedRoute) resetCoreToBase(effectiveCiv, isSingleCiv);
      return;
    }
    if (target === 'civ-bonus') {
      setZeroTechFullTieBreak(null);
      if (hasEncodedRoute && effectiveCiv && !cannotTrain) syncCoreRoute(effectiveCiv, activeAge, []);
      else setModeState({ familyId: base.id, mode: 'civ-bonus' });
      return;
    }
    setZeroTechFullTieBreak(fullTechIds.length === 0 && effectiveCiv ? { unitId: u.id, civ: effectiveCiv } : null);
    if (hasEncodedRoute && effectiveCiv && !cannotTrain && treesReady) syncCoreRoute(effectiveCiv, 4, fullTechIds);
    else setModeState({ familyId: base.id, mode: 'full-tech' });
  };

  const handleAgeChange = (targetAge: number) => {
    if (!effectiveCiv || cannotTrain || invalidCombatProjection || !treesReady) return;
    const clamped = Math.max(natAge, Math.min(4, Math.floor(targetAge)));
    if (hasEncodedRoute) {
      const { kept, message } = splitTechsForTargetAge(effectiveCiv, activeSelIds, clamped, techById);
      setZeroTechFullTieBreak(null);
      syncCoreRoute(effectiveCiv, clamped, kept);
      announce(message);
      return;
    }
    if (effectiveMode === 'full-tech') {
      if (clamped === 4) {
        onClearCivSwitchNotice();
        return;
      }
      const { kept, message } = splitTechsForTargetAge(effectiveCiv, fullTechIds, clamped, techById);
      setZeroTechFullTieBreak(null);
      syncCoreRoute(effectiveCiv, clamped, kept);
      announce(message);
      return;
    }
    if (effectiveMode === 'base') {
      setZeroTechFullTieBreak(null);
      setModeState({ familyId: base.id, mode: 'civ-bonus' });
      setAgeState({ unitId: u.id, civ: effectiveCiv, age: clamped });
      announce(`已切至${ageShort(clamped)}时代（文明加成 · 0 项手选科技）`);
      return;
    }
    setAgeState({ unitId: u.id, civ: effectiveCiv, age: clamped });
    clearNotices();
  };

  const handleToggleTech = (techId: number) => {
    if (!effectiveCiv || cannotTrain || invalidCombatProjection || !treesReady || !pool) return;
    const currentSel = new Set<number>(effectiveMode === 'base' ? [] : activeSelIds);
    const outcome = computeTechToggleOutcome(effectiveCiv, techId, currentSel, activeAge, pool.selectableTechs, techById);
    if (!outcome) return;
    setZeroTechFullTieBreak(null);
    syncCoreRoute(effectiveCiv, outcome.nextAge, outcome.sortedNext);
    announce(outcome.message);
  };

  const handleReset = () => {
    if (!effectiveCiv || cannotTrain || invalidCombatProjection || !treesReady) return;
    setZeroTechFullTieBreak(null);
    if (hasEncodedRoute) syncCoreRoute(effectiveCiv, natAge, []);
    else {
      setModeState({ familyId: base.id, mode: 'civ-bonus' });
      setAgeState({ unitId: u.id, civ: effectiveCiv, age: natAge });
    }
    announce(`已重置为${civByEn(effectiveCiv)?.zh ?? effectiveCiv}${ageShort(natAge)}时代（0 项手选科技）`);
  };

  const guided = effectiveMode !== 'base' && !effectiveCiv && !cannotTrain && !invalidCombatProjection;
  const needTrees = (effectiveMode !== 'base' || hasEncodedRoute) && Boolean(effectiveCiv) && !cannotTrain && !invalidCombatProjection;
  const canReset = Boolean(
    effectiveCiv &&
      !cannotTrain &&
      !invalidCombatProjection &&
      treesReady &&
      (effectiveMode === 'custom' || effectiveMode === 'full-tech' || (effectiveMode === 'civ-bonus' && activeAge !== natAge) || Boolean(activeCivNotice)),
  );

  const modePill =
    effectiveMode === 'custom' ? (
      <span className="ud-core-mode-pill is-custom" data-t="unit-core-mode-pill">
        自选配置 · 已选 <span className="num nw">{selectedCount} 项</span>
      </span>
    ) : effectiveMode === 'full-tech' ? (
      <span className="ud-core-mode-pill" data-t="unit-core-mode-pill">
        帝王满科技 · <span className="num nw">{preview?.sources.appliedTechs.length ?? fullTechIds.length} 项</span>
      </span>
    ) : effectiveMode === 'civ-bonus' && preview ? (
      <span className="ud-core-mode-pill" data-t="unit-core-mode-pill">
        {ageShort(preview.activeAge)} · <span className="num nw">0 科技</span>
      </span>
    ) : (
      <span className="ud-core-mode-pill" data-t="unit-core-mode-pill">
        目录基础值
      </span>
    );

  return (
    <div className="ud-stats">
      <div className="ud-core-head">
        <div className="ud-core-title-group">
          <h2 id="unit-core-title" tabIndex={-1}>
            实时战力画像
          </h2>
          {lockedCiv ? (
            isSingleCiv ? (
              <span className="ud-core-civ-badge" data-t="unit-core-civ-badge">
                <CivIcon c={lockedCiv} alt="" />
                <span>{lockedCiv.zh}</span>
              </span>
            ) : (
              <button
                type="button"
                className="ud-core-civ-badge is-clickable"
                data-t="unit-core-civ-badge"
                onClick={(event) => openUnitCivFrom('unit-core-title', event.currentTarget)}
              >
                <CivIcon c={lockedCiv} alt="" />
                <span>{lockedCiv.zh}</span>
                <Icon name="chevron-down" />
              </button>
            )
          ) : null}
          {modePill}
        </div>
        <div className="ud-core-modes" role="radiogroup" aria-label="属性视图模式" data-t="unit-core-modes" onKeyDown={radioKeyboard}>
          {MODES.map((mode, idx) => {
            const checked = effectiveMode === mode.id;
            const disabled = invalidCombatProjection && mode.id !== 'base';
            const tabIndex = checked || (effectiveMode === 'custom' && idx === 0 && !disabled) ? 0 : -1;
            return (
              <button
                type="button"
                role="radio"
                aria-checked={checked}
                tabIndex={tabIndex}
                disabled={disabled}
                data-mode={mode.id}
                data-value={mode.id}
                className={checked ? 'is-on' : undefined}
                key={mode.id}
                onClick={() => selectMode(mode.id)}
              >
                {mode.label}
              </button>
            );
          })}
        </div>
      </div>

      <UnitCoreBanner
        u={u}
        isSingleCiv={isSingleCiv}
        context={context}
        cannotTrain={cannotTrain}
        invalidCombatProjection={invalidCombatProjection}
        guided={guided}
        needTrees={needTrees}
        treesReady={treesReady}
        treesPending={treesPending}
        treesError={treesError}
        retryTrees={retryTrees}
        setCiv={setCiv}
      />
      {preview?.mode === 'full-tech' && preview.fullTechSummary && (
        <div className="ud-core-subbar is-full" data-t="unit-core-full-bar">
          <AgeImg age={4} className="ud-core-age-ico" />
          {preview.fullTechSummary.hasTechs ? (
            <span>
              帝王时代 · 已计入{preview.civZh}全部 <span className="num nw">{preview.fullTechSummary.techCount} 项</span>生效科技（
              {preview.fullTechSummary.qualifier}）
            </span>
          ) : (
            <span>{preview.fullTechSummary.text}</span>
          )}
        </div>
      )}

      <div className={invalidCombatProjection ? 'ud-portrait-body is-invalid' : 'ud-portrait-body'}>
        <CatalogStats
          u={u}
          base={base}
          elite={isE && !alternate}
          meleeForm={Boolean(alternate) && alternate?.kind !== 'barrage'}
          preview={preview ?? undefined}
          showRadar={!invalidCombatProjection}
        />

        {!invalidCombatProjection && (
          <>
            <UnitCoreLiveSummaryBar
              civZh={lockedCiv?.zh ?? null}
              activeAge={preview ? preview.activeAge : null}
              selectedCount={selectedCount}
              dps={summaryDps}
              preview={preview}
              baseStats={baseStatSet}
              onJumpRadar={() => document.getElementById('unit-core-radar')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
            />
            <UnitCoreTechConfig
              u={u}
              isSingleCiv={isSingleCiv}
              effectiveCiv={lockedCiv}
              cannotTrain={cannotTrain}
              treesReady={treesReady}
              treesPending={treesPending}
              treesError={treesError}
              availableAges={configAvailableAges}
              activeAge={activeAge}
              selectableGroups={configGroups}
              selectedCount={selectedCount}
              totalSelectable={totalSelectable}
              canReset={canReset}
              statusMessage={statusMessage}
              onChangeAge={handleAgeChange}
              onToggleTech={handleToggleTech}
              onReset={handleReset}
              onPickCiv={(trigger) => openUnitCivFrom('unit-core-title', trigger)}
            />
          </>
        )}
      </div>

      {alternate ? (
        <FormDifference owner={owner} form={alternate} />
      ) : (
        <>
          <UnitTransportCapacity unit={u} civ={context} />
          <UnitCharge unit={u} base={isE ? base : undefined} />
        </>
      )}
      {preview && (
        <UnitCoreFooter preview={preview} multiCiv={!isSingleCiv} onOpenSim={() => openSimWithPreset(preview.civ, preview.activeAge, preview.simTechIds)} />
      )}
    </div>
  );
}
