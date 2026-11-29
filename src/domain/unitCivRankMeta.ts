/**
 * 单位详情「各文明满科技对照」指标元数据、展示格式化与量化（issue 1697 抽离共享，避免领域模块循环依赖）。
 */
import { fmtTrim, type SortDir } from './civRankShared';
import { formatHp } from './hpFormat';

export type RankMetricCol = 'hp' | 'atk' | 'rof' | 'dps' | 'ma' | 'pa' | 'rng' | 'spd' | 'totalCost' | 'gold' | 'bt';

export interface RankColMeta {
  col: RankMetricCol;
  shortLabel: string;
  unitLabel?: string;
  fullLabel: string;
  championLabel: string;
  bestDir: SortDir;
}

export const RANK_METRIC_COLS: readonly RankColMeta[] = [
  { col: 'hp', shortLabel: '生命', fullLabel: '生命值', championLabel: '生命最高', bestDir: 'desc' },
  { col: 'atk', shortLabel: '攻击', fullLabel: '攻击力', championLabel: '攻击最高', bestDir: 'desc' },
  { col: 'rof', shortLabel: '间隔', unitLabel: '秒', fullLabel: '攻击间隔（秒）', championLabel: '间隔最短', bestDir: 'asc' },
  { col: 'dps', shortLabel: '裸 DPS', fullLabel: '裸 DPS（攻击 ÷ 间隔）', championLabel: '裸 DPS 最高', bestDir: 'desc' },
  { col: 'ma', shortLabel: '近甲', fullLabel: '近战护甲', championLabel: '近甲最高', bestDir: 'desc' },
  { col: 'pa', shortLabel: '远甲', fullLabel: '远程护甲', championLabel: '远甲最高', bestDir: 'desc' },
  { col: 'rng', shortLabel: '射程', fullLabel: '射程', championLabel: '射程最远', bestDir: 'desc' },
  { col: 'spd', shortLabel: '移速', fullLabel: '移动速度', championLabel: '移速最快', bestDir: 'desc' },
  { col: 'totalCost', shortLabel: '总价', fullLabel: '有效总价', championLabel: '总价最低', bestDir: 'asc' },
  { col: 'gold', shortLabel: '黄金', fullLabel: '折后黄金', championLabel: '黄金最少', bestDir: 'asc' },
  { col: 'bt', shortLabel: '训练', unitLabel: '秒', fullLabel: '训练时间（秒）', championLabel: '训练最快', bestDir: 'asc' },
] as const;

export const RANK_COL_META_BY_KEY: Readonly<Record<RankMetricCol, RankColMeta>> = Object.fromEntries(
  RANK_METRIC_COLS.map((item) => [item.col, item]),
) as Record<RankMetricCol, RankColMeta>;

/** 各指标精确格式化（hp 复用 domain/hpFormat，总价与黄金保留至多一位小数，攻/射程至多两位小数）。 */
export function formatRankMetric(col: RankMetricCol, value: number | null): string {
  if (value === null || !Number.isFinite(value)) return '—';
  if (col === 'hp') return formatHp(value);
  if (col === 'atk' || col === 'rng') return fmtTrim(value, 2);
  if (col === 'rof' || col === 'dps' || col === 'spd') return value.toFixed(2);
  if (col === 'ma' || col === 'pa') return String(Math.round(value));
  if (col === 'totalCost' || col === 'gold') return fmtTrim(value, 1);
  return value.toFixed(1);
}

/** 按表格展示精度量化指标（直接与 formatRankMetric 同源），确保排序、并列判定、绿标高亮与展示数字 100% 一致。 */
export function quantizeRankMetric(col: RankMetricCol, value: number): number {
  if (!Number.isFinite(value)) return 0;
  const parsed = Number(formatRankMetric(col, value));
  return Number.isFinite(parsed) && !Object.is(parsed, -0) ? parsed : 0;
}
