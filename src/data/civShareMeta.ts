import raw from '../../data/game/civ-share-meta.json';

export interface CivShareMetaEntry {
  readonly title: string;
  readonly icon: string;
  readonly stats: [string, string | number][];
  readonly note: string;
}

/** 56 文明分享卡轻量切片（由 scripts/page_metadata.mjs 同步生成，避免文明详情页下载 207 KiB 全量 page-metadata.json，issue 2624）。 */
export const CIV_SHARE_META = raw as unknown as Readonly<Record<string, CivShareMetaEntry>>;
