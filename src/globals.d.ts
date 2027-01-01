/** 构建时注入（vite.config.ts define） */
declare const __BUILD__: string;
declare const __DATA_BUILD__: number;
declare const __DATA_VERSION__: string;
declare const __DATA_SOURCES__: import('./shared/utils/dataInfo').DataSources;
declare const __PATCH_NOTES__: string[];
declare const __UNIT_COUNT__: number;
declare const __CATALOG_COUNTS__: Record<'civs' | 'units' | 'techs' | 'buildings' | 'builds' | 'maps' | 'bonuses', number>;
declare const __APP_VERSION__: string;

declare module 'virtual:build-order-scopes' {
  const scopes: unknown[];
  export default scopes;
}

declare module 'virtual:bonus-sim-slice' {
  const slice: unknown;
  export default slice;
}

declare module 'virtual:map-models-index' {
  const index: {
    readonly b: number;
    readonly r: readonly string[];
    readonly m: Readonly<Record<string, readonly [number, number, number, number, number, string, readonly (readonly [number, number, number, number, Readonly<Record<string, readonly number[]>>, (readonly [number, number, number] | 0)?, { readonly p?: readonly [number, number]; readonly g?: number; readonly b?: number; readonly w?: number; readonly l?: number; readonly v?: readonly [number, number] }?] | null)[]]>>;
  };
  export default index;
}

declare module 'virtual:map-model/*' {
  const model: unknown;
  export default model;
}

declare module 'virtual:map-catalog-lite' {
  const rows: readonly (readonly [string, string, string] | readonly [string, string, string, string])[];
  export default rows;
}

declare module 'virtual:construction-tc-sicilians' {
  const slice: {
    readonly tcTime: number | null;
    readonly tcOk: boolean;
    readonly forms: readonly number[];
    readonly times: readonly number[];
    readonly sOk: boolean;
    readonly cls: Readonly<Record<string, readonly number[]>>;
  };
  export default slice;
}
