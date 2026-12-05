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
  readonly duelBefore1v1Href: string;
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

interface BreakpointSideInput {
  readonly uid: number;
  readonly civ: string;
  readonly age: number;
  readonly techs: SideSpec['techs'];
  readonly excludeTechs?: readonly number[];
}

interface BreakpointSpec {
  readonly id: string;
  readonly title: string;
  readonly era: number;
  readonly kind: BreakpointKind;
  readonly changeSummary: string;
  readonly beforeA: BreakpointSideInput;
  readonly beforeB: BreakpointSideInput;
  readonly afterA: BreakpointSideInput;
  readonly afterB: BreakpointSideInput;
  readonly relicsBeforeA?: number;
  readonly relicsBeforeB?: number;
  readonly relicsAfterA?: number;
  readonly relicsAfterB?: number;
  readonly simSide: 'afterA' | 'afterB';
  readonly bonusDetailCivEn?: string;
  readonly bonusDetailHref?: string;
}

const sp = (uid: number, civ: string, age: number, techs: SideSpec['techs'], excludeTechs?: readonly number[]): BreakpointSideInput =>
  excludeTechs?.length ? { uid, civ, age, techs, excludeTechs } : { uid, civ, age, techs };

const BREAKPOINT_SPECS: readonly BreakpointSpec[] = Object.freeze([
  {
    id: 'knight-forge',
    title: '城堡骑士内战 · 锻造断点',
    era: 3,
    kind: 'crossed',
    changeSummary: '匈奴骑士只补锻造，波斯白板骑士防御不变。控制变量只剩攻击科技，前后两列直接对比是否少打一次。',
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
    changeSummary: '把攻击方从匈奴换成波斯，波斯骑士自带对弓兵类别附加。控制变量只剩本方团队加成来源文明，前后两列直接对比阈值。',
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
  // issue 1872: 有意替换旧混变量西西里卡为 2 张城堡同科技单变量卡，并补入 5 张单变量断点卡（全池 14 张）。
  {
    id: 'sicilians-bdr-pikeman-knight',
    title: '西西里额外伤减免 · 城堡长枪打同科技骑士',
    era: 3,
    kind: 'bdr',
    changeSummary: '城堡同科技对齐（双方均为 120 HP 骑士），仅切换防守方文明以隔离西西里额外伤害减免；若双方白板无科技则由 5 击变为 7 击。',
    beforeA: sp(358, 'Britons', 3, 'c'), beforeB: sp(38, 'Huns', 3, 'c'),
    afterA: sp(358, 'Britons', 3, 'c'), afterB: sp(38, 'Sicilians', 3, 'c'),
    simSide: 'afterB',
    bonusDetailCivEn: 'Sicilians',
    bonusDetailHref: '/civ/Sicilians/bonus/2',
  },
  {
    id: 'sicilians-bdr-camel-knight',
    title: '西西里额外伤减免 · 城堡骆驼打同科技骑士',
    era: 3,
    kind: 'bdr',
    changeSummary: '城堡同科技对齐（双方均为 120 HP 骑士），仅切换西西里额外伤害减免；若双方白板无科技则由 8 击变为 11 击，1v1 胜者亦由骆驼翻为骑士。',
    beforeA: sp(329, 'Berbers', 3, 'c'), beforeB: sp(38, 'Huns', 3, 'c'),
    afterA: sp(329, 'Berbers', 3, 'c'), afterB: sp(38, 'Sicilians', 3, 'c'),
    simSide: 'afterB',
    bonusDetailCivEn: 'Sicilians',
    bonusDetailHref: '/civ/Sicilians/bonus/2',
  },
  {
    id: 'persians-castle-parthian-ca',
    title: '波斯城堡提前帕提亚 · 骑射抗不列颠弩手',
    era: 3,
    kind: 'defense',
    changeSummary: '城堡满科不列颠弩手攻击 70 HP 波斯骑射手，仅切换防守方帕提亚战术。单箭由 5 降为 3，满命中提升至 24 箭，含 85% 命中率对齐 PK 结果表的期望出手由 17 升至 28 次。',
    beforeA: sp(24, 'Britons', 3, 'c'), beforeB: sp(39, 'Persians', 3, 'c', [436]),
    afterA: sp(24, 'Britons', 3, 'c'), afterB: sp(39, 'Persians', 3, 'c'),
    simSide: 'afterB',
  },
  {
    id: 'ethiopians-royal-heirs-leitis',
    title: '埃塞龙脉（护甲类 39）· 重骆抗 2 圣物精锐烈堤司',
    era: 4,
    kind: 'defense',
    changeSummary: '帝王满科 2 圣物精锐烈堤司攻击满科埃塞重装骆驼兵，仅切换龙脉。烈堤司无视常规近防，但无法穿透护甲类 39 减伤，1v1 胜者翻为重骆；0 圣物时亦由 7 击升至 8 击。',
    beforeA: sp(1236, 'Lithuanians', 4, 'f'), beforeB: sp(330, 'Ethiopians', 4, 'f', [574]),
    afterA: sp(1236, 'Lithuanians', 4, 'f'), afterB: sp(330, 'Ethiopians', 4, 'f'),
    relicsBeforeA: 2,
    relicsAfterA: 2,
    simSide: 'afterB',
  },
  {
    id: 'ethiopians-royal-heirs-ratha-shotel',
    title: '埃塞龙脉（护甲类 39）· 精锐弯刀抗孟加拉精锐战车',
    era: 4,
    kind: 'defense',
    changeSummary: '帝王满科孟加拉精锐战车（远程）攻击 50 HP 埃塞精锐弯刀勇士，仅切换龙脉。魏鲜卑掠骑兵主箭同样由 10 升至 25 箭；但同名异兵的蜀战车与高丽战车结果不同。',
    beforeA: sp(1761, 'Bengalis', 4, 'f'), beforeB: sp(1018, 'Ethiopians', 4, 'f', [574]),
    afterA: sp(1761, 'Bengalis', 4, 'f'), afterB: sp(1018, 'Ethiopians', 4, 'f'),
    simSide: 'afterB',
  },
  {
    id: 'varangians-team-knight-longsword',
    title: '瓦兰吉队加 +1 对步 · 城堡骑士打长剑士',
    era: 3,
    kind: 'crossed',
    changeSummary: '城堡铁匠铺攻防对齐且不勾血统以隔离瓦兰吉对步兵 +1 团队加成（双方均为 100 HP、12 攻骑士）。若再勾血统，瓦兰吉骑士还会另增至 130 HP 影响互打结果。',
    beforeA: sp(38, 'Huns', 3, 'c', [435]), beforeB: sp(77, 'Britons', 3, 'c'),
    afterA: sp(38, 'Varangians', 3, 'c', [435]), afterB: sp(77, 'Britons', 3, 'c'),
    simSide: 'afterA',
    bonusDetailCivEn: 'Varangians',
    bonusDetailHref: '/civ/Varangians/bonus/team',
  },
  {
    id: 'khitans-team-firelancer-hca',
    title: '契丹队加 +2 对弓 · 精锐火矛打重骑射',
    era: 4,
    kind: 'crossed',
    changeSummary: '帝王满科精锐火矛兵（中国与契丹近战面板同为 14、攻速相同）攻击 80 HP 匈奴重骑射，隔离契丹对弓兵 +2 团队加成（注：中国火矛移速高 10%、契丹软甲多 1 远防，不影响本项单向击杀）。反例：白板长剑打白板弩手仍为 4 击不跨档，补齐 +2 攻后才由 4 降为 3 击。',
    beforeA: sp(1903, 'Chinese', 4, 'f'), beforeB: sp(474, 'Huns', 4, 'f'),
    afterA: sp(1903, 'Khitans', 4, 'f'), afterB: sp(474, 'Huns', 4, 'f'),
    simSide: 'afterA',
    bonusDetailCivEn: 'Khitans',
    bonusDetailHref: '/civ/Khitans/bonus/team',
  },
]);

function resolveSideSpec(ctx: SimContext, unitById: Readonly<Record<number, Unit>>, input: BreakpointSideInput): SideSpec {
  if (!input.excludeTechs?.length) {
    return { uid: input.uid, civ: input.civ, age: input.age, ageSet: true, techs: input.techs };
  }
  const unit = unitById[input.uid];
  if (!unit) throw new Error(`Unknown combat unit ${input.uid}`);
  const avail = simTechs(ctx, unit, input.civ);
  const base = input.techs === 'f' ? allNumeric(avail) : input.techs === 'c' ? presetUpTo(avail, input.age, input.civ) : new Set(input.techs);
  const excluded = new Set(input.excludeTechs);
  const techs = [...base].filter((id) => !excluded.has(id)).sort((a, b) => a - b);
  return { uid: input.uid, civ: input.civ, age: input.age, ageSet: true, techs };
}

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

export function buildDuelHref(a: SideSpec, b: SideSpec, mode: '1' | 'n' | 'r', relicsA = 0, relicsB = 0): string {
  const params = new URLSearchParams({ a: fmtSide(a), b: fmtSide(b), m: mode });
  if (mode === 'n') {
    params.set('na', '5');
    params.set('nb', '5');
  } else if (mode === 'r') params.set('bud', '1000');
  if (relicsA > 0) params.set('ra', String(relicsA));
  if (relicsB > 0) params.set('rb', String(relicsB));
  return `/duel?${params.toString()}`;
}

export function buildUnitSimHref(spec: SideSpec, techIds: Iterable<number>, relics = 0): string {
  const path = unitPath(spec.uid, spec.civ, spec.age, techIds).replace(/\/$/, '');
  return `${path}?tab=sim${relics > 0 ? `&relics=${relics}` : ''}`;
}

export function computeCombatBreakpoints(input: CombatBreakpointsInput): readonly BreakpointCard[] {
  return BREAKPOINT_SPECS.map((spec) => {
    const beforeASpec = resolveSideSpec(input.ctx, input.unitById, spec.beforeA);
    const beforeBSpec = resolveSideSpec(input.ctx, input.unitById, spec.beforeB);
    const afterASpec = resolveSideSpec(input.ctx, input.unitById, spec.afterA);
    const afterBSpec = resolveSideSpec(input.ctx, input.unitById, spec.afterB);
    const relicsBeforeA = spec.relicsBeforeA ?? 0;
    const relicsBeforeB = spec.relicsBeforeB ?? 0;
    const relicsAfterA = spec.relicsAfterA ?? 0;
    const relicsAfterB = spec.relicsAfterB ?? 0;
    const beforeA = evaluateCombatSide(input.ctx, input.unitById, beforeASpec, relicsBeforeA);
    const beforeB = evaluateCombatSide(input.ctx, input.unitById, beforeBSpec, relicsBeforeB);
    const afterA = evaluateCombatSide(input.ctx, input.unitById, afterASpec, relicsAfterA);
    const afterB = evaluateCombatSide(input.ctx, input.unitById, afterBSpec, relicsAfterB);
    const before = outcome(beforeA, beforeB, beforeASpec, beforeBSpec);
    const after = outcome(afterA, afterB, afterASpec, afterBSpec);
    const simEval = spec.simSide === 'afterA' ? afterA : afterB;
    const simSpec = spec.simSide === 'afterA' ? afterASpec : afterBSpec;
    const simRelics = spec.simSide === 'afterA' ? relicsAfterA : relicsAfterB;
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
      duelBefore1v1Href: buildDuelHref(beforeASpec, beforeBSpec, '1', relicsBeforeA, relicsBeforeB),
      duel1v1Href: buildDuelHref(afterASpec, afterBSpec, '1', relicsAfterA, relicsAfterB),
      duel5v5Href: buildDuelHref(afterASpec, afterBSpec, 'n', relicsAfterA, relicsAfterB),
      duelBudgetHref: buildDuelHref(afterASpec, afterBSpec, 'r', relicsAfterA, relicsAfterB),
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
