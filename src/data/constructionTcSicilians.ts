/** 城镇中心与西西里施工形态微切片适配器（不引入完整 construction.json）。 */
import rawSlice from 'virtual:construction-tc-sicilians';

export interface ConstructionTcSiciliansSlice {
  readonly tcTime: number | null;
  readonly tcOk: boolean;
  readonly forms: readonly number[];
  readonly times: readonly number[];
  readonly sOk: boolean;
  readonly cls: Readonly<Record<string, readonly number[]>>;
}

export const CONSTRUCTION_TC_SICILIANS: ConstructionTcSiciliansSlice = rawSlice;

export const SICILIAN_BUILDING_CLASS_BY_ID: ReadonlyMap<number, number> = new Map(
  Object.entries(rawSlice.cls).flatMap(([clsKey, ids]) => {
    const clsNum = Number(clsKey);
    return ids.map((id) => [id, clsNum] as const);
  }),
);
