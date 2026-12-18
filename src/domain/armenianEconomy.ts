/** Evidence pinned DE185872; runtime DE188329 Armenian infrastructure and three independently removable bonus groups. */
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

export type ArmenianRawTech = RawDatTech;
export type ArmenianInfrastructure = MuleCartInfrastructure;
type Row = EcoData['civEco'][string][number];
export interface ArmenianContext {
  infrastructure: ArmenianInfrastructure | null;
  discount: boolean;
  research: Row[] | null;
  relic: boolean;
  reasons: string[];
}
export const ARMENIAN_CART_NOTE =
  '用骡车替代伐木场和采矿场，每辆需 15 食物、60 木材。每辆只服务伐木、采金或采石中的一种，回仓路程随拥挤程度变化。已模拟伐木骡车贴林前移和本区短暂停工。未模拟跨区自动复用。';
export const ARMENIAN_RESEARCH_NOTE = '伐木、采矿科技增强仅在对应研究完成后计入';
export const ARMENIAN_ASSUMPTION =
  `${ARMENIAN_CART_NOTE}浆果和农田科技仍用磨坊。骡车只算一种时代前置建筑。施工耗时按模型估算，未经客户端实测。`;

export function armenianCartNote(eco: EcoData): string {
  const ctx = armenianContext(eco);
  const base = eco.buildings[1808]?.cost;
  const discount = ctx.discount ? (eco.civEco.Armenians?.find((row) => row.tech === 958)?.effects[0]?.v ?? 1) : 1;
  const food = roundHalfPrice((base?.Food ?? 20) * discount);
  const wood = roundHalfPrice((base?.Wood ?? 80) * discount);
  return `用骡车替代伐木场和采矿场，每辆需 ${food} 食物、${wood} 木材。每辆只服务伐木、采金或采石中的一种，回仓路程随拥挤程度变化。已模拟伐木骡车贴林前移和本区短暂停工。未模拟跨区自动复用。`;
}

export function armenianAssumption(eco: EcoData): string {
  return `${armenianCartNote(eco)}浆果和农田科技仍用磨坊。骡车只算一种时代前置建筑。施工耗时按模型估算，未经客户端实测。`;
}
export const ARMENIAN_CONTEXT_REASON = '亚美尼亚骡车或经济科技缺少完整已核来源，未计入';
export const ARMENIAN_RESEARCH_IDS = [960, 961, 962, 963, 964, 965, 966] as const;
const RELIC_IDS = [949, 957];
const SOURCE_IDS = [949, 957, 958, ...ARMENIAN_RESEARCH_IDS];
const DISABLED_TECHS = [246, 37, 373, 376, 377, 608, 63, 80, 218, 85, 436, 437, 265, 428, 188, 320, 51, 12, 279, 221];

const RESEARCH_RULES: Record<number, [number, number, number, string, number[], number]> = {
  960: [202, 2, 956, 'wood', [218, 123], 1.06667],
  961: [203, 3, 956, 'wood', [218, 123], 1.06667],
  962: [221, 4, 957, 'wood', [218, 123], 1.03636],
  963: [55, 2, 958, 'gold', [581, 579], 1.05217],
  964: [182, 3, 958, 'gold', [581, 579], 1.05217],
  965: [278, 2, 959, 'stone', [124, 220], 1.05217],
  966: [279, 3, 959, 'stone', [124, 220], 1.05217],
};

/** All source checks happen before reading any cost, site or multiplier. */
export function armenianInfrastructure(eco: EcoData): ArmenianInfrastructure | null {
  return validateMuleCartInfra(eco, eco.armenianInfrastructure, {
    civId: 44,
    treeId: 925,
    treeCommands: [...disableTechCmds(DISABLED_TECHS), datCmd(8, 886, 12, -1, 1)],
    enableTechId: 940,
  });
}

function expectedSource(tech: number): { age: number; raw: ArmenianRawTech; effects: Row['effects'] } | null {
  if (tech === 949)
    return {
      age: 1,
      raw: rawDatTech(949, 44, 951, [107], 1, [datCmd(1, 234, 0, -1, 1), datCmd(7, 1118, 104, 1, 0)]),
      effects: [{ kind: 'res', res: 234, label: null, op: 'set', v: 1 } as Row['effects'][number]],
    };
  if (tech === 957)
    return {
      age: 1,
      raw: rawDatTech(957, 44, 952, [], 1, [datCmd(1, 234, 0, -1, 1), datCmd(1, 283, 0, -1, 1), datCmd(7, 285, 104, 1, 0), datCmd(1, 283, 0, -1, 0)]),
      effects: [234, 283, 283].map((res, index) => ({ kind: 'res', res, label: null, op: 'set', v: index === 2 ? 0 : 1 })) as Row['effects'],
    };
  if (tech === 958)
    return {
      age: 1,
      raw: rawDatTech(958, 44, 953, [], 0, [datCmd(5, 1808, -1, 100, 0.75)]),
      effects: [{ kind: 'attr', target: 'unit:1808', attr: 'cost', op: 'mul', v: 0.75 }],
    };
  const entry = RESEARCH_RULES[tech];
  if (!entry) return null;
  const [trigger, age, effect, task, targets, value] = entry;
  return {
    age,
    raw: rawDatTech(tech, 44, effect, [trigger], 1, targets.map((t) => datCmd(5, t, -1, 13, Math.fround(value)))),
    effects: [{ kind: 'attr', target: 'task:' + task, attr: 'workRate', op: 'mul', v: value }],
  };
}

function rowValid(row: Row): boolean {
  const expected = expectedSource(row.tech ?? -1);
  return (
    !!expected &&
    row.source === 'bonus' &&
    row.age === expected.age &&
    canonicalEqual(row.requires, expected.raw.requires) &&
    canonicalEqual(row.armenianTech, expected.raw) &&
    canonicalEqual(row.effects, expected.effects)
  );
}

function group(rows: Row[], ids: readonly number[]): Row[] | null {
  const found = rows.filter((row) => ids.includes(row.tech ?? -1));
  if (!found.length) return [];
  return found.length === ids.length && ids.every((id) => found.filter((row) => row.tech === id).length === 1) && found.every(rowValid) ? found : null;
}

export function armenianContext(eco: EcoData): ArmenianContext {
  const rows = eco.civEco.Armenians ?? [];
  const infrastructure = armenianInfrastructure(eco);
  const discount = group(rows, [958]);
  const research = group(rows, ARMENIAN_RESEARCH_IDS);
  const relic = group(rows, RELIC_IDS);
  const knownRows = rows.every((row) => SOURCE_IDS.includes(row.tech ?? -1));
  return {
    infrastructure,
    discount: discount !== null && discount.length === 1,
    research,
    relic: relic !== null,
    reasons: !knownRows || !infrastructure || discount === null || research === null || relic === null ? [ARMENIAN_CONTEXT_REASON] : [],
  };
}

export function armenianRowClass(row: Row, civ: string | undefined, context: ArmenianContext | undefined, buildings: ReadonlySet<number>) {
  if (civ === 'Armenians' && !SOURCE_IDS.includes(row.tech ?? -1)) return { kind: 'unhandled' as const, reason: ARMENIAN_CONTEXT_REASON };
  if (!row.armenianTech && !(civ === 'Armenians' && SOURCE_IDS.includes(row.tech ?? -1))) return null;
  if (civ !== 'Armenians' || !context?.infrastructure || !rowValid(row)) return { kind: 'unhandled' as const, reason: ARMENIAN_CONTEXT_REASON };
  if (ARMENIAN_RESEARCH_IDS.includes(row.tech as (typeof ARMENIAN_RESEARCH_IDS)[number])) {
    if (!context.research) return { kind: 'unhandled' as const, reason: ARMENIAN_CONTEXT_REASON };
    if ((row.requires ?? []).some((tech) => DISABLED_TECHS.includes(tech)))
      return { kind: 'irrelevant' as const, reason: '前置科技在亚美尼亚科技树中不可用，当前开局不触发' };
    return { kind: 'handled' as const };
  }
  if (RELIC_IDS.includes(row.tech ?? -1))
    return context.relic && ![104, 1806, 1118].some((id) => buildings.has(id))
      ? { kind: 'irrelevant' as const, reason: '当前开局不建强化教堂或产生圣物，非村民奖励不计入' }
      : { kind: 'unhandled' as const, reason: '强化教堂与圣物经济不在当前开局模型内，未计入' };
  return context.discount ? { kind: 'handled' as const } : { kind: 'unhandled' as const, reason: ARMENIAN_CONTEXT_REASON };
}

export const armenianResearchSites = (context: ArmenianContext | undefined, tech: number): number[] | null =>
  muleCartResearchSites(context?.infrastructure, DISABLED_TECHS, tech);

export function armenianResearchBonus(context: ArmenianContext | undefined, tech: number, age: number, applied: ReadonlySet<number>): Row[] {
  if (!context?.infrastructure || !context.research || DISABLED_TECHS.includes(tech)) return [];
  return context.research.filter((row) => row.requires?.[0] === tech && row.age <= age && !applied.has(row.tech!));
}

export function armenianSiteName(ids: readonly number[]): string {
  const names: Record<number, string> = { 1808: '骡车', 68: '磨坊', 103: '铁匠铺', 109: '城镇中心' };
  return ids.map((id) => names[id] ?? '研究建筑').join('或');
}

export function armenianBuildOrder(order: BuildOrder, civ: string, eco: EcoData): BuildOrder {
  if (civ !== 'Armenians' || !armenianInfrastructure(eco)) return order;
  const discount = armenianContext(eco).discount ? eco.civEco.Armenians!.find((row) => row.tech === 958)!.effects[0]!.v! : 1;
  return rewriteMuleCartBuildOrder(order, eco, discount);
}
