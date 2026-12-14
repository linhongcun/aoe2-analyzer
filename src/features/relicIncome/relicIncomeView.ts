import type { RelicAtheism, RelicIncomeConfig, RelicIncomeResult } from '../../domain/relicIncome';

export const RELIC_COUNT_ERROR = '圣物数量须为 0–1000000 的整数。';
export const RELIC_MINUTES_ERROR = '持续时长须为 0–1000000 的有限游戏分钟。';
export const RELIC_TARGET_ERROR = '目标金耗须为 0–1000000 的有限数。';

export const relicAtheismNames: Record<RelicAtheism, string> = {
  none: '未生效（默认假设）',
  one: '对手已研究，全期间生效',
  multiple: '旧链接含多个来源（已暂停）',
  unknown: '是否生效未知',
  changing: '期间生效状态变化',
};

export const relicAtheismSummary: Record<RelicAtheism, string> = {
  none: '假设无神论未生效',
  one: '无神论全程生效',
  multiple: '旧链接含多个无神论来源',
  unknown: '是否生效未知',
  changing: '无神论期间状态变化',
};

export type RelicFieldKey = 'civ' | 'count' | 'minutes' | 'target' | 'grandTrunkRoad' | 'atheism' | 'other';

export function relicFieldForError(message: string): RelicFieldKey {
  if (message.startsWith('文明')) return 'civ';
  if (message.startsWith('圣物数量')) return 'count';
  if (message.startsWith('持续时长')) return 'minutes';
  if (message.startsWith('目标金耗')) return 'target';
  if (message.startsWith('大干道')) return 'grandTrunkRoad';
  if (message.startsWith('无神论')) return 'atheism';
  return 'other';
}

export function relicFieldId(field: RelicFieldKey): string {
  return (
    {
      civ: 'relic-civ',
      count: 'relic-count',
      minutes: 'relic-minutes',
      target: 'relic-target',
      grandTrunkRoad: 'relic-grand-trunk-road',
      atheism: 'relic-atheism',
      other: 'relic-civ',
    } satisfies Record<RelicFieldKey, string>
  )[field];
}

export function relicErrorText(message: string): string {
  if (message.startsWith('大干道仅适用于')) return '请取消大干道，或切回印度斯坦。';
  return message;
}

export function firstRelicErrorId(errors: readonly string[]): string {
  return relicFieldId(relicFieldForError(errors[0] ?? ''));
}

export function isRelicCountQuickValue(count: string, quick: number): boolean {
  return /^\d+$/.test(count) && Number.isSafeInteger(Number(count)) && Number(count) === quick;
}

export const relicQuickSelected = isRelicCountQuickValue;

export interface RelicTimelinePoint {
  time: number;
  end: boolean;
}

export function relicTimelinePoints(minutes: number): RelicTimelinePoint[] {
  const fixed = [5, 10, 15, 20, 25, 30].filter((time) => time <= minutes);
  const values = [...fixed, minutes].filter((time, index, all) => Number.isFinite(time) && time >= 0 && all.indexOf(time) === index);
  values.sort((a, b) => a - b);
  return values.map((time) => ({ time, end: time === minutes }));
}

export interface RelicTimelineRow extends RelicTimelinePoint {
  gold: number;
  food: number;
}

export function relicTimelineRows(result: RelicIncomeResult, minutes: number): RelicTimelineRow[] {
  const gold = result.resources.Gold.perMinute;
  const food = result.resources.Food.perMinute;
  if (gold === null || food === null) return [];
  return relicTimelinePoints(minutes).map((point) => ({ ...point, gold: gold * point.time, food: food * point.time }));
}

export function relicConfigSummary(config: RelicIncomeConfig, civZh: string): string {
  return `${civZh} · ${config.count || '—'} 件 · ${config.minutes || '—'} 游戏分钟 · ${relicAtheismSummary[config.atheism] ?? '待确认'}`;
}

export function relicTargetNumber(value: string): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function relicCountNumber(value: string): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function relicMinutesNumber(value: string): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}
