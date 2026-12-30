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

export interface RelicCivProjectionResult {
  readonly state: ArenaRelicsState;
  readonly cuExplicitNext: boolean;
  readonly removedLabels: readonly string[];
}

export interface RelicProjectionGuards {
  readonly cuBlocked?: boolean;
  readonly techOrGtrBlocked?: boolean;
  readonly escortBlocked?: boolean;
}

/**
 * 圣物换文明/换时代唯一共享纯投影函数（issue 2681 R1 P1-1）：
 * 精确区分省略载体（切文明恢复目标默认载体）与显式载体（目标支持则保留，否则回默认并归一化），
 * 保留目标载体合法共用科技，确保 56 国比较行与点击代入解析 100% 零偏差。
 */
export function projectRelicsForCivChange(
  prev: ArenaRelicsState,
  cuExplicit: boolean,
  prevCiv: string,
  nextCiv: string,
  nextAge: StrategyAge,
  core: Core,
  trees: Trees,
  guards?: RelicProjectionGuards,
): RelicCivProjectionResult {
  const removed: string[] = [];
  const defaultNextCu = defaultCarrierForCiv(nextCiv);
  const availCarriers = availableCarriersForCiv(nextCiv);

  let cu: RelicCarrierUnitId = prev.cu;
  let cuExplicitNext = cuExplicit;
  if (!guards?.cuBlocked) {
    if (!cuExplicit) {
      cu = defaultNextCu;
      cuExplicitNext = false;
    } else if (availCarriers.includes(prev.cu)) {
      cu = prev.cu;
      cuExplicitNext = prev.cu !== defaultNextCu;
    } else {
      cu = defaultNextCu;
      cuExplicitNext = false;
      removed.push('己方载体');
    }
  }

  let keptNoGtr = prev.t.filter((id) => id !== 506);
  const hadGtr = prev.gtr || prev.t.includes(506);
  const canGtr = nextCiv === 'Hindustanis' && nextAge >= 3;
  let gtr = prev.gtr;
  if (!guards?.techOrGtrBlocked && !guards?.cuBlocked) {
    const allowed = getRelicAllowedTechIds(core, trees, nextCiv, nextAge, cu, { includeGtr: true });
    const prevNoGtr = keptNoGtr;
    keptNoGtr = prevNoGtr.filter((id) => allowed.has(id));
    if (keptNoGtr.length !== prevNoGtr.length) removed.push('己方科技');
    gtr = canGtr ? hadGtr : false;
    if (hadGtr && !gtr) removed.push('大干道');
  } else if (prevCiv !== nextCiv && !guards?.techOrGtrBlocked) {
    gtr = canGtr ? hadGtr : false;
  }

  let e: RelicEscortSpec | null = prev.e;
  if (!guards?.escortBlocked && e && !isRelicUnitUsable(core, trees, nextCiv, e.unitId, nextAge)) {
    e = null;
    removed.push('己方护送');
  }

  return {
    state: { ...prev, cu, t: keptNoGtr, e, gtr },
    cuExplicitNext,
    removedLabels: removed,
  };
}

/** 原子切换文明或时代时清理失效的载体、科技、护送与大干道（与比较表投影共用）。 */
export function sanitizeArenaRelicsForCivOrAge(
  prev: ArenaRelicsState, prevCiv: string, nextCiv: string, nextAge: StrategyAge, core: Core, trees: Trees, cuExplicit?: boolean,
): { readonly state: ArenaRelicsState; readonly removedLabels: readonly string[] } {
  const effExplicit = cuExplicit ?? prevCiv === nextCiv;
  const res = projectRelicsForCivChange(prev, effExplicit, prevCiv, nextCiv, nextAge, core, trees);
  return { state: res.state, removedLabels: res.removedLabels };
}

/** 供 56 国比较表与点击代入共享的合法投影函数（保持表行 == 点入后 Hero）。 */
export function projectRelicsStateForCiv(
  state: ArenaRelicsState, prevCiv: string, targetCiv: string, age: StrategyAge, core: Core, trees: Trees, cuExplicit = false,
): ArenaRelicsState {
  if (targetCiv === prevCiv) return state;
  return projectRelicsForCivChange(state, cuExplicit, prevCiv, targetCiv, age, core, trees).state;
}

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

function applyProjectionToSp(
  currentSp: URLSearchParams,
  prevCiv: string,
  prevAge: StrategyAge,
  nextCiv: string,
  nextAge: StrategyAge,
  core: Core,
  trees: Trees,
  cuExplicit: boolean,
): { readonly nextSp: URLSearchParams; readonly removedLabels: readonly string[] } {
  const prevParsed = parseArenaRelicsQuery(currentSp, '1v1', null, prevCiv, { core, trees, age: prevAge });
  const prevInvalid = new Set(prevParsed.invalidFields.map((f) => f.param));
  const cuBlocked = prevInvalid.has('cu');
  const techOrGtrBlocked = prevInvalid.has('t') || prevInvalid.has('gtr') || cuBlocked;
  const escortBlocked = prevInvalid.has('e');

  const proj = projectRelicsForCivChange(
    prevParsed.state,
    cuExplicit,
    prevCiv,
    nextCiv,
    nextAge,
    core,
    trees,
    { cuBlocked, techOrGtrBlocked, escortBlocked },
  );

  const nextSp = new URLSearchParams(currentSp);
  if (prevCiv !== nextCiv) nextSp.set('civ', nextCiv);
  if (prevAge !== nextAge) {
    if (nextAge === 3) nextSp.delete('age');
    else nextSp.set('age', String(nextAge));
  }
  if (!cuBlocked) {
    if (proj.cuExplicitNext) nextSp.set('cu', String(proj.state.cu));
    else nextSp.delete('cu');
  }
  if (!techOrGtrBlocked) {
    const nextT = [...new Set(proj.state.t)].filter((id) => id !== 506).sort((a, b) => a - b);
    if (nextT.length > 0) nextSp.set('t', nextT.join(','));
    else nextSp.delete('t');
    if (proj.state.gtr && nextCiv === 'Hindustanis' && nextAge >= 3) nextSp.set('gtr', '1');
    else nextSp.delete('gtr');
  }
  if (!escortBlocked) {
    if (proj.state.e) nextSp.set('e', `${proj.state.e.unitId}:${proj.state.e.qty}`);
    else nextSp.delete('e');
  }
  return { nextSp, removedLabels: proj.removedLabels };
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
  const defaultCu: RelicCarrierUnitId = civ === 'Spanish' ? 775 : civ === 'Armenians' ? 1811 : 125;
  const nextSp = new URLSearchParams(currentSp);
  if (nextCu === defaultCu) nextSp.delete('cu');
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
  const cuExplicit = currentSp.getAll('cu').length === 1 && !prevInvalid.has('cu');
  return applyProjectionToSp(currentSp, effPrevCiv, age, nextCiv, age, core, trees, cuExplicit);
}

export function patchArenaRelicsAge(
  currentSp: URLSearchParams, nextAge: StrategyAge, civ: string, core: Core, trees: Trees, prevAge?: StrategyAge,
): { readonly nextSp: URLSearchParams; readonly removedLabels: readonly string[] } {
  const effPrevAge: StrategyAge = prevAge ?? (currentSp.get('age') === '4' ? 4 : 3);
  const prevInvalid = getPrevInvalidRelicParams(currentSp, civ, effPrevAge, core, trees);
  const cuExplicit = currentSp.getAll('cu').length === 1 && !prevInvalid.has('cu');
  return applyProjectionToSp(currentSp, civ, effPrevAge, civ, nextAge, core, trees, cuExplicit);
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
