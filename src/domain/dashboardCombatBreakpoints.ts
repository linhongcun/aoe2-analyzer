import { damageByClass, damagePerHit, expectedHit, fighterFrom, oneWay } from './duel';
import { evaluateBonusDamageReduction, hitCount, type BonusDamageReductionEvaluation, type DamageRow } from './damageCore';
import { fmtSide, type SideSpec } from './duelState';
import { unitPath } from './simRoute';
import { allNumeric, presetUpTo, simTechs, simulate, type SimContext } from './simulator';
import type { Tech, Unit } from './types';

export type BreakpointKind = 'crossed' | 'unchanged' | 'defense' | 'bdr';

export interface BreakpointSideSnapshot {
  readonly spec: SideSpec;
  readonly unit: Unit;
  readonly hp: number;
  readonly ma: number;
  readonly pa: number;
  readonly accPercent: number;
  readonly bdr: number;
  readonly ranged: boolean;
  readonly techIds: readonly number[];
  readonly selectedTechs: readonly Tech[];
}

export interface BreakpointOutcome {
  readonly damagePerHit: number;
  readonly hitThreshold: number;
  readonly expectedHits: number;
  readonly expectedDamage: number;
  readonly rows: readonly DamageRow[];
  readonly bdr: BonusDamageReductionEvaluation;
  readonly attackIsMeleeSureHit: boolean;
  readonly attacker: BreakpointSideSnapshot;
  readonly defender: BreakpointSideSnapshot;
}

export interface BreakpointCard {
  readonly id: string;
  readonly title: string;
  readonly era: number;
  readonly kind: BreakpointKind;
  readonly changeSummary: string;
  readonly before: BreakpointOutcome;
  readonly after: BreakpointOutcome;
  readonly crossed: boolean;
  readonly meleeSureHit: boolean;
  readonly duel1v1Href: string;
  readonly duel5v5Href: string;
  readonly duelBudgetHref: string;
  readonly simHref: string;
  readonly simSide: 'afterA' | 'afterB';
  readonly bonusDetailCivEn?: string;
  readonly bonusDetailHref?: string;
}

export interface CombatBreakpointsInput {
  readonly ctx: SimContext;
  readonly unitById: Readonly<Record<number, Unit>>;
}

interface BreakpointSpec {
  readonly id: string;
  readonly title: string;
  readonly era: number;
  readonly kind: BreakpointKind;
  readonly changeSummary: string;
  readonly beforeA: SideSpec;
  readonly beforeB: SideSpec;
  readonly afterA: SideSpec;
  readonly afterB: SideSpec;
  readonly relicsBeforeA?: number;
  readonly relicsAfterA?: number;
  readonly simSide: 'afterA' | 'afterB';
  readonly bonusDetailCivEn?: string;
  readonly bonusDetailHref?: string;
}

const sp = (uid: number, civ: string, age: number, techs: SideSpec['techs']): SideSpec => ({ uid, civ, age, ageSet: true, techs });

const BREAKPOINT_SPECS: readonly BreakpointSpec[] = Object.freeze([
  {
    id: 'knight-forge',
    title: '城堡骑士内战 · 锻造断点',
    era: 3,
    kind: 'crossed',
    changeSummary: '匈牙利骑士只补锻造，波斯白板骑士防御不变。控制变量只剩攻击科技，前后两列直接对比是否少打一次。',
    beforeA: sp(38, 'Huns', 3, []), beforeB: sp(38, 'Persians', 3, []),
    afterA: sp(38, 'Huns', 3, [67]), afterB: sp(38, 'Persians', 3, []),
    simSide: 'afterA',
  },
  {
    id: 'knight-crossbow-no-cross',
    title: '城堡骑士打弩手 · 锻造未跨阈值反例',
    era: 3,
    kind: 'unchanged',
    changeSummary: '同样只补锻造，但目标换成白板弩手。用来对照「攻击提升必然少一刀」的直觉误判；是否跨档完全由下方两列判定。',
    beforeA: sp(38, 'Huns', 3, []), beforeB: sp(24, 'Britons', 3, []),
    afterA: sp(38, 'Huns', 3, [67]), afterB: sp(24, 'Britons', 3, []),
    simSide: 'afterA',
  },
  {
    id: 'persian-team-knight-crossbow',
    title: '波斯本方团队加成 · 骑士打弩手断点',
    era: 3,
    kind: 'crossed',
    changeSummary: '把攻击方从匈牙利换成波斯，波斯骑士自带对弓兵类别附加。控制变量只剩本方团队加成来源文明，前后两列直接对比阈值。',
    beforeA: sp(38, 'Huns', 3, []), beforeB: sp(24, 'Britons', 3, []),
    afterA: sp(38, 'Persians', 3, []), afterB: sp(24, 'Britons', 3, []),
    simSide: 'afterA',
    bonusDetailCivEn: 'Persians',
    bonusDetailHref: '/civ/Persians/bonus/team',
  },
  {
    id: 'loom-villager-defense',
    title: '封建步弓打村民 · 织布机防守断点',
    era: 2,
    kind: 'defense',
    changeSummary: '攻击方保持白板步弓，防御方只补织布机。控制变量只剩防守科技，观察生命与护甲共同变化后的阈值。',
    beforeA: sp(4, 'Britons', 2, []), beforeB: sp(83, 'Huns', 2, []),
    afterA: sp(4, 'Britons', 2, []), afterB: sp(83, 'Huns', 2, [22]),
    simSide: 'afterB',
  },
  {
    id: 'fletching-loom-villager',
    title: '封建步弓打织布机村民 · 箭羽断点',
    era: 2,
    kind: 'crossed',
    changeSummary: '村民已补织布机，步弓只补箭羽。展示攻击科技与防御科技在相同目标上的阈值拉扯。',
    beforeA: sp(4, 'Britons', 2, []), beforeB: sp(83, 'Huns', 2, [22]),
    afterA: sp(4, 'Britons', 2, [199]), afterB: sp(83, 'Huns', 2, [22]),
    simSide: 'afterA',
  },
  {
    id: 'bohemians-chemistry-crossbow',
    title: '波希米亚城堡化学 · 弩手打骑士断点',
    era: 3,
    kind: 'crossed',
    changeSummary: '弩手已带箭羽与锥子箭，波希米亚在城堡时代即可补化学。控制变量只剩化学是否生效。',
    beforeA: sp(24, 'Bohemians', 3, [199, 200]), beforeB: sp(38, 'Huns', 3, []),
    afterA: sp(24, 'Bohemians', 3, [199, 200, 47]), afterB: sp(38, 'Huns', 3, []),
    simSide: 'afterA',
  },
  {
    id: 'lithuanians-relic-knight',
    title: '立陶宛 2 圣物 · 城堡骑士内战断点',
    era: 3,
    kind: 'crossed',
    changeSummary: '立陶宛骑士不补任何铁匠铺科技，仅按 2 圣物结算骑士线加攻。控制变量只剩圣物加攻是否计入。',
    beforeA: sp(38, 'Lithuanians', 3, []), beforeB: sp(38, 'Persians', 3, []),
    afterA: sp(38, 'Lithuanians', 3, []), afterB: sp(38, 'Persians', 3, []),
    relicsAfterA: 2,
    simSide: 'afterA',
  },
  {
    id: 'sicilians-bdr-cavalier',
    title: '长戟打普通骑士 vs 西西里满科重装骑士',
    era: 4,
    kind: 'bdr',
    changeSummary: '西西里地面单位的额外伤害抗性与满科重装骑士同时生效。控制变量从普通骑士对阵切到完整减伤口径。',
    beforeA: sp(359, 'Japanese', 4, []), beforeB: sp(38, 'Persians', 4, []),
    afterA: sp(359, 'Japanese', 4, 'f'), afterB: sp(283, 'Sicilians', 4, 'f'),
    simSide: 'afterB',
    bonusDetailCivEn: 'Sicilians',
    bonusDetailHref: '/civ/Sicilians/bonus/2',
  },
]);

export function evaluateCombatSide(ctx: SimContext, unitById: Readonly<Record<number, Unit>>, spec: SideSpec, relics = 0) {
  const unit = unitById[spec.uid];
  if (!unit) throw new Error(`Unknown combat unit ${spec.uid}`);
  const avail = simTechs(ctx, unit, spec.civ);
  const sel = spec.techs === 'f' ? allNumeric(avail) : spec.techs === 'c' ? presetUpTo(avail, spec.age, spec.civ) : new Set(spec.techs);
  const stats = simulate(ctx, unit, spec.civ, spec.age, sel, new Set(), undefined, relics);
  return { unit, avail, sel, stats, fighter: fighterFrom(unit, stats) };
}

function snapshot(evaluated: ReturnType<typeof evaluateCombatSide>, spec: SideSpec): BreakpointSideSnapshot {
  const techIds = [...evaluated.sel].sort((a, b) => a - b);
  return {
    spec,
    unit: evaluated.unit,
    hp: evaluated.fighter.hp,
    ma: evaluated.fighter.armor['近战'] ?? 0,
    pa: evaluated.fighter.armor['穿刺'] ?? 0,
    accPercent: Math.round(evaluated.fighter.acc * 100),
    bdr: evaluated.fighter.bonusDamageResistance ?? 0,
    ranged: evaluated.stats.rng > 0,
    techIds,
    selectedTechs: techIds.flatMap((id) => {
      const tech = evaluated.avail.find((entry) => entry.t.id === id)?.t;
      return tech ? [tech] : [];
    }),
  };
}

function outcome(attacker: ReturnType<typeof evaluateCombatSide>, defender: ReturnType<typeof evaluateCombatSide>, specA: SideSpec, specB: SideSpec): BreakpointOutcome {
  const ow = oneWay(attacker.fighter, defender.fighter);
  const perHit = damagePerHit(attacker.fighter, defender.fighter);
  const rows = damageByClass(attacker.fighter, defender.fighter);
  return {
    damagePerHit: perHit,
    hitThreshold: hitCount(defender.fighter.hp, perHit),
    expectedHits: ow.hits,
    expectedDamage: expectedHit(attacker.fighter, defender.fighter),
    rows,
    bdr: evaluateBonusDamageReduction(rows),
    attackIsMeleeSureHit: attacker.stats.rng <= 0,
    attacker: snapshot(attacker, specA),
    defender: snapshot(defender, specB),
  };
}

export function buildDuelHref(a: SideSpec, b: SideSpec, mode: '1' | 'n' | 'r', relicsA = 0): string {
  const params = new URLSearchParams({ a: fmtSide(a), b: fmtSide(b), m: mode });
  if (mode === 'n') {
    params.set('na', '5');
    params.set('nb', '5');
  } else if (mode === 'r') params.set('bud', '1000');
  if (relicsA > 0) params.set('ra', String(relicsA));
  return `/duel?${params.toString()}`;
}

export function buildUnitSimHref(spec: SideSpec, techIds: Iterable<number>, relics = 0): string {
  const path = unitPath(spec.uid, spec.civ, spec.age, techIds).replace(/\/$/, '');
  return `${path}?tab=sim${relics > 0 ? `&relics=${relics}` : ''}`;
}

export function computeCombatBreakpoints(input: CombatBreakpointsInput): readonly BreakpointCard[] {
  return BREAKPOINT_SPECS.map((spec) => {
    const beforeA = evaluateCombatSide(input.ctx, input.unitById, spec.beforeA, spec.relicsBeforeA ?? 0);
    const beforeB = evaluateCombatSide(input.ctx, input.unitById, spec.beforeB, 0);
    const afterA = evaluateCombatSide(input.ctx, input.unitById, spec.afterA, spec.relicsAfterA ?? 0);
    const afterB = evaluateCombatSide(input.ctx, input.unitById, spec.afterB, 0);
    const before = outcome(beforeA, beforeB, spec.beforeA, spec.beforeB);
    const after = outcome(afterA, afterB, spec.afterA, spec.afterB);
    const simEval = spec.simSide === 'afterA' ? afterA : afterB;
    const simSpec = spec.simSide === 'afterA' ? spec.afterA : spec.afterB;
    const simRelics = spec.simSide === 'afterA' ? (spec.relicsAfterA ?? 0) : 0;
    return {
      id: spec.id,
      title: spec.title,
      era: spec.era,
      kind: spec.kind,
      changeSummary: spec.changeSummary,
      before,
      after,
      crossed: after.hitThreshold < before.hitThreshold,
      meleeSureHit: after.attackIsMeleeSureHit,
      duel1v1Href: buildDuelHref(spec.afterA, spec.afterB, '1', spec.relicsAfterA ?? 0),
      duel5v5Href: buildDuelHref(spec.afterA, spec.afterB, 'n', spec.relicsAfterA ?? 0),
      duelBudgetHref: buildDuelHref(spec.afterA, spec.afterB, 'r', spec.relicsAfterA ?? 0),
      simHref: buildUnitSimHref(simSpec, simEval.sel, simRelics),
      simSide: spec.simSide,
      bonusDetailCivEn: spec.bonusDetailCivEn,
      bonusDetailHref: spec.bonusDetailHref,
    };
  });
}

export function formatCombatNumber(value: number): string {
  if (!Number.isFinite(value)) return '∞';
  return String(Math.round((value + Number.EPSILON) * 100) / 100);
}
