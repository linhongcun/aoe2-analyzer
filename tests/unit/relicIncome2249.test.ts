import { describe, expect, it } from 'vitest';
import raw from '../../data/game/relic_income.json';
import { civs } from '../../src/data';
import {
  calculateRelicIncome,
  newRelicIncomeConfig,
  validateRelicIncomeConfig,
  type RelicAtheism,
  type RelicIncomeConfig,
  type RelicIncomeData,
} from '../../src/domain/relicIncome';
import {
  firstRelicErrorId,
  isRelicCountQuickValue,
  isRelicGrandTrunkRoadConflict,
  RELIC_ATHEISM_ERROR,
  RELIC_CIV_ERROR,
  RELIC_COUNT_ERROR,
  RELIC_FALLBACK_ERROR,
  RELIC_MINUTES_ERROR,
  RELIC_TARGET_ERROR,
  RELIC_TRUNK_ERROR,
  relicCountNumber,
  relicErrorText,
  relicResultErrorText,
  relicTimelineRows,
  showRelicGrandTrunkRoad,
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
  it('大干道仅对印度斯坦或已勾选冲突态显示，非印度斯坦常规态隐藏', () => {
    const nonHindustanis = civs.filter((c) => c.en !== 'Hindustanis');
    expect(nonHindustanis.length).toBe(civs.length - 1);
    for (const civ of nonHindustanis) {
      expect(showRelicGrandTrunkRoad({ civ: civ.en, grandTrunkRoad: false })).toBe(false);
      expect(isRelicGrandTrunkRoadConflict({ civ: civ.en, grandTrunkRoad: false })).toBe(false);
      expect(showRelicGrandTrunkRoad({ civ: civ.en, grandTrunkRoad: true })).toBe(true);
      expect(isRelicGrandTrunkRoadConflict({ civ: civ.en, grandTrunkRoad: true })).toBe(true);
    }
    expect(showRelicGrandTrunkRoad({ civ: 'Hindustanis', grandTrunkRoad: false })).toBe(true);
    expect(isRelicGrandTrunkRoadConflict({ civ: 'Hindustanis', grandTrunkRoad: false })).toBe(false);
    expect(showRelicGrandTrunkRoad({ civ: 'Hindustanis', grandTrunkRoad: true })).toBe(true);
    expect(isRelicGrandTrunkRoadConflict({ civ: 'Hindustanis', grandTrunkRoad: true })).toBe(false);
  });
  it('六类字段与未知错误按规格转为行内提示、结果说明与首错目标', () => {
    const cases = [
      [config({ civ: 'Atlantis' }), 'relic-civ', RELIC_CIV_ERROR, '请重新选择本方文明。'],
      [config({ count: '-1' }), 'relic-count', RELIC_COUNT_ERROR, '请检查生效件数。'],
      [config({ minutes: '-1' }), 'relic-minutes', RELIC_MINUTES_ERROR, '请检查持续游戏分钟。'],
      [config({ target: '-1' }), 'relic-target', RELIC_TARGET_ERROR, '请检查每游戏分钟的目标黄金。'],
      [config({ civ: 'Franks', grandTrunkRoad: true }), 'relic-grand-trunk-road', RELIC_TRUNK_ERROR, '请取消大干道或改选印度斯坦。'],
      [config({ atheism: 'bad' as RelicAtheism }), 'relic-atheism', RELIC_ATHEISM_ERROR, '请重新选择对手无神论状态。'],
    ] as const;
    for (const [sample, expectedId, expectedFieldText, expectedResultText] of cases) {
      const errors = validateRelicIncomeConfig(sample);
      expect(errors).toHaveLength(1);
      expect(firstRelicErrorId(errors)).toBe(expectedId);
      expect(relicErrorText(errors[0]!)).toBe(expectedFieldText);
      expect(relicResultErrorText(errors)).toBe(expectedResultText);
      expect(relicErrorText(errors[0]!)).not.toContain('切回');
      expect(relicResultErrorText(errors)).not.toContain('切回');
    }
    expect(firstRelicErrorId(['未知错误'])).toBe('relic-civ');
    expect(relicErrorText('未知错误')).toBe(RELIC_FALLBACK_ERROR);
    expect(relicResultErrorText(['未知错误'])).toBe(RELIC_FALLBACK_ERROR);
    expect(relicResultErrorText([])).toBe(RELIC_FALLBACK_ERROR);
  });
  it('复合错误按校验顺序逐项定位首错，修正前项后推进到后项', () => {
    const allBad = validateRelicIncomeConfig(
      config({ civ: 'BadCiv', count: '-1', minutes: '-1', target: '-1', grandTrunkRoad: true, atheism: 'bad' as RelicAtheism }),
    );
    expect(allBad.map((err) => firstRelicErrorId([err]))).toEqual([
      'relic-civ',
      'relic-count',
      'relic-minutes',
      'relic-target',
      'relic-grand-trunk-road',
      'relic-atheism',
    ]);
    const countAndTrunk = validateRelicIncomeConfig(config({ civ: 'Franks', count: '-1', grandTrunkRoad: true }));
    expect(firstRelicErrorId(countAndTrunk)).toBe('relic-count');
    expect(relicResultErrorText(countAndTrunk)).toBe('请检查生效件数。');
    const trunkOnly = validateRelicIncomeConfig(config({ civ: 'Franks', count: '1', grandTrunkRoad: true }));
    expect(firstRelicErrorId(trunkOnly)).toBe('relic-grand-trunk-road');
    expect(relicResultErrorText(trunkOnly)).toBe('请取消大干道或改选印度斯坦。');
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
