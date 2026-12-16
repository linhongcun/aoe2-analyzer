/** 单位画像形态切换的视口锚定请求、焦点选择器与安全视区滚动量纯计算。 */
export const UNIT_FORM_FOCUS_SELECTORS = Object.freeze({
  weapon: '.ud-weapon-card[aria-current="page"]',
  barrage: '.ud-form-pill[aria-current="page"]',
  dismount: '.ud-dismount-link',
  tier: '.ud-tier-eseg a[aria-checked="true"]',
} as const);

export interface UnitFormAnchorRequest {
  readonly targetUnitId: number;
  readonly focusSelector: string;
  readonly anchorEl: HTMLElement | null;
}

export interface PendingUnitFormAnchor {
  readonly targetUnitId: number;
  readonly focusSelector: string;
  readonly beforeTop: number;
  readonly capturedAt: number;
}

export interface UnitFormAnchorMeasurement {
  readonly beforeTop: number;
  readonly afterSwitchTop: number;
  readonly safeTop: number;
  readonly viewportHeight: number;
  readonly activeControlTop: number | null;
  readonly activeControlBottom: number | null;
  readonly compareBoundary: number | null;
}

const VIEWPORT_BOTTOM_PAD_PX = 12;

/**
 * 以切换前控件视口顶距为基准计算单次纵向滚动量；正值向下滚、负值向上回滚。
 * 控件顶边不被双吸顶条遮挡是硬约束，对比区与激活控件底边的入屏拉升不得超过这个余量。
 */
export function computeUnitFormAnchorScrollDelta(measurement: UnitFormAnchorMeasurement): number {
  const desired = measurement.afterSwitchTop - measurement.beforeTop;
  const bottomLimit = measurement.viewportHeight - VIEWPORT_BOTTOM_PAD_PX;
  const topClearance = Math.min(
    measurement.afterSwitchTop - measurement.safeTop,
    measurement.activeControlTop === null ? measurement.afterSwitchTop - measurement.safeTop : measurement.activeControlTop - measurement.safeTop,
  );

  let delta = Math.min(desired, topClearance);
  const visibilityLift = Math.max(
    measurement.activeControlBottom === null ? Number.NEGATIVE_INFINITY : measurement.activeControlBottom - bottomLimit,
    measurement.compareBoundary === null ? Number.NEGATIVE_INFINITY : measurement.compareBoundary - bottomLimit,
  );
  if (delta < visibilityLift) delta = Math.min(visibilityLift, topClearance);
  return delta;
}
