/**
 * Issue 1571 / 1633 / 1649 / 1681：极简静态地图战术与文明专属机制索引。
 * 供 Maps.tsx、MapTacticsLoader.tsx、MapTacticsSection.tsx 与 CivDetail.tsx 在不引入数据与 UI 分包的前提下
 * 判断能力边界、读取静态总条数与生成 13 国文明页地图导流链接（零额外网络请求）。
 * 键集合与条数由 tests/unit/mapTactics1571.test.ts 与对应数据源双向强校验。
 */
export interface MapCivMechanicMeta {
  readonly mapId: string;
  readonly civEn: string;
  readonly civToolId: string;
  readonly civToolLabel: string;
  readonly chipHint: string;
}

export const MAP_TACTICS_COUNTS: Readonly<Record<string, number>> = Object.freeze({
  arena: 7,
  arabia: 6,
  nomad: 5,
  'black-forest': 5,
});

export const MAP_CIV_MECHANICS: Readonly<Record<string, readonly MapCivMechanicMeta[]>> = Object.freeze({
  arena: Object.freeze([
    { mapId: 'arena', civEn: 'Muisca', civToolId: 'civ-tool-map-arena', civToolLabel: '竞技场收支', chipHint: '升时代金费 -50%' },
    { mapId: 'arena', civEn: 'Ethiopians', civToolId: 'civ-tool-map-arena', civToolLabel: '竞技场收支', chipHint: '升级入账 100 金' },
    { mapId: 'arena', civEn: 'Varangians', civToolId: 'civ-tool-map-arena', civToolLabel: '竞技场收支', chipHint: '牧羊/狩猎产金' },
  ]),
  arabia: Object.freeze([
    { mapId: 'arabia', civEn: 'Khmer', civToolId: 'civ-tool-map-arabia', civToolLabel: '阿拉伯机制', chipHint: '免建筑前置' },
    { mapId: 'arabia', civEn: 'Mongols', civToolId: 'civ-tool-map-arabia', civToolLabel: '阿拉伯机制', chipHint: '狩猎效率 +40%' },
    { mapId: 'arabia', civEn: 'Chinese', civToolId: 'civ-tool-map-arabia', civToolLabel: '阿拉伯机制', chipHint: '标准开局 6 农' },
    { mapId: 'arabia', civEn: 'Lithuanians', civToolId: 'civ-tool-map-arabia', civToolLabel: '阿拉伯机制', chipHint: '每座 TC +100 肉' },
  ]),
  nomad: Object.freeze([
    {
      mapId: 'nomad',
      civEn: 'Vietnamese',
      civToolId: 'civ-tool-map-nomad',
      civToolLabel: '游牧机制',
      chipHint: '开局显示敌方初始城镇中心位置',
    },
    { mapId: 'nomad', civEn: 'Persians', civToolId: 'civ-tool-map-nomad', civToolLabel: '游牧机制', chipHint: '完工后 +50 肉、+50 木' },
    { mapId: 'nomad', civEn: 'Malians', civToolId: 'civ-tool-map-nomad', civToolLabel: '游牧机制', chipHint: '建筑木费 −15%' },
    { mapId: 'nomad', civEn: 'Spanish', civToolId: 'civ-tool-map-nomad', civToolLabel: '游牧机制', chipHint: '建造 +30%' },
    { mapId: 'nomad', civEn: 'Sicilians', civToolId: 'civ-tool-map-nomad', civToolLabel: '游牧机制', chipHint: '完工后 +100 石' },
    { mapId: 'nomad', civEn: 'Huns', civToolId: 'civ-tool-map-nomad', civToolLabel: '游牧机制', chipHint: '免房屋、−100 木' },
  ]),
});

const EMPTY_MECHANICS: readonly MapCivMechanicMeta[] = Object.freeze([]);

export function getMapTacticsCount(mapId: string): number {
  return Object.hasOwn(MAP_TACTICS_COUNTS, mapId) ? (MAP_TACTICS_COUNTS[mapId] ?? 0) : 0;
}

export function hasMapTactics(mapId: string): boolean {
  return getMapTacticsCount(mapId) > 0;
}

export function getMapCivMechanics(mapId: string): readonly MapCivMechanicMeta[] {
  return Object.hasOwn(MAP_CIV_MECHANICS, mapId) ? (MAP_CIV_MECHANICS[mapId] ?? EMPTY_MECHANICS) : EMPTY_MECHANICS;
}

export function getMapCivMechanicsCount(mapId: string): number {
  return getMapCivMechanics(mapId).length;
}

export function hasMapCivMechanics(mapId: string): boolean {
  return getMapCivMechanicsCount(mapId) > 0;
}

export function hasMapCivContent(mapId: string): boolean {
  return hasMapTactics(mapId) || hasMapCivMechanics(mapId);
}

export function getCivMapMechanicLinks(civEn: string): readonly { readonly id: string; readonly to: string; readonly label: string }[] {
  const out: { readonly id: string; readonly to: string; readonly label: string }[] = [];
  for (const items of Object.values(MAP_CIV_MECHANICS)) {
    for (const item of items) {
      if (item.civEn === civEn) {
        out.push({
          id: item.civToolId,
          to: `/maps?map=${encodeURIComponent(item.mapId)}&civ=${encodeURIComponent(item.civEn)}`,
          label: item.civToolLabel,
        });
      }
    }
  }
  return out;
}
