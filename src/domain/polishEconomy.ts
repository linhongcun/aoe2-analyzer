/** Fixed DE188329 Folwark infrastructure and stone co-production. Farm adjacency is not an input. */
import type { BuildOrder } from './buildOrder';
import type { EcoData, EffectRow } from './buildSim';
import {
  admitBonusRows,
  CAMP_RESEARCH_SITES,
  canonicalEqual,
  datCmd,
  disableTechCmds,
  MILLS,
  rawDatTech,
  stripEffectLabels,
  type RawDatTech,
} from './civEcoSourceHelpers';
import { TC_BY_AGE } from './gameIds';

export type PolishRawTech = RawDatTech;
export interface PolishInfrastructure {
  civId: number;
  treeId: number;
  treeCommands: PolishRawTech['commands'];
  enable: PolishRawTech;
  upgrades: PolishRawTech[];
  buildingTech: PolishRawTech;
  folwarks: {
    unit: number;
    type: number;
    class: number;
    buildTech: number;
    trainAt: number[][];
    trainTime: number;
    cost: number[][];
    workRate: number;
    populationSource: { type: number; amount: number; flag: number };
  }[];
  researchSites: Record<string, number[][]>;
  farmTech: PolishRawTech;
  marketRequirement: PolishRawTech;
  ageRequirement: PolishRawTech;
  ageNode: PolishRawTech;
}
export interface PolishContext {
  infrastructure: PolishInfrastructure | null;
  admitted: Map<number, EffectRow>;
  complete: boolean;
  reasons: string[];
}
export const POLISH_SOURCE_REASON = '波兰大庄园或采石产金缺少完整已核来源，未计入';
export const POLISH_OPENING_NOTE = '磨坊改为大庄园。每座建成后增加 5 人口，可扩农田首圈。农田即时收获未计入。';
export const POLISH_STONE_NOTE = '采石兼产黄金按连续收入估算；当前8个模板均无采石分工';
export const POLISH_FARM_NOTE = '当前模板未指定农田与大庄园的邻接，不计农田即时收获';
export const POLISH_MODEL_NOTE =
  '原磨坊动作逐次新建大庄园，每座100木、40秒基础工期，建成后提供5人口及磨坊前置、研究地点；不合并或自动复用。当前模板未指定农田邻接，不计农田即时收获，普通农田采集不变；有限粮、耗尽、续种和预取时序未模拟。采石额外黄金按有效石料收入比例连续计入，共用携带量和往返时间；不模拟逐笔交仓取整，未经当前客户端逐帧实测。';
const IDS = [793, 794, 795, 796, 805];
const FOLWARKS = [1734, 1711, 1720];
const DISABLED_BEFORE = [436, 265, 428, 80, 219, 244, 373, 375, 376, 380, 51, 85, 239, 320, 319, 439, 233, 182, 221, 15, 429, 875, 1138, 1142];

function source(id: number): { age: number; raw: PolishRawTech; effects: EffectRow['effects'] } | null {
  if (id === 793)
    return {
      age: 1,
      raw: rawDatTech(id, 38, 816, [], 0, [
        ...MILLS.map((u) => datCmd(3, u, 1734, -1, 0)),
        datCmd(1, 237, 0, 36, Math.fround(0.1)),
        datCmd(1, 238, 0, -1, 0),
        datCmd(1, 239, 0, -1, 68),
      ]),
      effects: [
        { kind: 'res', res: 237, op: 'dep-set', depRes: 36, resMode: 0, v: 0.1 },
        { kind: 'res', res: 238, op: 'set', v: 0 },
        { kind: 'res', res: 239, op: 'set', v: 68 },
      ],
    };
  if (id === 794 || id === 795)
    return {
      age: id - 792,
      raw: rawDatTech(
        id,
        38,
        id + 24,
        [id - 693, 793],
        2,
        [...MILLS, 1734, ...(id === 795 ? [1711] : [])].map((u) => datCmd(3, u, id === 794 ? 1711 : 1720, -1, 0)),
      ),
      effects: [],
    };
  if (id === 796)
    return {
      age: 4,
      raw: rawDatTech(id, 38, 820, [103, 793], 2, [
        ...[...MILLS, ...FOLWARKS].flatMap((u) => [datCmd(4, u, -1, 8, 1025), datCmd(4, u, -1, 8, 769)]),
        ...[...MILLS, ...FOLWARKS].flatMap((u) => [datCmd(4, u, -1, 48, 1), datCmd(4, u, -1, 49, 1)]),
      ]),
      effects: [],
    };
  if (id === 805)
    return {
      age: 1,
      raw: rawDatTech(id, 38, 827, [], 0, [datCmd(1, 241, -1, -1, Math.fround(33.3333)), datCmd(1, 33, 0, -1, 13)]),
      effects: [
        { kind: 'res', res: 241, op: 'set', v: 33.333302 },
        { kind: 'res', res: 33, op: 'set', v: 13 },
      ],
    };
  return null;
}

const EXPECTED: PolishInfrastructure = {
  civId: 38,
  treeId: 801,
  treeCommands: [
    ...disableTechCmds(DISABLED_BEFORE),
    ...[435, 254, 786].map((id) => datCmd(101, id, 0, 2, 0.5)),
    ...disableTechCmds([909, 910, 192, 218]),
    ...[1450, 1451].map((id) => datCmd(8, id, 12, -1, 1)),
  ],
  enable: source(793)!.raw,
  upgrades: [794, 795, 796].map((id) => source(id)!.raw),
  buildingTech: rawDatTech(110, -1, 110, [], 1, []),
  folwarks: FOLWARKS.map((unit) => ({
    unit,
    type: 80,
    class: 3,
    buildTech: 110,
    trainAt: [[118, 40]],
    trainTime: 40,
    cost: [[1, 100, 1]],
    workRate: 1,
    populationSource: { type: 4, amount: 5, flag: 4 },
  })),
  researchSites: CAMP_RESEARCH_SITES,
  farmTech: rawDatTech(216, -1, 205, [110, 638, 1357], 1, [datCmd(2, 50, 1, -1, 0), datCmd(2, 1187, 1, -1, 0)]),
  marketRequirement: rawDatTech(666, -1, -1, [110, 638, 1357], 1, []),
  ageRequirement: rawDatTech(659, -1, -1, [120, 638, 1357], 1, []),
  ageNode: rawDatTech(120, -1, 120, [110, 258, 1221, 122, 282, 1358], 2, []),
};

function infrastructure(eco: EcoData): PolishInfrastructure | null {
  const value = eco.polesInfrastructure;
  return value &&
    canonicalEqual(value, EXPECTED) &&
    FOLWARKS.every(
      (id) =>
        (id !== 1734 && !eco.buildings[id]) ||
        (canonicalEqual(eco.buildings[id]?.cost, { Wood: 100 }) && eco.buildings[id]?.buildTime === 40 && eco.buildings[id]?.class === 3),
    )
    ? value
    : null;
}

const validRow = (row: EffectRow): boolean => {
  const expected = source(row.tech ?? -1);
  return (
    !!expected &&
    row.source === 'bonus' &&
    row.age === expected.age &&
    canonicalEqual(row.requires, expected.raw.requires) &&
    canonicalEqual(row.polesTech, expected.raw) &&
    Array.isArray(row.effects) &&
    canonicalEqual(stripEffectLabels(row.effects), expected.effects)
  );
};

export const hasPolishMarker = (row: EffectRow): boolean =>
  'polesTech' in row || IDS.includes(row.tech ?? -1) || row.effects?.some((effect) => effect.kind === 'res' && [237, 238, 239, 241].includes(effect.res ?? -1));

export function polishContext(eco: EcoData): PolishContext {
  const physical = infrastructure(eco),
    rows = eco.civEco.Poles ?? [];
  const admitted = admitBonusRows(rows, IDS, validRow, (row, id) => row.tech === id || row.polesTech?.tech === id);
  const complete = !!physical && admitted.size === IDS.length && rows.every((row) => !hasPolishMarker(row) || admitted.get(row.tech ?? -1) === row);
  return { infrastructure: physical, admitted, complete, reasons: complete ? [] : [POLISH_SOURCE_REASON] };
}

export const polishRowAllowed = (row: EffectRow, civ?: string, context?: PolishContext): boolean =>
  !hasPolishMarker(row) || (civ === 'Poles' && !!context?.infrastructure && context.admitted.get(row.tech ?? -1) === row);

export function polishRowClass(row: EffectRow, civ?: string, context?: PolishContext) {
  if (!hasPolishMarker(row)) return null;
  if (!polishRowAllowed(row, civ, context)) return { kind: 'unhandled' as const, reason: POLISH_SOURCE_REASON };
  if (row.tech === 793) return { kind: 'irrelevant' as const, reason: POLISH_FARM_NOTE };
  if (row.tech === 796) return { kind: 'irrelevant' as const, reason: '大庄园帝王时代战斗属性不影响开局经济' };
  return { kind: 'handled' as const };
}

export function polishBuildOrder(order: BuildOrder, civ: string, eco: EcoData): BuildOrder {
  const context = civ === 'Poles' ? polishContext(eco) : undefined;
  if (!context?.infrastructure || !context.admitted.has(793)) return order;
  let age = 1,
    changed = false;
  const steps = order.steps.map((step) => {
    if (step.phase && ['feudal', 'castle', 'imperial'].includes(step.phase))
      age = { feudal: 2, castle: 3, imperial: 4 }[step.phase as 'feudal' | 'castle' | 'imperial'];
    const actions = step.actions.map((action) => {
      if (action.type !== 'build' || !MILLS.includes(action.building)) return action;
      changed = true;
      return { ...action, building: context.infrastructure!.folwarks[Math.min(age, 3) - 1]!.unit, campTask: action.campTask ?? 'berries' };
    });
    const note = step.note?.replace(/磨坊/g, '大庄园');
    if (note !== step.note) changed = true;
    return { ...step, actions, ...(note !== undefined ? { note } : {}) };
  });
  return changed ? { ...order, steps } : order;
}

const POLISH_NON_MILL_SITES: Readonly<Record<string, readonly number[]>> = {
  'Lumber Camp': [562, 563, 564, 565],
  'Mining Camp': [584, 585, 586, 587],
  'Town Center': TC_BY_AGE,
  Market: [84, 116, 137],
  Dock: [45, 47, 51, 133],
};

export function polishResearchSites(eco: EcoData, tech: number, scope?: { poles?: PolishContext }): readonly number[] {
  if (Object.hasOwn(eco.ecoTechs, tech)) {
    const at = eco.ecoTechs[tech]?.at ?? '';
    if (at === 'Mill') {
      const context = scope?.poles ?? polishContext(eco);
      return context.infrastructure && context.admitted.has(793) ? context.infrastructure.folwarks.map((f) => f.unit) : MILLS;
    }
    if (Object.hasOwn(POLISH_NON_MILL_SITES, at)) return POLISH_NON_MILL_SITES[at]!;
  }
  return [Object.hasOwn(eco.techs, tech) ? (eco.techs[tech]?.at ?? -1) : -1];
}

export const polishBuildingReady = (context: PolishContext | undefined, id: number, built: ReadonlyMap<number, number>): boolean =>
  !context?.infrastructure ||
  ![50, 1187, 84, 116, 137].includes(id) ||
  (context.admitted.has(793) ? context.infrastructure.folwarks.map(({ unit }) => unit) : MILLS).some((unit) => (built.get(unit) ?? 0) > 0);

export const polishBuildingPopulation = (context: PolishContext | undefined, id: number): number =>
  context?.admitted.has(793) ? (context.infrastructure?.folwarks.find(({ unit }) => unit === id)?.populationSource.amount ?? 0) : 0;

export const polishBuildingTime = (context: PolishContext | undefined, id: number): number | undefined =>
  context?.infrastructure?.folwarks.find(({ unit }) => unit === id)?.trainTime;

export function polishBuildingCost(context: PolishContext | undefined, id: number): { Wood: number } | undefined {
  const physical = context?.infrastructure?.folwarks.find(({ unit }) => unit === id);
  return physical ? { Wood: physical.cost.find(([resource]) => resource === 1)![1]! } : undefined;
}

export function polishStoneGold(context: PolishContext | undefined, task: string, rate: number): number {
  const pct = context?.complete ? context.admitted.get(805)?.effects.find((e) => e.kind === 'res' && e.res === 241)?.v : undefined;
  return task === 'stone' && pct !== undefined ? (rate * pct) / 100 : 0;
}

export const polishNotes = (eco: EcoData, boId?: string): string[] =>
  polishContext(eco).complete ? [...(boId === 'hybrid-fish-18' ? [] : [POLISH_OPENING_NOTE]), POLISH_FARM_NOTE, POLISH_STONE_NOTE] : [];
