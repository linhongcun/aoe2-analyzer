/** 战略 56 国定量比较表纯格式化、筛选与排序逻辑（issue 2681，零 React 依赖）。 */
import { civByEn } from '../../data';
import { norm, pyMatch } from '../../domain/searchText';
import type {
  StrategyCivComparisonColumn,
  StrategyCivComparisonRow,
  StrategyComparisonCellTone,
  StrategyComparisonMetricItem,
} from './strategyWorkbenchContract';

export interface FormattedComparisonDelta {
  readonly text: string;
  readonly tone: StrategyComparisonCellTone;
  readonly title?: string;
}

function formatFixedNoNegZero(absVal: number, decimals: number): string {
  return absVal.toLocaleString('zh-CN', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

function isZeroAfterRound(absVal: number, decimals: number): boolean {
  const factor = 10 ** decimals;
  return Math.round(absVal * factor) === 0;
}

function formatSignedDeltaMagnitude(delta: number, decimals: number, unit: string, minDisplayStep?: number): string {
  const abs = Math.abs(delta);
  const sign = delta > 0 ? '+' : '−';
  const step = minDisplayStep ?? 10 ** (-decimals);
  let chosenDec = decimals;
  if (abs < step / 2) {
    if (!isZeroAfterRound(abs, decimals + 1)) {
      chosenDec = decimals + 1;
    } else if (!isZeroAfterRound(abs, decimals + 2)) {
      chosenDec = decimals + 2;
    } else {
      return `${sign}小于最小显示单位`;
    }
  } else if (isZeroAfterRound(abs, decimals)) {
    if (!isZeroAfterRound(abs, decimals + 1)) chosenDec = decimals + 1;
    else if (!isZeroAfterRound(abs, decimals + 2)) chosenDec = decimals + 2;
    else return `${sign}小于最小显示单位`;
  }
  const unitPart = unit ? ` ${unit}` : '';
  return `${sign}${formatFixedNoNegZero(abs, chosenDec)}${unitPart}`;
}

/**
 * 唯一差值格式化真源（issue 2681）：
 * 1) 列级/项级中性守卫优先，严禁标红标绿；
 * 2) 单列不伪造差值；
 * 3) 以相对 Number.EPSILON 判断相等，绝不使用绝对 1e-9 抹掉真实小差；
 * 4) 临界小差升精度至 decimals+2，仍为 0 时输出带方向的「小于最小显示单位」，绝不出 ±0。
 */
export function formatComparisonDelta(
  item: StrategyComparisonMetricItem,
  colNeutral = false,
): FormattedComparisonDelta {
  const isNeutral = Boolean(colNeutral || item.neutral || item.direction === 'neutral');
  if (item.standaloneReason) {
    return {
      text: `单列（${item.standaloneReason}）`,
      tone: 'standalone',
      title: item.standaloneReason,
    };
  }
  if (item.deltaRaw === null || !Number.isFinite(item.deltaRaw)) {
    return {
      text: '',
      tone: isNeutral ? 'neutral' : 'standalone',
      ...(item.neutralReason ? { title: item.neutralReason } : {}),
    };
  }
  const eps = Number.EPSILON * Math.max(1, Math.abs(item.rawValue));
  if (item.deltaRaw === 0 || Object.is(item.deltaRaw, -0) || Math.abs(item.deltaRaw) <= eps) {
    return {
      text: '持平',
      tone: isNeutral ? 'neutral' : 'equal',
      ...(item.neutralReason ? { title: item.neutralReason } : {}),
    };
  }
  const text = formatSignedDeltaMagnitude(item.deltaRaw, item.decimals, item.unit, item.minDisplayStep);
  if (isNeutral) {
    return {
      text,
      tone: 'neutral',
      ...(item.neutralReason ? { title: item.neutralReason } : {}),
    };
  }
  const good = item.direction === 'higher-better' ? item.deltaRaw > 0 : item.deltaRaw < 0;
  return {
    text,
    tone: good ? 'better' : 'worse',
  };
}

export function matchesComparisonRow(row: StrategyCivComparisonRow, rawQuery: string): boolean {
  const q = norm(rawQuery);
  if (!q) return true;
  if (norm(row.civZh).includes(q)) return true;
  if (norm(row.civEn).includes(q)) return true;
  const fallback = row.py !== undefined && row.pyi !== undefined ? undefined : civByEn(row.civEn);
  const py = row.py ?? fallback?.py;
  const pyi = row.pyi ?? fallback?.pyi;
  if (pyMatch({ py, pyi }, q)) return true;
  return false;
}

export interface ComparisonSortState {
  readonly colKey: string;
  readonly dir: 'asc' | 'desc';
}

export function isColumnSortable(col: StrategyCivComparisonColumn, rows: readonly StrategyCivComparisonRow[]): boolean {
  if (col.sortable === false) return false;
  if (col.primaryKind === 'numeric') return true;
  return rows.some((r) => {
    const cell = r.cells[col.key];
    return cell?.kind === 'category' && cell.sortRank !== undefined;
  });
}

function cellSortValue(row: StrategyCivComparisonRow, colKey: string): number | null {
  const cell = row.cells[colKey];
  if (!cell || cell.kind === 'na') return null;
  if (cell.kind === 'numeric') return Number.isFinite(cell.primary.rawValue) ? cell.primary.rawValue : null;
  return cell.sortRank !== undefined && Number.isFinite(cell.sortRank) ? cell.sortRank : null;
}

export function filterAndSortComparisonRows(
  rows: readonly StrategyCivComparisonRow[],
  filterKey: string,
  query: string,
  selfCiv: string,
  sort: ComparisonSortState | null,
): readonly StrategyCivComparisonRow[] {
  const indexed = rows.map((row, idx) => ({ row, idx }));
  const filtered = indexed.filter(({ row }) => {
    if (filterKey === 'featured' && !row.featured) return false;
    if (filterKey !== 'all' && filterKey !== 'featured' && !row.groupKeys.includes(filterKey)) return false;
    return matchesComparisonRow(row, query);
  });
  filtered.sort((a, b) => {
    const aSelf = a.row.civEn === selfCiv ? 1 : 0;
    const bSelf = b.row.civEn === selfCiv ? 1 : 0;
    if (aSelf !== bSelf) return bSelf - aSelf;
    if (sort) {
      const av = cellSortValue(a.row, sort.colKey);
      const bv = cellSortValue(b.row, sort.colKey);
      if (av === null && bv === null) return a.idx - b.idx;
      if (av === null) return 1;
      if (bv === null) return -1;
      if (av !== bv) return sort.dir === 'asc' ? av - bv : bv - av;
      return a.idx - b.idx;
    }
    if (a.row.relevanceScore !== b.row.relevanceScore) return b.row.relevanceScore - a.row.relevanceScore;
    return a.idx - b.idx;
  });
  return filtered.map((x) => x.row);
}
