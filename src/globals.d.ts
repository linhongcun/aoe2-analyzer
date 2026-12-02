/** 构建时注入（vite.config.ts define） */
declare const __BUILD__: string;
declare const __DATA_VERSION__: string;
declare const __DATA_SOURCES__: import('./shared/utils/dataInfo').DataSources;
declare const __PATCH_NOTES__: string[];
declare const __UNIT_COUNT__: number;
declare const __CATALOG_COUNTS__: Record<'civs' | 'units' | 'techs' | 'buildings' | 'builds' | 'maps' | 'bonuses', number>;
declare const __APP_VERSION__: string;
