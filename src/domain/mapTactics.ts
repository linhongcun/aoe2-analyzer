/**
 * Issue 1571：地图战术库纯领域逻辑。
 * 包含多地图双层战术数据契约、引用完整性校验、单源反向派生、多维筛选与不可用诊断、
 * URL 参数编解码与双向跳链冲突放宽；零 React / UI 依赖。
 */
import { civByEn, civs } from '../data';
import { catalogCivByRouteEn } from './civRoute';

export const MAP_TACTIC_TIERS = ['framework', 'trick'] as const;
export type MapTacticTier = (typeof MAP_TACTIC_TIERS)[number];

export const MAP_TACTIC_AGES = ['dark', 'feudal', 'castle', 'fast-imperial', 'imperial'] as const;
export type MapTacticAge = (typeof MAP_TACTIC_AGES)[number];

export const MAP_TACTIC_CATEGORIES = ['relic', 'pressure', 'boom', 'asymmetric', 'water', 'control'] as const;
export type MapTacticCategory = (typeof MAP_TACTIC_CATEGORIES)[number];

export const MAP_TACTIC_SOURCE_KINDS = ['mechanic', 'community', 'experience', 'hypothesis'] as const;
export type MapTacticSourceKind = (typeof MAP_TACTIC_SOURCE_KINDS)[number];

export const MAP_TACTIC_ROLES = ['all', 'self', 'counter'] as const;
export type MapTacticRole = (typeof MAP_TACTIC_ROLES)[number];

export type MapTacticTierFilter = 'all' | MapTacticTier;
export type MapTacticAgeFilter = 'all' | MapTacticAge;

export const TIER_LABEL: Record<MapTacticTier, string> = {
  framework: '主流框架',
  trick: '奇招技巧',
};

export const AGE_LABEL: Record<MapTacticAge, string> = {
  dark: '黑暗',
  feudal: '封建',
  castle: '城堡',
  'fast-imperial': '速帝王',
  imperial: '帝王',
};

export const CATEGORY_LABEL: Record<MapTacticCategory, string> = {
  relic: '圣物博弈',
  pressure: '前压压制',
  boom: '经济发育',
  asymmetric: '非对称偷招',
  water: '海权控水',
  control: '隘口控图',
};

export const ROLE_LABEL: Record<MapTacticRole, string> = {
  all: '全部',
  self: '我方可用',
  counter: '针对或提防',
};

export const SOURCE_KIND_LABEL: Record<MapTacticSourceKind, string> = {
  mechanic: '机制事实',
  community: '社区来源',
  experience: '用户经验',
  hypothesis: '待验证设想',
};

export interface MapTacticsCatalog {
  schemaVersion: 1;
  dataVersion: string;
  maps: Record<string, MapTacticsCollection>;
}

export interface MapTacticsCollection {
  mapId: string;
  title: string;
  subtitle: string;
  dataVersion: string;
  checkedAt: string;
  tactics: MapTacticEntry[];
}

export interface MapTacticMissingNote {
  unitIds?: number[];
  buildingIds?: number[];
  techIds?: number[];
  note: string;
}

export interface MapTacticApplicableCiv {
  civ: string;
  reason: string;
  boundUnits?: number[];
  boundBuildings?: number[];
  boundTechs?: number[];
  missingNote?: MapTacticMissingNote;
}

export interface MapTacticUnavailableCivs {
  civs: string[];
  reason: string;
  missingBuildingIds?: number[];
  missingUnitIds?: number[];
  missingTechIds?: number[];
}

export interface MapTacticTargetCiv {
  civ: string;
  reason: string;
}

export interface MapTacticCallout {
  tone: 'warn' | 'info';
  title: string;
  bullets: string[];
}

export interface MapTacticToolLink {
  label: string;
  to: string;
}

export interface MapTacticSource {
  kind: MapTacticSourceKind;
  label: string;
  detail?: string;
  url?: string;
  publishedAt?: string;
  dataVersion?: string;
  checkedAt?: string;
}

export interface MapTacticEntry {
  id: string;
  tier: MapTacticTier;
  title: string;
  enTitle: string;
  ages: MapTacticAge[];
  category: MapTacticCategory;
  summary: string;
  attachesToFrameworks?: string[];
  countersFrameworks?: string[];
  mechanics: string[];
  callout?: MapTacticCallout;
  applicableCivs: MapTacticApplicableCiv[];
  unavailableCivs?: MapTacticUnavailableCivs;
  targetCivs: MapTacticTargetCiv[];
  targetRouteNotes?: string[];
  counters: string[];
  hiddenCosts: string[];
  tools: MapTacticToolLink[];
  entities: {
    unitIds: number[];
    buildingIds: number[];
    techIds: number[];
  };
  sources: MapTacticSource[];
}

export interface MapTacticsFilters {
  civ: string;
  role: MapTacticRole;
  tier: MapTacticTierFilter;
  age: MapTacticAgeFilter;
}

export const DEFAULT_MAP_TACTICS_FILTERS: MapTacticsFilters = {
  civ: '',
  role: 'all',
  tier: 'all',
  age: 'all',
};

export interface DecodeMapTacticsOptions {
  readonly hasTactics?: boolean;
}

export interface MapTacticsQueryResult {
  filters: MapTacticsFilters;
  hadInvalidParam: boolean;
  needsCanonicalSync: boolean;
}

export interface RelatedTricks {
  attachedTricks: MapTacticEntry[];
  counteredByTricks: MapTacticEntry[];
}

export interface TacticCivMatch {
  role: 'self' | 'counter';
  civ: string;
  reason: string;
}

export type MapTacticsEmptyDiagnosis = { kind: 'unavailable'; civ: string; tacticTitle: string; reason: string } | { kind: 'empty' };

export interface FilteredMapTacticsResult {
  items: MapTacticEntry[];
  frameworks: MapTacticEntry[];
  tricks: MapTacticEntry[];
  emptyDiagnosis: MapTacticsEmptyDiagnosis | null;
}

export interface JumpResolution {
  nextFilters: MapTacticsFilters;
  relaxedLabels: string[];
}

const TACTIC_QUERY_KEYS = ['civ', 'role', 'tier', 'age'] as const;

export function isSafeInternalToolRoute(to: string): boolean {
  if (!to.startsWith('/') || to.startsWith('//')) return false;
  if (/[\r\n]/u.test(to)) return false;
  if (/javascript:/iu.test(to)) return false;
  return /^\/[A-Za-z0-9/_?=&%-]+$/u.test(to);
}

/** 校验地图战术库引用完整性、文明枚举、双层约束与工具路由安全性。 */
export function assertMapTacticsIntegrity(catalog: MapTacticsCatalog): void {
  for (const [mapKey, collection] of Object.entries(catalog.maps)) {
    if (collection.mapId !== mapKey) {
      throw new Error(`地图战术库 mapId 不一致：键为 ${mapKey}，字段为 ${collection.mapId}`);
    }
    const seenIds = new Set<string>();
    const frameworkIds = new Set<string>();
    for (const tactic of collection.tactics) {
      if (seenIds.has(tactic.id)) {
        throw new Error(`地图 ${mapKey} 存在重复战术 ID：${tactic.id}`);
      }
      seenIds.add(tactic.id);
      if (tactic.tier === 'framework') frameworkIds.add(tactic.id);
    }

    for (const tactic of collection.tactics) {
      if (tactic.tier === 'framework') {
        if (tactic.attachesToFrameworks !== undefined || tactic.countersFrameworks !== undefined) {
          throw new Error(`主流框架 ${tactic.id} 不可包含框架关联字段`);
        }
      } else {
        for (const [field, refs] of [
          ['attachesToFrameworks', tactic.attachesToFrameworks],
          ['countersFrameworks', tactic.countersFrameworks],
        ] as const) {
          if (!refs || refs.length === 0) {
            throw new Error(`奇招 ${tactic.id} 缺少非空 ${field}`);
          }
          const uniq = new Set<string>();
          for (const refId of refs) {
            if (refId === tactic.id) throw new Error(`奇招 ${tactic.id} 的 ${field} 存在自引用`);
            if (uniq.has(refId)) throw new Error(`奇招 ${tactic.id} 的 ${field} 存在重复引用 ${refId}`);
            uniq.add(refId);
            if (!frameworkIds.has(refId)) {
              throw new Error(`奇招 ${tactic.id} 的 ${field} 指向无效框架 ${refId}`);
            }
          }
        }
      }

      const unavailableSet = new Set<string>();
      for (const civEn of tactic.unavailableCivs?.civs ?? []) {
        if (!civByEn(civEn)) throw new Error(`战术 ${tactic.id} 包含未知不可用文明：${civEn}`);
        unavailableSet.add(civEn);
      }
      for (const item of tactic.applicableCivs) {
        if (!civByEn(item.civ)) throw new Error(`战术 ${tactic.id} 包含未知适用文明：${item.civ}`);
        if (unavailableSet.has(item.civ)) {
          throw new Error(`战术 ${tactic.id} 的适用文明与不可用文明重叠：${item.civ}`);
        }
      }
      for (const item of tactic.targetCivs) {
        if (!civByEn(item.civ)) throw new Error(`战术 ${tactic.id} 包含未知针对文明：${item.civ}`);
      }
      for (const tool of tactic.tools) {
        if (!isSafeInternalToolRoute(tool.to)) {
          throw new Error(`战术 ${tactic.id} 包含不安全工具链接：${tool.to}`);
        }
      }
    }
  }
}

/** 单源由 trick 条目反向派生每个 framework 卡片上的关联奇招列表。 */
export function deriveRelatedTricks(tactics: readonly MapTacticEntry[]): Map<string, RelatedTricks> {
  const map = new Map<string, RelatedTricks>();
  for (const tactic of tactics) {
    if (tactic.tier === 'framework') {
      map.set(tactic.id, { attachedTricks: [], counteredByTricks: [] });
    }
  }
  for (const tactic of tactics) {
    if (tactic.tier !== 'trick') continue;
    for (const targetId of tactic.attachesToFrameworks ?? []) {
      map.get(targetId)?.attachedTricks.push(tactic);
    }
    for (const targetId of tactic.countersFrameworks ?? []) {
      map.get(targetId)?.counteredByTricks.push(tactic);
    }
  }
  return map;
}

/** 计算单个战术条目在已选文明与视角下的命中信息。 */
export function getTacticCivMatches(tactic: MapTacticEntry, civ: string, role: MapTacticRole): TacticCivMatch[] {
  if (!civ) return [];
  const matches: TacticCivMatch[] = [];
  const isUnavailable = Boolean(tactic.unavailableCivs?.civs.includes(civ));
  if (role === 'all' || role === 'self') {
    const applicable = !isUnavailable ? tactic.applicableCivs.find((item) => item.civ === civ) : undefined;
    if (applicable) matches.push({ role: 'self', civ, reason: applicable.reason });
  }
  if (role === 'all' || role === 'counter') {
    const target = tactic.targetCivs.find((item) => item.civ === civ);
    if (target) matches.push({ role: 'counter', civ, reason: target.reason });
  }
  return matches;
}

function matchesBaseDimensions(tactic: MapTacticEntry, filters: Pick<MapTacticsFilters, 'tier' | 'age'>): boolean {
  if (filters.tier !== 'all' && tactic.tier !== filters.tier) return false;
  if (filters.age !== 'all' && !tactic.ages.includes(filters.age)) return false;
  return true;
}

export function tacticMatchesFilters(tactic: MapTacticEntry, filters: MapTacticsFilters): boolean {
  if (!matchesBaseDimensions(tactic, filters)) return false;
  if (!filters.civ) return true;
  return getTacticCivMatches(tactic, filters.civ, filters.role).length > 0;
}

export function filterMapTactics(tactics: readonly MapTacticEntry[], filters: MapTacticsFilters): FilteredMapTacticsResult {
  const items = tactics.filter((tactic) => tacticMatchesFilters(tactic, filters));
  const frameworks = items.filter((tactic) => tactic.tier === 'framework');
  const tricks = items.filter((tactic) => tactic.tier === 'trick');
  let emptyDiagnosis: MapTacticsEmptyDiagnosis | null = null;
  if (items.length === 0) {
    if (filters.civ && filters.role !== 'counter') {
      const blocked = tactics.find((tactic) => matchesBaseDimensions(tactic, filters) && tactic.unavailableCivs?.civs.includes(filters.civ));
      if (blocked?.unavailableCivs) {
        emptyDiagnosis = {
          kind: 'unavailable',
          civ: filters.civ,
          tacticTitle: blocked.title,
          reason: blocked.unavailableCivs.reason,
        };
      }
    }
    emptyDiagnosis ??= { kind: 'empty' };
  }
  return { items, frameworks, tricks, emptyDiagnosis };
}

export function hasActiveMapTacticsFilters(filters: MapTacticsFilters): boolean {
  return filters.civ !== '' || filters.role !== 'all' || filters.tier !== 'all' || filters.age !== 'all';
}

function isTier(value: string): value is MapTacticTier {
  return (MAP_TACTIC_TIERS as readonly string[]).includes(value);
}

function isAge(value: string): value is MapTacticAge {
  return (MAP_TACTIC_AGES as readonly string[]).includes(value);
}

/** 从 URL query 解码战术与机制筛选参数；支持 civ 大小写静默规范化与按地图能力校验非法或重复参数。 */
export function decodeMapTacticsQuery(params: URLSearchParams, options?: DecodeMapTacticsOptions): MapTacticsQueryResult {
  const hasTactics = options?.hasTactics !== false;
  let hadInvalidParam = false;
  let needsCanonicalSync = false;
  let civ = '';
  let role: MapTacticRole = 'all';
  let tier: MapTacticTierFilter = 'all';
  let age: MapTacticAgeFilter = 'all';

  const civValues = params.getAll('civ');
  if (civValues.length > 1) {
    hadInvalidParam = true;
  } else if (civValues.length === 1) {
    const candidate = civValues[0] ?? '';
    if (!candidate) {
      hadInvalidParam = true;
    } else if (civByEn(candidate)) {
      civ = candidate;
    } else {
      const matched = catalogCivByRouteEn(civs, candidate);
      if (matched) {
        civ = matched.en;
        needsCanonicalSync = true;
      } else {
        hadInvalidParam = true;
      }
    }
  }

  const roleValues = params.getAll('role');
  if (!hasTactics) {
    if (roleValues.length > 0) hadInvalidParam = true;
  } else if (roleValues.length > 1) {
    hadInvalidParam = true;
  } else if (roleValues.length === 1) {
    const candidate = roleValues[0] ?? '';
    if (candidate === 'self' || candidate === 'counter') {
      if (civ) {
        role = candidate;
      } else {
        hadInvalidParam = true;
      }
    } else {
      hadInvalidParam = true;
    }
  }

  const tierValues = params.getAll('tier');
  if (!hasTactics) {
    if (tierValues.length > 0) hadInvalidParam = true;
  } else if (tierValues.length > 1) {
    hadInvalidParam = true;
  } else if (tierValues.length === 1) {
    const candidate = tierValues[0] ?? '';
    if (isTier(candidate)) {
      tier = candidate;
    } else {
      hadInvalidParam = true;
    }
  }

  const ageValues = params.getAll('age');
  if (!hasTactics) {
    if (ageValues.length > 0) hadInvalidParam = true;
  } else if (ageValues.length > 1) {
    hadInvalidParam = true;
  } else if (ageValues.length === 1) {
    const candidate = ageValues[0] ?? '';
    if (isAge(candidate)) {
      age = candidate;
    } else {
      hadInvalidParam = true;
    }
  }

  return { filters: { civ, role, tier, age }, hadInvalidParam, needsCanonicalSync };
}

/** 将战术筛选态编码回 URLSearchParams；默认值省略，仅在需要或原有 map 参数时写入 mapId。 */
export function encodeMapTacticsQuery(base: URLSearchParams, filters: MapTacticsFilters, mapId?: string): URLSearchParams {
  const next = new URLSearchParams(base);
  for (const key of TACTIC_QUERY_KEYS) next.delete(key);
  const effectiveRole: MapTacticRole = filters.civ ? filters.role : 'all';
  const anyActive = filters.civ !== '' || effectiveRole !== 'all' || filters.tier !== 'all' || filters.age !== 'all';
  if (mapId && (next.has('map') || anyActive)) {
    next.set('map', mapId);
  }
  if (filters.civ) next.set('civ', filters.civ);
  if (filters.civ && effectiveRole !== 'all') next.set('role', effectiveRole);
  if (filters.tier !== 'all') next.set('tier', filters.tier);
  if (filters.age !== 'all') next.set('age', filters.age);
  return next;
}

/** 双向框架/奇招跳链时自动放宽会隐藏目标卡片的冲突筛选条件。 */
export function resolveJumpFilters(target: MapTacticEntry, current: MapTacticsFilters): JumpResolution {
  const next: MapTacticsFilters = { ...current };
  const relaxedLabels: string[] = [];

  if (next.tier !== 'all' && next.tier !== target.tier) {
    next.tier = 'all';
    relaxedLabels.push('战术层级');
  }
  if (next.age !== 'all' && !target.ages.includes(next.age)) {
    next.age = 'all';
    relaxedLabels.push('时代窗口');
  }
  if (next.civ && !tacticMatchesFilters(target, next)) {
    if (next.role !== 'all') {
      const relaxedRole: MapTacticsFilters = { ...next, role: 'all' };
      if (tacticMatchesFilters(target, relaxedRole)) {
        next.role = 'all';
        relaxedLabels.push('攻防视角');
      } else {
        next.civ = '';
        next.role = 'all';
        relaxedLabels.push('文明与视角');
      }
    } else {
      next.civ = '';
      relaxedLabels.push('文明筛选');
    }
  }

  return { nextFilters: next, relaxedLabels };
}

export function formatAgesLabel(ages: readonly MapTacticAge[]): string {
  return ages.map((age) => AGE_LABEL[age]).join(' / ');
}

export type MapTacticToolKind = 'prefill' | 'generic';

const TOOL_ACTION_PREFIXES = ['前往', '打开', '计算', '查看'] as const;

/**
 * Issue 1685：工具链是否带可复现参数的分类。
 * 有效键必须同时满足：key 非空、value 非空、key 在 query 中不重复。
 * 空 key/空 value/重复 key 本身不算有效；只要仍存在至少一个有效键，整条链接就是 prefill。
 */
export function classifyMapTacticToolLink(to: string): MapTacticToolKind {
  const queryIndex = to.indexOf('?');
  if (queryIndex < 0) return 'generic';
  const query = to.slice(queryIndex + 1);
  if (!query) return 'generic';
  const params = new URLSearchParams(query);
  const counts = new Map<string, number>();
  for (const [key] of params) counts.set(key, (counts.get(key) ?? 0) + 1);
  for (const [key, value] of params) {
    if (!key || !value || (counts.get(key) ?? 0) !== 1) continue;
    return 'prefill';
  }
  return 'generic';
}

/** Issue 1685：展示层文案转换；不改动原始 JSON label。 */
export function mapTacticToolDisplayLabel(tool: MapTacticToolLink): { kind: MapTacticToolKind; text: string } {
  const kind = classifyMapTacticToolLink(tool.to);
  const original = tool.label.trim();
  const prefix = TOOL_ACTION_PREFIXES.find((word) => original.startsWith(word));
  const base = (prefix ? original.slice(prefix.length) : original).trim();
  let detail = base;
  if (kind === 'prefill') {
    const example = base.match(/（([^（）]+)）$/u);
    if (example?.[1]?.trim()) detail = example[1].trim();
  }
  return { kind, text: `${kind === 'prefill' ? '用此示例计算' : '打开工具'} · ${detail}` };
}
