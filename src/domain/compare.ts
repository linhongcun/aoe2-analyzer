import { civs } from '../data';
import type { EvalAge, GoldState } from './civEvaluationTypes';

const DEFAULT_PAIR = { a: 'Franks', b: 'Britons' } as const;
const DEFAULT_AGE: EvalAge = 4;
const DEFAULT_GOLD: GoldState = 'full';
const VALID_AGES: ReadonlySet<string> = new Set(['2', '3', '4']);
const VALID_GOLDS: ReadonlySet<string> = new Set(['full', 'none']);

const CIVILIZATIONS = civs.map((civilization) => civilization.en);
const civilizationNames = new Set(CIVILIZATIONS);
if (!civilizationNames.has(DEFAULT_PAIR.a) || !civilizationNames.has(DEFAULT_PAIR.b)) {
  throw new Error('文明对比的默认文明不在固定资料中。');
}

export interface CompareQuery {
  a: string;
  b: string;
  /** Issue 1564: 评估时代（2=封建 / 3=城堡 / 4=帝王默认省略）。 */
  age: EvalAge;
  /** Issue 1564: 黄金供给（full=黄金充足默认省略 / none=后期缺金无贸易线）。 */
  gold: GoldState;
  search: string;
  needsReplace: boolean;
  /** 参数完全没写：按对侧自动补一个不同的文明（issue 772） */
  missingA: boolean;
  missingB: boolean;
  /** 写了 a/b 但结构或文明名非法：保留既有宽松回退，整组回到默认对（issue 124/141 同口径） */
  invalid: boolean;
  /** 写了 age/gold 但结构或取值非法：仅回退评估参数默认值，保留有效 a/b（Issue 1564） */
  invalidEval: boolean;
  /** 本次自动补了缺失的一侧，界面据此显示 muted note */
  autoPicked: boolean;
}

/** 缺一侧时选目录里第一个不同的文明，而不是固定默认值，避免静默变成自比（issue 772）。 */
const firstOther = (civilization: string) => CIVILIZATIONS.find((en) => en !== civilization)!;

/** A valid single side seeds the pair; malformed supplied values still reset the whole pair. */
export function resolveCompareQuery(input: string | URLSearchParams): CompareQuery {
  const original = typeof input === 'string' ? input : '?' + input.toString();
  const params = new URLSearchParams(input);
  const valuesA = params.getAll('a'),
    valuesB = params.getAll('b');
  const invalid =
    valuesA.length > 1 ||
    valuesB.length > 1 ||
    (valuesA.length > 0 && !civilizationNames.has(valuesA[0]!)) ||
    (valuesB.length > 0 && !civilizationNames.has(valuesB[0]!));
  let a: string, b: string;
  if (invalid) {
    a = DEFAULT_PAIR.a;
    b = DEFAULT_PAIR.b;
  } else {
    a = valuesA[0] ?? DEFAULT_PAIR.a;
    b = valuesB[0] ?? DEFAULT_PAIR.b;
  }
  const missingA = !invalid && valuesA.length === 0,
    missingB = !invalid && valuesB.length === 0;
  let autoPicked = false;
  if (!invalid && missingA !== missingB) {
    // 只有一侧有效：另一侧取第一个不同的文明，保留有效一侧（issue 521 单边深链）。
    if (missingB) b = firstOther(a);
    else a = firstOther(b);
    autoPicked = true;
  }

  const valuesAge = params.getAll('age');
  const valuesGold = params.getAll('gold');
  const invalidAge = valuesAge.length > 1 || (valuesAge.length === 1 && !VALID_AGES.has(valuesAge[0]!));
  const invalidGold = valuesGold.length > 1 || (valuesGold.length === 1 && !VALID_GOLDS.has(valuesGold[0]!));
  const invalidEval = invalidAge || invalidGold;
  const age: EvalAge = invalidAge || valuesAge.length === 0 ? DEFAULT_AGE : (Number(valuesAge[0]) as EvalAge);
  const gold: GoldState = invalidGold || valuesGold.length === 0 ? DEFAULT_GOLD : (valuesGold[0] as GoldState);

  params.set('a', a);
  params.set('b', b);
  if (age === DEFAULT_AGE) params.delete('age');
  else params.set('age', String(age));
  if (gold === DEFAULT_GOLD) params.delete('gold');
  else params.set('gold', gold);
  // Preserves unknown parameters (including Issue 1565 reserved `theater` slot) unchanged.
  const search = '?' + params.toString();
  return { a, b, age, gold, search, needsReplace: original !== search, missingA, missingB, invalid, invalidEval, autoPicked };
}

/** A null result means no selection history should be added; normalization remains a replace. */
export function selectCompareCivilization(input: string | URLSearchParams, side: 'a' | 'b', civilization: string): string | null {
  if (!civilizationNames.has(civilization)) return null;
  const resolved = resolveCompareQuery(input);
  if (resolved[side] === civilization) return null;
  const params = new URLSearchParams(resolved.search);
  params.set(side, civilization);
  return '?' + params.toString();
}

/** 互换对比双文明并完整保留其余查询参数（含 age/gold 与预留 theater）；双侧相同时返回 null（Issue 1285 / Issue 1564）。 */
export function swapCompareCivilizations(input: string | URLSearchParams): string | null {
  const resolved = resolveCompareQuery(input);
  if (resolved.a === resolved.b) return null;
  const params = new URLSearchParams(resolved.search);
  params.set('a', resolved.b);
  params.set('b', resolved.a);
  return '?' + params.toString();
}

/** Issue 1564: 更新评估切片参数（age / gold），默认值自动省略，完整保留 a/b 与其他查询参数（含预留 theater）。 */
export function selectCompareEvalSlice(input: string | URLSearchParams, next: Partial<{ age: EvalAge; gold: GoldState }>): string | null {
  const resolved = resolveCompareQuery(input);
  const age = next.age ?? resolved.age;
  const gold = next.gold ?? resolved.gold;
  if (age === resolved.age && gold === resolved.gold && !resolved.invalidEval) return null;
  const params = new URLSearchParams(resolved.search);
  if (age === DEFAULT_AGE) params.delete('age');
  else params.set('age', String(age));
  if (gold === DEFAULT_GOLD) params.delete('gold');
  else params.set('gold', gold);
  return '?' + params.toString();
}
