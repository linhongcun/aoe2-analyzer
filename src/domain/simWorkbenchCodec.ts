/** Issue 1912：科技模拟器工作台 URL 查询参数编解码与 localStorage 记忆安全读写（CORE-free）。 */
import { isPlainRecord, parsePosInt } from '../shared/utils/queryCodec';

export const SIM_LAST_STORAGE_KEY = 'aoe2-sim-last-v1';
export const SIM_LAST_STORAGE_VERSION = 1;
const RECOGNIZED_QUERY_KEYS = new Set(['u', 'civ', 'age', 'techs', 'cmp', 'relics']);

export interface StorageLike { getItem(key: string): string | null; setItem(key: string, value: string): void; removeItem(key: string): void; }
export interface SimLastMemory { v: 1; unitId: number; civ: string; }
export interface ParsedSimWorkbenchQuery {
  hasExplicitParams: boolean; hasUnitParam: boolean; rawUnit: string | null; unitId: number | null;
  hasCivParam: boolean; rawCiv: string | null; age: number | null; techIds: number[];
  cmp: string | null; relicsRaw: string | null; dirty: boolean;
}

export function parseSimWorkbenchQuery(search: string): ParsedSimWorkbenchQuery {
  const raw = search.startsWith('?') ? search.slice(1) : search;
  const params = new URLSearchParams(raw);
  const keyCounts = new Map<string, number>();
  let hasExplicitParams = false, dirty = raw.includes('%2C') || raw.includes('%2c');

  for (const [key] of params.entries()) {
    const count = (keyCounts.get(key) ?? 0) + 1;
    keyCounts.set(key, count);
    if (RECOGNIZED_QUERY_KEYS.has(key)) { hasExplicitParams = true; if (count > 1) dirty = true; }
    else dirty = true;
  }

  const hasUnitParam = params.has('u'), rawUnit = hasUnitParam ? params.get('u') : null;
  const unitId = hasUnitParam ? parsePosInt(rawUnit) : null;
  if (hasUnitParam && unitId === null) dirty = true;

  const hasCivParam = params.has('civ'), rawCiv = hasCivParam ? params.get('civ') : null;
  if (hasCivParam && (!rawCiv || rawCiv.trim() !== rawCiv)) dirty = true;

  const hasAge = params.has('age');
  const age = hasAge ? parsePosInt(params.get('age'), 1, 4) : null;
  if (hasAge && age === null) dirty = true;

  const techIds: number[] = [];
  if (params.has('techs')) {
    const rawTechs = params.get('techs') ?? '';
    if (rawTechs.length) {
      const seen = new Set<number>();
      let prev = -1;
      for (const token of rawTechs.split(',')) {
        const id = parsePosInt(token);
        if (id === null || seen.has(id)) { dirty = true; continue; }
        if (id < prev) dirty = true;
        prev = id;
        seen.add(id);
        techIds.push(id);
      }
    }
  }

  const cmp = params.has('cmp') ? params.get('cmp') : null;
  if (cmp === '') dirty = true;
  const relicsRaw = params.has('relics') ? params.get('relics') : null;
  return { hasExplicitParams, hasUnitParam, rawUnit, unitId, hasCivParam, rawCiv, age, techIds, cmp, relicsRaw, dirty };
}

export function encodeSimWorkbenchQuery(input: {
  unitId: number; civ: string; age: number; techIds: Iterable<number>; cmp?: string; relics?: number; hasRelicBonus?: boolean;
}): string {
  const sortedTechs = [...new Set(input.techIds)].filter((id) => Number.isSafeInteger(id) && id > 0).sort((a, b) => a - b);
  const parts = [`u=${input.unitId}`, `civ=${encodeURIComponent(input.civ)}`, `age=${input.age}`, `techs=${sortedTechs.join(',')}`];
  if (input.cmp) parts.push(`cmp=${encodeURIComponent(input.cmp)}`);
  const relics = input.relics && input.relics > 0 && input.hasRelicBonus !== false ? Math.floor(input.relics) : 0;
  if (relics > 0) parts.push(`relics=${relics}`);
  return `?${parts.join('&')}`;
}

export function readLastSimMemory(storage: StorageLike | null | undefined): SimLastMemory | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(SIM_LAST_STORAGE_KEY);
    if (!raw) return null;
    const obj: unknown = JSON.parse(raw);
    if (!isPlainRecord(obj) || obj.v !== SIM_LAST_STORAGE_VERSION) return null;
    if (typeof obj.unitId !== 'number' || !Number.isSafeInteger(obj.unitId) || obj.unitId <= 0 || typeof obj.civ !== 'string' || !obj.civ.length) return null;
    return { v: 1, unitId: obj.unitId, civ: obj.civ };
  } catch { return null; }
}

export function writeLastSimMemory(storage: StorageLike | null | undefined, unitId: number, civ: string): void {
  try { storage?.setItem(SIM_LAST_STORAGE_KEY, JSON.stringify({ v: SIM_LAST_STORAGE_VERSION, unitId, civ })); } catch { /* ignore */ }
}

export function clearLastSimMemory(storage: StorageLike | null | undefined): void {
  try { storage?.removeItem(SIM_LAST_STORAGE_KEY); } catch { /* ignore */ }
}
