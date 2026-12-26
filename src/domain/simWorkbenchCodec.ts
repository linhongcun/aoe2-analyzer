/** Issue 1912 / issue 2619：科技模拟器工作台 URL 查询参数编解码与 localStorage 记忆安全读写（CORE-free）。 */
import { isPlainRecord, parsePosInt } from '../shared/utils/queryCodec';

export const SIM_LAST_STORAGE_KEY = 'aoe2-sim-last-v1';
export const SIM_LAST_STORAGE_VERSION = 1;
export type SimWorkbenchTab = 'stats' | 'audit';
const CONFIG_QUERY_KEYS = new Set(['u', 'civ', 'age', 'techs', 'cmp', 'relics', 'opp']);
const RECOGNIZED_QUERY_KEYS = new Set([...CONFIG_QUERY_KEYS, 'tab']);

export interface StorageLike { getItem(key: string): string | null; setItem(key: string, value: string): void; removeItem(key: string): void; }
export interface SimLastMemory { v: 1; unitId: number; civ: string; }
export interface AuditOppSpec { readonly uid: number; readonly civ: string; readonly age: 1 | 2 | 3 | 4; readonly techs: 'c' | 'f' | readonly number[]; }
export type ParsedAuditOppToken =
  | { readonly ok: true; readonly spec: AuditOppSpec; readonly needsCanonicalSort: boolean }
  | { readonly ok: false; readonly raw: string };
export interface ParsedSimWorkbenchQuery {
  hasExplicitParams: boolean; hasUnitParam: boolean; rawUnit: string | null; unitId: number | null;
  hasCivParam: boolean; rawCiv: string | null; age: number | null; techIds: number[];
  cmp: string | null; relicsRaw: string | null;
  oppRaw: string | null; oppValues: readonly string[]; hasOppParam: boolean; oppDuplicate: boolean;
  explicitTab: SimWorkbenchTab | null; hasTabParam: boolean; tabDirty: boolean; dirty: boolean;
}

export interface SimLandingTabResolution {
  readonly tab: SimWorkbenchTab;
  readonly source: 'explicit-tab' | 'focus-audit' | 'opp-param' | 'default';
  readonly canonicalTab: SimWorkbenchTab | undefined;
  readonly targetsAuditFocus: boolean;
  readonly consumedFocusAudit: boolean;
}

/** 严格 4 段 opp 参数解析：uid.civ.age.techs（拒绝 3/5 段、乱码、越界与非安全整数）。 */
export function parseAuditOppToken(raw: string): ParsedAuditOppToken {
  const parts = raw.split('.');
  if (parts.length !== 4) return { ok: false, raw };
  const [uidStr, civStr, ageStr, techsStr] = parts as [string, string, string, string];
  if (!/^[1-9]\d*$/.test(uidStr) || !/^[A-Za-z]+$/.test(civStr) || !/^[1-4]$/.test(ageStr)) return { ok: false, raw };
  const uid = Number(uidStr);
  if (!Number.isSafeInteger(uid)) return { ok: false, raw };
  const age = Number(ageStr) as 1 | 2 | 3 | 4;
  if (techsStr === 'c' || techsStr === 'f') {
    return { ok: true, spec: { uid, civ: civStr, age, techs: techsStr }, needsCanonicalSort: false };
  }
  if (techsStr === '') {
    return { ok: true, spec: { uid, civ: civStr, age, techs: [] }, needsCanonicalSort: false };
  }
  if (!/^[1-9]\d*(?:-[1-9]\d*)*$/.test(techsStr)) return { ok: false, raw };
  const rawIds = techsStr.split('-').map(Number);
  if (!rawIds.every(Number.isSafeInteger)) return { ok: false, raw };
  const sortedUnique = [...new Set(rawIds)].sort((a, b) => a - b);
  const needsCanonicalSort = sortedUnique.length !== rawIds.length || sortedUnique.some((id, i) => id !== rawIds[i]);
  return { ok: true, spec: { uid, civ: civStr, age, techs: sortedUnique }, needsCanonicalSort };
}

export function parseSimWorkbenchQuery(search: string): ParsedSimWorkbenchQuery {
  const raw = search.startsWith('?') ? search.slice(1) : search;
  const params = new URLSearchParams(raw);
  const keyCounts = new Map<string, number>();
  let hasExplicitParams = false, dirty = raw.includes('%2C') || raw.includes('%2c');

  for (const [key] of params.entries()) {
    const count = (keyCounts.get(key) ?? 0) + 1;
    keyCounts.set(key, count);
    if (CONFIG_QUERY_KEYS.has(key)) hasExplicitParams = true;
    if (RECOGNIZED_QUERY_KEYS.has(key)) { if (count > 1) dirty = true; }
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
  const oppValues = params.getAll('opp');
  const hasOppParam = oppValues.length > 0;
  const oppDuplicate = oppValues.length > 1;
  const oppRaw = hasOppParam ? oppValues[0]! : null;
  if (oppDuplicate) dirty = true;
  else if (oppRaw !== null) {
    const parsedOpp = parseAuditOppToken(oppRaw);
    if (!parsedOpp.ok || parsedOpp.needsCanonicalSort) dirty = true;
  }

  const tabValues = params.getAll('tab');
  const hasTabParam = tabValues.length > 0;
  let explicitTab: SimWorkbenchTab | null = null;
  let tabDirty = false;
  if (hasTabParam) {
    if (tabValues.length === 1 && (tabValues[0] === 'stats' || tabValues[0] === 'audit')) {
      explicitTab = tabValues[0];
    } else {
      tabDirty = true;
      dirty = true;
    }
  }

  return {
    hasExplicitParams, hasUnitParam, rawUnit, unitId, hasCivParam, rawCiv, age, techIds, cmp, relicsRaw,
    oppRaw, oppValues, hasOppParam, oppDuplicate, explicitTab, hasTabParam, tabDirty, dirty,
  };
}

/** 4 级落点优先级纯函数：explicit tab -> focusAudit -> opp param -> default stats。 */
export function resolveSimulatorLandingTab(
  parsed: Pick<ParsedSimWorkbenchQuery, 'explicitTab' | 'hasOppParam'>,
  state: unknown,
): SimLandingTabResolution {
  const rec = isPlainRecord(state) ? state : null;
  const focusAudit = rec?.focusAudit === true;
  const hasOpp = parsed.hasOppParam;

  if (parsed.explicitTab !== null) {
    const keepStats = parsed.explicitTab === 'stats' && hasOpp;
    return {
      tab: parsed.explicitTab,
      source: 'explicit-tab',
      canonicalTab: parsed.explicitTab === 'audit' ? 'audit' : keepStats ? 'stats' : undefined,
      targetsAuditFocus: parsed.explicitTab === 'audit',
      consumedFocusAudit: focusAudit,
    };
  }
  if (focusAudit) {
    return { tab: 'audit', source: 'focus-audit', canonicalTab: 'audit', targetsAuditFocus: true, consumedFocusAudit: true };
  }
  if (hasOpp) {
    return { tab: 'audit', source: 'opp-param', canonicalTab: undefined, targetsAuditFocus: true, consumedFocusAudit: false };
  }
  return { tab: 'stats', source: 'default', canonicalTab: undefined, targetsAuditFocus: false, consumedFocusAudit: false };
}

export function encodeSimWorkbenchQuery(input: {
  unitId: number; civ: string; age: number; techIds: Iterable<number>; cmp?: string; relics?: number;
  hasRelicBonus?: boolean; opp?: string; oppValues?: readonly string[]; tab?: SimWorkbenchTab;
}): string {
  const sortedTechs = [...new Set(input.techIds)].filter((id) => Number.isSafeInteger(id) && id > 0).sort((a, b) => a - b);
  const parts = [`u=${input.unitId}`, `civ=${encodeURIComponent(input.civ)}`, `age=${input.age}`, `techs=${sortedTechs.join(',')}`];
  if (input.cmp) parts.push(`cmp=${encodeURIComponent(input.cmp)}`);
  const relics = input.relics && input.relics > 0 && input.hasRelicBonus !== false ? Math.floor(input.relics) : 0;
  if (relics > 0) parts.push(`relics=${relics}`);
  const hasOppValues = input.oppValues !== undefined && input.oppValues.length > 0;
  if (hasOppValues) {
    for (const v of input.oppValues!) parts.push(new URLSearchParams([['opp', v]]).toString());
  } else if (input.opp !== undefined && input.opp !== '') {
    parts.push(`opp=${input.opp}`);
  }
  const hasAnyOpp = input.oppValues !== undefined ? input.oppValues.length > 0 : input.opp !== undefined && input.opp !== '';
  if (input.tab === 'audit') parts.push('tab=audit');
  else if (input.tab === 'stats' && hasAnyOpp) parts.push('tab=stats');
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
