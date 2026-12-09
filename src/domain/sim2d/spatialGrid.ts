/**
 * issue 2015：固定格宽扁平 TypedArray 空间哈希网格（零热循环对象分配，确定性按插入顺序遍历）。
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
  private stamp: Int32Array;
  private curStamp = 1;

  constructor(cellSize: number, initialCapacity = 160) {
    this.invCell = 1 / cellSize;
    this.next = new Int32Array(initialCapacity);
    this.cellX = new Int32Array(initialCapacity);
    this.cellY = new Int32Array(initialCapacity);
    this.stamp = new Int32Array(initialCapacity);
    this.head.fill(-1);
  }

  private ensureCapacity(n: number): void {
    if (n <= this.next.length) return;
    const cap = Math.max(n, this.next.length * 2);
    this.next = new Int32Array(cap);
    this.cellX = new Int32Array(cap);
    this.cellY = new Int32Array(cap);
    this.stamp = new Int32Array(cap);
  }

  /** 每 Tick 重建一次网格（按 units 下标倒序插入使链表遍历与原索引升序一致） */
  rebuild(units: readonly SpatialEntity[]): void {
    this.ensureCapacity(units.length);
    this.head.fill(-1);
    for (let i = units.length - 1; i >= 0; i--) {
      const u = units[i]!;
      if (!u.alive) continue;
      const cx = Math.floor(u.x * this.invCell);
      const cy = Math.floor(u.y * this.invCell);
      const b = hashCell(cx, cy);
      this.cellX[i] = cx;
      this.cellY[i] = cy;
      this.next[i] = this.head[b]!;
      this.head[b] = i;
    }
  }

  /** 查询轴对齐包围盒内的所有存活单位索引，写入复用 out 数组（避免哈希碰撞重复） */
  queryBox(minX: number, minY: number, maxX: number, maxY: number, out: number[]): number {
    out.length = 0;
    const x0 = Math.floor(minX * this.invCell);
    const x1 = Math.floor(maxX * this.invCell);
    const y0 = Math.floor(minY * this.invCell);
    const y1 = Math.floor(maxY * this.invCell);
    this.curStamp++;
    if (this.curStamp >= 0x7fffffff) {
      this.stamp.fill(0);
      this.curStamp = 1;
    }
    const mark = this.curStamp;
    for (let cx = x0; cx <= x1; cx++) {
      for (let cy = y0; cy <= y1; cy++) {
        let idx = this.head[hashCell(cx, cy)]!;
        while (idx !== -1) {
          if (this.cellX[idx] === cx && this.cellY[idx] === cy && this.stamp[idx] !== mark) {
            this.stamp[idx] = mark;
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
}
