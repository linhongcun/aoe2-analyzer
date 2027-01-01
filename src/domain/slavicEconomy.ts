/** Evidence pinned DE185872; runtime DE188329 Slavic farm supply and independently removable tree bonus. */
import type { EcoData } from './buildSim';
import {
  canonicalEqual,
  cappedFarmRate,
  datCmd,
  disableTechCmds,
  hasFarmAssignment,
  rawDatTech,
  stdFarmPhysical,
  type DatCommand,
  type RawDatTech,
  type RawDatTree,
  type RawFarmPhysical,
} from './civEcoSourceHelpers';

export type SlavicCommand = DatCommand;
export type SlavicRawTree = RawDatTree;
export type SlavicRawTech = RawDatTech;
export type SlavicFarm = RawFarmPhysical;
type Row = EcoData['civEco'][string][number] & { name?: string };
export interface SlavicContext {
  physical: SlavicFarm | null;
  bonus: boolean;
  supplyMultiplier: number;
  reasons: string[];
}
export const SLAVIC_FARM_NOTE = '农田按田内走动折损与斯拉夫供给上限校准计入';
export const SLAVIC_FARM_DETAIL = '斯拉夫农田计入田内走动、边缘回仓与供给上限（+15%）；经典模板不模拟食物池启动、耗尽与续种。';
export const SLAVIC_TEAM_NOTE = '团队加成，默认单人不计（开启团队时军事建筑 +5 人口已按数据计入）';
export const SLAVIC_SOURCE_REASON = '斯拉夫农田或加成缺少完整已核来源，未计入';

const PHYSICAL = stdFarmPhysical(23);
const TREE: SlavicRawTree = {
  civId: 23,
  treeId: 7,
  commands: [
    ...disableTechCmds([15, 51, 54, 63, 64, 201, 244, 279, 252, 439]),
    ...[214, 259].map((u) => datCmd(5, u, -1, 13, Math.fround(1.23))),
    ...disableTechCmds([188, 265, 237, 85, 436, 437, 380]),
    ...[602, 875].flatMap((t) => [datCmd(103, t, -1, 0, 0), datCmd(101, t, 0, 0, 0), datCmd(101, t, 3, 0, 0)]),
    ...disableTechCmds([376, 373, 608]),
    ...[50, 1187].map((u) => datCmd(5, u, -1, 13, Math.fround(1.15))),
    ...disableTechCmds([1138, 1142, 909, 910]),
  ],
};

const SPEED_UNITS = [1811, 1826, 1827];
const COST_UNITS = [1923, 1120, 1122, 1744, 1746, 1962, 1980];
const TECHS: Record<number, SlavicRawTech> = {
  510: rawDatTech(510, 23, 566, [], 0, [
    ...[18, 43].map((c) => datCmd(5, -1, c, 5, Math.fround(1.2))),
    ...SPEED_UNITS.map((u) => datCmd(5, u, -1, 5, Math.fround(1.2))),
  ]),
  511: rawDatTech(511, 23, 567, [], 0, [
    ...[13, 55].map((c) => datCmd(5, -1, c, 100, Math.fround(0.85))),
    ...COST_UNITS.map((u) => datCmd(5, u, -1, 100, Math.fround(0.85))),
  ]),
  721: rawDatTech(721, 23, 758, [], 0, [12, 20, 132, 498, 10, 14, 87, 86, 101, 153, 150, 49].map((b) => datCmd(10, b, -1, 21, 5))),
};
const DECODED: Record<number, Row['effects']> = {
  510: [...[18, 43].map((c) => `class:${c}`), ...SPEED_UNITS.map((u) => `unit:${u}`)].map((target) => ({ attr: 'speed', kind: 'attr', op: 'mul', target, v: 1.2 })),
  511: [...[13, 55].map((c) => `class:${c}`), ...COST_UNITS.map((u) => `unit:${u}`)].map((target) => ({ attr: 'cost', kind: 'attr', op: 'mul', target, v: 0.85 })),
  721: [],
};
const FARM_EFFECTS: Row['effects'] = [
  { kind: 'attr', target: 'task:farm', attr: 'workRate', op: 'mul', v: 1.23 },
  { kind: 'attr', target: 'unit:50', attr: 'workRate', op: 'mul', v: 1.15 },
  { kind: 'attr', target: 'unit:1187', attr: 'workRate', op: 'mul', v: 1.15 },
];
const FREE_EFFECTS: Row['effects'] = [
  { kind: 'freeTech', techName: 'Arson' },
  { kind: 'freeTech', techName: 'Gambesons' },
];

const isFarmRow = (r: Row) => 'slavicTree' in r || (r.name === 'Tech tree' && r.source === 'tree');
const farmValid = (r: Row) =>
  r.source === 'tree' &&
  r.name === 'Tech tree' &&
  r.age === 1 &&
  r.requires === undefined &&
  r.tech === undefined &&
  !r.slavicTech &&
  canonicalEqual(r.slavicTree, TREE) &&
  canonicalEqual(r.effects, FARM_EFFECTS);
const freeValid = (r: Row) =>
  r.source === 'tree' &&
  r.age === 1 &&
  r.name === 'Free techs' &&
  r.requires === undefined &&
  r.tech === undefined &&
  !r.slavicTree &&
  !r.slavicTech &&
  canonicalEqual(r.effects, FREE_EFFECTS);
const techValid = (r: Row) => {
  const id = r.tech ?? -1,
    raw = TECHS[id];
  return !!raw && r.source === (id === 721 ? 'team' : 'bonus') && r.age === 1 && !r.slavicTree && canonicalEqual(r.requires, raw.requires) && canonicalEqual(r.slavicTech, raw) && canonicalEqual(r.effects, DECODED[id]);
};

export function slavicContext(eco: EcoData): SlavicContext {
  const rows = (eco.civEco.Slavs ?? []) as Row[];
  const physical = canonicalEqual(eco.slavicFarm, PHYSICAL) ? eco.slavicFarm! : null;
  const farmRows = rows.filter(isFarmRow);
  const bonus = farmRows.length === 1 && farmValid(farmRows[0]!);
  let valid = farmRows.length === 0 || bonus;
  if (rows.filter((r) => r.name === 'Free techs' && r.source === 'tree').length > 1) valid = false;
  for (const id of [510, 511, 721]) {
    const group = rows.filter((r) => r.tech === id || r.slavicTech?.tech === id);
    if (group.length > 1 || (group.length === 1 && !techValid(group[0]!))) valid = false;
  }
  if (!rows.every((r) => isFarmRow(r) || freeValid(r) || [510, 511, 721].includes(r.tech ?? -1))) valid = false;
  const supplyMultiplier = bonus ? farmRows[0]!.effects.find((e) => e.target === 'unit:50')!.v! : 1;
  return { physical, bonus, supplyMultiplier, reasons: physical && valid ? [] : [SLAVIC_SOURCE_REASON] };
}

export function slavicRowClass(row: Row, civ: string | undefined, context: SlavicContext | undefined) {
  if (civ !== 'Slavs') return 'slavicTree' in row || 'slavicTech' in row ? { kind: 'unhandled' as const, reason: SLAVIC_SOURCE_REASON } : null;
  if (isFarmRow(row))
    return context?.physical && context.bonus && farmValid(row) ? { kind: 'handled' as const } : { kind: 'unhandled' as const, reason: SLAVIC_SOURCE_REASON };
  if ([510, 511, 721].includes(row.tech ?? -1)) {
    if (!techValid(row)) return { kind: 'unhandled' as const, reason: SLAVIC_SOURCE_REASON };
    return row.tech === 721 ? { kind: 'irrelevant' as const, reason: SLAVIC_TEAM_NOTE } : null;
  }
  return freeValid(row) ? null : { kind: 'unhandled' as const, reason: SLAVIC_SOURCE_REASON };
}

export const slavicFarmRate = (context: SlavicContext | undefined, consumer: number): number =>
  cappedFarmRate(context?.physical, context?.supplyMultiplier ?? 1, consumer);

export const slavicHasFarmAssignment = hasFarmAssignment;
