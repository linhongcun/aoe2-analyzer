/**
 * 阿拉伯 4 专题共享纯 civ-less 白板求值工具（issue 2682）。
 * 绕开空的 trees.t[''] 吞科技与跳过时代自动被动两处陷阱，严禁抓真实文明替代白板。
 */
import type { Core } from '../../../data';
import { TECH_EFFECTS } from '../../../domain/effects';
import { applyEffects, simulate, type SimContext } from '../../../domain/simulator';
import type { StrategyAge } from '../../../domain/strategyRoute';
import type { StatSet } from '../../../domain/types';

export function computeVanillaUnitStats(
  core: Core,
  simCtx: SimContext,
  unitId: number,
  age: StrategyAge,
  standardTechIds: readonly number[],
): StatSet {
  const u = core.unitById[unitId]!;
  // 1) civ='' 触发全部通用时代被动 (ageAutoGenericFx)，零文明加成
  const st = simulate(simCtx, u, '', age, new Set(), new Set());
  // 2) 直接按标准非独特科技 ID 叠加 TECH_EFFECTS（绕开空的 trees.t['']）
  for (const tid of standardTechIds) {
    const t = core.techById[tid];
    if (!t || t.type === 'UniqueTech') continue;
    const rules = TECH_EFFECTS[t.en];
    if (!rules) continue;
    for (const [pred, fx] of rules) {
      if (pred(u)) applyEffects(st, fx);
    }
  }
  // 3) 若叠加科技修改了 rofx（如扳指），补做与 simulate 末尾一致的 ROF 归一化；
  //    本函数仅面向移速/生命/攻防/射程与常规科技白板，不作为复杂条件射速的通用替代。
  if (st.rofx !== 1 && st.rofx > 0) {
    st.rof = st.rof / st.rofx;
    st.rofx = 1;
  }
  return st;
}
