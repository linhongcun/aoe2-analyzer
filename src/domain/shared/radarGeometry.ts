/** 零数据依赖雷达图与多边形纯几何原语（100% CORE-free / relicIncome-free / 零 React）。 */

export interface RadarPolygonSpec {
  readonly cx: number;
  readonly cy: number;
  readonly radius: number;
  readonly sides: number;
  /** 起始角（弧度），默认 -Math.PI / 2（12 点钟正上方）。 */
  readonly startAngle?: number;
}

export interface RadarVertex {
  readonly index: number;
  readonly x: number;
  readonly y: number;
  readonly ratio: number | null;
  readonly plottable: boolean;
}

export interface RadarSegment {
  readonly axisIndices: readonly number[];
  readonly d: string;
  readonly closed: boolean;
}

export type RadarClampKind = 'high' | 'negative' | null;

export interface ClampedAxisRatio {
  readonly ratio: number;
  readonly clampKind: RadarClampKind;
  readonly exceedsPeak: boolean;
}

type RadarVertexInput = readonly [number, number] | Pick<RadarVertex, 'x' | 'y'> & { readonly plottable?: boolean } | null;

function roundCoord(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const rounded = Math.round(value * 100) / 100;
  return Object.is(rounded, -0) || rounded === 0 ? 0 : rounded;
}

/** 计算正多边形第 index 条轴在给定半径上的极坐标顶点（两位小数确定性舍入）。 */
export function polarPoint(
  cx: number,
  cy: number,
  radius: number,
  index: number,
  total: number,
  startAngle = -Math.PI / 2,
): readonly [number, number] {
  if (!Number.isFinite(radius) || radius === 0 || !Number.isFinite(total) || total <= 0) {
    return [roundCoord(cx), roundCoord(cy)];
  }
  const angle = startAngle + (index * 2 * Math.PI) / total;
  return [roundCoord(cx + radius * Math.cos(angle)), roundCoord(cy + radius * Math.sin(angle))];
}

/** 生成正 sides 边形闭合 SVG path；边数小于 3 或半径非正/非有限返回空串。 */
export function buildRegularPolygonPath(
  cx: number,
  cy: number,
  radius: number,
  sides: number,
  startAngle = -Math.PI / 2,
): string {
  const count = Math.trunc(sides);
  if (!Number.isFinite(radius) || radius < 0 || !Number.isFinite(count) || count < 3) return '';
  const cmds: string[] = [];
  for (let i = 0; i < count; i += 1) {
    const [x, y] = polarPoint(cx, cy, radius, i, count, startAngle);
    cmds.push(`${i === 0 ? 'M' : 'L'} ${x} ${y}`);
  }
  return `${cmds.join(' ')} Z`;
}

/** 批量生成同心网格多边形 SVG path：支持自定义比例数组或正整数环数。 */
export function buildGridRingPaths(
  cx: number,
  cy: number,
  radius: number,
  sides: number,
  rings: readonly number[] | number = [0.25, 0.5, 0.75, 1],
  startAngle = -Math.PI / 2,
): string[] {
  const count = Math.trunc(sides);
  if (!Number.isFinite(radius) || radius <= 0 || !Number.isFinite(count) || count < 3) return [];
  const ratios: number[] =
    typeof rings === 'number'
      ? Array.from({ length: Math.max(0, Math.trunc(rings)) }, (_, idx) => (idx + 1) / Math.max(1, Math.trunc(rings)))
      : [...rings];
  const paths: string[] = [];
  for (const ratio of ratios) {
    if (!Number.isFinite(ratio) || ratio <= 0) continue;
    const d = buildRegularPolygonPath(cx, cy, radius * ratio, count, startAngle);
    if (d) paths.push(d);
  }
  return paths;
}

/** 按规格与各轴比例生成顶点清单；ratio 为 null 或非有限数时标记为不可绘制。 */
export function buildRadarVertices(spec: RadarPolygonSpec, ratios: readonly (number | null)[]): RadarVertex[] {
  const total = Math.trunc(spec.sides);
  if (!Number.isFinite(total) || total <= 0) return [];
  const startAngle = spec.startAngle ?? -Math.PI / 2;
  const out: RadarVertex[] = [];
  for (let i = 0; i < total; i += 1) {
    const raw = ratios[i];
    if (raw === null || raw === undefined || !Number.isFinite(raw)) {
      out.push({ index: i, x: roundCoord(spec.cx), y: roundCoord(spec.cy), ratio: null, plottable: false });
      continue;
    }
    const clamped = Math.max(0, Math.min(1, raw));
    const [x, y] = polarPoint(spec.cx, spec.cy, spec.radius * clamped, i, total, startAngle);
    out.push({ index: i, x, y, ratio: clamped, plottable: true });
  }
  return out;
}

function toCoord(entry: RadarVertexInput): readonly [number, number] | null {
  if (!entry) return null;
  if (Array.isArray(entry)) {
    const x = entry[0];
    const y = entry[1];
    return typeof x === 'number' && typeof y === 'number' && Number.isFinite(x) && Number.isFinite(y) ? [roundCoord(x), roundCoord(y)] : null;
  }
  const vertex = entry as Pick<RadarVertex, 'x' | 'y'> & { readonly plottable?: boolean };
  if (vertex.plottable === false) return null;
  if (!Number.isFinite(vertex.x) || !Number.isFinite(vertex.y)) return null;
  return [roundCoord(vertex.x), roundCoord(vertex.y)];
}

/**
 * 环形扫描生成连续雷达折线段：
 * - 全部轴可绘制时输出闭合单段（>=3 轴带 Z 闭合）；
 * - 存在缺口时自首个缺口后顺时针扫描一圈，自动连接尾轴→0 轴，跳过长度为 1 的孤立顶点。
 */
export function buildRadarSegments(
  vertices: readonly RadarVertexInput[],
  plottableIndices?: readonly number[] | ReadonlySet<number>,
): RadarSegment[] {
  const len = vertices.length;
  if (len < 2) return [];
  const allowed =
    plottableIndices === undefined ? null : plottableIndices instanceof Set ? plottableIndices : new Set<number>(plottableIndices);
  const coords: (readonly [number, number] | null)[] = vertices.map((entry, idx) =>
    allowed && !allowed.has(idx) ? null : toCoord(entry),
  );

  const firstGap = coords.findIndex((pt) => pt === null);
  if (firstGap === -1) {
    const axisIndices = coords.map((_, idx) => idx);
    const closed = len >= 3;
    const d =
      coords.map((pt, pos) => `${pos === 0 ? 'M' : 'L'} ${pt![0]} ${pt![1]}`).join(' ') + (closed ? ' Z' : '');
    return [{ axisIndices, d, closed }];
  }

  const segments: RadarSegment[] = [];
  let run: number[] = [];
  const flush = () => {
    if (run.length >= 2) {
      const d = run
        .map((axisIndex, pos) => {
          const [x, y] = coords[axisIndex]!;
          return `${pos === 0 ? 'M' : 'L'} ${x} ${y}`;
        })
        .join(' ');
      segments.push({ axisIndices: [...run], d, closed: false });
    }
    run = [];
  };

  for (let step = 1; step <= len; step += 1) {
    const idx = (firstGap + step) % len;
    if (coords[idx] !== null) run.push(idx);
    else flush();
  }
  flush();
  return segments;
}

/** 将轴实值按参考上限归一化到 [0, 1]，并标记负值夹紧与超峰值溢出；非有限或非正上限失败关闭回退 0。 */
export function clampAxisRatio(val: number, max: number, eps = 1e-9): ClampedAxisRatio {
  if (!Number.isFinite(val) || !Number.isFinite(max) || max <= eps) {
    return { ratio: 0, clampKind: null, exceedsPeak: false };
  }
  if (val < -eps) {
    return { ratio: 0, clampKind: 'negative', exceedsPeak: false };
  }
  if (Math.abs(val) <= eps) {
    return { ratio: 0, clampKind: null, exceedsPeak: false };
  }
  if (val > max + eps) {
    return { ratio: 1, clampKind: 'high', exceedsPeak: true };
  }
  return { ratio: Math.min(1, Math.max(0, val / max)), clampKind: null, exceedsPeak: false };
}
