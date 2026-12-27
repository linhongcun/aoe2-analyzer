/**
 * 阿拉伯半岛专题一「高地控坡」纯单方领域引擎（issue 2666，懒加载隔离）。
 * 固定同兵种、同科技档对通用中性标靶 Chinese 实算三档坡位；严禁导入 React、features 或 mapModels JSON。
 */
import { civs, type Core } from '../data';
import { hitCount } from './damageCore';
import { DAT, resolveCivElevationModifiers } from './datEffects';
import { damagePerHit, fighterCanAttack, fighterFrom } from './duelFighter';
import { resolveDuelSelection } from './duelSideContract';
import { applicableTrainingTechs } from './duelTrainingCost';
import { runSim2d, type Sim2dOutcome, type Sim2dStatus } from './sim2d';
import { createElevationContext } from './sim2d/battleEnv';
import { makeSimContext, simTechs, simulate, type SimContext } from './simulator';
import { parseStrictIntParam, rejectUnknownQueryParams, techUsableInAge, unitUsableInAge } from './strategyMatrixHelpers';
import type { ResolvedEvidenceDetail } from './strategyEvidence';
import type { StrategyAge, StrategyInvalidField } from './strategyRoute';
import type { Trees, Unit } from './types';

export type HillPosition = 'high' | 'flat' | 'low';
export type HillTechTier = 'full' | 'none';
export const ARABIA_HILL_OWN_QUERY_KEYS = ['u', 'hi', 't'] as const;
const ARABIA_HILL_OWN_KEY_SET: ReadonlySet<string> = new Set(ARABIA_HILL_OWN_QUERY_KEYS);
const ARABIA_HILL_DEDICATED_KEYS: ReadonlySet<string> = new Set(['ou']);
export const ARABIA_HILL_DEFAULT_UNIT_ID = 24; // 弩手
export const HILL_NEUTRAL_TARGET_CIV = 'Chinese';
const HILL_SEED = 188329;
const STANDARD_COMBAT_TECH_CHECKS = [875, 436, 377, 907] as const;

export interface ArabiaHillState {
  readonly unitId: number;
  readonly hillPos: HillPosition;
  readonly techTier: HillTechTier;
}

export type HillSimDisplayStatus = Sim2dStatus | 'both-no-attack' | 'fallback' | 'unverified-target';

export interface HillScenarioOutcome {
  readonly pos: HillPosition;
  readonly elevation: 'flat' | 'a' | 'b';
  readonly kAB: number;
  readonly kBA: number;
  readonly dmgAB: number;
  readonly dmgBA: number;
  readonly htkAB: number;
  readonly htkBA: number;
  readonly simStatus: HillSimDisplayStatus;
  readonly winner: 'a' | 'b' | 'draw' | null;
  readonly hpLeftA: number | null;
  readonly hpLeftB: number | null;
  readonly durationSec: number | null;
  readonly summaryText: string;
}

export interface NeutralTargetCheckResult {
  readonly neutral: boolean;
  readonly reason: string | null;
}

export interface ArabiaHillMatrixRow {
  readonly civEn: string;
  readonly civZh: string;
  readonly cols: readonly [string, string, string];
  readonly highDmgMul: number;
  readonly highDefMul: number;
  readonly lowDefMul: number;
  readonly hasXbow: boolean;
  readonly hasCavArcher: boolean;
  readonly hasThumbRing: boolean;
  readonly hasBallistics: boolean;
  readonly antiRangedSiegeLabel: string;
  readonly ramLabel: string;
}

export interface ArabiaHillComputation {
  readonly ok: boolean;
  readonly unavailableReason: string | null;
  readonly selfUnit: Unit | null;
  readonly targetCheck: NeutralTargetCheckResult;
  readonly scenarios: readonly [HillScenarioOutcome, HillScenarioOutcome, HillScenarioOutcome] | null;
  readonly activeScenario: HillScenarioOutcome | null;
  readonly isGeorgians: boolean;
  readonly canRun2dDuel: boolean;
  readonly hasRandomAccuracy: boolean;
  readonly selfHighDmgMul: number;
  readonly selfHighDefMul: number;
  readonly selfLowDefMul: number;
  readonly flatBaselineDiffNote: string;
}

export function createDefaultArabiaHillState(): ArabiaHillState {
  return { unitId: ARABIA_HILL_DEFAULT_UNIT_ID, hillPos: 'high', techTier: 'full' };
}

export function hillPosToElevation(pos: HillPosition): 'flat' | 'a' | 'b' {
  if (pos === 'high') return 'a';
  if (pos === 'low') return 'b';
  return 'flat';
}

export function pickArabiaHillFallbackUnit(core: Core, trees: Trees, civ: string, prevUnitId: number, age: StrategyAge): number {
  const prevUnit = core.unitById[prevUnitId];
  const isRanged = Boolean(prevUnit && (prevUnit.rng ?? 0) > 1);
  const candidates = age === 2
    ? (isRanged ? [4, 7, 448, 93, 75] : [448, 93, 75, 4, 7])
    : (isRanged ? [24, 4, 6, 39, 38, 448, 93] : [24, 38, 448, 93, 4, 6, 39]);
  const hit = candidates.find((id) => unitUsableInAge(core, trees, civ, id, age));
  if (hit !== undefined) return hit;
  return core.units.find((u) => unitUsableInAge(core, trees, civ, u.id, age) && u.atks.some(([, n]) => n > 0))?.id ?? ARABIA_HILL_DEFAULT_UNIT_ID;
}

export function parseArabiaHillQuery(
  sp: URLSearchParams,
  core: Core | null,
  trees: Trees | null,
  civ: string,
  age: StrategyAge,
): { readonly state: ArabiaHillState; readonly invalidFields: readonly StrategyInvalidField[]; readonly droppedNotices: readonly string[] } {
  const invalid: StrategyInvalidField[] = [];
  if (sp.has('ou')) {
    invalid.push({ param: 'ou', label: '对手单位', reason: '高地控坡已停用对手单位参数，请恢复默认条件。' });
  }
  rejectUnknownQueryParams(sp, ARABIA_HILL_OWN_KEY_SET, invalid, ARABIA_HILL_DEDICATED_KEYS);
  const rawU = parseStrictIntParam(sp, 'u', '己方单位', 1, 9999, ARABIA_HILL_DEFAULT_UNIT_ID, invalid, 'st-hill-u');

  let hillPos: HillPosition = 'high';
  const hiVals = sp.getAll('hi');
  if (hiVals.length > 1) {
    invalid.push({ param: 'hi', fieldId: 'st-hill-side', label: '站位', reason: '站位重复出现，请只保留一个值。' });
  } else if (hiVals.length === 1) {
    const v = (hiVals[0] ?? '').trim();
    if (v === 'high' || v === 'flat' || v === 'low') hillPos = v;
    else invalid.push({ param: 'hi', fieldId: 'st-hill-side', label: '站位', reason: '站位已更新，请选择己方居高、平地基准或己方坡下。' });
  }

  let techTier: HillTechTier = 'full';
  const tVals = sp.getAll('t');
  if (tVals.length > 1) {
    invalid.push({ param: 't', fieldId: 'st-hill-tech', label: '科技档位', reason: '科技档位重复出现，请只保留一个值。' });
  } else if (tVals.length === 1) {
    const v = (tVals[0] ?? '').trim();
    if (v === 'full' || v === 'none') techTier = v;
    else invalid.push({ param: 't', fieldId: 'st-hill-tech', label: '科技档位', reason: '科技档位超出可用范围，请重新选择。' });
  }

  if (core && trees && !invalid.some((f) => f.param === 'u')) {
    const u = core.unitById[rawU];
    if (!u) invalid.push({ param: 'u', fieldId: 'st-hill-u', label: '己方单位', reason: `单位 ${rawU} 不存在。` });
    else if (!unitUsableInAge(core, trees, civ, rawU, age)) {
      invalid.push({ param: 'u', fieldId: 'st-hill-u', label: '己方单位', reason: `当前文明或时代无法训练「${u.zh}」，请重选或切换时代。` });
    }
  }

  return { state: { unitId: rawU, hillPos, techTier }, invalidFields: invalid, droppedNotices: [] };
}

export function encodeArabiaHillQuery(state: ArabiaHillState): Readonly<Record<string, string | undefined>> {
  return {
    u: state.unitId !== ARABIA_HILL_DEFAULT_UNIT_ID ? String(state.unitId) : undefined,
    hi: state.hillPos !== 'high' ? state.hillPos : undefined,
    t: state.techTier !== 'full' ? state.techTier : undefined,
  };
}

export function sanitizeArabiaHillForCivOrAge(
  prev: ArabiaHillState,
  nextCiv: string,
  nextAge: StrategyAge,
  core: Core,
  trees: Trees,
): { readonly state: ArabiaHillState; readonly removedLabels: readonly string[] } {
  if (unitUsableInAge(core, trees, nextCiv, prev.unitId, nextAge)) return { state: prev, removedLabels: [] };
  const oldZh = core.unitById[prev.unitId]?.zh ?? String(prev.unitId);
  const nextId = pickArabiaHillFallbackUnit(core, trees, nextCiv, prev.unitId, nextAge);
  const newZh = core.unitById[nextId]?.zh ?? String(nextId);
  if (nextId === prev.unitId) return { state: prev, removedLabels: [] };
  return { state: { ...prev, unitId: nextId }, removedLabels: [`${oldZh}当前不可用，已改为${newZh}`] };
}

export function patchArabiaHillShared(
  currentSp: URLSearchParams,
  patch: { readonly civ?: string; readonly age?: StrategyAge },
  prevCiv: string,
  prevAge: StrategyAge,
  core: Core,
  trees: Trees,
): { readonly nextSp: URLSearchParams; readonly removedLabels: readonly string[] } {
  const nextSp = new URLSearchParams(currentSp);
  const nextCiv = patch.civ ?? prevCiv;
  const nextAge = patch.age ?? prevAge;
  if (patch.civ !== undefined) nextSp.set('civ', patch.civ);
  if (patch.age !== undefined) nextSp.set('age', String(patch.age));

  const removedLabels: string[] = [];
  const uVals = currentSp.getAll('u');
  const prevRawU = uVals.length === 1 && /^\d+$/u.test((uVals[0] ?? '').trim()) ? Number((uVals[0] ?? '').trim()) : ARABIA_HILL_DEFAULT_UNIT_ID;
  const wasValidU = uVals.length <= 1 && (uVals.length === 0 || /^\d+$/u.test((uVals[0] ?? '').trim()))
    && unitUsableInAge(core, trees, prevCiv, prevRawU, prevAge);
  if (wasValidU && !unitUsableInAge(core, trees, nextCiv, prevRawU, nextAge)) {
    const oldZh = core.unitById[prevRawU]?.zh ?? String(prevRawU);
    const nextId = pickArabiaHillFallbackUnit(core, trees, nextCiv, prevRawU, nextAge);
    const newZh = core.unitById[nextId]?.zh ?? String(nextId);
    if (nextId === ARABIA_HILL_DEFAULT_UNIT_ID) nextSp.delete('u');
    else nextSp.set('u', String(nextId));
    removedLabels.push(`${oldZh}当前不可用，已改为${newZh}`);
  }
  return { nextSp, removedLabels };
}

/**
 * 动态机审 Chinese 在指定 (unitId, age, techTier) 下是否为 100% 战斗与造价双零通用标靶（零硬编码单位表）。
 */
export function checkChineseNeutralTarget(
  core: Core,
  trees: Trees,
  simCtx: SimContext,
  unitId: number,
  age: StrategyAge,
  techTier: HillTechTier,
): NeutralTargetCheckResult {
  const u = core.unitById[unitId];
  if (!u || !unitUsableInAge(core, trees, HILL_NEUTRAL_TARGET_CIV, unitId, age)) {
    return { neutral: false, reason: '此组合尚未核实通用标靶，暂不复验。' };
  }
  if (u.civs.length <= 1) {
    return { neutral: false, reason: '此组合尚未核实通用标靶，暂不复验。' };
  }
  if (resolveCivElevationModifiers(HILL_NEUTRAL_TARGET_CIV, age, []).hasAny) {
    return { neutral: false, reason: '此组合尚未核实通用标靶，暂不复验。' };
  }
  if ((DAT.costDiscounts?.[HILL_NEUTRAL_TARGET_CIV] ?? []).some((d) => d.groups.some((g) => g.units.includes(unitId)))) {
    return { neutral: false, reason: '此组合尚未核实通用标靶，暂不复验。' };
  }
  for (const b of DAT.civs[HILL_NEUTRAL_TARGET_CIV]?.bonus ?? []) {
    if (b.age > age) continue;
    for (const r of b.rules ?? []) {
      if (r.t?.includes(unitId)) {
        return { neutral: false, reason: '此组合尚未核实通用标靶，暂不复验。' };
      }
    }
  }
  if (techTier === 'full') {
    const availB = simTechs(simCtx, u, HILL_NEUTRAL_TARGET_CIV);
    const selB = resolveDuelSelection('c', availB, age, applicableTrainingTechs(simCtx, u, HILL_NEUTRAL_TARGET_CIV, age), HILL_NEUTRAL_TARGET_CIV, u);
    for (const tid of selB) {
      const t = core.techById[tid];
      if (t && t.civs.length === 1 && t.civs[0] === HILL_NEUTRAL_TARGET_CIV) {
        return { neutral: false, reason: '此组合尚未核实通用标靶，暂不复验。' };
      }
    }
    for (const stdTid of STANDARD_COMBAT_TECH_CHECKS) {
      const stdTech = core.techById[stdTid];
      if (!stdTech || stdTech.age > age || techUsableInAge(core, trees, HILL_NEUTRAL_TARGET_CIV, stdTid, age)) continue;
      for (const otherCiv of u.civs) {
        if (!unitUsableInAge(core, trees, otherCiv, unitId, age)) continue;
        const otherAvail = simTechs(simCtx, u, otherCiv);
        if (!otherAvail.some((st) => st.t.id === stdTid)) continue;
        const otherSel = resolveDuelSelection('c', otherAvail, age, applicableTrainingTechs(simCtx, u, otherCiv, age), otherCiv, u);
        if (otherSel.has(stdTid)) {
          return { neutral: false, reason: '此组合尚未核实通用标靶，暂不复验。' };
        }
        break;
      }
    }
  }
  return { neutral: true, reason: null };
}

function summarizeSimOutcome(
  pos: HillPosition,
  elevation: 'flat' | 'a' | 'b',
  kAB: number,
  kBA: number,
  dmgAB: number,
  dmgBA: number,
  htkAB: number,
  htkBA: number,
  canA: boolean,
  canB: boolean,
  sim: Sim2dOutcome | null,
  unverified: boolean,
): HillScenarioOutcome {
  if (unverified) {
    return {
      pos, elevation, kAB, kBA, dmgAB, dmgBA, htkAB, htkBA,
      simStatus: 'unverified-target', winner: null, hpLeftA: null, hpLeftB: null, durationSec: null,
      summaryText: '此组合尚未核实通用标靶，暂不复验。',
    };
  }
  if (!canA && !canB) {
    return {
      pos, elevation, kAB, kBA, dmgAB, dmgBA, htkAB, htkBA,
      simStatus: 'both-no-attack', winner: null, hpLeftA: null, hpLeftB: null, durationSec: null,
      summaryText: '双方均无法攻击。',
    };
  }
  if (!sim || sim.status !== 'ok') {
    return {
      pos, elevation, kAB, kBA, dmgAB, dmgBA, htkAB, htkBA,
      simStatus: 'fallback', winner: null, hpLeftA: null, hpLeftB: null, durationSec: null,
      summaryText: '仅有静态伤害，暂无法估算余血。',
    };
  }
  const s = sim.summary;
  const hpA = Number(s.a.total.hp.toFixed(2));
  const hpB = Number(s.b.total.hp.toFixed(2));
  const dur = Number(s.duration.toFixed(2));
  let summaryText: string;
  if (s.status === 'win') {
    summaryText = s.winner === 'a' ? `己方胜（余血 ${hpA.toFixed(2)} HP）` : `标靶胜（余血 ${hpB.toFixed(2)} HP）`;
  } else if (s.status === 'draw') {
    summaryText = '同归于尽';
  } else if (s.status === 'timeout') {
    summaryText = '时限内未分胜负。';
  } else {
    summaryText = '双方脱离交战，未分胜负。';
  }
  return {
    pos, elevation, kAB, kBA, dmgAB, dmgBA, htkAB, htkBA,
    simStatus: s.status, winner: s.winner, hpLeftA: hpA, hpLeftB: hpB, durationSec: dur, summaryText,
  };
}

export function computeArabiaHill(
  state: ArabiaHillState,
  civ: string,
  age: StrategyAge,
  core: Core,
  trees: Trees,
): ArabiaHillComputation {
  const selfUnit = core.unitById[state.unitId] ?? null;
  const modA = resolveCivElevationModifiers(civ, age, []);
  const modB = resolveCivElevationModifiers(HILL_NEUTRAL_TARGET_CIV, age, []);
  const selfHighDmgMul = 1.25 + modA.highAttackBonus;
  const selfHighDefMul = 0.75 + modA.lowDefenseMod;
  const selfLowDefMul = 1.25 + modA.highDefenseMod;
  const isGeorgians = modA.lowDefenseMod < 0;

  if (!selfUnit || !unitUsableInAge(core, trees, civ, selfUnit.id, age)) {
    return {
      ok: false,
      unavailableReason: selfUnit ? `当前文明或时代无法训练「${selfUnit.zh}」，未自动替换为其他单位。` : '所选单位不存在，请重新选择或恢复默认。',
      selfUnit, targetCheck: { neutral: false, reason: '此组合尚未核实通用标靶，暂不复验。' },
      scenarios: null, activeScenario: null, isGeorgians, canRun2dDuel: false, hasRandomAccuracy: false,
      selfHighDmgMul, selfHighDefMul, selfLowDefMul, flatBaselineDiffNote: '',
    };
  }

  const simCtx = makeSimContext(core.techs, trees);
  const targetCheck = checkChineseNeutralTarget(core, trees, simCtx, selfUnit.id, age, state.techTier);
  const selA = state.techTier === 'full'
    ? resolveDuelSelection('c', simTechs(simCtx, selfUnit, civ), age, applicableTrainingTechs(simCtx, selfUnit, civ, age), civ, selfUnit)
    : new Set<number>();
  const sA = simulate(simCtx, selfUnit, civ, age, selA, selA);
  const fA = fighterFrom(selfUnit, sA);
  const canA = fighterCanAttack(fA);

  const selB = targetCheck.neutral && state.techTier === 'full'
    ? resolveDuelSelection('c', simTechs(simCtx, selfUnit, HILL_NEUTRAL_TARGET_CIV), age, applicableTrainingTechs(simCtx, selfUnit, HILL_NEUTRAL_TARGET_CIV, age), HILL_NEUTRAL_TARGET_CIV, selfUnit)
    : new Set<number>();
  const sB = simulate(simCtx, selfUnit, targetCheck.neutral ? HILL_NEUTRAL_TARGET_CIV : civ, age, selB, selB);
  const fB = fighterFrom(selfUnit, sB);
  const canB = fighterCanAttack(fB);
  const baseDmgAB = damagePerHit(fA, fB);
  const baseDmgBA = damagePerHit(fB, fA);
  const elevationModifiers = { a: modA, b: modB };

  const evalOne = (pos: HillPosition): HillScenarioOutcome => {
    const elevation = hillPosToElevation(pos);
    const eCtx = createElevationContext({ elevation, elevationModifiers });
    const dmgAB = targetCheck.neutral ? baseDmgAB * eCtx.kAB : 0;
    const dmgBA = targetCheck.neutral ? baseDmgBA * eCtx.kBA : 0;
    const htkAB = targetCheck.neutral && canA && dmgAB > 0 ? hitCount(fB.hp, dmgAB) : Infinity;
    const htkBA = targetCheck.neutral && canB && dmgBA > 0 ? hitCount(fA.hp, dmgBA) : Infinity;
    const sim = targetCheck.neutral && (canA || canB)
      ? runSim2d({
          a: [{ uid: selfUnit.id, count: 1, fighter: fA, pic: selfUnit.pic, ...(selfUnit.datClass !== undefined ? { datClass: selfUnit.datClass } : {}) }],
          b: [{ uid: selfUnit.id, count: 1, fighter: fB, pic: selfUnit.pic, ...(selfUnit.datClass !== undefined ? { datClass: selfUnit.datClass } : {}) }],
          options: { seed: HILL_SEED, recordReplay: false, elevation, elevationModifiers },
        })
      : null;
    return summarizeSimOutcome(pos, elevation, eCtx.kAB, eCtx.kBA, dmgAB, dmgBA, htkAB, htkBA, canA, canB, sim, !targetCheck.neutral);
  };

  const sHigh = evalOne('high');
  const sFlat = evalOne('flat');
  const sLow = evalOne('low');
  const activeScenario = state.hillPos === 'high' ? sHigh : state.hillPos === 'low' ? sLow : sFlat;
  const canRun2dDuel = targetCheck.neutral
    && (canA || canB)
    && activeScenario.simStatus !== 'both-no-attack'
    && activeScenario.simStatus !== 'fallback';
  const hasRandomAccuracy = canRun2dDuel && ((fA.acc ?? 1) < 1 || (fB.acc ?? 1) < 1);
  const flatBaselineDiffNote = state.hillPos === 'high'
    ? `己方居高相对平地：输出 ×${activeScenario.kAB.toFixed(2)}，承伤 ×${activeScenario.kBA.toFixed(2)}。`
    : state.hillPos === 'low'
      ? `己方坡下相对平地：输出 ×${activeScenario.kAB.toFixed(2)}，承伤 ×${activeScenario.kBA.toFixed(2)}。`
      : '平地基准：双方高低地倍率均为 ×1.00。';

  return {
    ok: true, unavailableReason: null,
    selfUnit, targetCheck, scenarios: [sHigh, sFlat, sLow], activeScenario,
    isGeorgians, canRun2dDuel, hasRandomAccuracy,
    selfHighDmgMul, selfHighDefMul, selfLowDefMul, flatBaselineDiffNote,
  };
}

export function buildArabiaHillMatrix56(core: Core, trees: Trees, age: StrategyAge): readonly ArabiaHillMatrixRow[] {
  return civs.map((c) => {
    const mod = resolveCivElevationModifiers(c.en, age, []);
    const highDmgMul = 1.25 + mod.highAttackBonus;
    const highDefMul = 0.75 + mod.lowDefenseMod;
    const lowDefMul = 1.25 + mod.highDefenseMod;
    const hasXbow = unitUsableInAge(core, trees, c.en, 24, 3);
    const hasCavArcher = unitUsableInAge(core, trees, c.en, 39, 3);
    const hasThumbRing = techUsableInAge(core, trees, c.en, 437, 3);
    const hasBallistics = techUsableInAge(core, trees, c.en, 93, 3);
    const hasMangonel = unitUsableInAge(core, trees, c.en, 280, 3);
    const hasRocketCart = unitUsableInAge(core, trees, c.en, 1904, 3);
    const antiRangedSiegeLabel = hasRocketCart ? '火箭推车' : hasMangonel ? '轻型投石车' : '无';
    const hasRam = unitUsableInAge(core, trees, c.en, 1258, 3);
    const hasArmoredElephant = unitUsableInAge(core, trees, c.en, 1744, 3);
    const ramLabel = hasArmoredElephant ? '装甲战象' : hasRam ? '攻城锤' : '无';

    const colA = `居高输出 ×${highDmgMul.toFixed(2)} · 居高承伤 ×${highDefMul.toFixed(2)}`;
    const colB = `弩手${hasXbow ? '有' : '无'} · 骑射${hasCavArcher ? '有' : '无'} · 扳指${hasThumbRing ? '有' : '无'} · 弹道学${hasBallistics ? '有' : '无'}`;
    const colC = `${antiRangedSiegeLabel} · ${ramLabel}`;
    return {
      civEn: c.en, civZh: c.zh, cols: [colA, colB, colC],
      highDmgMul, highDefMul, lowDefMul,
      hasXbow, hasCavArcher, hasThumbRing, hasBallistics, antiRangedSiegeLabel, ramLabel,
    };
  });
}

export function buildArabiaHillRowEvidence(row: ArabiaHillMatrixRow): ResolvedEvidenceDetail {
  const geoNote = row.highDefMul < 0.75 ? '（仅居高承伤减免，坡下仍 ×1.25）' : '';
  return {
    id: `row:${row.civEn}`,
    subject: `${row.civZh}高地与兵种准入`,
    condition: '城堡时代高地倍率与常规远程/攻城准入核对',
    dataBasis: `居高输出 ×${row.highDmgMul.toFixed(2)}，居高承伤 ×${row.highDefMul.toFixed(2)}${geoNote}，坡下承伤 ×${row.lowDefMul.toFixed(2)}；弩手${row.hasXbow ? '可训' : '不可训'}、骑射${row.hasCavArcher ? '可训' : '不可训'}、扳指${row.hasThumbRing ? '可研' : '不可研'}；反远程攻城：${row.antiRangedSiegeLabel}，拆建筑：${row.ramLabel}。`,
    version: 'DE Update 188329',
    sourceLabel: '游戏数据高地修正与科技树',
    participates: 'calculated',
  };
}
