import type { TreeEntityKind, TreePreviewTriggerKind } from '../../../domain/treePreview';

export interface TreeNodeReturnSnapshot {
  sourceKey: string;
  sourcePath: string;
  sourceSearch: string;
  sourceHash: string;
  sourceIdx: number | null;
  civ: string;
  cmp: string;
  nodeKey: string;
  triggerKind: TreePreviewTriggerKind;
  bid: number | null;
  row: number | null;
  col: number | null;
  entityKind: TreeEntityKind;
  entityId: number;
  destinationPath: string;
  scrollY: number;
  scrollLeft: number;
  viewportWidth: number;
  viewportHeight: number;
}

export interface TreeReturnRouteIdentity {
  civ: string;
  key: string;
  pathname: string;
  search: string;
  hash: string;
}

export interface TreeHistoryState {
  key?: string;
  idx?: number;
}

export function matchesTreeNodeReturn(
  snapshot: TreeNodeReturnSnapshot,
  current: TreeReturnRouteIdentity,
  previous: { idx?: number | null; pathname?: string } | undefined,
  history: TreeHistoryState | null,
): boolean {
  const currentIdx = typeof history?.idx === 'number' ? history.idx : null;
  const idxMatches = snapshot.sourceIdx === null ? currentIdx === null : currentIdx === snapshot.sourceIdx && previous?.idx === snapshot.sourceIdx + 1;
  return (
    snapshot.civ === current.civ &&
    snapshot.sourceKey === current.key &&
    snapshot.sourcePath === current.pathname &&
    snapshot.sourceSearch === current.search &&
    idxMatches &&
    previous?.pathname === snapshot.destinationPath
  );
}

export interface RectBox {
  left: number;
  right: number;
  top: number;
  bottom: number;
  width: number;
  height: number;
}

export interface TreeAxisCorrectionInput {
  targetRect: RectBox;
  scrollerRect: { left: number; right: number };
  viewport: { width: number; height: number };
  safeTop: number;
  ageBandWidth: number;
  isHeader: boolean;
}

export function computeTreeAxisCorrection(input: TreeAxisCorrectionInput): { dx: number; dy: number } {
  const { targetRect, scrollerRect, viewport, safeTop, ageBandWidth, isHeader } = input;
  const effectiveLeft = Math.max(0, scrollerRect.left + ageBandWidth);
  const effectiveRight = Math.min(viewport.width, scrollerRect.right);
  const availableWidth = Math.max(0, effectiveRight - effectiveLeft);

  let dx = 0;
  if (availableWidth > 0) {
    if (isHeader && targetRect.width > availableWidth) {
      if (targetRect.left < effectiveLeft) dx = targetRect.left - effectiveLeft;
      else if (targetRect.left > effectiveRight - 64) dx = targetRect.left - effectiveLeft;
    } else if (targetRect.left < effectiveLeft) {
      dx = targetRect.left - effectiveLeft;
    } else if (targetRect.right > effectiveRight) {
      dx = targetRect.right - effectiveRight;
    }
  }

  let dy = 0;
  const safeBottom = viewport.height - 4;
  if (targetRect.top < safeTop) dy = targetRect.top - safeTop;
  else if (targetRect.bottom > safeBottom) dy = targetRect.bottom - safeBottom;

  return {
    dx: Math.abs(dx) > 0.5 ? dx : 0,
    dy: Math.abs(dy) > 0.5 ? dy : 0,
  };
}
