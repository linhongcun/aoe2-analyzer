/** 零依赖生产与费用子模式标题与入口常量（供 PageMeta / CommandPalette / bonusUsage / productionMode 共享，issue 2624）。 */
export const PRODUCTION_MODE_LABELS = {
  legacy: '持续生产',
  total: '训练总价',
  compare: '跨文明训练对照',
  army: '阵容新增费用',
} as const;

export const TRAIN_COMPARE_ENTRY = '/production?mode=train-compare&v=1&unit=38&age=3&n=10';
