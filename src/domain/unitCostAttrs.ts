/**
 * 单位费用属性常量与纯谓词（Issue 1614：零外部依赖纯模块，避免仅判费用属性号时静态引入 CORE）。
 */
export const UNIT_COST_RESOURCES = ['Food', 'Wood', 'Gold', 'Stone'] as const;
export type UnitCostResource = (typeof UNIT_COST_RESOURCES)[number];

export const COST_ATTR: Record<number, UnitCostResource | 'all'> = {
  100: 'all',
  103: 'Food',
  104: 'Wood',
  105: 'Gold',
  106: 'Stone',
};

export const isUnitCostAttribute = (attr: number | undefined) => attr !== undefined && COST_ATTR[attr] !== undefined;
