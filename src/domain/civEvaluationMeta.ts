/**
 * Issue 1564: Lightweight zero-JSON evaluation copy & label helpers shared between
 * the offline evaluation engine (civEvaluation.ts) and the #/compare UI without pulling
 * trees/effects/eco/market/garrison into the #/compare cold JS bundle.
 */
import { DEFAULT_LAND_SLICE, type CivEvalSlice, type CivEvaluationRubric, type EvalAge, type GoldState } from './civEvaluationTypes';

export const EVAL_AGE_ZH: Readonly<Record<EvalAge, string>> = Object.freeze({
  2: '封建时代',
  3: '城堡时代',
  4: '帝王时代',
});

export const EVAL_AGE_SHORT_ZH: Readonly<Record<EvalAge, string>> = Object.freeze({
  2: '封建',
  3: '城堡',
  4: '帝王',
});

export const EVAL_GOLD_ZH: Readonly<Record<GoldState, string>> = Object.freeze({
  full: '黄金充足',
  none: '后期缺金（无贸易线）',
});

export const EVAL_GOLD_SHORT_ZH: Readonly<Record<GoldState, string>> = Object.freeze({
  full: '黄金充足',
  none: '后期缺金',
});

/** Single-source dynamic summary text matching Issue 1564 UX verbatim copy. */
export function buildSliceSummary(patch: string, age: EvalAge, goldState: GoldState): string {
  if (goldState === 'none') {
    return `当前切片：${EVAL_AGE_ZH[age]} · 后期缺金（无贸易线）。按对应时代科技已成形后的持续训练零黄金单位计算（不含一次性研发黄金前置）；无零金单位轴标为「无免金单位」，非贸易持续金流在经济明细单独提示、不折算入指数。`;
  }
  if (age === 2) {
    return `当前切片：封建时代 · 黄金充足。基于 DE ${patch} 游戏数据按封建时代可用单位、科技与文明提前解锁派生（0–10 模型指数，不是胜率或精确战力）；封建未开放系统显式标为「未解锁」。`;
  }
  if (age === 3) {
    return `当前切片：城堡时代 · 黄金充足。基于 DE ${patch} 游戏数据按城堡时代可用单位、科技与城堡独特科技派生（0–10 模型指数，不是胜率或精确战力）；帝王专属兵种与科技尚未计入。`;
  }
  return `当前切片：帝王时代 · 黄金充足。基于 DE ${patch} 游戏数据自动派生，0–10 模型指数不是胜率或精确战力；可随时切换封建/城堡/帝王时代与后期缺金（无贸易线）对照。`;
}

export function buildLandRubric(version: string, date: string, slice: CivEvalSlice = DEFAULT_LAND_SLICE): CivEvaluationRubric {
  return {
    version,
    date,
    summary: buildSliceSummary(version, slice.age, slice.goldState),
    cards: [
      {
        title: '1. 数据来源与非胜率声明',
        body: `基于本站当前 DE ${version} 游戏数据确定性派生，输出 0–10 一位小数模型指数，仅反映对应时代与黄金条件下的面板与体系完整度，不代表对局胜率或精确战力。`,
      },
      {
        title: '2. 陆海解耦与 3 档时代门控',
        body: '本区聚焦陆战 7 维并支持封建、城堡、帝王三档主流交战时代切换（不含黑暗时代），严格按时代解锁单位、升级、文明提前解锁与独特科技；海战另见独立海战视图。',
      },
      {
        title: '3. 军事聚合与后期缺金口径',
        body: '候选池排除零造价限量召唤兵种（如库曼雇佣兵）、非战斗单位与跨建筑重复变体。后期缺金（无贸易线）严格按科技已成形后持续训练零黄金单位计算，并显式列出波斯步弓手、科维尼安军队、强征兵役与胡斯革新 4 项免金转换科技的一次性研发黄金前置（波希米亚修道院 11 项科技改费受研究顺序影响，不作静态扣金）。',
      },
      {
        title: '4. 空轴标注与非贸易金流边界',
        body: '固定陆战 7 轴拓扑不变：空轴在雷达几何归 0，表格显式标为「未解锁」或「无免金单位」（双方同空不加高亮）。市场税率、圣物产金、战斗产金及大商站、葡萄园、纸币、采石换金等被动/采集金流均在经济明细单独提示，不折算入能力指数。',
      },
    ],
  };
}
