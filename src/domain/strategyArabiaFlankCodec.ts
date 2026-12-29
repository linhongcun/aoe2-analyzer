/**
 * 阿拉伯边路步弓专题私有查询编解码与增量补丁（issue 2673）。
 * 严禁导入 React、features、sim2d 或 mapModels JSON。
 */
import type { Core } from '../data';
import { quoteSimTechPrice } from './simResearchCost';
import { rejectUnknownQueryParams, techUsableInAge } from './strategyMatrixHelpers';
import type { StrategyAge, StrategyInvalidField } from './strategyRoute';
import type { Trees } from './types';

export type FlankDistanceTier = 'p10' | 'p50' | 'p90';
export type FlankAge = 2 | 3;

export const ARABIA_FLANK_OWN_QUERY_KEYS = ['ranges', 'tc', 'dtier', 'ctech', 'etech', 'stc'] as const;
const OWN_KEY_SET: ReadonlySet<string> = new Set(ARABIA_FLANK_OWN_QUERY_KEYS);

export const FLANK_COMBAT_TECHS_BY_AGE: Readonly<Record<FlankAge, readonly number[]>> = {
  2: [199, 211],
  3: [199, 211, 200, 212, 93, 437],
};
export const FLANK_ECO_TECHS_BY_AGE: Readonly<Record<FlankAge, readonly number[]>> = {
  2: [202, 14, 55, 213],
  3: [202, 203, 14, 55, 213],
};

const COMBAT_PREREQ: Readonly<Record<number, number>> = { 200: 199, 212: 211 };
const ECO_PREREQ: Readonly<Record<number, number>> = { 203: 202 };
const COMBAT_DEPENDENTS: Readonly<Record<number, readonly number[]>> = { 199: [200], 211: [212] };
const ECO_DEPENDENTS: Readonly<Record<number, readonly number[]>> = { 202: [203] };

export interface ArabiaFlankState {
  readonly ranges: 1 | 2;
  readonly tc: boolean;
  readonly dtier: FlankDistanceTier;
  readonly ctech: readonly number[];
  readonly etech: readonly number[];
  readonly stc: number;
}

export function normalizeFlankAge(age: StrategyAge): FlankAge {
  return age === 3 ? 3 : 2;
}

const sortNums = (ids: Iterable<number>): number[] => [...new Set(ids)].sort((a, b) => a - b);

const sameNums = (a: readonly number[], b: readonly number[]): boolean =>
  a.length === b.length && a.every((v, i) => v === b[i]);

export function availableFlankCombatTechs(core: Core, trees: Trees, civ: string, age: StrategyAge): number[] {
  const fAge = normalizeFlankAge(age);
  return FLANK_COMBAT_TECHS_BY_AGE[fAge].filter((id) => techUsableInAge(core, trees, civ, id, fAge));
}

export function availableFlankEcoTechs(core: Core, trees: Trees, civ: string, age: StrategyAge): number[] {
  const fAge = normalizeFlankAge(age);
  return FLANK_ECO_TECHS_BY_AGE[fAge].filter((id) => techUsableInAge(core, trees, civ, id, fAge));
}

function freeTechsFromPool(pool: readonly number[], core: Core, civ: string, age: StrategyAge): number[] {
  const fAge = normalizeFlankAge(age);
  return pool.filter((id) => {
    const t = core.techById[id];
    return t ? quoteSimTechPrice(t, civ, fAge).free : false;
  });
}

export function freeFlankCombatTechs(core: Core, trees: Trees, civ: string, age: StrategyAge): number[] {
  return freeTechsFromPool(availableFlankCombatTechs(core, trees, civ, age), core, civ, age);
}

export function freeFlankEcoTechs(core: Core, trees: Trees, civ: string, age: StrategyAge): number[] {
  return freeTechsFromPool(availableFlankEcoTechs(core, trees, civ, age), core, civ, age);
}

export function defaultFlankCombatTechs(core: Core, trees: Trees, civ: string, age: StrategyAge): number[] {
  return sortNums(availableFlankCombatTechs(core, trees, civ, age));
}

export function defaultFlankEcoTechs(core: Core, trees: Trees, civ: string, age: StrategyAge): number[] {
  const avail = availableFlankEcoTechs(core, trees, civ, age);
  const free = freeTechsFromPool(avail, core, civ, age);
  const out = [...free];
  if (avail.includes(202)) out.push(202);
  return sortNums(out);
}

export function createDefaultArabiaFlankState(core: Core, trees: Trees, civ: string, age: StrategyAge): ArabiaFlankState {
  return {
    ranges: 2,
    tc: true,
    dtier: 'p50',
    ctech: defaultFlankCombatTechs(core, trees, civ, age),
    etech: defaultFlankEcoTechs(core, trees, civ, age),
    stc: civ === 'Saxons' ? 1 : 0,
  };
}

function parseTechListParam(
  sp: URLSearchParams,
  param: 'ctech' | 'etech',
  label: string,
  fieldId: string,
  avail: readonly number[],
  free: readonly number[],
  defaults: readonly number[],
  prereqs: Readonly<Record<number, number>>,
  core: Core,
  invalid: StrategyInvalidField[],
): number[] {
  const vals = sp.getAll(param);
  if (vals.length === 0) return [...defaults];
  if (vals.length > 1) {
    invalid.push({ param, fieldId, label, reason: `参数 ${param} 重复出现。` });
    return [...defaults];
  }
  const raw = (vals[0] ?? '').trim();
  if (!raw) {
    invalid.push({ param, fieldId, label, reason: `${label}不能为空。` });
    return [...defaults];
  }
  let parsed: number[];
  if (raw === 'none') {
    parsed = [];
  } else {
    if (!/^\d+(?:,\d+)*$/u.test(raw)) {
      invalid.push({ param, fieldId, label, reason: `${label}格式无效，须为科技编号列表或 none。` });
      return [...defaults];
    }
    parsed = raw.split(',').map((s) => Number(s));
    if (new Set(parsed).size !== parsed.length) {
      invalid.push({ param, fieldId, label, reason: `${label}包含重复项。` });
      return [...defaults];
    }
  }
  const availSet = new Set(avail);
  const chosenSet = new Set(parsed);
  for (const id of parsed) {
    if (!availSet.has(id)) {
      const zh = core.techById[id]?.zh ?? `${id}`;
      invalid.push({ param, fieldId, label, reason: `${label}中的「${zh}」不适用于当前文明或时代。` });
      return [...defaults];
    }
  }
  for (const id of parsed) {
    const pre = prereqs[id];
    if (pre !== undefined && !chosenSet.has(pre)) {
      const zh = core.techById[id]?.zh ?? `${id}`;
      const preZh = core.techById[pre]?.zh ?? `${pre}`;
      invalid.push({ param, fieldId, label, reason: `勾选「${zh}」须同时包含前置「${preZh}」。` });
      return [...defaults];
    }
  }
  for (const fid of free) {
    if (!chosenSet.has(fid)) {
      const zh = core.techById[fid]?.zh ?? `${fid}`;
      invalid.push({ param, fieldId, label, reason: `「${zh}」为本文明免费科技，不可关闭。` });
      return [...defaults];
    }
  }
  return sortNums(parsed);
}

export function parseArabiaFlankQuery(
  sp: URLSearchParams,
  core: Core,
  trees: Trees,
  civ: string,
  age: StrategyAge,
): { readonly state: ArabiaFlankState; readonly invalidFields: readonly StrategyInvalidField[]; readonly droppedNotices: readonly string[] } {
  const invalid: StrategyInvalidField[] = [];
  rejectUnknownQueryParams(sp, OWN_KEY_SET, invalid);

  let ranges: 1 | 2 = 2;
  const rangeVals = sp.getAll('ranges');
  if (rangeVals.length > 1) invalid.push({ param: 'ranges', fieldId: 'af-ranges', label: '靶场数量', reason: '参数 ranges 重复出现。' });
  else if (rangeVals.length === 1) {
    const r = (rangeVals[0] ?? '').trim();
    if (r === '1') ranges = 1;
    else if (r === '2') ranges = 2;
    else invalid.push({ param: 'ranges', fieldId: 'af-ranges', label: '靶场数量', reason: '靶场数量仅支持 1 或 2。' });
  }

  let tc = true;
  const tcVals = sp.getAll('tc');
  if (tcVals.length > 1) invalid.push({ param: 'tc', fieldId: 'af-tc', label: '持续出村民', reason: '参数 tc 重复出现。' });
  else if (tcVals.length === 1) {
    const v = (tcVals[0] ?? '').trim();
    if (v === '0') tc = false;
    else if (v === '1') tc = true;
    else invalid.push({ param: 'tc', fieldId: 'af-tc', label: '持续出村民', reason: '持续出村民参数仅支持 0 或 1。' });
  }

  let dtier: FlankDistanceTier = 'p50';
  const tierVals = sp.getAll('dtier');
  if (tierVals.length > 1) invalid.push({ param: 'dtier', fieldId: 'af-dtier', label: '接敌距离分位', reason: '参数 dtier 重复出现。' });
  else if (tierVals.length === 1) {
    const v = (tierVals[0] ?? '').trim();
    if (v === 'p10' || v === 'p50' || v === 'p90') dtier = v;
    else invalid.push({ param: 'dtier', fieldId: 'af-dtier', label: '接敌距离分位', reason: '接敌距离分位仅支持 p10、p50 或 p90。' });
  }

  const cAvail = availableFlankCombatTechs(core, trees, civ, age);
  const cFree = freeTechsFromPool(cAvail, core, civ, age);
  const cDef = sortNums(cAvail);
  const ctech = parseTechListParam(sp, 'ctech', '战斗科技', 'af-ctech', cAvail, cFree, cDef, COMBAT_PREREQ, core, invalid);

  const eAvail = availableFlankEcoTechs(core, trees, civ, age);
  const eFree = freeTechsFromPool(eAvail, core, civ, age);
  const eDef = sortNums(eAvail.includes(202) ? [...eFree, 202] : eFree);
  const etech = parseTechListParam(sp, 'etech', '经济科技', 'af-etech', eAvail, eFree, eDef, ECO_PREREQ, core, invalid);

  let stc = civ === 'Saxons' ? 1 : 0;
  const stcVals = sp.getAll('stc');
  if (stcVals.length > 0) {
    if (civ !== 'Saxons') {
      invalid.push({ param: 'stc', fieldId: 'af-stc', label: '已控城镇中心与城堡数', reason: '已控城镇中心与城堡数仅适用于撒克逊人。' });
    } else if (stcVals.length > 1) {
      invalid.push({ param: 'stc', fieldId: 'af-stc', label: '已控城镇中心与城堡数', reason: '参数 stc 重复出现。' });
    } else {
      const raw = (stcVals[0] ?? '').trim();
      if (/^[0-4]$/u.test(raw)) stc = Number(raw);
      else invalid.push({ param: 'stc', fieldId: 'af-stc', label: '已控城镇中心与城堡数', reason: '已控城镇中心与城堡数须为 0–4 的整数。' });
    }
  }

  return {
    state: { ranges, tc, dtier, ctech, etech, stc },
    invalidFields: invalid,
    droppedNotices: [],
  };
}

export function encodeFlankTechParam(ids: readonly number[], defaults: readonly number[]): string | undefined {
  const sorted = sortNums(ids);
  if (sameNums(sorted, defaults)) return undefined;
  return sorted.length === 0 ? 'none' : sorted.join(',');
}

export function encodeArabiaFlankQuery(
  state: ArabiaFlankState,
  core: Core,
  trees: Trees,
  civ: string,
  age: StrategyAge,
): Readonly<Record<string, string | undefined>> {
  const cDef = defaultFlankCombatTechs(core, trees, civ, age);
  const eDef = defaultFlankEcoTechs(core, trees, civ, age);
  return {
    ranges: state.ranges === 2 ? undefined : String(state.ranges),
    tc: state.tc ? undefined : '0',
    dtier: state.dtier === 'p50' ? undefined : state.dtier,
    ctech: encodeFlankTechParam(state.ctech, cDef),
    etech: encodeFlankTechParam(state.etech, eDef),
    stc: civ === 'Saxons' && state.stc !== 1 ? String(state.stc) : undefined,
  };
}

export function toggleFlankTech(
  current: readonly number[],
  id: number,
  kind: 'combat' | 'eco',
  core: Core,
  trees: Trees,
  civ: string,
  age: StrategyAge,
): number[] {
  const avail = kind === 'combat' ? availableFlankCombatTechs(core, trees, civ, age) : availableFlankEcoTechs(core, trees, civ, age);
  const free = new Set(freeTechsFromPool(avail, core, civ, age));
  const availSet = new Set(avail);
  const prereqs = kind === 'combat' ? COMBAT_PREREQ : ECO_PREREQ;
  const deps = kind === 'combat' ? COMBAT_DEPENDENTS : ECO_DEPENDENTS;
  if (!availSet.has(id)) return sortNums(current);
  const next = new Set(current.filter((x) => availSet.has(x)));
  if (next.has(id)) {
    if (free.has(id)) return sortNums(next);
    next.delete(id);
    for (const child of deps[id] ?? []) {
      if (!free.has(child)) next.delete(child);
    }
  } else {
    next.add(id);
    const pre = prereqs[id];
    if (pre !== undefined && availSet.has(pre)) next.add(pre);
  }
  for (const fid of free) next.add(fid);
  return sortNums(next);
}

function sanitizeTechList(
  prevIds: readonly number[],
  prevAvail: readonly number[],
  nextAvail: readonly number[],
  nextFree: readonly number[],
  prereqs: Readonly<Record<number, number>>,
  autoAddOnAgeUp: boolean,
  core: Core,
  removedLabels: string[],
): number[] {
  const nextAvailSet = new Set(nextAvail);
  const prevAvailSet = new Set(prevAvail);
  const nextSet = new Set<number>();
  for (const id of prevIds) {
    if (nextAvailSet.has(id)) nextSet.add(id);
    else removedLabels.push(core.techById[id]?.zh ?? String(id));
  }
  if (autoAddOnAgeUp) {
    for (const id of nextAvail) {
      if (prevAvailSet.has(id)) continue;
      const pre = prereqs[id];
      if (pre === undefined || nextSet.has(pre)) nextSet.add(id);
    }
  }
  for (const fid of nextFree) nextSet.add(fid);
  return sortNums(nextSet);
}

export function sanitizeArabiaFlankTransition(
  prevState: ArabiaFlankState,
  prevBadParams: ReadonlySet<string>,
  prevCiv: string,
  prevAge: StrategyAge,
  nextCiv: string,
  nextAge: StrategyAge,
  core: Core,
  trees: Trees,
  explicitStcInUrl: boolean,
): { readonly state: ArabiaFlankState; readonly removedLabels: readonly string[] } {
  const removedLabels: string[] = [];
  const ageUp = normalizeFlankAge(nextAge) > normalizeFlankAge(prevAge);

  const cPrevAvail = availableFlankCombatTechs(core, trees, prevCiv, prevAge);
  const cNextAvail = availableFlankCombatTechs(core, trees, nextCiv, nextAge);
  const cNextFree = freeTechsFromPool(cNextAvail, core, nextCiv, nextAge);
  const ctech = prevBadParams.has('ctech')
    ? [...prevState.ctech]
    : sanitizeTechList(prevState.ctech, cPrevAvail, cNextAvail, cNextFree, COMBAT_PREREQ, ageUp, core, removedLabels);

  const ePrevAvail = availableFlankEcoTechs(core, trees, prevCiv, prevAge);
  const eNextAvail = availableFlankEcoTechs(core, trees, nextCiv, nextAge);
  const eNextFree = freeTechsFromPool(eNextAvail, core, nextCiv, nextAge);
  const etech = prevBadParams.has('etech')
    ? [...prevState.etech]
    : sanitizeTechList(prevState.etech, ePrevAvail, eNextAvail, eNextFree, ECO_PREREQ, false, core, removedLabels);

  let stc = prevState.stc;
  if (!prevBadParams.has('stc')) {
    if (prevCiv === 'Saxons' && nextCiv !== 'Saxons') {
      if (explicitStcInUrl) removedLabels.push('已控城镇中心与城堡数');
      stc = 0;
    } else if (prevCiv !== 'Saxons' && nextCiv === 'Saxons') {
      stc = 1;
    }
  }

  return {
    state: { ...prevState, ctech, etech, stc },
    removedLabels: [...new Set(removedLabels)],
  };
}

/** 按键增量更新文明或时代，严禁整份重编码洗掉其他未修复坏参（issue 2673）。 */
export function patchArabiaFlankShared(
  currentSp: URLSearchParams,
  patch: Partial<{ civ: string; age: StrategyAge }>,
  prevCiv: string,
  prevAge: StrategyAge,
  core: Core,
  trees: Trees,
): { readonly nextSp: URLSearchParams; readonly removedLabels: readonly string[] } {
  const prevParsed = parseArabiaFlankQuery(currentSp, core, trees, prevCiv, prevAge);
  const prevBad = new Set(prevParsed.invalidFields.map((f) => f.param));
  const nextCiv = patch.civ ?? prevCiv;
  const nextAge = patch.age ?? prevAge;
  const { state: nextState, removedLabels } = sanitizeArabiaFlankTransition(
    prevParsed.state,
    prevBad,
    prevCiv,
    prevAge,
    nextCiv,
    nextAge,
    core,
    trees,
    currentSp.has('stc'),
  );
  const nextSp = new URLSearchParams(currentSp);
  if (patch.civ !== undefined) nextSp.set('civ', nextCiv);
  if (patch.age !== undefined) nextSp.set('age', String(nextAge));

  if (!prevBad.has('ctech') && currentSp.has('ctech')) {
    const val = encodeFlankTechParam(nextState.ctech, defaultFlankCombatTechs(core, trees, nextCiv, nextAge));
    if (val === undefined) nextSp.delete('ctech');
    else nextSp.set('ctech', val);
  }
  if (!prevBad.has('etech') && currentSp.has('etech')) {
    const val = encodeFlankTechParam(nextState.etech, defaultFlankEcoTechs(core, trees, nextCiv, nextAge));
    if (val === undefined) nextSp.delete('etech');
    else nextSp.set('etech', val);
  }
  if (!prevBad.has('stc')) {
    if (nextCiv !== 'Saxons') nextSp.delete('stc');
    else if (currentSp.has('stc')) {
      if (nextState.stc === 1) nextSp.delete('stc');
      else nextSp.set('stc', String(nextState.stc));
    }
  }
  return { nextSp, removedLabels };
}
