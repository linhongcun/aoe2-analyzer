/** Fixed DE188329 Roman worker bonus and independently sourced farm supply. */
import type { BuildOrder } from './buildOrder';
import type { EcoData, EffectRow } from './buildSim';
import {
  canonicalEqual,
  cappedFarmRate,
  datCmd,
  disableTechCmds,
  hasFarmAssignment,
  rawDatTech,
  stdFarmPhysical,
  type DatCommand,
  type RawDatTeam,
  type RawDatTech,
  type RawDatTree,
  type RawFarmPhysical,
} from './civEcoSourceHelpers';
import { VILLAGER_CLASS } from './gameIds';

export type RomanCommand = DatCommand;
export type RomanRawTree = RawDatTree;
export type RomanRawTeam = RawDatTeam;
export type RomanRawTech = RawDatTech;
export type RomanFarm = RawFarmPhysical;
type Row = EffectRow & { name?: string; romanTech?: RomanRawTech; romanTree?: RomanRawTree; romanTeam?: RomanRawTeam };
export interface RomanContext {
  physical: RomanFarm | null;
  complete: boolean;
  bonus: boolean;
  supplyMultiplier: number;
  buildMultiplier: number;
  reasons: string[];
}

export const ROMAN_SOURCE_REASON = '罗马农田或村民加成缺少完整已核来源，未计入';
export const ROMAN_WORK_NOTE = '村民采集与建造加成已计入；修理未模拟';
export const ROMAN_FARM_NOTE = '农田按田内走动折损与罗马供给上限校准计入';
export const ROMAN_FARM_DETAIL = '罗马农田计入村民效率加成、田内走动、边缘回仓与供给上限（+5%）；经典模板不模拟食物池启动、耗尽与续种。';
export const ROMAN_TEAM_NOTE = '蝎式弩最小射程团队加成不影响当前开局经济';

const PHYSICAL = stdFarmPhysical(43);
const TREE: RomanRawTree = {
  civId: 43,
  treeId: 890,
  commands: [
    ...disableTechCmds([
      244, 37, 376, 375, 608, 64, 380, 231, 438, 439, 217, 264, 716, 77, 85, 436, 428, 265, 379, 188, 54, 437, 237, 201, 320, 221, 279, 875, 602, 1138, 1142,
      904, 909, 910,
    ]),
    datCmd(8, 886, 12, -1, 1),
  ],
};
const TEAM: RomanRawTeam = { civId: 43, teamId: 891, commands: [279, 542].map((u) => datCmd(0, u, -1, 20, 1)) };
const TECHS: Record<number, RomanRawTech> = {
  887: rawDatTech(887, 43, 898, [], 0, [
    datCmd(5, -1, 4, 13, Math.fround(1.05)),
    datCmd(5, 214, -1, 13, 1.038095235824585),
    datCmd(5, 259, -1, 13, 1.038095235824585),
    datCmd(5, 50, -1, 13, Math.fround(1.05)),
    datCmd(5, 1187, -1, 13, Math.fround(1.05)),
  ]),
  892: rawDatTech(892, 43, 900, [], 0, [279, 542].map((u) => datCmd(5, u, -1, 105, 0.5))),
};
const DECODED: Record<number, Row['effects']> = {
  887: [
    { kind: 'attr', target: `class:${VILLAGER_CLASS}`, attr: 'workRate', op: 'mul', v: 1.05 },
    { kind: 'attr', target: 'task:farm', attr: 'workRate', op: 'mul', v: 1.038095 },
    { kind: 'attr', target: 'unit:50', attr: 'workRate', op: 'mul', v: 1.05 },
    { kind: 'attr', target: 'unit:1187', attr: 'workRate', op: 'mul', v: 1.05 },
  ],
  892: [279, 542].map((u) => ({ kind: 'attr', target: `unit:${u}`, attr: 'goldCost', op: 'mul', v: 0.5 })),
};
const NAMES: Record<number, string> = { 887: 'C-Bonus, Villagers work faster', 892: 'C-Bonus, Cheaper scorpions' };

export const hasRomanMarker = (row: object): boolean => 'romanTech' in row || 'romanTree' in row || 'romanTeam' in row;
const isTech = (row: Row, id: number) => row.tech === id || row.romanTech?.tech === id;
const treeRow = (row: Row) => row.source === 'tree' || 'romanTree' in row;
const teamRow = (row: Row) => row.source === 'team' || 'romanTeam' in row;
const techValid = (row: Row, id: number) =>
  canonicalEqual(row, { source: 'bonus', age: 1, tech: id, name: NAMES[id], requires: [], romanTech: TECHS[id], effects: DECODED[id] });
const treeValid = (row: Row) => canonicalEqual(row, { source: 'tree', age: 1, name: 'Tech tree', romanTree: TREE, effects: [] });
const teamValid = (row: Row) => canonicalEqual(row, { source: 'team', age: 1, name: 'Team bonus', romanTeam: TEAM, effects: [] });

export function romanContext(eco: EcoData): RomanContext {
  const rows = (eco.civEco.Romans ?? []) as Row[];
  const physicalInput = (eco as EcoData & { romanFarm?: RomanFarm }).romanFarm;
  const physical = canonicalEqual(physicalInput, PHYSICAL) ? physicalInput! : null;
  const trees = rows.filter(treeRow),
    teams = rows.filter(teamRow);
  const group = (id: number) => rows.filter((row) => isTech(row, id));
  const valid = (id: number) => {
    const found = group(id);
    return found.length === 1 && techValid(found[0]!, id);
  };
  const optional = (id: number) => group(id).length === 0 || valid(id);
  const known = rows.every((row) => (treeRow(row) ? treeValid(row) : teamRow(row) ? teamValid(row) : [887, 892].some((id) => techValid(row, id))));
  const complete = !!physical && trees.length === 1 && treeValid(trees[0]!) && teams.length === 1 && teamValid(teams[0]!) && optional(887) && optional(892) && known;
  const bonus = complete && valid(887);
  const bonusRow = bonus ? group(887)[0]! : undefined;
  return {
    physical,
    complete,
    bonus,
    supplyMultiplier: bonusRow?.effects.find((e) => e.target === 'unit:50')?.v ?? 1,
    buildMultiplier: bonusRow?.effects.find((e) => e.target === `class:${VILLAGER_CLASS}`)?.v ?? 1,
    reasons: complete ? [] : [ROMAN_SOURCE_REASON],
  };
}

export function romanRowClass(row: Row, civ: string | undefined, context: RomanContext | undefined) {
  const rejected = { kind: 'unhandled' as const, reason: ROMAN_SOURCE_REASON };
  if (civ !== 'Romans') return hasRomanMarker(row) || [887, 892].includes(row.tech ?? -1) ? rejected : null;
  if (!context?.complete) return rejected;
  if (treeValid(row) || techValid(row, 887)) return { kind: 'handled' as const };
  if (techValid(row, 892)) return null;
  if (teamValid(row)) return { kind: 'irrelevant' as const, reason: ROMAN_TEAM_NOTE };
  return rejected;
}

export const romanFarmRate = (context: RomanContext | undefined, consumer: number): number =>
  cappedFarmRate(context?.physical, context?.supplyMultiplier ?? 1, consumer);

export const romanBuilderMultiplier = (context: RomanContext | undefined): number => (context?.complete && context.bonus ? context.buildMultiplier : 1);
export const romanHasFarmAssignment = hasFarmAssignment;
export function romanNotes(eco: EcoData, bo: BuildOrder): string[] {
  const context = romanContext(eco);
  return context.complete ? [...(context.bonus ? [ROMAN_WORK_NOTE] : []), ...(hasFarmAssignment(bo) ? [ROMAN_FARM_NOTE, ROMAN_FARM_DETAIL] : [])] : [];
}
