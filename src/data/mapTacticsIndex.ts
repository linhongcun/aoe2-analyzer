/**
 * Issue 1571 / 1633：极简静态地图战术索引，供 Maps.tsx 在不引入数据与 UI 分包的前提下
 * 判断当前地图是否有战术库并读取静态总条数（零额外网络请求，随 #/maps 懒加载分包）。
 * 键集合与条数由 tests/unit/mapTactics1571.test.ts 与 data/content/map-tactics.json 双向强校验。
 */
export const MAP_TACTICS_COUNTS: Readonly<Record<string, number>> = Object.freeze({
  arena: 7,
});

export function getMapTacticsCount(mapId: string): number {
  return Object.hasOwn(MAP_TACTICS_COUNTS, mapId) ? (MAP_TACTICS_COUNTS[mapId] ?? 0) : 0;
}

export function hasMapTactics(mapId: string): boolean {
  return getMapTacticsCount(mapId) > 0;
}
