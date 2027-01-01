/** 沙盘轻地图目录虚拟切片适配器（不引入完整 mapCatalog.json）。 */
import rawRows from 'virtual:map-catalog-lite';

export interface MapCatalogLiteItem {
  readonly id: string;
  readonly name: string;
  readonly en: string;
  readonly previewImage: string;
}

export const MAP_CATALOG_LITE: readonly MapCatalogLiteItem[] = Object.freeze(
  rawRows.map((row) =>
    Object.freeze({
      id: row[0],
      name: row[1],
      en: row[2],
      previewImage: row[3] ?? `img/maps/${row[0]}.webp`,
    }),
  ),
);

export const MAP_CATALOG_LITE_BY_ID: ReadonlyMap<string, MapCatalogLiteItem> = new Map(
  MAP_CATALOG_LITE.map((item) => [item.id, item] as const),
);
