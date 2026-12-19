/** 经济/费用类文明加成与团队加成在站内各工具的计入情况（只读各工具自身判定）。 */
import { ARMY_COST_USAGE, type EcoOnlyUnitId } from '../data/armyCostUsage';
import { buildOrders } from '../data/buildOrders';
import { CONSTRUCTION_DATA as construction } from '../data/construction';
import { CORE } from '../data/core';
import { ECO as eco } from '../data/eco';
import { RELIC_INCOME_RAW as relicRaw } from '../data/relicIncome';
import { ARMENIAN_RESEARCH_IDS, ARMENIAN_RESEARCH_NOTE, armenianContext } from './armenianEconomy';
import { BENGALI_SPAWN_NOTE } from './bengaliEconomy';
import { CIV_MECHANISM_KEYS, classifyCivEffect, simScope, simSupport as currentSimSupport, techAtomicOk } from './buildSim';
import { CHINESE_OPENING_NOTE, chineseContext } from './chineseEconomy';
import type { CivBonusEnt } from './civBonus';
import { bonusDiscountCounted } from './costPolicy';
import { DAT } from './datEffects';
import { georgianContext } from './georgianEconomy';
import { GURJARA_BUSH_NOTE, GURJARA_GARRISON_NOTE, gurjaraContext } from './gurjaraEconomy';
import { JURCHEN_DECAY_NOTE, JURCHEN_RESEARCH_NOTE, jurchenContext } from './jurchenEconomy';
import { KHMER_FARM_NOTE, KHMER_PREREQUISITE_NOTE, khmerContext } from './khmerEconomy';
import { MAPUCHE_TRAIN_NOTE, mapucheContext } from './mapucheEconomy';
import { BONUS_USAGE_EXCLUDED } from './mechanismExclusions';
import { POLISH_FARM_NOTE, POLISH_OPENING_NOTE, POLISH_STONE_NOTE, polishContext } from './polishEconomy';
import { PRODUCTION_MODE_LABELS } from './productionMode';
import { gatherBonusIdx, gatherModel, touchesGather } from './realCost';
import { ROMAN_WORK_NOTE, romanContext } from './romanEconomy';
import { simSupport } from './simSupport';
import { SLAVIC_FARM_NOTE, slavicContext } from './slavicEconomy';
import { WEI_SPAWN_NOTE } from './weiEconomy';

/** 从机制注册表派生；排除项集中在 mechanismExclusions.ts。 */
export const BONUS_USAGE_CIVS = Object.freeze(CIV_MECHANISM_KEYS.filter((civ) => !Object.hasOwn(BONUS_USAGE_EXCLUDED, civ)));
type Cmd = { C: number; A: number; B: number };
const relicMods = Object.values((relicRaw as { modifiers: Record<string, { civ: string; scope: string }> }).modifiers);

export type UsageTool = 'sim' | 'gather' | 'cost' | 'armyCost' | 'construction' | 'relic' | 'repair';
export type BonusLevel = 'all' | 'part' | 'none';
export interface BonusUsageLine {
  tool: UsageTool;
  name: string;
  on: boolean | null;
  note: string;
  href?: string;
}

export const USAGE_TOOL_ZH: Record<UsageTool, string> = {
  sim: '沙盘（开局模拟）',
  gather: '采集模型',
  cost: '训练费用',
  armyCost: PRODUCTION_MODE_LABELS.army,
  construction: '多人施工',
  relic: '圣物收益',
  repair: '修理',
};
export const LEVEL_ZH: Record<BonusLevel, string> = { all: '已计入', part: '部分计入', none: '仅文本' };
const ECO_UNIT_ZH: Readonly<Record<EcoOnlyUnitId, string>> = { 83: '村民', 128: '贸易车', 17: '贸易船' };

const ARMY_COST_HALF_NOTES: Readonly<Record<string, string>> = {
  'Koreans-2': '已计入：射手护甲 3 项按免费计算；警戒箭塔、大型箭塔、炮塔是建筑科技，不在阵容新增费用内',
  'Burmese-3': '已计入：修道院科技按折后价计算；草药不在阵容新增费用内',
  'Italians-2': '已计入：与阵容相关的码头、大学科技按折后价计算；建筑、防御、渔船经济科技和燃烧弹不在阵容新增费用内',
  'Jurchens-3': '已计入：攻城升级木材 -75%；防御工事升级和研究速度 +100% 不在阵容新增费用内',
  'Turks-2': '已计入：化学免费，精锐炮舰升级 -50%；炮塔是建筑科技，不在阵容新增费用内',
  'Burgundians-0':
    '已计入：阵容含村民时计入独轮推车、手推车食物 -40%，含贸易车或贸易船时计入篷车食物 -40%（空阵容保留对应研究时同样折价）；其余经济科技和提前一个时代不在阵容新增费用内',
  'Vietnamese-1': '已计入（阵容含村民，或空阵容保留该研究时）：独轮推车、手推车免木材；其余经济科技和研究速度 +100% 不在阵容新增费用内',
  'Muisca-4': '已计入（阵容含贸易车或贸易船，或空阵容保留该研究时）：篷车免费；行会不在阵容新增费用内',
  'Chinese-1': '已计入：研究费用按方案所选时代 -5/10/15%（封建/城堡/帝王）；升时代科技不在阵容新增费用内',
};

const TREE_SIM: Record<string, { en: string; on: boolean | null; note: string }> = {
  'Aztecs-1': { en: 'Villagers carry +3', on: true, note: '已计入' },
  'Aztecs-2': { en: 'Military Units train +15% faster', on: true, note: '已计入' },
  'Bohemians-0': { en: 'Mining Camp technologies free', on: true, note: '已计入' },
  'Bulgarians-1': {
    en: 'Blacksmith and Siege Workshop technologies cost -50% food',
    on: false,
    note: '未计入：铁匠铺与攻城武器厂科技折扣，现有开局方案不研究这些科技',
  },
  'Burgundians-0': { en: 'Economic upgrades available one age earlier and cost -40% food', on: true, note: '已计入' },
  'Burgundians-1': { en: 'Stable technologies cost -50%', on: false, note: '未计入：马厩科技费用折扣，现有开局方案不研究马厩科技' },
  'Byzantines-2': { en: 'Town Watch, Town Patrol free', on: false, note: '未计入：城镇瞭望 / 城镇巡逻是视野科技，开局方案不研究也不受益' },
  'Byzantines-3': { en: 'Advancing to Imperial Age costs -33%', on: false, note: '未计入：现有开局方案只到封建或城堡时代，不升级帝王时代' },
  'Dravidians-3': { en: 'Barracks technologies cost -50%', on: false, note: '未计入：兵营科技费用折扣，现有开局方案不研究兵营科技' },
  'Franks-1': { en: 'Mill technologies free', on: true, note: '已计入' },
  'Italians-0': { en: 'Advancing to the next Age costs -15%', on: true, note: '已计入' },
  'Italians-2': { en: 'Dock and University technologies cost -25%', on: false, note: '未计入：码头与大学科技费用折扣，现有开局方案不研究这些科技' },
  'Italians-4': { en: 'Fishing Ships cost -15%', on: true, note: '已计入' },
  'Koreans-0': { en: 'Stone miners work +20% faster', on: false, note: '未计入：现有开局方案不采石' },
  'Magyars-2': { en: 'Melee attack upgrades free', on: false, note: '未计入：近战攻击升级是战斗科技，不影响开局时间与库存' },
  'Malay-1': { en: 'Infantry armor upgrades free', on: false, note: '未计入：步兵护甲升级是战斗科技，不影响开局时间与库存' },
  'Slavs-1': { en: 'Arson, Gambesons free', on: false, note: '未计入：纵火、软甲是战斗科技，当前开局不研究，也不影响时间与库存' },
  'Poles-3': { en: 'Bloodlines and Scout Cavalry-line upgrades cost -50% food', on: false, note: '未计入：当前开局方案不研究血统或斥候骑兵系升级' },
  'Spanish-0': { en: 'Builders work +30% faster', on: false, note: '未计入：开局模拟暂未套用建筑工施工提速，新造建筑工期仍按通用速度计算' },
  'Spanish-2': { en: 'Blacksmith upgrades cost no gold', on: false, note: '未计入：铁匠铺科技免黄金，现有开局方案不研究需花费黄金的铁匠铺科技' },
  'Teutons-4': { en: 'Murder Holes, Herbal Medicine free', on: false, note: '未计入：近射孔 / 草药不影响开局方案的资源与时间' },
  'Turks-2': { en: 'Chemistry free; Gunpowder technologies costs -50%', on: false, note: '未计入：化学与火药科技费用，现有开局方案不涉及' },
  'Vietnamese-1': { en: 'Economic upgrades cost no wood and research +100% faster', on: true, note: '已计入' },
  'Vietnamese-3': { en: 'Conscription free', on: false, note: '未计入：征招是军事单位训练加速，现有开局方案不研究征招' },
  'Vikings-0': { en: 'Wheelbarrow, Hand Cart free', on: true, note: '已计入' },
};

const UNSUPPORTED_SIM_NOTE = '暂不支持该文明，整页按通用文明计算，本条未计入';
const formatEcoUnits = (units: readonly EcoOnlyUnitId[]): string => {
  const names = units.map((id) => ECO_UNIT_ZH[id]);
  return names.length <= 1 ? (names[0] ?? '') : `${names.slice(0, -1).join('、')}或${names[names.length - 1]!}`;
};

function armyCostLine(b: CivBonusEnt): BonusUsageLine | null {
  if (b.team) return null;
  const entry = ARMY_COST_USAGE.bonuses[b.id];
  if (!entry) return null;
  const prefix = entry.ecoOnlyUnits.length ? `已计入（阵容含${formatEcoUnits(entry.ecoOnlyUnits)}，或空阵容保留该研究时）：` : '已计入：';
  return {
    tool: 'armyCost',
    name: USAGE_TOOL_ZH.armyCost,
    on: true,
    note: ARMY_COST_HALF_NOTES[b.id] ?? `${prefix}${entry.tids.length} 项研究按${entry.allFree ? '免费' : '折后价'}计算`,
    href: `/production?mode=army-cost&civ=${encodeURIComponent(b.civ)}`,
  };
}

let scopeCache: ReturnType<typeof simScope> | null = null;
const scope = () => (scopeCache ??= simScope(eco, buildOrders));
let commonCache: Set<number> | null = null;
const commonRules = () => {
  if (commonCache) return commonCache;
  const all = Object.values(construction.civs).map((c) => new Set(c.automatic.map((r) => r.id)));
  return (commonCache = new Set([...all[0]!].filter((id) => all.every((s) => s.has(id)))));
};

const gatherCache = new Map<string, ReturnType<typeof gatherModel>['applied']>();
const gatherLines = (b: CivBonusEnt) => {
  let a = gatherCache.get(b.civ);
  if (!a) gatherCache.set(b.civ, (a = gatherModel(4, b.civ).applied));
  return typeof b.idx === 'number' && gatherBonusIdx(b.civ).includes(b.idx) ? a.filter((l) => l.source === b.zh) : [];
};

export function bonusTechs(b: CivBonusEnt): { techs: number[]; treeOnly: boolean } {
  if (b.id === 'Armenians-1') return { techs: [...ARMENIAN_RESEARCH_IDS], treeOnly: false };
  const dat = b.dat.map((d) => d.tech).filter((t) => t > 0);
  const g = gatherLines(b);
  const techs = [...new Set([...dat, ...g.flatMap((l) => l.techs)])];
  const hasTreeEcoOrBt = b.dat.some((d) => d.tech < 0 && (d.eco.length > 0 || d.rules.some((r) => r.fx.some((f) => f.s === 'bt'))));
  return { techs, treeOnly: techs.length === 0 && (hasTreeEcoOrBt || g.length > 0) };
}

const mkSim = (on: boolean | null, note: string): BonusUsageLine => ({ tool: 'sim', name: USAGE_TOOL_ZH.sim, on, note });
const srcIncomplete = (zh: string) => `${zh}来源不完整，暂按通用文明计算，本条未计入`;

const SPECIAL_SIM_LINES: Readonly<Record<string, (b: CivBonusEnt) => BonusUsageLine>> = {
  'Poles-0': (b) => {
    const on = polishContext(eco).complete && currentSimSupport(eco, b.civ, buildOrders).supported;
    return mkSim(on, on ? `已计入大庄园实体；${POLISH_OPENING_NOTE}；${POLISH_FARM_NOTE}` : srcIncomplete('波兰'));
  },
  'Poles-2': () => mkSim(false, polishContext(eco).complete ? `未计入当前开局收益：${POLISH_STONE_NOTE}` : srcIncomplete('波兰')),
  'Romans-0': (b) => {
    const on = !!romanContext(eco).bonus && currentSimSupport(eco, b.civ, buildOrders).supported;
    return mkSim(on, on ? `已计入；${ROMAN_WORK_NOTE}` : srcIncomplete('罗马'));
  },
  'Gurjaras-0': () => mkSim(false, gurjaraContext(eco).complete ? `未计入：${GURJARA_BUSH_NOTE}` : srcIncomplete('瞿折罗')),
  'Gurjaras-1': () => mkSim(false, gurjaraContext(eco).complete ? `未计入：${GURJARA_GARRISON_NOTE}` : srcIncomplete('瞿折罗')),
  'Mapuche-1': () => mkSim(false, mapucheContext(eco).complete ? `未计入：${MAPUCHE_TRAIN_NOTE}` : srcIncomplete('马普切')),
  'Chinese-2': (b) => {
    const on = chineseContext(eco).complete && currentSimSupport(eco, b.civ, buildOrders).supported;
    return mkSim(on, on ? `已计入人口容量；${CHINESE_OPENING_NOTE}；视野未模拟` : srcIncomplete('中国'));
  },
  'Jurchens-0': () => mkSim(false, jurchenContext(eco).complete ? `未计入：${JURCHEN_DECAY_NOTE}` : srcIncomplete('女真')),
  'Jurchens-3': () => mkSim(false, jurchenContext(eco).complete ? `未计入：${JURCHEN_RESEARCH_NOTE}` : srcIncomplete('女真')),
  'Sicilians-1': () => mkSim(false, '未计入：农田升级额外储量、耗尽和续种未模拟，也未估算节省的木材'),
  'Khmer-1': (b) => {
    const on = currentSimSupport(eco, b.civ, buildOrders).supported && khmerContext(eco).bonus;
    return mkSim(on, on ? `已计入；${KHMER_FARM_NOTE}` : UNSUPPORTED_SIM_NOTE);
  },
  'Slavs-0': (b) => {
    const c = slavicContext(eco);
    const on = currentSimSupport(eco, b.civ, buildOrders).supported && !!c.physical && c.bonus;
    return mkSim(on, on ? `已计入；${SLAVIC_FARM_NOTE}` : UNSUPPORTED_SIM_NOTE);
  },
  'Georgians-0': (b) => {
    const on = currentSimSupport(eco, b.civ, buildOrders).supported && georgianContext(eco).start;
    return mkSim(on, on ? '已计入起始免费骡车与逐次付费骡车；已模拟伐木骡车贴林前移和本区短暂停工；未模拟跨区自动复用' : UNSUPPORTED_SIM_NOTE);
  },
  'Armenians-1': (b) => {
    const on = currentSimSupport(eco, b.civ, buildOrders).supported && !!armenianContext(eco).research?.length;
    return mkSim(on, on ? ARMENIAN_RESEARCH_NOTE : UNSUPPORTED_SIM_NOTE);
  },
};

const HANDLED_SIM_NOTES: Readonly<Record<string, string>> = {
  'Armenians-0': '已计入逐次付费骡车费用；已模拟伐木骡车贴林前移和本区短暂停工；未模拟跨区自动复用',
  'Wei-0': WEI_SPAWN_NOTE,
  'Bengalis-0': BENGALI_SPAWN_NOTE,
  'Sicilians-4': '已计入城镇中心、城堡和防御工事的实际施工工期',
};

function simLine(b: CivBonusEnt): BonusUsageLine | null {
  const special = SPECIAL_SIM_LINES[b.id];
  if (special) return special(b);
  const { techs, treeOnly } = bonusTechs(b);
  const currentScope = BONUS_USAGE_CIVS.includes(b.civ) ? simScope(eco, buildOrders, b.civ) : scope();
  const rows = (eco.civEco[b.civ] ?? []).filter((r) => {
    const t = (r as { tech?: number }).tech;
    return r.source !== 'team' && t !== undefined && techs.includes(t);
  });
  const kinds = rows.map((r) => ({ r, ks: r.effects.map((e) => classifyCivEffect(e, r as { source?: string; tech?: number }, currentScope).kind) }));
  const relevant = kinds.some(({ ks }) => ks.some((k) => k !== 'irrelevant'));
  if (!simSupport(b.civ)) return relevant || treeOnly ? mkSim(false, UNSUPPORTED_SIM_NOTE) : null;
  if (rows.some((r) => techAtomicOk(r, currentScope)) && kinds.some(({ r, ks }) => techAtomicOk(r, currentScope) && ks.includes('handled'))) {
    const note =
      HANDLED_SIM_NOTES[b.id] ?? (b.civ === 'Tatars' && b.idx === 0 && techs.includes(704) ? '已计入牧羊产量与工作率配对；羊总量和耗尽未模拟' : '已计入');
    return mkSim(true, note);
  }
  if (relevant) return mkSim(false, '本条效果待核实，未计入');
  if (treeOnly) return TREE_SIM[b.id] ? mkSim(TREE_SIM[b.id]!.on, TREE_SIM[b.id]!.note) : mkSim(null, '本条属于科技树汇总效果，未逐条核对是否计入');
  return null;
}

const DIRECT_USAGE_IDS = new Set(['Poles-0', 'Poles-2', 'Gurjaras-0', 'Gurjaras-1', 'Mapuche-1', 'Chinese-2', 'Sicilians-4']);

export function bonusUsage(b: CivBonusEnt): BonusUsageLine[] {
  if (b.id === 'Khmer-1')
    return [
      ...usageLines(b as CivBonusEnt & { idx: number }),
      { tool: 'gather', name: USAGE_TOOL_ZH.gather, on: false, note: '免回仓与农田供给未计入采集模型，仍按原通用采集速度计算' },
    ];
  if (b.id === 'Khmer-0') {
    const on = currentSimSupport(eco, b.civ, buildOrders).supported && khmerContext(eco).noPrerequisites;
    return [mkSim(on, on ? KHMER_PREREQUISITE_NOTE : UNSUPPORTED_SIM_NOTE)];
  }
  if (b.id === 'Bengalis-0' || b.id === 'Wei-0')
    return [
      ...usageLines(b as CivBonusEnt & { idx: number }),
      { tool: 'gather', name: USAGE_TOOL_ZH.gather, on: false, note: '赠送村民未计入采集模型；单个村民的采集速度不变' },
    ];
  if (DIRECT_USAGE_IDS.has(b.id)) return usageLines(b as CivBonusEnt & { idx: number });
  if (b.id === 'Mayans-1') {
    const tree = eco.civEco.Mayans?.find((row) => row.source === 'tree');
    const on = currentSimSupport(eco, b.civ, buildOrders).supported && !!tree && techAtomicOk(tree, scope());
    return [mkSim(on, on ? '已计入资源产量与工作率配对；储量和耗尽未模拟' : UNSUPPORTED_SIM_NOTE)];
  }
  if (b.team) return b.src === 'eco' ? teamUsageLines(b) : [];
  if (typeof b.idx !== 'number') return [];
  const nb = b as CivBonusEnt & { idx: number };
  if (b.src === 'text') {
    const lines = usageLines(nb);
    return lines.some((l) => l.on === true) ? lines : [];
  }
  if (b.src === 'eco' || b.src === 'dat') return usageLines(nb);
  const ac = armyCostLine(nb);
  return ac ? [ac] : [];
}

function usageLines(b: CivBonusEnt & { idx: number }): BonusUsageLine[] {
  const out: BonusUsageLine[] = [];
  const sim = simLine(b);
  if (sim) out.push(sim);
  const g = gatherLines(b);
  if (g.length) out.push({ tool: 'gather', name: USAGE_TOOL_ZH.gather, on: true, note: `采集速度已计入（${g.map((l) => l.label).join('、')}）` });
  const listed = (DAT.costDiscounts?.[b.civ] ?? []).some(
    (x) => x.idx === b.idx && x.groups.some((gr) => gr.units.some((id) => CORE.unitById[id] !== undefined)),
  );
  const counted = bonusDiscountCounted(b.civ, b.idx, CORE.units);
  if (listed || counted) {
    out.push(
      counted
        ? { tool: 'cost', name: USAGE_TOOL_ZH.cost, on: true, note: '生产与费用、单位 PK「等资源」与单位详情折后训练价按折后价计算' }
        : { tool: 'cost', name: USAGE_TOOL_ZH.cost, on: false, note: '.dat 累计乘数与说明的整数百分比对不上，显示「折扣未计入」，按原价' },
    );
  }
  const ac = armyCostLine(b);
  if (ac) out.push(ac);
  const techs = new Set(bonusTechs(b).techs);
  const cc = construction.civs[b.civ];
  const rules = (cc?.automatic ?? []).filter((r) => techs.has(r.id) && !commonRules().has(r.id));
  const builder = (c: Cmd) => c.A === 118 || (c.A === -1 && c.B === cc?.units[118]?.class);
  const treeBuilderRate =
    b.dat.some((d) => d.tech < 0 && d.rules.some((r) => r.b === 1 && r.fx.some((f) => f.s === 'bt'))) && (cc?.tree ?? []).some((c) => c.C === 13 && builder(c));
  if (rules.some((r) => r.commands.some((c) => c.C === 13 && builder(c))) || treeBuilderRate)
    out.push({ tool: 'construction', name: USAGE_TOOL_ZH.construction, on: true, note: '建造者工作速率已计入' });
  else if (rules.some((r) => r.commands.some((c) => c.C === 101)))
    out.push({ tool: 'construction', name: USAGE_TOOL_ZH.construction, on: true, note: '施工工期已计入' });
  if (/repair/i.test(b.en)) out.push({ tool: 'repair', name: USAGE_TOOL_ZH.repair, on: false, note: '没有工具计算修理，未计入' });
  return out;
}

function teamUsageLines(b: CivBonusEnt): BonusUsageLine[] {
  const out: BonusUsageLine[] = [mkSim(false, simSupport(b.civ) ? '开局模拟暂不计入团队加成' : '暂不支持该文明，整页按通用文明计算；开局模拟暂不计入团队加成')];
  if ((eco.civEco[b.civ] ?? []).filter((r) => r.source === 'team').some((r) => touchesGather(r.effects as Parameters<typeof touchesGather>[0]))) {
    out.push({ tool: 'gather', name: USAGE_TOOL_ZH.gather, on: false, note: '采集模型暂未计入团队加成' });
  }
  const cc = construction.civs[b.civ];
  if (cc && cc.team.length > 0) {
    const builder = (c: Cmd) => c.A === 118 || (c.A === -1 && c.B === cc.units[118]?.class);
    const used = cc.team.some((c) => c.C === 101 || (c.C === 13 && builder(c)));
    out.push({
      tool: 'construction',
      name: USAGE_TOOL_ZH.construction,
      on: used,
      note: used ? '本方常驻团队加成已计入' : '多人施工会套用本方常驻团队加成。本条只改变建筑的工作速率，不影响建造者速率和施工工期。',
    });
  }
  if (relicMods.some((m) => m.scope === 'team' && m.civ === b.civ))
    out.push({ tool: 'relic', name: USAGE_TOOL_ZH.relic, on: true, note: '已计入：本方选用该文明时自动生效', href: '/relic-income' });
  if (/repair/i.test(b.en)) out.push({ tool: 'repair', name: USAGE_TOOL_ZH.repair, on: false, note: '没有工具计算修理，未计入' });
  return out;
}

export const usageLevel = (lines: BonusUsageLine[]): BonusLevel =>
  !lines.some((l) => l.on === true) ? 'none' : lines.every((l) => l.on === true) ? 'all' : 'part';

export const bonusLevel = (b: CivBonusEnt): BonusLevel => (b.encoded ? 'all' : usageLevel(bonusUsage(b)));

export const showEcoSourceTag = (b: CivBonusEnt) => !((b.src === 'eco' || b.src === 'text') && !b.encoded && usageLevel(bonusUsage(b)) !== 'none');
