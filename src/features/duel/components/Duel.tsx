/** 工具：单位 PK（1v1 / N vs M / 等资源 / 混编），URL 与结果协调。 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type MutableRefObject, type ReactNode } from 'react';
import { useLocation, useNavigate, useNavigationType, useSearchParams } from 'react-router-dom';
import { isChampiUnit } from '../../../domain/champiCounters';
import type { KiteOptions } from '../../../domain/contactKite';
import { damageByClass } from '../../../domain/duel';
import { buildDuelBudgetErrorParts, isDuelExcludedUnit, resolveSideBudgetCount } from '../../../domain/duelBudget';
import {
  canonDuelEnv,
  canonDuelFriendlyFire,
  canonDuelKite,
  canonDuelParams,
  canonDuelRelics,
  canonDuelSeed,
  decodeDuelEnv,
  decodeDuelFriendlyFire,
  decodeDuelKite,
  decodeDuelParams,
  decodeDuelRelics,
  decodeDuelSeed,
  DUEL_DEFAULT_SEED,
  parseDuelNumericInput,
  type DuelElevation,
  type DuelTerrainFormation,
} from '../../../domain/duelParams';
import { fmtSide, parseSide, type SideSpec } from '../../../domain/duelState';
import { unitRelicBonus } from '../../../domain/effects';
import { collapse } from '../../../domain/family';
import { isMixedDuelLink } from '../../../domain/mixedDuelParams';
import { realCostOf } from '../../../domain/realCost';
import { makeSimContext } from '../../../domain/simulator';
import { unitTrainCount } from '../../../domain/trainBatch';
import { resolveUnitOrForm, resolveUnitOrFormFromMap } from '../../../domain/unitForm';
import ChampiReferences from '../../../shared/ui/ChampiReferences';
import { CivArtCredit } from '../../../shared/ui/CivArtCredit';
import { Icon } from '../../../shared/ui/Icon';
import { Loading } from '../../../shared/ui/widgets';
import { DATA_SOURCES } from '../../../shared/utils/dataInfo';
import { useCoreTrees, type CoreTreesResources } from '../../../shared/utils/useCoreTrees';
import '../duel-headings.css';
import '../duel-d2.css';
import { buildEnterMixedParams, formatBreakEvenSide, rawUid, resolveDuelKiteEligibility, techFieldInvalid } from '../logic/duelKiteView';
import {
  setDuelEqualModeMemory,
  syncDuelModeMemoryValues,
  createDuelModeMemory,
  duelGroupSourceText,
  markDuelInternalNavigation,
  memoryDecodedDuelParams,
  recordDuelNumericEdit,
  reconcileDuelModeMemory,
  seedDuelModeMemory,
  setMixedEntryQuantities,
  stripInactiveDuelNumericParams,
  swapDuelGroupMemory,
  type DuelModeMemory,
} from '../logic/duelModeMemory';
import { createDuelCapPatchApplier } from '../logic/duelCap';
import { readLinkAdjustedParams, resolveDuelMixedHint, swapDuelNumericDrafts } from '../logic/duelNumericDraft';
import { singleSideInvestment } from '../logic/duelInvestment';
import { canonicalizeDuelSide, isUnavail, resolve, type DuelAutoSwitchInfo, type DuelNoticeAction, type SideState } from '../logic/duelSide';
import { swapSingleDuelParams } from '../logic/duelSwap';
import { singleDuelHasModeledSplash } from '../logic/friendlyFireView';
import { DEF_A, DEF_B, FULL_DAMAGE, parseDuelSpec, SIMPLE_DAMAGE } from '../logic/duelPageDefaults';
import { AgeComparison } from './AgeComparison';
import { BreakEven } from './BreakEven';
import { SingleDuelSummaryCard } from './DuelComparison';
import { DuelConfigShare } from './DuelConfigShare';
import { DuelLinkNotices } from './DuelContextBar';
import { DuelModeBar, type TopMode } from './DuelModeBar';
import { DuelModelNote } from './DuelModelNote';
import { DuelPageHead } from './DuelPageHead';
import { DuelModeParams } from './DuelModeParams';
import { Side } from './DuelSelection';
import { DuelStage } from './DuelStage';
import { pairBatchQtyPatch } from './DuelTradeAndBudget';
import { MixedDuel } from './MixedDuel';
import { UpgradeComparison } from './UpgradeComparison';
import { useDuelNumericState } from './useDuelNumericState';

export default function Duel() {
  const resources = useCoreTrees();
  const [params] = useSearchParams();
  const mixed = isMixedDuelLink(params);
  const pendingModeFocusRef = useRef<TopMode | null>(null);
  const [modeMemory] = useState(() => {
    const memory = createDuelModeMemory();
    seedDuelModeMemory(memory, params);
    return memory;
  });
  useEffect(() => () => void (pendingModeFocusRef.current = null), []);
  const specA = parseSide(params.get('a'), DEF_A);
  const specB = parseSide(params.get('b'), DEF_B);
  const champiRelevant = isChampiUnit(specA.uid) || isChampiUnit(specB.uid) || specA.civ === 'Muisca' || specB.civ === 'Muisca';
  const champi =
    !mixed && resources.core.data && resources.trees.data ? (
      <ChampiReferences core={resources.core.data} trees={resources.trees.data} collapsible defaultOpen={champiRelevant} />
    ) : null;
  return mixed ? (
    <MixedDuel resources={resources} pendingModeFocusRef={pendingModeFocusRef} modeMemory={modeMemory} />
  ) : (
    <DuelCalculator resources={resources} pendingModeFocusRef={pendingModeFocusRef} modeMemory={modeMemory} after={champi} />
  );
}

function DuelCalculator({
  resources,
  pendingModeFocusRef,
  modeMemory,
  after,
}: {
  resources: CoreTreesResources;
  pendingModeFocusRef: MutableRefObject<TopMode | null>;
  modeMemory: DuelModeMemory;
  after?: ReactNode;
}) {
  const core = resources.core.data,
    trees = resources.trees.data;
  const [sp, setSp] = useSearchParams();
  const [sideNotices, setSideNotices] = useState<Partial<Record<'a' | 'b', { sideKey: string; info: DuelAutoSwitchInfo }>>>({});
  const location = useLocation();
  const navigate = useNavigate();
  const navigationType = useNavigationType();
  const hasUpgrade = ['base', 'fixed', 'basev', 'baser', 'fixedr'].some((key) => sp.has(key));
  const linkState = location.state as {
    duelLinkInvalid?: boolean;
    duelUnitReplaced?: boolean;
    duelParamsAdjusted?: unknown;
    duelMixedQtyNotice?: unknown;
  } | null;
  const linkStateAdjusted = useMemo(() => readLinkAdjustedParams(linkState?.duelParamsAdjusted), [linkState?.duelParamsAdjusted]);
  const mixedQtyNotice = typeof linkState?.duelMixedQtyNotice === 'string' ? linkState.duelMixedQtyNotice : '';
  const aParam = sp.get('a'),
    bParam = sp.get('b');
  const uidInvalid =
    !!core &&
    [aParam, bParam].some((raw) => {
      if (!raw) return false;
      const uid = rawUid(raw);
      return uid === null || !resolveUnitOrForm(core.units, core.unitById, uid);
    });
  const invalidLink = (linkState?.duelLinkInvalid ?? false) || techFieldInvalid(aParam) || techFieldInvalid(bParam) || uidInvalid;
  const unitReplaced =
    (linkState?.duelUnitReplaced ?? false) ||
    (!hasUpgrade &&
      [aParam, bParam].some((raw) => {
        const uid = rawUid(raw);
        return uid !== null && isDuelExcludedUnit(uid);
      }));

  const ctx = useMemo(() => (core && trees ? makeSimContext(core.techs, trees) : null), [core, trees]);
  const productionContext = useMemo(() => (core && trees ? { core, trees } : null), [core, trees]);
  reconcileDuelModeMemory(
    modeMemory,
    sp,
    navigationType,
    location.key,
    typeof window !== 'undefined' ? (window.history.state as { idx?: number } | null)?.idx : null,
  );
  const decodedParams = useMemo(() => memoryDecodedDuelParams(modeMemory, decodeDuelParams(sp), sp), [modeMemory, sp]);
  const { mode, na, nb, bud, vils, mins } = decodedParams;
  const kite = decodeDuelKite(sp);
  const relics = decodeDuelRelics(sp);
  const seed = decodeDuelSeed(sp);
  const friendlyFire = decodeDuelFriendlyFire(sp);
  const env = useMemo(() => decodeDuelEnv(sp), [sp]);
  const isCustomSeed = seed !== DUEL_DEFAULT_SEED;
  const eq = mode === 'r' || mode === 'w' || mode === 't';
  const A = useMemo<SideState | null>(
    () => (core && ctx ? resolve(ctx, core.unitById, parseDuelSpec(aParam, DEF_A, hasUpgrade), DEF_A.uid, relics.a) : null),
    [core, ctx, aParam, hasUpgrade, relics.a],
  );
  const B = useMemo<SideState | null>(
    () => (core && ctx ? resolve(ctx, core.unitById, parseDuelSpec(bParam, DEF_B, hasUpgrade), DEF_B.uid, relics.b) : null),
    [core, ctx, bParam, hasUpgrade, relics.b],
  );

  const canon = new URLSearchParams(sp);
  canon.delete('me');
  canon.delete('opp');
  canon.delete('practice');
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
    canonDuelEnv(
      canonDuelFriendlyFire(
        canonDuelSeed(
          canonDuelRelics(canonDuelKite(canonDuelParams(canon, decodedParams), kite, hasUpgrade ? undefined : uiKiteEligible), relics, canonRelicMax),
          seed,
        ),
        friendlyFire,
        canonFfEligible,
      ),
      env,
      hasUpgrade ? true : mode !== '1',
    ),
    mode,
  ).toString();
  const canonSearch = canonStr ? `?${canonStr}` : '';
  const { activeDrafts, numericErrors, hasNumericErrors, visibleParamsAdjusted, applySearch, set, onNumericChange, fieldVal } = useDuelNumericState({
    sp,
    setSp,
    location,
    navigationType,
    decodedParams,
    canonSearch,
    linkStateAdjusted,
  });
  const onApplyCapPatch = createDuelCapPatchApplier(sp, applySearch, modeMemory);

  useEffect(() => {
    syncDuelModeMemoryValues(modeMemory, mode, { na, nb, bud, vils, mins }, activeDrafts);
  }, [mode, na, nb, bud, vils, mins, activeDrafts, modeMemory]);

  useEffect(() => {
    if (canonStr === incoming) return;
    const nextState =
      invalidLink || unitReplaced || visibleParamsAdjusted.length > 0 || mixedQtyNotice
        ? {
            ...(invalidLink ? { duelLinkInvalid: true } : {}),
            ...(unitReplaced ? { duelUnitReplaced: true } : {}),
            ...(visibleParamsAdjusted.length > 0 ? { duelParamsAdjusted: visibleParamsAdjusted } : {}),
            ...(mixedQtyNotice ? { duelMixedQtyNotice: mixedQtyNotice } : {}),
          }
        : undefined;
    if (location.hash === '#duel-model')
      navigate({ pathname: location.pathname, search: canonSearch, hash: location.hash }, { replace: true, state: nextState });
    else setSp(new URLSearchParams(canonStr), { replace: true, state: nextState });
  }, [canonStr, canonSearch, incoming, setSp, navigate, location.pathname, location.hash, invalidLink, unitReplaced, visibleParamsAdjusted, mixedQtyNotice]);

  useEffect(() => {
    if (location.hash === '#duel-model') document.getElementById('duel-model')?.scrollIntoView({ block: 'start' });
  }, [location.hash, core]);

  useLayoutEffect(() => {
    const target = pendingModeFocusRef.current;
    if (!target || !core || !ctx) return;
    pendingModeFocusRef.current = null;
    document.querySelector<HTMLButtonElement>(`#duel [role="radiogroup"][aria-label="模式"] button[data-mode="${target}"]`)?.focus();
  }, [pendingModeFocusRef, core, ctx]);

  const fams = useMemo(
    () =>
      core
        ? collapse(
            core.units.filter((u) => u.civs.length && !isDuelExcludedUnit(u.id)),
            core.fam,
          )
        : [],
    [core],
  );
  const effKiteA = Boolean(kite.a && uiKiteEligible?.a);
  const effKiteB = Boolean(kite.b && uiKiteEligible?.b);
  const kiteOpt = useMemo<KiteOptions | undefined>(() => (effKiteA || effKiteB ? { a: effKiteA, b: effKiteB } : undefined), [effKiteA, effKiteB]);

  const sideBudget = (s: SideState | null) => {
    if (!s || isUnavail(s) || !eq) return null;
    const unitSec = mode === 't' ? realCostOf({ ...s.disc, cost: s.training.price.cost, exact: s.training.price.exact }, s.age, s.civ).rc.total : 0;
    return resolveSideBudgetCount(mode, s.training.price.cost, unitSec, { bud, vils, mins }, unitTrainCount(s.owner));
  };
  const budgetA = sideBudget(A),
    budgetB = sideBudget(B);
  const cnt = (s: SideState | null, b: ReturnType<typeof sideBudget>, n: number): number | null =>
    !s || isUnavail(s) ? 1 : b ? b.count : mode === 'n' ? Math.floor(n) : 1;
  const cntA = cnt(A, budgetA, na),
    cntB = cnt(B, budgetB, nb);
  const budgetErrorParts =
    A && B && !isUnavail(A) && !isUnavail(B) && budgetA && budgetB
      ? buildDuelBudgetErrorParts({ side: 'A', unitName: A.u.zh, resolved: budgetA }, { side: 'B', unitName: B.u.zh, resolved: budgetB }, { bud, vils, mins })
      : null;

  if (!core || !ctx || !A || !B) {
    return (
      <section id="duel" className="pane">
        <DuelPageHead title="单位 PK" lead="选择双方单位、文明与科技，比较投入与战果。" />
        {resources.core.error || resources.trees.error ? (
          <p role="alert" className="duel-load-error">
            <span>对局资料加载失败，已选文明保留。</span>
            <button type="button" onClick={resources.retry}>
              重试资料
            </button>
          </p>
        ) : (
          <Loading />
        )}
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
  const upd = (k: 'a' | 'b', s: SideSpec, noticeAction: DuelNoticeAction = 'keep') => {
    const qtyKey = k === 'a' ? 'na' : 'nb';
    const kiteKey = k === 'a' ? 'ka' : 'kb';
    const relicKey = k === 'a' ? 'ra' : 'rb';
    const nextOwner = resolveUnitOrFormFromMap(core.unitById, s.uid)?.owner;
    const pairPatch = activeDrafts[qtyKey] !== undefined ? {} : pairBatchQtyPatch(mode, k, (k === 'a' ? A : B).owner, nextOwner, k === 'a' ? na : nb);
    const nextSide = resolve(ctx, core.unitById, s, k === 'a' ? DEF_A.uid : DEF_B.uid, k === 'a' ? relics.a : relics.b);
    const dropKeys: string[] = [];
    const extraPatch: Record<string, string> = {};
    const nextRelicMax = !isUnavail(nextSide) ? (unitRelicBonus(nextSide.civ, nextSide.u)?.maxRelics ?? 0) : 0;
    const curRelics = k === 'a' ? relics.a : relics.b;
    if (nextRelicMax <= 0) {
      if (sp.has(relicKey)) dropKeys.push(relicKey);
    } else if (curRelics > nextRelicMax) {
      extraPatch[relicKey] = String(nextRelicMax);
    }
    const nextKiteEligible = resolveDuelKiteEligibility(mode, k === 'a' ? nextSide : A, k === 'b' ? nextSide : B);
    if (!nextKiteEligible?.[k] && sp.has(kiteKey)) {
      dropKeys.push(kiteKey);
    }
    const nextA = k === 'a' ? nextSide : A;
    const nextB = k === 'b' ? nextSide : B;
    const nextFfEligible = mode !== '1' && !isUnavail(nextA) && !isUnavail(nextB) && singleDuelHasModeledSplash(nextA, nextB);
    if (!nextFfEligible && sp.has('ff')) dropKeys.push('ff');
    if (noticeAction === 'clear') {
      setSideNotices((prev) => {
        if (!prev[k]) return prev;
        const copy = { ...prev };
        delete copy[k];
        return copy;
      });
    } else if (noticeAction !== 'keep') {
      setSideNotices((prev) => ({ ...prev, [k]: { sideKey: `${s.uid}.${s.civ}`, info: noticeAction } }));
    }
    set({ [k]: fmtSide(s), ...pairPatch, ...extraPatch }, dropKeys);
  };
  const sideCntA = hasNumericErrors ? null : cntA;
  const sideCntB = hasNumericErrors ? null : cntB;
  const budgetMode: 'r' | 'w' = mode === 'w' ? 'w' : 'r';
  const sideBud = (mode === 'r' || mode === 'w') && !hasNumericErrors ? bud : 0;

  const renderSide = (k: 'a' | 'b') => {
    const side = k === 'a' ? A : B;
    const kiteKey = k === 'a' ? 'ka' : 'kb';
    const relicKey = k === 'a' ? 'ra' : 'rb';
    const boundNotice = sideNotices[k];
    const activeAutoSwitch = boundNotice && boundNotice.sideKey === `${side.u.id}.${side.civ}` ? boundNotice.info : null;
    return (
      <Side
        k={k}
        side={side}
        ctx={ctx}
        fams={fams}
        onChange={(s, noticeAction) => upd(k, s, noticeAction)}
        count={k === 'a' ? sideCntA : sideCntB}
        batches={hasNumericErrors ? null : ((k === 'a' ? budgetA : budgetB)?.batches ?? null)}
        bud={sideBud}
        budgetMode={budgetMode}
        time={mode === 't' ? [vils, mins] : null}
        hideTimeCount={mode === 't' && hasNumericErrors}
        context={productionContext!}
        canKite={uiKiteEligible?.[k] ?? false}
        kite={k === 'a' ? effKiteA : effKiteB}
        onKiteChange={(v) => set(v ? { [kiteKey]: '1' } : {}, v ? [] : [kiteKey])}
        relicBonus={k === 'a' ? relicBonusA : relicBonusB}
        relics={!isUnavail(side) ? side.relics : 0}
        onRelicsChange={(n) => set(n > 0 ? { [relicKey]: String(n) } : {}, n > 0 ? [] : [relicKey])}
        autoSwitchNotice={activeAutoSwitch}
        hideHead
        onDismissAutoSwitch={() =>
          setSideNotices((prev) => {
            if (!prev[k]) return prev;
            const copy = { ...prev };
            delete copy[k];
            return copy;
          })
        }
      />
    );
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
              mixedDisabled={hasUnavail || hasNumericErrors}
              mixedHint={resolveDuelMixedHint(hasUnavail, hasNumericErrors)}
              onSelect={(nextMode, _trigger, viaKeyboard) => {
                if (nextMode === 'mix') {
                  if (hasUnavail || hasNumericErrors) {
                    pendingModeFocusRef.current = null;
                    return;
                  }
                  pendingModeFocusRef.current = viaKeyboard ? 'mix' : null;
                  setSideNotices({});
                  const issueFor = (resolved: ReturnType<typeof sideBudget>, count: number | null) => {
                    if (!eq) return null;
                    if (resolved?.error === 'zero-cost' || count === null) return 'missing-price' as const;
                    if (count === 0) return mode === 't' ? ('under-time' as const) : ('under-budget' as const);
                    if (count !== null && count > 200) return 'over-200' as const;
                    return null;
                  };
                  const enterA = eq ? cntA : mode === 'n' ? cntA : modeMemory.group.na;
                  const enterB = eq ? cntB : mode === 'n' ? cntB : modeMemory.group.nb;
                  setMixedEntryQuantities(modeMemory, mode, enterA, enterB, { a: issueFor(budgetA, cntA), b: issueFor(budgetB, cntB) });
                  const nextParams = buildEnterMixedParams(
                    A,
                    B,
                    mode,
                    { na: modeMemory.group.na, nb: modeMemory.group.nb, cntA: enterA, cntB: enterB },
                    { a: effKiteA, b: effKiteB },
                    isCustomSeed ? seed : undefined,
                    !friendlyFire,
                    env,
                  );
                  markDuelInternalNavigation(modeMemory, nextParams);
                  setSp(nextParams);
                  return;
                }
                const targetMode = nextMode === 'r' ? modeMemory.equalMode : nextMode;
                set({ m: targetMode }, targetMode === '1' ? ['be', 'tf'] : ['be'], targetMode !== mode);
              }}
            />
          }
        />
        <DuelLinkNotices invalidLink={invalidLink} unitReplaced={unitReplaced} mixedQtyNotice={mixedQtyNotice} adjusted={visibleParamsAdjusted} />
        <DuelModeParams
          mode={mode}
          eq={eq}
          na={na}
          nb={nb}
          bud={bud}
          vils={vils}
          mins={mins}
          activeDrafts={activeDrafts}
          numericErrors={numericErrors}
          hasNumericErrors={hasNumericErrors}
          groupSourceText={duelGroupSourceText(modeMemory.group.source)}
          budgetSourceText={`${modeMemory.budget.source === 'manual' ? '手填预算' : modeMemory.budget.source === 'link' ? '链接预算' : '默认预算'} · ${bud}`}
          timeSourceText={`${modeMemory.time.source === 'manual' ? '手填时间' : modeMemory.time.source === 'link' ? '链接时间' : '默认时间'} · ${vils} × ${mins} 分钟`}
          onNumericChange={(key, raw) => {
            recordDuelNumericEdit(modeMemory, key, parseDuelNumericInput(key, raw));
            onNumericChange(key, raw);
          }}
          fieldVal={fieldVal}
          onEqualMode={(next) => {
            setDuelEqualModeMemory(modeMemory, next);
            set({ m: next }, [], mode !== next);
          }}
          onApplyCapPatch={onApplyCapPatch}
          onSelectWeightedBudget={(nextBud) => {
            recordDuelNumericEdit(modeMemory, 'bud', nextBud);
            const nextSp = new URLSearchParams(sp);
            nextSp.set('m', 'w');
            nextSp.set('bud', String(nextBud));
            applySearch(nextSp, {});
          }}
          A={A}
          B={B}
          cntA={sideCntA}
          cntB={sideCntB}
        />
        <DuelStage
          ctx={ctx}
          A={A}
          B={B}
          mode={mode}
          cntA={sideCntA}
          cntB={sideCntB}
          bud={sideBud}
          vils={vils}
          mins={mins}
          economyKey={mode === 'r' || mode === 'w' ? `bud=${bud}` : mode === 't' ? `vil=${vils}|min=${mins}` : ''}
          kite={kiteOpt}
          seed={seed}
          isCustomSeed={isCustomSeed}
          friendlyFireOnAllies={friendlyFire}
          onChangeFriendlyFire={(nextOn) => set(nextOn ? {} : { ff: '0' }, nextOn ? ['ff'] : [])}
          env={env}
          onChangeElevation={(nextEl: DuelElevation) => set(nextEl === 'flat' ? {} : { el: nextEl }, nextEl === 'flat' ? ['el'] : [])}
          onChangeTerrainFormation={(nextTf: DuelTerrainFormation) =>
            set(nextTf === 'staggered' ? { tf: 's' } : nextTf === 'chokepoint' ? { tf: 'c' } : {}, nextTf === 'open' ? ['tf'] : [])
          }
          onChangeSeed={(nextSeed) => set({ seed: String(nextSeed) })}
          onResetSeed={() => set({}, ['seed'])}
          budgetErrorParts={hasNumericErrors ? null : budgetErrorParts}
          inputErrors={numericErrors}
          onApplyCapPatch={onApplyCapPatch}
        >
          <div className="duel-sides">
            <SingleDuelSummaryCard
              k="a"
              side={A}
              count={sideCntA}
              investment={!isUnavail(A) ? singleSideInvestment(A, mode, sideCntA, budgetA?.batches ?? null) : null}
              mode={mode}
              unitSec={budgetA?.unitSec ?? 0}
              vils={vils}
            />
            <button
              type="button"
              className="duel-swap"
              aria-label="互换 A、B 双方"
              onClick={() => {
                setSideNotices({});
                swapDuelGroupMemory(modeMemory);
                applySearch(swapSingleDuelParams(sp, A, B, decodedParams), swapDuelNumericDrafts(mode, activeDrafts));
              }}
            >
              <Icon name="arrow-left-right" />
              <span className="duel-swap-short" aria-hidden="true">
                互换
              </span>
              <span className="duel-swap-long" aria-hidden="true">
                互换 A / B 双方
              </span>
            </button>
            <SingleDuelSummaryCard
              k="b"
              side={B}
              count={sideCntB}
              investment={!isUnavail(B) ? singleSideInvestment(B, mode, sideCntB, budgetB?.batches ?? null) : null}
              mode={mode}
              unitSec={budgetB?.unitSec ?? 0}
              vils={vils}
            />
            <div className="duel-form-slot duel-form-a">{renderSide('a')}</div>
            <div className="duel-form-slot duel-form-b">{renderSide('b')}</div>
          </div>
          <DuelConfigShare disabled={hasNumericErrors || hasUnavail || Boolean(budgetErrorParts)} />
        </DuelStage>
        <UpgradeComparison
          ctx={ctx}
          byId={core.unitById}
          params={sp}
          available={!hasUnavail}
          onSave={(a, b) => {
            const next: Record<string, string> = {
              a: fmtSide(a),
              b: fmtSide(b),
              m: '1',
              base: fmtSide(a),
              fixed: fmtSide(b),
              basev: String(DATA_SOURCES?.patch?.build ?? ''),
            };
            const drop: string[] = [];
            if (a.relics && a.relics > 0) next.baser = String(a.relics);
            else drop.push('baser');
            if (b.relics && b.relics > 0) next.fixedr = String(b.relics);
            else drop.push('fixedr');
            set(next, drop, true);
          }}
          onClear={() => set({}, ['base', 'fixed', 'basev', 'baser', 'fixedr'])}
          onNormalize={(values) => set(values)}
        />
        {!hasUnavail && (
          <AgeComparison ctx={ctx} byId={core.unitById} a={{ ...A.spec, civ: A.civ, relics: A.relics }} b={{ ...B.spec, civ: B.civ, relics: B.relics }} />
        )}
        {!eq && !hasNumericErrors && !hasUnavail && (
          <BreakEven
            key={mode}
            a={A.F}
            b={B.F}
            nb={cntB ?? 1}
            summary={`${formatBreakEvenSide(A, effKiteA)} vs ${formatBreakEvenSide(B, effKiteB)}`}
            sig={[mode, fmtSide(A.spec), fmtSide(B.spec), cntB ?? 1, Number(effKiteA), Number(effKiteB), A.relics, B.relics].join('|')}
            auto={sp.get('be') === '1'}
            kite={kiteOpt}
            onComputed={() => set({ be: '1' })}
            onOpen={(n, m) => set({ m: 'n', na: String(n), nb: String(m) }, mode === 'n' ? [] : ['be'], true)}
          />
        )}
        <DuelModelNote
          formulaTitle={formulaTitle}
          damageFormula={hasNegative ? FULL_DAMAGE : SIMPLE_DAMAGE}
          kiteOpt={kiteOpt}
          mode={mode}
          unitIdA={A.u.id}
          unitIdB={B.u.id}
        />
      </section>
      {after}
      <CivArtCredit civs={[A.civ, B.civ]} />
    </>
  );
}
