/**
 * 阿拉伯中路斥候与骑兵支援专题私有查询编解码、免费战斗科技并集与按键增量补丁（issue 2674）。
 * 严禁导入 React、features、sim2d 或 mapModels JSON。
 */
import type { Core } from '../data';
import type { MapMatchSize } from './mapModelTypes';
import { quoteSimTechPrice } from './simResearchCost';
import { rejectUnknownQueryParams, techUsableInAge, unitUsableInAge } from './strategyMatrixHelpers';
import type { StrategyAge, StrategyInvalidField } from './strategyRoute';
import type { Trees } from './types';

export type PocketAge = 2 | 3;
export type PocketPercentile = 'p10' | 'p50' | 'p90';

export const ARABIA_POCKET_OWN_QUERY_KEYS = ['bldg', 'u', 'mt', 'pt'] as const;
const OWN_KEY_SET: ReadonlySet<string> = new Set(ARABIA_POCKET_OWN_QUERY_KEYS);

export const POCKET_STABLE_ID = 101;
export const POCKET_BARRACKS_ID = 12;
export const POCKET_TC_ID = 109;
export const POCKET_FARM_ID = 50;
export const POCKET_VILLAGER_ID = 83;

export const POCKET_SCOUT_ID = 448;
export const POCKET_LIGHT_CAV_ID = 546;
export const POCKET_KNIGHT_ID = 38;
export const POCKET_CAVALIER_ID = 283;
export const POCKET_HEI_GUANG_ID = 1944;
export const POCKET_STEPPE_LANCER_ID = 1370;
export const POCKET_SHRIVAMSHA_ID = 1751;
export const POCKET_CAMEL_ID = 329;
export const POCKET_BATTLE_ELEPHANT_ID = 1132;
export const POCKET_EAGLE_SCOUT_ID = 751;
export const POCKET_EAGLE_WARRIOR_ID = 753;
export const POCKET_CHAMPI_SCOUT_ID = 2550;
export const POCKET_CHAMPI_RUNNER_ID = 2588;
export const POCKET_CHAMPI_WARRIOR_ID = 2552;

export const POCKET_TECH_BLOODLINES = 435;
export const POCKET_TECH_FORGING = 67;
export const POCKET_TECH_IRON_CASTING = 68;
export const POCKET_TECH_SCALE_BARDING = 81;
export const POCKET_TECH_CHAIN_BARDING = 82;
export const POCKET_TECH_HUSBANDRY = 39;
export const POCKET_TECH_SCALE_MAIL = 74;
export const POCKET_TECH_CHAIN_MAIL = 76;
export const POCKET_TECH_SQUIRES = 215;

export const POCKET_MESO_EAGLE_CIVS: ReadonlySet<string> = new Set(['Aztecs', 'Mayans']);
export const POCKET_SOUTH_AMERICAN_CIVS: ReadonlySet<string> = new Set(['Incas', 'Mapuche', 'Muisca', 'Tupi']);
export const POCKET_BARRACKS_CIVS: ReadonlySet<string> = new Set([...POCKET_MESO_EAGLE_CIVS, ...POCKET_SOUTH_AMERICAN_CIVS]);

export const POCKET_STABLE_TECHS_BY_AGE: Readonly<Record<PocketAge, readonly number[]>> = {
  2: [POCKET_TECH_BLOODLINES, POCKET_TECH_FORGING, POCKET_TECH_SCALE_BARDING],
  3: [POCKET_TECH_BLOODLINES, POCKET_TECH_FORGING, POCKET_TECH_IRON_CASTING, POCKET_TECH_SCALE_BARDING, POCKET_TECH_CHAIN_BARDING, POCKET_TECH_HUSBANDRY],
};
export const POCKET_BARRACKS_TECHS_BY_AGE: Readonly<Record<PocketAge, readonly number[]>> = {
  2: [POCKET_TECH_FORGING, POCKET_TECH_SCALE_MAIL],
  3: [POCKET_TECH_FORGING, POCKET_TECH_IRON_CASTING, POCKET_TECH_SCALE_MAIL, POCKET_TECH_CHAIN_MAIL, POCKET_TECH_SQUIRES],
};

const TECH_PREREQ: Readonly<Record<number, number>> = {
  [POCKET_TECH_IRON_CASTING]: POCKET_TECH_FORGING,
  [POCKET_TECH_CHAIN_BARDING]: POCKET_TECH_SCALE_BARDING,
  [POCKET_TECH_CHAIN_MAIL]: POCKET_TECH_SCALE_MAIL,
};
const TECH_DEPENDENTS: Readonly<Record<number, readonly number[]>> = {
  [POCKET_TECH_FORGING]: [POCKET_TECH_IRON_CASTING],
  [POCKET_TECH_SCALE_BARDING]: [POCKET_TECH_CHAIN_BARDING],
  [POCKET_TECH_SCALE_MAIL]: [POCKET_TECH_CHAIN_MAIL],
};

export const POCKET_BAD_PARAM_MSG = '当前文明或时代不支持这项选择，请重新选择。';

export interface ArabiaPocketState {
  readonly buildings: 1 | 2;
  readonly unitId: number;
  /** 仅保存用户手选的付费军事科技；免费科技由引擎自动并入。 */
  readonly paidTechs: readonly number[];
  readonly pt: PocketPercentile;
}

export function normalizePocketAge(age: StrategyAge): PocketAge {
  return age === 3 ? 3 : 2;
}

export function defaultPocketBuildings(age: StrategyAge): 1 | 2 {
  return normalizePocketAge(age) === 3 ? 2 : 1;
}

export function isBarracksPocketCiv(civ: string): boolean {
  return POCKET_BARRACKS_CIVS.has(civ);
}

export function getPocketBuildingId(civ: string): number {
  return isBarracksPocketCiv(civ) ? POCKET_BARRACKS_ID : POCKET_STABLE_ID;
}

export function getPocketTechPool(civ: string, age: StrategyAge): readonly number[] {
  const pAge = normalizePocketAge(age);
  return isBarracksPocketCiv(civ) ? POCKET_BARRACKS_TECHS_BY_AGE[pAge] : POCKET_STABLE_TECHS_BY_AGE[pAge];
}

export function getPocketUnitOptions(core: Core, trees: Trees, civ: string, age: StrategyAge): readonly number[] {
  const pAge = normalizePocketAge(age);
  let raw: readonly number[];
  if (pAge === 2) {
    if (POCKET_MESO_EAGLE_CIVS.has(civ)) raw = [POCKET_EAGLE_SCOUT_ID];
    else if (POCKET_SOUTH_AMERICAN_CIVS.has(civ)) raw = [POCKET_CHAMPI_RUNNER_ID];
    else raw = [POCKET_SCOUT_ID];
  } else {
    if (POCKET_MESO_EAGLE_CIVS.has(civ)) raw = [POCKET_EAGLE_WARRIOR_ID];
    else if (POCKET_SOUTH_AMERICAN_CIVS.has(civ)) raw = [POCKET_CHAMPI_WARRIOR_ID];
    else if (civ === 'Burgundians') raw = [POCKET_KNIGHT_ID, POCKET_CAVALIER_ID];
    else if (civ === 'Gurjaras') raw = [POCKET_SHRIVAMSHA_ID, POCKET_CAMEL_ID];
    else if (civ === 'Khitans') raw = [POCKET_STEPPE_LANCER_ID, POCKET_CAMEL_ID];
    else if (civ === 'Bengalis' || civ === 'Dravidians') raw = [POCKET_BATTLE_ELEPHANT_ID, POCKET_LIGHT_CAV_ID];
    else if (civ === 'Wei' || civ === 'Wu' || civ === 'Shu') raw = [POCKET_HEI_GUANG_ID];
    else if (civ === 'Jurchens') raw = [POCKET_STEPPE_LANCER_ID];
    else if (civ === 'Hindustanis') raw = [POCKET_CAMEL_ID];
    else raw = [POCKET_KNIGHT_ID];
  }
  const usable = raw.filter((uid) => unitUsableInAge(core, trees, civ, uid, pAge));
  return usable.length > 0 ? usable : [raw[0]!];
}

export function defaultPocketUnitId(core: Core, trees: Trees, civ: string, age: StrategyAge): number {
  return getPocketUnitOptions(core, trees, civ, age)[0]!;
}

const sortNums = (ids: Iterable<number>): number[] => [...new Set(ids)].sort((a, b) => a - b);
const sameNums = (a: readonly number[], b: readonly number[]): boolean =>
  a.length === b.length && a.every((v, i) => v === b[i]);

export function availablePocketMilitaryTechs(core: Core, trees: Trees, civ: string, age: StrategyAge): number[] {
  const pAge = normalizePocketAge(age);
  return getPocketTechPool(civ, pAge).filter((id) => techUsableInAge(core, trees, civ, id, pAge));
}

export function autoFreePocketMilitaryTechs(core: Core, trees: Trees, civ: string, age: StrategyAge): number[] {
  const pAge = normalizePocketAge(age);
  return availablePocketMilitaryTechs(core, trees, civ, pAge).filter((id) => {
    const t = core.techById[id];
    return t ? quoteSimTechPrice(t, civ, pAge).free : false;
  });
}

export function paidPoolPocketMilitaryTechs(core: Core, trees: Trees, civ: string, age: StrategyAge): number[] {
  const freeSet = new Set(autoFreePocketMilitaryTechs(core, trees, civ, age));
  return availablePocketMilitaryTechs(core, trees, civ, age).filter((id) => !freeSet.has(id));
}

export function defaultPaidPocketMilitaryTechs(core: Core, trees: Trees, civ: string, age: StrategyAge): number[] {
  return normalizePocketAge(age) === 2 ? [] : sortNums(paidPoolPocketMilitaryTechs(core, trees, civ, age));
}

/** 实际生效战斗科技集合 = 自动免费科技 ∪ 合法已选付费科技。 */
export function effectivePocketMilitaryTechs(
  core: Core,
  trees: Trees,
  civ: string,
  age: StrategyAge,
  paidTechs: readonly number[],
): number[] {
  const availSet = new Set(availablePocketMilitaryTechs(core, trees, civ, age));
  const free = autoFreePocketMilitaryTechs(core, trees, civ, age);
  return sortNums([...free, ...paidTechs.filter((id) => availSet.has(id))]);
}

export function createDefaultArabiaPocketState(core: Core, trees: Trees, civ: string, age: StrategyAge): ArabiaPocketState {
  return {
    buildings: defaultPocketBuildings(age),
    unitId: defaultPocketUnitId(core, trees, civ, age),
    paidTechs: defaultPaidPocketMilitaryTechs(core, trees, civ, age),
    pt: 'p50',
  };
}

export function encodePocketTechParam(
  paidTechs: readonly number[],
  defaults: readonly number[],
  autoFree: readonly number[],
): string | undefined {
  const freeSet = new Set(autoFree);
  const cleanPaid = sortNums(paidTechs.filter((id) => !freeSet.has(id)));
  const cleanDef = sortNums(defaults.filter((id) => !freeSet.has(id)));
  if (sameNums(cleanPaid, cleanDef)) return undefined;
  return cleanPaid.length === 0 ? 'none' : cleanPaid.join(',');
}

export function encodeArabiaPocketQuery(
  state: ArabiaPocketState,
  core: Core,
  trees: Trees,
  civ: string,
  age: StrategyAge,
): Readonly<Record<string, string | undefined>> {
  const defBldg = defaultPocketBuildings(age);
  const defUnit = defaultPocketUnitId(core, trees, civ, age);
  const autoFree = autoFreePocketMilitaryTechs(core, trees, civ, age);
  const defPaid = defaultPaidPocketMilitaryTechs(core, trees, civ, age);
  return {
    bldg: state.buildings === defBldg ? undefined : String(state.buildings),
    u: state.unitId === defUnit ? undefined : String(state.unitId),
    mt: encodePocketTechParam(state.paidTechs, defPaid, autoFree),
    pt: state.pt === 'p50' ? undefined : state.pt,
  };
}

export function parseArabiaPocketQuery(
  sp: URLSearchParams,
  core: Core,
  trees: Trees,
  civ: string,
  age: StrategyAge,
): { readonly state: ArabiaPocketState; readonly invalidFields: readonly StrategyInvalidField[]; readonly droppedNotices: readonly string[] } {
  const invalid: StrategyInvalidField[] = [];
  const rawUnknown: StrategyInvalidField[] = [];
  rejectUnknownQueryParams(sp, OWN_KEY_SET, rawUnknown);
  for (const u of rawUnknown) {
    invalid.push({ param: u.param, label: '参数条件', reason: POCKET_BAD_PARAM_MSG });
  }

  const defBldg = defaultPocketBuildings(age);
  let buildings: 1 | 2 = defBldg;
  const bldgVals = sp.getAll('bldg');
  if (bldgVals.length > 1) {
    invalid.push({ param: 'bldg', fieldId: 'st-pocket-bldg', label: '建筑数量', reason: POCKET_BAD_PARAM_MSG });
  } else if (bldgVals.length === 1) {
    const raw = (bldgVals[0] ?? '').trim();
    if (raw === '1') buildings = 1;
    else if (raw === '2') buildings = 2;
    else invalid.push({ param: 'bldg', fieldId: 'st-pocket-bldg', label: '建筑数量', reason: POCKET_BAD_PARAM_MSG });
  }

  const unitOptions = getPocketUnitOptions(core, trees, civ, age);
  let unitId = unitOptions[0]!;
  const uVals = sp.getAll('u');
  if (uVals.length > 1) {
    invalid.push({ param: 'u', fieldId: 'st-pocket-unit', label: '主力单位', reason: POCKET_BAD_PARAM_MSG });
  } else if (uVals.length === 1) {
    const raw = (uVals[0] ?? '').trim();
    if (/^[1-9]\d*$/u.test(raw) && unitOptions.includes(Number(raw))) {
      unitId = Number(raw);
    } else {
      invalid.push({ param: 'u', fieldId: 'st-pocket-unit', label: '主力单位', reason: POCKET_BAD_PARAM_MSG });
    }
  }

  const avail = availablePocketMilitaryTechs(core, trees, civ, age);
  const availSet = new Set(avail);
  const autoFree = autoFreePocketMilitaryTechs(core, trees, civ, age);
  const autoFreeSet = new Set(autoFree);
  const defPaid = defaultPaidPocketMilitaryTechs(core, trees, civ, age);
  let paidTechs: number[] = [...defPaid];

  const mtVals = sp.getAll('mt');
  if (mtVals.length > 1) {
    invalid.push({ param: 'mt', fieldId: 'st-pocket-techs', label: '军事科技', reason: POCKET_BAD_PARAM_MSG });
  } else if (mtVals.length === 1) {
    const raw = (mtVals[0] ?? '').trim();
    if (raw === 'none') {
      paidTechs = [];
    } else if (!/^[1-9]\d*(?:,[1-9]\d*)*$/u.test(raw)) {
      invalid.push({ param: 'mt', fieldId: 'st-pocket-techs', label: '军事科技', reason: POCKET_BAD_PARAM_MSG });
    } else {
      const parsedIds = raw.split(',').map((s) => Number(s));
      const uniqueIds = new Set(parsedIds);
      const validSyntax = uniqueIds.size === parsedIds.length && parsedIds.every((id) => availSet.has(id));
      if (!validSyntax) {
        invalid.push({ param: 'mt', fieldId: 'st-pocket-techs', label: '军事科技', reason: POCKET_BAD_PARAM_MSG });
      } else {
        const union = new Set([...autoFree, ...parsedIds]);
        const prereqOk = parsedIds.every((id) => {
          const pre = TECH_PREREQ[id];
          return pre === undefined || union.has(pre);
        });
        if (!prereqOk) {
          invalid.push({ param: 'mt', fieldId: 'st-pocket-techs', label: '军事科技', reason: POCKET_BAD_PARAM_MSG });
        } else {
          // 显式传入本国免费科技（如马扎尔 mt=67）视作幂等合法，仅保留付费项
          paidTechs = sortNums(parsedIds.filter((id) => !autoFreeSet.has(id)));
        }
      }
    }
  }

  let pt: PocketPercentile = 'p50';
  const ptVals = sp.getAll('pt');
  if (ptVals.length > 1) {
    invalid.push({ param: 'pt', fieldId: 'st-pocket-pt', label: '行军分位', reason: POCKET_BAD_PARAM_MSG });
  } else if (ptVals.length === 1) {
    const raw = (ptVals[0] ?? '').trim();
    if (raw === 'p10' || raw === 'p50' || raw === 'p90') pt = raw;
    else invalid.push({ param: 'pt', fieldId: 'st-pocket-pt', label: '行军分位', reason: POCKET_BAD_PARAM_MSG });
  }

  return {
    state: { buildings, unitId, paidTechs, pt },
    invalidFields: invalid,
    droppedNotices: [],
  };
}

export function togglePocketMilitaryTech(
  currentPaid: readonly number[],
  id: number,
  core: Core,
  trees: Trees,
  civ: string,
  age: StrategyAge,
): { readonly nextPaid: number[]; readonly note: string } {
  const avail = availablePocketMilitaryTechs(core, trees, civ, age);
  const availSet = new Set(avail);
  const freeSet = new Set(autoFreePocketMilitaryTechs(core, trees, civ, age));
  if (!availSet.has(id) || freeSet.has(id)) {
    return { nextPaid: sortNums(currentPaid.filter((x) => availSet.has(x) && !freeSet.has(x))), note: '' };
  }
  const next = new Set(currentPaid.filter((x) => availSet.has(x) && !freeSet.has(x)));
  const added: string[] = [];
  const removed: string[] = [];
  const zhOf = (tid: number) => core.techById[tid]?.zh ?? '科技';
  if (next.has(id)) {
    next.delete(id);
    removed.push(zhOf(id));
    for (const child of TECH_DEPENDENTS[id] ?? []) {
      if (next.has(child)) {
        next.delete(child);
        removed.push(zhOf(child));
      }
    }
    const note = removed.length > 1 ? `已同时取消依赖项：${removed.join('、')}。` : `已取消${zhOf(id)}。`;
    return { nextPaid: sortNums(next), note };
  }
  next.add(id);
  added.push(zhOf(id));
  const pre = TECH_PREREQ[id];
  if (pre !== undefined && availSet.has(pre) && !freeSet.has(pre) && !next.has(pre)) {
    next.add(pre);
    added.unshift(zhOf(pre));
  }
  const note = added.length > 1 ? `已同时勾选前置：${added.join('、')}。` : `已勾选${zhOf(id)}。`;
  return { nextPaid: sortNums(next), note };
}

export function sanitizeArabiaPocketTransition(
  prevState: ArabiaPocketState,
  prevBadParams: ReadonlySet<string>,
  _prevCiv: string,
  prevAge: StrategyAge,
  nextCiv: string,
  nextAge: StrategyAge,
  core: Core,
  trees: Trees,
): { readonly state: ArabiaPocketState; readonly removedLabels: readonly string[] } {
  const removedLabels: string[] = [];
  const normPrevAge = normalizePocketAge(prevAge);
  const normNextAge = normalizePocketAge(nextAge);
  const ageChanged = normNextAge !== normPrevAge;
  const ageUp = normNextAge > normPrevAge;

  const buildings: 1 | 2 = !prevBadParams.has('bldg') && ageChanged
    ? defaultPocketBuildings(normNextAge)
    : prevState.buildings;

  const nextUnits = getPocketUnitOptions(core, trees, nextCiv, normNextAge);
  let unitId = prevState.unitId;
  if (!prevBadParams.has('u') && !nextUnits.includes(unitId)) {
    unitId = nextUnits[0]!;
    if (ageChanged === false) removedLabels.push('城堡分支主力');
  }

  let paidTechs = [...prevState.paidTechs];
  if (!prevBadParams.has('mt')) {
    const nextAvail = availablePocketMilitaryTechs(core, trees, nextCiv, normNextAge);
    const nextAvailSet = new Set(nextAvail);
    const nextFreeSet = new Set(autoFreePocketMilitaryTechs(core, trees, nextCiv, normNextAge));
    if (ageUp) {
      paidTechs = defaultPaidPocketMilitaryTechs(core, trees, nextCiv, normNextAge);
    } else {
      const kept = new Set<number>();
      for (const tid of prevState.paidTechs) {
        if (nextFreeSet.has(tid)) continue;
        if (nextAvailSet.has(tid)) kept.add(tid);
        else removedLabels.push(core.techById[tid]?.zh ?? '军事科技');
      }
      // 清除因前置不可用而悬空的高阶科技
      for (const tid of [...kept]) {
        const pre = TECH_PREREQ[tid];
        if (pre !== undefined && !kept.has(pre) && !nextFreeSet.has(pre)) {
          kept.delete(tid);
          removedLabels.push(core.techById[tid]?.zh ?? '军事科技');
        }
      }
      paidTechs = sortNums(kept);
    }
  }

  return {
    state: { ...prevState, buildings, unitId, paidTechs },
    removedLabels: [...new Set(removedLabels)],
  };
}

/** 按键增量更新文明/时代，严禁整份重编码洗掉其他未修复坏参（issue 2674）。 */
export function patchArabiaPocketShared(
  currentSp: URLSearchParams,
  patch: Partial<{ civ: string; age: StrategyAge }>,
  prevCiv: string,
  prevAge: StrategyAge,
  core: Core,
  trees: Trees,
): { readonly nextSp: URLSearchParams; readonly removedLabels: readonly string[] } {
  const prevParsed = parseArabiaPocketQuery(currentSp, core, trees, prevCiv, prevAge);
  const prevBad = new Set(prevParsed.invalidFields.map((f) => f.param));
  const nextCiv = patch.civ ?? prevCiv;
  const nextAge = patch.age ?? prevAge;
  const { state: nextState, removedLabels } = sanitizeArabiaPocketTransition(
    prevParsed.state,
    prevBad,
    prevCiv,
    prevAge,
    nextCiv,
    nextAge,
    core,
    trees,
  );
  const nextSp = new URLSearchParams(currentSp);
  if (patch.civ !== undefined) nextSp.set('civ', nextCiv);
  if (patch.age !== undefined) nextSp.set('age', String(nextAge));

  const defBldg = defaultPocketBuildings(nextAge);
  if (!prevBad.has('bldg') && currentSp.has('bldg')) {
    if (nextState.buildings === defBldg) nextSp.delete('bldg');
    else nextSp.set('bldg', String(nextState.buildings));
  }
  const defUnit = defaultPocketUnitId(core, trees, nextCiv, nextAge);
  if (!prevBad.has('u') && currentSp.has('u')) {
    if (nextState.unitId === defUnit) nextSp.delete('u');
    else nextSp.set('u', String(nextState.unitId));
  }
  if (!prevBad.has('mt') && currentSp.has('mt')) {
    const autoFree = autoFreePocketMilitaryTechs(core, trees, nextCiv, nextAge);
    const defPaid = defaultPaidPocketMilitaryTechs(core, trees, nextCiv, nextAge);
    const mtVal = encodePocketTechParam(nextState.paidTechs, defPaid, autoFree);
    if (mtVal === undefined) nextSp.delete('mt');
    else nextSp.set('mt', mtVal);
  }
  return { nextSp, removedLabels };
}

/** 仅增量修改 size 键（4v4 为本专题默认省略值），绝不触碰其他键或坏参。 */
export function patchArabiaPocketSize(
  currentSp: URLSearchParams,
  nextSize: MapMatchSize,
): { readonly nextSp: URLSearchParams; readonly removedLabels: readonly string[] } {
  const nextSp = new URLSearchParams(currentSp);
  if (nextSize === '4v4') nextSp.delete('size');
  else nextSp.set('size', nextSize);
  return { nextSp, removedLabels: [] };
}

/** 仅在中路骑兵专题下脱敏基础层非 opp 错误文本，避免回显坏值。 */
export function sanitizePocketInvalidFields(fields: readonly StrategyInvalidField[]): readonly StrategyInvalidField[] {
  return fields.map((f) => {
    if (f.param === 'opp') return f;
    if (f.reason === POCKET_BAD_PARAM_MSG) return f;
    return { ...f, label: '参数条件', reason: POCKET_BAD_PARAM_MSG };
  });
}
