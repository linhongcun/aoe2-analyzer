/** issue 1567：单位详情「各文明满科技对照」科技多选反查纯领域逻辑。 */
import { parsePosInt } from '../shared/utils/queryCodec';
import { filterCivRankRows, type CivRankFilterResult } from './civRankShared';
import type { Tech } from './types';

export interface UnitCivRankFilterTech { id: number; zh: string; age: number; pic: Tech['pic']; buildingZh: string; availableCount: number; totalCount: number; }
export interface UnitRankUrlNotice { kind: 'partial' | 'all'; ignoredTokens: string[]; }
export type UnitRankEmptyState =
  | { kind: 'none' }
  | { kind: 'tech-zero'; selectedTechs: readonly UnitCivRankFilterTech[]; hasQuery: boolean }
  | { kind: 'tech-plus-search-excluded'; query: string; matchedTechCount: number }
  | { kind: 'tech-plus-search-other'; query: string; baseMessage: string }
  | { kind: 'search-only'; message: string };

type RawTechToken = { kind: 'id'; id: number; raw: string } | { kind: 'invalid'; label: string };
interface UnitRankQueryParsed {
  hasRankTech: boolean; hasRankAge: boolean; duplicateRankTech: boolean;
  rankAge: number | null; rankAgeInvalid: boolean; invalidAgeDisplay: string | null; tokens: RawTechToken[];
}

const MAX_IGNORED_DISPLAY = 8;
const MAX_TOKEN_LEN = 24;

export function deriveUnitRankFilterTechs(unionList: readonly Tech[], rows: readonly { missingTechs: readonly { id: number }[] }[]): UnitCivRankFilterTech[] {
  const totalCount = rows.length;
  if (totalCount < 2 || !unionList.length) return [];
  const missingCounts = new Map<number, number>();
  for (const row of rows) for (const m of row.missingTechs) missingCounts.set(m.id, (missingCounts.get(m.id) ?? 0) + 1);
  return unionList.flatMap((t) => {
    const availableCount = totalCount - (missingCounts.get(t.id) ?? 0);
    return availableCount > 0 && availableCount < totalCount ? [{ id: t.id, zh: t.zh, age: t.age, pic: t.pic, buildingZh: t.bz.trim(), availableCount, totalCount }] : [];
  });
}

export function filterRowsByTechs<Row extends { missingTechs: readonly { id: number }[] }>(rows: readonly Row[], selectedTechIds: readonly number[]): Row[] {
  if (!selectedTechIds.length) return [...rows];
  const selSet = new Set(selectedTechIds);
  return rows.filter((row) => !row.missingTechs.some((m) => selSet.has(m.id)));
}

export function reconcileTechFilterOnAgeChange(
  selectedTechIds: readonly number[], prevFilterTechs: readonly UnitCivRankFilterTech[], nextFilterTechs: readonly UnitCivRankFilterTech[],
): { keptIds: number[]; removedTechs: UnitCivRankFilterTech[] } {
  if (!selectedTechIds.length) return { keptIds: [], removedTechs: [] };
  const selectedSet = new Set(selectedTechIds), nextIds = new Set(nextFilterTechs.map((t) => t.id));
  const keptIds: number[] = [], removedTechs: UnitCivRankFilterTech[] = [];
  for (const tech of prevFilterTechs) {
    if (!selectedSet.has(tech.id)) continue;
    if (nextIds.has(tech.id)) keptIds.push(tech.id);
    else removedTechs.push(tech);
  }
  return { keptIds: keptIds.sort((a, b) => a - b), removedTechs };
}

export function reconcilePkOnTechFilter<Row extends { civ: string; civZh: string }>(
  selectedCivs: readonly string[], matchedRows: readonly Row[], rowByCiv: ReadonlyMap<string, Row>,
): { keptCivs: string[]; removedNames: string[] } {
  if (!selectedCivs.length) return { keptCivs: [], removedNames: [] };
  const matchedSet = new Set(matchedRows.map((r) => r.civ));
  const keptCivs: string[] = [], removedNames: string[] = [];
  for (const civ of selectedCivs) {
    if (matchedSet.has(civ)) keptCivs.push(civ);
    else removedNames.push(rowByCiv.get(civ)?.civZh ?? civ);
  }
  return { keptCivs, removedNames };
}

export function classifyUnitRankEmptyState<Row extends { civ: string; civZh: string }>(params: {
  selectedTechs: readonly UnitCivRankFilterTech[]; techFilteredRows: readonly Row[]; allAgeRows: readonly Row[];
  filteredResult: CivRankFilterResult<Row>; rawQuery: string; unit: { zh: string; civs: readonly string[] }; age: number;
}): UnitRankEmptyState {
  const { selectedTechs, techFilteredRows, allAgeRows, filteredResult, rawQuery, unit, age } = params;
  const trimmed = rawQuery.trim();
  if (selectedTechs.length > 0 && !techFilteredRows.length) return { kind: 'tech-zero', selectedTechs, hasQuery: trimmed.length > 0 };
  if (filteredResult.rows.length > 0 || !filteredResult.emptyMessage) return { kind: 'none' };
  if (!selectedTechs.length) return { kind: 'search-only', message: filteredResult.emptyMessage };
  const allAgeCheck = filterCivRankRows(allAgeRows, rawQuery, unit, age, '训练');
  if (allAgeCheck.rows.length > 0) return { kind: 'tech-plus-search-excluded', query: trimmed, matchedTechCount: techFilteredRows.length };
  return { kind: 'tech-plus-search-other', query: trimmed, baseMessage: (allAgeCheck.emptyMessage ?? filteredResult.emptyMessage).replace(/。$/, '') };
}

const splitRawSearch = (search: string): string[] => { const raw = search.startsWith('?') ? search.slice(1) : search; return raw ? raw.split('&') : []; };
function isQueryKey(segment: string, key: 'rankTech' | 'rankAge'): boolean {
  const eq = segment.indexOf('='), rawKey = eq === -1 ? segment : segment.slice(0, eq);
  if (rawKey === key) return true;
  try { return decodeURIComponent(rawKey.replace(/\+/g, ' ')) === key; } catch { return false; }
}

function sanitizeDisplayToken(raw: string): string {
  let decoded: string;
  try { decoded = decodeURIComponent(raw); } catch { decoded = raw; }
  const trimmed = [...decoded].filter((ch) => { const c = ch.charCodeAt(0); return c >= 0x20 && c !== 0x7f; }).join('').trim();
  return !trimmed ? '非法项' : trimmed.length > MAX_TOKEN_LEN ? `${trimmed.slice(0, MAX_TOKEN_LEN)}…` : trimmed;
}

export const hasUnitRankTechParam = (search: string): boolean => splitRawSearch(search).some((seg) => isQueryKey(seg, 'rankTech'));

export function readUnitRankQuery(search: string, availableAges: readonly number[]): UnitRankQueryParsed {
  const segments = splitRawSearch(search);
  const techSegs = segments.filter((s) => isQueryKey(s, 'rankTech')), ageSegs = segments.filter((s) => isQueryKey(s, 'rankAge'));

  let rankAge: number | null = null, rankAgeInvalid = false, invalidAgeDisplay: string | null = null;
  if (ageSegs.length > 1) { rankAgeInvalid = true; invalidAgeDisplay = '重复 rankAge'; }
  else if (ageSegs.length === 1) {
    const seg = ageSegs[0]!, eq = seg.indexOf('=');
    if (eq === -1) { rankAgeInvalid = true; invalidAgeDisplay = 'rankAge'; }
    else {
      const rawVal = seg.slice(eq + 1), parsedAge = parsePosInt(rawVal, 1, 4);
      if (parsedAge !== null && availableAges.includes(parsedAge)) rankAge = parsedAge;
      else { rankAgeInvalid = true; invalidAgeDisplay = rawVal ? `rankAge=${sanitizeDisplayToken(rawVal)}` : 'rankAge='; }
    }
  }

  const tokens: RawTechToken[] = [];
  for (const seg of techSegs) {
    const eq = seg.indexOf('='), rawVal = eq === -1 ? '' : seg.slice(eq + 1);
    if (eq === -1 || rawVal === '') { tokens.push({ kind: 'invalid', label: '空参数' }); continue; }
    for (const part of rawVal.split(/,|%2[cC]/)) {
      if (part === '') { tokens.push({ kind: 'invalid', label: '空项' }); continue; }
      const id = parsePosInt(part);
      if (id !== null) tokens.push({ kind: 'id', id, raw: part });
      else tokens.push({ kind: 'invalid', label: sanitizeDisplayToken(part) });
    }
  }
  return { hasRankTech: techSegs.length > 0, hasRankAge: ageSegs.length > 0, duplicateRankTech: techSegs.length > 1, rankAge, rankAgeInvalid, invalidAgeDisplay, tokens };
}

export function resolveUnitRankUrl(
  search: string, filterTechs: readonly UnitCivRankFilterTech[], availableAges: readonly number[],
): { validTechIds: number[]; notice: UnitRankUrlNotice | null; hasDirtyParams: boolean } {
  const parsed = readUnitRankQuery(search, availableAges);
  if (!parsed.hasRankTech) return { validTechIds: [], notice: null, hasDirtyParams: parsed.rankAgeInvalid };
  const pool = new Set(filterTechs.map((t) => t.id)), validSet = new Set<number>(), ignored: string[] = [];
  const pushIgnored = (label: string) => { if (!ignored.includes(label)) ignored.push(label); };
  for (const tok of parsed.tokens) {
    if (tok.kind === 'id' && pool.has(tok.id)) validSet.add(tok.id);
    else pushIgnored(tok.kind === 'id' ? tok.raw : tok.label);
  }
  if (parsed.rankAgeInvalid && parsed.invalidAgeDisplay) pushIgnored(parsed.invalidAgeDisplay);
  const validTechIds = [...validSet].sort((a, b) => a - b);
  const hasDirtyParams = ignored.length > 0 || parsed.duplicateRankTech || parsed.rankAgeInvalid;
  if (!ignored.length) return { validTechIds, notice: null, hasDirtyParams };
  const ignoredTokens = ignored.length > MAX_IGNORED_DISPLAY ? [...ignored.slice(0, MAX_IGNORED_DISPLAY), `等 ${ignored.length} 项`] : ignored;
  return { validTechIds, notice: { kind: validTechIds.length > 0 ? 'partial' : 'all', ignoredTokens }, hasDirtyParams };
}

export function stripUnitRankQuery(search: string): string {
  const kept = splitRawSearch(search).filter((s) => !isQueryKey(s, 'rankTech') && !isQueryKey(s, 'rankAge'));
  return kept.length ? `?${kept.join('&')}` : '';
}

export function withUnitRankQuery(search: string, selectedTechIds: readonly number[], rankAge: number | null): string {
  const ids = [...new Set(selectedTechIds.filter((id) => Number.isSafeInteger(id) && id > 0))].sort((a, b) => a - b);
  if (!ids.length) return stripUnitRankQuery(search);
  const includeAge = rankAge !== null && Number.isInteger(rankAge) && rankAge >= 1 && rankAge <= 3;
  const out: string[] = [];
  let wroteTech = false, wroteAge = false;
  for (const seg of splitRawSearch(search)) {
    if (isQueryKey(seg, 'rankTech')) { if (!wroteTech) { out.push(`rankTech=${ids.join(',')}`); wroteTech = true; } }
    else if (isQueryKey(seg, 'rankAge')) { if (includeAge && !wroteAge) { out.push(`rankAge=${rankAge}`); wroteAge = true; } }
    else out.push(seg);
  }
  if (!wroteTech) out.push(`rankTech=${ids.join(',')}`);
  if (includeAge && !wroteAge) out.push(`rankAge=${rankAge}`);
  return `?${out.join('&')}`;
}
