import { describe, expect, it } from 'vitest';
import raw from '../../data/game/relic_income.json';
import { civs } from '../../src/data';
import {
  calculateRelicIncome,
  decodeRelicIncome,
  encodeRelicIncome,
  hasLegacyRelicAllyParams,
  newRelicIncomeConfig,
  RELIC_ATHEISM_OPTIONS,
  RELIC_INPUT_MAX,
  RELIC_RESOURCES,
  relicIncomeShareUrl,
  validRelicIncomeData,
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
  relicResultDisplay,
  relicResultErrorText,
  relicTimelineRows,
  showRelicGrandTrunkRoad,
} from '../../src/features/relicIncome/relicIncomeView';

const data = raw as unknown as RelicIncomeData;
const config = (extra: Partial<RelicIncomeConfig> = {}): RelicIncomeConfig => ({ ...newRelicIncomeConfig(), ...extra });
const run = (extra: Partial<RelicIncomeConfig> = {}) => calculateRelicIncome(config(extra), data);

describe('圣物收益引擎、分享编解码与输入/时间对照视图', () => {
  it('56 文明数据审计、1v1 文明倍率/无神论对账、暂停态与目标覆盖/缺口', () => {
    expect([validRelicIncomeData(raw), data.meta.engineVerifiedInPinnedBuild, Object.keys(data.civs).sort()]).toEqual([true, false, civs.map((c) => c.en).sort()]);
    expect(run().resources.Gold).toEqual({ perMinute: 30, total: 300 });
    for (const c of civs) expect(run({ civ: c.en }).status).toBe('valid');
    for (const res of RELIC_RESOURCES) expect(run({ count: '0' }).resources[res]).toEqual({ perMinute: 0, total: 0 });
    expect([run({ minutes: '0', count: '2' }).resources.Gold, run({ count: '3', minutes: '2.5' }).resources.Gold]).toEqual([
      { perMinute: 60, total: 0 }, { perMinute: 90, total: 225 },
    ]);

    for (const [civ, gtr, gold, food] of [['Hindustanis', false, 30, 0], ['Hindustanis', true, 33, 0], ['Aztecs', false, 39.9, 0], ['Burgundians', false, 30, 20]] as const) {
      for (const atheism of ['none', 'one'] as const) {
        const r = run({ civ, grandTrunkRoad: gtr, atheism, count: '2', minutes: '10' });
        const mult = atheism === 'one' ? 0.5 : 1;
        expect(r.errors).toEqual([]);
        expect([r.resources.Gold.perMinute, r.resources.Food.perMinute]).toEqual([expect.closeTo(gold * 2 * mult, 4), expect.closeTo(food * 2 * mult, 8)]);
        for (const res of RELIC_RESOURCES) {
          const rows = r.sources.filter((x) => x.resource === res);
          expect(rows.reduce((s, x) => s + x.perMinute!, 0)).toBeCloseTo(r.resources[res].perMinute!, 8);
          expect(rows.reduce((s, x) => s + x.total!, 0)).toBeCloseTo(r.resources[res].total!, 8);
        }
      }
    }
    expect([run({ civ: 'Franks', grandTrunkRoad: true }).status, run({ civ: 'Lithuanians' }).resources.Gold.perMinute, run({ civ: 'Armenians', count: '2' }).resources.Gold.perMinute]).toEqual([
      'invalid', 30, 60,
    ]);
    expect([data.lithuanians.units.map((u) => u.id), data.lithuanians.extraRawTargets.map((u) => u.id)]).toEqual([[38, 283, 569, 1234, 1236], [1813]]);
    for (const n of [0, 1, 2, 3, 4, 5, 100]) expect(run({ civ: 'Lithuanians', count: String(n) }).lithuanian?.bonus).toBe(Math.min(n, 4));

    expect(RELIC_ATHEISM_OPTIONS).toEqual(['none', 'one', 'unknown', 'changing']);
    for (const atheism of ['multiple', 'unknown', 'changing'] as const) {
      const r = run({ civ: 'Aztecs', atheism, target: '100' });
      expect([r.status, r.errors, r.resources.Gold, r.resources.Wood, r.covered, r.gap]).toEqual([
        'paused', [], { perMinute: null, total: null }, { perMinute: 0, total: 0 }, null, null,
      ]);
    }
    expect([run({ target: '0' }).covered, run({ target: '100' }).covered, run({ target: '100' }).gap, run({ target: '20' }).gap, run({ count: '0', target: '100' }).gap]).toEqual([0, 30, 70, 0, 100]);

    for (const bad of ['', '-1', '0.5', 'NaN', 'Infinity', '1e3', '0x10', ' 1', '1000001']) expect(run({ count: bad }).status).toBe('invalid');
    const maxR = run({ civ: 'Hindustanis', grandTrunkRoad: true, count: String(RELIC_INPUT_MAX), minutes: String(RELIC_INPUT_MAX) });
    expect([maxR.status, Number.isFinite(maxR.resources.Gold.total), validRelicIncomeData({}), calculateRelicIncome(config(), { ...data, baseRates: { ...data.baseRates, Gold: NaN } }).status]).toEqual([
      'valid', true, false, 'invalid',
    ]);
    // Carriers validation (issue 2644): malformed carriers rejected, legacy snapshot without carriers still accepted
    const { carriers: _omit, ...legacyData } = data;
    void _omit;
    expect(validRelicIncomeData(legacyData)).toBe(true);
    expect(validRelicIncomeData({ ...data, carriers: { ...data.carriers!, warriorPriest: { ...data.carriers!.warriorPriest, effectiveTrainingBuildingByCiv: {} } } })).toBe(false);
    expect(data.carriers?.warriorPriest.effectiveTrainingBuildingByCiv).toEqual({ Armenians: 1806 });
  });

  it('严格分享链接、历史 a1/a2/a3 静默忽略、视图错误定位与时间对照行', () => {
    const c = config({ civ: 'Hindustanis', grandTrunkRoad: true, count: '7', minutes: '2.75', target: '100.5', atheism: 'unknown' });
    const enc = encodeRelicIncome(c);
    expect([enc.match(/(?:^|&)a[123]=/), hasLegacyRelicAllyParams('?' + enc), decodeRelicIncome('?' + enc)]).toEqual([null, false, { config: c, errors: [], structuralErrors: [] }]);

    const exp = config({ civ: 'Aztecs', count: '2', minutes: '10', target: '50', atheism: 'one' });
    const base = encodeRelicIncome(exp);
    for (const s of [`?${base}&a1=Aztecs&a2=Burgundians&a3=Franks`, `?${base}&a1=&a2=&a3=`, `?${base}&a2=OldDeletedCiv`]) {
      expect([hasLegacyRelicAllyParams(s), decodeRelicIncome(s)]).toEqual([true, { config: exp, errors: [], structuralErrors: [] }]);
    }
    for (const mut of [(s: string) => s + '&count=2', (s: string) => s + '&extra=1', (s: string) => s.replace('v=1', 'v=2'), (s: string) => s.replace('count=1&', ''), (s: string) => s + '&' + 'x'.repeat(8001)]) {
      expect(decodeRelicIncome(mut(encodeRelicIncome(config()))).structuralErrors.length).toBeGreaterThan(0);
    }
    const semBad = config({ count: '-3', minutes: '', target: 'NaN', civ: 'missing' });
    expect(decodeRelicIncome(encodeRelicIncome(semBad))).toMatchObject({ config: semBad, structuralErrors: [] });
    const shareUrl = new URL(relicIncomeShareUrl(config({ civ: 'Aztecs', count: '999999' }), 'https://linhongcun.github.io/aoe2-analyzer/?unrelated=1#/old'));
    expect([shareUrl.pathname, shareUrl.search, shareUrl.hash.startsWith('#/relic-income?')]).toEqual(['/aoe2-analyzer/', '', true]);
    expect(() => relicIncomeShareUrl(config({ target: '' }), shareUrl.href)).toThrow();

    // relicIncomeView
    for (const [cnt, want] of [['1', true], ['5', true], ['0', false], ['6', false], ['1.5', false], ['', false]] as const) {
      expect(isRelicCountQuickValue(cnt, cnt === '5' ? 5 : 1)).toBe(want);
    }
    expect([showRelicGrandTrunkRoad({ civ: 'Franks', grandTrunkRoad: false }), isRelicGrandTrunkRoadConflict({ civ: 'Franks', grandTrunkRoad: true }), showRelicGrandTrunkRoad({ civ: 'Hindustanis', grandTrunkRoad: false })]).toEqual([
      false, true, true,
    ]);
    for (const [sample, id, fTxt, rTxt] of [
      [config({ civ: 'Atlantis' }), 'relic-civ', RELIC_CIV_ERROR, '请重新选择本方文明。'],
      [config({ count: '-1' }), 'relic-count', RELIC_COUNT_ERROR, '请检查生效件数。'],
      [config({ minutes: '-1' }), 'relic-minutes', RELIC_MINUTES_ERROR, '请检查持续游戏分钟。'],
      [config({ target: '-1' }), 'relic-target', RELIC_TARGET_ERROR, '请检查每游戏分钟的目标黄金。'],
      [config({ civ: 'Franks', grandTrunkRoad: true }), 'relic-grand-trunk-road', RELIC_TRUNK_ERROR, '请取消大干道或改选印度斯坦。'],
      [config({ atheism: 'bad' as RelicAtheism }), 'relic-atheism', RELIC_ATHEISM_ERROR, '请重新选择对手无神论状态。'],
    ] as const) {
      const errs = validateRelicIncomeConfig(sample);
      expect([firstRelicErrorId(errs), relicErrorText(errs[0]!), relicResultErrorText(errs)]).toEqual([id, fTxt, rTxt]);
    }
    expect([relicErrorText('未知'), relicResultErrorText([])]).toEqual([RELIC_FALLBACK_ERROR, RELIC_FALLBACK_ERROR]);

    const bg = calculateRelicIncome(config({ civ: 'Burgundians', count: '2', minutes: '7.5', target: '100' }), data);
    expect([relicCountNumber('2'), bg.covered, bg.gap, relicTimelineRows(bg, 7.5)]).toEqual([
      2, 60, 40, [{ time: 5, gold: 300, food: 200, end: false }, { time: 7.5, gold: 450, food: 300, end: true }],
    ]);
    expect(relicTimelineRows(calculateRelicIncome(config({ minutes: '30' }), data), 30).map((r) => [r.time, r.end])).toEqual([
      [5, false], [10, false], [15, false], [20, false], [25, false], [30, true],
    ]);
    expect([relicTimelineRows(calculateRelicIncome(config({ minutes: '4' }), data), 4), relicTimelineRows(calculateRelicIncome(config({ minutes: '0' }), data), 0)]).toEqual([
      [{ time: 4, gold: 120, food: 0, end: true }], [{ time: 0, gold: 0, food: 0, end: true }],
    ]);
    expect(relicTimelineRows(calculateRelicIncome(config({ minutes: '36' }), data), 36).map((r) => [r.time, r.end])).toEqual([
      [5, false], [10, false], [15, false], [20, false], [25, false], [30, false], [36, true],
    ]);
  });

  it('按有效原始食物速率与黄金目标独立判断四组合、零值、微小非零与冲突恢复态', () => {
    // 四组合与恰好/超额覆盖
    expect(relicResultDisplay(run())).toEqual({ hasFood: false, hasTarget: false, targetCovered: false, targetStatusLabel: '每游戏分钟' });
    expect(relicResultDisplay(run({ count: '2', target: '100' }))).toEqual({ hasFood: false, hasTarget: true, targetCovered: false, targetStatusLabel: '每游戏分钟' });
    expect(relicResultDisplay(run({ count: '2', target: '60' }))).toEqual({ hasFood: false, hasTarget: true, targetCovered: true, targetStatusLabel: '每游戏分钟 · 已覆盖' });
    expect(relicResultDisplay(run({ civ: 'Burgundians', count: '2', target: '0' }))).toEqual({ hasFood: true, hasTarget: false, targetCovered: false, targetStatusLabel: '每游戏分钟' });
    expect(relicResultDisplay(run({ civ: 'Burgundians', count: '2', target: '100' }))).toEqual({ hasFood: true, hasTarget: true, targetCovered: false, targetStatusLabel: '每游戏分钟' });
    expect(relicResultDisplay(run({ civ: 'Burgundians', count: '2', target: '60' }))).toEqual({ hasFood: true, hasTarget: true, targetCovered: true, targetStatusLabel: '每游戏分钟 · 已覆盖' });
    expect(relicResultDisplay(run({ civ: 'Burgundians', count: '2', target: '40' }))).toEqual({ hasFood: true, hasTarget: true, targetCovered: true, targetStatusLabel: '每游戏分钟 · 已覆盖' });

    // 0 件与 0 分钟
    const bgZeroCount = run({ civ: 'Burgundians', count: '0', target: '100' });
    expect([bgZeroCount.resources.Gold.perMinute, bgZeroCount.resources.Food.perMinute, bgZeroCount.gap, relicResultDisplay(bgZeroCount)]).toEqual([
      0, 0, 100, { hasFood: false, hasTarget: true, targetCovered: false, targetStatusLabel: '每游戏分钟' },
    ]);
    const bgZeroMin = run({ civ: 'Burgundians', count: '2', minutes: '0', target: '100' });
    expect([bgZeroMin.resources.Gold, bgZeroMin.resources.Food, bgZeroMin.gap, relicResultDisplay(bgZeroMin), relicTimelineRows(bgZeroMin, 0)]).toEqual([
      { perMinute: 60, total: 0 },
      { perMinute: 40, total: 0 },
      40,
      { hasFood: true, hasTarget: true, targetCovered: false, targetStatusLabel: '每游戏分钟' },
      [{ time: 0, gold: 0, food: 0, end: true }],
    ]);

    // 微小非零严禁因显示舍入被误判为零或已覆盖
    const bgTinyMin = run({ civ: 'Burgundians', count: '2', minutes: '0.00001', target: '60.001' });
    expect(bgTinyMin.resources.Gold.total).toBeCloseTo(0.0006, 10);
    expect(bgTinyMin.resources.Food.total).toBeCloseTo(0.0004, 10);
    expect(bgTinyMin.covered).toBe(60);
    expect(bgTinyMin.gap).toBeCloseTo(0.001, 10);
    expect(relicResultDisplay(bgTinyMin)).toEqual({ hasFood: true, hasTarget: true, targetCovered: false, targetStatusLabel: '每游戏分钟' });

    const bgNearZeroGap = run({ civ: 'Burgundians', count: '2', target: '60.0001' });
    expect(Math.round((bgNearZeroGap.covered! / bgNearZeroGap.target!) * 100)).toBe(100);
    expect(bgNearZeroGap.gap).toBeGreaterThan(0);
    expect(relicResultDisplay(bgNearZeroGap).targetCovered).toBe(false);

    const frTinyTarget = run({ target: '0.001' });
    expect([frTinyTarget.target, frTinyTarget.covered, frTinyTarget.gap, relicResultDisplay(frTinyTarget)]).toEqual([
      0.001, 0.001, 0, { hasFood: false, hasTarget: true, targetCovered: true, targetStatusLabel: '每游戏分钟 · 已覆盖' },
    ]);

    // 大干道与无神论全程生效修复态
    const hind = run({ civ: 'Hindustanis', count: '2', minutes: '10', target: '100', grandTrunkRoad: true, atheism: 'none' });
    expect([hind.resources.Gold.perMinute, hind.resources.Gold.total, hind.resources.Food, hind.covered, hind.gap, relicResultDisplay(hind).hasFood]).toEqual([
      expect.closeTo(66, 4), expect.closeTo(660, 3), { perMinute: 0, total: 0 }, expect.closeTo(66, 4), expect.closeTo(34, 4), false,
    ]);
    const bgAtheism = run({ civ: 'Burgundians', count: '2', minutes: '10', target: '100', grandTrunkRoad: false, atheism: 'one' });
    expect([bgAtheism.resources.Gold, bgAtheism.resources.Food, bgAtheism.covered, bgAtheism.gap, relicResultDisplay(bgAtheism).hasFood]).toEqual([
      { perMinute: 30, total: 300 }, { perMinute: 20, total: 200 }, 30, 70, true,
    ]);

    // 暂停与非法态绝不输出有效态展示标记
    for (const nonValid of [run({ atheism: 'unknown' }), run({ atheism: 'changing' }), run({ atheism: 'multiple' }), run({ count: '-1' })]) {
      expect(relicResultDisplay(nonValid)).toEqual({ hasFood: false, hasTarget: false, targetCovered: false, targetStatusLabel: '每游戏分钟' });
    }
  });
});
