/** 单位详情页「实时战力画像」与右栏「交互配置」共享的纯状态控制器（issue 1941 / issue 1956）。 */
import { useMemo, useState } from 'react';
import { civByEn } from '../../data';
import { militaryTechAge } from '../../domain/availabilityAge';
import { applicableSimCostTechs, mergeSimCostTechs } from '../../domain/simEffectiveCost';
import { baseStats, makeSimContext, simTechs, type SimRoute } from '../../domain/simulator';
import type { Civ, StatSet, Tech, Trees, Unit, UnitForm } from '../../domain/types';
import { AGE_SHORT_ZH } from '../../domain/ratings';
import {
  buildUnitCorePreview,
  resolveUnitCoreFullTechIds,
  unitCoreAvailableAges,
  unitCoreNaturalAge,
  type UnitCoreMode,
  type UnitCorePreviewResult,
} from '../../domain/unitCorePreview';
import { buildSelectableTechGroups, buildUnitPortraitDps, type UnitCoreSelectableGroup, type UnitPortraitDpsView } from '../../domain/unitPortrait';
import { computeTechToggleOutcome, splitTechsForTargetAge, type CivSwitchNotice } from './unitCoreRoute';

const EMPTY_TECHS: Tech[] = [];
const EMPTY_TECH_MAP: Record<number, Tech> = {};
const EMPTY_IDS: readonly number[] = [];
const ageShort = (age: number): string => AGE_SHORT_ZH[age as keyof typeof AGE_SHORT_ZH] ?? String(age);

export interface UseUnitCoreStateInput {
  readonly u: Unit | undefined;
  readonly owner: Unit | undefined;
  readonly base: Unit | undefined;
  readonly alternate: UnitForm | null;
  readonly context: Civ | undefined;
  readonly canTrain: boolean;
  readonly invalidCombatProjection: boolean;
  readonly route: SimRoute | null;
  readonly techs: Tech[] | undefined;
  readonly techById: Record<number, Tech> | undefined;
  readonly resources: { trees: Trees | null; treesPending: boolean; treesError: boolean };
  readonly civSwitchNotice: CivSwitchNotice | null;
  readonly onClearCivSwitchNotice: () => void;
  readonly syncCoreRoute: (civ: string, age: number, techIds: readonly number[]) => void;
  readonly resetCoreToBase: (civ: string | null, isSingleCiv: boolean) => void;
}

export interface UnitCoreStateResult {
  readonly isSingleCiv: boolean;
  readonly cannotTrain: boolean;
  readonly effectiveCiv: string | null;
  readonly lockedCiv: Civ | null;
  readonly treesReady: boolean;
  readonly hasEncodedRoute: boolean;
  readonly natAge: number;
  readonly fullTechIds: readonly number[];
  readonly effectiveMode: UnitCoreMode;
  readonly activeAge: number;
  readonly activeSelIds: readonly number[];
  readonly preview: UnitCorePreviewResult | null;
  readonly baseStatSet: StatSet | null;
  readonly summaryDps: UnitPortraitDpsView | null;
  readonly configGroups: readonly UnitCoreSelectableGroup[];
  readonly configAvailableAges: readonly number[];
  readonly totalSelectable: number;
  readonly selectedCount: number;
  readonly statusMessage: string | null;
  readonly guided: boolean;
  readonly needTrees: boolean;
  readonly canReset: boolean;
  readonly showLiveSummary: boolean;
  readonly selectMode: (target: Exclude<UnitCoreMode, 'custom'>) => void;
  readonly handleAgeChange: (targetAge: number) => void;
  readonly handleToggleTech: (techId: number) => void;
  readonly handleReset: () => void;
  readonly clearLocalStatus: () => void;
}

export function useUnitCoreState({
  u,
  owner,
  base,
  alternate,
  context,
  canTrain,
  invalidCombatProjection,
  route,
  techs,
  techById,
  resources,
  civSwitchNotice,
  onClearCivSwitchNotice,
  syncCoreRoute,
  resetCoreToBase,
}: UseUnitCoreStateInput): UnitCoreStateResult {
  const [modeState, setModeState] = useState<{ familyId: number; mode: Exclude<UnitCoreMode, 'custom'> }>({
    familyId: base?.id ?? -1,
    mode: 'base',
  });
  const [ageState, setAgeState] = useState<{ unitId: number; civ: string; age: number } | null>(null);
  const [zeroTechFullTieBreak, setZeroTechFullTieBreak] = useState<{ unitId: number; civ: string } | null>(null);
  const [localStatus, setLocalStatus] = useState<{ unitId: number; civ: string; text: string } | null>(null);

  const unitId = u?.id ?? -1;
  const baseId = base?.id ?? -1;
  const safeTechs = techs ?? EMPTY_TECHS;
  const safeTechById = techById ?? EMPTY_TECH_MAP;
  const routeIds = route?.ids ?? EMPTY_IDS;
  const routeAge = route?.age;

  const isSingleCiv = Boolean(alternate) || (u?.civs.length ?? 0) === 1;
  const cannotTrain = Boolean(u) && !alternate && Boolean(context) && !canTrain;
  const effectiveCiv = !u || cannotTrain ? null : isSingleCiv ? (u.civs[0] ?? null) : context && canTrain ? context.en : null;
  const lockedCiv = civByEn(isSingleCiv ? (u?.civs[0] ?? '') : (effectiveCiv ?? '')) ?? null;
  const { trees, treesPending, treesError } = resources;
  const simCtx = useMemo(() => (trees ? makeSimContext(safeTechs, trees) : null), [safeTechs, trees]);
  const treesReady = Boolean(trees) && !treesPending && !treesError;
  const hasEncodedRoute = routeAge !== undefined || routeIds.length > 0;
  const routeReady = hasEncodedRoute && Boolean(effectiveCiv) && !cannotTrain && treesReady && !invalidCombatProjection;
  const natAge = owner ? (effectiveCiv ? unitCoreNaturalAge(effectiveCiv, owner) : Math.max(1, Math.min(4, owner.age))) : 1;

  const fullTechIds = useMemo(
    () => (simCtx && u && owner && effectiveCiv ? resolveUnitCoreFullTechIds(simCtx, u, owner, effectiveCiv) : []),
    [simCtx, u, owner, effectiveCiv],
  );
  const pool = useMemo(() => {
    if (!simCtx || !u || !effectiveCiv) return null;
    const avail = simTechs(simCtx, u, effectiveCiv);
    const costTechs = u.formOrigin ? [] : applicableSimCostTechs(simCtx, u, effectiveCiv);
    const costIds = new Set(costTechs.map((item) => item.tech.id));
    const merged = mergeSimCostTechs(avail, costTechs);
    const selectableTechs = merged.filter((row) => row.ef !== null || costIds.has(row.t.id)).map((row) => row.t);
    return { avail, costTechs, selectableTechs, selectableIdSet: new Set(selectableTechs.map((t) => t.id)) };
  }, [simCtx, u, effectiveCiv]);

  const sameFamily = Boolean(base) && modeState.familyId === baseId;
  const tieBreakFull = Boolean(zeroTechFullTieBreak && effectiveCiv && zeroTechFullTieBreak.unitId === unitId && zeroTechFullTieBreak.civ === effectiveCiv);

  const routeIdsKey = routeIds.join(',');
  const resolved = useMemo(() => {
    if (!u || invalidCombatProjection) {
      return { effectiveMode: 'base' as UnitCoreMode, activeAge: natAge, activeSelIds: [] as number[] };
    }
    if (routeReady && effectiveCiv && pool) {
      const nextAge = Math.max(natAge, Math.min(4, Math.floor(routeAge ?? natAge)));
      const ids = [...new Set(routeIds)]
        .filter((id) => {
          const tech = safeTechById[id];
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
    const localAge = ageState && effectiveCiv && ageState.unitId === unitId && ageState.civ === effectiveCiv ? ageState.age : natAge;
    const nextAge = mode === 'full-tech' ? 4 : mode === 'base' ? natAge : Math.max(natAge, Math.min(4, Math.floor(localAge)));
    return { effectiveMode: mode, activeAge: nextAge, activeSelIds: mode === 'full-tech' ? fullTechIds : ([] as number[]) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    u,
    invalidCombatProjection,
    natAge,
    routeReady,
    effectiveCiv,
    pool,
    routeAge,
    routeIdsKey,
    safeTechById,
    fullTechIds,
    tieBreakFull,
    sameFamily,
    modeState.mode,
    ageState,
    unitId,
  ]);

  const { effectiveMode, activeAge, activeSelIds } = resolved;
  const previewReady = Boolean(u && owner && effectiveCiv && simCtx) && treesReady && !cannotTrain && !invalidCombatProjection;
  const preview = useMemo<UnitCorePreviewResult | null>(() => {
    if (!previewReady || !u || !owner || !effectiveCiv || !simCtx || effectiveMode === 'base') return null;
    return buildUnitCorePreview({
      ctx: simCtx,
      unit: u,
      owner,
      civ: effectiveCiv,
      mode: effectiveMode,
      requestedAge: activeAge,
      selectedTechIds: activeSelIds,
    });
  }, [previewReady, u, owner, effectiveCiv, simCtx, effectiveMode, activeAge, activeSelIds]);

  const baseStatSet = useMemo(() => (u ? baseStats(u) : null), [u]);
  const summaryDps = useMemo(
    () => (u && baseStatSet ? (preview ? preview.dps : buildUnitPortraitDps(u, baseStatSet, baseStatSet, undefined, false)) : null),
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

  const activeCivNotice =
    !cannotTrain && effectiveCiv && civSwitchNotice && civSwitchNotice.unitId === unitId && civSwitchNotice.civ === effectiveCiv ? civSwitchNotice.text : null;
  const activeLocalStatus =
    !cannotTrain && effectiveCiv && localStatus && localStatus.unitId === unitId && localStatus.civ === effectiveCiv ? localStatus.text : null;
  const statusMessage = cannotTrain || !effectiveCiv ? null : (activeCivNotice ?? activeLocalStatus);

  const clearLocalStatus = () => setLocalStatus(null);
  const clearNotices = () => {
    onClearCivSwitchNotice();
    setLocalStatus(null);
  };
  const announce = (text: string) => {
    onClearCivSwitchNotice();
    if (!u || cannotTrain || !effectiveCiv) {
      setLocalStatus(null);
      return;
    }
    setLocalStatus({ unitId: u.id, civ: effectiveCiv, text });
  };

  const selectMode = (target: Exclude<UnitCoreMode, 'custom'>) => {
    if (!u || !base) return;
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
    if (!u || !base || !effectiveCiv || cannotTrain || invalidCombatProjection || !treesReady) return;
    const clamped = Math.max(natAge, Math.min(4, Math.floor(targetAge)));
    if (hasEncodedRoute) {
      const { kept, message } = splitTechsForTargetAge(effectiveCiv, activeSelIds, clamped, safeTechById);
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
      const { kept, message } = splitTechsForTargetAge(effectiveCiv, fullTechIds, clamped, safeTechById);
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
    if (!u || !effectiveCiv || cannotTrain || invalidCombatProjection || !treesReady || !pool) return;
    const currentSel = new Set<number>(effectiveMode === 'base' ? [] : activeSelIds);
    const outcome = computeTechToggleOutcome(effectiveCiv, techId, currentSel, activeAge, pool.selectableTechs, safeTechById);
    if (!outcome) return;
    setZeroTechFullTieBreak(null);
    syncCoreRoute(effectiveCiv, outcome.nextAge, outcome.sortedNext);
    announce(outcome.message);
  };

  const handleReset = () => {
    if (!u || !base || !effectiveCiv || cannotTrain || invalidCombatProjection || !treesReady) return;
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
  const showLiveSummary = Boolean(effectiveCiv && !cannotTrain && !invalidCombatProjection);

  return {
    isSingleCiv,
    cannotTrain,
    effectiveCiv,
    lockedCiv,
    treesReady,
    hasEncodedRoute,
    natAge,
    fullTechIds,
    effectiveMode,
    activeAge,
    activeSelIds,
    preview,
    baseStatSet,
    summaryDps,
    configGroups,
    configAvailableAges,
    totalSelectable,
    selectedCount,
    statusMessage,
    guided,
    needTrees,
    canReset,
    showLiveSummary,
    selectMode,
    handleAgeChange,
    handleToggleTech,
    handleReset,
    clearLocalStatus,
  };
}
