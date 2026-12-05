/**
 * Issue 1564 / Issue 1565: Lightweight zero-JSON evaluation copy & label helpers shared between
 * offline evaluation engines (civEvaluation.ts / civEvaluationNaval.ts) and the #/compare UI without
 * pulling trees/effects/eco/market/garrison/army_research into the #/compare cold JS bundle.
 */
import { DEFAULT_LAND_SLICE, type CivEvalSlice, type CivEvaluationRubric, type EvalAge, type EvalTheater, type GoldState } from './civEvaluationTypes';

export const EVAL_THEATER_ZH: Readonly<Record<EvalTheater, string>> = Object.freeze({
  land: '陆战能力',
  naval: '海战能力',
});

export const EVAL_THEATER_SHORT_ZH: Readonly<Record<EvalTheater, string>> = Object.freeze({
  land: '陆战',
  naval: '海战',
});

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

interface FormattedEvalDelta {
  kind: 'pos' | 'neg' | 'zero';
  text: string;
  ariaLabel: string;
}

/** Issue 1628: Canonical tri-state formatter for no-gold delta (guards -0.0 and uses U+2212 minus). */
export function formatEvalDelta(delta: number): FormattedEvalDelta {
  const rounded = Math.round(delta * 10) / 10;
  if (rounded > 0) {
    const text = `+${rounded.toFixed(1)}`;
    return { kind: 'pos', text, ariaLabel: `较同年代黄金充足态变化 ${text}` };
  }
  if (rounded < 0) {
    const text = `−${Math.abs(rounded).toFixed(1)}`;
    return { kind: 'neg', text, ariaLabel: `较同年代黄金充足态变化 ${text}` };
  }
  return { kind: 'zero', text: '0.0', ariaLabel: '较同年代黄金充足态持平 0.0' };
}

/** Single-source dynamic summary text for land slices matching Issue 1564 / Issue 1628 UX verbatim copy. */
export function buildSliceSummary(patch: string, age: EvalAge, goldState: GoldState): string {
  if (goldState === 'none') {
    return `当前切片：${EVAL_AGE_ZH[age]} · 后期缺金（无贸易线）。按对应时代科技已成形后的持续训练零黄金单位计算（不含一次性研发黄金前置），分值与变化反映无金生态下的相对强弱；无零金单位轴标为「无免金单位」，市场税率与非贸易持续金流按定性档位计入缺金经济分并在经济明细单列。`;
  }
  if (age === 2) {
    return `当前切片：封建时代 · 黄金充足。基于 DE ${patch} 游戏数据按封建时代可用单位、科技与文明提前解锁派生（0–10 模型指数，不是胜率或精确战力）；封建未开放系统显式标为「未解锁」。`;
  }
  if (age === 3) {
    return `当前切片：城堡时代 · 黄金充足。基于 DE ${patch} 游戏数据按城堡时代可用单位、科技与城堡独特科技派生（0–10 模型指数，不是胜率或精确战力）；帝王专属兵种与科技尚未计入。`;
  }
  return `当前切片：帝王时代 · 黄金充足。基于 DE ${patch} 游戏数据自动派生，0–10 模型指数不是胜率或精确战力；可随时切换封建/城堡/帝王时代与后期缺金（无贸易线）对照。`;
}

/** Single-source dynamic summary text for naval slices matching Issue 1565 UX verbatim copy. */
export function buildNavalSliceSummary(patch: string, age: EvalAge): string {
  if (age === 4) {
    return `当前视图：海战能力 · 帝王时代。陆海评估已解耦可一键切换，海战 6 维基于 DE ${patch} 游戏数据确定性派生（0–10 模型指数，不是胜率或精确战力）；独特与区域战船唯一归入对应舰种线、不重复计分。`;
  }
  return `当前视图：海战能力 · ${EVAL_AGE_ZH[age]}。陆海评估已解耦可一键切换，基于 DE ${patch} 游戏数据按${EVAL_AGE_ZH[age]}已解锁舰船与海战科技派生（0–10 模型指数，不是胜率或精确战力）；攻城舰船线显式标为「未解锁」。`;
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
        body: '本区聚焦陆战 7 维并支持封建、城堡、帝王三档主流交战时代切换（不含黑暗时代），严格按时代解锁单位、升级、文明提前解锁与独特科技；海战 6 维已在评估区顶部提供一键切换独立视图。',
      },
      {
        title: '3. 军事聚合与后期缺金口径',
        body: '候选池排除零造价限量召唤兵种（如库曼雇佣兵）、非战斗单位与跨建筑重复变体；陆战军事已由游戏数据驱动纳入溅射范围与常规多发弹丸估算（攻城轴同步计入反单位与拆建筑项；单发充能、直线穿透等仍列于未折算项），额外伤害减免按分轴、时代与兵种护甲类别的额外伤害暴露占比分级折算（战象与城帝重骑、攻城高于封建步/骑/步远程）。后期缺金（无贸易线）严格按科技已成形后持续训练零黄金单位计算，融合本轴无金生态与满金物理跨轴锚定，不再对已在面板折算的常规攻防缺科二次扣分（关键缺口仍如实列出）；表格与证据卡以 + / − / 0.0 标出较同年代黄金充足态的相对变化（具备免金转换科技、零金区域主力或强力免金垃圾兵加成的文明可呈正抬升；常规无加成的单线垃圾兵受满金上限守卫不产生虚假正抬升），并显式列出波斯步弓手、科维尼安军队、强征兵役与胡斯革新 4 项免金转换科技的一次性研发黄金前置（波希米亚修道院 11 项科技改费受研究顺序影响，不作静态扣金）。',
      },
      {
        title: '4. 空轴标注与非贸易金流边界',
        body: '陆战能力对照表固定保留全部 7 维，空轴显式标为「未解锁」或「无免金单位」（双方同空不加高亮）并可展开查看原因。黄金充足态雷达维持固定 7 轴（未解锁或无可用兵种轴在几何归 0）；后期缺金态雷达仅绘制双方至少一方有效的轴集合（常规 5 轴、含波希米亚僧侣 6 轴、双美洲 4 轴；若有效轴不足 3 维则回退固定 7 轴），并在图注列出暂隐的双方同空轴；单边无免金单位轴在空值侧以跨轴虚线与空心环标识，与实测 0.0 分明确区分。防御轴对城堡、箭塔、炮塔、城墙、城镇中心与特色防御建筑统一按主流攻城器额外伤害占比（80%）与稳态攻城火力基准（60 HP/游戏秒）折算建筑额外伤害减免与每游戏分钟生命回复，并在代表建筑摘要标出；攻速加快、爆炸半径与训练速度等仍留于未折算项。经济轴采集效率以同年代通用满科技采集模型为唯一基准，证据卡仅列活跃资源净正速率差；后期缺金独立重算并剥离采金、采石、纯黄金造价折扣、贸易建筑与一次性返金。市场税率、圣物产金、战斗产金及大商站、葡萄园、纸币、采石换金等金流按时代门控的透明定性档位计入缺金经济分，并在经济明细单列依据（不编造精确每分钟产金量；采石换金属依赖地图残存石矿的有限金流；西班牙研究科技产金为一次性上限，不按无限持续金流加分）。骡车设施、免费圣物与各类非贸易金流按单切片单点归口；大乘佛教按帝王已研前提与 200 人口满编估算人口空间收益。',
      },
    ],
  };
}

export function buildNavalRubric(version: string, date: string, age: EvalAge = 4): CivEvaluationRubric {
  return {
    version,
    date,
    summary: buildNavalSliceSummary(version, age),
    cards: [
      {
        title: '1. 数据来源与非胜率声明',
        body: `基于本站当前 DE ${version} 游戏数据确定性派生，输出 0–10 一位小数模型指数，仅反映对应时代各舰船线面板与水域体系完整度，不代表水图胜率或精确战力。`,
      },
      {
        title: '2. 陆海解耦与 6 维舰种拓扑',
        body: '陆战 7 维与海战 6 维在评估区顶部一键切换并按链接参数复现；海战按箭船/战舰线、喷火船线、趸船/大帆船线、爆破船线、攻城舰船线与水域经济与船坞防御固定 6 轴呈现，复用封建、城堡、帝王 3 档战斗时代（不含黑暗时代）。',
      },
      {
        title: '3. 独特战船唯一归属与同名区分',
        body: '维京长船与卡拉维尔战舰唯一归入箭船/战舰线，龙舟唯一归入喷火船线，龟甲船与达罗毗荼楼船唯一归入趸船/大帆船线，东亚攻城楼船与炮舰、大型投石战舰、德罗蒙战舰互斥覆盖全站 56 国攻城舰船线；所有独特与区域战船均不跨轴重复计分，无独特战船文明不产生空轴塌缩。',
      },
      {
        title: '4. 黄金供给边界与反失真机制',
        body: '全站 25 种战斗舰船均耗黄金，海战态置灰禁用后期缺金开关并自动忽略链接中的缺金筛选；缺爆破船线文明标为「无此舰种」，封建/城堡攻城舰船标为「未解锁」。普通码头目录伪攻击已过滤，仅马来巨港计入真实防御射击；玛雅渔船成对机制及虹吸管、燃烧弹等未折算特性均在明细单列。同型满额弹丸按单位 PK 的发数计分。维京长船系先折算单发护甲影响，再计每轮 ×4，趸船系按单发输出计每轮 ×3。独立副弹丸、散射、溅射和充能等附加效果仍在未折算项单列。',
      },
    ],
  };
}
