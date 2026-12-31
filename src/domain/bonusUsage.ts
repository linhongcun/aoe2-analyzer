/** 经济/费用类文明加成与团队加成在站内各工具的计入情况（模拟/施工判定由构建期 bonusSimEval 派生注入，issue 2624）。 */
import { ARMY_COST_USAGE, type EcoOnlyUnitId } from '../data/armyCostUsage';
import { BONUS_SIM_SLICE } from '../data/bonusSimSlice';
import { CORE } from '../data/core';
import { ECO as eco } from '../data/eco';
import { EXTRA_ECO_TECHS, EXTRA_TOOL_ZH, extraUsageLines } from './bonusUsageCatalog';
import type { CivBonusEnt } from './civBonus';
import { bonusDiscountCounted } from './costPolicy';
import { DAT } from './datEffects';
import { PRODUCTION_MODE_LABELS } from './productionModeLabels';
import { gatherBonusIdx, gatherModel, touchesGather } from './realCost';

/** 从构建期切片派生；排除项集中在 mechanismExclusions.ts。 */
export const BONUS_USAGE_CIVS = Object.freeze([...BONUS_SIM_SLICE.bonusUsageCivs]);

export type UsageTool =
  | 'sim'
  | 'gather'
  | 'cost'
  | 'armyCost'
  | 'construction'
  | 'relic'
  | 'repair'
  | keyof typeof EXTRA_TOOL_ZH;
export type BonusLevel = 'all' | 'part' | 'none';
export interface BonusUsageLine {
  tool: UsageTool;
  name: string;
  on: boolean | null;
  note: string;
  href?: string;
  partial?: true;
}

export const USAGE_TOOL_ZH: Record<UsageTool, string> = {
  sim: '沙盘（开局模拟）',
  gather: '采集模型',
  cost: '训练费用',
  armyCost: PRODUCTION_MODE_LABELS.army,
  construction: '多人施工',
  relic: '持续生产与数据看板',
  repair: '修理',
  ...EXTRA_TOOL_ZH,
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

const gatherCache = new Map<string, ReturnType<typeof gatherModel>['applied']>();
const gatherLines = (b: CivBonusEnt) => {
  let a = gatherCache.get(b.civ);
  if (!a) gatherCache.set(b.civ, (a = gatherModel(4, b.civ, { farmTiles: 1 }).applied));
  return typeof b.idx === 'number' && gatherBonusIdx(b.civ).includes(b.idx) ? a.filter((l) => l.source === b.zh) : [];
};

export function bonusTechs(b: CivBonusEnt): { techs: number[]; treeOnly: boolean } {
  if (b.id === 'Armenians-1') return { techs: [...BONUS_SIM_SLICE.armenianResearchIds], treeOnly: false };
  const dat = b.dat.map((d) => d.tech).filter((t) => t > 0);
  const g = gatherLines(b);
  const extra = EXTRA_ECO_TECHS[b.id] ?? [];
  const techs = [...new Set([...dat, ...g.flatMap((l) => l.techs), ...extra])];
  const hasTreeEcoOrBt = b.dat.some((d) => d.tech < 0 && (d.eco.length > 0 || d.rules.some((r) => r.fx.some((f) => f.s === 'bt'))));
  return { techs, treeOnly: techs.length === 0 && (hasTreeEcoOrBt || g.length > 0) };
}

const mkSim = (on: boolean | null, note: string): BonusUsageLine => ({ tool: 'sim', name: USAGE_TOOL_ZH.sim, on, note });
const mkRepairLine = (id: string): BonusUsageLine => {
  if (id === 'Georgians-team') {
    return {
      tool: 'repair',
      name: USAGE_TOOL_ZH.repair,
      on: true,
      partial: true,
      href: '/building/109?civ=Georgians#repair-cost',
      note: '已计入：建筑修复费用说明已核实并展示本方 -25% 折扣（基础修复比例与工期暂未计算）',
    };
  }
  if (id === 'Saxons-team') {
    return {
      tool: 'repair',
      name: USAGE_TOOL_ZH.repair,
      on: false,
      note: '未计入计算：建筑修复费用说明已附注修理工速率 +25%（含建筑、船只与攻城器），修理工期与基础修复比例暂未计算',
    };
  }
  return {
    tool: 'repair',
    name: USAGE_TOOL_ZH.repair,
    on: false,
    note: '未计入计算：建筑修复费用说明仅收录格鲁吉亚折扣与撒克逊脚注，村民修理速率与工期暂未计算',
  };
};

const DIRECT_USAGE_IDS = new Set(['Poles-0', 'Poles-2', 'Gurjaras-0', 'Gurjaras-1', 'Mapuche-1', 'Chinese-2', 'Sicilians-4']);

function baseUsage(b: CivBonusEnt): BonusUsageLine[] {
  if (b.id === 'Khmer-1') return usageLines(b as CivBonusEnt & { idx: number });
  if (b.id === 'Khmer-0') return [mkSim(BONUS_SIM_SLICE.khmer0Line.on, BONUS_SIM_SLICE.khmer0Line.note)];
  if (b.id === 'Bengalis-0' || b.id === 'Wei-0')
    return [
      ...usageLines(b as CivBonusEnt & { idx: number }),
      { tool: 'gather', name: USAGE_TOOL_ZH.gather, on: false, note: '赠送村民未计入采集模型；单个村民的采集速度不变' },
    ];
  if (DIRECT_USAGE_IDS.has(b.id)) return usageLines(b as CivBonusEnt & { idx: number });
  if (b.id === 'Mayans-1') {
    const g = gatherLines(b);
    return [
      mkSim(BONUS_SIM_SLICE.mayans1Line.on, BONUS_SIM_SLICE.mayans1Line.note),
      ...(g.length ? [{ tool: 'gather' as const, name: USAGE_TOOL_ZH.gather, on: true, note: `采集速度已计入（${g.map((l) => l.label).join('、')}）` }] : []),
    ];
  }
  if (b.team) return b.src === 'eco' ? teamUsageLines(b) : b.src === 'text' && /repair/i.test(b.en) ? [mkRepairLine(b.id)] : [];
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

/** 汇总经济/模拟判定与附加工具覆盖目录（issue 2623：不在运行时导入 bonusSimEval/simSupport）。 */
export function bonusUsage(b: CivBonusEnt): BonusUsageLine[] {
  const extra = extraUsageLines(b);
  const base = baseUsage(b);
  if (!extra.length) return base;
  return [...base, ...extra];
}

function usageLines(b: CivBonusEnt & { idx: number }): BonusUsageLine[] {
  const out: BonusUsageLine[] = [];
  const sim = BONUS_SIM_SLICE.simLines[b.id];
  if (sim) out.push(mkSim(sim.on, sim.note));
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
  const cf = BONUS_SIM_SLICE.construction[b.id];
  if (cf?.builder) out.push({ tool: 'construction', name: USAGE_TOOL_ZH.construction, on: true, note: '建造者工作速率已计入' });
  else if (cf?.buildTime) out.push({ tool: 'construction', name: USAGE_TOOL_ZH.construction, on: true, note: '施工工期已计入' });
  if (/repair/i.test(b.en)) out.push(mkRepairLine(b.id));
  return out;
}

function teamUsageLines(b: CivBonusEnt): BonusUsageLine[] {
  const sim = BONUS_SIM_SLICE.simLines[b.id];
  const out: BonusUsageLine[] = [mkSim(sim?.on ?? false, sim?.note ?? '开局模拟暂不计入团队加成')];
  if ((eco.civEco[b.civ] ?? []).filter((r) => r.source === 'team').some((r) => touchesGather(r.effects as Parameters<typeof touchesGather>[0]))) {
    out.push({ tool: 'gather', name: USAGE_TOOL_ZH.gather, on: false, note: '采集模型暂未计入团队加成' });
  }
  const teamCf = BONUS_SIM_SLICE.construction[b.id]?.team;
  if (teamCf) {
    out.push({
      tool: 'construction',
      name: USAGE_TOOL_ZH.construction,
      on: teamCf === 'used',
      note: teamCf === 'used' ? '本方常驻团队加成已计入' : '多人施工会套用本方常驻团队加成。本条只改变建筑的工作速率，不影响建造者速率和施工工期。',
    });
  }
  if ((eco.civEco[b.civ] ?? []).some((r) => r.source === 'team' && r.effects.some((e) => e.res === 191 || e.res === 225)))
    out.push({ tool: 'relic', name: USAGE_TOOL_ZH.relic, on: true, note: '已计入：本方选用该文明时自动生效', href: '/dashboards/gold-and-cost' });
  if (/repair/i.test(b.en)) out.push(mkRepairLine(b.id));
  return out;
}

export const usageLevel = (lines: readonly BonusUsageLine[]): BonusLevel =>
  !lines.some((l) => l.on === true) ? 'none' : lines.every((l) => l.on === true && !l.partial) ? 'all' : 'part';

export const bonusLevel = (b: CivBonusEnt): BonusLevel => {
  const lines = bonusUsage(b);
  return b.encoded ? (lines.some((l) => l.on !== true) ? 'part' : 'all') : usageLevel(lines);
};

export const showEcoSourceTag = (b: CivBonusEnt) => !((b.src === 'eco' || b.src === 'text') && !b.encoded && usageLevel(bonusUsage(b)) !== 'none');
