/**
 * 竞技场圣物专题纯单方路由状态、原子补丁与无损编解码（issue 2665 / issue 2681）。
 * 11 私有键含 dur 与兼容旧键 min；字符串级十进制无损解析，严禁 legacy-min 自动改址。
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
export type RelicDurationSource = 'default' | 'dur' | 'legacy-min';

export interface RelicEscortSpec { readonly unitId: number; readonly qty: number; }
export interface ArenaRelicsState {
  readonly metric: RelicMetricMode;
  readonly dist: RelicDistSlot;
  readonly tier: DistanceTier;
  readonly own: number;
  readonly minutes: number;
  readonly durationText: string;
  readonly durationSource: RelicDurationSource;
  readonly c: 1 | 2;
  readonly cu: RelicCarrierUnitId;
  readonly t: readonly number[];
  readonly e: RelicEscortSpec | null;
  readonly gtr: boolean;
}

export const RELIC_OWN_QUERY_KEYS = ['metric', 'dist', 'tier', 'own', 'dur', 'min', 'c', 'cu', 't', 'e', 'gtr'] as const;
export const RELIC_RETIRED_QUERY_KEYS = ['ca', 'cb', 'cua', 'cub', 'ta', 'tb', 'ea', 'eb', 'gift', 'gtra', 'gtrb', 'atha', 'athb', 'ath'] as const;

const COMMON_QUERY_KEYS: ReadonlySet<string> = new Set(['map', 'topic', 'size', 'civ', 'opp', 'age']);
const RELIC_OWN_KEY_SET: ReadonlySet<string> = new Set(RELIC_OWN_QUERY_KEYS);
const DEFAULT_MINUTES = 30;
const MAX_MINUTES = 1_000_000;
const STRICT_DEC_RE = /^(\d+)(?:\.(\d+))?$/;

export interface ParsedRelicDuration {
  readonly value: number;
  readonly canonicalText: string;
  readonly isDefault30: boolean;
}

/**
 * 字符串级十进制无损解析（issue 2681）：
 * 拒科学计数法、负号、空白与小数位 > 12；先判整数与小数规范位，拦截 1000000.000000000001 并保真 999999.999999999999。
 */
export function parseRelicDurationString(raw: string): ParsedRelicDuration | null {
  const m = STRICT_DEC_RE.exec(raw);
  if (!m) return null;
  const intRaw = m[1] ?? '';
  const fracRaw = m[2] ?? '';
  if (fracRaw.length > 12) return null;
  const intNorm = intRaw.replace(/^0+/, '') || '0';
  const fracNorm = fracRaw.replace(/0+$/, '');
  if (intNorm.length > 7) return null;
  const intNum = Number(intNorm);
  if (!Number.isSafeInteger(intNum) || intNum > MAX_MINUTES) return null;
  if (intNum === MAX_MINUTES && fracNorm.length > 0) return null;
  const canonicalText = fracNorm.length > 0 ? `${intNorm}.${fracNorm}` : intNorm;
  const value = Number(canonicalText);
  if (!Number.isFinite(value) || value < 0 || value > MAX_MINUTES) return null;
  return {
    value,
    canonicalText,
    isDefault30: intNum === DEFAULT_MINUTES && fracNorm.length === 0,
  };
}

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
    metric: size === '1v1' ? 'straight' : 'walk',
    dist: 'nearest',
    tier: 'typical',
    own: defaultOwnCount(size, pool),
    minutes: DEFAULT_MINUTES,
    durationText: String(DEFAULT_MINUTES),
    durationSource: 'default',
    c: 1,
    cu: defaultCarrierForCiv(civ),
    t: [],
    e: null,
    gtr: false,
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

/** 原子切换文明或时代时清理失效的载体、科技、护送与大干道（与比较表投影共用）。 */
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

/** 供 56 国比较表与点击代入共享的合法投影函数（保持表行 == 点入后 Hero）。 */
export function projectRelicsStateForCiv(
  state: ArenaRelicsState, prevCiv: string, targetCiv: string, age: StrategyAge, core: Core, trees: Trees,
): ArenaRelicsState {
  if (targetCiv === prevCiv) return state;
  return sanitizeArenaRelicsForCivOrAge(state, prevCiv, targetCiv, age, core, trees).state;
}

export function parseArenaRelicsQuery(
  sp: URLSearchParams, size: MapMatchSize, model: MapPhysicalModel | null, civ: string, ctx?: RelicQueryContext,
): { state: ArenaRelicsState; invalidFields: StrategyInvalidField[]; droppedNotices: string[] } {
  const def = createDefaultArenaRelicsState(size, model, civ);
  const pool = basePoolForSize(size, model);
  const invalid: StrategyInvalidField[] = [];
  const dropped: string[] = [];
  const { age, core, trees } = ctx ?? {};

  const readOne = (k: string, label: string, fieldId?: string, dupMsg?: string): string | null => {
    const vals = sp.getAll(k);
    if (vals.length === 0) return null;
    if (vals.length > 1) {
      invalid.push({ param: k, ...(fieldId ? { fieldId } : {}), label, reason: dupMsg ?? `参数 ${k} 重复。` });
      return null;
    }
    const v = vals[0] ?? '';
    if (!v.trim()) {
      invalid.push({ param: k, ...(fieldId ? { fieldId } : {}), label, reason: `参数 ${k} 不能为空。` });
      return null;
    }
    return v;
  };

  for (const k of new Set(sp.keys())) {
    if (!COMMON_QUERY_KEYS.has(k) && !RELIC_OWN_KEY_SET.has(k)) {
      invalid.push({ param: k, label: k, reason: `参数 ${k} 不适用于本专题。` });
    }
  }

  let metric = def.metric;
  const rawMetric = readOne('metric', '距离口径', 'relic-metric-group');
  if (rawMetric !== null) {
    if (rawMetric === 'straight' || rawMetric === 'walk') {
      if (size !== '1v1' && rawMetric === 'straight') { metric = 'walk'; dropped.push('团战仅提供可通行距离。'); }
      else metric = rawMetric;
    } else invalid.push({ param: 'metric', fieldId: 'relic-metric-group', label: '距离口径', reason: `无效距离口径 ${rawMetric}。` });
  }

  let dist = def.dist;
  const rawDist = readOne('dist', '圣物远近', 'relic-dist-group');
  if (rawDist !== null) {
    if (rawDist === 'nearest' || rawDist === 'median' || rawDist === 'farthest') dist = rawDist;
    else invalid.push({ param: 'dist', fieldId: 'relic-dist-group', label: '圣物远近', reason: `无效圣物档位 ${rawDist}。` });
  }

  let tier = def.tier;
  const rawTier = readOne('tier', '距离分位', 'relic-tier-group');
  if (rawTier !== null) {
    if (rawTier === 'min' || rawTier === 'typical' || rawTier === 'max') tier = rawTier;
    else invalid.push({ param: 'tier', fieldId: 'relic-tier-group', label: '距离分位', reason: `无效分位 ${rawTier}。` });
  }

  let own = def.own;
  const rawOwn = readOne('own', '抢几件圣物', 'relic-own-group');
  if (rawOwn !== null) {
    const n = parsePosInt(rawOwn, 0, pool);
    if (n !== null) own = n;
    else invalid.push({ param: 'own', fieldId: 'relic-own-group', label: '抢几件圣物', reason: `请输入 0–${pool} 件的整数。` });
  }

  let minutes = def.minutes;
  let durationText = def.durationText;
  let durationSource: RelicDurationSource = 'default';
  const hasDur = sp.has('dur');
  const hasMin = sp.has('min');
  if (hasDur && hasMin) {
    invalid.push({
      param: 'dur',
      fieldId: 'relic-minutes',
      label: '观察时长冲突',
      reason: '不能同时指定 min 和 dur。请重新选择时长或恢复默认条件。',
    });
  } else if (hasDur) {
    const rawDur = readOne('dur', '观察时长', 'relic-minutes', '时长只能指定一次。');
    if (rawDur !== null) {
      const p = parseRelicDurationString(rawDur);
      if (p) { minutes = p.value; durationText = p.canonicalText; durationSource = 'dur'; }
      else invalid.push({ param: 'dur', fieldId: 'relic-minutes', label: '观察时长', reason: '请输入 0 至 1,000,000 分钟，最多保留 12 位小数。' });
    }
  } else if (hasMin) {
    const rawMin = readOne('min', '旧版时长', 'relic-minutes', '时长只能指定一次。');
    if (rawMin !== null) {
      const p = parseRelicDurationString(rawMin);
      if (p) { minutes = p.value; durationText = p.canonicalText; durationSource = 'legacy-min'; }
      else invalid.push({ param: 'min', fieldId: 'relic-minutes', label: '观察时长', reason: '请输入 0 至 1,000,000 分钟，最多保留 12 位小数。' });
    }
  }

  let c: 1 | 2 = def.c;
  const rawC = readOne('c', '出发人数', 'relic-carriers-group');
  if (rawC !== null) {
    if (rawC === '1' || rawC === '2') c = Number(rawC) as 1 | 2;
    else invalid.push({ param: 'c', fieldId: 'relic-carriers-group', label: '出发人数', reason: '出发人数须为 1 或 2。' });
  }

  let cu: RelicCarrierUnitId = def.cu;
  const rawCu = readOne('cu', '圣物载体', 'relic-carrier-unit-group');
  if (rawCu !== null) {
    const id = parsePosInt(rawCu, 1, 9999);
    if (id !== 125 && id !== 775 && id !== 1811) invalid.push({ param: 'cu', fieldId: 'relic-carrier-unit-group', label: '圣物载体', reason: `无效载体 ${rawCu}。` });
    else if (!availableCarriersForCiv(civ).includes(id)) invalid.push({ param: 'cu', fieldId: 'relic-carrier-unit-group', label: '圣物载体', reason: `${civByEn(civ)?.zh ?? civ}不可训练该载体。` });
    else cu = id;
  }

  let tRaw: number[] = [];
  const rawT = readOne('t', '科技列表', 'relic-techs-group');
  if (rawT !== null) {
    const parsed = parseCsvIds(rawT);
    if (parsed === null) invalid.push({ param: 't', fieldId: 'relic-techs-group', label: '科技列表', reason: `科技列表格式无效：${rawT}。` });
    else {
      const carrierAllowed = core && trees && age !== undefined
        ? getRelicAllowedTechIds(core, trees, civ, age, cu, { includeGtr: true })
        : allowedRelicTechIdsForCarrier(civ, cu);
      const wrongCarrier = parsed.filter((id) => !carrierAllowed.has(id));
      if (wrongCarrier.length > 0) {
        const zhNames = core ? wrongCarrier.map((id) => core.techById[id]?.zh ?? String(id)).join('、') : wrongCarrier.join('、');
        invalid.push({ param: 't', fieldId: 'relic-techs-group', label: '科技列表', reason: `当前载体不适用科技：${zhNames}。` });
        tRaw = parsed.filter((id) => carrierAllowed.has(id));
      } else if (core && trees && age !== undefined) {
        const bad = parsed.filter((id) => !isRelicTechUsable(core, trees, civ, id, age));
        if (bad.length > 0) {
          invalid.push({ param: 't', fieldId: 'relic-techs-group', label: '科技列表', reason: `${civByEn(civ)?.zh ?? civ}在当前时代无法研究科技：${bad.join('、')}。` });
          tRaw = parsed.filter((id) => isRelicTechUsable(core, trees, civ, id, age));
        } else {
          const idSet = new Set(parsed);
          const missingPre = parsed.filter((id) => {
            const pre = core.techById[id]?.pre;
            return pre !== null && pre !== undefined && (core.techById[pre]?.age ?? 0) >= 2 && isRelicTechUsable(core, trees, civ, pre, age) && !idSet.has(pre);
          });
          if (missingPre.length > 0) {
            invalid.push({ param: 't', fieldId: 'relic-techs-group', label: '科技列表', reason: `科技缺少前置研究：${missingPre.map((id) => core.techById[id]?.zh ?? id).join('、')}。` });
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

  const rawGtr = readOne('gtr', '大干道', 'relic-gtr-toggle');
  let gtrParam: boolean | null = null;
  if (rawGtr !== null) {
    if (rawGtr === '0' || rawGtr === '1') gtrParam = rawGtr === '1';
    else invalid.push({ param: 'gtr', fieldId: 'relic-gtr-toggle', label: '大干道', reason: '大干道须为 0 或 1。' });
  }
  const has506InT = tRaw.includes(506);
  let gtr = false;
  if (has506InT && gtrParam === false) invalid.push({ param: 'gtr', fieldId: 'relic-gtr-toggle', label: '大干道', reason: '参数 gtr=0 与科技列表中的大干道冲突。' });
  else gtr = (gtrParam ?? false) || has506InT;
  if (gtr && civ !== 'Hindustanis') invalid.push({ param: 'gtr', fieldId: 'relic-gtr-toggle', label: '大干道', reason: '仅印度斯坦可使用大干道。' });
  else if (gtr && age !== undefined && age < 3) invalid.push({ param: 'gtr', fieldId: 'relic-gtr-toggle', label: '大干道', reason: '大干道须到城堡时代方可研究。' });

  return {
    state: { metric, dist, tier, own, minutes, durationText, durationSource, c, cu, t: tRaw.filter((id) => id !== 506), e, gtr: gtr && civ === 'Hindustanis' && (age === undefined || age >= 3) },
    invalidFields: invalid,
    droppedNotices: dropped,
  };
}

/** 切题记忆与常规状态编码：legacy-min 保留 min 原键，绝不静默升级为 dur。 */
export function encodeArenaRelicsQuery(
  state: ArenaRelicsState, size: MapMatchSize, model: MapPhysicalModel | null, civ: string,
): Record<string, string | undefined> {
  const def = createDefaultArenaRelicsState(size, model, civ);
  const filteredT = [...new Set(state.t)].filter((id) => id !== 506).sort((a, b) => a - b);
  const durParsed = parseRelicDurationString(state.durationText);
  const durStr = durParsed ? durParsed.canonicalText : formatPlainDecimal(state.minutes);
  const isDefault30 = durParsed ? durParsed.isDefault30 : state.minutes === DEFAULT_MINUTES;
  const isLegacyMin = state.durationSource === 'legacy-min';
  return {
    metric: state.metric !== def.metric ? state.metric : undefined,
    dist: state.dist !== def.dist ? state.dist : undefined,
    tier: state.tier !== def.tier ? state.tier : undefined,
    own: state.own !== def.own ? String(state.own) : undefined,
    min: isLegacyMin ? durStr : undefined,
    dur: !isLegacyMin && !isDefault30 ? durStr : undefined,
    c: state.c !== def.c ? String(state.c) : undefined,
    cu: state.cu !== def.cu ? String(state.cu) : undefined,
    t: filteredT.length ? filteredT.join(',') : undefined,
    e: state.e ? `${state.e.unitId}:${state.e.qty}` : undefined,
    gtr: civ === 'Hindustanis' && (state.gtr || state.t.includes(506)) ? '1' : undefined,
  };
}

/** 复制与手动复制降级框专用规范化分享编码：强制删 min 转 dur（30 省略）、规范 gtr 与团战 metric。 */
export function encodeCanonicalRelicsShareQuery(
  state: ArenaRelicsState, size: MapMatchSize, model: MapPhysicalModel | null, civ: string,
): Record<string, string | undefined> {
  const def = createDefaultArenaRelicsState(size, model, civ);
  const filteredT = [...new Set(state.t)].filter((id) => id !== 506).sort((a, b) => a - b);
  const durParsed = parseRelicDurationString(state.durationText);
  const durStr = durParsed ? durParsed.canonicalText : formatPlainDecimal(state.minutes);
  const isDefault30 = durParsed ? durParsed.isDefault30 : state.minutes === DEFAULT_MINUTES;
  const effMetric: RelicMetricMode = size === '1v1' ? state.metric : 'walk';
  return {
    metric: size === '1v1' && effMetric !== def.metric ? effMetric : undefined,
    dist: state.dist !== def.dist ? state.dist : undefined,
    tier: state.tier !== def.tier ? state.tier : undefined,
    own: state.own !== def.own ? String(state.own) : undefined,
    min: undefined,
    dur: isDefault30 ? undefined : durStr,
    c: state.c !== def.c ? String(state.c) : undefined,
    cu: state.cu !== def.cu ? String(state.cu) : undefined,
    t: filteredT.length ? filteredT.join(',') : undefined,
    e: state.e ? `${state.e.unitId}:${state.e.qty}` : undefined,
    gtr: civ === 'Hindustanis' && (state.gtr || state.t.includes(506)) ? '1' : undefined,
  };
}

/** 仅在零错且不含 min= 时自动规范化纯新版入站（严禁自动重写 legacy-min 地址栏）。 */
export function canonicalizeArenaRelicsInboundSp(
  sp: URLSearchParams, size: MapMatchSize, civ: string, age: StrategyAge, hasAnyInvalid: boolean,
): { readonly nextSp: URLSearchParams; readonly droppedMetricNotice: string | null } | null {
  if (hasAnyInvalid || sp.has('min')) return null;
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


