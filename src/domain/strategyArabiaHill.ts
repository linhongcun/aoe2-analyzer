/**
 * 阿拉伯半岛专题一「高地控坡」纯领域引擎（issue 2645，懒加载隔离）。
 * 严禁导入 React、features 或 mapModels JSON。
 */
import { civs, type Core } from '../data';
import { hitCount } from './damageCore';
import { resolveCivElevationModifiers } from './datEffects';
import { damagePerHit, fighterCanAttack, fighterFrom } from './duelFighter';
import { runSim2d, type Sim2dOutcome, type Sim2dStatus } from './sim2d';
import { createElevationContext } from './sim2d/battleEnv';
import { makeSimContext, simulate } from './simulator';
import { parseStrictIntParam, unitUsableInAge } from './strategyMatrixHelpers';
import type { StrategyAge, StrategyInvalidField } from './strategyRoute';
import type { Trees, Unit } from './types';

export type HillSide = 'self' | 'opp';
export const ARABIA_HILL_OWN_QUERY_KEYS = ['u', 'ou', 'hi'] as const;
export const ARABIA_HILL_DEFAULT_UNIT_ID = 24; // 弩手
const HILL_SEED = 188329;

export interface ArabiaHillState {
  readonly unitId: number;
  readonly oppUnitId: number;
  readonly hillSide: HillSide;
}

export type HillSimDisplayStatus = Sim2dStatus | 'both-no-attack' | 'fallback';

export interface HillScenarioOutcome {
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

export interface ArabiaHillMatrixRow {
  readonly civEn: string;
  readonly civZh: string;
  readonly cols: readonly [string, string, string];
  readonly highDmgMul: number;
  readonly highDefMul: number;
  readonly hasXbow: boolean;
}

export interface ArabiaHillComputation {
  readonly ok: boolean;
  readonly unavailableReason: string | null;
  readonly selfUnit: Unit | null;
  readonly oppUnit: Unit | null;
  readonly scenarios: readonly [HillScenarioOutcome, HillScenarioOutcome, HillScenarioOutcome] | null;
  readonly activeScenario: HillScenarioOutcome | null;
  readonly selfElevHighDmgBonus: number;
  readonly selfElevLowDefMod: number;
  readonly oppElevHighDmgBonus: number;
  readonly oppElevLowDefMod: number;
  readonly flatBaselineDiffNote: string;
}

export function createDefaultArabiaHillState(): ArabiaHillState {
  return { unitId: ARABIA_HILL_DEFAULT_UNIT_ID, oppUnitId: ARABIA_HILL_DEFAULT_UNIT_ID, hillSide: 'self' };
}

export function parseArabiaHillQuery(
  sp: URLSearchParams,
  core: Core | null,
  trees: Trees | null,
  civ: string,
  opp: string,
  age: StrategyAge,
): { readonly state: ArabiaHillState; readonly invalidFields: readonly StrategyInvalidField[]; readonly droppedNotices: readonly string[] } {
  const invalid: StrategyInvalidField[] = [];
  const rawU = parseStrictIntParam(sp, 'u', '己方单位', 1, 9999, ARABIA_HILL_DEFAULT_UNIT_ID, invalid, 'st-hill-u');
  const hasOu = sp.has('ou');
  const rawOu = hasOu
    ? parseStrictIntParam(sp, 'ou', '对手单位', 1, 9999, rawU, invalid, 'st-hill-ou')
    : rawU;

  let hillSide: HillSide = 'self';
  const hiVals = sp.getAll('hi');
  if (hiVals.length > 1) {
    invalid.push({ param: 'hi', fieldId: 'st-hill-side', label: '居高方', reason: '参数 hi 重复出现。' });
  } else if (hiVals.length === 1) {
    const v = (hiVals[0] ?? '').trim();
    if (v === 'self' || v === 'opp') hillSide = v;
    else invalid.push({ param: 'hi', fieldId: 'st-hill-side', label: '居高方', reason: `居高方「${v}」无效，应为 self 或 opp。` });
  }

  // issue 2645 R1 P2-1: 无论是否显式携带 u/ou，只要核心数据就绪即统一校验时代与文明可用性
  if (core && trees && !invalid.some((f) => f.param === 'u')) {
    const u = core.unitById[rawU];
    if (!u) invalid.push({ param: 'u', fieldId: 'st-hill-u', label: '己方单位', reason: `单位 ${rawU} 不存在。` });
    else if (!unitUsableInAge(core, trees, civ, rawU, age)) {
      invalid.push({ param: 'u', fieldId: 'st-hill-u', label: '己方单位', reason: `当前文明或时代无法训练「${u.zh}」，请重选或切换时代。` });
    }
  }
  if (core && trees && !invalid.some((f) => f.param === 'ou')) {
    const ou = core.unitById[rawOu];
    if (!ou) invalid.push({ param: 'ou', fieldId: 'st-hill-ou', label: '对手单位', reason: `单位 ${rawOu} 不存在。` });
    else if (!unitUsableInAge(core, trees, opp, rawOu, age)) {
      invalid.push({ param: 'ou', fieldId: 'st-hill-ou', label: '对手单位', reason: `对手当前文明或时代无法训练「${ou.zh}」，请重选或切换时代。` });
    }
  }

  return { state: { unitId: rawU, oppUnitId: rawOu, hillSide }, invalidFields: invalid, droppedNotices: [] };
}

export function encodeArabiaHillQuery(state: ArabiaHillState): Readonly<Record<string, string | undefined>> {
  return {
    u: state.unitId !== ARABIA_HILL_DEFAULT_UNIT_ID ? String(state.unitId) : undefined,
    ou: state.oppUnitId !== state.unitId ? String(state.oppUnitId) : undefined,
    hi: state.hillSide !== 'self' ? state.hillSide : undefined,
  };
}

export function sanitizeArabiaHillForCivOrAge(
  prev: ArabiaHillState,
  nextCiv: string,
  nextOpp: string,
  nextAge: StrategyAge,
  core: Core,
  trees: Trees,
): { readonly state: ArabiaHillState; readonly removedLabels: readonly string[] } {
  const removed: string[] = [];
  let unitId = prev.unitId;
  let oppUnitId = prev.oppUnitId;
  if (!unitUsableInAge(core, trees, nextCiv, unitId, nextAge)) {
    const oldZh = core.unitById[unitId]?.zh ?? String(unitId);
    const fallback = unitUsableInAge(core, trees, nextCiv, ARABIA_HILL_DEFAULT_UNIT_ID, nextAge)
      ? ARABIA_HILL_DEFAULT_UNIT_ID
      : (core.units.find((u) => unitUsableInAge(core, trees, nextCiv, u.id, nextAge) && u.atks.some(([, n]) => n > 0))?.id ?? prev.unitId);
    if (fallback !== unitId) removed.push(`己方${oldZh}`);
    unitId = fallback;
  }
  if (!unitUsableInAge(core, trees, nextOpp, oppUnitId, nextAge)) {
    const oldZh = core.unitById[oppUnitId]?.zh ?? String(oppUnitId);
    const fallback = unitUsableInAge(core, trees, nextOpp, ARABIA_HILL_DEFAULT_UNIT_ID, nextAge)
      ? ARABIA_HILL_DEFAULT_UNIT_ID
      : (core.units.find((u) => unitUsableInAge(core, trees, nextOpp, u.id, nextAge) && u.atks.some(([, n]) => n > 0))?.id ?? prev.oppUnitId);
    if (fallback !== oppUnitId) removed.push(`对手${oldZh}`);
    oppUnitId = fallback;
  }
  return { state: { ...prev, unitId, oppUnitId }, removedLabels: removed };
}

function summarizeSimOutcome(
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
): HillScenarioOutcome {
  if (!canA && !canB) {
    return {
      elevation, kAB, kBA, dmgAB, dmgBA, htkAB, htkBA,
      simStatus: 'both-no-attack', winner: null, hpLeftA: null, hpLeftB: null, durationSec: null,
      summaryText: '双方均无法攻击。',
    };
  }
  if (!sim || sim.status !== 'ok') {
    return {
      elevation, kAB, kBA, dmgAB, dmgBA, htkAB, htkBA,
      simStatus: 'fallback', winner: null, hpLeftA: null, hpLeftB: null, durationSec: null,
      summaryText: '仅有静态伤害对照，暂无法估算余血。',
    };
  }
  const s = sim.summary;
  const hpA = Number(s.a.total.hp.toFixed(2));
  const hpB = Number(s.b.total.hp.toFixed(2));
  const dur = Number(s.duration.toFixed(2));
  let summaryText: string;
  if (s.status === 'win') {
    summaryText = s.winner === 'a' ? `己方胜（余血 ${hpA} / ${hpB}）` : `对手胜（余血 ${hpA} / ${hpB}）`;
  } else if (s.status === 'draw') {
    summaryText = '双方同时阵亡。';
  } else if (s.status === 'timeout') {
    summaryText = '时限内未分胜负。';
  } else {
    summaryText = '双方脱离交战，未分胜负。';
  }
  return {
    elevation, kAB, kBA, dmgAB, dmgBA, htkAB, htkBA,
    simStatus: s.status, winner: s.winner, hpLeftA: hpA, hpLeftB: hpB, durationSec: dur, summaryText,
  };
}

export function computeArabiaHill(
  state: ArabiaHillState,
  civ: string,
  opp: string,
  age: StrategyAge,
  core: Core,
  trees: Trees,
): ArabiaHillComputation {
  const selfUnit = core.unitById[state.unitId] ?? null;
  const oppUnit = core.unitById[state.oppUnitId] ?? null;
  const modA = resolveCivElevationModifiers(civ, age, []);
  const modB = resolveCivElevationModifiers(opp, age, []);

  if (!selfUnit || !oppUnit) {
    return {
      ok: false, unavailableReason: '所选单位不存在，请重新选择或恢复默认。',
      selfUnit, oppUnit, scenarios: null, activeScenario: null,
      selfElevHighDmgBonus: modA.highAttackBonus, selfElevLowDefMod: modA.lowDefenseMod,
      oppElevHighDmgBonus: modB.highAttackBonus, oppElevLowDefMod: modB.lowDefenseMod,
      flatBaselineDiffNote: '',
    };
  }
  if (!unitUsableInAge(core, trees, civ, selfUnit.id, age)) {
    return {
      ok: false, unavailableReason: `当前文明或时代无法训练「${selfUnit.zh}」，未自动替换为其他单位。`,
      selfUnit, oppUnit, scenarios: null, activeScenario: null,
      selfElevHighDmgBonus: modA.highAttackBonus, selfElevLowDefMod: modA.lowDefenseMod,
      oppElevHighDmgBonus: modB.highAttackBonus, oppElevLowDefMod: modB.lowDefenseMod,
      flatBaselineDiffNote: '',
    };
  }
  if (!unitUsableInAge(core, trees, opp, oppUnit.id, age)) {
    return {
      ok: false, unavailableReason: `对手当前文明或时代无法训练「${oppUnit.zh}」，未自动替换为其他单位。`,
      selfUnit, oppUnit, scenarios: null, activeScenario: null,
      selfElevHighDmgBonus: modA.highAttackBonus, selfElevLowDefMod: modA.lowDefenseMod,
      oppElevHighDmgBonus: modB.highAttackBonus, oppElevLowDefMod: modB.lowDefenseMod,
      flatBaselineDiffNote: '',
    };
  }

  const simCtx = makeSimContext(core.techs, trees);
  const sA = simulate(simCtx, selfUnit, civ, age, new Set(), new Set());
  const sB = simulate(simCtx, oppUnit, opp, age, new Set(), new Set());
  const fA = fighterFrom(selfUnit, sA);
  const fB = fighterFrom(oppUnit, sB);
  const canA = fighterCanAttack(fA);
  const canB = fighterCanAttack(fB);
  const baseDmgAB = damagePerHit(fA, fB);
  const baseDmgBA = damagePerHit(fB, fA);
  const elevationModifiers = { a: modA, b: modB };

  const evalOne = (elevation: 'flat' | 'a' | 'b'): HillScenarioOutcome => {
    const eCtx = createElevationContext({ elevation, elevationModifiers });
    const dmgAB = baseDmgAB * eCtx.kAB;
    const dmgBA = baseDmgBA * eCtx.kBA;
    const htkAB = canA && dmgAB > 0 ? hitCount(fB.hp, dmgAB) : Infinity;
    const htkBA = canB && dmgBA > 0 ? hitCount(fA.hp, dmgBA) : Infinity;
    const sim = canA || canB
      ? runSim2d({
          a: [{ uid: selfUnit.id, count: 1, fighter: fA, pic: selfUnit.pic, ...(selfUnit.datClass !== undefined ? { datClass: selfUnit.datClass } : {}) }],
          b: [{ uid: oppUnit.id, count: 1, fighter: fB, pic: oppUnit.pic, ...(oppUnit.datClass !== undefined ? { datClass: oppUnit.datClass } : {}) }],
          options: { seed: HILL_SEED, recordReplay: false, elevation, elevationModifiers },
        })
      : null;
    return summarizeSimOutcome(elevation, eCtx.kAB, eCtx.kBA, dmgAB, dmgBA, htkAB, htkBA, canA, canB, sim);
  };

  const sFlat = evalOne('flat');
  const sSelf = evalOne('a');
  const sOpp = evalOne('b');
  const activeScenario = state.hillSide === 'self' ? sSelf : sOpp;
  const flatBaselineDiffNote = activeScenario.elevation === 'a'
    ? `己方居高相对平地：我方伤害 ×${activeScenario.kAB.toFixed(2)}，对手伤害 ×${activeScenario.kBA.toFixed(2)}。`
    : `对手居高相对平地：对手伤害 ×${activeScenario.kBA.toFixed(2)}，我方伤害 ×${activeScenario.kAB.toFixed(2)}。`;

  return {
    ok: true, unavailableReason: null,
    selfUnit, oppUnit, scenarios: [sFlat, sSelf, sOpp], activeScenario,
    selfElevHighDmgBonus: modA.highAttackBonus, selfElevLowDefMod: modA.lowDefenseMod,
    oppElevHighDmgBonus: modB.highAttackBonus, oppElevLowDefMod: modB.lowDefenseMod,
    flatBaselineDiffNote,
  };
}

export function buildArabiaHillMatrix56(core: Core, trees: Trees, age: StrategyAge): readonly ArabiaHillMatrixRow[] {
  return civs.map((c) => {
    const mod = resolveCivElevationModifiers(c.en, age, []);
    const highDmgMul = 1.25 + mod.highAttackBonus;
    const highDefMul = 0.75 + mod.lowDefenseMod;
    const hasXbow = unitUsableInAge(core, trees, c.en, ARABIA_HILL_DEFAULT_UNIT_ID, age);
    const colA = mod.highAttackBonus > 0
      ? `居高输出 ×${highDmgMul.toFixed(2)}（含额外高地加成）`
      : `居高输出 ×${highDmgMul.toFixed(2)}（基础）`;
    const colB = hasXbow ? '弩手 · 可训练' : '弩手 · 不可训练';
    const colC = mod.lowDefenseMod < 0
      ? `居高承伤 ×${highDefMul.toFixed(2)}（含额外减伤）`
      : `居高承伤 ×${highDefMul.toFixed(2)}（基础）`;
    return { civEn: c.en, civZh: c.zh, cols: [colA, colB, colC], highDmgMul, highDefMul, hasXbow };
  });
}
