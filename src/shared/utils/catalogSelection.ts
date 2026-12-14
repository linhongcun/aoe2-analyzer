/**
 * 百科目录公共选中、速览与跨宽切换规则（供文明及后续单位/建筑/科技/地图目录复用）。
 * 纯函数实现，不依赖 React 或具体实体类型，仅基于稳定 ID 维持状态。
 */
export const CATALOG_SIDE_BY_SIDE_MIN_WIDTH = 1024;
export const CATALOG_SIDE_BY_SIDE_QUERY = '(min-width: 1024px)';

export interface CatalogSelectionInput {
  selectedId: string | null;
  previewOpen: boolean;
  userClosed: boolean;
  isDesktop: boolean;
  blockedOrLoading: boolean;
}

export interface CatalogSelectionResolved {
  selectedId: string | null;
  previewOpen: boolean;
}

export interface CatalogViewportState {
  selectedId: string | null;
  previewOpen: boolean;
  userClosed: boolean;
}

/**
 * 基于当前有效结果集与稳定 ID 推导选中项和速览开合：
 * - 加载/无效/失败/空集一律清空选中与速览，防止保留旧对象或旧链接；
 * - 命中当前选中项时按稳定 ID 保留；桌面依主动收起意图保持开合，窄屏不自动弹抽屉；
 * - 目标缺失（初进或被筛失）时，桌面自动选当前排序首项并尊重主动收起，窄屏清选收起。
 */
export function resolveCatalogSelection<T>(
  items: readonly T[],
  getId: (item: T) => string,
  input: CatalogSelectionInput,
): CatalogSelectionResolved {
  if (input.blockedOrLoading || items.length === 0) {
    return { selectedId: null, previewOpen: false };
  }
  const hasSelected = input.selectedId !== null && items.some((item) => getId(item) === input.selectedId);
  if (hasSelected && input.selectedId !== null) {
    return {
      selectedId: input.selectedId,
      previewOpen: input.isDesktop ? !input.userClosed : input.previewOpen,
    };
  }
  if (input.isDesktop) {
    const first = items[0];
    return {
      selectedId: first ? getId(first) : null,
      previewOpen: !input.userClosed,
    };
  }
  return { selectedId: null, previewOpen: false };
}

/**
 * 跨越并排断点（1024px）时的状态迁移：
 * - 桌面缩至窄屏：收起常驻侧栏、保留仍有效的选中标识，不把侧栏强转为弹窗抽屉；
 * - 窄屏扩至桌面：收起窄屏抽屉并依主动收起意图决定是否并排展开。
 */
export function transitionCatalogViewport(
  prevDesktop: boolean,
  nextDesktop: boolean,
  state: CatalogViewportState,
): CatalogViewportState {
  if (prevDesktop === nextDesktop) return state;
  if (!nextDesktop) {
    return {
      selectedId: state.selectedId,
      previewOpen: false,
      userClosed: state.userClosed,
    };
  }
  return {
    selectedId: state.selectedId,
    previewOpen: !state.userClosed,
    userClosed: state.userClosed,
  };
}
