import raw from '../../data/game/patch-search.json';
import validatePatchSearch from '../content/schema/compiled/patch-search.mjs';
import { readValidatedJson } from '../data/validatedJson';
import type { SearchItem } from './search';

export interface PatchSearchRow {
  id: string;
  date: string;
  title?: string;
}

const rows = readValidatedJson<PatchSearchRow[]>(raw, validatePatchSearch, '补丁搜索索引');

/** 补丁轻量搜索索引：只含编号、档案原题与日期，绝不打包补丁正文。 */
export const PATCH_SEARCH_ITEMS: SearchItem[] = rows.map((row) => {
  const title = row.title?.trim();
  const titleHasId = !!title?.includes(row.id);
  return {
    kind: 'patch',
    id: 'patch-' + row.id,
    zh: title ?? 'DE Update ' + row.id,
    displayZh: titleHasId ? undefined : '补丁 ' + row.id,
    en: 'DE Update ' + row.id,
    href: '/patches/' + row.id,
    sub: title && !titleHasId ? `${title} · ${row.date}` : `版本更新 · ${row.date}`,
    badge: '补丁',
    aliases: [row.id, '补丁 ' + row.id, '补丁' + row.id],
  };
});
