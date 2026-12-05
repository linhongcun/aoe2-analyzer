import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { Core } from '../../../data';
import type { Trees } from '../../../domain/types';
import type { CustomBuildOverrides } from '../../../domain/customBuildPlanner';
import {
  cloneCustomBuildDraft,
  customBuildConfigKey,
  decodeCustomBuildQuery,
  encodeCustomBuildQuery,
  hasCustomOverrides,
  type CustomBuildDraft,
} from './customBuildCodec';
import { reconcileDraftForCivAge, resolvePresetDraft, rulesForCustomBuild, type CustomBuildPreset } from './customBuildCatalog';
import { planDraft, previewSteadyState, recommendationsFromResult, stripDraftOverrides, type BaselineRecommendations } from './plannerAdapter';
import type { CustomBuildPlanResult } from '../../../domain/customBuildPlanner';

export interface PlannerResultBundle {
  draft: CustomBuildDraft;
  result: CustomBuildPlanResult;
  baseline: CustomBuildPlanResult;
  recommendations: BaselineRecommendations;
}

const copyDraft = (draft: CustomBuildDraft) => cloneCustomBuildDraft(draft);

/** 自定义规划器状态机：URL 为分享真源，表单与结果分离，微调即时重算。 */
export function useCustomBuildPlanner(core: Core, trees: Trees) {
  const ctx = useMemo(() => ({ core, trees }), [core, trees]);
  const rulesFor = useMemo(() => rulesForCustomBuild(ctx), [ctx]);
  const [sp, setSp] = useSearchParams();
  const parse = useCallback((text: string) => decodeCustomBuildQuery(new URLSearchParams(text), rulesFor), [rulesFor]);
  const initial = useMemo(() => parse(sp.toString()), [parse]); // eslint-disable-line react-hooks/exhaustive-deps
  const [draft, setDraft] = useState(initial.draft);
  const [notices, setNotices] = useState(initial.notices);
  const [unknown, setUnknown] = useState(initial.unknown);
  const [bundle, setBundle] = useState<PlannerResultBundle | null>(null);
  const [statusMessage, setStatusMessage] = useState('');
  const [isSolving, setIsSolving] = useState(false);
  const [invalidSplits, setInvalidSplits] = useState<Record<string, string>>({});
  const draftRef = useRef(draft);
  const unknownRef = useRef(unknown);
  const lastUrl = useRef(sp.toString());
  const solveToken = useRef(0);
  const baselineCache = useRef(new Map<string, CustomBuildPlanResult>());

  const writeUrl = useCallback(
    (nextDraft: CustomBuildDraft, generated: boolean, replace = true) => {
      const query = encodeCustomBuildQuery(nextDraft, { generated, unknown: unknownRef.current });
      lastUrl.current = query;
      setSp(query, { replace });
    },
    [setSp],
  );
  const commitDraft = useCallback(
    (next: CustomBuildDraft, options: { generated?: boolean; replace?: boolean; sync?: boolean } = {}) => {
      draftRef.current = next;
      setDraft(next);
      if (options.sync !== false) writeUrl(next, options.generated ?? bundle !== null, options.replace ?? true);
    },
    [bundle, writeUrl],
  );

  const solve = useCallback(
    (input: CustomBuildDraft, options: { focus?: boolean; message?: string; replace?: boolean } = {}) => {
      const token = ++solveToken.current;
      setIsSolving(true);
      requestAnimationFrame(() => {
        if (token !== solveToken.current) return;
        const result = planDraft(ctx, input);
        const baseDraft = stripDraftOverrides(input);
        const baseKey = customBuildConfigKey(baseDraft);
        let baseline = baselineCache.current.get(baseKey);
        if (!baseline) {
          baseline = hasCustomOverrides(input.overrides) ? planDraft(ctx, baseDraft) : result;
          if (baselineCache.current.size >= 8) baselineCache.current.delete(baselineCache.current.keys().next().value!);
          baselineCache.current.set(baseKey, baseline);
        }
        const nextBundle = { draft: copyDraft(input), result, baseline, recommendations: recommendationsFromResult(baseline) };
        setBundle(nextBundle);
        setIsSolving(false);
        writeUrl(input, true, options.replace ?? true);
        if (options.message) setStatusMessage(options.message);
        if (options.focus !== false) requestAnimationFrame(() => document.getElementById('cbo-result-heading')?.focus());
      });
    },
    [ctx, writeUrl],
  );

  /** 首次打开带目标键的分享链接时自动重放；浏览器前进后退也走同一入口。 */
  useEffect(() => {
    const current = sp.toString();
    if (current === lastUrl.current) return;
    lastUrl.current = current;
    const decoded = parse(current);
    const reconciled = reconcileDraftForCivAge(ctx, decoded.draft);
    unknownRef.current = decoded.unknown;
    setUnknown(decoded.unknown);
    setNotices([...decoded.notices, ...reconciled.notices]);
    commitDraft(reconciled.draft, { sync: false });
    if (decoded.hasPlanKeys) solve(reconciled.draft, { focus: false });
    else setBundle(null);
  }, [sp, parse, ctx, solve, commitDraft]);

  useEffect(() => {
    if (!initial.hasPlanKeys) return;
    solve(initial.draft, { focus: false });
    // 只按干净会话的入口参数自动求解一次。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const updateDraft = useCallback(
    (mutate: (draft: CustomBuildDraft) => CustomBuildDraft, options: { autosolve?: boolean; message?: string } = {}) => {
      const reconciled = reconcileDraftForCivAge(ctx, mutate(copyDraft(draftRef.current)));
      commitDraft(reconciled.draft);
      const message = [...reconciled.notices, ...(options.message ? [options.message] : [])].join(' ');
      if (message) setStatusMessage(message);
      if (options.autosolve && bundle) solve(reconciled.draft, { focus: false });
    },
    [ctx, commitDraft, bundle, solve],
  );

  const applyPreset = useCallback(
    (preset: CustomBuildPreset, civZh: string) => {
      const next = resolvePresetDraft(ctx, preset, draftRef.current.civ);
      commitDraft(next, { generated: true });
      const message = preset.civ ? `已套用示例「${preset.title}」，文明已切换为${civZh}并完成计算。` : `已套用示例「${preset.title}」并完成计算。`;
      solve(next, { message });
    },
    [ctx, commitDraft, solve],
  );

  const generate = useCallback(() => solve(draftRef.current), [solve]);
  const updateOverrides = useCallback(
    (patch: Partial<CustomBuildOverrides>) => {
      updateDraft((d) => ({ ...d, overrides: { ...d.overrides, ...patch } }), { autosolve: true });
    },
    [updateDraft],
  );
  const resetOverrides = useCallback(() => {
    setInvalidSplits({});
    updateDraft((d) => ({ ...d, overrides: {} }), { autosolve: true, message: '已恢复引擎推荐值。' });
    requestAnimationFrame(() => document.getElementById('cbo-overrides-heading')?.focus());
  }, [updateDraft]);
  const setStep = useCallback(
    (step: number | null) => {
      const next = { ...copyDraft(draftRef.current), step };
      commitDraft(next);
    },
    [commitDraft],
  );
  const setTimelineSetting = useCallback(
    (key: string, value: string | null) => {
      updateDraft(
        (d) => ({
          ...d,
          dist: key === 'dist' && value !== null ? Math.max(1, Math.min(10, Number(value) || d.dist)) : d.dist,
          house: key === 'house' ? value !== '0' : d.house,
        }),
        { autosolve: true },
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

  const preview = useMemo(() => previewSteadyState(ctx, draft), [ctx, draft]);
  const isDirty = !!bundle && customBuildConfigKey(bundle.draft) !== customBuildConfigKey(draft);
  const shareQuery = useMemo(() => encodeCustomBuildQuery(draft, { generated: true, unknown }), [draft, unknown]);
  return {
    draft,
    notices,
    statusMessage,
    setStatusMessage,
    isSolving,
    bundle,
    preview,
    isDirty,
    shareQuery,
    invalidSplits,
    markSplitInvalid,
    updateDraft,
    applyPreset,
    generate,
    updateOverrides,
    resetOverrides,
    setStep,
    setTimelineSetting,
    hasInvalidSplitInput: Object.keys(invalidSplits).length > 0,
  };
}
