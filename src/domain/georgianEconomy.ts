/** Evidence pinned DE185872; runtime DE188329 Georgian infrastructure and independently removable source groups. */
import type { BuildOrder } from './buildOrder';
import type { EcoData } from './buildSim';
import { roundHalfPrice } from './roundHalfPrice';
import {
  canonicalEqual,
  datCmd,
  disableTechCmds,
  muleCartResearchSites,
  rawDatTech,
  rewriteMuleCartBuildOrder,
  validateMuleCartInfra,
  type MuleCartInfrastructure,
  type RawDatTech,
} from './civEcoSourceHelpers';

export type GeorgianRawTech = RawDatTech;
export type GeorgianInfrastructure = MuleCartInfrastructure;
type Row = EcoData['civEco'][string][number];
export interface GeorgianContext {
  infrastructure: GeorgianInfrastructure | null;
  start: boolean;
  church: boolean;
  elevation: boolean;
  reasons: string[];
}
export const GEORGIAN_START_NOTE = '开局已有 1 辆免费骡车，不占人口，计为一种时代前置建筑。';
export const GEORGIAN_CART_NOTE =
  '后续建造骡车替代伐木场和采矿场，每辆需 20 食物、80 木材。每辆只服务一个工种，回仓路程随拥挤程度变化。已模拟伐木骡车贴林前移和本区短暂停工。未模拟跨区自动复用。';
export const GEORGIAN_ASSUMPTION =
  `${GEORGIAN_START_NOTE}${GEORGIAN_CART_NOTE}浆果和农田科技仍用磨坊。施工耗时按模型估算，未经客户端实测。未计入教堂范围内的经济加成。`;

export function georgianCartNote(eco: EcoData): string {
  const cost = eco.buildings[1808]?.cost;
  const food = roundHalfPrice(cost?.Food ?? 20);
  const wood = roundHalfPrice(cost?.Wood ?? 80);
  return `后续建造骡车替代伐木场和采矿场，每辆需 ${food} 食物、${wood} 木材。每辆只服务一个工种，回仓路程随拥挤程度变化。已模拟伐木骡车贴林前移和本区短暂停工。未模拟跨区自动复用。`;
}

export function georgianAssumption(eco: EcoData, context: GeorgianContext = georgianContext(eco)): string {
  const prefix = context.start ? GEORGIAN_START_NOTE : '未应用起始免费骡车。';
  return `${prefix}${georgianCartNote(eco)}浆果和农田科技仍用磨坊。施工耗时按模型估算，未经客户端实测。未计入教堂范围内的经济加成。`;
}
export const GEORGIAN_CONTEXT_REASON = '格鲁吉亚骡车或加成缺少完整已核来源，未计入';
export const GEORGIAN_CHURCH_REASON = '强化教堂范围经济不在当前开局模型内，未计入';
const SOURCE_IDS = [925, 926, 934];
const CHURCHES = [30, 31, 32, 104, 1806];
const DISABLED_TECHS = [244, 373, 375, 376, 64, 380, 233, 319, 265, 437, 237, 219, 188, 182, 221, 904, 907, 909, 910];

export function georgianInfrastructure(eco: EcoData): GeorgianInfrastructure | null {
  return validateMuleCartInfra(eco, eco.georgianInfrastructure, {
    civId: 45,
    treeId: 927,
    treeCommands: disableTechCmds(DISABLED_TECHS),
    enableTechId: 932,
  });
}

function expectedSource(tech: number): { raw: GeorgianRawTech; effects: Row['effects'] } | null {
  if (tech === 925)
    return {
      raw: rawDatTech(925, 45, 937, [639, 307], 2, [datCmd(1, 234, 0, -1, 1), datCmd(7, 1808, 619, 1, 0)]),
      effects: [{ kind: 'res', res: 234, label: null, op: 'set', v: 1 } as Row['effects'][number]],
    };
  if (tech === 926)
    return {
      raw: rawDatTech(926, 45, 938, [104], 1, [datCmd(1, 272, 1, -1, 0), datCmd(1, 273, 1, -1, Math.fround(-0.15))]),
      effects: [
        { kind: 'res', res: 272, label: null, op: 'add', v: 0 } as Row['effects'][number],
        { kind: 'res', res: 273, label: null, op: 'add', v: -0.15 } as Row['effects'][number],
      ],
    };
  if (tech === 934)
    return {
      raw: rawDatTech(934, 45, 939, [], 0, [datCmd(1, 33, 0, -1, 9)]),
      effects: [{ kind: 'res', res: 33, label: null, op: 'set', v: 9 } as Row['effects'][number]],
    };
  return null;
}

const rowValid = (row: Row): boolean => {
  const expected = expectedSource(row.tech ?? -1);
  return (
    !!expected &&
    row.source === 'bonus' &&
    row.age === 1 &&
    canonicalEqual(row.requires, expected.raw.requires) &&
    canonicalEqual(row.georgianTech, expected.raw) &&
    canonicalEqual(row.effects, expected.effects)
  );
};

const group = (rows: Row[], tech: number): Row[] | null => {
  const found = rows.filter((row) => row.tech === tech);
  return !found.length || (found.length === 1 && rowValid(found[0]!)) ? found : null;
};

export function georgianContext(eco: EcoData): GeorgianContext {
  const rows = eco.civEco.Georgians ?? [];
  const infrastructure = georgianInfrastructure(eco);
  const start = group(rows, 925),
    elevation = group(rows, 926),
    church = group(rows, 934);
  const knownRows = rows.every((row) => SOURCE_IDS.includes(row.tech ?? -1) || (row.source === 'team' && row.tech === undefined && !row.georgianTech));
  return {
    infrastructure,
    start: !!infrastructure && start !== null && start.length === 1,
    elevation: elevation !== null,
    church: church !== null,
    reasons: !knownRows || !infrastructure || start === null || elevation === null || church === null ? [GEORGIAN_CONTEXT_REASON] : [],
  };
}

export const georgianHasChurch = (buildings: ReadonlySet<number>): boolean => CHURCHES.some((b) => buildings.has(b));

export function georgianRowClass(row: Row, civ: string | undefined, context: GeorgianContext | undefined, buildings: ReadonlySet<number>) {
  if (civ === 'Georgians' && row.source !== 'team' && !SOURCE_IDS.includes(row.tech ?? -1))
    return { kind: 'unhandled' as const, reason: GEORGIAN_CONTEXT_REASON };
  if (!row.georgianTech && !(civ === 'Georgians' && SOURCE_IDS.includes(row.tech ?? -1))) return null;
  if (civ !== 'Georgians' || !context?.infrastructure || !rowValid(row)) return { kind: 'unhandled' as const, reason: GEORGIAN_CONTEXT_REASON };
  if (row.tech === 925) return context.start ? { kind: 'handled' as const } : { kind: 'unhandled' as const, reason: GEORGIAN_CONTEXT_REASON };
  if (row.tech === 926)
    return context.elevation
      ? { kind: 'irrelevant' as const, reason: '当前开局不模拟山地作战，不影响经济计算' }
      : { kind: 'unhandled' as const, reason: GEORGIAN_CONTEXT_REASON };
  return context.church && !georgianHasChurch(buildings)
    ? { kind: 'irrelevant' as const, reason: '当前开局不建强化教堂，范围经济不触发' }
    : { kind: 'unhandled' as const, reason: GEORGIAN_CHURCH_REASON };
}

export const georgianResearchSites = (context: GeorgianContext | undefined, tech: number): number[] | null =>
  muleCartResearchSites(context?.infrastructure, DISABLED_TECHS, tech);

export const georgianBuildOrder = (order: BuildOrder, civ: string, eco: EcoData): BuildOrder =>
  civ !== 'Georgians' || !georgianInfrastructure(eco) ? order : rewriteMuleCartBuildOrder(order, eco, 1);
