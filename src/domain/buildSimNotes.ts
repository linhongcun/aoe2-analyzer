/** Civilization-specific disclosures, in the same prefix / row / mechanism / tail order as the simulator. */
import { buildOrders as ALL_BOS } from '../data/buildOrders';
import { armenianContext, ARMENIAN_CART_NOTE, ARMENIAN_RESEARCH_NOTE } from './armenianEconomy';
import { bengaliRewardFamily, BENGALI_KNIGHT_TEMPLATE_NOTE, BENGALI_SHARE_TEXT, BENGALI_SPAWN_NOTE } from './bengaliEconomy';
import type { EcoData, EffectRow } from './buildSim';
import * as rules from './buildSimCivRules';
import { RES234_IRRELEVANT_TECH, simScope, techAtomicOk } from './buildSimCoverage';
import { applyEffects, baseMods, RES_HUNT_FOOD } from './buildSimEffects';
import { chineseNotes } from './chineseEconomy';
import { georgianContext, GEORGIAN_CART_NOTE, GEORGIAN_START_NOTE } from './georgianEconomy';
import { gurjaraNotes } from './gurjaraEconomy';
import { jurchenNotes } from './jurchenEconomy';
import { khmerContext, khmerNotes } from './khmerEconomy';
import { mapucheNotes } from './mapucheEconomy';
import { polishNotes } from './polishEconomy';
import { romanNotes } from './romanEconomy';
import { slavicContext, slavicHasFarmAssignment, SLAVIC_FARM_NOTE } from './slavicEconomy';
import { weiRewardFamily, WEI_KNIGHT_TEMPLATE_NOTE, WEI_SHARE_TEXT, WEI_SPAWN_NOTE } from './weiEconomy';

interface NotesInput {
  eco: EcoData;
  civ: string;
  boId?: string;
  rows: EffectRow[];
}
interface CivNotes {
  prefix?: (input: NotesInput) => string[];
  mechanism?: (input: NotesInput) => string[];
  skipHunt?: boolean;
}

const findBo = (boId?: string) => ALL_BOS.find((order) => order.id === boId);
const hasScopedRes = (input: NotesInput, pred: (row: EffectRow) => boolean | undefined, res?: number, op?: string) => {
  const scope = simScope(input.eco, ALL_BOS);
  return input.rows.some(
    (row) => pred(row) && (res === undefined || row.effects.some((e) => e.kind === 'res' && e.res === res && e.op === op)) && techAtomicOk(row, scope),
  );
};

const CIV_NOTES: ReadonlyMap<string, CivNotes> = new Map([
  ['Poles', { mechanism: ({ eco, boId }) => polishNotes(eco, boId) }],
  ['Romans', { mechanism: ({ eco, boId }) => (findBo(boId) ? romanNotes(eco, findBo(boId)!) : []) }],
  ['Gurjaras', { mechanism: ({ eco, boId }) => gurjaraNotes(eco, boId) }],
  ['Mapuche', { mechanism: ({ eco, boId }) => mapucheNotes(eco, boId) }],
  ['Chinese', { mechanism: ({ eco }) => chineseNotes(eco) }],
  ['Jurchens', { mechanism: ({ eco, boId }) => jurchenNotes(eco, boId) }],
  ['Khmer', { prefix: ({ eco, boId }) => khmerNotes(khmerContext(eco), findBo(boId)) }],
  [
    'Slavs',
    {
      prefix: ({ eco, boId }) => {
        const ctx = slavicContext(eco);
        const bo = findBo(boId);
        return ctx.physical && !ctx.reasons.length && bo && slavicHasFarmAssignment(bo) ? [SLAVIC_FARM_NOTE] : [];
      },
    },
  ],
  ['Armenians', { prefix: ({ eco }) => (!armenianContext(eco).reasons.length ? [ARMENIAN_CART_NOTE, ARMENIAN_RESEARCH_NOTE] : []) }],
  [
    'Georgians',
    {
      prefix: ({ eco }) => {
        const ctx = georgianContext(eco);
        return !ctx.reasons.length ? [...(ctx.start ? [GEORGIAN_START_NOTE] : []), GEORGIAN_CART_NOTE] : [];
      },
    },
  ],
  ['Shu', { mechanism: (i) => [...(hasScopedRes(i, rules.hasLumberFoodContext, rules.RES_LUMBER_FOOD, 'set') ? [rules.LUMBER_FOOD_NOTE] : []), rules.SHU_KNIGHT_TEMPLATE_NOTE] }],
  ['Malians', { mechanism: (i) => (hasScopedRes(i, rules.hasMalianGoldContext, rules.RES_GOLD_PRODUCTIVITY, 'add') ? [rules.MALIAN_GOLD_NOTE] : []) }],
  ['Varangians', { mechanism: (i) => (hasScopedRes(i, rules.hasVarangianGoldContext, rules.RES_WILD_FOOD_GOLD, 'set') ? [rules.VARANGIAN_GOLD_NOTE] : []) }],
  ['Tatars', { mechanism: (i) => (hasScopedRes(i, rules.hasTatarShepherdContext) ? [rules.TATAR_SHEPHERD_NOTE] : []) }],
  [
    'Mayans',
    {
      mechanism: (i) => [...(rules.hasUniqueMayanTree(i.eco) && hasScopedRes(i, rules.hasMayanTreeContext) ? [rules.MAYAN_RESOURCE_NOTE] : []), rules.MAYAN_CAVALRY_TEMPLATE_NOTE],
      skipHunt: true,
    },
  ],
  [
    'Sicilians',
    {
      mechanism: ({ eco, civ }) => {
        const scope = simScope(eco, ALL_BOS, civ);
        return [
          ...(rules.sicilianGroupOk(scope, 770) ? [rules.SICILIAN_CONSTRUCTION_NOTE] : []),
          ...(rules.sicilianGroupOk(scope, 772) ? [rules.SICILIAN_FARM_NOTE] : []),
        ];
      },
    },
  ],
  ['Wei', { mechanism: ({ eco, boId }) => (weiRewardFamily(eco.civEco.Wei) ? [WEI_SPAWN_NOTE, ...(boId === 'fast-castle-knights' ? [WEI_KNIGHT_TEMPLATE_NOTE] : [])] : []) }],
  [
    'Bengalis',
    { mechanism: ({ eco, boId }) => (bengaliRewardFamily(eco.civEco.Bengalis) ? [BENGALI_SPAWN_NOTE, ...(boId === 'fast-castle-knights' ? [BENGALI_KNIGHT_TEMPLATE_NOTE] : [])] : []) },
  ],
]);

export const CIV_NOTES_KEYS = Object.freeze([...CIV_NOTES.keys()]);

/** 页面「按某文明计」下方的附注：已计入但有未核实部分、或明确不计入的加成。 */
export function civSimNotes(eco: EcoData, civ: string, boId?: string): string[] {
  const rows = (eco.civEco[civ] ?? []).filter((row) => row.source !== 'team');
  const input: NotesInput = { eco, civ, boId, rows };
  const notes = CIV_NOTES.get(civ);
  const out = notes?.prefix?.(input) ?? [];
  if (rows.some((row) => row.tech === 453 && row.effects.some((effect) => effect.res === rules.RES_FORAGER_WOOD && effect.op === 'add')))
    out.push(rules.FORAGER_WOOD_NOTE);
  out.push(...(notes?.mechanism?.(input) ?? []));
  if (rows.some((row) => row.tech !== undefined && !!RES234_IRRELEVANT_TECH[row.tech])) out.push('马的食物未计入');
  if (!notes?.skipHunt && rows.some((row) => row.effects.some((effect) => effect.kind === 'res' && effect.res === RES_HUNT_FOOD))) {
    const mods = baseMods();
    for (const row of rows) if (row.age === 1) applyEffects(mods, row.effects.filter((effect) => effect.kind === 'res' && effect.res === RES_HUNT_FOOD));
    out.push(`猎物食物 ×${Math.round(mods.huntFoodMul * 100) / 100}；对其他采集的作用未核实`);
  }
  return out;
}

/** 分享卡投影：复用 civSimNotes，但保留现有 BO 条件（Shu/Mayan 模板只在其原 BO 出现）。 */
export function shareCardNotes(eco: EcoData, civ: string, boId?: string): string[] {
  return civSimNotes(eco, civ, boId)
    .map((note) => (note === WEI_SPAWN_NOTE ? WEI_SHARE_TEXT : note === BENGALI_SPAWN_NOTE ? BENGALI_SHARE_TEXT : note))
    .filter((note) => (note === rules.SHU_KNIGHT_TEMPLATE_NOTE ? boId === 'fast-castle-knights' : note === rules.MAYAN_CAVALRY_TEMPLATE_NOTE ? boId === 'scouts-18' || boId === 'fast-castle-knights' : true));
}
