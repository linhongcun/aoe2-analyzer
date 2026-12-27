/**
 * 竞技场圣物专题纯单方路由状态、原子补丁与无损编解码（issue 2665）。
 * 零 relicIncome 依赖，供壳层与适配器按需调用；严格保留 10 私有键并拦截 14 退役旧键。
 */
import { civByEn, type Core } from '../data';
import { availableUnitAge, hasLitTreeNode, militaryTechAge, treeNodeEarliestAge } from './availabilityAge';
import type { DistanceTier, MapMatchSize, MapPhysicalModel } from './mapModelTypes';
import { makeSimContext, simTechs } from './simulator';
import type { StrategyAge, StrategyInvalidField } from './strategyRoute';
import type { Trees } from './types';

export type RelicMetricMode = 'straight' | 'walk';
export type RelicDistSlot = 'nearest' | 'median' | 'farthest';
export type RelicCarrierUnitId = 125 | 775 | 1811;

export interface RelicEscortSpec { readonly unitId: number; readonly qty: number; }
export interface ArenaRelicsState {
  readonly metric: RelicMetricMode; readonly dist: RelicDistSlot; readonly tier: DistanceTier;
  readonly own: number; readonly minutes: number;
  readonly c: 1 | 2; readonly cu: RelicCarrierUnitId;
  readonly t: readonly number[]; readonly e: RelicEscortSpec | null; readonly gtr: boolean;
}

export const RELIC_OWN_QUERY_KEYS = ['metric', 'dist', 'tier', 'own', 'min', 'c', 'cu', 't', 'e', 'gtr'] as const;
export const RELIC_RETIRED_QUERY_KEYS = ['ca', 'cb', 'cua', 'cub', 'ta', 'tb', 'ea', 'eb', 'gift', 'gtra', 'gtrb', 'atha', 'athb', 'ath'] as const;

const COMMON_QUERY_KEYS: ReadonlySet<string> = new Set(['map', 'topic', 'size', 'civ', 'opp', 'age']);
const RELIC_OWN_KEY_SET: ReadonlySet<string> = new Set(RELIC_OWN_QUERY_KEYS);
const DEFAULT_MINUTES = 30;
const MAX_MINUTES = 1_000_000;
const DEC_RE = /^\d+(?:\.\d+)?$/;

export function formatPlainDecimal(n: number): string {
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

export function defaultCarrierForCiv(civ: string): RelicCarrierUnitId {
  return civ === 'Spanish' ? 775 : civ === 'Armenians' ? 1811 : 125;
}
export function availableCarriersForCiv(civ: string): readonly RelicCarrierUnitId[] {
  return civ === 'Spanish' ? [775, 125] : civ === 'Armenians' ? [1811, 125] : [125];
}
export function allowedRelicTechIdsForCarrier(civ: string, carrierId: RelicCarrierUnitId): ReadonlySet<number> {
  if (carrierId === 775) return new Set([39, 435, 81, 82, 80, 231, 252, 230, 492]);
  if (carrierId === 1811) return new Set([215, 252, 921]);
  return new Set(civ === 'Hindustanis' ? [231, 252, 230, 492, 506] : [231, 252, 230, 492]);
}

export function isRelicTechUsable(core: Core, trees: Trees, civ: string, techId: number, age: StrategyAge): boolean {
  const t = core.techById[techId];
  return Boolean(t && t.civs.includes(civ) && hasLitTreeNode(trees, civ, 't', techId) && militaryTechAge(civ, techId, t.age) <= age);
}

export function isRelicUnitUsable(core: Core, trees: Trees, civ: string, unitId: number, age: StrategyAge): boolean {
  const u = core.unitById[unitId];
  return Boolean(u && u.civs.includes(civ) && hasLitTreeNode(trees, civ, 'u', unitId) && availableUnitAge(civ, unitId, u.age, treeNodeEarliestAge(trees, civ, 'u', unitId)) <= age);
}

/** 圣物专题科技候选项、路由校验与换文明清理的单一真源。 */
export function getRelicAllowedTechIds(
  core: Core, trees: Trees, civ: string, age: StrategyAge, carrierId: RelicCarrierUnitId, opts?: { readonly includeGtr?: boolean },
): ReadonlySet<number> {
  const unit = core.unitById[carrierId];
  if (!unit) return new Set();
  const simIds = simTechs(makeSimContext(core.techs, trees), unit, civ)
    .filter((item) => item.t.age <= age && militaryTechAge(civ, item.t.id, item.t.age) <= age)
    .map((item) => item.t.id);
  const extras = carrierId === 775 ? [39, 435, 81, 82, 80, 231, 252, 230, 492] : carrierId === 1811 ? [215, 252, 921] : [231, 252, 230, 492];
  const out = new Set<number>();
  for (const id of [...simIds, ...extras]) {
    if (id === 506 && !opts?.includeGtr) continue;
    if (isRelicTechUsable(core, trees, civ, id, age)) out.add(id);
  }
  if (opts?.includeGtr && civ === 'Hindustanis' && age >= 3 && isRelicTechUsable(core, trees, civ, 506, age)) out.add(506);
  return out;
}

export function basePoolForSize(size: MapMatchSize, model: MapPhysicalModel | null): number {
  return model ? model.zones.center.relicCount : size === '1v1' ? 5 : size === '2v2' ? 7 : size === '3v3' ? 8 : 9;
}
export function defaultOwnCount(size: MapMatchSize, pool: number): number {
  return size === '1v1' ? Math.min(3, pool) : Math.ceil(pool / 2);
}
export function createDefaultArenaRelicsState(size: MapMatchSize, model: MapPhysicalModel | null, civ: string): ArenaRelicsState {
  const pool = basePoolForSize(size, model);
  return {
    metric: size === '1v1' ? 'straight' : 'walk', dist: 'nearest', tier: 'typical',
    own: defaultOwnCount(size, pool), minutes: DEFAULT_MINUTES, c: 1,
    cu: defaultCarrierForCiv(civ), t: [], e: null, gtr: false,
  };
}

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

export interface RelicQueryContext {
  readonly core?: Core;
  readonly trees?: Trees;
  readonly age?: StrategyAge;
}

/** 原子切换文明或时代时清理失效的载体、科技、护送与大干道（issue 2665）。 */
export function sanitizeArenaRelicsForCivOrAge(
  prev: ArenaRelicsState, prevCiv: string, nextCiv: string, nextAge: StrategyAge, core: Core, trees: Trees,
): { readonly state: ArenaRelicsState; readonly removedLabels: readonly string[] } {
  const removed: string[] = [];
  const availCarriers = availableCarriersForCiv(nextCiv);
  const cu = availCarriers.includes(prev.cu) ? prev.cu : defaultCarrierForCiv(nextCiv);
  if (cu !== prev.cu) removed.push('己方载体');

  const allowed = getRelicAllowedTechIds(core, trees, nextCiv, nextAge, cu, { includeGtr: true });
  const prevNoGtr = prev.t.filter((id) => id !== 506);
  const keptNoGtr = prevCiv !== nextCiv && cu !== prev.cu ? [] : prevNoGtr.filter((id) => allowed.has(id));
  if (keptNoGtr.length !== prevNoGtr.length) removed.push('己方科技');

  let e: RelicEscortSpec | null = prev.e;
  if (e && !isRelicUnitUsable(core, trees, nextCiv, e.unitId, nextAge)) {
    e = null;
    removed.push('己方护送');
  }
  const hadGtr = prev.gtr || prev.t.includes(506);
  const gtr = nextCiv === 'Hindustanis' && nextAge >= 3 ? hadGtr : false;
  if (hadGtr && !gtr) removed.push('大干道');

  return { state: { ...prev, cu, t: keptNoGtr, e, gtr }, removedLabels: removed };
}

export function parseArenaRelicsQuery(
  sp: URLSearchParams, size: MapMatchSize, model: MapPhysicalModel | null, civ: string, ctx?: RelicQueryContext,
): { state: ArenaRelicsState; invalidFields: StrategyInvalidField[]; droppedNotices: string[] } {
  const def = createDefaultArenaRelicsState(size, model, civ);
  const pool = basePoolForSize(size, model);
  const invalid: StrategyInvalidField[] = [];
  const dropped: string[] = [];
  const { age, core, trees } = ctx ?? {};

  const readOne = (k: string, label: string, fieldId?: string): string | null => {
    const vals = sp.getAll(k);
    if (vals.length === 0) return null;
    if (vals.length > 1) { invalid.push({ param: k, ...(fieldId ? { fieldId } : {}), label, reason: `参数 ${k} 重复。` }); return null; }
    const v = vals[0] ?? '';
    if (!v.trim()) { invalid.push({ param: k, ...(fieldId ? { fieldId } : {}), label, reason: `参数 ${k} 不能为空。` }); return null; }
    return v;
  };

  for (const k of new Set(sp.keys())) {
    if (!COMMON_QUERY_KEYS.has(k) && !RELIC_OWN_KEY_SET.has(k)) {
      invalid.push({ param: k, label: k, reason: `参数 ${k} 不适用于本专题。` });
    }
  }

  let metric = def.metric;
  const rawMetric = readOne('metric', '距离口径');
  if (rawMetric !== null) {
    if (rawMetric === 'straight' || rawMetric === 'walk') {
      if (size !== '1v1' && rawMetric === 'straight') { metric = 'walk'; dropped.push('团战仅提供可通行距离。'); }
      else metric = rawMetric;
    } else invalid.push({ param: 'metric', label: '距离口径', reason: `无效距离口径 ${rawMetric}。` });
  }

  let dist = def.dist;
  const rawDist = readOne('dist', '圣物远近');
  if (rawDist !== null) {
    if (rawDist === 'nearest' || rawDist === 'median' || rawDist === 'farthest') dist = rawDist;
    else invalid.push({ param: 'dist', label: '圣物远近', reason: `无效圣物档位 ${rawDist}。` });
  }

  let tier = def.tier;
  const rawTier = readOne('tier', '距离分位');
  if (rawTier !== null) {
    if (rawTier === 'min' || rawTier === 'typical' || rawTier === 'max') tier = rawTier;
    else invalid.push({ param: 'tier', label: '距离分位', reason: `无效分位 ${rawTier}。` });
  }

  let own = def.own;
  const rawOwn = readOne('own', '墙外分配', 'relic-own');
  if (rawOwn !== null) {
    const n = parsePosInt(rawOwn, 0, pool);
    if (n !== null) own = n;
    else invalid.push({ param: 'own', fieldId: 'relic-own', label: '墙外分配', reason: `请输入 0–${pool} 件的整数。` });
  }

  let minutes = def.minutes;
  const rawMin = readOne('min', '持有时间', 'relic-minutes');
  if (rawMin !== null) {
    const num = Number(rawMin);
    if (DEC_RE.test(rawMin) && Number.isFinite(num) && num >= 0 && num <= MAX_MINUTES) minutes = num;
    else invalid.push({ param: 'min', fieldId: 'relic-minutes', label: '持有时间', reason: '请输入 0–1,000,000 分钟。' });
  }

  let c: 1 | 2 = def.c;
  const rawC = readOne('c', '出发人数');
  if (rawC !== null) {
    if (rawC === '1' || rawC === '2') c = Number(rawC) as 1 | 2;
    else invalid.push({ param: 'c', label: '出发人数', reason: '出发人数须为 1 或 2。' });
  }

  let cu: RelicCarrierUnitId = def.cu;
  const rawCu = readOne('cu', '圣物载体');
  if (rawCu !== null) {
    const id = parsePosInt(rawCu, 1, 9999);
    if (id !== 125 && id !== 775 && id !== 1811) invalid.push({ param: 'cu', label: '圣物载体', reason: `无效载体 ${rawCu}。` });
    else if (!availableCarriersForCiv(civ).includes(id)) invalid.push({ param: 'cu', label: '圣物载体', reason: `${civByEn(civ)?.zh ?? civ}不可训练该载体。` });
    else cu = id;
  }

  let tRaw: number[] = [];
  const rawT = readOne('t', '科技列表');
  if (rawT !== null) {
    const parsed = parseCsvIds(rawT);
    if (parsed === null) invalid.push({ param: 't', label: '科技列表', reason: `科技列表格式无效：${rawT}。` });
    else {
      const carrierAllowed = core && trees && age !== undefined
        ? getRelicAllowedTechIds(core, trees, civ, age, cu, { includeGtr: true })
        : allowedRelicTechIdsForCarrier(civ, cu);
      const wrongCarrier = parsed.filter((id) => !carrierAllowed.has(id));
      if (wrongCarrier.length > 0) {
        const zhNames = core ? wrongCarrier.map((id) => core.techById[id]?.zh ?? String(id)).join('、') : wrongCarrier.join('、');
        invalid.push({ param: 't', label: '科技列表', reason: `当前载体不适用科技：${zhNames}。` });
        tRaw = parsed.filter((id) => carrierAllowed.has(id));
      } else if (core && trees && age !== undefined) {
        const bad = parsed.filter((id) => !isRelicTechUsable(core, trees, civ, id, age));
        if (bad.length > 0) {
          invalid.push({ param: 't', label: '科技列表', reason: `${civByEn(civ)?.zh ?? civ}在当前时代无法研究科技：${bad.join('、')}。` });
          tRaw = parsed.filter((id) => isRelicTechUsable(core, trees, civ, id, age));
        } else {
          const idSet = new Set(parsed);
          const missingPre = parsed.filter((id) => {
            const pre = core.techById[id]?.pre;
            return pre !== null && pre !== undefined && (core.techById[pre]?.age ?? 0) >= 2 && isRelicTechUsable(core, trees, civ, pre, age) && !idSet.has(pre);
          });
          if (missingPre.length > 0) {
            invalid.push({ param: 't', label: '科技列表', reason: `科技缺少前置研究：${missingPre.map((id) => core.techById[id]?.zh ?? id).join('、')}。` });
          }
          tRaw = parsed;
        }
      } else tRaw = parsed;
    }
  }

  let e: RelicEscortSpec | null = null;
  const rawE = readOne('e', '护送单位', 'relic-escort-group');
  if (rawE !== null) {
    const parsed = parseEscort(rawE);
    if (!parsed) invalid.push({ param: 'e', fieldId: 'relic-escort-group', label: '护送单位', reason: `护送参数格式无效：${rawE}。` });
    else if (core && trees && age !== undefined && !isRelicUnitUsable(core, trees, civ, parsed.unitId, age)) {
      invalid.push({ param: 'e', fieldId: 'relic-escort-group', label: '护送单位', reason: `${civByEn(civ)?.zh ?? civ}在当前时代无法训练护送单位 ${core.unitById[parsed.unitId]?.zh ?? parsed.unitId}。` });
    } else e = parsed;
  }

  const rawGtr = readOne('gtr', '大干道');
  let gtrParam: boolean | null = null;
  if (rawGtr !== null) {
    if (rawGtr === '0' || rawGtr === '1') gtrParam = rawGtr === '1';
    else invalid.push({ param: 'gtr', label: '大干道', reason: '大干道须为 0 或 1。' });
  }
  const has506InT = tRaw.includes(506);
  let gtr = false;
  if (has506InT && gtrParam === false) invalid.push({ param: 'gtr', label: '大干道', reason: '参数 gtr=0 与科技列表中的大干道冲突。' });
  else gtr = (gtrParam ?? false) || has506InT;
  if (gtr && civ !== 'Hindustanis') invalid.push({ param: 'gtr', label: '大干道', reason: '仅印度斯坦可使用大干道。' });
  else if (gtr && age !== undefined && age < 3) invalid.push({ param: 'gtr', label: '大干道', reason: '大干道须到城堡时代方可研究。' });

  return {
    state: { metric, dist, tier, own, minutes, c, cu, t: tRaw.filter((id) => id !== 506), e, gtr: gtr && civ === 'Hindustanis' && (age === undefined || age >= 3) },
    invalidFields: invalid,
    droppedNotices: dropped,
  };
}

export function encodeArenaRelicsQuery(
  state: ArenaRelicsState, size: MapMatchSize, model: MapPhysicalModel | null, civ: string,
): Record<string, string | undefined> {
  const def = createDefaultArenaRelicsState(size, model, civ);
  const filteredT = [...new Set(state.t)].filter((id) => id !== 506).sort((a, b) => a - b);
  return {
    metric: state.metric !== def.metric ? state.metric : undefined,
    dist: state.dist !== def.dist ? state.dist : undefined,
    tier: state.tier !== def.tier ? state.tier : undefined,
    own: state.own !== def.own ? String(state.own) : undefined,
    min: state.minutes !== def.minutes ? formatPlainDecimal(state.minutes) : undefined,
    c: state.c !== def.c ? String(state.c) : undefined,
    cu: state.cu !== def.cu ? String(state.cu) : undefined,
    t: filteredT.length ? filteredT.join(',') : undefined,
    e: state.e ? `${state.e.unitId}:${state.e.qty}` : undefined,
    gtr: civ === 'Hindustanis' && (state.gtr || state.t.includes(506)) ? '1' : undefined,
  };
}

/** 仅在合并错误数为 0 时规范化有效非规范入站（t=506 / t=506&gtr=1 / 团战 metric=straight）。 */
export function canonicalizeArenaRelicsInboundSp(
  sp: URLSearchParams, size: MapMatchSize, civ: string, age: StrategyAge, hasAnyInvalid: boolean,
): { readonly nextSp: URLSearchParams; readonly droppedMetricNotice: string | null } | null {
  if (hasAnyInvalid) return null;
  let changed = false;
  let droppedMetricNotice: string | null = null;
  const nextSp = new URLSearchParams(sp);

  if (size !== '1v1') {
    const mVals = nextSp.getAll('metric');
    if (mVals.length === 1 && mVals[0] === 'straight') {
      nextSp.delete('metric');
      changed = true;
      droppedMetricNotice = '团战仅提供可通行距离。';
    }
  }
  if (civ === 'Hindustanis' && age >= 3) {
    const tVals = nextSp.getAll('t');
    if (tVals.length === 1 && tVals[0] && tVals[0] !== 'none') {
      const parsed = parseCsvIds(tVals[0]);
      if (parsed && parsed.includes(506)) {
        const rest = parsed.filter((id) => id !== 506);
        if (rest.length > 0) nextSp.set('t', rest.join(','));
        else nextSp.delete('t');
        nextSp.set('gtr', '1');
        changed = true;
      }
    }
  }
  return changed ? { nextSp, droppedMetricNotice } : null;
}

/** 按键增量更新圣物参数：gtr 与 t=506 原子联动，其余无关坏参原样保留。 */
export function patchArenaRelicsQuery(
  currentSp: URLSearchParams, nextState: ArenaRelicsState, changedKeys: readonly (typeof RELIC_OWN_QUERY_KEYS)[number][],
  size: MapMatchSize, model: MapPhysicalModel | null, civ: string,
): URLSearchParams {
  const nextSp = new URLSearchParams(currentSp);
  const enc = encodeArenaRelicsQuery(nextState, size, model, civ);
  const touched = new Set<string>(changedKeys);
  if (touched.has('gtr') || touched.has('t')) { touched.add('gtr'); touched.add('t'); }
  for (const k of touched) {
    const val = enc[k];
    if (val === undefined) nextSp.delete(k);
    else nextSp.set(k, val);
  }
  return nextSp;
}

function pruneRelicParamsForCivAndAge(
  nextSp: URLSearchParams,
  civ: string,
  age: StrategyAge,
  core: Core,
  trees: Trees,
  normalizeCu: boolean,
  prevInvalid: ReadonlySet<string>,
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
  // P1-1: 切换前 t/gtr 任一存在冲突、重复或坏值时原样保留，严禁自动清洗或重写 gtr=1。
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

/** 增量切换己方载体：cu 合法同值幂等；cu 非法可就地纠错；t/gtr 已有坏参时原样保留绝不清洗。 */
export function patchArenaRelicsCarrier(
  currentSp: URLSearchParams,
  nextCu: RelicCarrierUnitId,
  size: MapMatchSize,
  model: MapPhysicalModel | null,
  civ: string,
  age: StrategyAge,
  core: Core,
  trees: Trees,
): { readonly nextSp: URLSearchParams; readonly removedLabels: readonly string[]; readonly changed: boolean } {
  const prevInvalid = getPrevInvalidRelicParams(currentSp, civ, age, core, trees);
  const prevParsed = parseArenaRelicsQuery(currentSp, size, model, civ, { core, trees, age });
  // P2-1: 仅当 cu 本身无入站错误时，重复点击当前已选载体才幂等短路。
  if (nextCu === prevParsed.state.cu && !prevInvalid.has('cu')) {
    return { nextSp: new URLSearchParams(currentSp), removedLabels: [], changed: false };
  }
  const nextSp = new URLSearchParams(currentSp);
  if (nextCu === defaultCarrierForCiv(civ)) nextSp.delete('cu');
  else nextSp.set('cu', String(nextCu));

  const removedLabels: string[] = [];
  // P1-2: t 或 gtr 已有重复、冲突或非法值时仅更新 cu，原样保留两键及重复项交由解析器重新阻断。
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

/** 增量切换文明，仅清理原本合法但新文明失效的 cu/t/e/gtr，原样保留未修正坏参。 */
export function patchArenaRelicsCiv(
  currentSp: URLSearchParams, nextCiv: string, age: StrategyAge, core: Core, trees: Trees, prevCiv?: string,
): { readonly nextSp: URLSearchParams; readonly removedLabels: readonly string[] } {
  const effPrevCiv = prevCiv ?? currentSp.get('civ') ?? nextCiv;
  const prevInvalid = getPrevInvalidRelicParams(currentSp, effPrevCiv, age, core, trees);
  const nextSp = new URLSearchParams(currentSp);
  nextSp.set('civ', nextCiv);
  return { nextSp, removedLabels: pruneRelicParamsForCivAndAge(nextSp, nextCiv, age, core, trees, true, prevInvalid) };
}

/** 增量切换时代，仅清理原本合法但新时代失效的 t/e/gtr，原样保留未修正坏参。 */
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

/** 增量切换规模：先验原规模池合法性，越界/坏值原样保留 fail-closed。 */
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
