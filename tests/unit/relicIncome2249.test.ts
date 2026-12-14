import { describe, expect, it } from 'vitest';
import raw from '../../data/game/relic_income.json';
import {
  calculateRelicIncome,
  newRelicIncomeConfig,
  validateRelicIncomeConfig,
  type RelicIncomeConfig,
  type RelicIncomeData,
} from '../../src/domain/relicIncome';
import {
  firstRelicErrorId,
  isRelicCountQuickValue,
  relicCountNumber,
  RELIC_COUNT_ERROR,
  RELIC_MINUTES_ERROR,
  RELIC_TARGET_ERROR,
  relicTimelineRows,
} from '../../src/features/relicIncome/relicIncomeView';

const data = raw as unknown as RelicIncomeData;
const config = (extra: Partial<RelicIncomeConfig> = {}): RelicIncomeConfig => ({ ...newRelicIncomeConfig(), ...extra });

describe('#2249 圣物收益输入与时间对照视图规则', () => {
  it.each([
    ['1', true],
    ['5', true],
    ['0', false],
    ['6', false],
    ['1.5', false],
    ['', false],
    ['1000001', false],
  ])('快捷件数与手填值%j只在合法且相等时选中', (count, expected) => {
    expect(isRelicCountQuickValue(count, count === '5' ? 5 : 1)).toBe(expected);
  });
  it('件数、时长与目标错误文案逐字对应到唯一字段', () => {
    expect(validateRelicIncomeConfig(config({ count: '1.5' }))).toEqual([RELIC_COUNT_ERROR]);
    expect(validateRelicIncomeConfig(config({ minutes: 'NaN' }))).toEqual([RELIC_MINUTES_ERROR]);
    expect(validateRelicIncomeConfig(config({ target: '-1' }))).toEqual([RELIC_TARGET_ERROR]);
    expect(firstRelicErrorId([RELIC_COUNT_ERROR])).toBe('relic-count');
    expect(firstRelicErrorId([RELIC_MINUTES_ERROR])).toBe('relic-minutes');
    expect(firstRelicErrorId([RELIC_TARGET_ERROR])).toBe('relic-target');
    expect(firstRelicErrorId(['大干道仅适用于印度斯坦。'])).toBe('relic-grand-trunk-road');
  });
  it('勃艮第 2 件 7.5 分钟时间对照按同一未取整速率计算并列终点', () => {
    const result = calculateRelicIncome(config({ civ: 'Burgundians', count: '2', minutes: '7.5', target: '100' }), data);
    expect(result.status).toBe('valid');
    expect(relicCountNumber(config({ count: '2' }).count)).toBe(2);
    expect(relicTimelineRows(result, 7.5)).toEqual([
      { time: 5, gold: 300, food: 200, end: false },
      { time: 7.5, gold: 450, food: 300, end: true },
    ]);
    expect(result.covered).toBe(60);
    expect(result.gap).toBe(40);
  });
  it('只取不超过所选时长的固定时点，升序去重且真实终点只标一次', () => {
    const result = calculateRelicIncome(config({ minutes: '30' }), data);
    expect(relicTimelineRows(result, 30).map((row) => [row.time, row.end])).toEqual([
      [5, false],
      [10, false],
      [15, false],
      [20, false],
      [25, false],
      [30, true],
    ]);
    const short = calculateRelicIncome(config({ minutes: '4' }), data);
    expect(relicTimelineRows(short, 4)).toEqual([{ time: 4, gold: 120, food: 0, end: true }]);
    const zero = calculateRelicIncome(config({ minutes: '0' }), data);
    expect(relicTimelineRows(zero, 0)).toEqual([{ time: 0, gold: 0, food: 0, end: true }]);
  });
});
