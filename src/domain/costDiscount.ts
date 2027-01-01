/**
 * #24 PK 等资源 · 文明训练费用加成（纯函数）。
 * 口径：
 *  1. 折扣档位跟随 PK 所选时代；未选时代时按单位最早可用时代取档，界面注明「按X时代价格」。
 *  2. 乘数只用 .dat 累计原始值（costDiscounts.tiers）。文本整数百分比只决定这一组算不算（costPolicy）。
 *  3. 对不上任何费用句子的组显示「折扣未计入」，该组不乘，不出估算值。
 * 取整与开局相同：priceFromRawFactor，再走到 roundHalfPrice（issue 129）。恰好落在半数的直接显示半数。
 */
import { civByEn } from '../data';
import { ECO as eco } from '../data/eco';
import { matchCostGroup, priceFromRawFactor } from './costPolicy';
import { DAT, type DatCostDiscount } from './datEffects';
import { own } from './effects';
import type { Cost } from './types';
import { roundHalfPrice } from './roundHalfPrice';

export interface CostBonusLine {
  idx: number | null;
  /** 加成原文（civs.json） */
  text: string;
  /** 原文去掉末尾百分比，用作「已计入：{文明} {label} −p%」 */
  label: string;
  techs: number[];
}
export interface AppliedLine extends CostBonusLine {
  /** 当前时代该档的减免百分比（由 .dat 累计乘数算出） */
  pct: number;
  /** 只减部分资源时列出（如葡萄牙只减黄金） */
  res: string[] | null;
}
export type VisibleDiscount = { line: AppliedLine; tier: number; resources: string[] };
export type DiscountProbe = {
  onVisible: (discount: VisibleDiscount) => void;
  onOmit?: (key: string) => void;
};
export interface CostDiscount {
  civ: string;
  /** 取价时代 */
  age: number;
  base: Cost;
  /** 计算与显示共用的价格（就近 0.5） */
  cost: Cost;
  exact: Cost;
  applied: AppliedLine[];
  /** 「折扣未计入」：数据读不出或与文本对不上，按原价 */
  unsupported: CostBonusLine[];
  /** 已废弃（issue 129 起恒为空）：原「折后价恰好落在 .5 记未计入」。保留字段以免牵动界面代码 */
  half: (CostBonusLine & { res: string[] })[];
  /** 改科技费用/研究时间、不影响单位费用的加成 */
  noCost: CostBonusLine[];
}

const stripPct = (s: string) => s.replace(/\s*[-−]\s*[\d/]+%\s*(黄金|金)?\s*$/, '').trim();
function lineOf(civEn: string, d: { idx: number | null; techs: number[] }): CostBonusLine {
  const text = d.idx !== null && d.idx >= 0 ? (civByEn(civEn)?.bon[d.idx] ?? '') : '';
  return { idx: d.idx, text, label: stripPct(text) || text, techs: d.techs };
}
export { roundHalfPrice };
const ALL = ['Food', 'Wood', 'Gold', 'Stone'];

/** 取价时代：选了时代用所选（不低于单位最早时代），没选用单位最早可用时代 */
export const priceAge = (unitAge: number, selected: number | null) => Math.max(unitAge, selected ?? unitAge);

export function discountedCost(
  u: { id: number; cost: Cost; datClass?: number },
  civEn: string,
  age: number,
  opts: {
    techIds?: ReadonlySet<number>;
    table?: Record<string, DatCostDiscount[]>;
    discountProbe?: DiscountProbe;
    saxonsControlled?: number;
  } = {},
): CostDiscount {
  const table = opts.table ?? DAT.costDiscounts ?? {};
  const base = { ...u.cost };
  const factor: Record<string, number> = {};
  Object.keys(base).forEach((r) => (factor[r] = 1));
  const applied: AppliedLine[] = [],
    unsupported: CostBonusLine[] = [],
    half: (CostBonusLine & { res: string[] })[] = [];
  const records = opts.discountProbe ? ([] as VisibleDiscount[]) : undefined;
  (own(table, civEn) ?? []).forEach((d) => {
    d.groups.forEach((g) => {
      if (!g.units.includes(u.id)) return;
      const tier = g.tiers[String(age)];
      if (tier === undefined) return;
      const touched = g.res.filter((r) => base[r]);
      if (!touched.length) return;
      const match = matchCostGroup(civEn, d, g, age, tier);
      if (!match) {
        unsupported.push(lineOf(civEn, d));
        return;
      }
      touched.forEach((r) => (factor[r] = (factor[r] ?? 1) * tier));
      const res = [...new Set(touched)];
      const line = { ...lineOf(civEn, { idx: match.idx, techs: d.techs }), pct: match.pct, res: ALL.every((r) => res.includes(r)) ? null : res };
      applied.push(line);
      records?.push({ line, tier, resources: res });
    });
  });
  // 撒克逊 Tech 1469：已控 0-4 座城镇中心/城堡，徒步士兵线性折价（issue 2636，缺省 0 零副作用）
  const sf = eco.civSupply?.saxonsFootDiscount;
  const rawStc = opts.saxonsControlled ?? 0;
  const stcStacks = Number.isFinite(rawStc) ? Math.min(sf?.maxStacks ?? 4, Math.max(0, Math.floor(rawStc))) : 0;
  if (sf && civEn === sf.civ && age >= sf.age && stcStacks > 0) {
    const unitClass = u.datClass ?? eco.units[u.id]?.class;
    if (unitClass !== undefined && sf.targetClasses.includes(unitClass)) {
      const touched = ALL.filter((r) => base[r]);
      if (touched.length > 0) {
        const tier = 1 - sf.stepDiscount * stcStacks;
        const pct = Math.round(sf.stepDiscount * stcStacks * 100);
        touched.forEach((r) => (factor[r] = (factor[r] ?? 1) * tier));
        const text = `已控 ${stcStacks} 座城镇中心/城堡，徒步士兵 -${pct}%`;
        const line: AppliedLine = { idx: null, text, label: text, techs: [sf.tech], pct, res: null };
        applied.push(line);
        records?.push({ line, tier, resources: touched });
      }
    }
  }
  const exact: Cost = {},
    cost: Cost = {};
  Object.keys(base).forEach((r) => {
    exact[r] = base[r]! * (factor[r] ?? 1);
    cost[r] = priceFromRawFactor(base[r]!, factor[r] ?? 1);
  });
  if (records?.length && opts.discountProbe) {
    const keys = new Set(records.map(({ line }) => line.idx));
    for (const idx of keys) {
      opts.discountProbe.onOmit?.(`civ:${civEn}:bonus:${idx}`);
      const without: Record<string, number> = {};
      for (const record of records) {
        if (record.line.idx === idx) continue;
        for (const r of record.resources) without[r] = (without[r] ?? 1) * record.tier;
      }
      const changed = new Set(ALL.filter((r) => base[r] && cost[r] !== priceFromRawFactor(base[r]!, without[r] ?? 1)));
      for (const record of records) {
        if (record.line.idx === idx && record.resources.some((r) => changed.has(r))) opts.discountProbe.onVisible(record);
      }
    }
  }
  const noCost: CostBonusLine[] = [];
  if (opts.techIds) {
    const byIdx = new Map<number, number[]>();
    (own(DAT.civs, civEn)?.bonus ?? []).forEach((e) =>
      e.eco.forEach((x) => {
        if (x.tid !== undefined && opts.techIds!.has(x.tid) && e.idx !== null && e.idx >= 0) byIdx.set(e.idx, [...(byIdx.get(e.idx) ?? []), x.tid]);
      }),
    );
    byIdx.forEach((tids, idx) => noCost.push(lineOf(civEn, { idx, techs: [...new Set(tids)] })));
  }
  return { civ: civEn, age, base, cost, exact, applied, unsupported, half, noCost };
}
