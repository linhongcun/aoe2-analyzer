/** Evidence pinned DE185872; runtime DE188329 Khmer source gates and bounded continuous no-return farm estimate. */
import type { BuildOrder } from './buildOrder';
import type { EcoData } from './buildSim';
import {
  canonicalEqual,
  cappedFarmRate,
  hasFarmAssignment,
  MILLS,
  stripEffectLabels,
  type DatCommand,
  type RawDatTeam,
  type RawDatTech,
  type RawDatTree,
  type RawFarmPhysical,
} from './civEcoSourceHelpers';
import type { CivModel } from './civModel';
import { KHMER_FIXED_PREREQUISITES } from './khmerPrerequisiteSource';
import { KHMER_FIXED_SOURCE } from './khmerSource';

export type KhmerCommand = DatCommand;
export type KhmerRawTech = RawDatTech;
export type KhmerRawTree = RawDatTree;
export type KhmerRawTeam = RawDatTeam;
export type KhmerFarm = RawFarmPhysical;
export interface KhmerPrerequisites {
  civId: number;
  nodes: Record<string, KhmerRawTech>;
}
type Row = EcoData['civEco'][string][number] & { name?: string };
export interface KhmerContext {
  physical: KhmerFarm | null;
  bonus: boolean;
  noPrerequisites: boolean;
  reasons: string[];
}
export const KHMER_PREREQUISITE_NOTE = '当前开局免建筑前置已计入，显式建筑照常付费建造';
export const KHMER_FARM_NOTE = '农田按免回仓、田内走动折损与供给上限校准计入';
export const KHMER_FARM_DETAIL = '高棉农田免去回仓往返并直入库存，但仍计入田内走动折损与农田供给上限；经典模板不模拟食物池启动、耗尽与续种。';
export const KHMER_SOURCE_REASON = '高棉农田或免前置缺少完整已核来源，未计入';

const FIXED = { ...KHMER_FIXED_SOURCE, khmerPrerequisites: KHMER_FIXED_PREREQUISITES };
const DECODED: Record<number, Row['effects']> = {
  638: [],
  654: [
    { kind: 'res', res: 33, op: 'set', v: 50 },
    { kind: 'attr', target: 'task:farm', attr: 'workRate', op: 'mul', v: 0.95 },
  ],
  657: [],
  672: [1132, 1134].map((u) => ({ kind: 'attr', target: `unit:${u}`, attr: 'speed', op: 'mul', v: 1.1 })),
};
const IDS = [638, 654, 657, 672];
export const khmerHasMarker = (r: object) => 'khmerTech' in r || 'khmerTree' in r || 'khmerTeam' in r;
const isTech = (r: Row, id: number) => r.tech === id || r.khmerTech?.tech === id;
const techValid = (r: Row, id: number) =>
  r.source === 'bonus' &&
  r.tech === id &&
  r.name === FIXED.names[id] &&
  r.age === 1 &&
  canonicalEqual(r.requires, []) &&
  !('khmerTree' in r || 'khmerTeam' in r) &&
  canonicalEqual(r.khmerTech, FIXED.techs[id]) &&
  canonicalEqual(stripEffectLabels(r.effects), DECODED[id]);
const treeRow = (r: Row) => 'khmerTree' in r || r.source === 'tree';
const teamRow = (r: Row) => 'khmerTeam' in r || r.source === 'team';
const specialValid = (r: Row, kind: 'tree' | 'team', name: string, key: 'khmerTree' | 'khmerTeam', other: 'khmerTree' | 'khmerTeam', expected: unknown) =>
  r.source === kind &&
  r.name === name &&
  r.age === 1 &&
  r.tech === undefined &&
  r.requires === undefined &&
  !('khmerTech' in r || other in r) &&
  canonicalEqual(r.effects, []) &&
  canonicalEqual(r[key], expected);
const treeValid = (r: Row) => specialValid(r, 'tree', 'Tech tree', 'khmerTree', 'khmerTeam', FIXED.tree);
const teamValid = (r: Row) => specialValid(r, 'team', 'Team bonus', 'khmerTeam', 'khmerTree', FIXED.team);

export function khmerContext(eco: EcoData): KhmerContext {
  const rows = (eco.civEco.Khmer ?? []) as Row[];
  const physical = canonicalEqual(eco.khmerFarm, FIXED.khmerFarm) ? eco.khmerFarm! : null;
  const topology = canonicalEqual(eco.khmerPrerequisites, FIXED.khmerPrerequisites);
  const trees = rows.filter(treeRow),
    teams = rows.filter(teamRow);
  const treeOk = trees.length === 1 && treeValid(trees[0]!);
  const teamOk = teams.length === 1 && teamValid(teams[0]!);
  const group = (id: number) => rows.filter((r) => isTech(r, id));
  const valid = (id: number) => {
    const g = group(id);
    return g.length === 1 && techValid(g[0]!, id);
  };
  const optional = (id: number) => group(id).length === 0 || valid(id);
  const known = rows.every((r) => (treeRow(r) ? treeValid(r) : teamRow(r) ? teamValid(r) : IDS.some((id) => isTech(r, id))));
  return {
    physical,
    bonus: !!physical && valid(654),
    noPrerequisites: topology && treeOk && valid(638),
    reasons: physical && topology && treeOk && teamOk && optional(638) && optional(654) && valid(657) && valid(672) && known ? [] : [KHMER_SOURCE_REASON],
  };
}

export function khmerRowClass(row: Row, civ: string | undefined, context: KhmerContext | undefined) {
  if (civ !== 'Khmer') return khmerHasMarker(row) || IDS.includes(row.tech ?? -1) ? { kind: 'unhandled' as const, reason: KHMER_SOURCE_REASON } : null;
  if (treeRow(row)) return treeValid(row) ? { kind: 'irrelevant' as const, reason: '当前开局不涉及的高棉科技树属性' } : { kind: 'unhandled' as const, reason: KHMER_SOURCE_REASON };
  if (teamRow(row)) return teamValid(row) ? { kind: 'irrelevant' as const, reason: '蝎式弩团队射程不影响当前开局' } : { kind: 'unhandled' as const, reason: KHMER_SOURCE_REASON };
  const id = IDS.find((x) => isTech(row, x));
  if (id === undefined || !techValid(row, id) || (id === 654 && !context?.bonus) || (id === 638 && !context?.noPrerequisites))
    return { kind: 'unhandled' as const, reason: KHMER_SOURCE_REASON };
  if (id === 654 || id === 638) return { kind: 'handled' as const };
  return { kind: 'irrelevant' as const, reason: id === 657 ? '房屋驻扎不作为住房或资源加成' : '当前开局不训练战象，移动速度不影响时间线' };
}

export const khmerFarmRate = (context: KhmerContext | undefined, consumer: number) => cappedFarmRate(context?.physical, 1, consumer);

const MILL = [...MILLS, 1711, 1720, 1734];
const BARRACKS = [12, 20, 132, 498];
export function khmerBuildingReady(context: KhmerContext | undefined, id: number, age: number, built: ReadonlyMap<number, number>) {
  const has = (ids: number[]) => ids.some((x) => (built.get(x) ?? 0) > 0);
  if (id === 50 || id === 1187) return !!context?.noPrerequisites || has(MILL);
  if (id === 87 || id === 101) return age >= 2 && (!!context?.noPrerequisites || has(BARRACKS));
  if (id === 84) return age >= 2 && (!!context?.noPrerequisites || has(MILL));
  return true;
}

export const khmerHasFarmAssignment = hasFarmAssignment;
export function khmerNotes(context: KhmerContext, bo?: BuildOrder): string[] {
  if (context.reasons.length) return [];
  return [...(context.noPrerequisites ? [KHMER_PREREQUISITE_NOTE] : []), ...(context.physical && context.bonus && bo && hasFarmAssignment(bo) ? [KHMER_FARM_NOTE] : [])];
}

export const khmerModel: CivModel = {
  civ: 'Khmer',
  context: khmerContext,
  assumptions: ({ bo, ctx }) => {
    const c = ctx as KhmerContext;
    return [...khmerNotes(c, bo), ...(c.physical && c.bonus && hasFarmAssignment(bo) ? [KHMER_FARM_DETAIL] : [])];
  },
};
