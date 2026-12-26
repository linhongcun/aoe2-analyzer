import { TECH_AKA } from '../../../data/aliases';
import { civByEn } from '../../../data';
import { DLCS } from '../../../domain/dlc';
import { techReleaseMatches } from '../../../domain/introductions';
import { norm, pyMatch } from '../../../domain/searchText';
import type { Tech } from '../../../domain/types';

export interface TechListFilters {
  query: string;
  type: string;
  age: string;
  building: string;
  release: string;
}

const TECH_RELEASE_ORDER = [
  'dlc:0',
  'dlc:1',
  'dlc:2',
  'dlc:3',
  'dlc:4',
  'dlc:5',
  'update:42848',
  'dlc:6',
  'dlc:7',
  'dlc:8',
  'update:81058',
  'dlc:9',
  'dlc:10',
  'update:99311',
  'update:141935',
  'dlc:11',
  'dlc:12',
  'dlc:13',
] as const;

const TECH_RELEASE_RANK = new Map<string, number>(TECH_RELEASE_ORDER.map((release, rank) => [release, rank]));
const UNKNOWN_UPDATE_RANK = TECH_RELEASE_ORDER.length;
const UNLABELED_RANK = UNKNOWN_UPDATE_RANK + 1;

function techReleaseRank(tech: Pick<Tech, 'dlc' | 'introducedUpdate'>): number {
  if (tech.introducedUpdate) return TECH_RELEASE_RANK.get(`update:${tech.introducedUpdate}`) ?? UNKNOWN_UPDATE_RANK;
  if (tech.dlc === null) return UNLABELED_RANK;
  return TECH_RELEASE_RANK.get(`dlc:${tech.dlc}`) ?? UNLABELED_RANK;
}

/**
 * 目录搜索：norm 后的中文名、英文名、效果 `desc` 包含查询，或 pyMatch，或已收录 TECH_AKA。
 * 不查 descEn，不查文明名，不打分，不改顺序。
 */
export function techQueryMatches(t: Pick<Tech, 'id' | 'en' | 'zh' | 'desc' | 'py' | 'pyi'>, raw: string): boolean {
  const q = norm(raw);
  if (!q) return true;
  if (norm(t.en).includes(q) || norm(t.zh).includes(q) || norm(t.desc).includes(q)) return true;
  if (TECH_AKA[t.id]?.some((alias) => norm(alias).includes(q))) return true;
  return pyMatch(t, q);
}

export function techMatches(t: Tech, filters: TechListFilters): boolean {
  return (
    techQueryMatches(t, filters.query) &&
    (!filters.type || t.type === filters.type) &&
    (!filters.age || t.age === +filters.age) &&
    (!filters.building || String(t.b) === filters.building) &&
    techReleaseMatches(t, filters.release)
  );
}

/** 默认按首次引入版本排序，同版本保留 techs.json 源顺序。 */
export function filterTechList(list: readonly Tech[], filters: TechListFilters): Tech[] {
  return list
    .map((tech, index) => ({ tech, index }))
    .filter(({ tech }) => techMatches(tech, filters))
    .sort((a, b) => techReleaseRank(a.tech) - techReleaseRank(b.tech) || a.index - b.index)
    .map(({ tech }) => tech);
}

/** 主研究建筑 ID 列表，按首次出现顺序去重。 */
export function techBuildingOptions(list: readonly Pick<Tech, 'b'>[]): number[] {
  return [...new Set(list.map((t) => t.b))];
}

/** 与 techReleaseMatches(..., 'none') 同一条：dlc 为 null 且没有免费更新号。 */
export function techIsUnlabeled(t: Pick<Tech, 'dlc' | 'introducedUpdate'>): boolean {
  return t.dlc === null && !t.introducedUpdate;
}

export function unlabeledTechCount(list: readonly Pick<Tech, 'dlc' | 'introducedUpdate'>[]): number {
  return list.filter((t) => techIsUnlabeled(t)).length;
}

/** 仅独特科技显示文明中文名。区域科技和通用科技（含单文明研究）留空。 */
export function techCivLabel(t: Pick<Tech, 'type' | 'civs'>): string {
  if (t.type !== 'UniqueTech') return '';
  return t.civs
    .map((en) => civByEn(en)?.zh)
    .filter((zh): zh is string => !!zh)
    .join('/');
}

/** 原版行不写「国王时代」；免费更新和未标注仍写出来。 */
export function techReleaseLabel(t: Pick<Tech, 'dlc' | 'introducedUpdate'>): string {
  if (t.introducedUpdate) return `免费更新 · ${t.introducedUpdate}`;
  if (techIsUnlabeled(t)) return '未标注';
  if (t.dlc === 0) return '';
  return t.dlc == null ? '' : (DLCS[t.dlc]?.zh ?? '');
}
