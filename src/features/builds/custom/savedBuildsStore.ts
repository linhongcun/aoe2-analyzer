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

export interface RecalcNoticeMeta {
  name: string;
  patch: string;
  modelVersion: string;
}

export interface SavedBuildMapEnv {
  mapId: string;
  tier: DistanceTier;
  herd?: MapHerdPresetId;
}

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

export interface LocalSlot {
  read(): string | null;
  write(value: string | null): boolean;
  isMemoryFallback(): boolean;
}

export interface SavedBuildsReadResult {
  items: SavedCustomBuild[];
  corruptedCount: number;
  memoryFallback: boolean;
}

export type SaveBuildResult =
  | { ok: true; item: SavedCustomBuild; items: SavedCustomBuild[]; memoryFallback: boolean; overwritten: boolean }
  | { ok: false; reason: 'invalid_name'; messageZh: string }
  | { ok: false; reason: 'limit_reached'; messageZh: string }
  | { ok: false; reason: 'duplicate_name'; existingId: string; existingName: string; suggestedName: string; messageZh: string };

export type RenameBuildResult =
  | { ok: true; item: SavedCustomBuild; items: SavedCustomBuild[]; memoryFallback: boolean }
  | { ok: false; reason: 'not_found' | 'invalid_name' | 'duplicate_name'; messageZh: string; suggestedName?: string };

export type DuplicateBuildResult =
  | { ok: true; item: SavedCustomBuild; items: SavedCustomBuild[]; memoryFallback: boolean }
  | { ok: false; reason: 'not_found' | 'limit_reached'; messageZh: string };

const deepClone = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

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
  let memoryFallback = false;
  let memoryValue: string | null = null;

  return {
    read() {
      if (memoryFallback) return memoryValue;
      try {
        const s = storage();
        if (!s) {
          memoryFallback = true;
          return memoryValue;
        }
        return s.getItem(key);
      } catch {
        memoryFallback = true;
        return memoryValue;
      }
    },
    write(value) {
      if (memoryFallback) {
        memoryValue = value;
        return false;
      }
      try {
        const s = storage();
        if (!s) {
          memoryFallback = true;
          memoryValue = value;
          return false;
        }
        if (value === null) s.removeItem(key);
        else s.setItem(key, value);
        memoryValue = value;
        return true;
      } catch {
        memoryFallback = true;
        memoryValue = value;
        return false;
      }
    },
    isMemoryFallback() {
      return memoryFallback;
    },
  };
}

function isValidGoalShape(raw: unknown): raw is CustomBuildGoal {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
  const g = raw as Record<string, unknown>;
  return typeof g.civ === 'string' && g.civ.length > 0 && (g.targetAge === 2 || g.targetAge === 3 || g.targetAge === 4);
}

function sanitizeSavedMapEnv(raw: unknown): SavedBuildMapEnv | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const me = raw as Record<string, unknown>;
  if (typeof me.mapId !== 'string') return undefined;
  const model = getMapPhysicalModel(me.mapId);
  if (!model) return undefined;
  const parsedTier = parseDistanceTier(typeof me.tier === 'string' ? me.tier : null);
  const herd = hasMapHerdChoice(model) && isMapHerdPresetId(me.herd) && me.herd === 'cow' ? 'cow' : undefined;
  return { mapId: me.mapId, tier: parsedTier.tier, ...(herd ? { herd } : {}) };
}

function parseSavedItem(raw: unknown): SavedCustomBuild | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.id !== 'string' || !obj.id.trim()) return null;
  if (typeof obj.name !== 'string') return null;
  const trimmedName = obj.name.trim();
  if (!trimmedName || trimmedName.length > SAVED_BUILD_NAME_MAX) return null;
  if (!isValidGoalShape(obj.goal)) return null;
  const simParams = obj.simParams && typeof obj.simParams === 'object' && !Array.isArray(obj.simParams) ? (obj.simParams as Partial<SimParams>) : {};
  const savedAt = typeof obj.savedAt === 'number' && Number.isFinite(obj.savedAt) ? obj.savedAt : Date.now();
  const updatedAt = typeof obj.updatedAt === 'number' && Number.isFinite(obj.updatedAt) ? obj.updatedAt : savedAt;
  const savedModelVersion = typeof obj.savedModelVersion === 'string' && obj.savedModelVersion ? obj.savedModelVersion : 'unknown';
  const savedDataPatch = typeof obj.savedDataPatch === 'string' && obj.savedDataPatch ? obj.savedDataPatch : 'unknown';
  const mapEnv = sanitizeSavedMapEnv(obj.mapEnv);
  return {
    id: obj.id,
    name: trimmedName,
    goal: deepClone(obj.goal),
    simParams: deepClone(simParams),
    ...(mapEnv ? { mapEnv } : {}),
    savedAt,
    updatedAt,
    savedModelVersion,
    savedDataPatch,
  };
}

export function suggestUniqueName(baseName: string, existingNames: ReadonlySet<string>): string {
  const clean = baseName.trim().slice(0, SAVED_BUILD_NAME_MAX);
  for (let n = 2; n <= 99; n++) {
    const suffix = ` (${n})`;
    const head = clean.slice(0, Math.max(1, SAVED_BUILD_NAME_MAX - suffix.length)).trimEnd();
    const candidate = `${head}${suffix}`;
    if (!existingNames.has(candidate)) return candidate;
  }
  return `${clean.slice(0, SAVED_BUILD_NAME_MAX - 4)} (99)`;
}

function makeCopyName(sourceName: string, existingNames: ReadonlySet<string>): string {
  const suffix = ' 副本';
  const baseHead = sourceName.trim().slice(0, Math.max(1, SAVED_BUILD_NAME_MAX - suffix.length)).trimEnd();
  const first = `${baseHead}${suffix}`;
  if (!existingNames.has(first)) return first;
  return suggestUniqueName(first, existingNames);
}

function makeId(now: number): string {
  return `sb-${now.toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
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

  const read = (): SavedBuildsReadResult => {
    const raw = slot.read();
    if (raw === null || raw === '') return { items: [], corruptedCount: 0, memoryFallback: slot.isMemoryFallback() };
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return { items: [], corruptedCount: 1, memoryFallback: slot.isMemoryFallback() };
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { items: [], corruptedCount: 1, memoryFallback: slot.isMemoryFallback() };
    }
    const payload = parsed as { v?: unknown; items?: unknown };
    if (payload.v !== SAVED_BUILDS_VERSION || !Array.isArray(payload.items)) {
      return { items: [], corruptedCount: 1, memoryFallback: slot.isMemoryFallback() };
    }
    const items: SavedCustomBuild[] = [];
    const seenIds = new Set<string>();
    let corruptedCount = 0;
    for (const entry of payload.items) {
      const valid = parseSavedItem(entry);
      if (!valid || seenIds.has(valid.id)) {
        corruptedCount += 1;
        continue;
      }
      seenIds.add(valid.id);
      if (items.length < SAVED_BUILDS_MAX) items.push(valid);
    }
    return { items, corruptedCount, memoryFallback: slot.isMemoryFallback() };
  };

  const persist = (items: SavedCustomBuild[]): boolean => {
    slot.write(JSON.stringify({ v: SAVED_BUILDS_VERSION, items }));
    return slot.isMemoryFallback();
  };

  const save = (
    input: {
      name: string;
      goal: CustomBuildGoal;
      simParams?: Partial<SimParams>;
      mapEnv?: SavedBuildMapEnv;
      modelVersion?: string;
      dataPatch?: string;
    },
    options: { onDuplicate?: 'ask' | 'overwrite' | 'rename'; now?: number } = {},
  ): SaveBuildResult => {
    const trimmed = input.name.trim();
    if (!trimmed || trimmed.length > SAVED_BUILD_NAME_MAX) {
      return { ok: false, reason: 'invalid_name', messageZh: '请输入 1–40 个字符的方案名称' };
    }
    const { items } = read();
    const names = new Set(items.map((x) => x.name));
    const existing = items.find((x) => x.name === trimmed);
    const now = options.now ?? Date.now();
    const modelVersion = input.modelVersion ?? SAVED_BUILD_MODEL_VERSION;
    const dataPatch = input.dataPatch ?? currentDataPatchLabel();
    const cleanMapEnv = sanitizeSavedMapEnv(input.mapEnv);

    if (existing) {
      const strategy = options.onDuplicate ?? 'ask';
      const suggestedName = suggestUniqueName(trimmed, names);
      if (strategy === 'ask') {
        return {
          ok: false,
          reason: 'duplicate_name',
          existingId: existing.id,
          existingName: existing.name,
          suggestedName,
          messageZh: `已存在同名方案「${existing.name}」：请选择覆盖原方案，或自动加序号另存为新方案（最多保留 20 套）。`,
        };
      }
      if (strategy === 'overwrite') {
        const { mapEnv: _prevMapEnv, ...existingRest } = existing;
        void _prevMapEnv;
        const updated: SavedCustomBuild = {
          ...existingRest,
          goal: deepClone(input.goal),
          simParams: deepClone(input.simParams ?? input.goal.simParams ?? {}),
          ...(cleanMapEnv ? { mapEnv: cleanMapEnv } : {}),
          updatedAt: now,
          savedModelVersion: modelVersion,
          savedDataPatch: dataPatch,
        };
        const nextItems = [updated, ...items.filter((x) => x.id !== existing.id)];
        const memoryFallback = persist(nextItems);
        return { ok: true, item: deepClone(updated), items: nextItems.map(deepClone), memoryFallback, overwritten: true };
      }
      if (items.length >= SAVED_BUILDS_MAX) {
        return { ok: false, reason: 'limit_reached', messageZh: '最多保存 20 套本地收藏，请先删除不需要的方案后再保存。' };
      }
      const created: SavedCustomBuild = {
        id: makeId(now),
        name: suggestedName,
        goal: deepClone(input.goal),
        simParams: deepClone(input.simParams ?? input.goal.simParams ?? {}),
        ...(cleanMapEnv ? { mapEnv: cleanMapEnv } : {}),
        savedAt: now,
        updatedAt: now,
        savedModelVersion: modelVersion,
        savedDataPatch: dataPatch,
      };
      const nextItems = [created, ...items];
      const memoryFallback = persist(nextItems);
      return { ok: true, item: deepClone(created), items: nextItems.map(deepClone), memoryFallback, overwritten: false };
    }

    if (items.length >= SAVED_BUILDS_MAX) {
      return { ok: false, reason: 'limit_reached', messageZh: '最多保存 20 套本地收藏，请先删除不需要的方案后再保存。' };
    }
    const created: SavedCustomBuild = {
      id: makeId(now),
      name: trimmed,
      goal: deepClone(input.goal),
      simParams: deepClone(input.simParams ?? input.goal.simParams ?? {}),
      ...(cleanMapEnv ? { mapEnv: cleanMapEnv } : {}),
      savedAt: now,
      updatedAt: now,
      savedModelVersion: modelVersion,
      savedDataPatch: dataPatch,
    };
    const nextItems = [created, ...items];
    const memoryFallback = persist(nextItems);
    return { ok: true, item: deepClone(created), items: nextItems.map(deepClone), memoryFallback, overwritten: false };
  };

  const rename = (id: string, nextName: string, now = Date.now()): RenameBuildResult => {
    const trimmed = nextName.trim();
    if (!trimmed || trimmed.length > SAVED_BUILD_NAME_MAX) {
      return { ok: false, reason: 'invalid_name', messageZh: '请输入 1–40 个字符的方案名称' };
    }
    const { items } = read();
    const target = items.find((x) => x.id === id);
    if (!target) return { ok: false, reason: 'not_found', messageZh: '未找到要改名的收藏方案。' };
    const conflict = items.find((x) => x.id !== id && x.name === trimmed);
    if (conflict) {
      const suggestedName = suggestUniqueName(trimmed, new Set(items.map((x) => x.name)));
      return { ok: false, reason: 'duplicate_name', messageZh: `已存在同名方案「${trimmed}」，请换用其他名称。`, suggestedName };
    }
    const updated: SavedCustomBuild = { ...target, name: trimmed, updatedAt: now };
    const nextItems = items.map((x) => (x.id === id ? updated : x));
    const memoryFallback = persist(nextItems);
    return { ok: true, item: deepClone(updated), items: nextItems.map(deepClone), memoryFallback };
  };

  const duplicate = (id: string, now = Date.now()): DuplicateBuildResult => {
    const { items } = read();
    const source = items.find((x) => x.id === id);
    if (!source) return { ok: false, reason: 'not_found', messageZh: '未找到要复制的收藏方案。' };
    if (items.length >= SAVED_BUILDS_MAX) {
      return { ok: false, reason: 'limit_reached', messageZh: '最多保存 20 套本地收藏，请先删除不需要的方案后再复制。' };
    }
    const name = makeCopyName(source.name, new Set(items.map((x) => x.name)));
    const copy: SavedCustomBuild = {
      ...deepClone(source),
      id: makeId(now),
      name,
      savedAt: now,
      updatedAt: now,
    };
    const nextItems = [copy, ...items];
    const memoryFallback = persist(nextItems);
    return { ok: true, item: deepClone(copy), items: nextItems.map(deepClone), memoryFallback };
  };

  const remove = (id: string): { items: SavedCustomBuild[]; memoryFallback: boolean } => {
    const { items } = read();
    const nextItems = items.filter((x) => x.id !== id);
    const memoryFallback = persist(nextItems);
    return { items: nextItems.map(deepClone), memoryFallback };
  };

  return {
    read,
    save,
    rename,
    duplicate,
    remove,
    count: () => read().items.length,
    isMemoryFallback: () => slot.isMemoryFallback(),
  };
}

const defaultStore = createSavedBuildsStore();

export const savedBuildsStore = {
  read: () => defaultStore.read(),
  save: (...args: Parameters<typeof defaultStore.save>) => defaultStore.save(...args),
  rename: (...args: Parameters<typeof defaultStore.rename>) => defaultStore.rename(...args),
  duplicate: (...args: Parameters<typeof defaultStore.duplicate>) => defaultStore.duplicate(...args),
  remove: (...args: Parameters<typeof defaultStore.remove>) => defaultStore.remove(...args),
  count: () => defaultStore.count(),
  isMemoryFallback: () => defaultStore.isMemoryFallback(),
};

/** 零 CORE 轻量计数，供 BuildOrderList.tsx 冷载渲染「收藏对照 {N}」。 */
export function countSavedBuilds(): number {
  return defaultStore.count();
}
