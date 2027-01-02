/** 科技模拟器效果引擎（纯函数，无 UI 依赖） */
import type { Effect, SimStats, StatSet, Tech, Trees, Unit } from './types';
import { militaryTechAge } from './availabilityAge';
import { BALLISTICS_CHARGE_ONLY_NOTE, ballisticsScope } from './ballistics';
import {
  activeRelicBonus,
  ageAutoGenericFx,
  CIV_BONUSES,
  CIV_TECH_EXTRAS,
  civBonusesForAge,
  conditionalGenericFx,
  own,
  TEAM_BONUSES,
  TECH_EFFECTS,
  TEXT_ONLY_TECHS,
} from './effects';
import { DAT } from './datEffects';
import { getProjectileGuidanceScope, hasPositiveDamageReflection, projectileGuidanceUnitScopeNote, resolveTechChargeGrant } from './duelUnmodeledEco';
import { applyEffectValue } from './numericEffects';
import { keepsRankSource, type AutoOrigin, type RankProbe } from './rankSource';
import { hasScriptedUnmodeledTechForUnit } from './scriptedUnmodeled';
import { isTechEnabledInStatus, isTechTreeDisabled } from './techEligibility';

export interface SimContext {
  techs: Tech[];
  trees: Trees;
  techByEn: Record<string, Tech>;
}
interface SimTechBase {
  t: Tech;
  scopeNote?: string;
  chargeOnly?: boolean;
}
export interface NumericSimTech extends SimTechBase {
  ef: readonly Effect[];
}
export interface TextOnlySimTech extends SimTechBase {
  ef: null;
}
export type SimTech = NumericSimTech | TextOnlySimTech;

const techByEnCache = new WeakMap<readonly Tech[], Record<string, Tech>>();

export function makeSimContext(techs: Tech[], trees: Trees): SimContext {
  if (Object.isFrozen(techs)) {
    let techByEn = techByEnCache.get(techs);
    if (!techByEn) {
      techByEn = {};
      techs.forEach((t) => {
        if (!techByEn![t.en]) techByEn![t.en] = t;
      });
      techByEnCache.set(techs, techByEn);
    }
    return { techs, trees, techByEn };
  }
  const techByEn: Record<string, Tech> = {};
  techs.forEach((t) => {
    if (!techByEn[t.en]) techByEn[t.en] = t;
  });
  return { techs, trees, techByEn };
}

// 纯函数放在无数据依赖的模块里，单位列表等轻量链路不必引入效果数据（issue 280）。
import { civStatus } from './civStatus';
export { civStatus };

export function baseStats(u: Unit): StatSet {
  const bonus: Record<string, number> = {};
  u.atks.forEach(([n, v]) => {
    if (n !== '近战' && n !== '穿刺') bonus[n] = v;
  });
  const armc: Record<string, number> = {};
  u.armc.forEach(([n, v]) => {
    armc[n] = v;
  });
  return {
    hp: u.hp,
    atk: u.atk,
    ma: u.ma,
    pa: u.pa,
    rng: u.rng,
    spd: u.spd,
    los: u.los,
    rof: u.rof,
    acc: u.acc,
    minr: u.minr,
    gar: typeof u.garrisonCapacity === 'number' && Number.isFinite(u.garrisonCapacity) && u.garrisonCapacity > 0 ? u.garrisonCapacity : 0,
    bt: u.tt,
    barm: 0,
    bonus,
    armc,
    ca: u.combatAbility ?? 0,
    bdr: 0,
    regenPerMin: 0,
    rofx: 1,
  };
}

export function applyEffects(S: StatSet, list: readonly Effect[]): void {
  for (const e of list) {
    if (e.s === 'bonus') {
      if (e.op === 'mul') {
        if (S.bonus[e.vs] !== undefined) S.bonus[e.vs] = S.bonus[e.vs]! * e.v;
      } else S.bonus[e.vs] = (S.bonus[e.vs] ?? 0) + e.v;
    } else if (e.s === 'armc') {
      const cur = S.armc[e.vs] ?? 0;
      S.armc[e.vs] = e.op === 'mul' ? cur * e.v : cur + e.v;
    } else if (e.s === 'rof') S.rofx *= e.m !== undefined ? 1 / e.m : 1 + e.v;
    else S[e.s] = applyEffectValue(S[e.s], e.op, e.v);
  }
}

const TECH_EFFECT_KEYS = Object.keys(TECH_EFFECTS);
const TECH_EFFECT_ORDER = new Map<string, number>(TECH_EFFECT_KEYS.map((k, i) => [k, i]));
const unitBaseTechEffectsCache = new WeakMap<Unit, { en: string; order: number; ef: Effect[] }[]>();

function unitBaseTechEffects(u: Unit): { en: string; order: number; ef: Effect[] }[] {
  let cached = unitBaseTechEffectsCache.get(u);
  if (!cached) {
    cached = [];
    for (let i = 0; i < TECH_EFFECT_KEYS.length; i++) {
      const n = TECH_EFFECT_KEYS[i]!;
      const ef = TECH_EFFECTS[n]!.filter(([f]) => f(u)).flatMap((x) => x[1]);
      if (ef.length) cached.push({ en: n, order: i, ef });
    }
    unitBaseTechEffectsCache.set(u, cached);
  }
  return cached;
}

const simTechsCache = new WeakMap<Trees, WeakMap<Tech[], WeakMap<Unit, Map<string, SimTech[]>>>>();

/** 该文明下对该单位有意义的科技（编码了数值的 + 独特科技/文本项）。树格点亮且有效果规则，不代替另外三套。例外见 techAvailability.ts。 */
export function simTechs(ctx: SimContext, u: Unit, civ: string): SimTech[] {
  let byTechs = simTechsCache.get(ctx.trees);
  if (!byTechs) {
    byTechs = new WeakMap();
    simTechsCache.set(ctx.trees, byTechs);
  }
  let byUnit = byTechs.get(ctx.techs);
  if (!byUnit) {
    byUnit = new WeakMap();
    byTechs.set(ctx.techs, byUnit);
  }
  let byCiv = byUnit.get(u);
  if (!byCiv) {
    byCiv = new Map();
    byUnit.set(u, byCiv);
  }
  const cached = byCiv.get(civ);
  if (cached) return [...cached];
  const st = civStatus(ctx.trees, civ);
  const hasTech = (id: number) => isTechEnabledInStatus(civ, id, st);
  const r: SimTech[] = [];
  const seen = new Set<number>();
  const add = (item: SimTech) => {
    seen.add(item.t.id);
    r.push(item);
  };
  const ex = own(CIV_TECH_EXTRAS, civ);
  const baseList = Object.isFrozen(ctx.techs)
    ? unitBaseTechEffects(u)
    : Object.entries(TECH_EFFECTS)
        .map(([n, l], i) => ({ en: n, order: i, ef: l.filter(([f]) => f(u)).flatMap((x) => x[1]) }))
        .filter((x) => x.ef.length > 0);
  if (!ex) {
    for (const { en: n, ef } of baseList) {
      const t = ctx.techByEn[n];
      if (!t || !hasTech(t.id)) continue;
      if (t.type === 'UniqueTech' && !t.civs.includes(civ)) continue;
      add({ t, ef });
    }
  } else {
    const extraInTechEffects: { en: string; order: number; ef: Effect[] }[] = [];
    const baseNames = new Set(baseList.map((x) => x.en));
    for (const [n, l] of Object.entries(ex)) {
      const order = TECH_EFFECT_ORDER.get(n);
      if (order === undefined || baseNames.has(n)) continue;
      const ef = l.filter((x) => !x.b && x.pred(u)).flatMap((x) => x.fx);
      if (ef.length) extraInTechEffects.push({ en: n, order, ef });
    }
    const merged = extraInTechEffects.length ? [...baseList, ...extraInTechEffects].sort((a, b) => a.order - b.order) : baseList;
    for (const { en: n, ef: baseEf } of merged) {
      const t = ctx.techByEn[n];
      if (!t || !hasTech(t.id)) continue;
      if (t.type === 'UniqueTech' && !t.civs.includes(civ)) continue;
      const exList = ex[n];
      if (exList && baseNames.has(n)) {
        const extraEf = exList.filter((x) => !x.b && x.pred(u)).flatMap((x) => x.fx);
        add({ t, ef: extraEf.length ? [...baseEf, ...extraEf] : baseEf });
      } else {
        add({ t, ef: baseEf });
      }
    }
    // 本文明加成由科技触发、但通用科技本身不作用于该单位（如印加村民 + 锻造）
    Object.entries(ex).forEach(([n, l]) => {
      const t = ctx.techByEn[n];
      if (!t || !hasTech(t.id) || seen.has(t.id)) return;
      const ef = l.filter((x) => !x.b && x.pred(u)).flatMap((x) => x.fx);
      if (ef.length) add({ t, ef });
    });
  }
  const baseChargeType = u.chargeType ?? 0;
  for (const t of ctx.techs) {
    if (seen.has(t.id)) continue;
    if (t.type === 'UniqueTech') {
      if (!t.civs.includes(civ) || isTechTreeDisabled(civ, t.id)) continue;
      const datTech = DAT.techs[t.en];
      if (datTech?.excluded?.includes(u.id)) continue;
      const guidance = getProjectileGuidanceScope(t.en);
      if (guidance) {
        if (hasTech(t.id) && guidance.units.includes(u.id)) {
          const scopeNote = projectileGuidanceUnitScopeNote(guidance);
          add(scopeNote ? { t, ef: null, scopeNote } : { t, ef: null });
        }
        continue;
      }
      add({ t, ef: null });
      continue;
    }
    if (!hasTech(t.id)) continue;
    const guidance = getProjectileGuidanceScope(t.en);
    if (guidance) {
      if (t.civs.includes(civ) && !DAT.techs[t.en]?.excluded?.includes(u.id) && guidance.units.includes(u.id)) {
        const scopeNote = projectileGuidanceUnitScopeNote(guidance);
        add(scopeNote ? { t, ef: null, scopeNote } : { t, ef: null });
      }
      continue;
    }
    if (hasScriptedUnmodeledTechForUnit(t.en, u.id, u.cls)) {
      if (t.civs.includes(civ) && !DAT.techs[t.en]?.excluded?.includes(u.id)) add({ t, ef: null });
      continue;
    }
    const datTech = DAT.techs[t.en];
    const eco = datTech?.eco;
    if (!eco?.length) continue;
    if (!eco.some((e) => e.a === 118 || e.a === 62)) continue;
    if (!t.civs.includes(civ) || datTech?.excluded?.includes(u.id)) continue;
    if (hasPositiveDamageReflection(eco, u.id) || resolveTechChargeGrant(eco, u.id, baseChargeType) !== null) {
      add({ t, ef: null });
    }
  }
  TEXT_ONLY_TECHS.forEach((n) => {
    const t = ctx.techByEn[n];
    if (!t || !hasTech(t.id)) return;
    if (n === 'Ballistics') {
      const scope = ballisticsScope(u.id);
      if (!scope) return;
      add(scope === 'charge-only' ? { t, ef: null, scopeNote: BALLISTICS_CHARGE_ONLY_NOTE, chargeOnly: true } : { t, ef: null });
      return;
    }
    add({ t, ef: null });
  });
  byCiv.set(civ, r);
  return [...r];
}

export const isNumericSimTech = (item: SimTech): item is NumericSimTech => item.ef !== null;

/** 该文明下对该单位具备可计算数值效果的科技子集（复用 simTechs WeakMap 缓存）。 */
export function numericSimTechs(ctx: SimContext, u: Unit, civ: string): NumericSimTech[] {
  return simTechs(ctx, u, civ).filter(isNumericSimTech);
}

export function civBonusNotes(u: Unit, civ: string): string[] {
  return [...new Set((own(CIV_BONUSES, civ) ?? []).filter(([f]) => f(u)).map((x) => x[2]))];
}
/** 科技触发的文明加成在当前时代是否生效（如印加村民吃锻造需城堡时代） */
const extraOk = (civ: string, t: Tech, u: Unit, age: number) => (own(CIV_TECH_EXTRAS, civ)?.[t.en] ?? []).every((x) => x.b || !x.pred(u) || x.age <= age);

export interface SimStep {
  source: string;
  techId?: number;
  /** 本步实际施加的效果列表（供上层区分 mul/add，避免由数值比值反推；Issue 1494）。 */
  effects?: readonly Effect[];
  before: StatSet;
  after: StatSet;
}

export function simulate(
  ctx: SimContext,
  u: Unit,
  civ: string,
  age: number,
  sel: ReadonlySet<number>,
  team: ReadonlySet<number>,
  trace?: (step: SimStep) => void,
  relics = 0,
  probe?: RankProbe,
): SimStats {
  const S: SimStats = baseStats(u);
  const apply = (list: readonly Effect[], source: string, techId?: number, origin?: AutoOrigin) => {
    if (!list.length) return;
    const before = trace ? { ...S, bonus: { ...S.bonus }, armc: { ...S.armc } } : null;
    applyEffects(S, list);
    if (trace && before) {
      const step = { source, techId, effects: list, before, after: { ...S, bonus: { ...S.bonus }, armc: { ...S.armc } } };
      if (origin) probe?.onTraceOrigin?.(step, origin);
      trace(step);
    }
  };
  const maxAge = Math.floor(age);
  // issue 1517（方案 B1）：按年代序逐时代先施加无前置时代自动升级，再施加同代常驻文明加成
  for (let a = 1; a <= maxAge; a++) {
    apply(ageAutoGenericFx(u, false, a, civ, probe), '时代与单位特殊规则');
    for (const { key, note, fx } of civBonusesForAge(civ, u, a, maxAge)) {
      const origin = probe && key ? { key, note, kind: 'civ' as const, stepAge: a } : undefined;
      if (!origin || keepsRankSource(probe!, origin, fx)) apply(fx, `文明加成：${note}`, undefined, origin);
    }
  }
  const relicFx = activeRelicBonus(civ, u, age, relics);
  if (relicFx) {
    apply(relicFx.fx, `文明加成：驻守圣物 ${relicFx.appliedRelics} 件（每件 +${relicFx.bonus.perRelicAtk}，最多 +${relicFx.bonus.maxAtk}）`);
  }
  simTechs(ctx, u, civ).forEach(({ t, ef }) => {
    if (!ef || !sel.has(t.id)) return;
    if (extraOk(civ, t, u, age)) apply(ef, `科技：${t.zh}`, t.id);
    else {
      // 时代未到：只施加通用部分
      apply(
        (TECH_EFFECTS[t.en] ?? []).filter(([f]) => f(u)).flatMap((x) => x[1]),
        `科技：${t.zh}`,
        t.id,
      );
      apply(
        (own(CIV_TECH_EXTRAS, civ)?.[t.en] ?? []).filter((x) => !x.b && x.pred(u) && x.age <= age).flatMap((x) => x.fx),
        `科技触发的文明加成：${t.zh}`,
        t.id,
      );
    }
  });
  TEAM_BONUSES.forEach(([teamCiv, note, f, ef], i) => {
    const isOwn = teamCiv === civ;
    if (!(isOwn || team.has(i)) || !f(u)) return;
    const fx = ef(u);
    const origin = probe && isOwn ? { key: `own-team:${civ}`, note, kind: 'own-team' as const, stepAge: maxAge } : undefined;
    if (!origin || keepsRankSource(probe!, origin, fx)) apply(fx, `${isOwn ? '本方常驻团队加成' : '团队加成'}：${note}`, undefined, origin);
  });
  apply(
    conditionalGenericFx(u, false, age, (n) => !!ctx.techByEn[n] && sel.has(ctx.techByEn[n]!.id), civ),
    '时代与单位特殊规则',
  );
  S.rof = S.rof / S.rofx;
  // 生命保持效果叠加后的浮点，供后续战斗和治疗使用。两位小数只在展示时产生。
  // #38 .dat 射程科技改的是属性 12（Range = 对建筑射程），对单位射程同步变化，差值恒定
  if (u.rngBd) S.rngB = S.rng + u.rngBd;
  return S;
}

/** 所有可数值计入的科技 */
export const allNumeric = (avail: readonly SimTech[]) => new Set(avail.filter(isNumericSimTech).map((x) => x.t.id));
/** 时代预设：该时代及之前的全部可计入科技（按 civ 识别已登记的军事科技提前解锁） */
export const presetUpTo = (avail: readonly SimTech[], age: number, civ: string) =>
  new Set(avail.filter((x) => isNumericSimTech(x) && militaryTechAge(civ, x.t.id, x.t.age) <= age).map((x) => x.t.id));

export function simGroup(t: Tech): string {
  return t.type === 'UniqueTech' ? '城堡（独特科技）' : t.bz;
}

export {
  detectOrderConflicts,
  formatBaseCostText,
  quoteSimTechPrice,
  summarizeSimResearch,
  totalCost,
  type SimOrderConflict,
  type SimResearchSummary,
  type SimResearchSummaryState,
  type SimTechPriceState,
  type SimTechResearchQuote,
} from './simResearchCost';
export { decideSimCanonical, parseUnitPath, routeWithQueryCiv, unitHashLocation, unitPath, type SimCanonical, type SimRoute } from './simRoute';
