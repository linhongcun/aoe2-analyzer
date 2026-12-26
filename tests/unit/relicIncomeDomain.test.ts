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
  type RelicIncomeConfig,
  type RelicIncomeData,
} from '../../src/domain/relicIncome';
import {
  isRelicIncomeLegacyPath,
  RELIC_DASHBOARD_FALLBACK_PATH,
  RELIC_REDIRECT_ATHEISM_NOTICE,
  RELIC_REDIRECT_BARE_NOTICE,
  RELIC_REDIRECT_COUNT_NOTICE,
  RELIC_REDIRECT_GTR_NOTICE,
  RELIC_REDIRECT_INVALID_NOTICE,
  RELIC_REDIRECT_PRODUCTION_NOTICE,
  resolveLegacyRelicIncomeRedirect,
} from '../../src/domain/relicIncomeRedirect';

const data = raw as unknown as RelicIncomeData;
const config = (extra: Partial<RelicIncomeConfig> = {}): RelicIncomeConfig => ({ ...newRelicIncomeConfig(), ...extra });
const run = (extra: Partial<RelicIncomeConfig> = {}) => calculateRelicIncome(config(extra), data);

describe('圣物收益引擎、分享编解码与旧路由一步重定向契约', () => {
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
    const { carriers: _omit, ...legacyData } = data;
    void _omit;
    expect(validRelicIncomeData(legacyData)).toBe(true);
    expect(validRelicIncomeData({ ...data, carriers: { ...data.carriers!, warriorPriest: { ...data.carriers!.warriorPriest, effectiveTrainingBuildingByCiv: {} } } })).toBe(false);
    expect(data.carriers?.warriorPriest.effectiveTrainingBuildingByCiv).toEqual({ Armenians: 1806 });
  });

  it('严格分享链接、历史 a1/a2/a3 静默忽略与 resolveLegacyRelicIncomeRedirect 全分支（issue 2626）', () => {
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
    const shareUrl = new URL(relicIncomeShareUrl(config({ civ: 'Aztecs', count: '999999' }), 'https://linhongcun.github.io/aoe2-analyzer/?unrelated=1#/old'));
    expect([shareUrl.pathname, shareUrl.search, shareUrl.hash.startsWith('#/relic-income?')]).toEqual(['/aoe2-analyzer/', '', true]);
    expect(() => relicIncomeShareUrl(config({ target: '' }), shareUrl.href)).toThrow();

    // 路径标准化（尾斜线与大小写）
    for (const p of ['/relic-income', '/relic-income/', '/RELIC-INCOME', '/Relic-Income//']) {
      expect(isRelicIncomeLegacyPath(p), p).toBe(true);
    }
    for (const p of ['/garrison-healing', '/garrison', '/garrison-general', '/building/109']) {
      expect(isRelicIncomeLegacyPath(p), p).toBe(false);
    }

    // 1. 裸链
    expect(resolveLegacyRelicIncomeRedirect('')).toEqual({ kind: 'dashboard', to: RELIC_DASHBOARD_FALLBACK_PATH, notice: RELIC_REDIRECT_BARE_NOTICE });
    expect(resolveLegacyRelicIncomeRedirect('?')).toEqual({ kind: 'dashboard', to: RELIC_DASHBOARD_FALLBACK_PATH, notice: RELIC_REDIRECT_BARE_NOTICE });

    // 6. 确定性合法 v=1（含 0..20、前导零、32 位前导零、a1/a2/a3、无神论 one、印度斯坦大干道）
    expect(resolveLegacyRelicIncomeRedirect('?' + encodeRelicIncome(config({ civ: 'Burgundians', count: '0', atheism: 'none' })))).toEqual({
      kind: 'production',
      to: '/production?civ=Burgundians&age=3&sup=1&relics=0',
      notice: RELIC_REDIRECT_PRODUCTION_NOTICE,
    });
    expect(resolveLegacyRelicIncomeRedirect('?' + encodeRelicIncome(config({ civ: 'Burgundians', count: '0020', atheism: 'one' })))).toEqual({
      kind: 'production',
      to: '/production?civ=Burgundians&age=3&sup=1&relics=20&ath=1',
      notice: RELIC_REDIRECT_PRODUCTION_NOTICE,
    });
    const pad32 = '0'.repeat(31) + '2';
    expect(resolveLegacyRelicIncomeRedirect(`?v=1&civ=Burgundians&count=${pad32}&minutes=10&target=0&gtr=0&atheism=none`)).toMatchObject({
      kind: 'production',
      to: '/production?civ=Burgundians&age=3&sup=1&relics=2',
    });
    expect(resolveLegacyRelicIncomeRedirect(`?v=1&civ=Hindustanis&count=2&minutes=10&target=0&gtr=1&atheism=one&a1=Aztecs&a2=Franks`)).toEqual({
      kind: 'production',
      to: '/production?civ=Hindustanis&age=3&sup=1&relics=2&ath=1&techs=506&gtr=1',
      notice: RELIC_REDIRECT_PRODUCTION_NOTICE,
    });

    // 32/33 位长度上限：33 位拒收
    const pad33 = '0'.repeat(32) + '2';
    expect(resolveLegacyRelicIncomeRedirect(`?v=1&civ=Burgundians&count=${pad33}&minutes=10&target=0&gtr=0&atheism=none`)).toEqual({
      kind: 'dashboard',
      to: RELIC_DASHBOARD_FALLBACK_PATH,
      notice: RELIC_REDIRECT_COUNT_NOTICE,
    });

    // 4 类不确定/越界/损坏原因与优先序（3 -> 4 -> 5，混合异常不互吞）
    for (const a of ['unknown', 'changing', 'multiple'] as const) {
      expect(resolveLegacyRelicIncomeRedirect(`?v=1&civ=Burgundians&count=2&minutes=10&target=0&gtr=0&atheism=${a}`).notice).toBe(RELIC_REDIRECT_ATHEISM_NOTICE);
    }
    for (const badCount of ['-1', '1.5', '21']) {
      expect(resolveLegacyRelicIncomeRedirect(`?v=1&civ=Burgundians&count=${badCount}&minutes=10&target=0&gtr=0&atheism=none`).notice).toBe(RELIC_REDIRECT_COUNT_NOTICE);
    }
    expect(resolveLegacyRelicIncomeRedirect('?v=1&civ=Burgundians&count=2&minutes=10&target=0&gtr=1&atheism=none').notice).toBe(RELIC_REDIRECT_GTR_NOTICE);
    expect(resolveLegacyRelicIncomeRedirect('?v=2&civ=Burgundians&count=2&minutes=10&target=0&gtr=0&atheism=none').notice).toBe(RELIC_REDIRECT_INVALID_NOTICE);
    // 混合异常：atheism 不确定优先于 count 越界和 gtr 冲突
    expect(resolveLegacyRelicIncomeRedirect('?v=1&civ=Burgundians&count=21&minutes=10&target=0&gtr=1&atheism=unknown').notice).toBe(RELIC_REDIRECT_ATHEISM_NOTICE);
    // 混合异常：count 越界优先于 gtr 冲突
    expect(resolveLegacyRelicIncomeRedirect('?v=1&civ=Burgundians&count=21&minutes=10&target=0&gtr=1&atheism=none').notice).toBe(RELIC_REDIRECT_COUNT_NOTICE);
    // 非专项字段损坏优先于专项提示
    expect(resolveLegacyRelicIncomeRedirect('?v=1&civ=NoSuchCiv&count=21&minutes=10&target=0&gtr=1&atheism=unknown').notice).toBe(RELIC_REDIRECT_INVALID_NOTICE);
  });
});
