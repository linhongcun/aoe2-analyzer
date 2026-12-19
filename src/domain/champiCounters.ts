/** Finite current-age contact comparisons, without a global ranking. */
import type { Core } from '../data';
import { duel, fighterFrom, type DuelResult } from './duel';
import { fmtSide, type SideSpec } from './duelState';
import { makeSimContext, presetUpTo, simTechs, simulate, type SimContext } from './simulator';
import type { SimStats, Trees, Unit } from './types';
import { unitAvailable } from './unitAvailability';

export interface ChampiContext {
  core: Core;
  trees: Trees;
}
export interface ChampiSide {
  unit: Unit;
  civ: string;
  age: number;
  stats: SimStats;
  techIds: number[];
  spec: SideSpec;
}
export type ChampiCandidate =
  | { state: 'ok'; unitId: number; civ: string; a: ChampiSide; b: ChampiSide; result: DuelResult; candidateOutcome: 'win' | 'draw' | 'loss'; pkPath: string }
  | { state: 'unavailable' | 'unverified'; unitId: number; civ: string; reason: string };

const FORMS = [
  { id: 2550, age: 1, from: null },
  { id: 2588, age: 2, from: 2550 },
  { id: 2552, age: 3, from: 2588 },
  { id: 2554, age: 4, from: 2552 },
] as const;
const UNVERIFIED = '当前资料尚未核对，暂不生成蔷琵时代对照。';
const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);
const isStrings = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === 'string' && x.length > 0);
const isTupleList = (v: unknown): v is [string, number][] =>
  Array.isArray(v) && v.every((x) => Array.isArray(x) && x.length === 2 && typeof x[0] === 'string' && x[0].length > 0 && Number.isFinite(x[1]));
const isAge = (age: unknown): age is number => typeof age === 'number' && [1, 2, 3, 4].includes(age);
const nonEmptyStr = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0;

export const isChampiUnit = (id: number): boolean => FORMS.some((f) => f.id === id);

const validTree = (ctx: ChampiContext, civ: string) =>
  Array.isArray(ctx.trees.t[civ]) &&
  ctx.trees.t[civ]!.every(
    (b) =>
      Array.isArray(b) &&
      b.length === 4 &&
      Number.isInteger(b[0]) &&
      Number.isInteger(b[1]) &&
      b[1] >= 0 &&
      b[1] <= 7 &&
      Number.isInteger(b[2]) &&
      b[2] > 0 &&
      Array.isArray(b[3]) &&
      b[3].every(
        (c) =>
          Array.isArray(c) &&
          c.length === 6 &&
          Number.isInteger(c[0]) &&
          c[0] >= 0 &&
          Number.isInteger(c[1]) &&
          c[1] >= 0 &&
          ['u', 't', 'b'].includes(c[2]) &&
          Number.isInteger(c[3]) &&
          (c[4] === 0 || c[4] === 1) &&
          (c[5] === null || Number.isInteger(c[5])),
      ),
  );

function sourceReason(ctx: ChampiContext, civs: string[], build: unknown): string | null {
  if (
    build !== 188329 ||
    !isObj(ctx?.core) ||
    !isObj(ctx.core.unitById) ||
    !isObj(ctx.core.techById) ||
    !Array.isArray(ctx.core.techs) ||
    !isObj(ctx?.trees) ||
    !isObj(ctx.trees.t)
  ) {
    return UNVERIFIED;
  }
  if (civs.some((civ) => typeof civ !== 'string' || !civ || !validTree(ctx, civ))) return '双方文明或科技树关键资料缺失，暂不能计算。';
  if (
    !ctx.core.techs.every(
      (t) =>
        isObj(t) &&
        Number.isInteger(t.id) &&
        t.id > 0 &&
        ctx.core.techById[t.id]?.id === t.id &&
        ctx.core.techById[t.id]?.en === t.en &&
        typeof t.en === 'string' &&
        t.en.length > 0 &&
        typeof t.type === 'string' &&
        Number.isInteger(t.b) &&
        t.b > 0 &&
        isStrings(t.civs) &&
        isAge(t.age),
    )
  ) {
    return '科技身份、时代或文明资料缺失，暂不能计算。';
  }
  const badForm = FORMS.some((f) => {
    const u = ctx.core.unitById[f.id];
    return (
      !u ||
      u.id !== f.id ||
      u.age !== f.age ||
      u.from_ !== f.from ||
      u.b !== 12 ||
      u.type !== 'RegionalUnit' ||
      !nonEmptyStr(u.en) ||
      !nonEmptyStr(u.zh) ||
      !isStrings(u.civs)
    );
  });
  return badForm ? UNVERIFIED : null;
}

const validStats = (s: SimStats | Unit) =>
  (['hp', 'atk', 'ma', 'pa', 'rng', 'spd', 'rof', 'acc'] as const).every((k) => typeof s[k] === 'number' && Number.isFinite(s[k]) && s[k] >= 0) &&
  s.hp > 0 &&
  s.spd > 0 &&
  s.rof > 0 &&
  s.acc <= 100;

type SideResult = { state: 'ok'; side: ChampiSide } | { state: 'unavailable' | 'unverified'; reason: string };
function sideFor(ctx: ChampiContext, sim: SimContext, civ: string, id: number, age: number): SideResult {
  const unit = ctx.core.unitById[id];
  if (
    !unit ||
    unit.id !== id ||
    !isAge(unit.age) ||
    !isStrings(unit.civs) ||
    !nonEmptyStr(unit.en) ||
    !nonEmptyStr(unit.zh) ||
    !Number.isInteger(unit.b) ||
    unit.b <= 0 ||
    !isTupleList(unit.atks) ||
    !unit.atks.some(([n]) => n === '近战' || n === '穿刺') ||
    !isTupleList(unit.armc) ||
    !Array.isArray(unit.cls) ||
    !unit.cls.every((n) => Number.isInteger(n) && n >= 0) ||
    !validStats(unit)
  ) {
    return { state: 'unverified', reason: '单位关键属性或类别资料缺失，暂不能计算。' };
  }
  if (!unitAvailable(ctx, civ, id, age)) return { state: 'unavailable', reason: '此文明在本时代不能训练该单位。' };
  const sel = presetUpTo(simTechs(sim, unit, civ), age, civ);
  const stats = simulate(sim, unit, civ, age, sel, new Set());
  if (!validStats(stats) || !isObj(stats.bonus) || !Object.values(stats.bonus).every(Number.isFinite)) {
    return { state: 'unverified', reason: '当前模拟属性不可核对，暂不能计算。' };
  }
  return { state: 'ok', side: { unit, civ, age, stats, techIds: [...sel].sort((a, b) => a - b), spec: { uid: id, civ, age, techs: 'c' } } };
}

function compare(
  ctx: ChampiContext,
  sim: SimContext,
  champiCiv: string,
  candidateCiv: string,
  champiId: number,
  unitId: number,
  age: number,
  candidateSide: 'a' | 'b',
): ChampiCandidate {
  const candidate = sideFor(ctx, sim, candidateCiv, unitId, age);
  if (candidate.state !== 'ok') return { ...candidate, unitId, civ: candidateCiv };
  const champi = sideFor(ctx, sim, champiCiv, champiId, age);
  if (champi.state !== 'ok') return { ...champi, unitId, civ: candidateCiv };
  const [a, b] = candidateSide === 'a' ? [candidate.side, champi.side] : [champi.side, candidate.side];
  const result = duel(fighterFrom(a.unit, a.stats), fighterFrom(b.unit, b.stats));
  const okWay = (w: DuelResult['ab']) =>
    Number.isInteger(w.hits) &&
    w.hits > 0 &&
    typeof w.time === 'number' &&
    Number.isFinite(w.time) &&
    w.time >= 0 &&
    [w.dmg, w.expDmg, w.dps].every((n) => typeof n === 'number' && Number.isFinite(n) && n > 0);
  if (![result.duration, result.remaining].every((n) => Number.isFinite(n) && n >= 0) || !okWay(result.ab) || !okWay(result.ba)) {
    return { state: 'unverified', unitId, civ: candidateCiv, reason: '预计攻击次数或用时不可计算。' };
  }
  return {
    state: 'ok',
    unitId,
    civ: candidateCiv,
    a,
    b,
    result,
    candidateOutcome: result.winner === 'draw' ? 'draw' : result.winner === candidateSide ? 'win' : 'loss',
    pkPath: '/duel?' + new URLSearchParams({ a: fmtSide(a.spec), b: fmtSide(b.spec), m: '1' }),
  };
}

export function champiPresets(ctx: ChampiContext, build: unknown): { key: 'feudal' | 'castle'; age: 2 | 3; result: ChampiCandidate }[] {
  const reason = sourceReason(ctx, ['Muisca', 'Franks'], build);
  const sim = reason ? null : makeSimContext(ctx.core.techs, ctx.trees);
  return (
    [
      ['feudal', 2, 2588, 4],
      ['castle', 3, 2552, 77],
    ] as const
  ).map(([key, age, champiId, unitId]) => ({
    key,
    age,
    result: sim ? compare(ctx, sim, 'Muisca', 'Franks', champiId, unitId, age, 'b') : { state: 'unverified', unitId, civ: 'Franks', reason: reason! },
  }));
}
