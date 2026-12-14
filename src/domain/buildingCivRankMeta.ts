/** issue 1393：建筑详情「各文明满科技对照」列元数据、格式化、量化、排序与链接构建纯函数。 */
import { GARRISON_HOST_IDS } from '../data/garrisonHosts';
import { buildingAge } from './availabilityAge';
import {
  computeRankAgeBounds,
  filterCivRankRows,
  fmtTrim,
  isCivRankBestCell,
  sortCivRankRows,
  type CivRankColMetaBase,
  type CivRankFilterResult,
  type SortDir,
} from './civRankShared';
import { TOWN_CENTER_ID } from './buildTimeFacts';
import { constructionLink, type ConstructionContext } from './construction';
import { defaultGarrisonRows, writeGeneralGarrison } from './garrisonUrl';
import { formatHp } from './hpFormat';
import type { Building, Trees } from './types';

export type { SortDir };
export type BuildingRankCategory = 'A' | 'B' | 'C' | 'D';
export type BuildingRankMetricCol =
  'food' | 'hp' | 'atk' | 'rof' | 'rng' | 'ma' | 'pa' | 'barm' | 'gar' | 'baseProj' | 'maxProj' | 'totalCost' | 'stone' | 'gold' | 'bt';
export type BuildingRankSortCol = BuildingRankMetricCol | 'civ';
export type BuildingOpenSlot = 'sim' | 'garrison' | 'construction';

export interface BuildingRankColMeta extends CivRankColMetaBase<BuildingRankMetricCol> {
  widthPx: number;
}

export const BUILDING_RANK_METRIC_COLS: readonly BuildingRankColMeta[] = [
  {
    col: 'food',
    shortLabel: '可采食物',
    unitLabel: '食物/块',
    fullLabel: '单块新田可采食物（模型值）',
    championLabel: '已知可采食物最多',
    bestDir: 'desc',
    widthPx: 86,
  },
  { col: 'hp', shortLabel: '生命', fullLabel: '生命值', championLabel: '生命最高', bestDir: 'desc', widthPx: 76 },
  { col: 'atk', shortLabel: '攻击', fullLabel: '攻击力', championLabel: '攻击最高', bestDir: 'desc', widthPx: 52 },
  { col: 'rof', shortLabel: '间隔', unitLabel: '秒', fullLabel: '攻击间隔（秒）', championLabel: '间隔最短', bestDir: 'asc', widthPx: 56 },
  { col: 'rng', shortLabel: '射程', fullLabel: '射程', championLabel: '射程最远', bestDir: 'desc', widthPx: 50 },
  { col: 'ma', shortLabel: '近甲', fullLabel: '近战护甲', championLabel: '近甲最高', bestDir: 'desc', widthPx: 50 },
  { col: 'pa', shortLabel: '远甲', fullLabel: '远程护甲', championLabel: '远甲最高', bestDir: 'desc', widthPx: 50 },
  { col: 'barm', shortLabel: '建筑甲', fullLabel: '建筑护甲', championLabel: '建筑甲最高', bestDir: 'desc', widthPx: 58 },
  { col: 'gar', shortLabel: '驻军', fullLabel: '驻军容量', championLabel: '驻军最多', bestDir: 'desc', widthPx: 50 },
  { col: 'baseProj', shortLabel: '空驻箭', fullLabel: '空驻军箭数', championLabel: '空驻箭最多', bestDir: 'desc', widthPx: 58 },
  { col: 'maxProj', shortLabel: '满驻箭', fullLabel: '满驻军箭数上限', championLabel: '满驻箭最多', bestDir: 'desc', widthPx: 58 },
  { col: 'totalCost', shortLabel: '总价', fullLabel: '有效总价', championLabel: '总价最低', bestDir: 'asc', widthPx: 62 },
  { col: 'stone', shortLabel: '石料', fullLabel: '折后石料', championLabel: '石料最省', bestDir: 'asc', widthPx: 62 },
  { col: 'gold', shortLabel: '黄金', fullLabel: '折后黄金', championLabel: '黄金最省', bestDir: 'asc', widthPx: 58 },
  { col: 'bt', shortLabel: '工期', unitLabel: '秒', fullLabel: '单村民工期（秒）', championLabel: '工期最短', bestDir: 'asc', widthPx: 68 },
] as const;

export const BUILDING_RANK_COL_META_BY_KEY = Object.fromEntries(BUILDING_RANK_METRIC_COLS.map((item) => [item.col, item])) as Readonly<
  Record<BuildingRankMetricCol, BuildingRankColMeta>
>;

export const CAT_A_BUILDING_IDS = new Set<number>([79, 234, 235, 82, 109, 1806]);
export const CAT_B_BUILDING_IDS = new Set<number>([236]);
export const GARRISON_HOST_SET = new Set<number>(GARRISON_HOST_IDS);

export interface BuildingCivRankRowShape {
  civ: string;
  civZh: string;
  food: number | null;
  hp: number;
  atk: number | null;
  rof: number | null;
  rng: number | null;
  ma: number;
  pa: number;
  barm: number;
  gar: number | null;
  baseProj: number | null;
  maxProj: number | null;
  totalCost: number;
  stone: number | null;
  gold: number | null;
  bt: number | null;
  simTechIds: number[];
  garrisonTechIds: number[];
  constructionTechIds: number[];
}

export const supportsBuildingCivRank = (b: Pick<Building, 'civs'> | null | undefined): boolean => !!b && Array.isArray(b.civs) && b.civs.length >= 2;

export function buildingRankCategory(b: Pick<Building, 'id' | 'gar'>): BuildingRankCategory {
  if (CAT_A_BUILDING_IDS.has(b.id)) return 'A';
  if (CAT_B_BUILDING_IDS.has(b.id)) return 'B';
  return GARRISON_HOST_SET.has(b.id) || b.gar > 0 ? 'C' : 'D';
}

export function buildingRankVisibleCols(b: Pick<Building, 'id' | 'gar' | 'cost'>): BuildingRankMetricCol[] {
  const cat = buildingRankCategory(b);
  const cols: BuildingRankMetricCol[] = [];
  if (b.id === 50) cols.push('food');
  cols.push('hp');
  if (cat === 'A' || cat === 'B') cols.push('atk');
  if (cat === 'B') cols.push('rof');
  if (cat === 'A' || cat === 'B') cols.push('rng');
  cols.push('ma', 'pa', 'barm');
  if (cat !== 'D') cols.push('gar');
  if (cat === 'A') cols.push('baseProj', 'maxProj');
  cols.push('totalCost');
  if ((b.cost.Stone ?? 0) > 0) cols.push('stone');
  if ((b.cost.Gold ?? 0) > 0) cols.push('gold');
  cols.push('bt');
  return cols;
}

export const buildingRankAgeBounds = (b: Pick<Building, 'id' | 'age' | 'civs'>, trees: Trees) =>
  computeRankAgeBounds(
    b.civs.map((c) => buildingAge(b, c, trees)),
    b.age,
  );

export function formatBuildingRankMetric(col: BuildingRankMetricCol, value: number | null): string {
  if (value === null || !Number.isFinite(value)) return '—';
  if (col === 'food') return fmtTrim(value, 6);
  if (col === 'hp') return formatHp(value);
  if (col === 'atk' || col === 'rng') return fmtTrim(value, 2);
  if (col === 'rof') return value.toFixed(2);
  if (col === 'ma' || col === 'pa' || col === 'barm' || col === 'gar' || col === 'baseProj' || col === 'maxProj') return String(Math.round(value));
  return col === 'totalCost' || col === 'stone' || col === 'gold' ? fmtTrim(value, 1) : value.toFixed(1);
}

export function quantizeBuildingRankMetric(col: BuildingRankMetricCol, value: number): number {
  if (!Number.isFinite(value)) return 0;
  const parsed = Number(formatBuildingRankMetric(col, value));
  return Number.isFinite(parsed) && !Object.is(parsed, -0) ? parsed : 0;
}

export const sortBuildingCivRankRows = <Row extends BuildingCivRankRowShape>(rows: readonly Row[], col: BuildingRankSortCol, dir: SortDir): Row[] =>
  sortCivRankRows(rows, col, dir, quantizeBuildingRankMetric);

export const isBuildingRankBestCell = (
  result: { bestValues: Partial<Record<BuildingRankMetricCol, number>> },
  col: BuildingRankMetricCol,
  value: number | null,
): boolean => isCivRankBestCell(result.bestValues, col, value, quantizeBuildingRankMetric);

export const filterBuildingCivRankRows = <Row extends { civ: string; civZh: string }>(
  rows: readonly Row[],
  rawQuery: string,
  b: Pick<Building, 'zh' | 'civs'>,
  age: number,
): CivRankFilterResult<Row> => filterCivRankRows(rows, rawQuery, b, age, '建造');

export const buildBuildingRankSimHref = (buildingId: number, row: Pick<BuildingCivRankRowShape, 'civ' | 'simTechIds'>, age: number): string =>
  `/building/${buildingId}?${new URLSearchParams({ tab: 'sim', civ: row.civ, age: String(age), techs: row.simTechIds.join(',') }).toString()}`;

export const buildBuildingRankGarrisonHref = (buildingId: number, row: Pick<BuildingCivRankRowShape, 'civ' | 'garrisonTechIds'>, age: number): string =>
  `/building/${buildingId}?${writeGeneralGarrison({ civ: row.civ, age, techs: row.garrisonTechIds, rows: defaultGarrisonRows(buildingId) }).toString()}`;

export const buildBuildingRankConstructionHref = (
  ctx: ConstructionContext,
  buildingId: number,
  row: Pick<BuildingCivRankRowShape, 'civ' | 'bt' | 'constructionTechIds'>,
  age: number,
): string | null =>
  row.bt === null
    ? null
    : constructionLink(ctx, { buildingId, civ: row.civ, age, techs: row.constructionTechIds, hasTownCenter: !(buildingId === TOWN_CENTER_ID && age === 1) });
