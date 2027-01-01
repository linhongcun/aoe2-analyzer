/** 科技树布局：按建筑分列、按时代分行，计算格子坐标与升级连线 */
import type { Trees } from '../../../domain/types';
import { treeBlocks } from '../../../domain/availabilityAge';
import { civStatus } from '../../../domain/simulator';

export const TW = 52,
  TH = 56,
  HD = 74,
  LW = 60;
export { AGE_BANDS } from '../../../domain/treeAge';

export interface LCell {
  k: 'u' | 't' | 'b';
  id: number;
  bid: number;
  row: number;
  col: number;
  triggerKey: string;
  x: number;
  y: number;
  avail: boolean;
  cmpAvail: boolean | null;
  diff: '' | 'onlyA' | 'onlyB';
}
export interface LBuilding {
  bid: number;
  x: number;
  w: number;
}
export interface LLine {
  d: string;
  avail: boolean;
}
export interface TreeLayout {
  W: number;
  H: number;
  buildings: LBuilding[];
  cells: LCell[];
  lines: LLine[];
}

/** 跳到建筑：目标列靠近左侧并为 sticky 时代标签留出约 56px；若整列放得下但右缘被裁，再右移最小量使整列完整可见。 */
export function jumpScrollLeft(columnX: number, maxScroll: number, columnWidth?: number, clientWidth?: number): number {
  const max = Math.max(0, maxScroll);
  let left = Math.min(max, Math.max(0, columnX - 56));
  if (typeof columnWidth === 'number' && typeof clientWidth === 'number' && columnWidth > 0 && clientWidth > 0) {
    const stickyLeft = 50;
    const margin = 2;
    const visibleWidth = clientWidth - stickyLeft - margin * 2;
    if (columnWidth <= visibleWidth) {
      const minLeftForRightEdge = columnX + columnWidth - (clientWidth - margin);
      if (minLeftForRightEdge > left) {
        const maxLeftForLeftEdge = Math.max(0, columnX - (stickyLeft + margin));
        left = Math.min(max, Math.min(minLeftForRightEdge, maxLeftForLeftEdge));
      }
    }
  }
  return Math.max(0, Math.min(max, left));
}

export function layoutTree(trees: Trees, civ: string, cmpCiv: string | null, exists: (k: 'u' | 't' | 'b', id: number) => boolean): TreeLayout {
  const sb = cmpCiv ? civStatus(trees, cmpCiv) : null;
  let x = LW;
  const buildings: LBuilding[] = [],
    cells: LCell[] = [],
    lines: LLine[] = [];
  (treeBlocks(trees, civ) ?? []).forEach(([bid, , nc, cs]) => {
    const gw = nc * TW,
      pos: Record<string, [number, number]> = {};
    buildings.push({ bid, x, w: gw });
    cs.forEach(([r, c, k, id, st]) => {
      if (!exists(k, id)) return;
      const px = x + c * TW,
        py = HD + (r - 1) * TH;
      pos[k + id] = [px + TW / 2, py];
      const diff = sb ? (st && !sb[k + id] ? 'onlyA' : !st && sb[k + id] ? 'onlyB' : '') : '';
      const triggerKey = `cell:${bid}:${r}:${c}:${k}${id}`;
      cells.push({ k, id, bid, row: r, col: c, triggerKey, x: px + 4, y: py + 4, avail: !!st, cmpAvail: sb ? !!sb[k + id] : null, diff });
    });
    cs.forEach(([, , k, id, st, lk]) => {
      if (lk == null) return;
      const p = pos[k + lk] ?? pos['u' + lk] ?? pos['t' + lk] ?? pos['b' + lk],
        q = pos[k + id];
      if (!p || !q) return;
      const y1 = p[1] + TH - 6,
        y2 = q[1] + 4,
        ym = (y1 + y2) / 2;
      lines.push({ d: `M${p[0]} ${y1}V${ym}H${q[0]}V${y2}`, avail: !!st });
    });
    x += gw + 10;
  });
  return { W: x, H: HD + 7 * TH, buildings, cells, lines };
}

/** b 的树中可用而 a 中不可用的项目 */
export function extraItems(trees: Trees, a: string, b: string): ['u' | 't' | 'b', number][] {
  const sa = civStatus(trees, a),
    r: ['u' | 't' | 'b', number][] = [];
  (treeBlocks(trees, b) ?? []).forEach((bl) =>
    bl[3].forEach((c) => {
      if (c[4] && !sa[c[2] + c[3]]) r.push([c[2], c[3]]);
    }),
  );
  return r;
}
