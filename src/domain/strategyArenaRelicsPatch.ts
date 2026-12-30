/** 竞技场圣物专题 URL 增量补丁与文明/时代/规模安全裁剪（issue 2681 自 Route 模块拆出以守 600 行红线）。 */
import type { Core } from '../data';
import type { MapMatchSize, MapPhysicalModel } from './mapModelTypes';
import type { StrategyAge } from './strategyRoute';
import type { Trees } from './types';
import {
  availableCarriersForCiv,
  basePoolForSize,
  defaultCarrierForCiv,
  defaultOwnCount,
  encodeArenaRelicsQuery,
  getRelicAllowedTechIds,
  isRelicUnitUsable,
  parseArenaRelicsQuery,
  parseRelicDurationString,
  type ArenaRelicsState,
  type RELIC_OWN_QUERY_KEYS,
  type RelicCarrierUnitId,
  type RelicEscortSpec,
} from './strategyArenaRelicsRoute';

const parsePosInt = (raw: string, min: number, max: number): number | null => {
  if (!/^\d+$/.test(raw)) return null;
  const n = Number(raw);
  return Number.isSafeInteger(n) && n >= min && n <= max ? n : null;
};

const parseCsvIds = (raw: string): number[] | null => {
  if (raw === 'none') return [];
  const out: number[] = [];
  for (const p of raw.split(',')) {
    const id = parsePosInt(p, 1, 100_000);
    if (id === null) return null;
    out.push(id);
  }
  return [...new Set(out)].sort((a, b) => a - b);
};

const parseEscort = (raw: string): RelicEscortSpec | null => {
  const m = /^(\d+):(\d+)$/.exec(raw);
  if (!m) return null;
  const unitId = parsePosInt(m[1]!, 1, 100_000);
  const qty = parsePosInt(m[2]!, 1, 200);
  return unitId !== null && qty !== null ? { unitId, qty } : null;
};

/** 原子升级/修改时长键：删 min 并写规范 dur（30 省略），保留其他所有参数与并存错误。 */
export function patchArenaRelicsDuration(currentSp: URLSearchParams, rawDurationText: string): URLSearchParams {
  const nextSp = new URLSearchParams(currentSp);
  const parsed = parseRelicDurationString(rawDurationText);
  if (!parsed) return nextSp;
  nextSp.delete('min');
  if (parsed.isDefault30) nextSp.delete('dur');
  else nextSp.set('dur', parsed.canonicalText);
  return nextSp;
}

/** 按键增量更新圣物参数：改其他参数绝不动 min/dur，gtr 与 t=506 原子联动。 */
export function patchArenaRelicsQuery(
  currentSp: URLSearchParams, nextState: ArenaRelicsState, changedKeys: readonly (typeof RELIC_OWN_QUERY_KEYS)[number][],
  size: MapMatchSize, model: MapPhysicalModel | null, civ: string,
): URLSearchParams {
  const nextSp = new URLSearchParams(currentSp);
  const touched = new Set<string>(changedKeys);
  if (touched.has('dur') || touched.has('min')) {
    const parsed = parseRelicDurationString(nextState.durationText);
    nextSp.delete('min');
    if (!parsed || parsed.isDefault30) nextSp.delete('dur');
    else nextSp.set('dur', parsed.canonicalText);
    touched.delete('dur');
    touched.delete('min');
  }
  if (touched.size === 0) return nextSp;
  const enc = encodeArenaRelicsQuery(nextState, size, model, civ);
  if (touched.has('gtr') || touched.has('t')) { touched.add('gtr'); touched.add('t'); }
  for (const k of touched) {
    const val = enc[k];
    if (val === undefined) nextSp.delete(k);
    else nextSp.set(k, val);
  }
  return nextSp;
}

function pruneRelicParamsForCivAndAge(
  nextSp: URLSearchParams, civ: string, age: StrategyAge, core: Core, trees: Trees, normalizeCu: boolean, prevInvalid: ReadonlySet<string>,
): readonly string[] {
  const removed: string[] = [];
  let effCu: RelicCarrierUnitId = defaultCarrierForCiv(civ);
  const cuBlocked = prevInvalid.has('cu');
  if (!cuBlocked) {
    const cuVals = nextSp.getAll('cu');
    if (cuVals.length === 1 && cuVals[0]) {
      const id = parsePosInt(cuVals[0], 1, 9999);
      if (id === 125 || id === 775 || id === 1811) {
        if (availableCarriersForCiv(civ).includes(id)) {
          effCu = id;
          if (normalizeCu && id === defaultCarrierForCiv(civ)) nextSp.delete('cu');
        } else if (normalizeCu) {
          nextSp.delete('cu');
          removed.push('己方载体');
        }
      }
    }
  }
  const canGtr = civ === 'Hindustanis' && age >= 3;
  const techOrGtrBlocked = prevInvalid.has('t') || prevInvalid.has('gtr') || cuBlocked;
  if (!techOrGtrBlocked) {
    const allowed = getRelicAllowedTechIds(core, trees, civ, age, effCu, { includeGtr: true });
    const tVals = nextSp.getAll('t');
    let removedGtrFromT = false;
    if (tVals.length === 1 && tVals[0] && tVals[0] !== 'none') {
      const parsed = parseCsvIds(tVals[0]);
      if (parsed !== null) {
        const has506 = parsed.includes(506);
        const kept = parsed.filter((id) => id !== 506 && allowed.has(id));
        if (has506 && !canGtr) removedGtrFromT = true;
        if (kept.length > 0) nextSp.set('t', kept.join(','));
        else nextSp.delete('t');
        if (parsed.some((id) => id !== 506 && !allowed.has(id))) removed.push('己方科技');
        if (has506 && canGtr) nextSp.set('gtr', '1');
      }
    }
    const gtrVals = nextSp.getAll('gtr');
    if (((gtrVals.length === 1 && gtrVals[0] === '1') || removedGtrFromT) && !canGtr) {
      nextSp.delete('gtr');
      removed.push('大干道');
    }
  }
  if (!prevInvalid.has('e')) {
    const eVals = nextSp.getAll('e');
    if (eVals.length === 1 && eVals[0]) {
      const esc = parseEscort(eVals[0]);
      if (esc && !isRelicUnitUsable(core, trees, civ, esc.unitId, age)) { nextSp.delete('e'); removed.push('己方护送'); }
    }
  }
  return removed;
}

function getPrevInvalidRelicParams(
  currentSp: URLSearchParams, prevCiv: string, prevAge: StrategyAge, core: Core, trees: Trees,
): ReadonlySet<string> {
  const prevParsed = parseArenaRelicsQuery(currentSp, '1v1', null, prevCiv, { core, trees, age: prevAge });
  return new Set(prevParsed.invalidFields.map((f) => f.param));
}

export function patchArenaRelicsCarrier(
  currentSp: URLSearchParams, nextCu: RelicCarrierUnitId, size: MapMatchSize, model: MapPhysicalModel | null,
  civ: string, age: StrategyAge, core: Core, trees: Trees,
): { readonly nextSp: URLSearchParams; readonly removedLabels: readonly string[]; readonly changed: boolean } {
  const prevInvalid = getPrevInvalidRelicParams(currentSp, civ, age, core, trees);
  const prevParsed = parseArenaRelicsQuery(currentSp, size, model, civ, { core, trees, age });
  if (nextCu === prevParsed.state.cu && !prevInvalid.has('cu')) {
    return { nextSp: new URLSearchParams(currentSp), removedLabels: [], changed: false };
  }
  const nextSp = new URLSearchParams(currentSp);
  if (nextCu === defaultCarrierForCiv(civ)) nextSp.delete('cu');
  else nextSp.set('cu', String(nextCu));

  const removedLabels: string[] = [];
  if (!prevInvalid.has('t') && !prevInvalid.has('gtr')) {
    const allowed = getRelicAllowedTechIds(core, trees, civ, age, nextCu, { includeGtr: false });
    const kept = new Set(prevParsed.state.t.filter((id) => allowed.has(id)));
    let changedPre = true;
    while (changedPre) {
      changedPre = false;
      for (const tid of [...kept]) {
        const pre = core.techById[tid]?.pre;
        if (pre !== null && pre !== undefined && (core.techById[pre]?.age ?? 0) >= 2 && allowed.has(pre) && !kept.has(pre)) {
          kept.delete(tid);
          changedPre = true;
        }
      }
    }
    const nextT = [...kept].sort((a, b) => a - b);
    if (nextT.length < prevParsed.state.t.length) removedLabels.push('己方科技');
    if (nextT.length > 0) nextSp.set('t', nextT.join(','));
    else nextSp.delete('t');
    if (civ === 'Hindustanis' && age >= 3 && prevParsed.state.gtr) nextSp.set('gtr', '1');
  }
  return { nextSp, removedLabels, changed: true };
}

export function patchArenaRelicsCiv(
  currentSp: URLSearchParams, nextCiv: string, age: StrategyAge, core: Core, trees: Trees, prevCiv?: string,
): { readonly nextSp: URLSearchParams; readonly removedLabels: readonly string[] } {
  const effPrevCiv = prevCiv ?? currentSp.get('civ') ?? nextCiv;
  const prevInvalid = getPrevInvalidRelicParams(currentSp, effPrevCiv, age, core, trees);
  const nextSp = new URLSearchParams(currentSp);
  nextSp.set('civ', nextCiv);
  return { nextSp, removedLabels: pruneRelicParamsForCivAndAge(nextSp, nextCiv, age, core, trees, true, prevInvalid) };
}

export function patchArenaRelicsAge(
  currentSp: URLSearchParams, nextAge: StrategyAge, civ: string, core: Core, trees: Trees, prevAge?: StrategyAge,
): { readonly nextSp: URLSearchParams; readonly removedLabels: readonly string[] } {
  const effPrevAge: StrategyAge = prevAge ?? (currentSp.get('age') === '4' ? 4 : 3);
  const prevInvalid = getPrevInvalidRelicParams(currentSp, civ, effPrevAge, core, trees);
  const nextSp = new URLSearchParams(currentSp);
  if (nextAge === 3) nextSp.delete('age');
  else nextSp.set('age', String(nextAge));
  return { nextSp, removedLabels: pruneRelicParamsForCivAndAge(nextSp, civ, nextAge, core, trees, false, prevInvalid) };
}

export function patchArenaRelicsSize(
  currentSp: URLSearchParams, nextSize: MapMatchSize, nextModel: MapPhysicalModel | null,
  prevSize: MapMatchSize, prevModel: MapPhysicalModel | null,
): { readonly nextSp: URLSearchParams; readonly removedLabels: readonly string[] } {
  const nextSp = new URLSearchParams(currentSp);
  const removed: string[] = [];
  if (nextSize === '1v1') nextSp.delete('size');
  else nextSp.set('size', nextSize);

  if (nextSize !== '1v1') {
    const mVals = nextSp.getAll('metric');
    if (mVals.length === 1 && mVals[0] === 'straight') { nextSp.delete('metric'); removed.push('直线下界口径'); }
  }
  const prevPool = basePoolForSize(prevSize, prevModel);
  const nextPool = basePoolForSize(nextSize, nextModel);
  const ownVals = nextSp.getAll('own');
  if (ownVals.length === 1 && ownVals[0] && /^\d+$/.test(ownVals[0])) {
    const n = Number(ownVals[0]);
    if (Number.isSafeInteger(n) && n >= 0 && n <= prevPool) {
      if (n > nextPool) { nextSp.delete('own'); removed.push('墙外分配'); }
      else if (n === defaultOwnCount(nextSize, nextPool)) nextSp.delete('own');
    }
  }
  return { nextSp, removedLabels: removed };
}
