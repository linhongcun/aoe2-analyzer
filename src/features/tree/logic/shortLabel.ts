/**
 * 科技树节点中文短名与同列同名消歧（issue 2617）。
 *
 * 严格保持 40×40 格内可读（12px 字号、每行最多 3 个汉字），不截断省略号、不缩字号。
 */

/** 26 个超长名称（>6 字）的固定紧凑显示值表。 */
export const COMPACT_TREE_NAMES: Readonly<Record<string, string>> = {
  精锐复合弓箭手: '精锐复合弓',
  精锐胡斯派战车: '精锐胡斯战车',
  精锐保加利亚骑兵: '精锐保加骑兵',
  精锐马上轻装兵: '精锐轻装兵',
  精锐瓦兰吉卫队: '精锐瓦兰吉',
  精锐靛蓝突袭者: '精锐靛蓝',
  精锐约姆斯维京: '精锐约姆斯',
  精锐乌鲁米剑士: '精锐乌鲁米',
  施里瓦姆沙骑手: '施里瓦骑手',
  精锐施里瓦姆沙骑手: '精锐施里瓦',
  精锐飞轮刃投掷手: '精锐飞轮刃',
  精锐答刺罕骑兵: '精锐答刺罕',
  精锐印加枪兵长: '精锐枪兵长',
  精锐热那亚弩手: '精锐热那亚弩',
  精锐马扎尔骠骑: '精锐马扎尔',
  精锐掷石绳骑兵: '精锐掷石绳',
  精锐奥布奇战锤兵: '精锐奥布奇',
  精锐卡拉维尔战舰: '精锐卡拉维尔',
  重装黑光铠骑兵: '重装黑光骑',
  第一次十字军东征: '首次东征',
  精锐萨金特卫兵: '精锐萨金特',
  精锐西班牙征服者: '精锐征服者',
  伊比拉贝玛战士: '伊比拉战士',
  精锐伊比拉贝玛战士: '精锐伊比拉',
  精锐黑檀木步弓手: '精锐黑檀弓',
  精锐火焰弓箭手: '精锐火焰弓',
};

/** 5 字名称按词界拆成 3+2 的显式集合；其余 5 字名称默认按 2+3 拆分。 */
const FIVE_CHAR_THREE_TWO = new Set([
  '间谍/叛徒',
  '帕提亚战术',
  '凯尔特狂暴',
  '北方人之怒',
  '大草原畜牧',
  '大车阵战术',
  '安第斯弹弓',
  '弗拉芒民兵',
  '弗拉芒革命',
  '德罗蒙战舰',
  '意大利佣兵',
  '约姆斯维京',
  '文德尔传承',
  '斡鲁朵骑兵',
  '穆斯林诊所',
  '胡斯派战车',
  '萨金特卫兵',
  '西帕希骑兵',
  '乌鲁米剑士',
  '瓦兰吉卫队',
  '答刺罕骑兵',
  '掷石绳骑兵',
  '热那亚弩手',
  '马扎尔骠骑',
  '黑光铠骑兵',
  '黑檀木步弓',
]);

export interface TreeCellLabel {
  readonly compact: string;
  readonly lines: readonly string[];
  readonly text: string;
  readonly duplicateHint: string | null;
}

/** 将单个科技树节点名称规整为 1–2 行短名数组。 */
export function wrapTreeShortName(rawName: string): { compact: string; lines: string[] } {
  const compact = COMPACT_TREE_NAMES[rawName] ?? rawName;
  const chars = Array.from(compact);
  const len = chars.length;
  if (len <= 3) return { compact, lines: [compact] };
  if (len === 4) return { compact, lines: [chars.slice(0, 2).join(''), chars.slice(2).join('')] };
  if (len === 5) {
    const splitAt = FIVE_CHAR_THREE_TWO.has(compact) ? 3 : 2;
    return { compact, lines: [chars.slice(0, splitAt).join(''), chars.slice(splitAt).join('')] };
  }
  if (len === 6) return { compact, lines: [chars.slice(0, 3).join(''), chars.slice(3).join('')] };
  // 兜底：若未来数据出现未登记超长名，按对半拆两行，不截断、不加省略号。
  const mid = Math.ceil(len / 2);
  return { compact, lines: [chars.slice(0, mid).join(''), chars.slice(mid).join('')] };
}

export interface TreeCellLabelInput {
  readonly triggerKey: string;
  readonly bid: number;
  readonly row: number;
  readonly col: number;
  readonly zh: string;
}

/**
 * 为当前文明整棵树的格子生成短名，并对同一建筑列内的重名按行列顺序追加序号与辅助说明。
 * 例如库曼城堡两个「精锐钦察」依次显示「精锐 / 钦察 1」「精锐 / 钦察 2」，辅助说明为「同名第 1 项」「同名第 2 项」。
 */
export function buildTreeCellLabels(cells: readonly TreeCellLabelInput[]): Map<string, TreeCellLabel> {
  const byColAndName = new Map<string, { cell: TreeCellLabelInput; compact: string; lines: string[] }[]>();
  const baseResults = cells.map((cell) => {
    const wrapped = wrapTreeShortName(cell.zh);
    const groupKey = `${cell.bid}\0${wrapped.compact}`;
    let list = byColAndName.get(groupKey);
    if (!list) {
      list = [];
      byColAndName.set(groupKey, list);
    }
    const entry = { cell, compact: wrapped.compact, lines: wrapped.lines };
    list.push(entry);
    return entry;
  });

  const out = new Map<string, TreeCellLabel>();
  const rankByKey = new Map<string, number>();

  for (const group of byColAndName.values()) {
    if (group.length <= 1) continue;
    const sorted = [...group].sort(
      (a, b) => a.cell.row - b.cell.row || a.cell.col - b.cell.col || a.cell.triggerKey.localeCompare(b.cell.triggerKey),
    );
    sorted.forEach((entry, idx) => {
      rankByKey.set(entry.cell.triggerKey, idx + 1);
    });
  }

  for (const entry of baseResults) {
    const rank = rankByKey.get(entry.cell.triggerKey);
    if (rank == null) {
      out.set(entry.cell.triggerKey, {
        compact: entry.compact,
        lines: entry.lines,
        text: entry.lines.join(''),
        duplicateHint: null,
      });
    } else {
      const nextLines = [...entry.lines];
      const lastIdx = nextLines.length - 1;
      nextLines[lastIdx] = `${nextLines[lastIdx]} ${rank}`;
      out.set(entry.cell.triggerKey, {
        compact: entry.compact,
        lines: nextLines,
        text: `${entry.compact} ${rank}`,
        duplicateHint: `同名第 ${rank} 项`,
      });
    }
  }

  return out;
}

/**
 * 生成科技树格子的无障碍名称：压缩短名以中文逗号并列（严禁用半角或全角括号，防 NFKD 归一化后被剥除），
 * 仅同列重名时直接使用带序号短名。
 */
export function treeCellAriaLabel(fullZh: string, label: TreeCellLabel): string {
  if (label.compact !== fullZh) return `${fullZh}，${label.text}`;
  if (label.duplicateHint !== null) return label.text;
  return fullZh;
}
