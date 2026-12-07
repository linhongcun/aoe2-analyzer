/** 本地多方案收藏存储（issue 1846）：自建 localSlot，零 CORE 依赖，不改 sessionSlot.ts。 */
import type { SimParams } from '../../../domain/buildSim';
import type { CustomBuildGoal } from '../../../domain/customBuildPlanner';
import { getMapPhysicalModel } from '../../../data/mapModels';
import { hasMapHerdChoice, isMapHerdPresetId } from '../../../domain/mapHerdPresets';
import type { DistanceTier, MapHerdPresetId } from '../../../domain/mapModelTypes';
import { parseDistanceTier } from '../../../domain/buildMapEnv';

export const SAVED_BUILDS_STORAGE_KEY = 'aoe2-custom-builds-v1';
export const SAVED_BUILDS_VERSION = 1;
export const SAVED_BUILDS_MAX = 20;
export const SAVED_BUILD_NAME_MAX = 40;
export const SAVED_BUILD_MODEL_VERSION = 'm2-0.2';

export interface RecalcNoticeMeta { name: string; patch: string; modelVersion: string }
export interface SavedBuildMapEnv { mapId: string; tier: DistanceTier; herd?: MapHerdPresetId }
export interface SavedCustomBuild {
  id: string;
  name: string;
  goal: CustomBuildGoal;
  simParams: Partial<SimParams>;
  mapEnv?: SavedBuildMapEnv;
  savedAt: number;
  updatedAt: number;
  savedModelVersion: string;
  savedDataPatch: string;
}
export interface LocalSlot { read(): string | null; write(value: string | null): boolean; isMemoryFallback(): boolean }
export interface SavedBuildsReadResult { items: SavedCustomBuild[]; corruptedCount: number; memoryFallback: boolean }
export type SaveBuildResult =
  | { ok: true; item: SavedCustomBuild; items: SavedCustomBuild[]; memoryFallback: boolean; overwritten: boolean }
  | { ok: false; reason: 'invalid_name' | 'limit_reached'; messageZh: string }
  | { ok: false; reason: 'duplicate_name'; existingId: string; existingName: string; suggestedName: string; messageZh: string };
export type RenameBuildResult =
  | { ok: true; item: SavedCustomBuild; items: SavedCustomBuild[]; memoryFallback: boolean }
  | { ok: false; reason: 'not_found' | 'invalid_name' | 'duplicate_name'; messageZh: string; suggestedName?: string };
export type DuplicateBuildResult =
  | { ok: true; item: SavedCustomBuild; items: SavedCustomBuild[]; memoryFallback: boolean }
  | { ok: false; reason: 'not_found' | 'limit_reached'; messageZh: string };

const deepClone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const isObj = (v: unknown): v is Record<string, unknown> => Boolean(v && typeof v === 'object' && !Array.isArray(v));
const makeId = (now: number) => `sb-${now.toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

export function currentDataPatchLabel(): string {
  try {
    const build = typeof __DATA_SOURCES__ !== 'undefined' ? __DATA_SOURCES__?.patch?.build : undefined;
    return build ? `DE ${build}` : 'DE 188329';
  } catch {
    return 'DE 188329';
  }
}

/** 轻量 localStorage 槽：遇禁用 / SecurityError / QuotaExceededError 自动切会话内存态并显式汇报。 */
export function localSlot(key: string, storage: () => Storage | null = () => (typeof window !== 'undefined' ? window.localStorage : null)): LocalSlot {
  let fallback = false;
  let mem: string | null = null;
  const getStorage = () => {
    if (fallback) return null;
    try {
      const s = storage();
      if (!s) fallback = true;
      return s;
    } catch {
      fallback = true;
      return null;
    }
  };
  return {
    read() {
      const s = getStorage();
      if (!s) return mem;
      try {
        return s.getItem(key);
      } catch {
        fallback = true;
        return mem;
      }
    },
    write(value) {
      mem = value;
      const s = getStorage();
      if (!s) return false;
      try {
        if (value === null) s.removeItem(key);
        else s.setItem(key, value);
        return true;
      } catch {
        fallback = true;
        return false;
      }
    },
    isMemoryFallback: () => fallback,
  };
}

function sanitizeSavedMapEnv(raw: unknown): SavedBuildMapEnv | undefined {
  if (!isObj(raw) || typeof raw.mapId !== 'string') return undefined;
  const model = getMapPhysicalModel(raw.mapId);
  if (!model) return undefined;
  const tier = parseDistanceTier(typeof raw.tier === 'string' ? raw.tier : null).tier;
  const herd = hasMapHerdChoice(model) && isMapHerdPresetId(raw.herd) && raw.herd === 'cow' ? 'cow' : undefined;
  return { mapId: raw.mapId, tier, ...(herd ? { herd } : {}) };
}

function parseSavedItem(raw: unknown): SavedCustomBuild | null {
  if (!isObj(raw) || typeof raw.id !== 'string' || !raw.id.trim() || typeof raw.name !== 'string') return null;
  const name = raw.name.trim();
  if (!name || name.length > SAVED_BUILD_NAME_MAX || !isObj(raw.goal)) return null;
  const g = raw.goal;
  if (typeof g.civ !== 'string' || !g.civ.length || (g.targetAge !== 2 && g.targetAge !== 3 && g.targetAge !== 4)) return null;
  const simParams = isObj(raw.simParams) ? (raw.simParams as Partial<SimParams>) : {};
  const savedAt = typeof raw.savedAt === 'number' && Number.isFinite(raw.savedAt) ? raw.savedAt : Date.now();
  const updatedAt = typeof raw.updatedAt === 'number' && Number.isFinite(raw.updatedAt) ? raw.updatedAt : savedAt;
  const mapEnv = sanitizeSavedMapEnv(raw.mapEnv);
  return {
    id: raw.id,
    name,
    goal: deepClone(g as unknown as CustomBuildGoal),
    simParams: deepClone(simParams),
    ...(mapEnv ? { mapEnv } : {}),
    savedAt,
    updatedAt,
    savedModelVersion: typeof raw.savedModelVersion === 'string' && raw.savedModelVersion ? raw.savedModelVersion : 'unknown',
    savedDataPatch: typeof raw.savedDataPatch === 'string' && raw.savedDataPatch ? raw.savedDataPatch : 'unknown',
  };
}

export function suggestUniqueName(baseName: string, existingNames: ReadonlySet<string>): string {
  const clean = baseName.trim().slice(0, SAVED_BUILD_NAME_MAX);
  for (let n = 2; n <= 99; n++) {
    const suffix = ` (${n})`;
    const candidate = `${clean.slice(0, Math.max(1, SAVED_BUILD_NAME_MAX - suffix.length)).trimEnd()}${suffix}`;
    if (!existingNames.has(candidate)) return candidate;
  }
  return `${clean.slice(0, SAVED_BUILD_NAME_MAX - 4)} (99)`;
}

function makeCopyName(sourceName: string, existingNames: ReadonlySet<string>): string {
  const suffix = ' 副本';
  const first = `${sourceName.trim().slice(0, Math.max(1, SAVED_BUILD_NAME_MAX - suffix.length)).trimEnd()}${suffix}`;
  return existingNames.has(first) ? suggestUniqueName(first, existingNames) : first;
}

export function isSavedBuildVersionMismatch(
  item: Pick<SavedCustomBuild, 'savedModelVersion' | 'savedDataPatch'>,
  currentModelVersion = SAVED_BUILD_MODEL_VERSION,
  currentPatch = currentDataPatchLabel(),
): boolean {
  return item.savedModelVersion !== currentModelVersion || item.savedDataPatch !== currentPatch;
}

export function createSavedBuildsStore(storage?: () => Storage | null) {
  const slot = localSlot(SAVED_BUILDS_STORAGE_KEY, storage);
  const persist = (items: SavedCustomBuild[]) => (slot.write(JSON.stringify({ v: SAVED_BUILDS_VERSION, items })), slot.isMemoryFallback());

  const read = (): SavedBuildsReadResult => {
    const raw = slot.read();
    const empty = (corruptedCount: number): SavedBuildsReadResult => ({ items: [], corruptedCount, memoryFallback: slot.isMemoryFallback() });
    if (raw === null || raw === '') return empty(0);
    let parsed: unknown;
    try { parsed = JSON.parse(raw); } catch { return empty(1); }
    if (!isObj(parsed) || parsed.v !== SAVED_BUILDS_VERSION || !Array.isArray(parsed.items)) return empty(1);
    const items: SavedCustomBuild[] = [];
    const seen = new Set<string>();
    let corruptedCount = 0;
    for (const entry of parsed.items) {
      const valid = parseSavedItem(entry);
      if (!valid || seen.has(valid.id)) { corruptedCount += 1; continue; }
      seen.add(valid.id);
      if (items.length < SAVED_BUILDS_MAX) items.push(valid);
    }
    return { items, corruptedCount, memoryFallback: slot.isMemoryFallback() };
  };

  const save = (
    input: { name: string; goal: CustomBuildGoal; simParams?: Partial<SimParams>; mapEnv?: SavedBuildMapEnv; modelVersion?: string; dataPatch?: string },
    options: { onDuplicate?: 'ask' | 'overwrite' | 'rename'; now?: number } = {},
  ): SaveBuildResult => {
    const trimmed = input.name.trim();
    if (!trimmed || trimmed.length > SAVED_BUILD_NAME_MAX) return { ok: false, reason: 'invalid_name', messageZh: '请输入 1–40 个字符的方案名称' };
    const { items } = read();
    const existing = items.find((x) => x.name === trimmed);
    const now = options.now ?? Date.now();
    const savedModelVersion = input.modelVersion ?? SAVED_BUILD_MODEL_VERSION;
    const savedDataPatch = input.dataPatch ?? currentDataPatchLabel();
    const cleanMapEnv = sanitizeSavedMapEnv(input.mapEnv);
    const makeRecord = (id: string, name: string, savedAt: number): SavedCustomBuild => ({
      id, name, goal: deepClone(input.goal), simParams: deepClone(input.simParams ?? input.goal.simParams ?? {}),
      ...(cleanMapEnv ? { mapEnv: cleanMapEnv } : {}), savedAt, updatedAt: now, savedModelVersion, savedDataPatch,
    });
    const commit = (item: SavedCustomBuild, nextItems: SavedCustomBuild[], overwritten: boolean): SaveBuildResult => ({
      ok: true, item: deepClone(item), items: nextItems.map(deepClone), memoryFallback: persist(nextItems), overwritten,
    });

    let finalName = trimmed;
    if (existing) {
      const strategy = options.onDuplicate ?? 'ask';
      const suggestedName = suggestUniqueName(trimmed, new Set(items.map((x) => x.name)));
      if (strategy === 'ask') {
        return {
          ok: false, reason: 'duplicate_name', existingId: existing.id, existingName: existing.name, suggestedName,
          messageZh: `已存在同名方案「${existing.name}」：请选择覆盖原方案，或自动加序号另存为新方案（最多保留 20 套）。`,
        };
      }
      if (strategy === 'overwrite') {
        const updated = makeRecord(existing.id, existing.name, existing.savedAt);
        return commit(updated, [updated, ...items.filter((x) => x.id !== existing.id)], true);
      }
      finalName = suggestedName;
    }
    if (items.length >= SAVED_BUILDS_MAX) return { ok: false, reason: 'limit_reached', messageZh: '最多保存 20 套本地收藏，请先删除不需要的方案后再保存。' };
    const created = makeRecord(makeId(now), finalName, now);
    return commit(created, [created, ...items], false);
  };

  const rename = (id: string, nextName: string, now = Date.now()): RenameBuildResult => {
    const trimmed = nextName.trim();
    if (!trimmed || trimmed.length > SAVED_BUILD_NAME_MAX) return { ok: false, reason: 'invalid_name', messageZh: '请输入 1–40 个字符的方案名称' };
    const { items } = read();
    const target = items.find((x) => x.id === id);
    if (!target) return { ok: false, reason: 'not_found', messageZh: '未找到要改名的收藏方案。' };
    if (items.some((x) => x.id !== id && x.name === trimmed)) {
      return { ok: false, reason: 'duplicate_name', messageZh: `已存在同名方案「${trimmed}」，请换用其他名称。`, suggestedName: suggestUniqueName(trimmed, new Set(items.map((x) => x.name))) };
    }
    const updated: SavedCustomBuild = { ...target, name: trimmed, updatedAt: now };
    const nextItems = items.map((x) => (x.id === id ? updated : x));
    return { ok: true, item: deepClone(updated), items: nextItems.map(deepClone), memoryFallback: persist(nextItems) };
  };

  const duplicate = (id: string, now = Date.now()): DuplicateBuildResult => {
    const { items } = read();
    const source = items.find((x) => x.id === id);
    if (!source) return { ok: false, reason: 'not_found', messageZh: '未找到要复制的收藏方案。' };
    if (items.length >= SAVED_BUILDS_MAX) return { ok: false, reason: 'limit_reached', messageZh: '最多保存 20 套本地收藏，请先删除不需要的方案后再复制。' };
    const copy: SavedCustomBuild = { ...deepClone(source), id: makeId(now), name: makeCopyName(source.name, new Set(items.map((x) => x.name))), savedAt: now, updatedAt: now };
    const nextItems = [copy, ...items];
    return { ok: true, item: deepClone(copy), items: nextItems.map(deepClone), memoryFallback: persist(nextItems) };
  };

  const remove = (id: string) => {
    const nextItems = read().items.filter((x) => x.id !== id);
    return { items: nextItems.map(deepClone), memoryFallback: persist(nextItems) };
  };

  return { read, save, rename, duplicate, remove, count: () => read().items.length, isMemoryFallback: () => slot.isMemoryFallback() };
}

const defaultStore = createSavedBuildsStore();
export const savedBuildsStore = defaultStore;
/** 零 CORE 轻量计数，供 BuildOrderList.tsx 冷载渲染「收藏对照 {N}」。 */
export const countSavedBuilds = () => defaultStore.count();
