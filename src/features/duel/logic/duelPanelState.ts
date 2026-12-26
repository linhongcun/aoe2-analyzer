/**
 * issue 2616：单位 PK 双方编辑面板折展状态机与风险锚标推导（零 React / 零 DOM）。
 * 桌面 >= 901px 联动双开双收；<= 900px 单列按侧独立开合；跨断点保留草稿与焦点侧。
 */
export interface DuelPanelOpenState {
  readonly a: boolean;
  readonly b: boolean;
}

export const DUEL_LINKED_BREAKPOINT_QUERY = '(min-width: 901px)';

export function isDuelLinkedViewport(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia(DUEL_LINKED_BREAKPOINT_QUERY).matches
    : true;
}

/** 切换某一侧编辑面板；联动区（>= 901px）双开双收，强制展开侧禁收起。 */
export function toggleDuelPanelState(
  current: DuelPanelOpenState,
  side: 'a' | 'b',
  linked: boolean,
  forced: DuelPanelOpenState,
): { next: DuelPanelOpenState; action: 'open' | 'close' | 'blocked' } {
  const effectiveOpen = current[side] || forced[side];
  if (effectiveOpen) {
    if (forced[side]) return { next: current, action: 'blocked' };
    if (linked) {
      if (forced.a || forced.b) {
        return { next: { a: forced.a, b: forced.b }, action: 'blocked' };
      }
      return { next: { a: false, b: false }, action: 'close' };
    }
    return { next: { ...current, [side]: false }, action: 'close' };
  }
  if (linked) return { next: { a: true, b: true }, action: 'open' };
  return { next: { ...current, [side]: true }, action: 'open' };
}

/** 跨断点同步：进入联动区（>= 901px）若有一侧开则双开；退出联动区保持当前状态。 */
export function syncDuelPanelAcrossBreakpoint(current: DuelPanelOpenState, enteringLinked: boolean): DuelPanelOpenState {
  if (!enteringLinked) return current;
  return current.a || current.b ? { a: true, b: true } : current;
}

/** 计算实际展示态（强制展开优先于手动折叠）。 */
export function resolveEffectivePanelOpen(
  manual: DuelPanelOpenState,
  forced: DuelPanelOpenState,
  linked: boolean,
): DuelPanelOpenState {
  const a = manual.a || forced.a;
  const b = manual.b || forced.b;
  if (linked && (manual.a || manual.b)) return { a: true, b: true };
  return { a, b };
}

export interface DuelRiskAnchorInput {
  readonly hasUnmodeled: boolean;
  readonly hasFallbackRecoverable: boolean;
  readonly ffOff: boolean;
  readonly hasAssumeHit: boolean;
}

/** 结果页头风险锚标（零风险返回 null；多类并存返回「查看计算限制」）。 */
export function resolveDuelRiskAnchorLabel(input: DuelRiskAnchorInput): string | null {
  const kinds: string[] = [];
  if (input.hasFallbackRecoverable) kinds.push('含未计入项');
  else if (input.hasUnmodeled) kinds.push('含未建模项');
  if (input.ffOff) kinds.push('友伤已关闭');
  if (input.hasAssumeHit) kinds.push('按每击命中估算');
  if (kinds.length === 0) return null;
  return kinds.length > 1 ? '查看计算限制' : kinds[0]!;
}
