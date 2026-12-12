import type { AreaMeasure, StepsMeasure } from './sandboxD22169Measure';

export interface WidthMeasure {
  width: number;
  expectedTotalHeight: number | null;
  baselineDelta: number | null;
  measure: StepsMeasure;
  stability: { stable: boolean; frames: number; signatures: string[] };
}

export interface Difference {
  path: string;
  before: unknown;
  after: unknown;
}

export interface RowComparison {
  step: number;
  heightBefore: number | null;
  heightAfter: number | null;
  heightDelta: number | null;
  widthDelta: number | null;
  noteWidthDelta: number | null;
  noteLineCountDelta: number | null;
  reasonLineCountDelta: number | null;
  timeContentLeftDelta: number | null;
  timePaddingLeftDelta: number | null;
  noteLeftDelta: number | null;
  numberWidthDelta: number | null;
  numberFontWeightBefore: string | null;
  numberFontWeightAfter: string | null;
  different: boolean;
}

export interface MeasureComparison {
  label: string;
  rowCountBefore: number;
  rowCountAfter: number;
  totalBefore: number;
  totalAfter: number;
  totalDelta: number;
  firstDifference: Difference | null;
  differences: Difference[];
  differencesTruncated: boolean;
  rows: RowComparison[];
  differentSteps: number[];
}

export interface ReadingMismatch {
  label: string;
  step: number | null;
  path: string;
  before: unknown;
  after: unknown;
}

const EPSILON = 0.000001;
const DIFF_LIMIT = 5000;

function sameNumber(a: number, b: number): boolean {
  if (Number.isNaN(a) && Number.isNaN(b)) return true;
  return Math.abs(a - b) <= EPSILON;
}

function diffValues(before: unknown, after: unknown, path: string, out: Difference[]): void {
  if (out.length >= DIFF_LIMIT) return;
  if (typeof before === 'number' && typeof after === 'number') {
    if (!sameNumber(before, after)) out.push({ path, before, after });
    return;
  }
  if (Array.isArray(before) && Array.isArray(after)) {
    if (before.length !== after.length) out.push({ path: `${path}.length`, before: before.length, after: after.length });
    for (let index = 0; index < Math.min(before.length, after.length); index++) diffValues(before[index], after[index], `${path}[${index}]`, out);
    return;
  }
  if (before && after && typeof before === 'object' && typeof after === 'object') {
    const a = before as Record<string, unknown>;
    const b = after as Record<string, unknown>;
    for (const key of [...new Set([...Object.keys(a), ...Object.keys(b)])].sort()) diffValues(a[key], b[key], path ? `${path}.${key}` : key, out);
    return;
  }
  if (before !== after) out.push({ path, before, after });
}

function rowComparison(before: StepsMeasure, after: StepsMeasure): RowComparison[] {
  const count = Math.max(before.rows.length, after.rows.length);
  const rows: RowComparison[] = [];
  for (let index = 0; index < count; index++) {
    const a = before.rows[index];
    const b = after.rows[index];
    const delta = (x: number | undefined, y: number | undefined) => (x === undefined || y === undefined ? null : y - x);
    rows.push({
      step: index + 1,
      heightBefore: a?.height ?? null,
      heightAfter: b?.height ?? null,
      heightDelta: delta(a?.height, b?.height),
      widthDelta: delta(a?.width, b?.width),
      noteWidthDelta: delta(a?.note?.width, b?.note?.width),
      noteLineCountDelta: delta(a?.note?.lineCount, b?.note?.lineCount),
      reasonLineCountDelta: delta(a?.reason?.lineCount, b?.reason?.lineCount),
      timeContentLeftDelta: delta(a?.time?.contentLeft, b?.time?.contentLeft),
      timePaddingLeftDelta: delta(a?.time?.paddingLeft, b?.time?.paddingLeft),
      noteLeftDelta: delta(a?.note?.left, b?.note?.left),
      numberWidthDelta: delta(a?.number?.width, b?.number?.width),
      numberFontWeightBefore: a?.number?.fontWeight ?? null,
      numberFontWeightAfter: b?.number?.fontWeight ?? null,
      different: Boolean(
        a &&
        b &&
        (!sameNumber(a.height, b.height) ||
          !sameNumber(a.width, b.width) ||
          !sameNumber(a.note?.width ?? Number.NaN, b.note?.width ?? Number.NaN) ||
          a.note?.lineCount !== b.note?.lineCount ||
          a.reason?.lineCount !== b.reason?.lineCount),
      ),
    });
  }
  return rows;
}

function areaSnapshot(area: AreaMeasure | null, rowX: number, rowY: number): unknown {
  if (!area) return null;
  return {
    x: area.x,
    y: area.y,
    top: area.top,
    right: area.right,
    bottom: area.bottom,
    left: area.left,
    width: area.width,
    height: area.height,
    leftInRow: area.left - rowX,
    topInRow: area.top - rowY,
    paddingLeft: area.paddingLeft,
    paddingRight: area.paddingRight,
    contentLeft: area.contentLeft,
    contentLeftInRow: area.contentLeft - rowX,
    fontFamily: area.fontFamily,
    fontSize: area.fontSize,
    fontWeight: area.fontWeight,
    lineHeight: area.lineHeight,
    lineHeightPx: area.lineHeightPx,
    lineCount: area.lineCount,
    lines: area.lines.map((line) => ({
      top: line.top,
      bottom: line.bottom,
      left: line.left,
      right: line.right,
      width: line.width,
      height: line.height,
      text: line.text,
      leftInArea: line.left - area.left,
      topInArea: line.top - area.top,
      leftInRow: line.left - rowX,
      topInRow: line.top - rowY,
    })),
  };
}

function normalizedMeasure(measure: StepsMeasure): unknown {
  const firstRowY = measure.rows[0]?.y ?? 0;
  return {
    state: measure.state,
    rowCount: measure.rowCount,
    allCollapsed: measure.allCollapsed,
    expandedSteps: measure.expandedSteps,
    totalHeight: measure.totalHeight,
    rowWidths: measure.rowWidths,
    timeContentLefts: measure.timeContentLefts,
    noteLefts: measure.noteLefts,
    steps: measure.steps,
    result: measure.result,
    viewport: measure.viewport,
    rows: measure.rows.map((row) => ({
      step: row.step,
      dataStep: row.dataStep,
      label: row.label,
      expanded: row.expanded,
      className: row.className,
      x: row.x,
      y: row.y,
      xInResult: row.x - measure.result.x,
      yFromFirstRow: row.y - firstRowY,
      width: row.width,
      height: row.height,
      minHeight: row.minHeight,
      paddingTop: row.paddingTop,
      paddingBottom: row.paddingBottom,
      paddingLeft: row.paddingLeft,
      paddingRight: row.paddingRight,
      gap: row.gap,
      liBorderLeft: row.liBorderLeft,
      noteGapAfterTime: row.noteGapAfterTime,
      noteOnFirstFlexLine: row.noteOnFirstFlexLine,
      number: areaSnapshot(row.number, row.x, row.y),
      time: areaSnapshot(row.time, row.x, row.y),
      note: areaSnapshot(row.note, row.x, row.y),
      reason: areaSnapshot(row.reason, row.x, row.y),
    })),
  };
}

export function comparePlainDifferences(before: unknown, after: unknown): Difference[] {
  const differences: Difference[] = [];
  diffValues(before, after, '', differences);
  return differences;
}

export function compareMeasures(label: string, before: StepsMeasure, after: StepsMeasure): MeasureComparison {
  const differences: Difference[] = [];
  diffValues(normalizedMeasure(before), normalizedMeasure(after), '', differences);
  const rows = rowComparison(before, after);
  return {
    label,
    rowCountBefore: before.rowCount,
    rowCountAfter: after.rowCount,
    totalBefore: before.totalHeight,
    totalAfter: after.totalHeight,
    totalDelta: after.totalHeight - before.totalHeight,
    firstDifference: differences[0] ?? null,
    differences,
    differencesTruncated: differences.length >= DIFF_LIMIT,
    rows,
    differentSteps: rows.filter((row) => row.different).map((row) => row.step),
  };
}

export function transitionWidths(scan: Record<number, WidthMeasure>): number[] {
  const widths = Object.keys(scan)
    .map(Number)
    .sort((a, b) => a - b);
  const out = new Set<number>();
  for (let index = 1; index < widths.length; index++) {
    const previousWidth = widths[index - 1]!;
    const width = widths[index]!;
    const previous = scan[previousWidth]!.measure;
    const current = scan[width]!.measure;
    const rowChanged = current.rows.some((row, rowIndex) => {
      const before = previous.rows[rowIndex];
      return (
        !before ||
        !sameNumber(row.height, before.height) ||
        row.note?.lineCount !== before.note?.lineCount ||
        row.reason?.lineCount !== before.reason?.lineCount
      );
    });
    if (rowChanged || !sameNumber(current.totalHeight, previous.totalHeight)) {
      out.add(width - 1);
      out.add(width);
      out.add(width + 1);
    }
  }
  return [...out].filter((width) => width >= 360 && width <= 390).sort((a, b) => a - b);
}

export function detailedWidths(scanA: Record<number, WidthMeasure>, scanB: Record<number, WidthMeasure>): number[] {
  const focus = [360, 375, 379, 380, 381, 389, 390];
  return [...new Set([...focus, ...transitionWidths(scanA), ...transitionWidths(scanB)])].sort((a, b) => a - b);
}

export function compareWidthSets(label: string, before: Record<number, WidthMeasure>, after: Record<number, WidthMeasure>): MeasureComparison[] {
  const widths = [...new Set([...Object.keys(before).map(Number), ...Object.keys(after).map(Number)])].sort((a, b) => a - b);
  return widths.map((width) => {
    const a = before[width];
    const b = after[width];
    if (!a || !b) {
      return {
        label: `${label}@${width}`,
        rowCountBefore: a?.measure.rowCount ?? 0,
        rowCountAfter: b?.measure.rowCount ?? 0,
        totalBefore: a?.measure.totalHeight ?? 0,
        totalAfter: b?.measure.totalHeight ?? 0,
        totalDelta: 0,
        firstDifference: { path: 'widthPresence', before: Boolean(a), after: Boolean(b) },
        differences: [{ path: 'widthPresence', before: Boolean(a), after: Boolean(b) }],
        differencesTruncated: false,
        rows: [],
        differentSteps: [],
      };
    }
    return compareMeasures(`${label}@${width}`, a.measure, b.measure);
  });
}

function lineText(lines: { text: string }[] | undefined): string[] | null {
  return lines?.length ? lines.map((line) => line.text) : null;
}

function compareReadingMeasures(label: string, before: StepsMeasure, after: StepsMeasure): ReadingMismatch[] {
  const out: ReadingMismatch[] = [];
  const push = (step: number | null, path: string, a: unknown, b: unknown) => {
    if (typeof a === 'number' && typeof b === 'number' ? !sameNumber(a, b) : JSON.stringify(a) !== JSON.stringify(b))
      out.push({ label, step, path, before: a, after: b });
  };
  push(null, 'rowCount', before.rowCount, after.rowCount);
  push(null, 'allCollapsed', before.allCollapsed, after.allCollapsed);
  push(null, 'totalHeight', before.totalHeight, after.totalHeight);
  const count = Math.max(before.rows.length, after.rows.length);
  for (let index = 0; index < count; index++) {
    const a = before.rows[index];
    const b = after.rows[index];
    const step = index + 1;
    if (!a || !b) {
      push(step, 'presence', Boolean(a), Boolean(b));
      continue;
    }
    push(step, 'height', a.height, b.height);
    push(step, 'width', a.width, b.width);
    push(step, 'note.width', a.note?.width ?? null, b.note?.width ?? null);
    push(step, 'note.height', a.note?.height ?? null, b.note?.height ?? null);
    push(step, 'note.lineCount', a.note?.lineCount ?? null, b.note?.lineCount ?? null);
    push(step, 'reason.lineCount', a.reason?.lineCount ?? null, b.reason?.lineCount ?? null);
    const noteLinesA = lineText(a.note?.lines);
    const noteLinesB = lineText(b.note?.lines);
    if (noteLinesA && noteLinesB) push(step, 'note.lineTexts', noteLinesA, noteLinesB);
    const reasonLinesA = lineText(a.reason?.lines);
    const reasonLinesB = lineText(b.reason?.lines);
    if (reasonLinesA && reasonLinesB) push(step, 'reason.lineTexts', reasonLinesA, reasonLinesB);
  }
  return out;
}

export function compareReadingWidthSets(label: string, before: Record<number, WidthMeasure>, after: Record<number, WidthMeasure>): ReadingMismatch[] {
  const widths = [...new Set([...Object.keys(before).map(Number), ...Object.keys(after).map(Number)])].sort((a, b) => a - b);
  return widths.flatMap((width) => {
    const a = before[width];
    const b = after[width];
    if (!a || !b) return [{ label: `${label}@${width}`, step: null, path: 'widthPresence', before: Boolean(a), after: Boolean(b) }];
    return compareReadingMeasures(`${label}@${width}`, a.measure, b.measure);
  });
}

export function compactMismatchSummary(comparisons: MeasureComparison[]): string[] {
  return comparisons.flatMap((comparison) =>
    comparison.differences
      .slice(0, 6)
      .map((difference) => `${comparison.label}:${difference.path} ${JSON.stringify(difference.before)} -> ${JSON.stringify(difference.after)}`),
  );
}

export function compactComparisonSummary(comparisons: MeasureComparison[]) {
  return comparisons.map((comparison) => ({
    label: comparison.label,
    totalBefore: comparison.totalBefore,
    totalAfter: comparison.totalAfter,
    totalDelta: comparison.totalDelta,
    firstDifference: comparison.firstDifference,
    differenceCount: comparison.differences.length,
    differencesTruncated: comparison.differencesTruncated,
    differentSteps: comparison.differentSteps,
  }));
}
