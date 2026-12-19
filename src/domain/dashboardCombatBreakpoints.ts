import { evaluateBonusDamageReduction, hitCount, type BonusDamageReductionEvaluation, type DamageRow } from './damageCore';
import { damageByClass, damagePerHit, expectedHit, fighterFrom, oneWay } from './duel';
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

type SideInput = readonly [uid: number, civ: string, age: number, techs: SideSpec['techs'], excludeTechs?: readonly number[]];
interface SpecExtra {
  readonly relicsBeforeA?: number;
  readonly relicsBeforeB?: number;
  readonly relicsAfterA?: number;
  readonly relicsAfterB?: number;
  readonly bonusDetailCivEn?: string;
  readonly bonusDetailHref?: string;
}
type BreakpointTuple = readonly [
  id: string,
  title: string,
  era: number,
  kind: BreakpointKind,
  simSide: 'afterA' | 'afterB',
  beforeA: SideInput,
  beforeB: SideInput,
  afterA: SideInput,
  afterB: SideInput,
  changeSummary: string,
  extra?: SpecExtra,
];

const BREAKPOINT_SPECS: readonly BreakpointTuple[] = Object.freeze([
  ['knight-forge', '城堡骑士内战 · 锻造断点', 3, 'crossed', 'afterA', [38, 'Huns', 3, []], [38, 'Persians', 3, []], [38, 'Huns', 3, [67]], [38, 'Persians', 3, []],
    '匈奴骑士只补锻造，波斯白板骑士防御不变。控制变量只剩攻击科技，前后两列直接对比是否少打一次。'],
  ['knight-crossbow-no-cross', '城堡骑士打弩手 · 锻造未跨阈值反例', 3, 'unchanged', 'afterA', [38, 'Huns', 3, []], [24, 'Britons', 3, []], [38, 'Huns', 3, [67]], [24, 'Britons', 3, []],
    '同样只补锻造，但目标换成白板弩手。用来对照「攻击提升必然少一刀」的直觉误判；是否跨档完全由下方两列判定。'],
  ['persian-team-knight-crossbow', '波斯本方团队加成 · 骑士打弩手断点', 3, 'crossed', 'afterA', [38, 'Huns', 3, []], [24, 'Britons', 3, []], [38, 'Persians', 3, []], [24, 'Britons', 3, []],
    '把攻击方从匈奴换成波斯，波斯骑士自带对弓兵类别附加。控制变量只剩本方团队加成来源文明，前后两列直接对比阈值。',
    { bonusDetailCivEn: 'Persians', bonusDetailHref: '/civ/Persians/bonus/team' }],
  ['loom-villager-defense', '封建步弓打村民 · 织布机防守断点', 2, 'defense', 'afterB', [4, 'Britons', 2, []], [83, 'Huns', 2, []], [4, 'Britons', 2, []], [83, 'Huns', 2, [22]],
    '攻击方保持白板步弓，防御方只补织布机。控制变量只剩防守科技，观察生命与护甲共同变化后的阈值。'],
  ['fletching-loom-villager', '封建步弓打织布机村民 · 箭羽断点', 2, 'crossed', 'afterA', [4, 'Britons', 2, []], [83, 'Huns', 2, [22]], [4, 'Britons', 2, [199]], [83, 'Huns', 2, [22]],
    '村民已补织布机，步弓只补箭羽。展示攻击科技与防御科技在相同目标上的阈值拉扯。'],
  ['bohemians-chemistry-crossbow', '波希米亚城堡化学 · 弩手打骑士断点', 3, 'crossed', 'afterA', [24, 'Bohemians', 3, [199, 200]], [38, 'Huns', 3, []], [24, 'Bohemians', 3, [199, 200, 47]], [38, 'Huns', 3, []],
    '弩手已带箭羽与锥子箭，波希米亚在城堡时代即可补化学。控制变量只剩化学是否生效。'],
  ['lithuanians-relic-knight', '立陶宛 2 圣物 · 城堡骑士内战断点', 3, 'crossed', 'afterA', [38, 'Lithuanians', 3, []], [38, 'Persians', 3, []], [38, 'Lithuanians', 3, []], [38, 'Persians', 3, []],
    '立陶宛骑士不补任何铁匠铺科技，仅按 2 圣物结算骑士线加攻。控制变量只剩圣物加攻是否计入。',
    { relicsAfterA: 2 }],
  ['sicilians-bdr-pikeman-knight', '西西里额外伤减免 · 城堡长枪打同科技骑士', 3, 'bdr', 'afterB', [358, 'Britons', 3, 'c'], [38, 'Huns', 3, 'c'], [358, 'Britons', 3, 'c'], [38, 'Sicilians', 3, 'c'],
    '城堡同科技对齐（双方均为 120 HP 骑士），仅切换防守方文明以隔离西西里额外伤害减免；若双方白板无科技则由 5 击变为 7 击。',
    { bonusDetailCivEn: 'Sicilians', bonusDetailHref: '/civ/Sicilians/bonus/2' }],
  ['sicilians-bdr-camel-knight', '西西里额外伤减免 · 城堡骆驼打同科技骑士', 3, 'bdr', 'afterB', [329, 'Berbers', 3, 'c'], [38, 'Huns', 3, 'c'], [329, 'Berbers', 3, 'c'], [38, 'Sicilians', 3, 'c'],
    '城堡同科技对齐（双方均为 120 HP 骑士），仅切换西西里额外伤害减免；若双方白板无科技则由 8 击变为 11 击，1v1 胜者亦由骆驼翻为骑士。',
    { bonusDetailCivEn: 'Sicilians', bonusDetailHref: '/civ/Sicilians/bonus/2' }],
  ['persians-castle-parthian-ca', '波斯城堡提前帕提亚 · 骑射抗不列颠弩手', 3, 'defense', 'afterB', [24, 'Britons', 3, 'c'], [39, 'Persians', 3, 'c', [436]], [24, 'Britons', 3, 'c'], [39, 'Persians', 3, 'c'],
    '城堡满科不列颠弩手攻击 70 HP 波斯骑射手，仅切换防守方帕提亚战术。单箭由 5 降为 3，满命中提升至 24 箭，含 85% 命中率对齐 PK 结果表的期望出手由 17 升至 28 次。'],
  ['ethiopians-royal-heirs-leitis', '埃塞龙脉（护甲类 39）· 重骆抗 2 圣物精锐烈堤司', 4, 'defense', 'afterB', [1236, 'Lithuanians', 4, 'f'], [330, 'Ethiopians', 4, 'f', [574]], [1236, 'Lithuanians', 4, 'f'], [330, 'Ethiopians', 4, 'f'],
    '帝王满科 2 圣物精锐烈堤司攻击满科埃塞重装骆驼兵，仅切换龙脉。烈堤司无视常规近防，但无法穿透护甲类 39 减伤，1v1 胜者翻为重骆；0 圣物时亦由 7 击升至 8 击。',
    { relicsBeforeA: 2, relicsAfterA: 2 }],
  ['ethiopians-royal-heirs-ratha-shotel', '埃塞龙脉（护甲类 39）· 精锐弯刀抗孟加拉精锐战车', 4, 'defense', 'afterB', [1761, 'Bengalis', 4, 'f'], [1018, 'Ethiopians', 4, 'f', [574]], [1761, 'Bengalis', 4, 'f'], [1018, 'Ethiopians', 4, 'f'],
    '帝王满科孟加拉精锐战车（远程）攻击 50 HP 埃塞精锐弯刀勇士，仅切换龙脉。魏鲜卑掠骑兵主箭同样由 10 升至 25 箭；但同名异兵的蜀战车与高丽战车结果不同。'],
  ['varangians-team-knight-longsword', '瓦兰吉队加 +1 对步 · 城堡骑士打长剑士', 3, 'crossed', 'afterA', [38, 'Huns', 3, 'c', [435]], [77, 'Britons', 3, 'c'], [38, 'Varangians', 3, 'c', [435]], [77, 'Britons', 3, 'c'],
    '城堡铁匠铺攻防对齐且不勾血统以隔离瓦兰吉对步兵 +1 团队加成（双方均为 100 HP、12 攻骑士）。若再勾血统，瓦兰吉骑士还会另增至 130 HP 影响互打结果。',
    { bonusDetailCivEn: 'Varangians', bonusDetailHref: '/civ/Varangians/bonus/team' }],
  ['khitans-team-firelancer-hca', '契丹队加 +2 对弓 · 精锐火矛打重骑射', 4, 'crossed', 'afterA', [1903, 'Chinese', 4, 'f'], [474, 'Huns', 4, 'f'], [1903, 'Khitans', 4, 'f'], [474, 'Huns', 4, 'f'],
    '帝王满科精锐火矛兵（中国与契丹近战面板同为 14、攻速相同）攻击 80 HP 匈奴重骑射，隔离契丹对弓兵 +2 团队加成（注：中国火矛移速高 10%、契丹软甲多 1 远防，不影响本项单向击杀）。反例：白板长剑打白板弩手仍为 4 击不跨档，补齐 +2 攻后才由 4 降为 3 击。',
    { bonusDetailCivEn: 'Khitans', bonusDetailHref: '/civ/Khitans/bonus/team' }],
]);

const selectTechSet = (avail: ReturnType<typeof simTechs>, techs: SideSpec['techs'], age: number, civ: string) =>
  techs === 'f' ? allNumeric(avail) : techs === 'c' ? presetUpTo(avail, age, civ) : new Set(techs);

function resolveSideSpec(ctx: SimContext, unitById: Readonly<Record<number, Unit>>, [uid, civ, age, techs, excludeTechs]: SideInput): SideSpec {
  if (!excludeTechs?.length) return { uid, civ, age, ageSet: true, techs };
  const unit = unitById[uid];
  if (!unit) throw new Error(`Unknown combat unit ${uid}`);
  const excluded = new Set(excludeTechs);
  return { uid, civ, age, ageSet: true, techs: [...selectTechSet(simTechs(ctx, unit, civ), techs, age, civ)].filter((id) => !excluded.has(id)).sort((a, b) => a - b) };
}

export function evaluateCombatSide(ctx: SimContext, unitById: Readonly<Record<number, Unit>>, spec: SideSpec, relics = 0) {
  const unit = unitById[spec.uid];
  if (!unit) throw new Error(`Unknown combat unit ${spec.uid}`);
  const avail = simTechs(ctx, unit, spec.civ);
  const sel = selectTechSet(avail, spec.techs, spec.age, spec.civ);
  const stats = simulate(ctx, unit, spec.civ, spec.age, sel, new Set(), undefined, relics);
  return { unit, avail, sel, stats, fighter: fighterFrom(unit, stats) };
}

function snapshot(e: ReturnType<typeof evaluateCombatSide>, spec: SideSpec): BreakpointSideSnapshot {
  const techIds = [...e.sel].sort((a, b) => a - b);
  return {
    spec,
    unit: e.unit,
    hp: e.fighter.hp,
    ma: e.fighter.armor['近战'] ?? 0,
    pa: e.fighter.armor['穿刺'] ?? 0,
    accPercent: Math.round(e.fighter.acc * 100),
    bdr: e.fighter.bonusDamageResistance ?? 0,
    ranged: e.stats.rng > 0,
    techIds,
    selectedTechs: techIds.flatMap((id) => { const t = e.avail.find((x) => x.t.id === id)?.t; return t ? [t] : []; }),
  };
}

function outcome(a: ReturnType<typeof evaluateCombatSide>, d: ReturnType<typeof evaluateCombatSide>, specA: SideSpec, specB: SideSpec): BreakpointOutcome {
  const perHit = damagePerHit(a.fighter, d.fighter);
  const rows = damageByClass(a.fighter, d.fighter);
  return {
    damagePerHit: perHit,
    hitThreshold: hitCount(d.fighter.hp, perHit),
    expectedHits: oneWay(a.fighter, d.fighter).hits,
    expectedDamage: expectedHit(a.fighter, d.fighter),
    rows,
    bdr: evaluateBonusDamageReduction(rows),
    attackIsMeleeSureHit: a.stats.rng <= 0,
    attacker: snapshot(a, specA),
    defender: snapshot(d, specB),
  };
}

export function buildDuelHref(a: SideSpec, b: SideSpec, mode: '1' | 'n' | 'r', relicsA = 0, relicsB = 0): string {
  const params = new URLSearchParams({ a: fmtSide(a), b: fmtSide(b), m: mode, ...(mode === 'n' ? { na: '5', nb: '5' } : mode === 'r' ? { bud: '1000' } : {}) });
  if (relicsA > 0) params.set('ra', String(relicsA));
  if (relicsB > 0) params.set('rb', String(relicsB));
  return `/duel?${params}`;
}

export const buildUnitSimHref = (spec: SideSpec, techIds: Iterable<number>, relics = 0): string =>
  `${unitPath(spec.uid, spec.civ, spec.age, techIds).replace(/\/$/, '')}?tab=sim${relics > 0 ? `&relics=${relics}` : ''}`;

export function computeCombatBreakpoints(input: CombatBreakpointsInput): readonly BreakpointCard[] {
  return BREAKPOINT_SPECS.map(([id, title, era, kind, simSide, bA, bB, aA, aB, changeSummary, extra]) => {
    const beforeASpec = resolveSideSpec(input.ctx, input.unitById, bA);
    const beforeBSpec = resolveSideSpec(input.ctx, input.unitById, bB);
    const afterASpec = resolveSideSpec(input.ctx, input.unitById, aA);
    const afterBSpec = resolveSideSpec(input.ctx, input.unitById, aB);
    const rBA = extra?.relicsBeforeA ?? 0;
    const rBB = extra?.relicsBeforeB ?? 0;
    const rAA = extra?.relicsAfterA ?? 0;
    const rAB = extra?.relicsAfterB ?? 0;
    const before = outcome(evaluateCombatSide(input.ctx, input.unitById, beforeASpec, rBA), evaluateCombatSide(input.ctx, input.unitById, beforeBSpec, rBB), beforeASpec, beforeBSpec);
    const afterA = evaluateCombatSide(input.ctx, input.unitById, afterASpec, rAA);
    const afterB = evaluateCombatSide(input.ctx, input.unitById, afterBSpec, rAB);
    const after = outcome(afterA, afterB, afterASpec, afterBSpec);
    const isA = simSide === 'afterA';
    return {
      id,
      title,
      era,
      kind,
      changeSummary,
      before,
      after,
      crossed: after.hitThreshold < before.hitThreshold,
      meleeSureHit: after.attackIsMeleeSureHit,
      duelBefore1v1Href: buildDuelHref(beforeASpec, beforeBSpec, '1', rBA, rBB),
      duel1v1Href: buildDuelHref(afterASpec, afterBSpec, '1', rAA, rAB),
      duel5v5Href: buildDuelHref(afterASpec, afterBSpec, 'n', rAA, rAB),
      duelBudgetHref: buildDuelHref(afterASpec, afterBSpec, 'r', rAA, rAB),
      simHref: buildUnitSimHref(isA ? afterASpec : afterBSpec, (isA ? afterA : afterB).sel, isA ? rAA : rAB),
      simSide,
      bonusDetailCivEn: extra?.bonusDetailCivEn,
      bonusDetailHref: extra?.bonusDetailHref,
    };
  });
}

export const formatCombatNumber = (value: number): string => (Number.isFinite(value) ? String(Math.round((value + Number.EPSILON) * 100) / 100) : '∞');
