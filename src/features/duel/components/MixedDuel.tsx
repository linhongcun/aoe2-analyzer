import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type MutableRefObject } from 'react';
import { useLocation } from 'react-router-dom';
import { formatMixedUnitReplacedNote, isDuelExcludedUnit, sanitizeMixedDuelUnits } from '../../../domain/duelBudget';
import type { Mode } from '../../../domain/duelState';
import { decodeMixedDuel, emptyMixedDuel, encodeMixedDuel, mixedDataVersion, mixedRawRelicsDirty, type MixedDuelInput } from '../../../domain/mixedDuelParams';
import { emptyMixedDuelDecode, isPureMixedDuelEntry } from '../../../domain/mixedDuelParams';
import { mixedFight, MIXED_RULE, MIXED_RULE_LABEL, type MixedFightResult } from '../../../domain/mixedFight';
import type { MapTacticReturnSnapshot } from '../../../domain/mapTacticReturn';
import type { KiteOptions } from '../../../domain/contactKite';
import { makeSimContext } from '../../../domain/simulator';
import type { Unit } from '../../../domain/types';
import { unitOptionLabel } from '../../../domain/unitOptionLabel';
import { Icon } from '../../../shared/ui/Icon';
import { CivArtCredit } from '../../../shared/ui/CivArtCredit';
import { ListHead } from '../../../shared/ui/layout';
import { DATA_SOURCES } from '../../../shared/utils/dataInfo';
import type { CoreTreesResources } from '../../../shared/utils/useCoreTrees';
import { readDuelSourceState } from '../logic/duelContext';
import { MIXED_READY_SUMMARY, MIXED_STALE_SUMMARY, summarizeMixed } from '../logic/duelSummary';
import { buildExitSingleDuelParams, canRecoverSingleDuelSide, resolveMixedSide, stripIneligibleMixedRelics } from '../logic/mixedDuel';
import { mixedTrainingTransfer } from '../logic/mixedTrainingTransfer';
import { swapMixedDuelInput } from '../logic/duelSwap';
import { DuelModeBar, type TopMode } from './DuelModeBar';
import { MapTacticReturnBar, useMapTacticToolSearchParams } from '../../../shared/ui/MapTacticReturnBar';
import { DuelStickyResult } from './DuelStickyResult';
import { MixedBanners, type MixedNotice } from './MixedBanners';
import { MixedExitConfirm } from './MixedExitConfirm';
import { MixedSideEditor } from './MixedSideEditor';
import { MixedResult, MixedRules } from './MixedResult';
import { CONTACT_BOUNDARY } from './ContactSummary';
import { KiteContactBoundary } from './KiteSummaryCard';
import { buildDefaultMixedDuelParams, hasAnyKiteEnabled, mixedSideCanKite } from '../logic/duelKiteView';
import '../mixed-duel.css';

const DATA_VERSION = mixedDataVersion(DATA_SOURCES);
const EMPTY_MIXED_DECODE = emptyMixedDuelDecode(DATA_VERSION);
type ExitMode = Exclude<Mode, 't'>;

function runMixedFight(a: Parameters<typeof mixedFight>[0], b: Parameters<typeof mixedFight>[1], kite?: KiteOptions): MixedFightResult {
  try {
    return mixedFight(a, b, { recordReplay: true, ...(kite ? { kite } : {}) });
  } catch {
    return { status: 'error', reason: '运算异常，未生成有效结果。请更换配置后重试。' };
  }
}

export function MixedDuel({
  resources,
  pendingModeFocusRef,
  mapTacticReturn,
}: {
  resources: CoreTreesResources;
  pendingModeFocusRef?: MutableRefObject<TopMode | null>;
  mapTacticReturn: MapTacticReturnSnapshot | null;
}) {
  const [params, setParams] = useMapTacticToolSearchParams(mapTacticReturn?.id);
  const location = useLocation();
  const preservedSource = readDuelSourceState(location.state);
  const raw = params.toString();
  const pureEntry = isPureMixedDuelEntry(params);
  const decoded = useMemo(() => (pureEntry ? EMPTY_MIXED_DECODE : decodeMixedDuel(params)), [params, pureEntry]);
  const { input: decodedInput, errors: protocolErrors, sharedErrors, sideErrors, legacy } = decoded;
  const rawRelicsDirty = useMemo(() => (pureEntry ? false : mixedRawRelicsDirty(params)), [params, pureEntry]);
  const sanitized = useMemo(
    () => (pureEntry || protocolErrors.length ? { input: decodedInput, positions: [] as string[] } : sanitizeMixedDuelUnits(decodedInput)),
    [decodedInput, protocolErrors.length, pureEntry],
  );
  const input = sanitized.input;
  const linkStateReplaced = (location.state as { duelMixedUnitReplaced?: string[] } | null)?.duelMixedUnitReplaced;
  const replacedPositions = useMemo(
    () => (sanitized.positions.length ? sanitized.positions : (linkStateReplaced ?? [])),
    [sanitized.positions, linkStateReplaced],
  );
  const core = resources.core.data,
    trees = resources.trees.data;
  const dataMismatch = !pureEntry && input.data !== DATA_VERSION;
  const loadError = resources.core.error || resources.trees.error;
  const ctx = useMemo(() => (core && trees ? makeSimContext(core.techs, trees) : null), [core, trees]);
  useEffect(() => {
    if (pureEntry || protocolErrors.length || legacy || dataMismatch) return;
    const hasRelicsToValidate = rawRelicsDirty || Boolean(input.a.relics) || Boolean(input.b.relics);
    if (hasRelicsToValidate && !core && !loadError) return;
    const nextA = core ? stripIneligibleMixedRelics(core, input.a) : input.a;
    const nextB = core ? stripIneligibleMixedRelics(core, input.b) : input.b;
    const relicsChanged = rawRelicsDirty || nextA.relics !== input.a.relics || nextB.relics !== input.b.relics;
    if (!sanitized.positions.length && !relicsChanged) return;
    const nextState: Record<string, unknown> = {
      ...(preservedSource ? { duelSource: preservedSource } : {}),
      ...(replacedPositions.length ? { duelMixedUnitReplaced: replacedPositions } : {}),
    };
    setParams(encodeMixedDuel({ ...input, a: nextA, b: nextB }), {
      replace: true,
      ...(Object.keys(nextState).length ? { state: nextState } : {}),
    });
  }, [sanitized, input, rawRelicsDirty, core, loadError, protocolErrors.length, legacy, dataMismatch, setParams, preservedSource, replacedPositions, pureEntry]);
  useEffect(() => {
    if (!pureEntry || !core || !ctx || loadError) return;
    const nextParams = buildDefaultMixedDuelParams(ctx, core.unitById);
    if (!nextParams) return;
    setParams(nextParams, { replace: true, ...(preservedSource ? { state: { duelSource: preservedSource } } : {}) });
  }, [pureEntry, core, ctx, loadError, setParams, preservedSource]);
  const view = useMemo(() => {
    if (!core || !ctx || pureEntry) return null;
    try {
      return { a: resolveMixedSide(ctx, core, input.a, 'a'), b: resolveMixedSide(ctx, core, input.b, 'b'), error: '' };
    } catch {
      return { a: null, b: null, error: '资料或属性解析异常，未生成战果。请重试资料，或更换单位后再计算。' };
    }
  }, [core, ctx, input, pureEntry]);
  const fields = [...(view?.a?.errors ?? []), ...(view?.b?.errors ?? [])];
  const ready = !!core && !!ctx && !loadError && !pureEntry;
  const canCompute = ready && !legacy && !protocolErrors.length && !dataMismatch && !view?.error && !!view?.a?.army && !!view.b?.army;
  const training = useMemo(() => {
    if (!core || !trees || !view?.a || !view.b) return null;
    const from = (side: 'a' | 'b') => {
      const messages = !ready
        ? ['资料尚未就绪。']
        : legacy
          ? ['请先载入新规则。']
          : sharedErrors.length
            ? sharedErrors
            : dataMismatch
              ? ['请先确认使用当前固定数据重新校验。']
              : sideErrors[side];
      return messages.length
        ? { errors: messages.map((message) => ({ field: '', message })) }
        : mixedTrainingTransfer({ core, trees }, input[side], side, view[side]!);
    };
    return { a: from('a'), b: from('b') };
  }, [core, trees, view, ready, legacy, sharedErrors, dataMismatch, sideErrors, input]);
  const fullUnits = useMemo(() => (core ? core.units.filter((u) => u.civs.length && !isDuelExcludedUnit(u.id)) : []), [core]);
  const unitEntries = useMemo(() => fullUnits.map((u) => ({ u })), [fullUnits]);
  const formatUnitLabel = useMemo(() => (core ? (unit: Unit) => unitOptionLabel({ core }, unit, fullUnits) : (unit: Unit) => unit.zh), [core, fullUnits]);
  const [manualOutcome, setManualOutcome] = useState<{ signature: string; result: MixedFightResult } | null>(null);
  const [autoEligible, setAutoEligible] = useState(() => !loadError);
  const [hasRun, setHasRun] = useState(false);
  const [pendingUserEditRaw, setPendingUserEditRaw] = useState<string | null>(null);
  const [focusTick, setFocusTick] = useState(0);
  const [resultEl, setResultEl] = useState<HTMLElement | null>(null);
  const [calcEl, setCalcEl] = useState<HTMLDivElement | null>(null);
  const [notice, setNotice] = useState<MixedNotice | null>(null);
  const [shareFallback, setShareFallback] = useState('');
  const [exitMode, setExitMode] = useState<ExitMode | null>(null);
  const shareRequest = useRef(0);
  const originFocus = useRef<HTMLElement | null>(null);
  const pendingKeyboardExit = useRef(false);
  const resultNodeRef = useRef<HTMLElement | null>(null);
  const resultHeading = useRef<HTMLHeadingElement>(null);
  const configError = useRef<HTMLElement>(null);
  const pendingResultFocusRef = useRef<{ signature: string; scroll: boolean } | null>(null);
  const upgradeFocus = useRef<string | null>(null);
  const bindResultEl = useCallback((el: HTMLElement | null) => {
    resultNodeRef.current = el;
    setResultEl(el);
  }, []);
  const [scope, setScope] = useState({ raw, core, trees, loadError });
  if (scope.raw !== raw || scope.core !== core || scope.trees !== trees || scope.loadError !== loadError) {
    const rawChanged = scope.raw !== raw;
    setScope({ raw, core, trees, loadError });
    if (manualOutcome?.signature !== raw) setManualOutcome(null);
    setExitMode(null);
    setShareFallback('');
    setNotice(null);
    if (loadError) {
      setAutoEligible(false);
    } else if (rawChanged) {
      if (pendingUserEditRaw === raw) {
        setPendingUserEditRaw(null);
      } else {
        setPendingUserEditRaw(null);
        setAutoEligible(true);
        setHasRun(false);
      }
    }
  }
  useLayoutEffect(
    () => () => {
      shareRequest.current++;
    },
    [raw, core, trees, loadError],
  );
  useLayoutEffect(() => {
    const target = pendingModeFocusRef?.current;
    if (!target) return;
    const button = document.querySelector<HTMLButtonElement>(`#duel [role="radiogroup"][aria-label="模式"] button[data-mode="${target}"]`);
    pendingModeFocusRef.current = null;
    button?.focus();
  }, [pendingModeFocusRef]);
  const kite = useMemo<KiteOptions | undefined>(() => {
    const aOn = input.a.kite === true && Boolean(view?.a && mixedSideCanKite(view.a));
    const bOn = input.b.kite === true && Boolean(view?.b && mixedSideCanKite(view.b));
    return aOn || bOn ? { a: aOn, b: bOn } : undefined;
  }, [input.a.kite, input.b.kite, view]);
  const manualResult = canCompute && manualOutcome?.signature === raw ? manualOutcome.result : null;
  const autoResult = useMemo<MixedFightResult | null>(() => {
    if (!autoEligible || !canCompute || manualResult || !view?.a?.army || !view.b?.army) return null;
    return runMixedFight(view.a.army, view.b.army, kite);
  }, [autoEligible, canCompute, manualResult, view, kite]);
  const result = manualResult ?? autoResult;
  const stale = !result && hasRun;
  const update = (next: MixedDuelInput) => {
    setNotice(null);
    const nextParams = encodeMixedDuel(next);
    const nextRaw = nextParams.toString();
    if (nextRaw === raw) return;
    if (result) setHasRun(true);
    setAutoEligible(false);
    setManualOutcome(null);
    setPendingUserEditRaw(nextRaw);
    setParams(nextParams, { replace: true, ...(preservedSource ? { state: { duelSource: preservedSource } } : {}) });
  };
  const focusField = (id: string) => {
    const element = document.getElementById(id);
    if (!element) return;
    const details = element.closest('details');
    if (details) details.open = true;
    element.focus();
    element.scrollIntoView({ block: 'center', behavior: 'smooth' });
  };
  const compute = (scrollToResult = false) => {
    if (!canCompute || !view?.a?.army || !view.b?.army) return;
    const nextResult = runMixedFight(view.a.army, view.b.army, kite);
    setHasRun(true);
    setAutoEligible(false);
    setManualOutcome({ signature: raw, result: nextResult });
    pendingResultFocusRef.current = { signature: raw, scroll: scrollToResult };
    setFocusTick((t) => t + 1);
  };
  const upgrade = () => {
    if (!legacy || !ready) return;
    const next = { ...input, rule: MIXED_RULE, data: DATA_VERSION };
    const nextParams = encodeMixedDuel(next);
    const signature = nextParams.toString();
    setNotice(null);
    setAutoEligible(false);
    setPendingUserEditRaw(signature);
    if (view?.a?.army && view.b?.army) {
      const nextResult = runMixedFight(view.a.army, view.b.army, kite);
      setHasRun(true);
      setManualOutcome({ signature, result: nextResult });
      pendingResultFocusRef.current = { signature, scroll: false };
      setFocusTick((t) => t + 1);
    } else {
      setManualOutcome(null);
      upgradeFocus.current = signature;
    }
    setParams(nextParams, { replace: true, ...(preservedSource ? { state: { duelSource: preservedSource } } : {}) });
  };
  const exit = (mode: ExitMode, viaKeyboard = false) => {
    const a = input.a.rows[0],
      b = input.b.rows[0];
    const requireQty = mode === 'n';
    if (
      !a ||
      !b ||
      !ready ||
      !core ||
      !ctx ||
      protocolErrors.length ||
      dataMismatch ||
      !canRecoverSingleDuelSide(ctx, core, input.a, requireQty) ||
      !canRecoverSingleDuelSide(ctx, core, input.b, requireQty)
    ) {
      if (pendingModeFocusRef) pendingModeFocusRef.current = null;
      pendingKeyboardExit.current = false;
      setNotice({ kind: 'error', text: '无法恢复单兵种：请先为双方配置有效的第一行与共享上下文，再切换模式。' });
      return;
    }
    if (pendingModeFocusRef) pendingModeFocusRef.current = viaKeyboard ? mode : null;
    pendingKeyboardExit.current = false;
    setParams(buildExitSingleDuelParams(core, input, view, mode, preservedSource));
  };
  const requestExit = (mode: ExitMode, trigger: HTMLElement, viaKeyboard = false) => {
    originFocus.current = trigger;
    if (!input.a.rows[0] || !input.b.rows[0]) {
      if (pendingModeFocusRef) pendingModeFocusRef.current = null;
      pendingKeyboardExit.current = false;
      setNotice({ kind: 'error', text: '无法恢复单兵种：空军队没有可保留的第一行，请先添加单位。' });
      return;
    }
    if (input.a.rows.length > 1 || input.b.rows.length > 1) {
      pendingKeyboardExit.current = viaKeyboard;
      setExitMode(mode);
    } else exit(mode, viaKeyboard);
  };
  const closeConfirm = () => {
    if (pendingModeFocusRef) pendingModeFocusRef.current = null;
    pendingKeyboardExit.current = false;
    setExitMode(null);
    requestAnimationFrame(() => originFocus.current?.focus());
  };
  const share = async () => {
    if (!canCompute) return;
    const url = window.location.href;
    const request = ++shareRequest.current;
    const current = () => request === shareRequest.current && window.location.href === url;
    try {
      await navigator.clipboard.writeText(url);
      if (!current()) return;
      setNotice({ kind: 'status', text: '混编配置链接已复制；按当前数据打开将自动计算。' });
      setShareFallback('');
    } catch {
      if (!current()) return;
      setNotice({ kind: 'error', text: '复制失败，请选择下方完整链接后手动复制。' });
      setShareFallback(url);
    }
  };
  useLayoutEffect(() => {
    const pending = pendingResultFocusRef.current;
    if (result && pending && pending.signature === raw) {
      pendingResultFocusRef.current = null;
      if (pending.scroll && resultNodeRef.current) {
        const reduced =
          typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        resultNodeRef.current.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
        resultHeading.current?.focus({ preventScroll: true });
      } else {
        resultHeading.current?.focus();
      }
    } else if (pending && pending.signature !== raw) {
      pendingResultFocusRef.current = null;
    }
    if (upgradeFocus.current === raw) {
      upgradeFocus.current = null;
      configError.current?.focus();
    }
  }, [raw, result, focusTick]);
  const stickyState = useMemo(() => {
    if (!canCompute || result?.status === 'error') return null;
    if (result) {
      const summary = summarizeMixed(result, input);
      return summary ? { summary, tone: 'result' as const, targetEl: resultEl, ariaLabel: '当前混编对战结果摘要' } : null;
    }
    if (stale) {
      return { summary: MIXED_STALE_SUMMARY, tone: 'stale' as const, targetEl: calcEl, ariaLabel: '混编配置已变化提醒' };
    }
    return { summary: MIXED_READY_SUMMARY, tone: 'ready' as const, targetEl: calcEl, ariaLabel: '混编配置已就绪提示' };
  }, [canCompute, result, input, stale, resultEl, calcEl]);
  return (
    <section id="duel" className="pane mixed-duel" data-testid="mixed-duel">
      <ListHead level={1} title="混编对战" desc="按行序配置两支军队，比较占位和射程先手对战损的影响。" />
      {mapTacticReturn && <MapTacticReturnBar snapshot={mapTacticReturn} />}
      {replacedPositions.length > 0 && (
        <p className="note" role="status" data-t="duel-unit-replaced">
          {formatMixedUnitReplacedNote(replacedPositions)}
        </p>
      )}
      <DuelModeBar
        active="mix"
        onSelect={(nextMode, trigger, viaKeyboard) => {
          if (nextMode !== 'mix') requestExit(nextMode, trigger, viaKeyboard);
        }}
      />
      <MixedRules />
      <MixedBanners
        legacy={legacy}
        dataMismatch={dataMismatch}
        dataVersion={DATA_VERSION}
        input={input}
        ready={ready}
        loadError={loadError}
        notice={notice}
        protocolErrors={protocolErrors}
        viewError={view?.error ?? ''}
        fields={fields}
        configErrorRef={configError}
        onUpgrade={upgrade}
        onResetBroken={() => update(emptyMixedDuel(DATA_VERSION))}
        onConfirmDataVersion={() => update({ ...input, data: DATA_VERSION })}
        onRetry={resources.retry}
        onFocusField={focusField}
      />
      <DuelStickyResult
        summary={stickyState?.summary ?? null}
        targetEl={stickyState?.targetEl ?? null}
        headingRef={resultHeading}
        tone={stickyState?.tone}
        ariaLabel={stickyState?.ariaLabel}
        action={
          stickyState && stickyState.tone !== 'result'
            ? {
                label: stickyState.tone === 'stale' ? '重新计算' : '立即计算',
                icon: stickyState.tone === 'stale' ? 'rotate-ccw' : 'calculator',
                iconPosition: 'before',
                onClick: () => compute(true),
              }
            : undefined
        }
      />
      {core && view?.a && view.b && training && (
        <fieldset disabled={!ready || !!protocolErrors.length} className="mix-editor-fieldset">
          <legend className="sr-only">双方混编配置</legend>
          <div className="mix-sides">
            <MixedSideEditor
              side="a"
              input={input.a}
              view={view.a}
              core={core}
              ctx={ctx!}
              units={unitEntries}
              formatUnitLabel={formatUnitLabel}
              transfer={training.a}
              focusField={focusField}
              onChange={(value, message) => {
                update({ ...input, a: value });
                if (message) requestAnimationFrame(() => setNotice({ kind: 'status', text: message }));
              }}
            />
            <button type="button" className="mix-swap" aria-label="互换 A、B 双方" onClick={() => update(swapMixedDuelInput(input))}>
              <Icon name="arrow-left-right" />
              <span className="mix-swap-short" aria-hidden="true">
                互换
              </span>
              <span className="mix-swap-long" aria-hidden="true">
                互换 A / B 双方
              </span>
            </button>
            <MixedSideEditor
              side="b"
              input={input.b}
              view={view.b}
              core={core}
              ctx={ctx!}
              units={unitEntries}
              formatUnitLabel={formatUnitLabel}
              transfer={training.b}
              focusField={focusField}
              onChange={(value, message) => {
                update({ ...input, b: value });
                if (message) requestAnimationFrame(() => setNotice({ kind: 'status', text: message }));
              }}
            />
          </div>
        </fieldset>
      )}
      <div className="mix-calculate" ref={setCalcEl}>
        <div>
          <strong>{canCompute ? '双方配置已就绪' : legacy ? '等待按新规则重算' : '配置尚未就绪'}</strong>
          <p className="note">占比由数量派生，仅用于阅读，不参与伤害分配。</p>
        </div>
        <button type="button" className="pri" disabled={!canCompute} onClick={() => compute(false)}>
          <Icon name="calculator" />
          计算混编结果
        </button>
        <button type="button" data-testid="mix-share" disabled={!canCompute} onClick={share}>
          <Icon name="copy" />
          复制当前配置链接
        </button>
      </div>
      {!canCompute && !legacy && <p className="note">配置尚未有效，修正上述字段、资料或版本问题后才能分享。</p>}
      {shareFallback && canCompute && (
        <label className="mix-share-fallback">
          完整混编配置链接（可选择复制）
          <textarea readOnly rows={4} value={shareFallback} onFocus={(event) => event.currentTarget.select()} />
        </label>
      )}
      <div className="mix-result-anchor" aria-live="polite" aria-atomic="true">
        {!result && (
          <p className="mix-info" role="status">
            {legacy ? '按新规则计算后，结果会显示在这里。' : stale ? '配置已变化，请重新计算。' : '尚未计算；修改配置后旧结果立即失效，请重新计算。'}
          </p>
        )}
        {result?.status === 'error' && (
          <div role="alert" className="mix-error">
            <h2 ref={resultHeading} tabIndex={-1}>
              结果未生成
            </h2>
            <p>{result.reason}</p>
          </div>
        )}
      </div>
      {result && result.status !== 'error' && view?.a && view.b && (
        <MixedResult
          result={result}
          input={input}
          a={view.a}
          b={view.b}
          formatUnitLabel={formatUnitLabel}
          resultElRef={bindResultEl}
          headingRef={resultHeading}
          onEdit={() => focusField('mix-a-civ')}
          onShare={share}
        />
      )}
      <p className="note mix-footer">拐点、盈亏平衡可在单兵种模式查看。</p>
      <p className="note mix-footer">
        固定数据 <span className="num nw">DE {DATA_SOURCES.patch?.build ?? '未知'}</span> · {MIXED_RULE_LABEL}
      </p>
      <p className="note mix-footer">
        {result && result.status !== 'error' && hasAnyKiteEnabled(result.contact.kite) ? <KiteContactBoundary /> : CONTACT_BOUNDARY}
      </p>
      {core && view?.a && view.b && <CivArtCredit civs={[input.a.civ, input.b.civ]} />}
      {exitMode && (
        <MixedExitConfirm
          onCancel={closeConfirm}
          onConfirm={() => {
            const target = exitMode;
            const viaKeyboard = pendingKeyboardExit.current;
            setExitMode(null);
            exit(target, viaKeyboard);
          }}
        />
      )}
    </section>
  );
}
