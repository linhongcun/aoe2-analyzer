import raw from '../../data/game/page-metadata.json';
export { SITE_NAME, pageKey, canonicalMetaKey, sharePageUrl } from './shareUrl';

export interface PageMeta {
  title: string;
  description: string;
  kind?: string;
  icon?: string;
  stats?: [string, string | number][];
  note?: string;
  route?: string;
}

export const PAGE_META = raw as unknown as Record<string, PageMeta>;
