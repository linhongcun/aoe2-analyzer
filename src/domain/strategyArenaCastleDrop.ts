/** 竞技场专题二「隔墙拍堡破墙」纯单方领域引擎（issue 2665，零 relicIncome / 反直帝依赖）。 */
import type { Core } from '../data';
import { availableUnitAge, hasLitTreeNode, militaryTechAge, treeNodeEarliestAge } from './availabilityAge';
import { constructionTechs, type ConstructionTask } from './construction';
import { mainAttackType } from './duelFighter';
import { calculateBreachLedger, evaluateRangeCoverage } from './mapAnalysisCombat';
import type { BreachLedgerResult, ForwardDropLedgerResult, RangeCoverageResult } from './mapAnalysisTypes';
import { calculateForwardDropLedger } from './mapForwardDrop';
import type { DistanceMetric, DistanceTier, MapEnemyGoldPosition, MapMatchSize, MapPhysicalModel } from './mapModelTypes';
import { createMapAnalysisContext } from './mapTravelCore';
import { productionTechAge } from './productionTechAge';
import { makeSimContext, simulate } from './simulator';
import type { StrategyAge, StrategyInvalidField } from './strategyRoute';
import type { Trees } from './types';

export type CastleDropFrom = 'tc' | 'gate';
export type CastleDropTaskParam = 'wood' | 'farm' | 'gold' | 'stone' | 'none';

export interface ArenaCastleDropState {
  readonly from: CastleDropFrom;
  readonly tier: DistanceTier;
  readonly builders: number;
  readonly task: CastleDropTaskParam;
  readonly wk: number;
  readonly fm: number;
  readonly sb: number;
  readonly ct: readonly number[];
  readonly gp: MapEnemyGoldPosition;
  readonly rt: readonly number[];
  readonly su: number;
  readonly sn: number;
}

export const CASTLE_OWN_QUERY_KEYS = ['from', 'tier', 'b', 'task', 'wk', 'fm', 'sb', 'ct', 'gp', 'rt', 'su', 'sn'] as const;
const COMMON_QUERY_KEYS: ReadonlySet<string> = new Set(['map', 'topic', 'size', 'civ', 'opp', 'age']);
const CASTLE_OWN_KEY_SET: ReadonlySet<string> = new Set(CASTLE_OWN_QUERY_KEYS);
export const CASTLE_SIEGE_UNIT_OPTIONS = [1258, 422, 548, 1746, 1744, 440, 280, 1904] as const;

/** DE 188329 实闭石城门 64 护甲（独立内建，严禁导入反直帝模块）。 */
export const CASTLE_DROP_GATE_64_ARMS: Readonly<Record<number, number>> = {
  3: 6, 4: 6, 11: 20, 13: 0, 21: 0, 22: 0, 31: 6,
};

const ATK_CLASS_BY_LABEL: Readonly<Record<string, number>> = {
  穿刺: 3, 近战: 4, 所有建筑: 11, 建筑: 11, 石质防御: 13, 标准建筑: 21,
  '城墙/城门': 22, 城墙与城门: 22, 城堡: 26, 特殊近战: 31,
};

export function fmtPlainDec(n: number): string {
  if (!Number.isFinite(n) || n === 0) return '0';
  const s = String(n);
  if (!/[eE]/.test(s)) return s;
  const neg = s.startsWith('-');
  const [mant = '0', expRaw = '0'] = (neg ? s.slice(1) : s).split(/[eE]/);
  const exp = Number(expRaw);
  const [intPart = '0', fracPart = ''] = mant.split('.');
  const digits = intPart + fracPart;
  const pointPos = intPart.length + exp;
  const raw = pointPos <= 0
    ? `0.${'0'.repeat(-pointPos)}${digits}`
    : pointPos >= digits.length
      ? `${digits}${'0'.repeat(pointPos - digits.length)}`
      : `${digits.slice(0, pointPos)}.${digits.slice(pointPos)}`;
  const out = raw.replace(/\.?0+$/, '') || '0';
  return neg && out !== '0' ? `-${out}` : out;
}

function isSiegeUnitTrainable(core: Core, trees: Trees, civ: string, unitId: number, age: StrategyAge): boolean {
  const u = core.unitById[unitId];
  if (!u || !u.civs.includes(civ) || !hasLitTreeNode(trees, civ, 'u', unitId)) return false;
  return availableUnitAge(civ, unitId, u.age, treeNodeEarliestAge(trees, civ, 'u', unitId)) <= age;
}

/** 统一默认攻城单位：52 国取攻城锤 1258，4 南亚国取装甲战象 1744。 */
export function defaultSiegeUnitForCiv(core: Core | undefined, trees: Trees | undefined, civ: string, age: StrategyAge): number {
  if (core && trees) {
    if (isSiegeUnitTrainable(core, trees, civ, 1258, age)) return 1258;
    if (isSiegeUnitTrainable(core, trees, civ, 1744, age)) return 1744;
    for (const id of CASTLE_SIEGE_UNIT_OPTIONS) {
      if (isSiegeUnitTrainable(core, trees, civ, id, age)) return id;
    }
  }
  return civ === 'Bengalis' || civ === 'Dravidians' || civ === 'Gurjaras' || civ === 'Hindustanis' ? 1744 : 1258;
}

export function defaultRangeTechsForCiv(core: Core, trees: Trees, civ: string, age: StrategyAge): number[] {
  const fletching = core.techById[199];
  if (fletching && fletching.civs.includes(civ) && hasLitTreeNode(trees, civ, 't', 199) && militaryTechAge(civ, 199, fletching.age) <= age) {
    return [199];
  }
  return [];
}

export function createDefaultArenaCastleDropState(core?: Core, trees?: Trees, civ = 'Spanish', age: StrategyAge = 3): ArenaCastleDropState {
  return {
    from: 'tc',
    tier: 'typical',
    builders: 8,
    task: 'wood',
    wk: 3,
    fm: 0,
    sb: 0,
    ct: [],
    gp: 'forward',
    rt: core && trees ? defaultRangeTechsForCiv(core, trees, civ, age) : [199],
    su: defaultSiegeUnitForCiv(core, trees, civ, age),
    sn: 1,
  };
}

export const taskParamToConstructionTask = (task: CastleDropTaskParam): ConstructionTask => (task === 'none' ? '' : task);
const parseIntInRange = (raw: string, min: number, max: number): number | null => {
  if (!/^\d+$/.test(raw)) return null;
  const n = Number(raw);
  return Number.isSafeInteger(n) && n >= min && n <= max ? n : null;
};
const parseTileStep = (raw: string): number | null => {
  if (!/^(?:0|[1-9]\d?)(?:\.\d{1,3})?$/.test(raw)) return null;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 && n <= 10 ? n : null;
};
const parseNonNeg = (raw: string): number | null => {
  if (!/^\d+(?:\.\d+)?$/.test(raw)) return null;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 && n <= 100 ? n : null;
};
const parseTechCsv = (raw: string): number[] | null => {
  if (raw === 'none') return [];
  const out: number[] = [];
  for (const part of raw.split(',')) {
    const id = parseIntInRange(part, 1, 100_000);
    if (id === null) return null;
    out.push(id);
  }
  return [...new Set(out)].sort((a, b) => a - b);
};

export function availableCastleDropTechsForCiv(
  core: Core, trees: Trees, civ: string, age: StrategyAge, task: CastleDropTaskParam = 'wood',
): readonly { id: number; zh: string }[] {
  const probe = constructionTechs({ core, trees }, {
    buildingId: 82, civ, age, techs: [], builders: '8', baseline: '1', hasTownCenter: true,
    task: taskParamToConstructionTask(task === 'none' ? 'wood' : task), walk: '3', farm: '0',
  });
  const ids = new Set<number>(probe.map((t) => t.id));
  for (const id of [54, 213, 249]) {
    const t = core.techById[id];
    if (t && t.civs.includes(civ) && hasLitTreeNode(trees, civ, 't', id) && productionTechAge(t, civ) <= age) ids.add(id);
  }
  return [...ids].sort((a, b) => a - b).flatMap((id) => (core.techById[id] ? [{ id, zh: core.techById[id]!.zh }] : []));
}

export function availableRangeTechsForCiv(core: Core, trees: Trees, civ: string, age: StrategyAge): readonly { id: number; zh: string }[] {
  return [199, 200].flatMap((id) => {
    const t = core.techById[id];
    if (!t || !t.civs.includes(civ) || !hasLitTreeNode(trees, civ, 't', id) || militaryTechAge(civ, id, t.age) > age) return [];
    return [{ id, zh: t.zh }];
  });
}

export function availableSiegeUnitsForCiv(
  core: Core, trees: Trees, civ: string, age: StrategyAge, extraUnitId?: number | null,
): readonly { id: number; zh: string; supported: boolean }[] {
  const seen = new Set<number>();
  const out: { id: number; zh: string; supported: boolean }[] = [];
  const push = (id: number) => {
    if (seen.has(id) || !isSiegeUnitTrainable(core, trees, civ, id, age)) return;
    const u = core.unitById[id];
    if (!u) return;
    seen.add(id);
    out.push({ id, zh: u.zh, supported: id !== 440 && id !== 280 && id !== 1904 });
  };
  for (const id of CASTLE_SIEGE_UNIT_OPTIONS) push(id);
  if (extraUnitId !== undefined && extraUnitId !== null) push(extraUnitId);
  return out;
}

export function expandCastleDropTechPrereqs(
  core: Core, trees: Trees, civ: string, age: StrategyAge, ids: readonly number[], allowedSet?: ReadonlySet<number>,
): { readonly expanded: number[]; readonly invalidIds: number[] } {
  const allowed = allowedSet ?? new Set([
    ...availableCastleDropTechsForCiv(core, trees, civ, age, 'wood').map((t) => t.id),
    ...availableCastleDropTechsForCiv(core, trees, civ, age, 'farm').map((t) => t.id),
    ...availableCastleDropTechsForCiv(core, trees, civ, age, 'gold').map((t) => t.id),
    ...availableCastleDropTechsForCiv(core, trees, civ, age, 'stone').map((t) => t.id),
  ]);
  const out = new Set<number>();
  const invalid = new Set<number>();
  const visit = (id: number) => {
    if (out.has(id) || invalid.has(id)) return;
    const t = core.techById[id];
    if (!t || !t.civs.includes(civ) || !hasLitTreeNode(trees, civ, 't', id) || productionTechAge(t, civ) > age || !allowed.has(id)) {
      invalid.add(id);
      return;
    }
    if (t.pre !== null && t.pre !== undefined) {
      visit(t.pre);
      if (invalid.has(t.pre)) { invalid.add(id); return; }
    }
    out.add(id);
  };
  for (const id of ids) visit(id);
  return { expanded: [...out].sort((a, b) => a - b), invalidIds: [...invalid].sort((a, b) => a - b) };
}

export function sanitizeArenaCastleDropForCivOrAge(
  prev: ArenaCastleDropState, prevCiv: string, nextCiv: string, nextAge: StrategyAge, core: Core, trees: Trees,
): { readonly state: ArenaCastleDropState; readonly removedLabels: readonly string[] } {
  const removed: string[] = [];
  const validRange = new Set(availableRangeTechsForCiv(core, trees, nextCiv, nextAge).map((t) => t.id));
  const rt = prev.rt.filter((id) => validRange.has(id));
  if (!(prevCiv !== nextCiv && prev.rt.length === 0) && rt.length !== prev.rt.length) removed.push('射程科技');
  const finalRt = prevCiv !== nextCiv && prev.rt.length > 0 && rt.length === 0
    ? defaultRangeTechsForCiv(core, trees, nextCiv, nextAge) : rt;
  const validCt = new Set(availableCastleDropTechsForCiv(core, trees, nextCiv, nextAge, prev.task).map((t) => t.id));
  const ct = prev.ct.filter((id) => validCt.has(id));
  if (ct.length !== prev.ct.length) removed.push('采集与移速科技');
  let su = prev.su;
  if (!isSiegeUnitTrainable(core, trees, nextCiv, su, nextAge)) {
    su = defaultSiegeUnitForCiv(core, trees, nextCiv, nextAge);
    removed.push('攻城单位');
  }
  return { state: { ...prev, rt: finalRt, ct, su }, removedLabels: removed };
}

export function parseArenaCastleDropQuery(
  sp: URLSearchParams, core: Core, trees: Trees, civ: string, age: StrategyAge,
): { state: ArenaCastleDropState; invalidFields: StrategyInvalidField[]; droppedNotices: string[] } {
  const def = createDefaultArenaCastleDropState(core, trees, civ, age);
  const invalid: StrategyInvalidField[] = [];
  const readOne = (k: string, label: string, fieldId?: string): string | null => {
    const vals = sp.getAll(k);
    if (vals.length === 0) return null;
    if (vals.length > 1) { invalid.push({ param: k, ...(fieldId ? { fieldId } : {}), label, reason: `参数 ${k} 重复。` }); return null; }
    const v = vals[0] ?? '';
    if (!v.trim()) { invalid.push({ param: k, ...(fieldId ? { fieldId } : {}), label, reason: `参数 ${k} 不能为空。` }); return null; }
    return v;
  };
  for (const k of new Set(sp.keys())) {
    if (COMMON_QUERY_KEYS.has(k)) continue;
    if (!CASTLE_OWN_KEY_SET.has(k)) invalid.push({ param: k, label: k, reason: `参数 ${k} 不适用于本专题。` });
  }
  let from = def.from;
  const rawFrom = readOne('from', '村民出发点');
  if (rawFrom !== null) {
    if (rawFrom === 'tc' || rawFrom === 'gate') from = rawFrom;
    else invalid.push({ param: 'from', label: '村民出发点', reason: `无效出发点 ${rawFrom}。` });
  }
  let tier = def.tier;
  const rawTier = readOne('tier', '距离分位');
  if (rawTier !== null) {
    if (rawTier === 'min' || rawTier === 'typical' || rawTier === 'max') tier = rawTier;
    else invalid.push({ param: 'tier', label: '距离分位', reason: `无效分位 ${rawTier}。` });
  }
  let builders = def.builders;
  const rawB = readOne('b', '施工村民', 'cd-builders');
  if (rawB !== null) {
    const n = parseIntInRange(rawB, 1, 200);
    if (n !== null) builders = n;
    else invalid.push({ param: 'b', fieldId: 'cd-builders', label: '施工村民', reason: '施工人数须为 1 至 200 的整数。' });
  }
  let task = def.task;
  const rawTask = readOne('task', '原采集任务', 'cd-task');
  if (rawTask !== null) {
    if (rawTask === 'wood' || rawTask === 'farm' || rawTask === 'gold' || rawTask === 'stone' || rawTask === 'none') task = rawTask;
    else invalid.push({ param: 'task', fieldId: 'cd-task', label: '原采集任务', reason: `无效采集任务 ${rawTask}（请使用 wood/farm/gold/stone/none）。` });
  }
  let wk = def.wk;
  const rawWk = readOne('wk', '木金石步距', 'cd-walk');
  if (rawWk !== null) {
    const n = parseTileStep(rawWk);
    if (n !== null) wk = n;
    else invalid.push({ param: 'wk', fieldId: 'cd-walk', label: '木金石步距', reason: '步距须为 0–10 格且最多 3 位小数。' });
  }
  let fm = def.fm;
  const rawFm = readOne('fm', '农田步距', 'cd-farm');
  if (rawFm !== null) {
    const n = parseTileStep(rawFm);
    if (n !== null) fm = n;
    else invalid.push({ param: 'fm', fieldId: 'cd-farm', label: '农田步距', reason: '农田步距须为 0–10 格且最多 3 位小数。' });
  }
  let sb = def.sb;
  const rawSb = readOne('sb', '墙外退距', 'cd-setback');
  if (rawSb !== null) {
    const n = parseNonNeg(rawSb);
    if (n !== null) sb = n;
    else invalid.push({ param: 'sb', fieldId: 'cd-setback', label: '墙外退距', reason: '格数须为 0–100。' });
  }
  let ct: number[] = [];
  const rawCt = readOne('ct', '采集与移速科技');
  if (rawCt !== null) {
    const parsed = parseTechCsv(rawCt);
    if (parsed === null) invalid.push({ param: 'ct', label: '采集与移速科技', reason: `无效科技列表 ${rawCt}。` });
    else {
      const { expanded, invalidIds } = expandCastleDropTechPrereqs(core, trees, civ, age, parsed);
      if (invalidIds.length > 0) invalid.push({ param: 'ct', label: '采集与移速科技', reason: `当前文明或时代不可用科技或其前置：${invalidIds.join('、')}。` });
      ct = expanded;
    }
  }
  let gp: MapEnemyGoldPosition = def.gp;
  const rawGp = readOne('gp', '目标主金朝向');
  if (rawGp !== null) {
    if (rawGp === 'front') gp = 'forward';
    else if (rawGp === 'unknown' || rawGp === 'forward' || rawGp === 'back') gp = rawGp;
    else invalid.push({ param: 'gp', label: '目标主金朝向', reason: `无效主金朝向 ${rawGp}。` });
  }
  let rt: number[] = [...def.rt];
  const rawRt = readOne('rt', '射程科技');
  if (rawRt !== null) {
    const parsed = parseTechCsv(rawRt);
    if (parsed === null) invalid.push({ param: 'rt', label: '射程科技', reason: `无效射程科技 ${rawRt}。` });
    else {
      const allowedRt = new Set(availableRangeTechsForCiv(core, trees, civ, age).map((t) => t.id));
      const badRt = parsed.filter((id) => !allowedRt.has(id));
      if (badRt.length > 0) invalid.push({ param: 'rt', label: '射程科技', reason: `当前文明或时代不可用射程科技：${badRt.join('、')}。` });
      else if (parsed.includes(200) && !parsed.includes(199)) invalid.push({ param: 'rt', label: '射程科技', reason: '锥子箭须先研究前置科技箭羽。' });
      rt = parsed.filter((id) => allowedRt.has(id));
    }
  }
  let su = def.su;
  const rawSu = readOne('su', '攻城单位', 'cd-siege-unit');
  if (rawSu !== null) {
    const id = parseIntInRange(rawSu, 1, 100_000);
    if (id !== null && core.unitById[id]) {
      if (!isSiegeUnitTrainable(core, trees, civ, id, age)) {
        invalid.push({ param: 'su', fieldId: 'cd-siege-unit', label: '攻城单位', reason: `当前文明或时代无法训练 ${core.unitById[id]!.zh}。` });
      } else su = id;
    } else invalid.push({ param: 'su', fieldId: 'cd-siege-unit', label: '攻城单位', reason: `无效攻城单位 ${rawSu}。` });
  }
  let sn = def.sn;
  const rawSn = readOne('sn', '攻城数量', 'cd-siege-qty');
  if (rawSn !== null) {
    const n = parseIntInRange(rawSn, 1, 40);
    if (n !== null) sn = n;
    else invalid.push({ param: 'sn', fieldId: 'cd-siege-qty', label: '攻城数量', reason: '请输入 1–40 的整数。' });
  }
  return { state: { from, tier, builders, task, wk, fm, sb, ct, gp, rt, su, sn }, invalidFields: invalid, droppedNotices: [] };
}

export function encodeArenaCastleDropQuery(
  state: ArenaCastleDropState, core: Core, trees: Trees, civ: string, age: StrategyAge,
): Record<string, string | undefined> {
  const defRt = defaultRangeTechsForCiv(core, trees, civ, age).sort((a, b) => a - b).join(',');
  const normRt = [...new Set(state.rt)].sort((a, b) => a - b).join(',');
  const defSu = defaultSiegeUnitForCiv(core, trees, civ, age);
  const effCt = state.ct.length ? expandCastleDropTechPrereqs(core, trees, civ, age, state.ct).expanded : [];
  return {
    from: state.from !== 'tc' ? state.from : undefined,
    tier: state.tier !== 'typical' ? state.tier : undefined,
    b: state.builders !== 8 ? String(state.builders) : undefined,
    task: state.task !== 'wood' ? state.task : undefined,
    wk: state.wk !== 3 ? fmtPlainDec(state.wk) : undefined,
    fm: state.fm !== 0 ? fmtPlainDec(state.fm) : undefined,
    sb: state.sb !== 0 ? fmtPlainDec(state.sb) : undefined,
    ct: effCt.length ? effCt.join(',') : undefined,
    gp: state.gp === 'forward' ? undefined : state.gp,
    rt: normRt === '' ? 'none' : normRt !== defRt ? normRt : undefined,
    su: state.su !== defSu ? String(state.su) : undefined,
    sn: state.sn !== 1 ? String(state.sn) : undefined,
  };
}

/** 按键增量补丁，绝不洗掉无关坏参。 */
export function patchArenaCastleDropQuery(
  currentSp: URLSearchParams,
  nextState: ArenaCastleDropState,
  changedKeys: readonly (typeof CASTLE_OWN_QUERY_KEYS)[number][],
  core: Core, trees: Trees, civ: string, age: StrategyAge,
): URLSearchParams {
  const nextSp = new URLSearchParams(currentSp);
  const enc = encodeArenaCastleDropQuery(nextState, core, trees, civ, age);
  for (const k of changedKeys) {
    const val = enc[k];
    if (val === undefined) nextSp.delete(k);
    else nextSp.set(k, val);
  }
  return nextSp;
}

/** 增量切换文明：保留仍可用的合法 su，否则经 defaultSiegeUnitForCiv 重选；保留无关坏参。 */
export function patchArenaCastleDropCiv(
  currentSp: URLSearchParams, nextCiv: string, age: StrategyAge, core: Core, trees: Trees,
): { readonly nextSp: URLSearchParams; readonly removedLabels: readonly string[] } {
  const nextSp = new URLSearchParams(currentSp);
  const removed: string[] = [];
  nextSp.set('civ', nextCiv);

  const rtVals = nextSp.getAll('rt');
  if (rtVals.length === 1 && rtVals[0] && rtVals[0] !== 'none') {
    const parsed = parseTechCsv(rtVals[0]);
    if (parsed !== null) {
      const allowed = new Set(availableRangeTechsForCiv(core, trees, nextCiv, age).map((t) => t.id));
      const kept = parsed.filter((id) => allowed.has(id));
      if (kept.length !== parsed.length) removed.push('射程科技');
      if (kept.length > 0) nextSp.set('rt', kept.join(','));
      else nextSp.delete('rt');
    }
  }
  const ctVals = nextSp.getAll('ct');
  if (ctVals.length === 1 && ctVals[0] && ctVals[0] !== 'none') {
    const parsed = parseTechCsv(ctVals[0]);
    if (parsed !== null) {
      const { expanded, invalidIds } = expandCastleDropTechPrereqs(core, trees, nextCiv, age, parsed);
      if (invalidIds.length > 0) removed.push('采集与移速科技');
      if (expanded.length > 0) nextSp.set('ct', expanded.join(','));
      else nextSp.delete('ct');
    }
  }
  const suVals = nextSp.getAll('su');
  if (suVals.length === 1 && suVals[0]) {
    const id = parseIntInRange(suVals[0], 1, 100_000);
    if (id !== null && core.unitById[id]) {
      const defSu = defaultSiegeUnitForCiv(core, trees, nextCiv, age);
      if (!isSiegeUnitTrainable(core, trees, nextCiv, id, age)) {
        nextSp.delete('su');
        removed.push('攻城单位');
      } else if (id === defSu) {
        nextSp.delete('su');
      }
    }
  }
  return { nextSp, removedLabels: removed };
}

/** 增量切换时代：仅清理失效合法 rt/ct/su，保留无关坏参。 */
export function patchArenaCastleDropAge(
  currentSp: URLSearchParams, nextAge: StrategyAge, civ: string, core: Core, trees: Trees,
): { readonly nextSp: URLSearchParams; readonly removedLabels: readonly string[] } {
  const nextSp = new URLSearchParams(currentSp);
  const removed: string[] = [];
  if (nextAge === 3) nextSp.delete('age');
  else nextSp.set('age', String(nextAge));

  const rtVals = nextSp.getAll('rt');
  if (rtVals.length === 1 && rtVals[0] && rtVals[0] !== 'none') {
    const parsed = parseTechCsv(rtVals[0]);
    if (parsed !== null) {
      const allowed = new Set(availableRangeTechsForCiv(core, trees, civ, nextAge).map((t) => t.id));
      const kept = parsed.filter((id) => allowed.has(id));
      if (kept.length !== parsed.length) removed.push('射程科技');
      if (kept.length > 0) nextSp.set('rt', kept.join(','));
      else nextSp.delete('rt');
    }
  }
  const ctVals = nextSp.getAll('ct');
  if (ctVals.length === 1 && ctVals[0] && ctVals[0] !== 'none') {
    const parsed = parseTechCsv(ctVals[0]);
    if (parsed !== null) {
      const { expanded, invalidIds } = expandCastleDropTechPrereqs(core, trees, civ, nextAge, parsed);
      if (invalidIds.length > 0) removed.push('采集与移速科技');
      if (expanded.length > 0) nextSp.set('ct', expanded.join(','));
      else nextSp.delete('ct');
    }
  }
  const suVals = nextSp.getAll('su');
  if (suVals.length === 1 && suVals[0]) {
    const id = parseIntInRange(suVals[0], 1, 100_000);
    if (id !== null && core.unitById[id] && !isSiegeUnitTrainable(core, trees, civ, id, nextAge)) {
      nextSp.delete('su');
      removed.push('攻城单位');
    }
  }
  return { nextSp, removedLabels: removed };
}

/** 独立内建实闭石城门 64 攻击秒数计算（仅由 supported 门控调用，支持 +377 引擎校验）。 */
export function computeGate64BreachSeconds(
  core: Core, trees: Trees, unitId: number, civ: string, age: StrategyAge,
  appliedTechIds: readonly number[], count: number, targetHp: number,
): number | null {
  const u = core.unitById[unitId];
  if (!u || count < 1 || !Number.isFinite(targetHp) || targetHp <= 0) return null;
  const simCtx = makeSimContext(core.techs, trees);
  const stats = simulate(simCtx, u, civ, age, new Set(appliedTechIds), new Set());
  const atkMap: Record<number, number> = {};
  for (const [lbl, amt] of u.atks ?? []) {
    const cid = ATK_CLASS_BY_LABEL[lbl];
    if (cid !== undefined) atkMap[cid] = amt;
  }
  atkMap[mainAttackType(u) === '穿刺' ? 3 : 4] = stats.atk;
  for (const [lbl, val] of Object.entries(stats.bonus)) {
    const cid = ATK_CLASS_BY_LABEL[lbl];
    if (cid !== undefined) atkMap[cid] = val;
  }
  let rawDmg = 0;
  for (const [k, arm] of Object.entries(CASTLE_DROP_GATE_64_ARMS)) {
    const cid = Number(k);
    if (atkMap[cid] !== undefined) rawDmg += Math.max(0, atkMap[cid]! - arm);
  }
  const damage = Math.max(1, Math.round(rawDmg));
  const hits = Math.ceil(targetHp / damage);
  const volleys = Math.ceil(hits / count);
  const rof = stats.rof > 0 ? stats.rof : u.rof;
  return (volleys - 1) * rof;
}

function walkableMetric(raw: DistanceMetric): DistanceMetric {
  if (raw.status !== 'known') return raw;
  return raw.walkableCompanion?.range
    ? { ...raw, range: raw.walkableCompanion.range, measurementBasis: 'walkable_path_bfs' }
    : raw;
}

export interface ArenaCastleDropLedger {
  readonly forwardDrop: ForwardDropLedgerResult;
  readonly travelTierSeconds: number | null;
  readonly totalTierSeconds: number | null;
  readonly stoneSharePct: number | null;
  readonly rangeCoverage: RangeCoverageResult;
  readonly goldExposure: { readonly forwardCount: number; readonly totalSpawns: number; readonly forwardRatioPct: number; readonly within10Count: number; readonly within10Total: number } | null;
  readonly breachWall: BreachLedgerResult;
  readonly breachGate: BreachLedgerResult;
  readonly breachGate64Seconds: number | null;
  readonly workshopTravelUnknown: boolean;
  readonly travelMetricUsed: DistanceMetric | null;
}

export function computeArenaCastleDropLedger(
  state: ArenaCastleDropState, _size: MapMatchSize, civ: string, age: StrategyAge,
  model: MapPhysicalModel | null, core: Core, trees: Trees,
): ArenaCastleDropLedger {
  const analysisCtx = createMapAnalysisContext(core, trees);
  const unknownDist: DistanceMetric = {
    status: 'unknown', range: null, unit: 'tiles', reason: '地图物理数据尚未加载。',
    provenance: { kind: 'unknown', version: 'DE Update 188329', sourceRef: 'pending', unit: 'tiles', conditions: '', summary: '地图物理数据缺失。' },
  };
  const travelRaw = model ? (state.from === 'tc' ? model.distances.ownTcToEnemyWallTiles : model.distances.ownGateToEnemyGateTiles) : unknownDist;
  const travelMetric = model ? walkableMetric(travelRaw) : unknownDist;
  const forwardDrop = calculateForwardDropLedger(analysisCtx, {
    civ, age, buildingId: 82, builders: state.builders, travelDistance: travelMetric,
    hasTownCenter: true, techIds: state.ct, originalTask: taskParamToConstructionTask(state.task),
    gatherWalkTiles: state.wk, gatherFarmTiles: state.fm, baselineBuilders: 1,
  });
  const travelTierSeconds = forwardDrop.travelSeconds ? forwardDrop.travelSeconds[state.tier] : null;
  const totalTierSeconds = forwardDrop.totalSeconds ? forwardDrop.totalSeconds[state.tier] : null;
  const insideStoneTotal = model ? model.zones.inside.stone.clusters.reduce((s, c) => s + c.tiles * model.zones.inside.stone.perTileAmount, 0) : 1750;
  const stoneUsed = forwardDrop.effectiveBuildingCost?.Stone ?? 0;
  const stoneSharePct = insideStoneTotal > 0 && stoneUsed > 0 ? (stoneUsed / insideStoneTotal) * 100 : null;

  const targetGoldMetric: DistanceMetric = state.gp === 'forward' && model
    ? model.distances.mainGoldToWallTiles
    : {
        status: 'unknown', range: null, unit: 'tiles',
        reason: state.gp === 'back' ? '朝后主金缺少可用隔墙距离，无法判定覆盖。改看朝前主金可查看参考。' : '主金朝向未知，暂无法判定覆盖。',
        provenance: { kind: 'unknown', version: 'DE Update 188329', sourceRef: 'gold_pos', unit: 'tiles', conditions: '', summary: '主金朝向未前置。' },
      };
  const rangeCoverage = evaluateRangeCoverage(analysisCtx, {
    buildingId: 82, civ, age, techIds: state.rt, targetDistanceInsideWall: targetGoldMetric,
    wallThicknessTiles: 1, wallExternalSetbackTiles: state.sb,
  });
  const goldExposure = model?.goldExposureStats && model.enclosureProfile
    ? {
        forwardCount: model.goldExposureStats.sectorCounts.forward,
        totalSpawns: model.goldExposureStats.totalSpawns,
        forwardRatioPct: (model.goldExposureStats.sectorRatios.forward ?? 0) * 100,
        within10Count: model.enclosureProfile.frontGoldWithin10Ratio.count,
        within10Total: model.enclosureProfile.frontGoldWithin10Ratio.total,
      }
    : null;

  const workshopDist = model ? model.distances.forwardWorkshopToEnemyWallTiles : unknownDist;
  const workshopTravelUnknown = workshopDist.status === 'unknown';
  // 纯通用建筑口径：defenderCiv 固定传 ''，出站 #/siege 自动省略 dciv。
  const breachWall = calculateBreachLedger(analysisCtx, {
    attackerCiv: civ, attackerAge: age, defenderCiv: '', defenderAge: age,
    targetBuildingId: 117, unitId: state.su, count: state.sn, travelDistance: workshopDist, attackerTechIds: state.ct,
  });
  const breachGate = calculateBreachLedger(analysisCtx, {
    attackerCiv: civ, attackerAge: age, defenderCiv: '', defenderAge: age,
    targetBuildingId: 487, unitId: state.su, count: state.sn, travelDistance: workshopDist, attackerTechIds: state.ct,
  });
  // P1-2 严格门控：仅 supported + verified + siegeConfig !== null + targetHp !== null 才计算实闭门 64 副注。
  const breachGate64Seconds =
    breachGate.breachStatus === 'supported' &&
    breachGate.siegeResult?.verified === true &&
    breachGate.siegeConfig !== null &&
    breachGate.targetHp !== null
      ? computeGate64BreachSeconds(core, trees, state.su, civ, age, breachGate.appliedSiegeTechIds, state.sn, breachGate.targetHp)
      : null;

  return {
    forwardDrop, travelTierSeconds, totalTierSeconds, stoneSharePct, rangeCoverage, goldExposure,
    breachWall, breachGate, breachGate64Seconds, workshopTravelUnknown, travelMetricUsed: model ? travelMetric : null,
  };
}
