/**
 * Issue 1914：地图目录/详情 surface 与站内返回标记的纯函数。
 * 不读取视口宽度、不写 URL；单栏/双栏断点仅由 maps.css 驱动。
 */
export const MAPS_FROM_LIST_KEY = 'mapsFromList';

export type MapSurface = 'list' | 'detail';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function resolveMapSurface({ raw, hasDetailTarget }: { raw: string | null; hasDetailTarget: boolean }): MapSurface {
  return raw !== null && hasDetailTarget ? 'detail' : 'list';
}

export function isMapsFromList(state: unknown): boolean {
  return isRecord(state) && state[MAPS_FROM_LIST_KEY] === true;
}

export function withMapsFromList(state: unknown): Record<string, unknown> {
  return { ...(isRecord(state) ? state : {}), [MAPS_FROM_LIST_KEY]: true };
}

export function withoutMapsFromList(state: unknown): unknown {
  if (!isRecord(state)) return state;
  const next = { ...state };
  delete next[MAPS_FROM_LIST_KEY];
  return next;
}
