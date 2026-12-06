import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { civByEn, type Core } from '../../../data';
import type { Trees } from '../../../domain/types';
import { MODEL_VERSION } from '../../../domain/buildSim';
import { resolveBuildMapEnv } from '../../../domain/buildMapEnv';
import type { CustomBuildOverrides, CustomBuildPlanResult } from '../../../domain/customBuildPlanner';
import {
  cloneCustomBuildDraft,
  customBuildConfigKey,
  decodeCustomBuildQuery,
  encodeCustomBuildQuery,
  hasCustomOverrides,
  type CustomBuildDraft,
} from './customBuildCodec';
import { checkCustomMarketLimits } from './customBuildCodecAdvanced';
import { resolveTopBarHerd } from './customBuildHerdCodec';
import { reconcileDraftForCivAge, resolvePresetDraft, rulesForCustomBuild, type CustomBuildPreset } from './customBuildCatalog';
import { draftFromSavedBuild, planDraft, previewSteadyState, recommendationsFromResult, stripDraftOverrides, type BaselineRecommendations } from './plannerAdapter';
import { currentDataPatchLabel, isSavedBuildVersionMismatch, type RecalcNoticeMeta, type SavedCustomBuild } from './savedBuildsStore';

interface PlannerResultBundle {
  draft: CustomBuildDraft;
  result: CustomBuildPlanResult;
  baseline: CustomBuildPlanResult;
  recommendations: BaselineRecommendations;
}

const copyDraft = (draft: CustomBuildDraft) => cloneCustomBuildDraft(draft);

function onlyTopBarDiffers(a: string, b: string): boolean {
  const pa = new URLSearchParams(a);
  const pb = new URLSearchParams(b);
  for (const key of ['civ', 'map', 'tier', 'herd']) {
    pa.delete(key);
    pb.delete(key);
  }
  return pa.toString() === pb.toString();
}

/** 自定义规划器状态机：URL 为分享真源，表单与结果分离，微调即时重算，跨收藏对照保活。 */
export function useCustomBuildPlanner(core: Core, trees: Trees, activeMode: 'custom' | 'compare' = 'custom') {
  const ctx = useMemo(() => ({ core, trees }), [core, trees]);
  const rulesFor = useMemo(() => rulesForCustomBuild(ctx), [ctx]);
  const [sp, setSp] = useSearchParams();
  const parse = useCallback((text: string) => decodeCustomBuildQuery(new URLSearchParams(text), rulesFor), [rulesFor]);
  const [initial] = useState(() => {
    const decoded = parse(sp.toString());
    const reconciled = reconcileDraftForCivAge(ctx, decoded.draft);
    return { ...decoded, draft: reconciled.draft, notices: [...decoded.notices, ...reconciled.notices] };
  });
  const [draft, setDraft] = useState(initial.draft);
  const [notices, setNotices] = useState(initial.notices);
  const [unknown, setUnknown] = useState(initial.unknown);
  const [bundle, setBundle] = useState<PlannerResultBundle | null>(null);
  const [statusMessage, setStatusMessage] = useState('');
  const [recalcNotice, setRecalcNotice] = useState<RecalcNoticeMeta | null>(null);
  const [isSolving, setIsSolving] = useState(false);
  const [invalidSplits, setInvalidSplits] = useState<Record<string, string>>({});
  const activeModeRef = useRef(activeMode);
  useEffect(() => {
    activeModeRef.current = activeMode;
  }, [activeMode]);
  const draftRef = useRef(draft);
  const unknownRef = useRef(unknown);
  const bundleRef = useRef(bundle);
  const setSpRef = useRef(setSp);
  const didInitialSolve = useRef(false);
  const lastUrl = useRef(sp.toString());
  const solveToken = useRef(0);
  const debounceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const baselineCache = useRef(new Map<string, CustomBuildPlanResult>());

  useEffect(() => {
    setSpRef.current = setSp;
  }, [setSp]);

  const writeUrl = useCallback((nextDraft: CustomBuildDraft, generated: boolean, replace = true, forceModeCustom = false) => {
    if (!forceModeCustom && activeModeRef.current !== 'custom') return;
    const query = encodeCustomBuildQuery(nextDraft, { generated, unknown: unknownRef.current });
    lastUrl.current = query;
    setSpRef.current(query, { replace });
  }, []);
  const commitDraft = useCallback(
    (next: CustomBuildDraft, options: { generated?: boolean; replace?: boolean; sync?: boolean } = {}) => {
      draftRef.current = next;
      setDraft(next);
      if (options.sync !== false && (options.generated || bundleRef.current !== null)) {
        writeUrl(next, options.generated ?? bundleRef.current !== null, options.replace ?? true);
      }
    },
    [writeUrl],
  );

  const executeSolve = useCallback(
    (input: CustomBuildDraft, options: { focus?: boolean; message?: string; replace?: boolean; forceModeCustom?: boolean } = {}) => {
      const result = planDraft(ctx, input);
      const baseDraft = stripDraftOverrides(input);
      const baseKey = customBuildConfigKey(baseDraft);
      let baseline = baselineCache.current.get(baseKey);
      if (!baseline) {
        baseline = hasCustomOverrides(input.overrides) ? planDraft(ctx, baseDraft) : result;
        if (baselineCache.current.size >= 8) baselineCache.current.delete(baselineCache.current.keys().next().value!);
        baselineCache.current.set(baseKey, baseline);
      }
      const nextBundle: PlannerResultBundle = {
        draft: copyDraft(input),
        result,
        baseline,
        recommendations: recommendationsFromResult(baseline),
      };
      bundleRef.current = nextBundle;
      setBundle(nextBundle);
      setInvalidSplits({});
      setIsSolving(false);
      writeUrl(input, true, options.replace ?? true, options.forceModeCustom);
      if (options.message) setStatusMessage(options.message);
      if (options.focus !== false) requestAnimationFrame(() => document.getElementById('cbo-result-heading')?.focus());
    },
    [ctx, writeUrl],
  );

  const solve = useCallback(
    (input: CustomBuildDraft, options: { focus?: boolean; message?: string; replace?: boolean; debounceMs?: number } = {}) => {
      if (debounceTimer.current) {
        clearTimeout(debounceTimer.current);
        debounceTimer.current = null;
      }
      const token = ++solveToken.current;
      const run = () => {
        if (token !== solveToken.current) return;
        executeSolve(input, options);
      };
      setIsSolving(true);
      if (options.debounceMs && options.debounceMs > 0) {
        debounceTimer.current = setTimeout(() => {
          debounceTimer.current = null;
          requestAnimationFrame(run);
        }, options.debounceMs);
      } else {
        requestAnimationFrame(run);
      }
    },
    [executeSolve],
  );

  useEffect(
    () => () => {
      if (debounceTimer.current) clearTimeout(debounceTimer.current);
    },
    [],
  );

  /** 首次打开带目标键的分享链接时异步自动重放。 */
  useEffect(() => {
    if (!initial.hasPlanKeys || didInitialSolve.current) return;
    const token = ++solveToken.current;
    const frame = requestAnimationFrame(() => {
      if (token !== solveToken.current || didInitialSolve.current) return;
      didInitialSolve.current = true;
      executeSolve(initial.draft, { focus: false });
    });
    return () => cancelAnimationFrame(frame);
  }, [initial, executeSolve]);

  /** 未自动求解时函数式清理无效或孤立 herd 参数，保留 notices 且不与外层 map/tier 清理竞态。 */
  useEffect(() => {
    if (!initial.shouldCleanHerd || initial.hasPlanKeys) return;
    setSpRef.current(
      (prev) => {
        if (!prev.has('herd')) return prev;
        const next = new URLSearchParams(prev);
        next.delete('herd');
        lastUrl.current = next.toString();
        return next;
      },
      { replace: true },
    );
  }, [initial.shouldCleanHerd, initial.hasPlanKeys]);

  /** 外部 URL 变更（步骤 01 切换文明/地图/档位或浏览器前进/后退）异步同步。 */
  useEffect(() => {
    const current = sp.toString();
    if (current === lastUrl.current) return;
    const prev = lastUrl.current;
    lastUrl.current = current;
    if (activeModeRef.current === 'compare') {
      if (onlyTopBarDiffers(prev, current)) {
        const nextCiv = civByEn(sp.get('civ') ?? '')?.en ?? 'Generic';
        const nextMap = resolveBuildMapEnv(sp.get('map'), sp.get('tier'));
        const nextHerd = resolveTopBarHerd(sp, nextMap.mapId);
        const reconciled = reconcileDraftForCivAge(ctx, {
          ...copyDraft(draftRef.current),
          civ: nextCiv,
          mapId: nextMap.mapId,
          tier: nextMap.tier,
          herd: nextHerd,
        });
        draftRef.current = reconciled.draft;
        setDraft(reconciled.draft);
        if (bundleRef.current && encodeCustomBuildQuery(bundleRef.current.draft) !== encodeCustomBuildQuery(reconciled.draft)) {
          bundleRef.current = null;
          setBundle(null);
        }
      }
      return;
    }
    const rawHerd = sp.get('herd');
    const nextMapForCheck = resolveBuildMapEnv(sp.get('map'), sp.get('tier'));
    const hasDirtyHerd = rawHerd !== null && (nextMapForCheck.mapId !== 'arena' || (rawHerd !== 'sheep' && rawHerd !== 'cow'));
    if (!hasDirtyHerd && onlyTopBarDiffers(prev, current)) {
      const nextCiv = civByEn(sp.get('civ') ?? '')?.en ?? 'Generic';
      const nextMap = nextMapForCheck;
      const nextHerd = resolveTopBarHerd(sp, nextMap.mapId);
      if (
        nextCiv === draftRef.current.civ &&
        nextMap.mapId === draftRef.current.mapId &&
        nextMap.tier === draftRef.current.tier &&
        nextHerd === draftRef.current.herd
      ) {
        return;
      }
    }
    const token = ++solveToken.current;
    const frame = requestAnimationFrame(() => {
      if (token !== solveToken.current) return;
      if (!hasDirtyHerd && onlyTopBarDiffers(prev, current)) {
        const nextCiv = civByEn(sp.get('civ') ?? '')?.en ?? 'Generic';
        const nextMap = nextMapForCheck;
        const nextHerd = resolveTopBarHerd(sp, nextMap.mapId);
        const reconciled = reconcileDraftForCivAge(ctx, {
          ...copyDraft(draftRef.current),
          civ: nextCiv,
          mapId: nextMap.mapId,
          tier: nextMap.tier,
          herd: nextHerd,
        });
        draftRef.current = reconciled.draft;
        setDraft(reconciled.draft);
        if (reconciled.notices.length) setStatusMessage(reconciled.notices.join(' '));
        if (bundleRef.current && !checkCustomMarketLimits(reconciled.draft.market).invalid) {
          didInitialSolve.current = true;
          executeSolve(reconciled.draft, { focus: false, replace: true });
        }
        return;
      }
      const decoded = parse(current);
      const reconciled = reconcileDraftForCivAge(ctx, decoded.draft);
      unknownRef.current = decoded.unknown;
      setUnknown(decoded.unknown);
      setNotices([...decoded.notices, ...reconciled.notices]);
      setInvalidSplits({});
      draftRef.current = reconciled.draft;
      setDraft(reconciled.draft);
      if (decoded.hasPlanKeys) executeSolve(reconciled.draft, { focus: false, replace: true });
      else {
        bundleRef.current = null;
        setBundle(null);
        if (decoded.shouldCleanHerd) {
          setSpRef.current(
            (prevSp) => {
              if (!prevSp.has('herd')) return prevSp;
              const nextSp = new URLSearchParams(prevSp);
              nextSp.delete('herd');
              lastUrl.current = nextSp.toString();
              return nextSp;
            },
            { replace: true },
          );
        }
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [sp, parse, ctx, executeSolve]);

  const updateDraft = useCallback(
    (
      mutate: (draft: CustomBuildDraft) => CustomBuildDraft,
      options: { autosolve?: boolean; message?: string; debounceMs?: number } = {},
    ) => {
      const prevHerd = draftRef.current.herd;
      const reconciled = reconcileDraftForCivAge(ctx, mutate(copyDraft(draftRef.current)));
      const herdChanged = reconciled.draft.herd !== prevHerd;
      if (reconciled.draft.targetAge < 4) {
        setInvalidSplits((old) => {
          const dropCastle = reconciled.draft.targetAge === 2 && 'castle' in old;
          const dropImp = 'imperial' in old;
          if (!dropCastle && !dropImp) return old;
          const next = { ...old };
          if (dropCastle) delete next.castle;
          if (dropImp) delete next.imperial;
          return next;
        });
      }
      if (bundleRef.current === null && herdChanged) {
        commitDraft(reconciled.draft, { sync: false });
        setSpRef.current(
          (prev) => {
            const next = new URLSearchParams(prev);
            if (reconciled.draft.mapId && reconciled.draft.herd === 'cow') next.set('herd', 'cow');
            else next.delete('herd');
            lastUrl.current = next.toString();
            return next;
          },
          { replace: true },
        );
      } else {
        commitDraft(reconciled.draft);
      }
      const message = [...reconciled.notices, ...(options.message ? [options.message] : [])].join(' ');
      if (message) setStatusMessage(message);
      if (bundleRef.current && (herdChanged ? !checkCustomMarketLimits(reconciled.draft.market).invalid : Boolean(options.autosolve))) {
        solve(reconciled.draft, { focus: false, debounceMs: options.debounceMs });
      }
    },
    [ctx, commitDraft, solve],
  );

  const applyPreset = useCallback(
    (preset: CustomBuildPreset) => {
      const prevCiv = draftRef.current.civ;
      const next = resolvePresetDraft(ctx, preset, prevCiv, {
        mapId: draftRef.current.mapId,
        tier: draftRef.current.tier,
        herd: draftRef.current.herd,
      });
      const civZh = civByEn(next.civ)?.zh ?? '通用文明';
      setInvalidSplits({});
      commitDraft(next, { generated: true });
      const message =
        preset.civ || next.civ !== prevCiv
          ? `已套用示例「${preset.title}」，文明已切换为${civZh}并完成计算。`
          : `已套用示例「${preset.title}」并完成计算。`;
      solve(next, { message });
    },
    [ctx, commitDraft, solve],
  );

  const generate = useCallback(() => solve(draftRef.current), [solve]);
  const updateOverrides = useCallback(
    (patch: Partial<CustomBuildOverrides>, message?: string) => {
      updateDraft((d) => ({ ...d, overrides: { ...d.overrides, ...patch } }), { autosolve: true, message });
    },
    [updateDraft],
  );
  const resetOverrides = useCallback(() => {
    setInvalidSplits({});
    const next = stripDraftOverrides(copyDraft(draftRef.current));
    const baseKey = customBuildConfigKey(next);
    const cached = baselineCache.current.get(baseKey);
    if (cached && bundleRef.current) {
      draftRef.current = next;
      setDraft(next);
      const restored: PlannerResultBundle = {
        draft: copyDraft(next),
        result: cached,
        baseline: cached,
        recommendations: recommendationsFromResult(cached),
      };
      bundleRef.current = restored;
      setBundle(restored);
      writeUrl(next, true, true);
      setStatusMessage('已恢复引擎推荐值。');
    } else {
      updateDraft((d) => ({ ...d, overrides: {} }), { autosolve: true, message: '已恢复引擎推荐值。' });
    }
    requestAnimationFrame(() => document.getElementById('cbo-overrides-heading')?.focus());
  }, [updateDraft, writeUrl]);

  const setStep = useCallback(
    (step: number | null) => {
      const next = { ...copyDraft(draftRef.current), step };
      commitDraft(next);
    },
    [commitDraft],
  );

  const setTimelineSetting = useCallback(
    (key: string, value: string | null) => {
      const fromRange = key === 'dist' && typeof document !== 'undefined' && !!document.activeElement?.matches('.tl-range');
      updateDraft(
        (d) => ({
          ...d,
          dist: key === 'dist' && value !== null ? Math.max(1, Math.min(10, Number(value) || d.dist)) : d.dist,
          house: key === 'house' ? value !== '0' : d.house,
        }),
        { autosolve: true, debounceMs: fromRange ? 120 : 0 },
      );
    },
    [updateDraft],
  );

  const markSplitInvalid = useCallback((phase: string, message: string | null) => {
    setInvalidSplits((old) => {
      const next = { ...old };
      if (message) next[phase] = message;
      else delete next[phase];
      return next;
    });
  }, []);

  const loadSavedBuild = useCallback(
    (saved: SavedCustomBuild) => {
      const restored = reconcileDraftForCivAge(ctx, draftFromSavedBuild(saved));
      const patch = currentDataPatchLabel();
      const stale = isSavedBuildVersionMismatch(saved, MODEL_VERSION, patch);
      setRecalcNotice(stale ? { name: saved.name, patch, modelVersion: MODEL_VERSION } : null);
      setNotices(restored.notices);
      setInvalidSplits({});
      draftRef.current = restored.draft;
      setDraft(restored.draft);
      executeSolve(restored.draft, {
        focus: true,
        replace: false,
        forceModeCustom: true,
        message: `已载入本地收藏「${saved.name}」并按当前数据实时重算。`,
      });
    },
    [ctx, executeSolve],
  );

  const marketLimit = useMemo(() => checkCustomMarketLimits(draft.market), [draft.market]);
  const preview = useMemo(() => previewSteadyState(ctx, draft), [ctx, draft]);
  const isDirty = !!bundle && customBuildConfigKey(bundle.draft) !== customBuildConfigKey(draft);
  const shareQuery = useMemo(() => encodeCustomBuildQuery(draft, { generated: true, unknown }), [draft, unknown]);
  return {
    draft,
    notices,
    statusMessage,
    recalcNotice,
    isSolving,
    bundle,
    preview,
    marketLimit,
    isDirty,
    shareQuery,
    markSplitInvalid,
    updateDraft,
    applyPreset,
    generate,
    loadSavedBuild,
    updateOverrides,
    resetOverrides,
    setStep,
    setTimelineSetting,
    hasInvalidSplitInput: Object.keys(invalidSplits).length > 0,
  };
}
