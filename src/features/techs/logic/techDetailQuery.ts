import { civByEn } from '../../../data';
import type { Core } from '../../../data';
import type { Tech } from '../../../domain/types';

export const TECH_GROUP_SLUGS = ['infantry', 'cavalry', 'archer', 'siege', 'ship', 'other', 'building'] as const;
export type TechGroupSlug = (typeof TECH_GROUP_SLUGS)[number];

export const TECH_GROUP_TO_ZH: Readonly<Record<TechGroupSlug, string>> = {
  infantry: '步兵',
  cavalry: '骑兵',
  archer: '弓兵',
  siege: '攻城',
  ship: '船只',
  other: '其他',
  building: '建筑',
};

export const TECH_ZH_TO_GROUP: Readonly<Record<string, TechGroupSlug>> = {
  步兵: 'infantry',
  骑兵: 'cavalry',
  弓兵: 'archer',
  攻城: 'siege',
  船只: 'ship',
  其他: 'other',
  建筑: 'building',
};

export const TECH_TAB_SLUGS = ['research', 'cost', 'population', 'affects', 'notes', 'links', 'civs', 'history'] as const;
export type TechTabSlug = (typeof TECH_TAB_SLUGS)[number];

export const TECH_TAB_TO_SECTION_ID: Readonly<Record<TechTabSlug, string>> = {
  research: 'tech-research',
  cost: 'tech-cost-changes',
  population: 'tech-population-changes',
  affects: 'affects',
  notes: 'tech-notes',
  links: 'tech-links',
  civs: 'tech-civs',
  history: 'tech-history',
};

export interface TechTargetRef {
  readonly kind: 'u' | 'b';
  readonly id: number;
  readonly raw: string;
}

export type TechParamErrorKind = 'duplicate' | 'invalid' | 'unknown' | 'missing-tab';

export interface TechQueryError {
  readonly id: string;
  readonly key: string;
  readonly kind: TechParamErrorKind;
  readonly fieldZh: string;
  readonly rawValues: readonly string[];
  readonly display: string;
  readonly removeLabel: string;
  readonly blocksCondition: boolean;
}

export interface ParsedTechQuery {
  readonly civ: string;
  readonly age: number | null;
  readonly target: TechTargetRef | null;
  readonly group: TechGroupSlug | null;
  readonly q: string;
  readonly tab: TechTabSlug | null;
  readonly errors: readonly TechQueryError[];
  readonly hasConditionError: boolean;
  readonly hasAnyError: boolean;
}

const KNOWN_KEYS = new Set(['civ', 'age', 'target', 'group', 'q', 'tab']);
const FIELD_ZH: Readonly<Record<string, string>> = {
  civ: '文明',
  age: '时代',
  target: '对象',
  group: '分类',
  q: '搜索词',
  tab: '章节',
};

export function parseTargetToken(raw: string): TechTargetRef | null {
  const match = /^([ub])([1-9]\d*)$/.exec(raw.trim());
  if (!match) return null;
  const id = Number(match[2]);
  if (!Number.isSafeInteger(id)) return null;
  return { kind: match[1] as 'u' | 'b', id, raw: `${match[1]}${id}` };
}

export function formatTargetToken(kind: 'u' | 'b', id: number): string {
  return `${kind}${id}`;
}

export function parseTechDetailQuery(
  search: string,
  core: Pick<Core, 'unitById' | 'buildingById'> | null,
  availableTabs: ReadonlySet<TechTabSlug>,
): ParsedTechQuery {
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  const keys = [...new Set(params.keys())];
  const errors: TechQueryError[] = [];

  let civ = '';
  let age: number | null = null;
  let target: TechTargetRef | null = null;
  let group: TechGroupSlug | null = null;
  let q = '';
  let tab: TechTabSlug | null = null;

  for (const key of keys) {
    const values = params.getAll(key);
    if (!KNOWN_KEYS.has(key)) {
      errors.push({
        id: `unknown:${key}`,
        key,
        kind: 'unknown',
        fieldZh: key,
        rawValues: values,
        display: `未知参数 · ${key}=${values.join('、')}`,
        removeLabel: '移除参数',
        blocksCondition: false,
      });
      continue;
    }

    const fieldZh = FIELD_ZH[key] ?? key;
    if (values.length > 1) {
      errors.push({
        id: `dup:${key}`,
        key,
        kind: 'duplicate',
        fieldZh,
        rawValues: values,
        display: `${fieldZh}重复 · ${values.join('、')}`,
        removeLabel: `移除${fieldZh}`,
        blocksCondition: key === 'civ' || key === 'age',
      });
      continue;
    }

    const raw = values[0] ?? '';
    if (!raw.trim()) continue;

    if (key === 'civ') {
      const found = civByEn(raw.trim());
      if (found) {
        civ = found.en;
      } else {
        errors.push({
          id: 'invalid:civ',
          key: 'civ',
          kind: 'invalid',
          fieldZh: '文明',
          rawValues: [raw],
          display: `文明无效 · ${raw}`,
          removeLabel: '移除文明',
          blocksCondition: true,
        });
      }
      continue;
    }

    if (key === 'age') {
      if (/^[1-4]$/.test(raw.trim())) {
        age = Number(raw.trim());
      } else {
        errors.push({
          id: 'invalid:age',
          key: 'age',
          kind: 'invalid',
          fieldZh: '时代',
          rawValues: [raw],
          display: `时代无效 · ${raw}`,
          removeLabel: '移除时代',
          blocksCondition: true,
        });
      }
      continue;
    }

    if (key === 'target') {
      const parsed = parseTargetToken(raw);
      const exists = parsed && (!core || (parsed.kind === 'u' ? Boolean(core.unitById[parsed.id]) : Boolean(core.buildingById[parsed.id])));
      if (parsed && exists) {
        target = parsed;
      } else {
        errors.push({
          id: 'invalid:target',
          key: 'target',
          kind: 'invalid',
          fieldZh: '对象',
          rawValues: [raw],
          display: `对象无效 · ${raw}`,
          removeLabel: '移除对象',
          blocksCondition: false,
        });
      }
      continue;
    }

    if (key === 'group') {
      const normalized = raw.trim().toLowerCase() as TechGroupSlug;
      if ((TECH_GROUP_SLUGS as readonly string[]).includes(normalized)) {
        group = normalized;
      } else {
        errors.push({
          id: 'invalid:group',
          key: 'group',
          kind: 'invalid',
          fieldZh: '分类',
          rawValues: [raw],
          display: `分类无效 · ${raw}`,
          removeLabel: '移除分类',
          blocksCondition: false,
        });
      }
      continue;
    }

    if (key === 'q') {
      q = raw.trim();
      continue;
    }

    if (key === 'tab') {
      const normalized = raw.trim().toLowerCase() as TechTabSlug;
      if (!(TECH_TAB_SLUGS as readonly string[]).includes(normalized)) {
        errors.push({
          id: 'invalid:tab',
          key: 'tab',
          kind: 'invalid',
          fieldZh: '章节',
          rawValues: [raw],
          display: `章节不存在 · ${raw}`,
          removeLabel: '移除章节',
          blocksCondition: false,
        });
      } else if (availableTabs.size > 0 && !availableTabs.has(normalized)) {
        errors.push({
          id: 'missing:tab',
          key: 'tab',
          kind: 'missing-tab',
          fieldZh: '章节',
          rawValues: [raw],
          display: `章节不存在 · ${raw}`,
          removeLabel: '移除章节',
          blocksCondition: false,
        });
      } else {
        tab = normalized;
      }
    }
  }

  return {
    civ,
    age,
    target,
    group,
    q,
    tab,
    errors,
    hasConditionError: errors.some((e) => e.blocksCondition),
    hasAnyError: errors.length > 0,
  };
}

export interface TechQueryPatch {
  readonly civ?: string | null;
  readonly age?: number | null;
  readonly target?: string | null;
  readonly group?: TechGroupSlug | null;
  readonly q?: string | null;
  readonly tab?: TechTabSlug | null;
  readonly removeKey?: string;
}

/** 保持未知/待修正参数不被悄悄丢弃，除非显式删除；仅写入已提交的合法条件，默认值省略。 */
export function buildTechDetailSearch(currentSearch: string, patch: TechQueryPatch): string {
  const next = new URLSearchParams(currentSearch.startsWith('?') ? currentSearch.slice(1) : currentSearch);

  if (patch.removeKey !== undefined) {
    next.delete(patch.removeKey);
  }
  if (patch.civ !== undefined) {
    next.delete('civ');
    if (patch.civ) next.set('civ', patch.civ);
  }
  if (patch.age !== undefined) {
    next.delete('age');
    if (patch.age !== null && patch.age >= 1 && patch.age <= 4) next.set('age', String(patch.age));
  }
  if (patch.target !== undefined) {
    next.delete('target');
    if (patch.target) next.set('target', patch.target);
  }
  if (patch.group !== undefined) {
    next.delete('group');
    if (patch.group) next.set('group', patch.group);
  }
  if (patch.q !== undefined) {
    next.delete('q');
    if (patch.q && patch.q.trim()) next.set('q', patch.q.trim());
  }
  if (patch.tab !== undefined) {
    next.delete('tab');
    if (patch.tab) next.set('tab', patch.tab);
  }

  const ordered = new URLSearchParams();
  for (const key of ['tab', 'civ', 'age', 'group', 'q', 'target']) {
    for (const val of next.getAll(key)) ordered.append(key, val);
    next.delete(key);
  }
  for (const [key, val] of next.entries()) ordered.append(key, val);
  const str = ordered.toString();
  return str ? `?${str}` : '';
}

/** 仅序列化合法已提交条件，剔除错误/未知参数，供复制链接与分享图使用。 */
export function buildCleanTechShareSearch(parsed: ParsedTechQuery): string {
  const params = new URLSearchParams();
  if (parsed.tab) params.set('tab', parsed.tab);
  if (parsed.civ) params.set('civ', parsed.civ);
  if (parsed.age !== null) params.set('age', String(parsed.age));
  if (parsed.group) params.set('group', parsed.group);
  if (parsed.q) params.set('q', parsed.q);
  if (parsed.target) params.set('target', parsed.target.raw);
  const str = params.toString();
  return str ? `?${str}` : '';
}

/** 跨科技跳转只继承明确文明和时代，清本页对象与筛选。 */
export function buildSiblingTechHref(techId: number, civ: string, age: number | null): string {
  const params = new URLSearchParams();
  if (civ) params.set('civ', civ);
  if (age !== null) params.set('age', String(age));
  const str = params.toString();
  return str ? `/tech/${techId}?${str}` : `/tech/${techId}`;
}

export function extractOriginTreeCiv(state: unknown): string | null {
  if (!state || typeof state !== 'object' || Array.isArray(state)) return null;
  const detail = (state as Record<string, unknown>).treeSummaryDetail;
  if (!detail || typeof detail !== 'object' || Array.isArray(detail)) return null;
  const civ = (detail as Record<string, unknown>).civ;
  return typeof civ === 'string' && civ.length > 0 ? civ : null;
}

export function availableTechTabs(
  tech: Tech,
  opts: { hasCostChanges: boolean; hasPopChanges: boolean; hasAffects: boolean; hasNotes: boolean },
): Set<TechTabSlug> {
  const tabs = new Set<TechTabSlug>(['research', 'links', 'civs', 'history']);
  if (opts.hasCostChanges) tabs.add('cost');
  if (opts.hasPopChanges) tabs.add('population');
  if (opts.hasAffects) tabs.add('affects');
  if (opts.hasNotes || tech.desc.trim().length > 0) tabs.add('notes');
  return tabs;
}

export interface TechDetailReturnAnchor {
  readonly techId: number;
  readonly rowKey: string;
  readonly triggerSelector: string;
  readonly topOffset: number;
  readonly expandedAll: boolean;
  readonly expandedLineKey?: string;
  readonly scrollY: number;
  readonly createdAt: number;
}

const RETURN_ANCHOR_PREFIX = 'aoe2.techDetailReturn.v1:';

export function captureTechDetailReturn(locationKey: string, anchor: Omit<TechDetailReturnAnchor, 'createdAt'>): void {
  if (typeof window === 'undefined' || !locationKey) return;
  try {
    const payload: TechDetailReturnAnchor = { ...anchor, createdAt: Date.now() };
    window.sessionStorage.setItem(`${RETURN_ANCHOR_PREFIX}${locationKey}`, JSON.stringify(payload));
  } catch {
    // 忽略受限环境存储异常
  }
}

export function consumeTechDetailReturn(locationKey: string, techId: number): TechDetailReturnAnchor | null {
  if (typeof window === 'undefined' || !locationKey) return null;
  const storageKey = `${RETURN_ANCHOR_PREFIX}${locationKey}`;
  try {
    const raw = window.sessionStorage.getItem(storageKey);
    if (!raw) return null;
    window.sessionStorage.removeItem(storageKey);
    const parsed = JSON.parse(raw) as Partial<TechDetailReturnAnchor>;
    if (
      parsed.techId !== techId ||
      typeof parsed.rowKey !== 'string' ||
      typeof parsed.triggerSelector !== 'string' ||
      typeof parsed.topOffset !== 'number' ||
      !Number.isFinite(parsed.topOffset)
    ) {
      return null;
    }
    return {
      techId: parsed.techId,
      rowKey: parsed.rowKey,
      triggerSelector: parsed.triggerSelector,
      topOffset: parsed.topOffset,
      expandedAll: parsed.expandedAll === true,
      ...(typeof parsed.expandedLineKey === 'string' ? { expandedLineKey: parsed.expandedLineKey } : {}),
      scrollY: typeof parsed.scrollY === 'number' && Number.isFinite(parsed.scrollY) ? parsed.scrollY : 0,
      createdAt: typeof parsed.createdAt === 'number' ? parsed.createdAt : 0,
    };
  } catch {
    return null;
  }
}
