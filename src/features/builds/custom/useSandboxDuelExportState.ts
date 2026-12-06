/**
 * 沙盘导出至单位 PK 预览确认层的完整状态机钩子（issue 1959）。
 * 覆盖首帧惰性初始时刻与对手时代同步、切时刻/切文明陈旧选择清理、超 3 种/超 200 状态与复制链接反馈。
 */
import { useEffect, useMemo, useState } from 'react';
import type { Core } from '../../../data';
import type { BuildTimeline } from '../../../domain/buildSim';
import { mixedDataVersion } from '../../../domain/mixedDuelParams';
import {
  buildSandboxDuelExport,
  defaultOpponentForAge,
  describeStartingScoutControl,
  extractTimelineKeyNodes,
  findDefaultSnapshotSec,
  findFirstCombatUnitTime,
  formatSandboxClock,
  listOpponentCombatUnits,
  parseSandboxTimeInput,
  timelineEndSec,
  type BenchmarkOpponentPreset,
} from '../../../domain/sandboxDuelExport';
import { extractSandboxSnapshotAt, type SandboxSnapshotLookup } from '../../../domain/sandboxSnapshot';
import { makeSimContext } from '../../../domain/simulator';
import type { Trees } from '../../../domain/types';
import { useShareLink } from '../../../shared/ui/useShareLink';
import { DATA_SOURCES } from '../../../shared/utils/dataInfo';
import type { OpponentDraftState } from './SandboxDuelOpponentCard';

export interface SandboxDuelExportStateInput {
  readonly mode: 'ab' | 'single';
  readonly core: Core;
  readonly trees: Trees;
  readonly lookup: SandboxSnapshotLookup;
  readonly timelineA: BuildTimeline;
  readonly civA: string;
  readonly timelineB?: BuildTimeline | null;
  readonly civB?: string;
  readonly initialSec?: number;
}

interface SideOverrideState {
  readonly civOverride?: string;
  readonly selectedUnitIds?: readonly number[];
  readonly rowOrder?: readonly number[];
  readonly capMode: 'scale' | 'manual';
  readonly manualQtyByUnitId: Readonly<Record<number, string>>;
}

const EMPTY_OVERRIDE: SideOverrideState = { capMode: 'scale', manualQtyByUnitId: {} };
const clampSec = (sec: number, maxSec: number) => Math.max(0, Math.min(maxSec, Math.round(sec * 10) / 10));

function resolveModalInitialSec(params: SandboxDuelExportStateInput & { readonly maxSec: number }): number {
  const { mode, initialSec, maxSec, core, trees, lookup, timelineA, civA, timelineB, civB } = params;
  if (initialSec !== undefined && Number.isFinite(initialSec)) return clampSec(initialSec, maxSec);
  if (mode === 'ab' && timelineB) {
    const hasA = findFirstCombatUnitTime(timelineA, { core, trees, civ: civA, lookup }) !== null;
    const hasB = findFirstCombatUnitTime(timelineB, { core, trees, civ: civB, lookup }) !== null;
    const raw =
      hasA && hasB
        ? Math.max(findDefaultSnapshotSec(timelineA, { core, trees, civ: civA, lookup }), findDefaultSnapshotSec(timelineB, { core, trees, civ: civB, lookup }))
        : hasA
          ? findDefaultSnapshotSec(timelineA, { core, trees, civ: civA, lookup })
          : hasB
            ? findDefaultSnapshotSec(timelineB, { core, trees, civ: civB, lookup })
            : maxSec;
    return clampSec(raw, maxSec);
  }
  return clampSec(findDefaultSnapshotSec(timelineA, { core, trees, civ: civA, lookup }), maxSec);
}

function reconcileSideOverrides(prev: SideOverrideState, nextEligibleIds: ReadonlySet<number>): SideOverrideState {
  const nextSelected = prev.selectedUnitIds?.filter((id) => nextEligibleIds.has(id));
  const nextOrder = prev.rowOrder?.filter((id) => nextEligibleIds.has(id));
  const nextManual: Record<number, string> = {};
  for (const [k, v] of Object.entries(prev.manualQtyByUnitId)) {
    const uid = Number(k);
    if (nextEligibleIds.has(uid)) nextManual[uid] = v;
  }
  return {
    ...prev,
    selectedUnitIds: nextSelected && nextSelected.length > 0 ? nextSelected : undefined,
    rowOrder: nextOrder && nextOrder.length > 0 ? nextOrder : undefined,
    manualQtyByUnitId: nextManual,
  };
}

export function useSandboxDuelExportState(input: SandboxDuelExportStateInput) {
  const { mode, core, trees, lookup, timelineA, civA, timelineB, civB, initialSec } = input;
  const simCtx = useMemo(() => makeSimContext(core.techs, trees), [core.techs, trees]);
  const maxSec = useMemo(() => Math.max(timelineEndSec(timelineA), timelineB ? timelineEndSec(timelineB) : 0), [timelineA, timelineB]);
  const dataVersion = useMemo(() => mixedDataVersion(DATA_SOURCES), []);

  const [initSec] = useState<number>(() => resolveModalInitialSec({ mode, initialSec, maxSec, core, trees, lookup, timelineA, civA, timelineB, civB }));
  const [activeSec, setActiveSec] = useState<number>(initSec);
  const [timeDraft, setTimeDraft] = useState<string>(() => formatSandboxClock(initSec));
  const [timeError, setTimeError] = useState<string | null>(null);
  const [includeScout, setIncludeScout] = useState(false);
  const [ovA, setOvA] = useState<SideOverrideState>(EMPTY_OVERRIDE);
  const [ovB, setOvB] = useState<SideOverrideState>(EMPTY_OVERRIDE);
  const [opponentCustomized, setOpponentCustomized] = useState(false);
  const [opponent, setOpponent] = useState<OpponentDraftState>(() => {
    const initSnapA = extractSandboxSnapshotAt(timelineA, initSec, { lookup, civ: civA });
    const def = defaultOpponentForAge(initSnapA.reachedAge, { core, trees, simCtx });
    return { presetId: def.presetId, civ: def.civ, age: def.age, unitId: def.unitId, qtyDraft: String(def.qty), withStandardTechs: def.withStandardTechs };
  });

  const effectiveCivA = ovA.civOverride || civA;
  const effectiveCivB = ovB.civOverride || civB || 'Generic';

  const snapA = useMemo(() => extractSandboxSnapshotAt(timelineA, activeSec, { lookup, civ: effectiveCivA }), [timelineA, activeSec, lookup, effectiveCivA]);
  const snapB = useMemo(
    () => (mode === 'ab' && timelineB ? extractSandboxSnapshotAt(timelineB, activeSec, { lookup, civ: effectiveCivB }) : undefined),
    [mode, timelineB, activeSec, lookup, effectiveCivB],
  );
  const firstCombatA = useMemo(
    () => findFirstCombatUnitTime(timelineA, { core, trees, civ: effectiveCivA, lookup }),
    [timelineA, core, trees, effectiveCivA, lookup],
  );
  const firstCombatB = useMemo(
    () => (mode === 'ab' && timelineB ? findFirstCombatUnitTime(timelineB, { core, trees, civ: effectiveCivB, lookup }) : null),
    [mode, timelineB, core, trees, effectiveCivB, lookup],
  );
  const keyNodes = useMemo(
    () =>
      extractTimelineKeyNodes({
        timelineA,
        timelineB: mode === 'ab' ? timelineB : null,
        core,
        trees,
        civA: effectiveCivA,
        civB: mode === 'ab' ? effectiveCivB : undefined,
        lookup,
        maxSec,
      }),
    [timelineA, timelineB, mode, core, trees, effectiveCivA, effectiveCivB, lookup, maxSec],
  );

  const exportResult = useMemo(
    () =>
      buildSandboxDuelExport({
        mode,
        core,
        trees,
        dataVersion,
        snapshotA: snapA,
        optionsA: {
          originalCiv: civA,
          civOverride: ovA.civOverride,
          includeStartingScout: includeScout,
          selectedUnitIds: ovA.selectedUnitIds,
          rowOrder: ovA.rowOrder,
          capMode: ovA.capMode,
          manualQtyByUnitId: ovA.manualQtyByUnitId,
          firstCombatUnitAt: firstCombatA,
        },
        snapshotB: snapB,
        optionsB:
          mode === 'ab'
            ? {
                originalCiv: civB,
                civOverride: ovB.civOverride,
                includeStartingScout: includeScout,
                selectedUnitIds: ovB.selectedUnitIds,
                rowOrder: ovB.rowOrder,
                capMode: ovB.capMode,
                manualQtyByUnitId: ovB.manualQtyByUnitId,
                firstCombatUnitAt: firstCombatB,
              }
            : undefined,
        opponentB:
          mode === 'single'
            ? { civ: opponent.civ, age: opponent.age, unitId: opponent.unitId, qty: opponent.qtyDraft, withStandardTechs: opponent.withStandardTechs }
            : undefined,
      }),
    [mode, core, trees, dataVersion, snapA, civA, ovA, includeScout, firstCombatA, snapB, civB, ovB, firstCombatB, opponent],
  );

  const scoutCtrl = useMemo(
    () => describeStartingScoutControl(mode, exportResult.sideA.startingScout, mode === 'ab' ? exportResult.sideB.startingScout : undefined),
    [mode, exportResult.sideA.startingScout, exportResult.sideB.startingScout],
  );

  const canExport = !timeError && exportResult.ready && Boolean(exportResult.routePath);
  const share = useShareLink({
    stateKey: canExport && exportResult.routePath ? exportResult.routePath : 'blocked',
    successMessage: '已复制单位 PK 验算链接',
    failureMessage: '自动复制失败，请手动复制下方完整链接。',
  });

  useEffect(() => {
    if (!share.copied) return;
    const timer = setTimeout(share.reset, 2200);
    return () => clearTimeout(timer);
  }, [share.copied, share.reset]);

  const computeEligibleIds = (tl: BuildTimeline, atSec: number, effCiv: string, origCiv: string) => {
    const nextSnap = extractSandboxSnapshotAt(tl, atSec, { lookup, civ: effCiv });
    const probe = buildSandboxDuelExport({
      mode: 'single',
      core,
      trees,
      dataVersion,
      snapshotA: nextSnap,
      optionsA: { originalCiv: origCiv, civOverride: effCiv !== origCiv ? effCiv : undefined, includeStartingScout: includeScout },
    });
    return { nextSnap, ids: new Set(probe.sideA.eligibleCandidates.map((c) => c.unitId)) };
  };

  const commitSec = (rawSec: number, updateDraft = true) => {
    const nextSec = clampSec(rawSec, maxSec);
    setActiveSec(nextSec);
    if (updateDraft) setTimeDraft(formatSandboxClock(nextSec));
    setTimeError(null);
    const probeA = computeEligibleIds(timelineA, nextSec, effectiveCivA, civA);
    setOvA((prev) => reconcileSideOverrides(prev, probeA.ids));
    if (mode === 'ab' && timelineB) {
      const probeB = computeEligibleIds(timelineB, nextSec, effectiveCivB, civB ?? 'Generic');
      setOvB((prev) => reconcileSideOverrides(prev, probeB.ids));
    } else if (probeA.nextSnap.reachedAge !== opponent.age) {
      const nextAge = probeA.nextSnap.reachedAge;
      if (!opponentCustomized) {
        const def = defaultOpponentForAge(nextAge, { core, trees, simCtx });
        setOpponent({
          presetId: def.presetId,
          civ: def.civ,
          age: def.age,
          unitId: def.unitId,
          qtyDraft: String(def.qty),
          withStandardTechs: def.withStandardTechs,
        });
      } else {
        const units = listOpponentCombatUnits(core, trees, opponent.civ, nextAge);
        const keepUnit = units.some((u) => u.id === opponent.unitId);
        setOpponent((prev) => ({ ...prev, presetId: null, age: nextAge, unitId: keepUnit ? prev.unitId : (units[0]?.id ?? prev.unitId) }));
      }
    }
  };

  const handleTimeDraftChange = (raw: string) => {
    setTimeDraft(raw);
    const parsed = parseSandboxTimeInput(raw, maxSec);
    if (parsed.ok) commitSec(parsed.sec, false);
    else setTimeError(`请输入 0:00–${formatSandboxClock(maxSec)} 内的时刻（如 14:45 或 17:00.1）`);
  };

  const handleCivOverrideChange = (side: 'a' | 'b', nextCiv: string) => {
    const clean = nextCiv.trim() || undefined;
    const tl = side === 'a' ? timelineA : timelineB;
    const orig = side === 'a' ? civA : (civB ?? 'Generic');
    const eff = clean || orig;
    const nextIds = tl ? computeEligibleIds(tl, activeSec, eff, orig).ids : new Set<number>();
    const setter = side === 'a' ? setOvA : setOvB;
    setter((prev) => reconcileSideOverrides({ ...prev, civOverride: clean }, nextIds));
  };

  const handleToggleCandidate = (side: 'a' | 'b', unitId: number, checked: boolean) => {
    const plan = side === 'a' ? exportResult.sideA : exportResult.sideB;
    const current = plan.eligibleCandidates.filter((c) => c.selected).map((c) => c.unitId);
    const next = checked ? (current.includes(unitId) ? current : [...current, unitId]) : current.filter((id) => id !== unitId);
    const setter = side === 'a' ? setOvA : setOvB;
    setter((prev) => ({
      ...prev,
      selectedUnitIds: next,
      rowOrder: prev.rowOrder ? [...prev.rowOrder.filter((id) => next.includes(id)), ...next.filter((id) => !prev.rowOrder!.includes(id))] : undefined,
    }));
  };

  const handleMoveRow = (side: 'a' | 'b', unitId: number, delta: -1 | 1) => {
    const plan = side === 'a' ? exportResult.sideA : exportResult.sideB;
    const order = plan.rows.map((r) => r.unitId);
    const idx = order.indexOf(unitId);
    const target = idx + delta;
    if (idx < 0 || target < 0 || target >= order.length) return;
    const next = [...order];
    [next[idx], next[target]] = [next[target]!, next[idx]!];
    const setter = side === 'a' ? setOvA : setOvB;
    setter((prev) => ({ ...prev, rowOrder: next }));
  };

  const handleCapModeChange = (side: 'a' | 'b', nextMode: 'scale' | 'manual') => {
    const plan = side === 'a' ? exportResult.sideA : exportResult.sideB;
    const setter = side === 'a' ? setOvA : setOvB;
    setter((prev) => {
      const nextManual = { ...prev.manualQtyByUnitId };
      if (nextMode === 'manual') {
        for (const r of plan.rows) {
          if (!Object.hasOwn(nextManual, r.unitId)) nextManual[r.unitId] = String(r.qty);
        }
      }
      return { ...prev, capMode: nextMode, manualQtyByUnitId: nextManual };
    });
  };

  const handleManualQtyChange = (side: 'a' | 'b', unitId: number, raw: string) => {
    const setter = side === 'a' ? setOvA : setOvB;
    setter((prev) => ({ ...prev, capMode: 'manual', manualQtyByUnitId: { ...prev.manualQtyByUnitId, [unitId]: raw } }));
  };

  const handleSelectOpponentPreset = (preset: BenchmarkOpponentPreset) => {
    setOpponentCustomized(false);
    setOpponent((prev) => ({ ...prev, presetId: preset.id, civ: preset.civ, age: preset.age, unitId: preset.unitId, qtyDraft: String(preset.qty) }));
  };

  const handleOpponentCivChange = (nextCiv: string) => {
    if (!nextCiv) return;
    setOpponentCustomized(true);
    const units = listOpponentCombatUnits(core, trees, nextCiv, opponent.age);
    const keep = units.some((u) => u.id === opponent.unitId);
    setOpponent((prev) => ({ ...prev, presetId: null, civ: nextCiv, unitId: keep ? prev.unitId : (units[0]?.id ?? prev.unitId) }));
  };

  const handleOpponentUnitChange = (unitId: number) => {
    setOpponentCustomized(true);
    setOpponent((prev) => ({ ...prev, presetId: null, unitId }));
  };

  const handleOpponentQtyChange = (raw: string) => {
    setOpponentCustomized(true);
    setOpponent((prev) => ({ ...prev, presetId: null, qtyDraft: raw }));
  };

  const handleOpponentTechToggle = (withStandardTechs: boolean) => {
    setOpponent((prev) => ({ ...prev, withStandardTechs }));
  };

  const handleCopyLink = () => {
    if (!canExport || !exportResult.routePath) return;
    const route = exportResult.routePath;
    void share.copy(() => new URL(`#${route}`, window.location.href.split('#')[0] || document.baseURI).href);
  };

  return {
    simCtx,
    maxSec,
    activeSec,
    timeDraft,
    timeError,
    includeScout,
    setIncludeScout,
    ovA,
    ovB,
    opponent,
    keyNodes,
    exportResult,
    scoutCtrl,
    canExport,
    share,
    commitSec,
    handleTimeDraftChange,
    handleCivOverrideChange,
    handleToggleCandidate,
    handleMoveRow,
    handleCapModeChange,
    handleManualQtyChange,
    handleSelectOpponentPreset,
    handleOpponentCivChange,
    handleOpponentUnitChange,
    handleOpponentQtyChange,
    handleOpponentTechToggle,
    handleCopyLink,
  };
}
