/** Issue 1685：地图战术回程快照 sessionStorage 副作用封装；不可用时使用同会话内存 fallback。 */
import {
  consumeMapTacticReturnSnapshot,
  discardMapTacticReturnSnapshot,
  findMapTacticReturnById,
  parseMapTacticReturnSnapshots,
  serializeMapTacticReturnSnapshots,
  upsertMapTacticReturnSnapshot,
  type MapTacticReturnInput,
  type MapTacticReturnSnapshot,
} from '../../domain/mapTacticReturn';

const KEY = 'aoe2.mapTacticReturn.v1';
let memoryRaw: string | null = null;

function storageGet(): string | null {
  try {
    return window.sessionStorage.getItem(KEY);
  } catch {
    return memoryRaw;
  }
}

function storageSet(value: string): void {
  memoryRaw = value;
  try {
    window.sessionStorage.setItem(KEY, value);
  } catch {
    // 隐私模式/禁用存储时仅保留模块内内存快照。
  }
}

export function readMapTacticReturnSnapshots(): MapTacticReturnSnapshot[] {
  if (typeof window === 'undefined') return parseMapTacticReturnSnapshots(memoryRaw);
  return parseMapTacticReturnSnapshots(storageGet());
}

function writeMapTacticReturnSnapshots(items: readonly MapTacticReturnSnapshot[]): void {
  storageSet(serializeMapTacticReturnSnapshots(items));
}

export function captureMapTacticReturnSnapshot(input: MapTacticReturnInput): MapTacticReturnSnapshot {
  const current = readMapTacticReturnSnapshots();
  const { snapshot, items } = upsertMapTacticReturnSnapshot(current, input);
  writeMapTacticReturnSnapshots(items);
  return snapshot;
}

export function getMapTacticReturnSnapshot(id: unknown): MapTacticReturnSnapshot | null {
  return findMapTacticReturnById(readMapTacticReturnSnapshots(), id);
}

export function consumeStoredMapTacticReturnSnapshot(id: string): void {
  writeMapTacticReturnSnapshots(consumeMapTacticReturnSnapshot(readMapTacticReturnSnapshots(), id));
}

export function discardStoredMapTacticReturnSnapshot(id: string): void {
  writeMapTacticReturnSnapshots(discardMapTacticReturnSnapshot(readMapTacticReturnSnapshots(), id));
}
