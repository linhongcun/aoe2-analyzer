/**
 * issue 2075：混编防御建筑 URL 领域层清洗、跨建筑驻军规范化与建筑/驻军科技候选合并。
 * 从 mixedBuildings.ts / mixedDuel.ts 拆出以保持全模块 < 500 行。
 */
import { BALLISTICS_TECH_ID, ballisticsScope } from '../../../domain/ballistics';
import { isDuelExcludedUnit } from '../../../domain/duelBudget';
import { keepsScopedUnmodeledTech } from '../../../domain/duelUnmodeledEco';
import {
  calculateGeneralGarrison,
  canonicalGarrisonUnitId,
  getGarrisonTechs,
  type GeneralGarrisonContext,
} from '../../../domain/garrisonGeneral';
import {
  MIXED_MAX_BUILDINGS_PER_SIDE,
  type MixedBuildingGarrisonInput,
  type MixedBuildingInput,
  type MixedDuelInput,
  type MixedGarrisonEntry,
  type MixedSideInput,
} from '../../../domain/mixedDuelParams';
import type { KiteOptions } from '../../../domain/contactKite';
import { mixedFight, type MixedFightResult } from '../../../domain/mixedFight';
import type { Sim2dBuildingsBySide, Sim2dBuildingSlotInput, Sim2dFallback, Sim2dInput, Sim2dRowInput, Sim2dSpecialMechId } from '../../../domain/sim2d/types';
import { simTechs, type SimContext } from '../../../domain/simulator';
import { resolveUnitOrForm } from '../../../domain/unitForm';
import { buildSim2dEnvOptions, type DuelBattleEnvView } from './duelEnvView';
import { summarizeMixed } from './duelSummary';
import {
  availableDefenseBuildings,
  collectBuildingCombatTechs,
  getMixedBuildingGarrisonCandidates,
  MAX_GARRISON_ROWS_PER_BUILDING,
  RELIC_GARRISON_ID,
} from './mixedBuildings';
import type { MixedSideView, MixedTechOption } from './mixedDuel';
import { formatSim2dFallback, formatSim2dWorkerErrorFallback, type DuelResolvedOutcome } from './sim2dAdapter';
import { buildSim2dSpecialBundle, type Sim2dSpecialBuildingSlotContext } from './sim2dSpecialAdapter';

const posInt = (raw: string): number | null => (/^[1-9]\d*$/.test(raw) && Number.isSafeInteger(+raw) ? +raw : null);

/** 合并建筑战斗科技（三路并集）与驻军战斗单位科技至混编单侧共享科技候选表。 */
export function mergeBuildingTechCandidates(params: {
  simCtx: SimContext;
  gctx: GeneralGarrisonContext;
  input: MixedSideInput;
  civValid: boolean;
  age: number | null;
  status: Record<string, number>;
  candidates: Map<number, MixedTechOption>;
}): boolean[] {
  const { simCtx, gctx, input, civValid, age, status, candidates } = params;
  const murderHolesByBldg: boolean[] = [];
  for (let bIdx = 0; bIdx < (input.buildings?.length ?? 0); bIdx++) {
    const slotInput = input.buildings![bIdx]!;
    let hasMH = false;
    const bid = posInt(slotInput.bid);
    const b = bid !== null ? gctx.core.buildingById[bid] : undefined;
    if (b && civValid && b.civs.includes(input.civ)) {
      const bTechs = collectBuildingCombatTechs(simCtx, gctx, b, input.civ);
      hasMH = bTechs.some((bt) => bt.t.id === 322);
      for (const bt of bTechs) {
        if (!status['t' + bt.t.id]) continue;
        const cur = candidates.get(bt.t.id);
        if (cur) {
          cur.buildingIndices ??= [];
          if (!cur.buildingIndices.includes(bIdx)) cur.buildingIndices.push(bIdx);
          if (bt.buildingNumeric) cur.buildingNumeric = true;
          if (bt.buildingBallistics) cur.buildingBallistics = true;
          if (bt.buildingGarrison) cur.buildingGarrison = true;
          if (bt.buildingSpecial) cur.buildingSpecial = true;
        } else {
          candidates.set(bt.t.id, {
            t: bt.t,
            numeric: false,
            cost: false,
            rows: [],
            buildingIndices: [bIdx],
            ...(bt.buildingNumeric ? { buildingNumeric: true } : {}),
            ...(bt.buildingBallistics ? { buildingBallistics: true } : {}),
            ...(bt.buildingGarrison ? { buildingGarrison: true } : {}),
            ...(bt.buildingSpecial ? { buildingSpecial: true } : {}),
          });
        }
      }
      for (const g of slotInput.garrison ?? []) {
        if (g.entry === 'deposit') continue;
        const rawUid = posInt(g.uid);
        if (rawUid === null || rawUid === RELIC_GARRISON_ID) continue;
        const canonId = age ? canonicalGarrisonUnitId(gctx, rawUid, input.civ, age) : rawUid;
        const uForm = resolveUnitOrForm(gctx.core.units, gctx.core.unitById, canonId);
        const u = uForm?.unit;
        if (!u || !uForm || isDuelExcludedUnit(u.id) || !uForm.owner.civs.includes(input.civ)) continue;
        for (const { t, ef, chargeOnly } of simTechs(simCtx, u, input.civ)) {
          if (ef === null && !keepsScopedUnmodeledTech(t, input.civ, u.id, u.chargeType ?? 0, u.cls)) continue;
          if (!status['t' + t.id]) continue;
          const isBal = t.id === BALLISTICS_TECH_ID && !chargeOnly && ballisticsScope(u.id) === 'normal';
          const cur = candidates.get(t.id);
          if (cur) {
            cur.garrisonBuildingIndices ??= [];
            if (!cur.garrisonBuildingIndices.includes(bIdx)) cur.garrisonBuildingIndices.push(bIdx);
            if (ef) cur.numeric ||= true;
            if (isBal) cur.ballistics = true;
          } else {
            candidates.set(t.id, {
              t,
              numeric: Boolean(ef),
              cost: false,
              rows: [],
              garrisonBuildingIndices: [bIdx],
              ...(isBal ? { ballistics: true } : {}),
            });
          }
        }
      }
    }
    murderHolesByBldg.push(hasMH);
  }
  return murderHolesByBldg;
}

/** 外部冷开 URL 领域层建筑清洗（仅用于冷开/历史导航，绝不用于页内交互切换文明/时代）。 */
export function sanitizeMixedDuelBuildings(gctx: GeneralGarrisonContext, input: MixedDuelInput): { input: MixedDuelInput; changed: boolean } {
  let changed = false;
  const cleanSide = (sideInput: MixedSideInput): MixedSideInput => {
    if (!sideInput.buildings?.length) return sideInput;
    const age = /^[1-4]$/.test(sideInput.age) ? Number(sideInput.age) : null;
    const civValid = Boolean(sideInput.civ && gctx.trees.t[sideInput.civ]);
    if (!civValid || age === null) return sideInput;

    const availMap = new Map(availableDefenseBuildings(gctx, sideInput.civ, age).map((b) => [b.id, b]));
    const nextBuildings: MixedBuildingInput[] = [];

    for (const slot of sideInput.buildings.slice(0, MIXED_MAX_BUILDINGS_PER_SIDE)) {
      const bid = posInt(slot.bid);
      const b = bid !== null ? availMap.get(bid) : undefined;
      if (!b) {
        changed = true;
        continue;
      }
      if (!slot.garrison?.length) {
        nextBuildings.push({ bid: slot.bid, pos: slot.pos });
        continue;
      }
      const cands = getMixedBuildingGarrisonCandidates(gctx, b, sideInput.civ, age);
      const candById = new Map(cands.map((c) => [c.id, c]));
      const garAvail = new Set(getGarrisonTechs(gctx, b, { civ: sideInput.civ, age, techs: [], rows: [] }).map((t) => t.id));
      const garTechs = sideInput.techs.map(posInt).filter((id): id is number => id !== null && garAvail.has(id));
      const capRes = calculateGeneralGarrison(gctx, b, { civ: sideInput.civ, age, techs: garTechs, rows: [] });
      let remaining = capRes.capacity;
      const seenUids = new Set<number>();
      const nextGar: MixedBuildingGarrisonInput[] = [];

      for (const g of slot.garrison.slice(0, MAX_GARRISON_ROWS_PER_BUILDING)) {
        const rawUid = posInt(g.uid);
        const rawQty = posInt(g.qty);
        if (rawUid === null || rawQty === null || remaining <= 0) {
          changed = true;
          continue;
        }
        const canonicalId = canonicalGarrisonUnitId(gctx, rawUid, sideInput.civ, age);
        const cand = candById.get(canonicalId);
        if (!cand || seenUids.has(canonicalId)) {
          changed = true;
          continue;
        }
        seenUids.add(canonicalId);
        const clampedQty = Math.min(rawQty, remaining);
        remaining -= clampedQty;
        const nextUid = String(canonicalId);
        const nextEntry: MixedGarrisonEntry = cand.isRelic ? 'deposit' : g.entry && g.entry !== 'deposit' ? g.entry : cand.defaultEntry;
        if (nextUid !== g.uid || String(clampedQty) !== g.qty || (g.entry !== undefined && g.entry !== nextEntry)) {
          changed = true;
        }
        nextGar.push({ uid: nextUid, qty: String(clampedQty), ...(nextEntry !== cand.defaultEntry || cand.isRelic ? { entry: nextEntry } : {}) });
      }
      if (slot.garrison.length > MAX_GARRISON_ROWS_PER_BUILDING) changed = true;
      nextBuildings.push({ bid: slot.bid, pos: slot.pos, ...(nextGar.length ? { garrison: nextGar } : {}) });
    }
    if (sideInput.buildings.length > MIXED_MAX_BUILDINGS_PER_SIDE) changed = true;

    if (!nextBuildings.length) {
      const { buildings: _dropped, ...rest } = sideInput;
      void _dropped;
      return rest;
    }
    return { ...sideInput, buildings: nextBuildings };
  };

  const nextA = cleanSide(input.a);
  const nextB = cleanSide(input.b);
  if (!changed) return { input, changed: false };
  return { input: { ...input, a: nextA, b: nextB }, changed: true };
}

/** 交互切换文明/时代时仅将合法跨建筑驻军变体规范化为主 ID（如西西里 1660 -> 1658），不删除不合法建筑或驻军。 */
export function canonicalizeSideBuildingGarrisons(gctx: GeneralGarrisonContext, sideInput: MixedSideInput): MixedSideInput {
  if (!sideInput.buildings?.length) return sideInput;
  const age = /^[1-4]$/.test(sideInput.age) ? Number(sideInput.age) : null;
  if (!sideInput.civ || !gctx.trees.t[sideInput.civ] || age === null) return sideInput;
  let mutated = false;
  const buildings = sideInput.buildings.map((slot) => {
    if (!slot.garrison?.length) return slot;
    const nextGar = slot.garrison.map((g) => {
      const uid = posInt(g.uid);
      if (uid === null || g.entry === 'deposit' || uid === RELIC_GARRISON_ID) return g;
      const canon = canonicalGarrisonUnitId(gctx, uid, sideInput.civ, age);
      if (canon === uid) return g;
      mutated = true;
      return { ...g, uid: String(canon) };
    });
    return mutated ? { ...slot, garrison: nextGar } : slot;
  });
  return mutated ? { ...sideInput, buildings } : sideInput;
}

/** 从双方 MixedSideView 收集已编译的 Sim2dBuildingsBySide（零建筑时严格返回 undefined）。 */
export function buildMixedSimBuildings(aView: MixedSideView, bView: MixedSideView): Sim2dBuildingsBySide | undefined {
  const collect = (v: MixedSideView): Sim2dBuildingSlotInput[] =>
    (v.buildings ?? []).map((b) => b.slot).filter((s): s is Sim2dBuildingSlotInput => Boolean(s));
  const aSlots = collect(aView);
  const bSlots = collect(bView);
  if (!aSlots.length && !bSlots.length) return undefined;
  return {
    ...(aSlots.length ? { a: aSlots } : {}),
    ...(bSlots.length ? { b: bSlots } : {}),
  };
}

export interface MixedSimMeta {
  readonly input: MixedDuelInput;
  readonly aView: MixedSideView;
  readonly bView: MixedSideView;
  readonly kite?: KiteOptions;
  readonly seed: number;
  readonly isCustomSeed: boolean;
  readonly friendlyFireOnAllies: boolean;
  readonly envView: DuelBattleEnvView;
  readonly aRows: readonly Sim2dRowInput[];
  readonly bRows: readonly Sim2dRowInput[];
  readonly buildings?: Sim2dBuildingsBySide;
  readonly activeMechs: ReadonlySet<Sim2dSpecialMechId>;
}

function buildSideBuildingCtx(v: MixedSideView): Sim2dSpecialBuildingSlotContext[] {
  return (v.buildings ?? [])
    .filter((b): b is typeof b & { slot: Sim2dBuildingSlotInput } => Boolean(b.slot))
    .map((b) => ({
      slot: b.slot,
      // issue 2580：先过滤圣物/deposit 行，确保与 compileSim2dBuildingSlot 产出的 slot.garrison 严格一一配对
      garrison: b.garrisonRows
        .filter((g) => !g.isRelic && g.entry !== 'deposit' && g.valid && g.count > 0)
        .map((g) => g.resolved),
    }));
}

/** 构造混编 2D 仿真输入与元数据快照（含野战与防御建筑驻军特色机制）。 */
export function buildMixedSimSetup(params: {
  ctx: SimContext;
  input: MixedDuelInput;
  aView: MixedSideView;
  bView: MixedSideView;
  kite?: KiteOptions;
  seed: number;
  isCustomSeed: boolean;
  friendlyFireOnAllies: boolean;
  envView: DuelBattleEnvView;
}): { meta: MixedSimMeta; input: Sim2dInput } {
  const { ctx, input, aView, bView, kite, seed, isCustomSeed, friendlyFireOnAllies, envView } = params;
  const aBldgCtx = buildSideBuildingCtx(aView);
  const bBldgCtx = buildSideBuildingCtx(bView);
  const hasBldgCtx = aBldgCtx.length > 0 || bBldgCtx.length > 0;
  const bundle = buildSim2dSpecialBundle(
    ctx,
    aView.rows.map((r, i) => ({ resolved: r.resolved!, count: +input.a.rows[i]!.qty })),
    bView.rows.map((r, i) => ({ resolved: r.resolved!, count: +input.b.rows[i]!.qty })),
    hasBldgCtx ? { ...(aBldgCtx.length ? { a: aBldgCtx } : {}), ...(bBldgCtx.length ? { b: bBldgCtx } : {}) } : undefined,
  );
  const buildings = bundle.buildings ?? buildMixedSimBuildings(aView, bView);
  return {
    meta: {
      input, aView, bView, kite, seed, isCustomSeed, friendlyFireOnAllies, envView,
      aRows: bundle.a, bRows: bundle.b, ...(buildings ? { buildings } : {}), activeMechs: bundle.activeMechs,
    },
    input: {
      a: bundle.a,
      b: bundle.b,
      ...(buildings ? { buildings } : {}),
      options: {
        seed,
        recordReplay: true,
        friendlyFireOnAllies,
        ...(kite ? { kite } : {}),
        ...(bundle.enabledHookIds.length ? { enabledHookIds: bundle.enabledHookIds } : {}),
        ...buildSim2dEnvOptions(envView),
      },
    },
  };
}

function runMixedAnalyticFallback(a: Parameters<typeof mixedFight>[0], b: Parameters<typeof mixedFight>[1], kite?: KiteOptions): MixedFightResult {
  try {
    return mixedFight(a, b, { recordReplay: false, ...(kite ? { kite } : {}) });
  } catch {
    return { status: 'error', reason: '运算异常，未生成有效结果。请更换配置后重试。' };
  }
}

/** 构造混编回落结果（实体数用 entityTotal；纯建筑或双空静态不可达时禁调 mixedFight 与 summarizeMixed）。 */
export function buildMixedFallbackOutcome(params: {
  raw: string;
  input: MixedDuelInput;
  aView: MixedSideView;
  bView: MixedSideView;
  aRows: readonly Sim2dRowInput[];
  bRows: readonly Sim2dRowInput[];
  kite?: KiteOptions;
  seed: number;
  isCustomSeed: boolean;
  eligibilityFallback: Sim2dFallback | null;
  workerError: string | null;
  workerErrorKind: 'timeout' | 'runtime' | null;
}): DuelResolvedOutcome {
  const { raw, input, aView, bView, aRows, bRows, kite, seed, isCustomSeed, eligibilityFallback, workerError, workerErrorKind } = params;
  const naTotal = aView.entityCounts?.entityTotal ?? aRows.reduce((s, r) => s + r.count, 0);
  const nbTotal = bView.entityCounts?.entityTotal ?? bRows.reduce((s, r) => s + r.count, 0);
  const noticeFb = eligibilityFallback
    ? formatSim2dFallback(eligibilityFallback, naTotal, nbTotal)
    : formatSim2dWorkerErrorFallback(workerError ?? '', naTotal, nbTotal, workerErrorKind === 'timeout');
  const hasBuildings = Boolean((input.a.buildings?.length ?? 0) > 0 || (input.b.buildings?.length ?? 0) > 0);
  const cannotRunAnalytic = aView.army!.length === 0 || bView.army!.length === 0 || (noticeFb.reason === 'zero-speed-unreachable' && hasBuildings);
  if (cannotRunAnalytic) {
    return { engineKind: 'static-fallback', configSig: raw, seed, isCustomSeed, fallbackNotice: noticeFb, stickySummary: null };
  }
  const mixedFallback = runMixedAnalyticFallback(aView.army!, bView.army!, kite);
  const engineKind = noticeFb.kind === 'over-unit-cap' || noticeFb.kind === 'worker-error' ? 'analytic-fallback' : 'static-fallback';
  const sticky = summarizeMixed(mixedFallback, input);
  return {
    engineKind,
    configSig: raw,
    seed,
    isCustomSeed,
    fallbackNotice: noticeFb,
    mixedFallback,
    stickySummary: sticky ? { ...sticky, modelLabel: engineKind === 'analytic-fallback' ? '快速解析' : '静态对照' } : null,
  };
}
