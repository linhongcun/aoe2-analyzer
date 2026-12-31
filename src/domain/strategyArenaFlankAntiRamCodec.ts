/**
 * 竞技场第 5 专题「边路远程输出与前中期防冲车」私有查询参数编解码与局部补丁（issue 2725）。
 * 零重依赖、零 sim2d 导入；私有键仅 tgt / bld / dtier，未知键与重复/越界键 fail-closed。
 */
import { STRATEGY_COMMON_QUERY_KEYS, type StrategyAge, type StrategyInvalidField } from './strategyRoute';

export type FlankAntiRamTarget = 'ram-castle' | 'ram-imp' | 'elephant';
export type FlankAntiRamBldCount = 1 | 2 | 3;
export type FlankAntiRamDistTier = 'p10' | 'p50' | 'p90';

export interface FlankAntiRamState {
  readonly tgt: FlankAntiRamTarget;
  readonly bld: FlankAntiRamBldCount;
  readonly dtier: FlankAntiRamDistTier;
}

export const FLANK_ANTI_RAM_OWN_QUERY_KEYS = ['tgt', 'bld', 'dtier'] as const;
const KNOWN_KEYS: ReadonlySet<string> = new Set([
  ...STRATEGY_COMMON_QUERY_KEYS,
  ...FLANK_ANTI_RAM_OWN_QUERY_KEYS,
]);

const VALID_TGTS: ReadonlySet<string> = new Set<FlankAntiRamTarget>(['ram-castle', 'ram-imp', 'elephant']);
const VALID_DTIERS: ReadonlySet<string> = new Set<FlankAntiRamDistTier>(['p10', 'p50', 'p90']);

export function normalizeFlankAntiRamAge(age: StrategyAge): 3 | 4 {
  return age === 4 ? 4 : 3;
}

export function defaultTargetForAge(age: 3 | 4): FlankAntiRamTarget {
  return age === 4 ? 'ram-imp' : 'ram-castle';
}

export function createDefaultFlankAntiRamState(age: 3 | 4 = 3): FlankAntiRamState {
  return {
    tgt: defaultTargetForAge(age),
    bld: 1,
    dtier: 'p50',
  };
}

export function parseFlankAntiRamQuery(
  sp: URLSearchParams,
  age: 3 | 4,
): {
  readonly state: FlankAntiRamState;
  readonly invalidFields: readonly StrategyInvalidField[];
  readonly droppedNotices: readonly string[];
} {
  const def = createDefaultFlankAntiRamState(age);
  const invalidFields: StrategyInvalidField[] = [];
  let tgt: FlankAntiRamTarget = def.tgt;
  let bld: FlankAntiRamBldCount = def.bld;
  let dtier: FlankAntiRamDistTier = def.dtier;

  const tgtVals = sp.getAll('tgt');
  if (tgtVals.length > 1) {
    invalidFields.push({ param: 'tgt', fieldId: 'far-tgt', label: '攻城目标', reason: '请重新选择。' });
  } else if (tgtVals.length === 1) {
    const raw = tgtVals[0] ?? '';
    if (VALID_TGTS.has(raw)) tgt = raw as FlankAntiRamTarget;
    else invalidFields.push({ param: 'tgt', fieldId: 'far-tgt', label: '攻城目标', reason: '请重新选择。' });
  }

  const bldVals = sp.getAll('bld');
  if (bldVals.length > 1) {
    invalidFields.push({ param: 'bld', fieldId: 'far-bld', label: '出兵建筑座数', reason: '请重新选择。' });
  } else if (bldVals.length === 1) {
    const raw = bldVals[0] ?? '';
    if (raw === '1' || raw === '2' || raw === '3') bld = Number(raw) as FlankAntiRamBldCount;
    else invalidFields.push({ param: 'bld', fieldId: 'far-bld', label: '出兵建筑座数', reason: '请重新选择。' });
  }

  const tierVals = sp.getAll('dtier');
  if (tierVals.length > 1) {
    invalidFields.push({ param: 'dtier', fieldId: 'far-dtier', label: '行军距离', reason: '请重新选择。' });
  } else if (tierVals.length === 1) {
    const raw = tierVals[0] ?? '';
    if (VALID_DTIERS.has(raw)) dtier = raw as FlankAntiRamDistTier;
    else invalidFields.push({ param: 'dtier', fieldId: 'far-dtier', label: '行军距离', reason: '请重新选择。' });
  }

  const seenUnknown = new Set<string>();
  for (const [k] of sp.entries()) {
    if (KNOWN_KEYS.has(k) || seenUnknown.has(k)) continue;
    seenUnknown.add(k);
    invalidFields.push({ param: k, label: '链接参数', reason: '此专题不支持这项条件。' });
  }

  return {
    state: { tgt, bld, dtier },
    invalidFields,
    droppedNotices: [],
  };
}

export function encodeFlankAntiRamQuery(
  state: FlankAntiRamState,
  age: 3 | 4,
): Readonly<Record<string, string | undefined>> {
  return {
    tgt: state.tgt === defaultTargetForAge(age) ? undefined : state.tgt,
    bld: state.bld === 1 ? undefined : String(state.bld),
    dtier: state.dtier === 'p50' ? undefined : state.dtier,
  };
}

/** 切换时代时：未偏离原时代默认目标则随新朝默认（省略 tgt）；手选冲象或显式非默认目标按需保留。 */
export function patchFlankAntiRamAge(
  currentSp: URLSearchParams,
  nextAge: 3 | 4,
): { readonly nextSp: URLSearchParams; readonly removedLabels: readonly string[] } {
  const nextSp = new URLSearchParams(currentSp);
  const tgtVals = nextSp.getAll('tgt');
  if (tgtVals.length === 1) {
    const raw = tgtVals[0] ?? '';
    if (raw === defaultTargetForAge(nextAge)) {
      nextSp.delete('tgt');
    }
  }
  return { nextSp, removedLabels: [] };
}

/** 局部增量补丁：仅改指定私有键，完整保留其余未修复坏参与 ?opp=。 */
export function patchFlankAntiRamQuery(
  currentSp: URLSearchParams,
  patch: Readonly<Record<string, string | undefined>>,
): URLSearchParams {
  const nextSp = new URLSearchParams(currentSp);
  for (const [k, v] of Object.entries(patch)) {
    nextSp.delete(k);
    if (v !== undefined && v !== '') nextSp.set(k, v);
  }
  return nextSp;
}
