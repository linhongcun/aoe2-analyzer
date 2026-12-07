/** 地图 2D 拓扑布局引擎公共几何与标签避让原语（零 React / 零 CORE）。 */
export const TOPO_VIEWBOX_SIZE = 420;

export interface TopoPoint {
  readonly x: number;
  readonly y: number;
}

export interface TopoRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface TopoLabelBox extends TopoRect {
  readonly id: string;
  readonly text: string;
  readonly priority: number;
  readonly tone: 'surface' | 'link' | 'accent';
  readonly fontSize: number;
}

export interface LabelOverlap {
  readonly a: string;
  readonly b: string;
}

export const DIRECTIONS_4: readonly (readonly [number, number])[] = [[0, -1], [0, 1], [1, 0], [-1, 0]];
export const DIRECTIONS_8: readonly (readonly [number, number])[] = [...DIRECTIONS_4, [1, -1], [-1, -1], [1, 1], [-1, 1]];

export function estimateLabelWidth(text: string, fontSize: number, padding = 14): number {
  let width = 0;
  for (const ch of text) width += /[\u3000-\u9fff\uff00-\uffef]/.test(ch) ? fontSize * 1.04 : fontSize * 0.62;
  return Math.ceil(width) + padding;
}

export function boxesOverlap(a: TopoRect, b: TopoRect, minGap: number): boolean {
  return !(a.x + a.width + minGap <= b.x || b.x + b.width + minGap <= a.x || a.y + a.height + minGap <= b.y || b.y + b.height + minGap <= a.y);
}

export function detectLabelOverlaps(boxes: readonly TopoLabelBox[], minGap = 0): LabelOverlap[] {
  const overlaps: LabelOverlap[] = [];
  for (let i = 0; i < boxes.length; i += 1) {
    for (let j = i + 1; j < boxes.length; j += 1) {
      if (boxesOverlap(boxes[i]!, boxes[j]!, minGap)) overlaps.push({ a: boxes[i]!.id, b: boxes[j]!.id });
    }
  }
  return overlaps;
}

export function clampLabelBox(box: TopoLabelBox, bounds: { minX: number; maxX: number; minY: number; maxY: number }): TopoLabelBox {
  return {
    ...box,
    x: Math.max(bounds.minX, Math.min(bounds.maxX - box.width, box.x)),
    y: Math.max(bounds.minY, Math.min(bounds.maxY - box.height, box.y)),
  };
}

export function makeTopoLabel(
  id: string,
  text: string,
  x: number,
  y: number,
  priority: number,
  tone: TopoLabelBox['tone'] = 'surface',
  opts: { fontSize?: number; padX?: number; padY?: number; centered?: boolean } = {},
): TopoLabelBox {
  const fontSize = opts.fontSize ?? 12;
  const width = estimateLabelWidth(text, fontSize, opts.padX ?? 14);
  const height = fontSize + (opts.padY ?? 10);
  return { id, text, x: opts.centered ? x - width / 2 : x, y: opts.centered ? y - height / 2 : y, width, height, priority, tone, fontSize };
}

export function resolveTopoLabelCollisions(
  rawBoxes: readonly TopoLabelBox[],
  obstacles: readonly TopoRect[] = [],
  opts: {
    dirs?: readonly (readonly [number, number])[];
    maxSteps?: number;
    stepPx?: number;
    obstacleGap?: number;
    labelGap?: number;
  } = {},
): TopoLabelBox[] {
  const bounds = { minX: 6, maxX: TOPO_VIEWBOX_SIZE - 6, minY: 6, maxY: TOPO_VIEWBOX_SIZE - 6 };
  const dirs = opts.dirs ?? DIRECTIONS_8;
  const maxSteps = opts.maxSteps ?? 30;
  const stepPx = opts.stepPx ?? 6;
  const obsGap = opts.obstacleGap ?? 4;
  const lblGap = opts.labelGap ?? 4;
  const ordered = [...rawBoxes].sort((a, b) => a.priority - b.priority);
  const placed: TopoLabelBox[] = [];
  const collides = (box: TopoLabelBox) => obstacles.some((obs) => boxesOverlap(box, obs, obsGap)) || placed.some((other) => boxesOverlap(box, other, lblGap));

  for (const item of ordered) {
    const initial = clampLabelBox(item, bounds);
    if (!collides(initial)) {
      placed.push(initial);
      continue;
    }
    let resolved = initial;
    let found = false;
    for (let step = 1; step <= maxSteps && !found; step += 1) {
      const delta = step * stepPx;
      for (const [dx, dy] of dirs) {
        const candidate = clampLabelBox({ ...initial, x: initial.x + dx * delta, y: initial.y + dy * delta }, bounds);
        if (!collides(candidate)) {
          resolved = candidate;
          found = true;
          break;
        }
      }
    }
    placed.push(resolved);
  }
  return placed;
}
