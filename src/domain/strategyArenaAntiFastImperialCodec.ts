/**
 * 竞技场第 4 专题「反直帝：塔爆与破墙奇袭」URL 编解码、类型契约与增量补丁（issue 2662）。
 * 19 个私有短键与公共键零交集；所有编辑入口仅按键增量补丁，绝不误清未修复坏参。
 */
import type { Core } from '../data';
import type { MapMatchSize } from './mapModelTypes';
import {
  parseStrictDecimalParam,
  parseStrictIntParam,
  unitUsableInAge,
} from './strategyMatrixHelpers';
import type { StrategyInvalidField } from './strategyRoute';
import type { Trees } from './types';

export type AntiFiPlan = 'trush' | 'raid' | 'breach';
export type AntiFiRef = 'fast' | 'std';
export type AntiFiDistTier = 'p10' | 'p50' | 'p90';
export type AntiFiRole = 'flank' | 'pocket';
export type AntiFiBreachTool = 'petard' | 'ram' | 'elephant' | 'archer';
export type AntiFiPresetKey =
  | 'huns-raid'
  | 'koreans-trush'
  | 'sicilians-trush'
  | 'cumans-feudal-ram'
  | 'spanish-petard';

export const ANTI_FI_OWN_QUERY_KEYS = [
  'plan', 'ref', 'dtier', 'drole',
  'ft', 'tb', 'sv', 'sm', 'fl',
  'ct', 'ru', 'rn', 'bs', 'tca',
  'btool', 'bt', 'bn', 'bg', 'bage',
] as const;

const OWN_KEY_SET: ReadonlySet<string> = new Set(ANTI_FI_OWN_QUERY_KEYS);
// 公共键含 opp：单文明专题 opp 统一由共享壳层在通用校验前发出单条提示。
const COMMON_KEY_SET: ReadonlySet<string> = new Set(['map', 'topic', 'size', 'civ', 'opp', 'age']);

const TRUSH_KEYS = ['ft', 'tb', 'sv', 'sm', 'fl'] as const;
const RAID_KEYS = ['ct', 'ru', 'rn', 'bs', 'tca'] as const;
const BREACH_KEYS = ['btool', 'bt', 'bn', 'bg', 'bage'] as const;

export const SOUTH_ASIAN_ELEPHANT_CIVS: ReadonlySet<string> = new Set([
  'Bengalis', 'Dravidians', 'Gurjaras', 'Hindustanis',
]);

/** 全 56 国城堡主力 10 阶客观梯队（DE 188329 实测 1/40/3/2/1/1/2/2/4/0 = 56）。 */
export const ANTI_FI_RAID_TIER_ORDER: readonly number[] = [
  755, 38, 1944, 1370, 1751, 329, 1132, 753, 2552, 77,
];

/** 具有代表性的本国城堡可训替代突袭兵种。 */
export const ANTI_FI_RAID_ALT_CANDIDATES: readonly number[] = [
  283, 771, 1016, 232, 1013, 77, 38,
];

export interface AntiFiRefTimeline {
  readonly key: AntiFiRef;
  readonly label: string;
  readonly sub: string;
  readonly feudalSec: number;
  readonly castleSec: number;
  readonly impSec: number;
}

export const ANTI_FI_REF_TIMELINES: Readonly<Record<AntiFiRef, AntiFiRefTimeline>> = Object.freeze({
  fast: { key: 'fast', label: '快速裸直帝', sub: '29+2+2', feudalSec: 765, castleSec: 975, impSec: 1230 },
  std: { key: 'std', label: '常规稳健直帝', sub: '稳健直帝', feudalSec: 810, castleSec: 1050, impSec: 1320 },
});

export interface AntiFiPresetDef {
  readonly key: AntiFiPresetKey;
  readonly civ: string;
  readonly civZh: string;
  readonly label: string;
  readonly plan: AntiFiPlan;
  readonly params: Readonly<Record<string, string>>;
}

export const ANTI_FI_PRESETS: readonly AntiFiPresetDef[] = Object.freeze<AntiFiPresetDef[]>([
  { key: 'huns-raid', civ: 'Huns', civZh: '匈奴', label: '答刺罕破墙', plan: 'raid', params: { plan: 'raid', ct: '14.5', ru: '755', rn: '6', bs: '2', tca: '7' } },
  { key: 'koreans-trush', civ: 'Koreans', civZh: '高丽', label: '封建塔爆', plan: 'trush', params: { plan: 'trush', ft: '9', tb: '4', sv: '4', sm: '0', fl: '0' } },
  { key: 'sicilians-trush', civ: 'Sicilians', civZh: '西西里', label: '城楼推进', plan: 'trush', params: { plan: 'trush', ft: '9', tb: '4', sv: '4', sm: '0', fl: '0' } },
  { key: 'cumans-feudal-ram', civ: 'Cumans', civZh: '库曼', label: '封建冲车', plan: 'breach', params: { plan: 'breach', btool: 'ram', bage: '2', bt: '9.5', bn: '1', bg: '0' } },
  { key: 'spanish-petard', civ: 'Spanish', civZh: '西班牙', label: '爆破兵前堡', plan: 'breach', params: { plan: 'breach', btool: 'petard', bt: '14.5', bn: '2' } },
]);

export const BREACH_TOOL_LABEL: Readonly<Record<AntiFiBreachTool, string>> = {
  ram: '攻城锤',
  elephant: '装甲战象',
  petard: '爆破兵',
  archer: '封建步弓手',
};

export interface AntiFiState {
  readonly plan: AntiFiPlan;
  readonly ref: AntiFiRef;
  readonly dtier: AntiFiDistTier;
  readonly drole: AntiFiRole;
  readonly ft: number;
  readonly tb: number;
  readonly sv: number;
  readonly sm: 0 | 1 | 2;
  readonly fl: boolean;
  readonly ct: number;
  readonly ru: number;
  readonly rn: number;
  readonly bs: 0 | 1 | 2;
  readonly tca: 5 | 6 | 7;
  readonly btool: AntiFiBreachTool;
  readonly bt: number;
  readonly bn: number;
  readonly bg: number;
  readonly bage: 2 | 3;
}

export function defaultRaidUnitForCiv(core: Core, trees: Trees, civ: string): number {
  for (const uid of ANTI_FI_RAID_TIER_ORDER) {
    if (unitUsableInAge(core, trees, civ, uid, 3)) return uid;
  }
  return 77;
}

export function availableRaidUnitsForCiv(core: Core, trees: Trees, civ: string): number[] {
  const def = defaultRaidUnitForCiv(core, trees, civ);
  const out: number[] = [def];
  for (const uid of ANTI_FI_RAID_ALT_CANDIDATES) {
    if (!out.includes(uid) && unitUsableInAge(core, trees, civ, uid, 3)) out.push(uid);
  }
  return out;
}

export function availableBreachToolsForCiv(core: Core, trees: Trees, civ: string): AntiFiBreachTool[] {
  const out: AntiFiBreachTool[] = [];
  if (SOUTH_ASIAN_ELEPHANT_CIVS.has(civ) && unitUsableInAge(core, trees, civ, 1744, 3)) {
    out.push('elephant');
  } else if (unitUsableInAge(core, trees, civ, 1258, 3)) {
    out.push('ram');
  }
  if (unitUsableInAge(core, trees, civ, 440, 3)) out.push('petard');
  if (civ === 'Saracens' && unitUsableInAge(core, trees, civ, 4, 2)) out.push('archer');
  if (out.length === 0) out.push('petard');
  return out;
}

export function defaultBreachToolForCiv(core: Core, trees: Trees, civ: string): AntiFiBreachTool {
  const tools = availableBreachToolsForCiv(core, trees, civ);
  return tools[0] ?? 'petard';
}

export function defaultBreachCountForTool(btool: AntiFiBreachTool): number {
  if (btool === 'ram') return 1;
  if (btool === 'elephant') return 3;
  if (btool === 'archer') return 6;
  return 2;
}

export function resolveAntiFiEffectiveAge(
  state: Pick<AntiFiState, 'plan' | 'btool' | 'bage'>,
  civ: string,
): 2 | 3 {
  if (state.plan === 'trush') return 2;
  if (state.plan === 'breach' && state.btool === 'ram' && civ === 'Cumans' && state.bage === 2) return 2;
  if (state.plan === 'breach' && state.btool === 'archer' && civ === 'Saracens') return 2;
  return 3;
}

export function createDefaultAntiFiState(core?: Core, trees?: Trees, civ = 'Huns'): AntiFiState {
  const ru = core && trees ? defaultRaidUnitForCiv(core, trees, civ) : 755;
  const btool = core && trees ? defaultBreachToolForCiv(core, trees, civ) : 'ram';
  return {
    plan: 'raid',
    ref: 'fast',
    dtier: 'p50',
    drole: 'flank',
    ft: 9,
    tb: 4,
    sv: 4,
    sm: 0,
    fl: false,
    ct: 14.5,
    ru,
    rn: 6,
    bs: 2,
    tca: 7,
    btool,
    bt: 14.5,
    bn: defaultBreachCountForTool(btool),
    bg: 0,
    bage: 3,
  };
}

function readSingleEnum<T extends string>(
  sp: URLSearchParams,
  key: string,
  label: string,
  allowed: readonly T[],
  fallback: T,
  invalid: StrategyInvalidField[],
  fieldId?: string,
): T {
  const vals = sp.getAll(key);
  if (vals.length === 0) return fallback;
  if (vals.length > 1) {
    invalid.push({ param: key, fieldId, label, reason: `参数 ${key} 重复出现。` });
    return fallback;
  }
  const raw = (vals[0] ?? '').trim();
  if ((allowed as readonly string[]).includes(raw)) return raw as T;
  invalid.push({ param: key, fieldId, label, reason: `${label}取值「${raw}」无效。` });
  return fallback;
}

function rejectHiddenKey(
  sp: URLSearchParams,
  key: string,
  label: string,
  reason: string,
  invalid: StrategyInvalidField[],
): void {
  if (sp.has(key)) {
    invalid.push({ param: key, fieldId: undefined, label, reason });
  }
}

export function parseAntiFiQuery(
  sp: URLSearchParams,
  size: MapMatchSize,
  core: Core,
  trees: Trees,
  civ: string,
): { readonly state: AntiFiState; readonly invalidFields: readonly StrategyInvalidField[]; readonly droppedNotices: readonly string[] } {
  const invalid: StrategyInvalidField[] = [];
  const base = createDefaultAntiFiState(core, trees, civ);

  // 1. 拒绝未知键
  const seenUnknown = new Set<string>();
  for (const key of sp.keys()) {
    if (!COMMON_KEY_SET.has(key) && !OWN_KEY_SET.has(key) && !seenUnknown.has(key)) {
      seenUnknown.add(key);
      invalid.push({ param: key, label: `参数 ${key}`, reason: `存在不支持的参数 ${key}。` });
    }
  }

  // 2. 公共参数
  const plan = readSingleEnum<AntiFiPlan>(sp, 'plan', '压制路线', ['trush', 'raid', 'breach'], base.plan, invalid, 'afi-plan');
  const ref = readSingleEnum<AntiFiRef>(sp, 'ref', '直帝参考标尺', ['fast', 'std'], base.ref, invalid, 'afi-ref');
  const dtier = readSingleEnum<AntiFiDistTier>(sp, 'dtier', '推进距离', ['p10', 'p50', 'p90'], base.dtier, invalid, 'afi-dtier');
  let drole: AntiFiRole = base.drole;
  if (size === '3v3' || size === '4v4') {
    drole = readSingleEnum<AntiFiRole>(sp, 'drole', '团战位置', ['flank', 'pocket'], base.drole, invalid, 'afi-drole');
  } else {
    rejectHiddenKey(sp, 'drole', '团战位置', '当前规模不适用团战位置参数，请恢复默认条件。', invalid);
  }

  let { ft, tb, sv, sm, fl, ct, ru, rn, bs, tca, btool, bt, bn, bg, bage } = base;

  // 3. 非激活路线的隐藏键冲突拦截
  if (plan !== 'trush') {
    for (const k of TRUSH_KEYS) rejectHiddenKey(sp, k, '封建塔爆参数', `当前路线不适用参数 ${k}，请恢复默认条件。`, invalid);
  }
  if (plan !== 'raid') {
    for (const k of RAID_KEYS) rejectHiddenKey(sp, k, '破墙劫掠参数', `当前路线不适用参数 ${k}，请恢复默认条件。`, invalid);
  }
  if (plan !== 'breach') {
    for (const k of BREACH_KEYS) rejectHiddenKey(sp, k, '快速破墙参数', `当前路线不适用参数 ${k}，请恢复默认条件。`, invalid);
  }

  // 4. 激活路线参数校验
  if (plan === 'trush') {
    ft = parseStrictDecimalParam(sp, 'ft', '抵封建（分）', 8, 12, 2, base.ft, invalid, 'afi-ft').value;
    tb = parseStrictIntParam(sp, 'tb', '前线施工（人）', 1, 8, base.tb, invalid, 'afi-tb');
    sv = parseStrictIntParam(sp, 'sv', '后方采石（人）', 1, 8, base.sv, invalid, 'afi-sv');
    if (civ === 'Bohemians') {
      sm = 1;
      rejectHiddenKey(sp, 'sm', '采石科技', '波希米亚石矿开采免费自动生效，不应传入 sm 参数。', invalid);
    } else {
      const maxSm = civ === 'Burgundians' ? 2 : 1;
      const parsedSm = parseStrictIntParam(sp, 'sm', '采石科技', 0, maxSm, base.sm, invalid, 'afi-sm');
      sm = (parsedSm === 2 ? 2 : parsedSm === 1 ? 1 : 0);
    }
    const flRaw = parseStrictIntParam(sp, 'fl', '箭羽', 0, 1, 0, invalid, 'afi-fl');
    fl = flRaw === 1;
  }

  if (plan === 'raid') {
    ct = parseStrictDecimalParam(sp, 'ct', '抵城堡（分）', 12.5, 18, 2, base.ct, invalid, 'afi-ct').value;
    const availRu = availableRaidUnitsForCiv(core, trees, civ);
    const ruVals = sp.getAll('ru');
    if (ruVals.length > 1) {
      invalid.push({ param: 'ru', fieldId: 'afi-ru', label: '城堡主力', reason: '参数 ru 重复出现。' });
    } else if (ruVals.length === 1) {
      const rawRu = (ruVals[0] ?? '').trim();
      if (!/^\d+$/u.test(rawRu)) {
        invalid.push({ param: 'ru', fieldId: 'afi-ru', label: '城堡主力', reason: '城堡主力参数须为整数。' });
      } else {
        const parsedRu = Number(rawRu);
        if (!availRu.includes(parsedRu)) {
          invalid.push({ param: 'ru', fieldId: 'afi-ru', label: '城堡主力', reason: '所选主力单位在当前文明城堡时代不可用。' });
        } else {
          ru = parsedRu;
        }
      }
    }
    rn = parseStrictIntParam(sp, 'rn', '主力数量', 2, 20, base.rn, invalid, 'afi-rn');
    const parsedBs = parseStrictIntParam(sp, 'bs', '铁匠铺攻防', 0, 2, base.bs, invalid, 'afi-bs');
    bs = (parsedBs === 0 ? 0 : parsedBs === 1 ? 1 : 2);
    const parsedTca = parseStrictIntParam(sp, 'tca', '城镇中心箭攻', 5, 7, base.tca, invalid, 'afi-tca');
    tca = (parsedTca === 5 ? 5 : parsedTca === 6 ? 6 : 7);
  }

  if (plan === 'breach') {
    const availTools = availableBreachToolsForCiv(core, trees, civ);
    btool = readSingleEnum<AntiFiBreachTool>(sp, 'btool', '破墙工具', availTools, base.btool, invalid, 'afi-btool');
    const defaultBt = (btool === 'archer' && civ === 'Saracens') ? 9.5 : 14.5;
    if (btool === 'ram' && civ === 'Cumans') {
      const parsedBage = parseStrictIntParam(sp, 'bage', '冲车时代', 2, 3, 3, invalid, 'afi-bage');
      bage = parsedBage === 2 ? 2 : 3;
    } else {
      bage = 3;
      rejectHiddenKey(sp, 'bage', '冲车时代', '仅库曼攻城锤可切换冲车时代，请恢复默认条件。', invalid);
    }
    const btFallback = bage === 2 ? 9.5 : defaultBt;
    bt = parseStrictDecimalParam(sp, 'bt', '切入时刻（分）', 8, 18, 2, btFallback, invalid, 'afi-bt').value;
    bn = parseStrictIntParam(sp, 'bn', '出动数量', 1, 20, defaultBreachCountForTool(btool), invalid, 'afi-bn');
    if (btool === 'ram') {
      bg = parseStrictIntParam(sp, 'bg', '每辆驻步兵（人）', 0, 6, 0, invalid, 'afi-bg');
    } else {
      bg = 0;
      rejectHiddenKey(sp, 'bg', '每辆驻步兵（人）', '仅攻城锤支持驻扎步兵，请恢复默认条件。', invalid);
    }
  }

  return {
    state: { plan, ref, dtier, drole, ft, tb, sv, sm, fl, ct, ru, rn, bs, tca, btool, bt, bn, bg, bage },
    invalidFields: invalid,
    droppedNotices: [],
  };
}

export function encodeAntiFiQuery(
  state: AntiFiState,
  size: MapMatchSize,
  civ: string,
): Readonly<Record<string, string | undefined>> {
  const out: Record<string, string | undefined> = {
    plan: state.plan !== 'raid' ? state.plan : undefined,
    ref: state.ref !== 'fast' ? state.ref : undefined,
    dtier: state.dtier !== 'p50' ? state.dtier : undefined,
    drole: (size === '3v3' || size === '4v4') && state.drole !== 'flank' ? state.drole : undefined,
  };
  if (state.plan === 'trush') {
    out.ft = state.ft !== 9 ? String(state.ft) : undefined;
    out.tb = state.tb !== 4 ? String(state.tb) : undefined;
    out.sv = state.sv !== 4 ? String(state.sv) : undefined;
    out.sm = civ !== 'Bohemians' && state.sm !== 0 ? String(state.sm) : undefined;
    out.fl = state.fl ? '1' : undefined;
  } else if (state.plan === 'raid') {
    out.ct = state.ct !== 14.5 ? String(state.ct) : undefined;
    out.ru = String(state.ru);
    out.rn = state.rn !== 6 ? String(state.rn) : undefined;
    out.bs = state.bs !== 2 ? String(state.bs) : undefined;
    out.tca = state.tca !== 7 ? String(state.tca) : undefined;
  } else {
    out.btool = state.btool;
    const isCumansFeudal = state.btool === 'ram' && civ === 'Cumans' && state.bage === 2;
    const isSaracensArcher = state.btool === 'archer' && civ === 'Saracens';
    const defBt = isCumansFeudal || isSaracensArcher ? 9.5 : 14.5;
    out.bt = state.bt !== defBt ? String(state.bt) : undefined;
    out.bn = state.bn !== defaultBreachCountForTool(state.btool) ? String(state.bn) : undefined;
    out.bg = state.btool === 'ram' && state.bg !== 0 ? String(state.bg) : undefined;
    out.bage = state.btool === 'ram' && civ === 'Cumans' && state.bage !== 3 ? String(state.bage) : undefined;
  }
  return out;
}

function clearKeys(sp: URLSearchParams, keys: readonly string[]): void {
  for (const k of keys) sp.delete(k);
}

/** 按键增量更新反直帝专题参数；切 plan 时同步清除另两路线私有键，绝不误清未修复坏参。 */
export function patchAntiFiQuery(
  sp: URLSearchParams,
  next: AntiFiState,
  touched: readonly (keyof AntiFiState)[],
  civ: string,
  size: MapMatchSize,
): URLSearchParams {
  const out = new URLSearchParams(sp);
  const enc = encodeAntiFiQuery(next, size, civ);
  if (touched.includes('plan')) {
    if (next.plan !== 'trush') clearKeys(out, TRUSH_KEYS);
    if (next.plan !== 'raid') clearKeys(out, RAID_KEYS);
    if (next.plan !== 'breach') clearKeys(out, BREACH_KEYS);
    out.delete('age');
  }
  for (const key of touched) {
    const val = enc[key];
    out.delete(key);
    if (val !== undefined) out.set(key, val);
  }
  if (touched.includes('btool') || touched.includes('bage')) {
    if (next.btool !== 'ram') out.delete('bg');
    if (!(next.btool === 'ram' && civ === 'Cumans')) out.delete('bage');
    out.delete('age');
  }
  return out;
}

/** 按键增量切换己方文明，保留未修复坏参，返回可播报的回落说明。 */
export function patchAntiFiCiv(
  sp: URLSearchParams,
  nextCiv: string,
  core: Core,
  trees: Trees,
): { readonly nextSp: URLSearchParams; readonly removedLabels: readonly string[] } {
  const prevCiv = sp.getAll('civ').length === 1 && sp.get('civ') ? sp.get('civ')! : 'Huns';
  const next = new URLSearchParams(sp);
  const removedLabels: string[] = [];
  next.set('civ', nextCiv);
  next.delete('age');

  const planRaw = next.getAll('plan').length === 1 ? next.get('plan') : 'raid';
  const plan: AntiFiPlan = planRaw === 'trush' || planRaw === 'breach' ? planRaw : 'raid';

  if (plan === 'trush' && next.getAll('sm').length === 1) {
    const smRaw = next.get('sm');
    if (nextCiv === 'Bohemians' && (smRaw === '0' || smRaw === '1' || smRaw === '2')) {
      next.delete('sm');
      removedLabels.push('采石科技（波希米亚免费生效）');
    } else if (nextCiv !== 'Burgundians' && smRaw === '2') {
      next.set('sm', '1');
      removedLabels.push('双层采石术（已回落至石矿开采）');
    }
  }

  if (plan === 'raid' && next.getAll('ru').length === 1) {
    const ruRaw = next.get('ru') ?? '';
    if (/^\d+$/u.test(ruRaw)) {
      const ruId = Number(ruRaw);
      const avail = availableRaidUnitsForCiv(core, trees, nextCiv);
      if (!avail.includes(ruId)) {
        const fallbackRu = defaultRaidUnitForCiv(core, trees, nextCiv);
        next.set('ru', String(fallbackRu));
        removedLabels.push(`主力已改为${core.unitById[fallbackRu]?.zh ?? '可用兵种'}`);
      }
    }
  }

  if (plan === 'breach') {
    const availTools = availableBreachToolsForCiv(core, trees, nextCiv);
    const curToolRaw = next.getAll('btool').length === 1 ? next.get('btool') : null;
    const isKnownTool = curToolRaw === 'ram' || curToolRaw === 'elephant' || curToolRaw === 'petard' || curToolRaw === 'archer';
    const effPrevTool: AntiFiBreachTool = isKnownTool ? curToolRaw : defaultBreachToolForCiv(core, trees, prevCiv);
    const prevBageRaw = next.getAll('bage').length === 1 ? next.get('bage') : null;
    const wasFeudalSpecial = (prevCiv === 'Saracens' && effPrevTool === 'archer')
      || (prevCiv === 'Cumans' && effPrevTool === 'ram' && prevBageRaw === '2');

    if (prevCiv !== nextCiv && !availTools.includes(effPrevTool)) {
      const nextTool = availTools[0] ?? 'petard';
      next.set('btool', nextTool);
      next.delete('bn');
      if (nextTool !== 'ram') next.delete('bg');
      next.delete('bage');
      if (wasFeudalSpecial) {
        next.delete('bt');
        removedLabels.push(`已改用${BREACH_TOOL_LABEL[nextTool]}，已切回城堡时代`);
      } else {
        removedLabels.push(`已改用${BREACH_TOOL_LABEL[nextTool]}`);
      }
    } else if (nextCiv !== 'Cumans' && prevBageRaw !== null && (prevBageRaw === '2' || prevBageRaw === '3')) {
      next.delete('bage');
      if (prevBageRaw === '2' && wasFeudalSpecial) {
        next.delete('bt');
        removedLabels.push('已改用攻城锤，已切回城堡时代');
      }
    } else if (effPrevTool !== 'ram' && next.has('bg') && prevCiv !== nextCiv) {
      next.delete('bg');
    }
  }

  return { nextSp: next, removedLabels };
}

/** 按键增量切换对局规模，缩回 1v1/2v2 时移除合法 drole。 */
export function patchAntiFiSize(
  sp: URLSearchParams,
  nextSize: MapMatchSize,
): { readonly nextSp: URLSearchParams; readonly removedLabels: readonly string[] } {
  const next = new URLSearchParams(sp);
  const removedLabels: string[] = [];
  if (nextSize === '1v1') next.delete('size');
  else next.set('size', nextSize);
  if ((nextSize === '1v1' || nextSize === '2v2') && next.getAll('drole').length === 1) {
    const raw = next.get('drole');
    if (raw === 'flank' || raw === 'pocket') {
      next.delete('drole');
      removedLabels.push('团战位置');
    }
  }
  return { nextSp: next, removedLabels };
}

/** 一键典型范式快切：保留原 size（含非法或重复值）、适用 drole、dtier、ref 与任意未修复坏参。 */
export function patchAntiFiPreset(
  sp: URLSearchParams,
  presetKey: AntiFiPresetKey,
  size: MapMatchSize,
): URLSearchParams {
  const preset = ANTI_FI_PRESETS.find((p) => p.key === presetKey);
  if (!preset) return new URLSearchParams(sp);
  const next = new URLSearchParams(sp);
  next.set('civ', preset.civ);
  next.delete('age');
  const sizeVals = next.getAll('size');
  const sizeIsValid = sizeVals.length === 0
    || (sizeVals.length === 1 && (sizeVals[0] === '1v1' || sizeVals[0] === '2v2' || sizeVals[0] === '3v3' || sizeVals[0] === '4v4'));
  if (sizeIsValid && (size === '1v1' || size === '2v2')) next.delete('drole');

  clearKeys(next, TRUSH_KEYS);
  clearKeys(next, RAID_KEYS);
  clearKeys(next, BREACH_KEYS);
  for (const [k, v] of Object.entries(preset.params)) {
    next.set(k, v);
  }
  return next;
}
