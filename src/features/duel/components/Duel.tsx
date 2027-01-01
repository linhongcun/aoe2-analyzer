/** 工具：单位 PK（1v1 / N vs M / 等资源 / 混编），URL 与结果协调。 */
import { lazy, useEffect, useLayoutEffect, useMemo, useRef, useState, type MutableRefObject } from 'react';
import { useLocation, useNavigate, useNavigationType, useSearchParams } from 'react-router-dom';
import type { KiteOptions } from '../../../domain/contactKite';
import { damageByClass } from '../../../domain/duel';
import { buildDuelBudgetErrorParts, isDuelExcludedUnit, resolveSideBudgetCount } from '../../../domain/duelBudget';
import {
  canonDuelEnv, canonDuelFriendlyFire, canonDuelKite, canonDuelParams, canonDuelRelics, canonDuelSeed,
  decodeDuelEnv, decodeDuelFriendlyFire, decodeDuelKite, decodeDuelParams, decodeDuelRelics, decodeDuelSeed,
  DUEL_DEFAULT_SEED, parseDuelNumericInput, type DuelElevation, type DuelEnvState, type DuelStaggered, type DuelTerrain,
} from '../../../domain/duelParams';
import { fmtSide, type SideSpec } from '../../../domain/duelState';
import { unitRelicBonus } from '../../../domain/effects';
import { collapse } from '../../../domain/family';
import { isMixedDuelLink } from '../../../domain/mixedDuelParams';
import { realCostOf } from '../../../domain/realCost';
import { makeSimContext } from '../../../domain/simulator';
import { unitTrainCount } from '../../../domain/trainBatch';
import { resolveUnitOrForm, resolveUnitOrFormFromMap } from '../../../domain/unitForm';
import { CivArtCredit } from '../../../shared/ui/CivArtCredit';
import { Loading } from '../../../shared/ui/widgets';
import { DATA_SOURCES } from '../../../shared/utils/dataInfo';
import { useRouteScrollContext } from '../../../shared/utils/routeScrollOwner';
import { useCoreTrees, type CoreTreesResources } from '../../../shared/utils/useCoreTrees';
import '../duel-headings.css';
import { createDuelCapPatchApplier } from '../logic/duelCap';
import { clampHeroCountForMixed, clampImplicitHeroGroupParams, evaluateDuelHeroBlock, getDuelHeroTrainLimit, heroUnitSwitchQtyPatch } from '../logic/duelHeroPolicy';
import { singleSideInvestment } from '../logic/duelInvestment';
import { buildEnterMixedParams, rawUid, resolveDuelKiteEligibility, techFieldInvalid } from '../logic/duelKiteView';
import {
  createDuelModeMemory, duelGroupSourceText, markDuelInternalNavigation, memoryDecodedDuelParams,
  reconcileDuelModeMemory, recordDuelNumericEdit, seedDuelModeMemory, setDuelEqualModeMemory,
  setMixedEntryQuantities, stripInactiveDuelNumericParams, swapDuelGroupMemory, syncDuelModeMemoryValues,
  type DuelModeMemory,
} from '../logic/duelModeMemory';
import { readLinkAdjustedParams, resolveDuelMixedHint, swapDuelNumericDrafts } from '../logic/duelNumericDraft';
import { DEF_A, DEF_B, FULL_DAMAGE, parseDuelSpec, SIMPLE_DAMAGE } from '../logic/duelPageDefaults';
import { useDuelPanelState } from '../hooks/useDuelPanelState';
import { canonicalizeDuelSide, isUnavail, resolve, type DuelAutoSwitchInfo, type DuelNoticeAction, type SideState } from '../logic/duelSide';
import { swapSingleDuelParams } from '../logic/duelSwap';
import { singleDuelHasModeledSplash } from '../logic/friendlyFireView';
import { AgeComparison } from './AgeComparison';
import { BreakEven } from './BreakEven';
import { SingleDuelSummaryCard } from './DuelComparison';
import { DuelConfigShare } from './DuelConfigShare';
import { DuelLinkNotices } from './DuelContextBar';
import { DuelModeBar, type TopMode } from './DuelModeBar';
import { DuelModelNote, type DuelModelResultKind } from './DuelModelNote';
import { DuelModeParams } from './DuelModeParams';
import { DuelPageHead } from './DuelPageHead';
import { Side } from './DuelSelection';
import { SwapSidesButton } from './DuelSharedParts';
import { DuelStage } from './DuelStage';
import { pairBatchQtyPatch } from './DuelTradeAndBudget';
const MixedDuel = lazy(() => import('./MixedDuel').then((m) => ({ default: m.MixedDuel })));
import { UpgradeComparison } from './UpgradeComparison';
import { useDuelNumericState } from './useDuelNumericState';

const SOURCE_LABELS = { manual: '手填', link: '链接', default: '默认' } as const;
const DUEL_MODEL_OPEN_BY_ENTRY = new Map<string, boolean>();
const MAX_DUEL_MODEL_MEMORY = 64;

function rememberDuelModelOpen(entryId: string, open: boolean): void {
  DUEL_MODEL_OPEN_BY_ENTRY.delete(entryId);
  DUEL_MODEL_OPEN_BY_ENTRY.set(entryId, open);
  if (DUEL_MODEL_OPEN_BY_ENTRY.size > MAX_DUEL_MODEL_MEMORY) {
    const oldest = DUEL_MODEL_OPEN_BY_ENTRY.keys().next().value;
    if (oldest !== undefined) DUEL_MODEL_OPEN_BY_ENTRY.delete(oldest);
  }
}

export default function Duel() {
  const resources = useCoreTrees();
  const [params] = useSearchParams();
  const mixed = isMixedDuelLink(params);
  const pendingModeFocusRef = useRef<TopMode | null>(null);
  const [modeMemory] = useState(() => {
    const memory = createDuelModeMemory();
    seedDuelModeMemory(memory, params, resources.core.data ? (uid) => getDuelHeroTrainLimit(resources.core.data!.unitById[Number(uid)]) : null);
    return memory;
  });
  useEffect(() => () => void (pendingModeFocusRef.current = null), []);
  return mixed
    ? <MixedDuel resources={resources} pendingModeFocusRef={pendingModeFocusRef} modeMemory={modeMemory} />
    : <DuelCalculator resources={resources} pendingModeFocusRef={pendingModeFocusRef} modeMemory={modeMemory} />;
}

function DuelCalculator({
  resources, pendingModeFocusRef, modeMemory,
}: {
  resources: CoreTreesResources; pendingModeFocusRef: MutableRefObject<TopMode | null>; modeMemory: DuelModeMemory;
}) {
  const core = resources.core.data;
  const trees = resources.trees.data;
  const [sp, setSp] = useSearchParams();
  const [sideNotices, setSideNotices] = useState<Partial<Record<'a' | 'b', { sideKey: string; info: DuelAutoSwitchInfo }>>>({});
  const [resultKind, setResultKind] = useState<DuelModelResultKind>('none');
  const anchorHandledRef = useRef<{ key: string; hash: string } | null>(null);
  const anchorCanonReplaceRef = useRef(false);
  const location = useLocation();
  const navigate = useNavigate();
  const navigationType = useNavigationType();
  const hasUpgrade = ['base', 'fixed', 'basev', 'baser', 'fixedr'].some((key) => sp.has(key));
  const linkState = location.state as { duelLinkInvalid?: boolean; duelUnitReplaced?: boolean; duelParamsAdjusted?: unknown; duelMixedQtyNotice?: unknown } | null;
  const linkStateAdjusted = useMemo(() => readLinkAdjustedParams(linkState?.duelParamsAdjusted), [linkState?.duelParamsAdjusted]);
  const mixedQtyNotice = typeof linkState?.duelMixedQtyNotice === 'string' ? linkState.duelMixedQtyNotice : '';
  const aParam = sp.get('a');
  const bParam = sp.get('b');
  const rawParams = [aParam, bParam];
  const uidInvalid = !!core && rawParams.some((raw) => {
    if (!raw) return false;
    const uid = rawUid(raw);
    return uid === null || !resolveUnitOrForm(core.units, core.unitById, uid);
  });
  const invalidLink = (linkState?.duelLinkInvalid ?? false) || techFieldInvalid(aParam) || techFieldInvalid(bParam) || uidInvalid;
  const unitReplaced = (linkState?.duelUnitReplaced ?? false) || (!hasUpgrade && rawParams.some((raw) => {
    const uid = raw ? rawUid(raw) : null;
    return uid !== null && isDuelExcludedUnit(uid);
  }));

  const ctx = useMemo(() => (core && trees ? makeSimContext(core.techs, trees) : null), [core, trees]);
  const productionContext = useMemo(() => (core && trees ? { core, trees } : null), [core, trees]);
  const getHeroLimit = useMemo(() => (core ? (uid: string | number | null | undefined) => getDuelHeroTrainLimit(core.unitById[Number(uid)]) : null), [core]);
  const kite = decodeDuelKite(sp), relics = decodeDuelRelics(sp), seed = decodeDuelSeed(sp), friendlyFire = decodeDuelFriendlyFire(sp);
  const env = useMemo(() => decodeDuelEnv(sp), [sp]);
  const isCustomSeed = seed !== DUEL_DEFAULT_SEED;
  const A = useMemo<SideState | null>(() => (core && ctx ? resolve(ctx, core.unitById, parseDuelSpec(aParam, DEF_A, hasUpgrade), DEF_A.uid, relics.a) : null), [core, ctx, aParam, hasUpgrade, relics.a]);
  const B = useMemo<SideState | null>(() => (core && ctx ? resolve(ctx, core.unitById, parseDuelSpec(bParam, DEF_B, hasUpgrade), DEF_B.uid, relics.b) : null), [core, ctx, bParam, hasUpgrade, relics.b]);
  const modelReady = Boolean(core && ctx && A && B);
  const heroLimits = useMemo(() => ({ a: A && !isUnavail(A) ? getDuelHeroTrainLimit(A.owner) : null, b: B && !isUnavail(B) ? getDuelHeroTrainLimit(B.owner) : null }), [A, B]);
  const historyIdx = typeof window !== 'undefined' ? (window.history.state as { idx?: number } | null)?.idx : null;
  reconcileDuelModeMemory(modeMemory, sp, navigationType, location.key, historyIdx, getHeroLimit);
  const decodedParams = useMemo(() => {
    const base = memoryDecodedDuelParams(modeMemory, decodeDuelParams(sp), sp, modelReady ? heroLimits : undefined);
    if (!modelReady) return base;
    const clamped = clampImplicitHeroGroupParams(sp, base.mode, A, B, base.na, base.nb);
    return clamped.na === base.na && clamped.nb === base.nb ? base : { ...base, ...clamped };
  }, [modeMemory, sp, modelReady, heroLimits, A, B]);
  const { mode, na, nb, bud, vils, mins } = decodedParams;
  const eq = mode === 'r' || mode === 'w' || mode === 't';

  const canon = new URLSearchParams(sp);
  for (const dropKey of ['me', 'opp', 'practice']) canon.delete(dropKey);
  const uiKiteEligible = resolveDuelKiteEligibility(mode, A, B);
  const relicBonusA = A && !isUnavail(A) ? unitRelicBonus(A.civ, A.u) : null;
  const relicBonusB = B && !isUnavail(B) ? unitRelicBonus(B.civ, B.u) : null;
  const canonRelicMax = !A || !B || hasUpgrade ? undefined : { a: relicBonusA?.maxRelics ?? 0, b: relicBonusB?.maxRelics ?? 0 };
  const canonFfEligible = !A || !B || hasUpgrade ? undefined : mode !== '1' && !isUnavail(A) && !isUnavail(B) && singleDuelHasModeledSplash(A, B);
  if (!hasUpgrade) {
    canon.set('a', fmtSide(canonicalizeDuelSide(core, parseDuelSpec(aParam, DEF_A, false), DEF_A)));
    canon.set('b', fmtSide(canonicalizeDuelSide(core, parseDuelSpec(bParam, DEF_B, false), DEF_B)));
    canon.set('m', mode);
  }
  const incoming = sp.toString();
  const canonStr = stripInactiveDuelNumericParams(
    canonDuelEnv(canonDuelFriendlyFire(canonDuelSeed(
      canonDuelRelics(canonDuelKite(canonDuelParams(canon, decodedParams), kite, hasUpgrade ? undefined : uiKiteEligible), relics, canonRelicMax),
      seed,
    ), friendlyFire, canonFfEligible), env, hasUpgrade ? true : mode !== '1'),
    mode,
  ).toString();
  const canonSearch = canonStr ? `?${canonStr}` : '';
  const { activeDrafts, numericErrors, hasNumericErrors, visibleParamsAdjusted, applySearch, set, onNumericChange, fieldVal } = useDuelNumericState({
    sp, setSp, location, navigationType, decodedParams, canonSearch, linkStateAdjusted,
  });
  const onApplyCapPatch = createDuelCapPatchApplier(sp, applySearch, modeMemory);

  useEffect(() => {
    if (!modelReady) return;
    syncDuelModeMemoryValues(modeMemory, mode, { na, nb, bud, vils, mins }, activeDrafts, heroLimits);
  }, [modelReady, mode, na, nb, bud, vils, mins, activeDrafts, modeMemory, heroLimits]);

  useEffect(() => {
    if (!modelReady || canonStr === incoming) return;
    const nextState = invalidLink || unitReplaced || visibleParamsAdjusted.length > 0 || mixedQtyNotice
      ? { ...(invalidLink ? { duelLinkInvalid: true } : {}), ...(unitReplaced ? { duelUnitReplaced: true } : {}), ...(visibleParamsAdjusted.length > 0 ? { duelParamsAdjusted: visibleParamsAdjusted } : {}), ...(mixedQtyNotice ? { duelMixedQtyNotice: mixedQtyNotice } : {}) }
      : undefined;
    if (location.hash === '#duel-model') {
      if (anchorHandledRef.current) anchorCanonReplaceRef.current = true;
      navigate({ pathname: location.pathname, search: canonSearch, hash: location.hash }, { replace: true, state: nextState });
    } else setSp(new URLSearchParams(canonStr), { replace: true, state: nextState });
  }, [modelReady, canonStr, canonSearch, incoming, setSp, navigate, location.pathname, location.hash, invalidLink, unitReplaced, visibleParamsAdjusted, mixedQtyNotice]);

  const { currentEntryId, suppressAnchorOnHistoryPop } = useRouteScrollContext();
  useEffect(() => {
    if (location.hash !== '#duel-model') {
      anchorHandledRef.current = null;
      anchorCanonReplaceRef.current = false;
      return;
    }
    if (anchorCanonReplaceRef.current && anchorHandledRef.current) {
      anchorHandledRef.current = { key: location.key, hash: location.hash };
      anchorCanonReplaceRef.current = false;
      return;
    }
    if (!modelReady) return;
    const details = document.getElementById('duel-model');
    if (!(details instanceof HTMLDetailsElement)) return;
    const onMemoryToggle = () => {
      rememberDuelModelOpen(currentEntryId, details.open);
    };
    details.addEventListener('toggle', onMemoryToggle);
    if (suppressAnchorOnHistoryPop) {
      const remembered = DUEL_MODEL_OPEN_BY_ENTRY.get(currentEntryId);
      if (remembered !== undefined) details.open = remembered;
      anchorHandledRef.current = { key: location.key, hash: location.hash };
      return () => details.removeEventListener('toggle', onMemoryToggle);
    }
    if (anchorHandledRef.current?.key === location.key && anchorHandledRef.current.hash === location.hash) {
      return () => details.removeEventListener('toggle', onMemoryToggle);
    }

    anchorHandledRef.current = { key: location.key, hash: location.hash };
    const remembered = DUEL_MODEL_OPEN_BY_ENTRY.get(currentEntryId);
    details.open = remembered ?? true;
    rememberDuelModelOpen(currentEntryId, details.open);
    const summary = details.querySelector('summary');
    summary?.focus({ preventScroll: true });

    const reduced = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const target = summary ?? details;
    const getSafeTop = () => {
      const topbar = document.querySelector('header.topbar');
      return (topbar ? Math.max(0, topbar.getBoundingClientRect().bottom) : 0) + 16;
    };
    const scrollToTarget = (behavior: ScrollBehavior) => {
      const top = Math.max(0, window.scrollY + target.getBoundingClientRect().top - getSafeTop());
      window.scrollTo({ top, behavior });
    };
    const isOccluded = () => {
      const rect = target.getBoundingClientRect();
      return rect.top < getSafeTop() - 2 || rect.top > window.innerHeight - 48;
    };

    let active = true;
    let corrected = false;
    let scrolling = !reduced;
    let timerId = 0;
    let rafId = 0;
    let ro: ResizeObserver | null = null;
    const cancel = () => {
      if (!active) return;
      active = false;
      if (timerId) window.clearTimeout(timerId);
      if (rafId) window.cancelAnimationFrame(rafId);
      ro?.disconnect();
      window.removeEventListener('wheel', cancel);
      window.removeEventListener('touchstart', cancel);
      window.removeEventListener('touchmove', cancel);
      window.removeEventListener('keydown', cancel);
      window.removeEventListener('pointerdown', cancel);
      window.removeEventListener('scrollend', onScrollEnd);
      details.removeEventListener('toggle', onToggle);
      details.removeEventListener('toggle', onMemoryToggle);
    };
    const maybeCorrect = () => {
      if (!active || corrected || scrolling || !details.open) return;
      if (isOccluded()) {
        corrected = true;
        scrollToTarget('instant');
        rafId = window.requestAnimationFrame(() => {
          rafId = 0;
          if (active && details.open && isOccluded()) scrollToTarget('instant');
          cancel();
        });
      }
    };
    const onScrollEnd = () => {
      scrolling = false;
      maybeCorrect();
    };
    const onToggle = () => {
      if (!details.open) cancel();
    };

    scrollToTarget(reduced ? 'instant' : 'smooth');
    window.addEventListener('wheel', cancel, { passive: true });
    window.addEventListener('touchstart', cancel, { passive: true });
    window.addEventListener('touchmove', cancel, { passive: true });
    window.addEventListener('keydown', cancel);
    window.addEventListener('pointerdown', cancel);
    window.addEventListener('scrollend', onScrollEnd);
    details.addEventListener('toggle', onToggle);

    const duelRoot = document.getElementById('duel');
    if (typeof ResizeObserver !== 'undefined' && duelRoot) {
      let seenInitial = false;
      ro = new ResizeObserver(() => {
        if (!seenInitial) { seenInitial = true; return; }
        maybeCorrect();
      });
      ro.observe(duelRoot);
    }
    if (typeof document.fonts?.ready?.then === 'function') {
      void document.fonts.ready.then(() => maybeCorrect());
    }
    timerId = window.setTimeout(() => {
      scrolling = false;
      maybeCorrect();
    }, reduced ? 160 : 600);

    return cancel;
  }, [location.hash, location.key, modelReady, currentEntryId, suppressAnchorOnHistoryPop]);

  useLayoutEffect(() => {
    const target = pendingModeFocusRef.current;
    if (!target || !core || !ctx) return;
    pendingModeFocusRef.current = null;
    document.querySelector<HTMLButtonElement>(`#duel [role="radiogroup"][aria-label="模式"] button[data-mode="${target}"]`)?.focus();
  }, [pendingModeFocusRef, core, ctx]);

  const fams = useMemo(() => (core ? collapse(core.units.filter((u) => u.civs.length && !isDuelExcludedUnit(u.id)), core.fam) : []), [core]);
  const effKiteA = Boolean(kite.a && uiKiteEligible?.a);
  const effKiteB = Boolean(kite.b && uiKiteEligible?.b);
  const kiteOpt = useMemo<KiteOptions | undefined>(() => (effKiteA || effKiteB ? { a: effKiteA, b: effKiteB } : undefined), [effKiteA, effKiteB]);

  const sideBudget = (s: SideState | null) => {
    if (!s || isUnavail(s) || !eq) return null;
    const unitSec = mode === 't' ? realCostOf({ ...s.disc, cost: s.training.price.cost, exact: s.training.price.exact }, s.age, s.civ).rc.total : 0;
    return resolveSideBudgetCount(mode, s.training.price.cost, unitSec, { bud, vils, mins }, unitTrainCount(s.owner));
  };
  const budgetA = sideBudget(A);
  const budgetB = sideBudget(B);
  const cnt = (s: SideState | null, b: ReturnType<typeof sideBudget>, n: number) => (!s || isUnavail(s) ? 1 : b ? b.count : mode === 'n' ? Math.floor(n) : 1);
  const cntA = cnt(A, budgetA, na);
  const cntB = cnt(B, budgetB, nb);
  const budgetErrorParts = A && B && !isUnavail(A) && !isUnavail(B) && budgetA && budgetB
    ? buildDuelBudgetErrorParts({ side: 'A', unitName: A.u.zh, resolved: budgetA }, { side: 'B', unitName: B.u.zh, resolved: budgetB }, { bud, vils, mins })
    : null;
  const heroBlock = useMemo(() => evaluateDuelHeroBlock({
    mode, A, B, cntA: hasNumericErrors ? null : cntA, cntB: hasNumericErrors ? null : cntB,
    budgetErrorParts: hasNumericErrors ? null : budgetErrorParts, hasNumericErrors, vils, mins, unitSecA: budgetA?.unitSec, unitSecB: budgetB?.unitSec,
  }), [mode, A, B, hasNumericErrors, cntA, cntB, budgetErrorParts, vils, mins, budgetA?.unitSec, budgetB?.unitSec]);
  const forcedA = Boolean(A && isUnavail(A));
  const forcedB = Boolean(B && isUnavail(B));
  const panelState = useDuelPanelState({ a: forcedA, b: forcedB });
  const anyPanelOpen = panelState.open.a || panelState.open.b;
  const lockA = forcedA || (panelState.linked && forcedB), lockB = forcedB || (panelState.linked && forcedA);
  const reasonA = forcedA ? '当前文明无法训练该单位，暂不可收起' : lockA ? 'B 方待修正，联动展开中暂不可收起' : undefined;
  const reasonB = forcedB ? '当前文明无法训练该单位，暂不可收起' : lockB ? 'A 方待修正，联动展开中暂不可收起' : undefined;
  const controlsIds = (k: 'a' | 'b') => (panelState.linked ? 'duel-form-a duel-form-b' : `duel-form-${k}`);

  if (!core || !ctx || !A || !B) {
    return (
      <section id="duel" className="pane">
        <DuelPageHead title="单位 PK" lead="选择双方单位、文明与科技，比较投入与战果。" />
        {resources.core.error || resources.trees.error ? (
          <p role="alert" className="duel-load-error">
            <span>对局资料加载失败，已选文明保留。</span>
            <button type="button" onClick={resources.retry}>重试资料</button>
          </p>
        ) : <Loading />}
      </section>
    );
  }

  const hasUnavail = isUnavail(A) || isUnavail(B);
  const hasNegative = !hasUnavail && [...damageByClass(A.F, B.F), ...damageByClass(B.F, A.F)].some((row) => row.damage < 0);
  const formulaTitle = hasUnavail
    ? '存在不可用单位，本场伤害未计算；简式仅适用于匹配类别没有负伤害贡献的情形。'
    : hasNegative
      ? '本场存在负伤害贡献；只对目标已入库且具有的护甲类别求和。'
      : '本场双方已匹配类别均无负伤害贡献，使用等价简式；一般规则保留负攻击扣减。';
  const clearSideNotice = (k: 'a' | 'b') =>
    setSideNotices((prev) => {
      if (!prev[k]) return prev;
      const copy = { ...prev };
      delete copy[k];
      return copy;
    });
  const upd = (k: 'a' | 'b', s: SideSpec, noticeAction: DuelNoticeAction = 'keep') => {
    if (isUnavail(A) || isUnavail(B)) panelState.pinOpen(k);
    const isA = k === 'a';
    const [qtyKey, kiteKey, relicKey] = isA ? (['na', 'ka', 'ra'] as const) : (['nb', 'kb', 'rb'] as const);
    const nextOwner = resolveUnitOrFormFromMap(core.unitById, s.uid)?.owner;
    const pairPatch = heroUnitSwitchQtyPatch(mode, qtyKey, nextOwner, activeDrafts[qtyKey] !== undefined ? {} : pairBatchQtyPatch(mode, k, (isA ? A : B).owner, nextOwner, isA ? na : nb));
    const nextSide = resolve(ctx, core.unitById, s, isA ? DEF_A.uid : DEF_B.uid, isA ? relics.a : relics.b);
    const dropKeys: string[] = [];
    const extraPatch: Record<string, string> = {};
    const nextRelicMax = !isUnavail(nextSide) ? (unitRelicBonus(nextSide.civ, nextSide.u)?.maxRelics ?? 0) : 0;
    const curRelics = isA ? relics.a : relics.b;
    if (nextRelicMax <= 0) { if (sp.has(relicKey)) dropKeys.push(relicKey); }
    else if (curRelics > nextRelicMax) extraPatch[relicKey] = String(nextRelicMax);
    const nextA = isA ? nextSide : A;
    const nextB = isA ? B : nextSide;
    if (!resolveDuelKiteEligibility(mode, nextA, nextB)?.[k] && sp.has(kiteKey)) dropKeys.push(kiteKey);
    if (!(mode !== '1' && !isUnavail(nextA) && !isUnavail(nextB) && singleDuelHasModeledSplash(nextA, nextB)) && sp.has('ff')) dropKeys.push('ff');
    if (noticeAction === 'clear') clearSideNotice(k);
    else if (noticeAction !== 'keep') setSideNotices((prev) => ({ ...prev, [k]: { sideKey: `${s.uid}.${s.civ}`, info: noticeAction } }));
    if (qtyKey in pairPatch && activeDrafts[qtyKey] !== undefined) {
      const nextSp = new URLSearchParams(sp);
      Object.entries({ [k]: fmtSide(s), ...pairPatch, ...extraPatch }).forEach(([ak, av]) => nextSp.set(ak, av));
      dropKeys.forEach((d) => nextSp.delete(d));
      const nextDrafts = { ...activeDrafts };
      delete nextDrafts[qtyKey];
      applySearch(nextSp, nextDrafts);
      return;
    }
    set({ [k]: fmtSide(s), ...pairPatch, ...extraPatch }, dropKeys);
  };
  const sideCntA = hasNumericErrors ? null : cntA;
  const sideCntB = hasNumericErrors ? null : cntB;
  const budgetMode: 'r' | 'w' = mode === 'w' ? 'w' : 'r';
  const sideBud = (mode === 'r' || mode === 'w') && !hasNumericErrors ? bud : 0;

  const renderSide = (k: 'a' | 'b') => {
    const isA = k === 'a';
    const side = isA ? A : B;
    const bound = sideNotices[k];
    return (
      <Side
        k={k} side={side} ctx={ctx} fams={fams} onChange={(s, noticeAction) => upd(k, s, noticeAction)}
        count={isA ? sideCntA : sideCntB} batches={hasNumericErrors ? null : ((isA ? budgetA : budgetB)?.batches ?? null)}
        bud={sideBud} budgetMode={budgetMode} time={mode === 't' ? [vils, mins] : null}
        hideTimeCount={mode === 't' && (hasNumericErrors || heroBlock?.kind === 'budget')} context={productionContext!}
        canKite={uiKiteEligible?.[k] ?? false} kite={isA ? effKiteA : effKiteB}
        onKiteChange={(v) => set(v ? { [isA ? 'ka' : 'kb']: '1' } : {}, v ? [] : [isA ? 'ka' : 'kb'])}
        relicBonus={isA ? relicBonusA : relicBonusB} relics={!isUnavail(side) ? side.relics : 0}
        onRelicsChange={(n) => set(n > 0 ? { [isA ? 'ra' : 'rb']: String(n) } : {}, n > 0 ? [] : [isA ? 'ra' : 'rb'])}
        autoSwitchNotice={bound && bound.sideKey === `${side.u.id}.${side.civ}` ? bound.info : null}
        hideHead hideTransfer={Boolean(heroBlock)} heroBlockedBudget={heroBlock?.kind === 'budget'} onDismissAutoSwitch={() => clearSideNotice(k)}
      />
    );
  };

  const applyHeroBudgetPrimary = () => {
    if (heroBlock?.kind !== 'budget' || !heroBlock.primary.enabled) return;
    if (heroBlock.primary.mode === 't') {
      recordDuelNumericEdit(modeMemory, 'vil', heroBlock.primary.vils);
      recordDuelNumericEdit(modeMemory, 'min', heroBlock.primary.mins);
      onApplyCapPatch({ vil: heroBlock.primary.vils, min: heroBlock.primary.mins });
    } else {
      recordDuelNumericEdit(modeMemory, 'bud', heroBlock.primary.bud);
      onApplyCapPatch({ bud: heroBlock.primary.bud });
    }
    requestAnimationFrame(() => { const el = document.getElementById(heroBlock.focusId) as HTMLInputElement | null; el?.focus({ preventScroll: true }); el?.select(); });
  };
  const applyHeroBudgetSecondary = () => {
    if (heroBlock?.kind !== 'budget' || !heroBlock.secondary.enabled) return;
    recordDuelNumericEdit(modeMemory, 'na', heroBlock.secondary.na);
    recordDuelNumericEdit(modeMemory, 'nb', heroBlock.secondary.nb);
    set({ m: 'n', na: String(heroBlock.secondary.na), nb: String(heroBlock.secondary.nb) }, ['bud', 'vil', 'min'], true);
    const targetFocusId = heroBlock.overB && !heroBlock.overA ? 'duel-nb' : 'duel-na';
    requestAnimationFrame(() => { const el = document.getElementById(targetFocusId) as HTMLInputElement | null; el?.focus({ preventScroll: true }); el?.select(); });
  };
  const enterMixed = (viaKeyboard: boolean) => {
    if (hasUnavail || hasNumericErrors || heroBlock) { pendingModeFocusRef.current = null; return; }
    pendingModeFocusRef.current = viaKeyboard ? 'mix' : null;
    setSideNotices({});
    const issueFor = (resolved: ReturnType<typeof sideBudget>, count: number | null) =>
      !eq ? null : resolved?.error === 'zero-cost' || count === null ? ('missing-price' as const) : count === 0 ? (mode === 't' ? ('under-time' as const) : ('under-budget' as const)) : count > 200 ? ('over-200' as const) : null;
    const rawEnterA = eq || mode === 'n' ? cntA : modeMemory.group.na, rawEnterB = eq || mode === 'n' ? cntB : modeMemory.group.nb;
    const enterA = rawEnterA !== null && !isUnavail(A) ? clampHeroCountForMixed(A.owner, rawEnterA) : rawEnterA;
    const enterB = rawEnterB !== null && !isUnavail(B) ? clampHeroCountForMixed(B.owner, rawEnterB) : rawEnterB;
    setMixedEntryQuantities(modeMemory, mode, enterA, enterB, { a: issueFor(budgetA, cntA), b: issueFor(budgetB, cntB) }, heroLimits);
    const nextParams = buildEnterMixedParams(A, B, mode, { na: modeMemory.group.na, nb: modeMemory.group.nb, cntA: enterA, cntB: enterB }, { a: effKiteA, b: effKiteB }, isCustomSeed ? seed : undefined, !friendlyFire, env);
    markDuelInternalNavigation(modeMemory, nextParams);
    setSp(nextParams);
  };

  return (
    <>
      <section id="duel" className="pane">
        <DuelPageHead
          title="单位 PK"
          lead="选择双方单位、文明与科技，比较投入与战果。"
          modeBar={
            <DuelModeBar
              active={eq ? 'r' : mode}
              tabTargetId={mode === 'n' ? 'duel-na' : eq ? `duel-eq-mode-${mode}` : 'duel-a-unit'}
              mixedDisabled={hasUnavail || hasNumericErrors || Boolean(heroBlock)}
              mixedHint={heroBlock ? '请先修正唯一英雄数量后再切混编。' : resolveDuelMixedHint(hasUnavail, hasNumericErrors)}
              onSelect={(nextMode, _trigger, viaKeyboard) => {
                if (nextMode === 'mix') { enterMixed(viaKeyboard); return; }
                const targetMode = nextMode === 'r' ? modeMemory.equalMode : nextMode;
                set({ m: targetMode }, targetMode === '1' ? ['be', 'tf', 'sf'] : ['be'], targetMode !== mode);
              }}
            />
          }
        />
        <DuelLinkNotices invalidLink={invalidLink} unitReplaced={unitReplaced} mixedQtyNotice={mixedQtyNotice} adjusted={visibleParamsAdjusted} />
        <DuelModeParams
          mode={mode} eq={eq} na={na} nb={nb} bud={bud} vils={vils} mins={mins}
          activeDrafts={activeDrafts} numericErrors={numericErrors} hasNumericErrors={hasNumericErrors}
          groupSourceText={duelGroupSourceText(modeMemory.group.source)}
          budgetSourceText={`${SOURCE_LABELS[modeMemory.budget.source]}预算 · ${bud}`}
          timeSourceText={`${SOURCE_LABELS[modeMemory.time.source]}时间 · ${vils} × ${mins} 分钟`}
          onNumericChange={(key, raw) => { recordDuelNumericEdit(modeMemory, key, parseDuelNumericInput(key, raw), key === 'na' ? heroLimits.a : key === 'nb' ? heroLimits.b : null); onNumericChange(key, raw); }}
          fieldVal={fieldVal}
          onEqualMode={(next) => { setDuelEqualModeMemory(modeMemory, next); set({ m: next }, [], mode !== next); }}
          onApplyCapPatch={onApplyCapPatch}
          onSelectWeightedBudget={(nextBud) => {
            recordDuelNumericEdit(modeMemory, 'bud', nextBud);
            const nextSp = new URLSearchParams(sp);
            nextSp.set('m', 'w');
            nextSp.set('bud', String(nextBud));
            applySearch(nextSp, {});
          }}
          A={A} B={B} cntA={sideCntA} cntB={sideCntB} heroBlock={heroBlock}
        />
        <DuelStage
          ctx={ctx} A={A} B={B} mode={mode} cntA={sideCntA} cntB={sideCntB} bud={sideBud} vils={vils} mins={mins}
          economyKey={mode === 'r' || mode === 'w' ? `bud=${bud}` : mode === 't' ? `vil=${vils}|min=${mins}` : ''}
          kite={kiteOpt} seed={seed} isCustomSeed={isCustomSeed} friendlyFireOnAllies={friendlyFire}
          onChangeFriendlyFire={(nextOn) => set(nextOn ? {} : { ff: '0' }, nextOn ? ['ff'] : [])}
          env={env}
          onChangeElevation={(nextEl: DuelElevation) => set(nextEl === 'flat' ? {} : { el: nextEl }, nextEl === 'flat' ? ['el'] : [])}
          onChangeTerrain={(nextTf: DuelTerrain) => set(nextTf === 'chokepoint' ? { tf: 'c' } : {}, nextTf === 'open' ? ['tf'] : [])}
          onChangeStaggered={(nextSf: DuelStaggered) => {
            const drop = nextSf === 'none' ? ['sf'] : [];
            if (sp.get('tf') === 's') drop.push('tf');
            set(nextSf === 'none' ? {} : { sf: nextSf }, drop);
          }}
          onApplyRadarEnv={(nextEnv: DuelEnvState) => {
            const patch: Record<string, string> = {};
            const drop: string[] = [];
            if (nextEnv.elevation === 'flat') drop.push('el'); else patch.el = nextEnv.elevation;
            if (nextEnv.terrain === 'chokepoint') patch.tf = 'c'; else drop.push('tf');
            if (nextEnv.staggered === 'none') drop.push('sf'); else patch.sf = nextEnv.staggered;
            set(patch, drop);
          }}
          onChangeSeed={(nextSeed) => set({ seed: String(nextSeed) })}
          onResetSeed={() => set({}, ['seed'])} budgetErrorParts={hasNumericErrors ? null : budgetErrorParts} inputErrors={numericErrors}
          onApplyCapPatch={onApplyCapPatch} onResultKindChange={setResultKind}
          onExpandConfigForFocus={(targetId) => panelState.expandAndFocus(targetId === 'duel-b-unit' ? 'b' : 'a', targetId)}
          onSwitchToMix={!hasUnavail && !hasNumericErrors && !heroBlock ? () => enterMixed(false) : undefined}
          heroBlock={heroBlock} onApplyHeroBudgetPrimary={applyHeroBudgetPrimary} onApplyHeroBudgetSecondary={applyHeroBudgetSecondary}
        >
          <div className="duel-sides">
            <SingleDuelSummaryCard
              k="a" side={A} count={sideCntA} investment={!isUnavail(A) ? singleSideInvestment(A, mode, sideCntA, budgetA?.batches ?? null) : null}
              mode={mode} unitSec={budgetA?.unitSec ?? 0} vils={vils} heroBlocked={Boolean(heroBlock)}
              open={panelState.open.a} forcedOpen={lockA} forcedReason={reasonA} controlsIds={controlsIds('a')}
              onToggle={() => panelState.toggle('a', 'duel-a-unit', 'duel-compare-edit-a')}
            />
            <SwapSidesButton
              variant="duel"
              onClick={() => {
                setSideNotices({});
                swapDuelGroupMemory(modeMemory);
                applySearch(swapSingleDuelParams(sp, A, B, decodedParams), swapDuelNumericDrafts(mode, activeDrafts));
              }}
            />
            <SingleDuelSummaryCard
              k="b" side={B} count={sideCntB} investment={!isUnavail(B) ? singleSideInvestment(B, mode, sideCntB, budgetB?.batches ?? null) : null}
              mode={mode} unitSec={budgetB?.unitSec ?? 0} vils={vils} heroBlocked={Boolean(heroBlock)}
              open={panelState.open.b} forcedOpen={lockB} forcedReason={reasonB} controlsIds={controlsIds('b')}
              onToggle={() => panelState.toggle('b', 'duel-b-unit', 'duel-compare-edit-b')}
            />
            <div id="duel-form-a" className={`duel-form-slot duel-form-a${panelState.open.a && !panelState.open.b ? ' is-solo-open' : ''}`} hidden={!panelState.open.a}>{renderSide('a')}</div>
            <div id="duel-form-b" className={`duel-form-slot duel-form-b${panelState.open.b && !panelState.open.a ? ' is-solo-open' : ''}`} hidden={!panelState.open.b}>{renderSide('b')}</div>
          </div>
          {anyPanelOpen && <DuelConfigShare disabled={hasNumericErrors || hasUnavail || Boolean(budgetErrorParts) || Boolean(heroBlock)} />}
        </DuelStage>
        <UpgradeComparison
          ctx={ctx} byId={core.unitById} params={sp} available={!hasUnavail}
          onSave={(a, b) => {
            const next: Record<string, string> = { a: fmtSide(a), b: fmtSide(b), m: '1', base: fmtSide(a), fixed: fmtSide(b), basev: String(DATA_SOURCES?.patch?.build ?? '') };
            const drop: string[] = [];
            if (a.relics && a.relics > 0) next.baser = String(a.relics); else drop.push('baser');
            if (b.relics && b.relics > 0) next.fixedr = String(b.relics); else drop.push('fixedr');
            set(next, drop, true);
          }}
          onClear={() => set({}, ['base', 'fixed', 'basev', 'baser', 'fixedr'])} onNormalize={(values) => set(values)}
        />
        {!hasUnavail && <AgeComparison ctx={ctx} byId={core.unitById} a={{ ...A.spec, civ: A.civ, relics: A.relics }} b={{ ...B.spec, civ: B.civ, relics: B.relics }} />}
        {!eq && !hasNumericErrors && !hasUnavail && !heroBlock && (
          <BreakEven
            ctx={ctx} sideA={A} sideB={B} mode={mode === '1' ? '1' : 'n'}
            currentNa={mode === 'n' ? cntA : null} nb={mode === '1' ? 1 : (cntB ?? 1)}
            battle={{ env, friendlyFireOnAllies: friendlyFire, seed, kite: kiteOpt }}
            auto={sp.get('be') === '1'} onComputed={() => set({ be: '1' })}
            onOpen={(n, m) => set({ m: 'n', na: String(n), nb: String(m), be: '1' }, [], true)}
          />
        )}
        <DuelModelNote formulaTitle={formulaTitle} damageFormula={hasNegative ? FULL_DAMAGE : SIMPLE_DAMAGE} kiteOpt={kiteOpt} mode={mode} resultKind={resultKind} />
      </section>
      <CivArtCredit civs={[A.civ, B.civ]} />
    </>
  );
}
