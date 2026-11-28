/**
 * Issue 1571：极简静态地图战术索引，供 Maps.tsx 在不引入数据与 UI 分包的前提下判断当前地图是否有战术库。
 */
export const MAP_TACTICS_MAP_IDS: ReadonlySet<string> = new Set(['arena']);

export function hasMapTactics(mapId: string): boolean {
  return MAP_TACTICS_MAP_IDS.has(mapId);
}
