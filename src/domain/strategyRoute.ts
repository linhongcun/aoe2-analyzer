/**
 * 战略模块零重依赖路由登记表与公共查询参数无损编解码（issue 2644）。
 * 严禁导入 core、mapModels、mapModelsIndex、relicIncome、features 或 map-strategies.json。
 */
import { civByEn } from '../data';
import type { MapMatchSize } from './mapModelTypes';

export type StrategyMapId = 'arena' | 'arabia' | 'black-forest' | 'nomad';
export type StrategyTopicSlug =
  | 'relics'
  | 'castle-drop'
  | 'fast-imperial'
  | 'anti-fast-imperial'
  | 'flank-anti-ram'
  | 'hill-control'
  | 'feudal-pressure'
  | 'flank-archer'
  | 'pocket-cavalry'
  | 'chokepoint'
  | 'tree-cut'
  | 'dock-boom'
  | 'close-neighbor';
export type StrategyAge = 1 | 2 | 3 | 4;

export interface StrategyMapRegistration {
  readonly mapId: StrategyMapId;
  readonly defaultSize: MapMatchSize;
  readonly defaultTopic: StrategyTopicSlug;
  readonly topicDefaultSizes?: Readonly<Partial<Record<StrategyTopicSlug, MapMatchSize>>>;
  readonly topics: readonly [StrategyTopicSlug, StrategyTopicSlug, ...StrategyTopicSlug[]];
  readonly title: string;
  readonly cardSummary: string;
}

export const STRATEGY_COMMON_QUERY_KEYS = ['map', 'topic', 'size', 'civ', 'opp', 'age'] as const;
export type StrategyCommonQueryKey = (typeof STRATEGY_COMMON_QUERY_KEYS)[number];
const COMMON_KEY_SET: ReadonlySet<string> = new Set(STRATEGY_COMMON_QUERY_KEYS);
const VALID_SIZES: readonly MapMatchSize[] = ['1v1', '2v2', '3v3', '4v4'];

/** 四大常驻地图战略登记表（issue 2644 一期 arena + issue 2645 二期 arabia / black-forest / nomad）。 */
export const STRATEGY_MAP_REGISTRY: readonly StrategyMapRegistration[] = Object.freeze([
  {
    mapId: 'arena',
    defaultSize: '1v1',
    defaultTopic: 'relics',
    topicDefaultSizes: { 'flank-anti-ram': '4v4' },
    topics: ['relics', 'castle-drop', 'fast-imperial', 'anti-fast-imperial', 'flank-anti-ram'] as const,
    title: '竞技场战略',
    cardSummary: '算墙外圣物、隔墙拍堡、直帝推进与反直帝施压，也能评估边路远程防冲车。',
  },
  {
    mapId: 'arabia',
    defaultSize: '1v1',
    defaultTopic: 'hill-control',
    topicDefaultSizes: { 'pocket-cavalry': '4v4' },
    topics: ['hill-control', 'feudal-pressure', 'flank-archer', 'pocket-cavalry'] as const,
    title: '阿拉伯战略',
    cardSummary: '算高地控坡、开放快攻、边路步弓与中路骑兵支援。',
  },
  {
    mapId: 'black-forest',
    defaultSize: '4v4',
    defaultTopic: 'chokepoint',
    topics: ['chokepoint', 'tree-cut'] as const,
    title: '黑森林战略',
    cardSummary: '算窄口木石墙工期与展开面，或查薄林切林路线与升级费用。',
  },
  {
    mapId: 'nomad',
    defaultSize: '1v1',
    defaultTopic: 'dock-boom',
    topics: ['dock-boom', 'close-neighbor'] as const,
    title: '游牧战略',
    cardSummary: '算抢海回本、落基节奏和前置施工。',
  },
]);

export interface StrategyInvalidField {
  readonly param: string;
  readonly fieldId?: string;
  readonly label: string;
  readonly reason: string;
}

export interface StrategyBaseRouteState {
  readonly map: StrategyMapId;
  readonly topic: StrategyTopicSlug;
  readonly size: MapMatchSize;
  readonly civ: string | null;
  readonly age: StrategyAge | null;
}

export interface StrategyBaseParseResult {
  readonly state: StrategyBaseRouteState;
  readonly invalidFields: readonly StrategyInvalidField[];
  readonly extraParams: readonly (readonly [string, string])[];
}

export interface BuildStrategyHrefInput {
  readonly map: StrategyMapId;
  readonly topic?: StrategyTopicSlug;
  readonly size?: MapMatchSize;
  readonly civ?: string;
  readonly age?: StrategyAge;
  /** 仅允许当前专题专属键；传入公共键将被拒绝忽略，严禁覆盖 map/topic/size/civ/opp/age。 */
  readonly extra?: Readonly<Record<string, string | undefined>>;
}

export function strategyMapSummary(mapId: string): StrategyMapRegistration | null {
  const key = mapId.trim();
  return STRATEGY_MAP_REGISTRY.find((entry) => entry.mapId === key) ?? null;
}

export function isActiveStrategyTopic(mapId: string, topic: string): topic is StrategyTopicSlug {
  const reg = strategyMapSummary(mapId);
  return reg !== null && (reg.topics as readonly string[]).includes(topic);
}

export function resolveStrategyDefaultSize(mapId: StrategyMapId, topic: StrategyTopicSlug): MapMatchSize {
  const reg = strategyMapSummary(mapId);
  return reg?.topicDefaultSizes?.[topic] ?? reg?.defaultSize ?? '1v1';
}

export function isValidStrategySize(raw: string): raw is MapMatchSize {
  return (VALID_SIZES as readonly string[]).includes(raw);
}

export function isValidStrategyAge(raw: string): StrategyAge | null {
  if (raw === '1') return 1;
  if (raw === '2') return 2;
  if (raw === '3') return 3;
  if (raw === '4') return 4;
  return null;
}

const DEFAULT_REG = STRATEGY_MAP_REGISTRY[0]!;

function readSingleCommon(sp: URLSearchParams, key: StrategyCommonQueryKey, label: string, invalid: StrategyInvalidField[]): string | null {
  const vals = sp.getAll(key);
  if (vals.length === 0) return null;
  if (vals.length > 1) {
    invalid.push({ param: key, label, reason: `参数 ${key} 重复出现。` });
    return null;
  }
  const val = vals[0] ?? '';
  if (!val.trim()) {
    invalid.push({ param: key, label, reason: `参数 ${key} 不能为空。` });
    return null;
  }
  return val;
}

export function parseStrategyBaseParams(sp: URLSearchParams): StrategyBaseParseResult {
  const invalidFields: StrategyInvalidField[] = [];
  const rawMap = readSingleCommon(sp, 'map', '地图', invalidFields);
  let reg = DEFAULT_REG;
  if (rawMap !== null) {
    const hit = strategyMapSummary(rawMap);
    if (hit) reg = hit;
    else invalidFields.push({ param: 'map', label: '地图', reason: `地图「${rawMap}」暂未上线战略专题。` });
  }

  const rawTopic = readSingleCommon(sp, 'topic', '专题', invalidFields);
  let topic: StrategyTopicSlug = reg.defaultTopic;
  if (rawTopic !== null) {
    if (isActiveStrategyTopic(reg.mapId, rawTopic)) topic = rawTopic;
    else invalidFields.push({ param: 'topic', label: '专题', reason: `专题「${rawTopic}」不适用于当前地图。` });
  }

  const rawSize = readSingleCommon(sp, 'size', '对局规模', invalidFields);
  let size: MapMatchSize = resolveStrategyDefaultSize(reg.mapId, topic);
  if (rawSize !== null) {
    if (isValidStrategySize(rawSize)) size = rawSize;
    else invalidFields.push({ param: 'size', label: '对局规模', reason: `规模「${rawSize}」无效。` });
  }

  const rawCiv = readSingleCommon(sp, 'civ', '己方文明', invalidFields);
  let civ: string | null = null;
  if (rawCiv !== null) {
    if (civByEn(rawCiv)) civ = rawCiv;
    else invalidFields.push({ param: 'civ', fieldId: 'strategy-civ-self', label: '己方文明', reason: `文明「${rawCiv}」不存在。` });
  }

  const rawAge = readSingleCommon(sp, 'age', '时代', invalidFields);
  let age: StrategyAge | null = null;
  if (rawAge !== null) {
    const parsedAge = isValidStrategyAge(rawAge);
    if (parsedAge !== null) age = parsedAge;
    else invalidFields.push({ param: 'age', fieldId: 'strategy-age', label: '时代', reason: `时代「${rawAge}」无效。` });
  }

  const extraParams: (readonly [string, string])[] = [];
  for (const [k, v] of sp.entries()) {
    if (!COMMON_KEY_SET.has(k)) extraParams.push([k, v]);
  }

  return {
    state: { map: reg.mapId, topic, size, civ, age },
    invalidFields,
    extraParams,
  };
}

export function buildStrategyHref(input: BuildStrategyHrefInput): string {
  const reg = strategyMapSummary(input.map) ?? DEFAULT_REG;
  const sp = new URLSearchParams();
  sp.set('map', reg.mapId);
  const topic = input.topic && isActiveStrategyTopic(reg.mapId, input.topic) ? input.topic : reg.defaultTopic;
  sp.set('topic', topic);
  const effDefaultSize = resolveStrategyDefaultSize(reg.mapId, topic);
  if (input.size && input.size !== effDefaultSize) sp.set('size', input.size);
  if (input.civ) sp.set('civ', input.civ);
  if (input.age !== undefined) sp.set('age', String(input.age));
  if (input.extra) {
    for (const [k, v] of Object.entries(input.extra)) {
      if (COMMON_KEY_SET.has(k) || v === undefined || v === '') continue;
      sp.set(k, v);
    }
  }
  return `/strategy?${sp.toString()}`;
}

export const STRATEGY_MAP_ENTRY_SNAPSHOT_KEY = 'aoe2:strategy-map-return';

export interface StrategyMapReturnSnapshot {
  readonly originKey: string;
  readonly mapId: string;
  readonly size: MapMatchSize;
  readonly scrollY: number;
  readonly targetTestId: 'map-strategy-link';
}

export function saveStrategyMapReturnSnapshot(snap: StrategyMapReturnSnapshot): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(STRATEGY_MAP_ENTRY_SNAPSHOT_KEY, JSON.stringify(snap));
  } catch {
    /* sessionStorage unavailable */
  }
}

export function consumeStrategyMapReturnSnapshot(expectedKey: string, mapId: string): StrategyMapReturnSnapshot | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(STRATEGY_MAP_ENTRY_SNAPSHOT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StrategyMapReturnSnapshot>;
    if (
      parsed.originKey !== expectedKey ||
      parsed.mapId !== mapId ||
      typeof parsed.scrollY !== 'number' ||
      !Number.isFinite(parsed.scrollY) ||
      parsed.targetTestId !== 'map-strategy-link'
    ) {
      return null;
    }
    window.sessionStorage.removeItem(STRATEGY_MAP_ENTRY_SNAPSHOT_KEY);
    return parsed as StrategyMapReturnSnapshot;
  } catch {
    return null;
  }
}
