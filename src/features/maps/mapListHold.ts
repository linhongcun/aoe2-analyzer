/**
 * Issue 1681：地图目录/详情 surface 的 history-state 纯状态机。
 * 不读取视口宽度、不写 URL；只负责 mapsListHold token 的校验、保留、清除与 canonical 迁移。
 */
export const MAPS_LIST_HOLD_KEY = 'mapsListHold';

export type MapListHoldToken = 'bare' | `map:${string}`;
export type MapSurface = 'list' | 'detail';

type SearchLike = URLSearchParams | string;

function asParams(search: SearchLike): URLSearchParams {
  return typeof search === 'string' ? new URLSearchParams(search) : search;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isHoldToken(value: unknown): value is MapListHoldToken {
  return value === 'bare' || (typeof value === 'string' && value.startsWith('map:'));
}

export function tokenForRaw(raw: string | null): MapListHoldToken {
  return raw == null ? 'bare' : `map:${raw}`;
}

export function readMapListHold(state: unknown): MapListHoldToken | undefined {
  if (!isRecord(state)) return undefined;
  const value = state[MAPS_LIST_HOLD_KEY];
  return isHoldToken(value) ? value : undefined;
}

export function withMapListHold(state: unknown, token: MapListHoldToken): Record<string, unknown> {
  return { ...(isRecord(state) ? state : {}), [MAPS_LIST_HOLD_KEY]: token };
}

export function withoutMapListHold(state: unknown): unknown {
  if (!isRecord(state)) return state;
  const next = { ...state };
  delete next[MAPS_LIST_HOLD_KEY];
  return next;
}

/**
 * 若当前 hold 与 current search 匹配，则在同一次 replace 内原子迁移到 next search；
 * 无 hold 原样返回，过期 hold 清除，其他 history-state 键全部保留。
 */
export function migrateMapListHold(state: unknown, currentSearch: SearchLike, nextSearch: SearchLike): unknown {
  const hold = readMapListHold(state);
  if (!hold) return state;
  const currentToken = tokenForRaw(asParams(currentSearch).get('map'));
  if (hold !== currentToken) return withoutMapListHold(state);
  return withMapListHold(state, tokenForRaw(asParams(nextSearch).get('map')));
}

export function resolveMapSurface({ raw, state, hasDetailTarget }: { raw: string | null; state: unknown; hasDetailTarget: boolean }): MapSurface {
  if (!hasDetailTarget) return 'list';
  return readMapListHold(state) === tokenForRaw(raw) ? 'list' : 'detail';
}
