import type { RelicAtheism, RelicIncomeConfig, RelicIncomeResult } from '../../domain/relicIncome';

export const RELIC_COUNT_ERROR = '圣物数量须为 0–1000000 的整数。';
export const RELIC_MINUTES_ERROR = '持续时长须为 0–1000000 的有限游戏分钟。';
export const RELIC_TARGET_ERROR = '目标金耗须为 0–1000000 的有限数。';
export const RELIC_CIV_ERROR = '文明不存在，请重新选择。';
export const RELIC_TRUNK_ERROR = '当前文明无法研究大干道。';
export const RELIC_ATHEISM_ERROR = '无神论状态无效，请重新选择。';
export const RELIC_FALLBACK_ERROR = '请检查圣物条件。';

export function showRelicGrandTrunkRoad(config: Pick<RelicIncomeConfig, 'civ' | 'grandTrunkRoad'>): boolean {
  return config.civ === 'Hindustanis' || config.grandTrunkRoad === true;
}

export function isRelicGrandTrunkRoadConflict(config: Pick<RelicIncomeConfig, 'civ' | 'grandTrunkRoad'>): boolean {
  return config.civ !== 'Hindustanis' && config.grandTrunkRoad === true;
}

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

const FIELD_ERROR_TEXT: Record<RelicFieldKey, string> = {
  civ: RELIC_CIV_ERROR,
  count: RELIC_COUNT_ERROR,
  minutes: RELIC_MINUTES_ERROR,
  target: RELIC_TARGET_ERROR,
  grandTrunkRoad: RELIC_TRUNK_ERROR,
  atheism: RELIC_ATHEISM_ERROR,
  other: RELIC_FALLBACK_ERROR,
};

const RESULT_ERROR_TEXT: Record<RelicFieldKey, string> = {
  civ: '请重新选择本方文明。',
  count: '请检查生效件数。',
  minutes: '请检查持续游戏分钟。',
  target: '请检查每游戏分钟的目标黄金。',
  grandTrunkRoad: '请取消大干道或改选印度斯坦。',
  atheism: '请重新选择对手无神论状态。',
  other: RELIC_FALLBACK_ERROR,
};

export function relicErrorText(message: string): string {
  return FIELD_ERROR_TEXT[relicFieldForError(message)];
}

export function relicResultErrorText(errors: readonly string[]): string {
  return RESULT_ERROR_TEXT[relicFieldForError(errors[0] ?? '')];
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

export interface RelicResultDisplay {
  hasFood: boolean;
  hasTarget: boolean;
  targetCovered: boolean;
  targetStatusLabel: string;
}

export function relicResultDisplay(result: RelicIncomeResult): RelicResultDisplay {
  const valid = result.status === 'valid';
  const hasFood = valid && result.resources.Food.perMinute !== null && result.resources.Food.perMinute > 0;
  const hasTarget = valid && result.target !== null && result.target > 0;
  const targetCovered = hasTarget && result.gap === 0;
  return {
    hasFood,
    hasTarget,
    targetCovered,
    targetStatusLabel: targetCovered ? '每游戏分钟 · 已覆盖' : '每游戏分钟',
  };
}
