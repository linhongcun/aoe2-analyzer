/**
 * 科技树横滚视口窗计算、图片预算与跳列/切文明状态纯函数（issue 2617）。
 *
 * 保留全部 DOM `<Link>` 节点，仅依据 `.tscroll` 实际 `scrollLeft / clientWidth` 与列 `x / w`
 * 决定哪些列挂载 `<img src>`，并在当前主文明会话内单调保留已激活列。
 */
import type { LBuilding } from './layout';

/** 左侧固定时代带宽度（与 tree.css .tband-age width: 50px 对齐）。 */
export const STICKY_AGE_BAND_PX = 50;
/** 窄屏与桌面分界宽度（按 .tscroll clientWidth 判断）。 */
export const NARROW_CLIENT_MAX_PX = 720;
/** 时代图标数量（黑暗/封建/城堡/帝王）。 */
export const AGE_ICON_COUNT = 4;
/** 窄屏冷开树图预算（含 4 张时代图 + 建筑头 + 格图）；为最多 14 张非树图预留余量以保证全 56 国整页 <=48 且树图 <=42。 */
export const INITIAL_BUDGET_NARROW = 34;
/** 桌面冷开树图预算（含 4 张时代图 + 建筑头 + 格图）。 */
export const INITIAL_BUDGET_WIDE = 85;
/** 跳列动作单次新增树图预算（含目标列建筑头 + 格图）。 */
export const JUMP_INCREMENT_BUDGET = 25;
/** 抵达目标滚动位置容差（px）。 */
export const JUMP_ARRIVE_TOLERANCE_PX = 2;

export function isDirectTechTreeEntry(search: string, hash: string): boolean {
  if (hash === '#techtree') return true;
  try {
    return new URLSearchParams(search).get('tab') === 'techtree';
  } catch {
    return false;
  }
}

export function colImageCost(bid: number, cellCountByBid: ReadonlyMap<number, number>): number {
  return 1 + (cellCountByBid.get(bid) ?? 0);
}

export function initialTreeImageBudget(clientWidth: number): number {
  return clientWidth > NARROW_CLIENT_MAX_PX ? INITIAL_BUDGET_WIDE : INITIAL_BUDGET_NARROW;
}

export interface VisibleWindowResult {
  readonly visible: number[];
  readonly prevBuffer: number | null;
  readonly nextBuffer: number | null;
}

/** 计算水平可视窗（扣除左侧 50px 固定时代带）内相交的建筑列及前后紧邻各 1 列缓冲。 */
export function computeVisibleWindow(
  buildings: readonly LBuilding[],
  scrollLeft: number,
  clientWidth: number,
): VisibleWindowResult {
  if (buildings.length === 0) return { visible: [], prevBuffer: null, nextBuffer: null };
  const safeScrollLeft = Math.max(0, scrollLeft);
  const safeWidth = Math.max(0, clientWidth);
  const viewLeft = safeScrollLeft + STICKY_AGE_BAND_PX;
  const viewRight = safeScrollLeft + safeWidth;

  const visibleIndices: number[] = [];
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i]!;
    if (b.x + b.w > viewLeft && b.x < viewRight) visibleIndices.push(i);
  }

  if (visibleIndices.length === 0) {
    // 极窄视口或右边界异常时，回退到距离 viewLeft 最近的列。
    let closest = 0;
    let bestDist = Infinity;
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i]!;
      const dist = b.x > viewLeft ? b.x - viewLeft : Math.max(0, viewLeft - (b.x + b.w));
      if (dist < bestDist) {
        bestDist = dist;
        closest = i;
      }
    }
    return {
      visible: [buildings[closest]!.bid],
      prevBuffer: closest > 0 ? buildings[closest - 1]!.bid : null,
      nextBuffer: closest + 1 < buildings.length ? buildings[closest + 1]!.bid : null,
    };
  }

  const firstIdx = visibleIndices[0]!;
  const lastIdx = visibleIndices[visibleIndices.length - 1]!;
  return {
    visible: visibleIndices.map((i) => buildings[i]!.bid),
    prevBuffer: firstIdx > 0 ? buildings[firstIdx - 1]!.bid : null,
    nextBuffer: lastIdx + 1 < buildings.length ? buildings[lastIdx + 1]!.bid : null,
  };
}

export interface SelectActivatedColsInput {
  readonly buildings: readonly LBuilding[];
  readonly cellCountByBid: ReadonlyMap<number, number>;
  readonly scrollLeft: number;
  readonly clientWidth: number;
  readonly alreadyActive: ReadonlySet<number>;
  readonly mode: 'initial' | 'scroll' | 'jump';
  readonly direction?: -1 | 0 | 1;
  readonly primaryBid?: number | null;
  readonly budget?: number;
}

export interface SelectActivatedColsResult {
  readonly primary: number[];
  readonly secondary: number[];
  readonly buffer: number[];
  readonly allSelected: number[];
}

/**
 * 依据当前模式与图片预算挑选本轮要挂载的建筑列：
 * - initial：优先保可见项（首列入 primary），剩余预算按方向追加最多 1 列低优缓冲；总图数（含 4 时代图）不超预算。
 * - scroll：已到达新窗口时保证所有新可见列激活，并按滚动方向追加 1 列缓冲。
 * - jump：目标列最先入 primary，随后按距目标列远近添加终点可见列与紧邻缓冲，新增图数严格不超过 JUMP_INCREMENT_BUDGET。
 */
export function selectActivatedCols(input: SelectActivatedColsInput): SelectActivatedColsResult {
  const { buildings, cellCountByBid, scrollLeft, clientWidth, alreadyActive, mode } = input;
  const direction = input.direction ?? 1;
  const win = computeVisibleWindow(buildings, scrollLeft, clientWidth);
  const indexByBid = new Map<number, number>();
  buildings.forEach((b, i) => indexByBid.set(b.bid, i));

  const primary: number[] = [];
  const secondary: number[] = [];
  const buffer: number[] = [];
  const picked = new Set<number>();

  const pushUnique = (target: number[], bid: number) => {
    if (picked.has(bid)) return;
    picked.add(bid);
    target.push(bid);
  };

  if (mode === 'jump') {
    const budget = input.budget ?? JUMP_INCREMENT_BUDGET;
    let added = 0;
    const primaryBid = input.primaryBid ?? win.visible[0] ?? null;
    if (primaryBid != null && indexByBid.has(primaryBid)) {
      pushUnique(primary, primaryBid);
      if (!alreadyActive.has(primaryBid)) added += colImageCost(primaryBid, cellCountByBid);
    }
    const targetIdx = primaryBid != null ? (indexByBid.get(primaryBid) ?? 0) : 0;
    const otherVisible = win.visible
      .filter((bid) => bid !== primaryBid)
      .sort((a, b) => Math.abs((indexByBid.get(a) ?? 0) - targetIdx) - Math.abs((indexByBid.get(b) ?? 0) - targetIdx));
    for (const bid of otherVisible) {
      if (alreadyActive.has(bid)) {
        pushUnique(secondary, bid);
        continue;
      }
      const cost = colImageCost(bid, cellCountByBid);
      if (added + cost > budget) continue;
      pushUnique(secondary, bid);
      added += cost;
    }
    // 跳回已全部就绪的窗口时（如市场→兵营），不额外预取屏外缓冲以保持零新增请求。
    if (added > 0 || !win.visible.every((bid) => alreadyActive.has(bid))) {
      const bufferCandidates = [win.prevBuffer, win.nextBuffer]
        .filter((bid): bid is number => bid != null && !picked.has(bid))
        .sort((a, b) => Math.abs((indexByBid.get(a) ?? 0) - targetIdx) - Math.abs((indexByBid.get(b) ?? 0) - targetIdx));
      for (const bid of bufferCandidates) {
        if (alreadyActive.has(bid)) {
          pushUnique(buffer, bid);
          continue;
        }
        const cost = colImageCost(bid, cellCountByBid);
        if (added + cost > budget) continue;
        pushUnique(buffer, bid);
        added += cost;
      }
    }
    return { primary, secondary, buffer, allSelected: [...primary, ...secondary, ...buffer] };
  }

  const primaryBid =
    input.primaryBid != null && win.visible.includes(input.primaryBid) ? input.primaryBid : (win.visible[0] ?? null);

  if (mode === 'initial') {
    const budget = input.budget ?? initialTreeImageBudget(clientWidth);
    let used = AGE_ICON_COUNT;
    if (primaryBid != null) {
      pushUnique(primary, primaryBid);
      used += colImageCost(primaryBid, cellCountByBid);
    }
    for (const bid of win.visible) {
      if (bid === primaryBid) continue;
      pushUnique(secondary, bid);
      used += colImageCost(bid, cellCountByBid);
    }
    const orderedBufs = direction < 0 ? [win.prevBuffer, win.nextBuffer] : [win.nextBuffer, win.prevBuffer];
    for (const bid of orderedBufs) {
      if (bid == null || picked.has(bid)) continue;
      const cost = colImageCost(bid, cellCountByBid);
      if (used + cost > budget) continue;
      pushUnique(buffer, bid);
      break;
    }
    return { primary, secondary, buffer, allSelected: [...primary, ...secondary, ...buffer] };
  }

  // mode === 'scroll'：确保所有可见列都激活，并按方向预取最多 1 列低优缓冲。
  if (primaryBid != null) pushUnique(primary, primaryBid);
  for (const bid of win.visible) {
    if (bid === primaryBid) continue;
    pushUnique(secondary, bid);
  }
  const preferredBuf = direction < 0 ? win.prevBuffer : win.nextBuffer;
  if (preferredBuf != null && !picked.has(preferredBuf)) {
    pushUnique(buffer, preferredBuf);
  }
  return { primary, secondary, buffer, allSelected: [...primary, ...secondary, ...buffer] };
}

export interface JumpTargetState {
  readonly bid: number;
  readonly destScrollLeft: number;
  readonly token: number;
}

/** 判断跳列平滑滚动期间是否抵达终点。 */
export function hasJumpArrived(currentScrollLeft: number, target: JumpTargetState): boolean {
  return Math.abs(currentScrollLeft - target.destScrollLeft) <= JUMP_ARRIVE_TOLERANCE_PX;
}

/** 单调合并新激活列集合；无新增时返回原引用避免多余重渲染。 */
export function mergeActivatedBids(prev: ReadonlySet<number>, nextBids: readonly number[]): ReadonlySet<number> {
  let changed = false;
  for (const bid of nextBids) {
    if (!prev.has(bid)) {
      changed = true;
      break;
    }
  }
  if (!changed) return prev;
  const merged = new Set(prev);
  for (const bid of nextBids) merged.add(bid);
  return merged;
}

/** 构造切主文明后重置的窗口快照。 */
export function createEmptyActivatedBids(): ReadonlySet<number> {
  return new Set<number>();
}
