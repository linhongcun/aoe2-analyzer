/**
 * 密集混编第 1/2/3 编组行 12×12 内联 SVG 形状图标（与 sim2dCanvasShapes.ts 一一对应）。
 * - 第 1 编组行：近战菱形 / 远程圆形 + 准星点
 * - 第 2 编组行：近战正方形 / 远程上三角 + 准星点
 * - 第 3 编组行：近战盾形五边形 / 远程倒三角 + 准星点
 */
export interface RowFormationShapeIconProps {
  readonly rowIndex: number;
  readonly ranged: boolean;
  readonly side?: 'a' | 'b';
}

export function RowFormationShapeIcon({ rowIndex, ranged, side }: RowFormationShapeIconProps) {
  const bucket = Math.max(0, Math.min(2, rowIndex));
  const cls = `br-row-shape${side ? ` is-${side}` : ''}`;
  return (
    <svg className={cls} width="12" height="12" viewBox="0 0 12 12" aria-hidden="true" focusable="false">
      {ranged ? (
        <>
          {bucket === 0 && <circle cx="6" cy="6" r="4.2" fill="currentColor" />}
          {bucket === 1 && <polygon points="6,1.6 10.6,9.8 1.4,9.8" fill="currentColor" />}
          {bucket === 2 && <polygon points="1.4,2.2 10.6,2.2 6,10.4" fill="currentColor" />}
          <circle cx="6" cy={bucket === 1 ? 6.9 : bucket === 2 ? 5.1 : 6} r="1.2" fill="var(--color-surface)" />
        </>
      ) : (
        <>
          {bucket === 0 && <polygon points="6,1.2 10.8,6 6,10.8 1.2,6" fill="currentColor" />}
          {bucket === 1 && <rect x="2.2" y="2.2" width="7.6" height="7.6" fill="currentColor" />}
          {bucket === 2 && <polygon points="2.2,1.8 9.8,1.8 9.8,6.6 6,10.6 2.2,6.6" fill="currentColor" />}
        </>
      )}
    </svg>
  );
}
