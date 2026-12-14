import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import { loadTrees } from '../../src/data';
import { calculateSiege, decodeSiege, type SiegeResult } from '../../src/domain/siege';
import { calculateGarrisonHealing, DEFAULT_HEALING_CONFIG, type HealingComparison } from '../../src/domain/garrisonHealing';
import {
  describeSiegeIncomingSource,
  resolveSiegeInterval,
  siegeBarPercent,
  siegeSharePolicy,
  siegeTimeDelta,
} from '../../src/features/siege/siegeDisplay';
import {
  describeHealingIncomingSource,
  formatHealingSeconds,
  healingPausedHeadline,
  healingSharePolicy,
  healingTimeDelta,
} from '../../src/features/garrisonHealing/healingDisplay';

describe('Siege display helpers (#2247)', () => {
  it('computes relative time delta from raw seconds and bar percent with 0s empty', () => {
    expect(siegeTimeDelta(10, 25)).toEqual({ kind: 'faster', text: '快 15 秒', absDiff: 15 });
    expect(siegeTimeDelta(40, 25)).toEqual({ kind: 'slower', text: '慢 15 秒', absDiff: 15 });
    expect(siegeTimeDelta(25, 25)).toEqual({ kind: 'same', text: '用时相同', absDiff: 0 });
    expect(siegeTimeDelta(10, null)).toBeNull();

    expect(siegeBarPercent(0, 40)).toBe(0);
    expect(siegeBarPercent(40, 40)).toBe(100);
    expect(siegeBarPercent(20, 40)).toBe(50);
  });

  it('describes incoming raw query without guessing from canonical URL', async () => {
    const trees = await loadTrees();
    const catalog = { ...CORE, trees };
    const defaultCfg = decodeSiege('', catalog);
    expect(describeSiegeIncomingSource('', defaultCfg, '台')).toEqual({ text: '默认条件 · 双方均未选科技', adjusted: false });
    expect(describeSiegeIncomingSource('?bldg=82', defaultCfg, '台')).toEqual({ text: '只带入目标建筑，其余用默认值', adjusted: false });
    expect(describeSiegeIncomingSource('?unit=1258', defaultCfg, '台')).toEqual({ text: '只带入攻城单位，其余用默认值', adjusted: false });

    const clampedZero = decodeSiege('?n=0', catalog);
    expect(describeSiegeIncomingSource('?n=0', clampedZero, '台')).toEqual({ text: '旧链接已调整 · 数量采用 4 台', adjusted: true });

    const clampedMax = decodeSiege('?n=999999&budget=199', catalog);
    expect(describeSiegeIncomingSource('?n=999999&budget=199', clampedMax, '台')).toEqual({
      text: '旧链接已调整 · 数量采用 40 台，预算采用 1600 资',
      adjusted: true,
    });
  });

  it('enforces copy-policy split across valid, invalid drafts, untrainable/unbuildable, and reproducible unverified/unbreakable', () => {
    const ok: SiegeResult = { verified: true, damage: 142, hits: 9, gameSeconds: 40, realSeconds: 23.5, targetHp: 4800 };
    expect(siegeSharePolicy({ isCountInvalid: false, isBudgetInvalid: false, result: ok, ready: true }).mode).toBe('plan');
    expect(siegeSharePolicy({ isCountInvalid: true, isBudgetInvalid: false, result: ok, ready: true }).mode).toBe('disabled');
    expect(siegeSharePolicy({ isCountInvalid: false, isBudgetInvalid: true, result: ok, ready: true }).mode).toBe('disabled');

    const untrainable: SiegeResult = { verified: false, reason: '不可训练', code: 'untrainable' };
    expect(siegeSharePolicy({ isCountInvalid: false, isBudgetInvalid: false, result: untrainable, ready: true }).mode).toBe('disabled');

    const unbuildable: SiegeResult = { verified: false, reason: '不可建造', code: 'unbuildable' };
    expect(siegeSharePolicy({ isCountInvalid: false, isBudgetInvalid: false, result: unbuildable, ready: true }).mode).toBe('disabled');

    const unbreakable: SiegeResult = { verified: false, reason: '持续打不掉', code: 'unbreakable' };
    const condPolicy = siegeSharePolicy({ isCountInvalid: false, isBudgetInvalid: false, result: unbreakable, ready: true });
    expect(condPolicy.mode).toBe('conditions');
    expect(condPolicy.buttonLabel).toBe('复制条件');

    const unverified: SiegeResult = { verified: false, reason: '规则未核实' };
    expect(siegeSharePolicy({ isCountInvalid: false, isBudgetInvalid: false, result: unverified, ready: true }).mode).toBe('conditions');
  });

  it('resolves exact volley interval even on first-volley kills (hits === 1)', async () => {
    const trees = await loadTrees();
    const catalog = { ...CORE, trees };
    const ram = CORE.unitById[1258]!;
    const castle = CORE.buildingById[82]!;
    const cfg = decodeSiege('?unit=1258&n=40&bldg=82', catalog);
    const res = calculateSiege(ram, castle, 40, '', [], [], catalog, 3, 3, '');
    expect(res.verified).toBe(true);
    if (res.verified) {
      expect(res.hits).toBe(1);
      expect(res.gameSeconds).toBe(0);
      expect(resolveSiegeInterval(ram, castle, cfg, res, catalog)).toBe(5);
    }
  });
});

describe('Garrison Healing display helpers (#2247)', () => {
  it('formats tiny positive durations as 不足 0.01 游戏秒 while preserving legal 0 游戏秒', () => {
    expect(formatHealingSeconds(0, 'complete')).toBe('0 游戏秒');
    expect(formatHealingSeconds(0.001667, 'valid')).toBe('不足 0.01 游戏秒');
    expect(formatHealingSeconds(0.0049, 'valid')).toBe('不足 0.01 游戏秒');
    expect(formatHealingSeconds(0.005, 'valid')).toBe('0.01 游戏秒');
    expect(formatHealingSeconds(150, 'valid')).toBe('150 游戏秒');
    expect(formatHealingSeconds(12.5, 'valid')).toBe('12.5 游戏秒');
    expect(formatHealingSeconds(null, 'zero-rate')).toBe('待核实');
  });

  it('computes herbal comparison delta only when both sides are computable', () => {
    const side = (status: HealingComparison['status'], seconds: number | null): HealingComparison => ({
      status,
      reason: '',
      maxHp: 25,
      hpPerSecond: seconds === null ? null : 0.2,
      hpPerMinute: seconds === null ? null : 12,
      seconds,
    });
    expect(healingTimeDelta(side('valid', 12.5), side('valid', 75))).toEqual({ kind: 'faster', text: '快 62.5 秒' });
    expect(healingTimeDelta(side('valid', 75), side('valid', 12.5))).toEqual({ kind: 'slower', text: '慢 62.5 秒' });
    expect(healingTimeDelta(side('complete', 0), side('complete', 0))).toEqual({ kind: 'same', text: '用时相同' });
    expect(healingTimeDelta(side('valid', 0.001667), side('valid', 0.003))).toEqual({ kind: 'faster', text: '快 不足 0.01 秒' });
    expect(healingTimeDelta(side('ineligible', null), side('valid', 25))).toBeNull();
  });

  it('separates incoming source text and copy-policy for plan / conditions / disabled / locked', async () => {
    const trees = await loadTrees();
    const ctx = { core: CORE, trees };

    expect(describeHealingIncomingSource('')).toBe('默认条件 · 只算 1 名村民');
    expect(describeHealingIncomingSource('?from=building&b=82&civ=Britons')).toBe('带入建筑与文明，默认从 1 HP 恢复到上限');
    expect(describeHealingIncomingSource('?hv=1&b=82&civ=Britons&age=3&u=83&entry=enter&techs=&current=1&target=25')).toBe(
      '按链接带入条件 · 仅算 1 个驻留对象',
    );

    const validRes = calculateGarrisonHealing(ctx, DEFAULT_HEALING_CONFIG);
    expect(healingSharePolicy({ locked: false, result: validRes, config: DEFAULT_HEALING_CONFIG, hasCandidates: true, ready: true }).mode).toBe('plan');

    const overMaxCfg = { ...DEFAULT_HEALING_CONFIG, targetHp: '26' };
    const overMaxRes = calculateGarrisonHealing(ctx, overMaxCfg);
    expect(healingSharePolicy({ locked: false, result: overMaxRes, config: overMaxCfg, hasCandidates: true, ready: true }).mode).toBe('disabled');

    const zeroRateCfg = { ...DEFAULT_HEALING_CONFIG, buildingId: 49, unitId: 279, entry: 'created' as const };
    const zeroRateRes = calculateGarrisonHealing(ctx, zeroRateCfg);
    expect(zeroRateRes.status).toBe('zero-rate');
    const zeroPolicy = healingSharePolicy({ locked: false, result: zeroRateRes, config: zeroRateCfg, hasCandidates: true, ready: true });
    expect(zeroPolicy.mode).toBe('conditions');
    expect(zeroPolicy.buttonLabel).toBe('复制条件');

    const relicCfg = { ...DEFAULT_HEALING_CONFIG, buildingId: 104, unitId: 285, entry: 'deposit' as const };
    const relicRes = calculateGarrisonHealing(ctx, relicCfg);
    expect(healingSharePolicy({ locked: false, result: relicRes, config: relicCfg, hasCandidates: true, ready: true }).mode).toBe('conditions');
    expect(healingPausedHeadline('ineligible', 'deposit', true)).toBe('圣物可存放，但没有治疗资格。');
    expect(healingPausedHeadline('ineligible', 'enter', false)).toBe('当前建筑没有可用驻留单位，请更换建筑。');
  });
});
