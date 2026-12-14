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
  effectiveTimelineEndSec,
  extractTimelineKeyNodes,
  findDefaultSnapshotSec,
  findFirstCombatUnitTime,
  formatSandboxClock,
  listOpponentCombatUnits,
  parseSandboxTimeInput,
  reconcileSandboxDuelOverrides,
  type BenchmarkOpponentPreset,
} from '../../../domain/sandboxDuelExport';
import { extractSandboxSnapshotAt, type SandboxSnapshotLookup } from '../../../domain/sandboxSnapshot';
import { makeSimContext } from '../../../domain/simulator';
import type { Trees } from '../../../domain/types';
import { useShareLink } from '../../../shared/ui/useShareLink';
import { DATA_SOURCES } from '../../../shared/utils/dataInfo';
import type { OpponentDraftState } from './SandboxDuelOpponentCard';

export interface SandboxDuelExportStateInput {
  readonly core: Core;
  readonly trees: Trees;
  readonly lookup: SandboxSnapshotLookup;
  readonly timelineA: BuildTimeline;
  readonly civA: string;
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
  const { initialSec, maxSec, core, trees, lookup, timelineA, civA } = params;
  if (initialSec !== undefined && Number.isFinite(initialSec)) return clampSec(initialSec, maxSec);
  return clampSec(findDefaultSnapshotSec(timelineA, { core, trees, civ: civA, lookup }), maxSec);
}

export function useSandboxDuelExportState(input: SandboxDuelExportStateInput) {
  const { core, trees, lookup, timelineA, civA, initialSec } = input;
  const simCtx = useMemo(() => makeSimContext(core.techs, trees), [core.techs, trees]);
  const maxSec = useMemo(() => effectiveTimelineEndSec(timelineA), [timelineA]);
  const dataVersion = useMemo(() => mixedDataVersion(DATA_SOURCES), []);

  const [initSec] = useState<number>(() => resolveModalInitialSec({ initialSec, maxSec, core, trees, lookup, timelineA, civA }));
  const [activeSec, setActiveSec] = useState<number>(initSec);
  const [timeDraft, setTimeDraft] = useState<string>(() => formatSandboxClock(initSec));
  const [timeError, setTimeError] = useState<string | null>(null);
  const [includeScout, setIncludeScout] = useState(false);
  const [ovA, setOvA] = useState<SideOverrideState>(EMPTY_OVERRIDE);
  const [opponentCustomized, setOpponentCustomized] = useState(false);
  const [opponent, setOpponent] = useState<OpponentDraftState>(() => {
    const initSnapA = extractSandboxSnapshotAt(timelineA, initSec, { lookup, civ: civA, maxSec });
    const def = defaultOpponentForAge(initSnapA.reachedAge, { core, trees, simCtx });
    return { presetId: def.presetId, civ: def.civ, age: def.age, unitId: def.unitId, qtyDraft: String(def.qty), withStandardTechs: def.withStandardTechs };
  });

  const effectiveCivA = ovA.civOverride || civA;

  const snapA = useMemo(() => extractSandboxSnapshotAt(timelineA, activeSec, { lookup, civ: effectiveCivA, maxSec }), [timelineA, activeSec, lookup, effectiveCivA, maxSec]);
  const firstCombatA = useMemo(
    () => findFirstCombatUnitTime(timelineA, { core, trees, civ: effectiveCivA, lookup, maxSec }),
    [timelineA, core, trees, effectiveCivA, lookup, maxSec],
  );
  const keyNodes = useMemo(
    () =>
      extractTimelineKeyNodes({
        timelineA,
        core,
        trees,
        civA: effectiveCivA,
        lookup,
        maxSec,
      }),
    [timelineA, core, trees, effectiveCivA, lookup, maxSec],
  );

  const exportResult = useMemo(
    () =>
      buildSandboxDuelExport({
        mode: 'single',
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
        opponentB: { civ: opponent.civ, age: opponent.age, unitId: opponent.unitId, qty: opponent.qtyDraft, withStandardTechs: opponent.withStandardTechs },
      }),
    [core, trees, dataVersion, snapA, civA, ovA, includeScout, firstCombatA, opponent],
  );

  const scoutCtrl = useMemo(
    () => describeStartingScoutControl('single', exportResult.sideA.startingScout),
    [exportResult.sideA.startingScout],
  );

  const canExport = !timeError && exportResult.ready && Boolean(exportResult.routePath);
  const share = useShareLink({
    stateKey: canExport && exportResult.routePath ? exportResult.routePath : 'blocked',
    successMessage: '已复制单位 PK 验算链接',
    failureMessage: '自动复制失败，请手动复制下方完整链接。',
  });

  useEffect(() => {
    if (timeError) share.reset();
  }, [timeError, share]);

  useEffect(() => {
    if (!share.copied) return;
    const timer = setTimeout(share.reset, 2200);
    return () => clearTimeout(timer);
  }, [share.copied, share.reset]);

  const computeEligibleIds = (atSec: number, effCiv: string, scoutFlag = includeScout) => {
    const nextSnap = extractSandboxSnapshotAt(timelineA, atSec, { lookup, civ: effCiv, maxSec });
    const probe = buildSandboxDuelExport({
      mode: 'single',
      core,
      trees,
      dataVersion,
      snapshotA: nextSnap,
      optionsA: { originalCiv: civA, civOverride: effCiv !== civA ? effCiv : undefined, includeStartingScout: scoutFlag },
    });
    return { nextSnap, ids: new Set(probe.sideA.eligibleCandidates.map((c) => c.unitId)) };
  };

  const handleIncludeScoutChange = (nextChecked: boolean) => {
    setIncludeScout(nextChecked);
    const probeA = computeEligibleIds(activeSec, effectiveCivA, nextChecked);
    setOvA((prev) => reconcileSandboxDuelOverrides(prev, probeA.ids));
  };

  const commitSec = (rawSec: number, updateDraft = true) => {
    const nextSec = clampSec(rawSec, maxSec);
    setActiveSec(nextSec);
    if (updateDraft) setTimeDraft(formatSandboxClock(nextSec));
    setTimeError(null);
    const probeA = computeEligibleIds(nextSec, effectiveCivA);
    setOvA((prev) => reconcileSandboxDuelOverrides(prev, probeA.ids));
    if (probeA.nextSnap.reachedAge !== opponent.age) {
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

  const handleCivOverrideChange = (nextCiv: string) => {
    const clean = nextCiv.trim() || undefined;
    const eff = clean || civA;
    const nextIds = computeEligibleIds(activeSec, eff).ids;
    setOvA((prev) => reconcileSandboxDuelOverrides({ ...prev, civOverride: clean }, nextIds));
  };

  const handleToggleCandidate = (unitId: number, checked: boolean) => {
    const current = exportResult.sideA.eligibleCandidates.filter((c) => c.selected).map((c) => c.unitId);
    const next = checked ? (current.includes(unitId) ? current : [...current, unitId]) : current.filter((id) => id !== unitId);
    setOvA((prev) => ({
      ...prev,
      selectedUnitIds: next,
      rowOrder: prev.rowOrder ? [...prev.rowOrder.filter((id) => next.includes(id)), ...next.filter((id) => !prev.rowOrder!.includes(id))] : undefined,
    }));
  };

  const handleMoveRow = (unitId: number, delta: -1 | 1) => {
    const order = exportResult.sideA.rows.map((r) => r.unitId);
    const idx = order.indexOf(unitId);
    const target = idx + delta;
    if (idx < 0 || target < 0 || target >= order.length) return;
    const next = [...order];
    [next[idx], next[target]] = [next[target]!, next[idx]!];
    setOvA((prev) => ({ ...prev, rowOrder: next }));
  };

  const handleCapModeChange = (nextMode: 'scale' | 'manual') => {
    setOvA((prev) => {
      const nextManual = { ...prev.manualQtyByUnitId };
      if (nextMode === 'manual') {
        for (const r of exportResult.sideA.rows) {
          if (!Object.hasOwn(nextManual, r.unitId)) nextManual[r.unitId] = String(r.qty);
        }
      }
      return { ...prev, capMode: nextMode, manualQtyByUnitId: nextManual };
    });
  };

  const handleManualQtyChange = (unitId: number, raw: string) => {
    setOvA((prev) => ({ ...prev, capMode: 'manual', manualQtyByUnitId: { ...prev.manualQtyByUnitId, [unitId]: raw } }));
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

  const timeEdited = Boolean(timeError) || Math.abs(activeSec - initSec) > 0.05;

  return {
    simCtx,
    initSec,
    timeEdited,
    maxSec,
    activeSec,
    timeDraft,
    timeError,
    includeScout,
    handleIncludeScoutChange,
    ovA,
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
