/**
 * issue 2015 / issue 2044：固定格宽扁平 TypedArray 空间哈希网格（零热循环对象分配，确定性按插入顺序遍历）。
 */

export interface SpatialEntity {
  readonly id: number;
  readonly alive: boolean;
  readonly x: number;
  readonly y: number;
}

const BUCKET_COUNT = 1024;
const BUCKET_MASK = BUCKET_COUNT - 1;

function hashCell(cx: number, cy: number): number {
  const h = (Math.imul(cx, 73856093) ^ Math.imul(cy, 19349663)) >>> 0;
  return h & BUCKET_MASK;
}

export class SpatialGrid {
  private readonly invCell: number;
  private readonly head = new Int32Array(BUCKET_COUNT);
  private next: Int32Array;
  private cellX: Int32Array;
  private cellY: Int32Array;
  private ux: Float64Array;
  private uy: Float64Array;

  constructor(cellSize: number, initialCapacity = 160) {
    this.invCell = 1 / cellSize;
    this.next = new Int32Array(initialCapacity);
    this.cellX = new Int32Array(initialCapacity);
    this.cellY = new Int32Array(initialCapacity);
    this.ux = new Float64Array(initialCapacity);
    this.uy = new Float64Array(initialCapacity);
    this.head.fill(-1);
  }

  private ensureCapacity(n: number): void {
    if (n <= this.next.length) return;
    const cap = Math.max(n, this.next.length * 2);
    this.next = new Int32Array(cap);
    this.cellX = new Int32Array(cap);
    this.cellY = new Int32Array(cap);
    this.ux = new Float64Array(cap);
    this.uy = new Float64Array(cap);
  }

  /** 每 Tick 重建一次网格（按 units 下标倒序插入使链表遍历与原索引升序一致） */
  rebuild(units: readonly SpatialEntity[]): void {
    this.ensureCapacity(units.length);
    this.head.fill(-1);
    for (let i = units.length - 1; i >= 0; i--) {
      const u = units[i]!;
      if (!u.alive) continue;
      const x = u.x;
      const y = u.y;
      const cx = Math.floor(x * this.invCell);
      const cy = Math.floor(y * this.invCell);
      const b = hashCell(cx, cy);
      this.ux[i] = x;
      this.uy[i] = y;
      this.cellX[i] = cx;
      this.cellY[i] = cy;
      this.next[i] = this.head[b]!;
      this.head[b] = i;
    }
  }

  /** 查询轴对齐包围盒内的所有存活单位索引，写入复用 out 数组（每个 (cx, cy) 仅遍历一次，cellX/cellY 杜绝哈希碰撞误读） */
  queryBox(minX: number, minY: number, maxX: number, maxY: number, out: number[]): number {
    out.length = 0;
    const x0 = Math.floor(minX * this.invCell);
    const x1 = Math.floor(maxX * this.invCell);
    const y0 = Math.floor(minY * this.invCell);
    const y1 = Math.floor(maxY * this.invCell);
    for (let cx = x0; cx <= x1; cx++) {
      for (let cy = y0; cy <= y1; cy++) {
        let idx = this.head[hashCell(cx, cy)]!;
        while (idx !== -1) {
          if (this.cellX[idx] === cx && this.cellY[idx] === cy) {
            out.push(idx);
          }
          idx = this.next[idx]!;
        }
      }
    }
    return out.length;
  }

  /** 查询圆域 (qx, qy, radius) 邻近格内所有存活单位索引 */
  queryRadius(qx: number, qy: number, radius: number, out: number[]): number {
    return this.queryBox(qx - radius, qy - radius, qx + radius, qy + radius, out);
  }

  /** issue 2044：Phase 5 专用——仅收集实际发生战斗体圆重叠的存活邻居索引，供后续按镜像全序排序累加 */
  queryOverlaps(
    selfIdx: number,
    ax: number,
    ay: number,
    selfR: number,
    maxOtherR: number,
    combatRadii: Float64Array,
    out: number[],
  ): number {
    out.length = 0;
    const radius = selfR + maxOtherR + 0.05;
    const x0 = Math.floor((ax - radius) * this.invCell);
    const x1 = Math.floor((ax + radius) * this.invCell);
    const y0 = Math.floor((ay - radius) * this.invCell);
    const y1 = Math.floor((ay + radius) * this.invCell);
    for (let cx = x0; cx <= x1; cx++) {
      for (let cy = y0; cy <= y1; cy++) {
        let idx = this.head[hashCell(cx, cy)]!;
        while (idx !== -1) {
          if (this.cellX[idx] === cx && this.cellY[idx] === cy && idx !== selfIdx) {
            const dx = ax - this.ux[idx]!;
            const dy = ay - this.uy[idx]!;
            const minDist = selfR + combatRadii[idx]!;
            if (dx * dx + dy * dy < minDist * minDist) {
              out.push(idx);
            }
          }
          idx = this.next[idx]!;
        }
      }
    }
    return out.length;
  }
}
