import { describe, expect, it } from 'vitest';
import { civs } from '../../src/data';
import {
  calculateEcoPayoff,
  DEFAULT_PAYOFF,
  freePayoffTechs,
  PAYOFF_BASELINE,
  PAYOFF_TARGETS,
  payoffAvailable,
  type EcoPayoffConfig,
} from '../../src/domain/ecoPayoff';
import { evaluateFarmFoodForKnown } from '../../src/domain/foodAmountFacts';
import { formatClock } from '../../src/domain/formatTime';
import { fmtClock } from '../../src/domain/realCost';
import { evaluateTechPreviewTools } from '../../src/features/techs/logic/techPreviewTools';
import { CORE_CATALOG as ctx } from './helpers/coreContext';

const plan = (values: Partial<EcoPayoffConfig> = {}): EcoPayoffConfig => ({
  ...DEFAULT_PAYOFF,
  known: [],
  workers: { ...DEFAULT_PAYOFF.workers },
  ...values,
});
const run = (values: Partial<EcoPayoffConfig> = {}) => calculateEcoPayoff(ctx, plan(values));

describe('推车、农田系列科技与科技侧栏预览矩阵 (issue 2614)', () => {
  it('全 56 国 12 项通用目标可达、免费与勃艮第提前时代门控', () => {
    expect(PAYOFF_TARGETS).toHaveLength(12);
    expect(PAYOFF_BASELINE).toHaveLength(12);

    // 勃艮第提前一时代解锁：14/213 黑暗、13/249 封建、12 城堡
    const burgDark = payoffAvailable(ctx, { civ: 'Burgundians', age: 1 }).map((t) => t.id);
    const burgFeudal = payoffAvailable(ctx, { civ: 'Burgundians', age: 2 }).map((t) => t.id);
    const burgCastle = payoffAvailable(ctx, { civ: 'Burgundians', age: 3 }).map((t) => t.id);
    expect([burgDark.includes(14), burgDark.includes(213), burgFeudal.includes(13), burgFeudal.includes(249), burgCastle.includes(12)]).toEqual([
      true, true, true, true, true,
    ]);

    // 法兰克免费 14/13/12；维京免费 213/249；缅甸免费伐木；波希米亚免费采矿
    expect([...freePayoffTechs(ctx, { civ: 'Franks', age: 2 })].sort((a, b) => a - b)).toEqual([14]);
    expect([...freePayoffTechs(ctx, { civ: 'Franks', age: 3 })].sort((a, b) => a - b)).toEqual([13, 14]);
    expect([...freePayoffTechs(ctx, { civ: 'Franks', age: 4 })].sort((a, b) => a - b)).toEqual([12, 13, 14]);
    expect(run({ civ: 'Franks', age: 4, target: 12, known: [14, 13] }).state).toBe('free');
    expect([...freePayoffTechs(ctx, { civ: 'Vikings', age: 3 })].sort((a, b) => a - b)).toEqual([213, 249]);
    expect([...freePayoffTechs(ctx, { civ: 'Burmese', age: 4 })].sort((a, b) => a - b)).toEqual([202, 203, 221]);
    expect([...freePayoffTechs(ctx, { civ: 'Bohemians', age: 4 })].sort((a, b) => a - b)).toEqual([55, 182, 278, 279]);

    // 契丹无 14/13/12；全 56 国 213/249 与 14/13/12 分桶锁死
    for (const id of [14, 13, 12]) {
      expect(run({ civ: 'Khitans', age: 4, target: id }).state).toBe('invalid');
    }
    const countBuckets = (target: number, age: number, known: number[], workers: EcoPayoffConfig['workers']) => {
      const counts = { estimated: 0, blocked: 0, free: 0, invalid: 0 };
      for (const c of civs) {
        const r = run({ civ: c.en, age, target, known, workers, farmTiles: 1 });
        if (r.state === 'invalid') counts.invalid++;
        else if (r.state === 'free') counts.free++;
        else if (r.precision === 'blocked') counts.blocked++;
        else counts.estimated++;
      }
      return counts;
    };
    const wWheel213 = { Food: '15', Wood: '8', Gold: '0', Stone: '0' };
    const wWheel249 = { Food: '20', Wood: '10', Gold: '0', Stone: '0' };
    const wFarm = { Food: '15', Wood: '0', Gold: '0', Stone: '0' };
    expect(countBuckets(213, 2, [], wWheel213)).toEqual({ estimated: 52, blocked: 3, free: 1, invalid: 0 });
    expect(countBuckets(249, 3, [213], wWheel249)).toEqual({ estimated: 52, blocked: 3, free: 1, invalid: 0 });
    expect(countBuckets(14, 2, [], wFarm)).toEqual({ estimated: 52, blocked: 2, free: 1, invalid: 1 });
    expect(countBuckets(13, 3, [14], wFarm)).toEqual({ estimated: 51, blocked: 3, free: 1, invalid: 1 });
    expect(countBuckets(12, 4, [14, 13], wFarm)).toEqual({ estimated: 33, blocked: 2, free: 1, invalid: 20 });
  });

  it('推车 213/249 实算：波斯 TC workRate、葡萄牙、越南、印度斯坦折价与 0 格农田提示', () => {
    const w15 = { Food: '15', Wood: '8', Gold: '0', Stone: '0' };
    const w20 = { Food: '20', Wood: '8', Gold: '0', Stone: '0' };
    const w20_10 = { Food: '20', Wood: '10', Gold: '0', Stone: '0' };

    const br213 = run({ civ: 'Britons', age: 2, target: 213, workers: w15 });
    expect([br213.precision, br213.time, fmtClock(br213.balance!)]).toEqual(['estimated', 75, '9:41']);
    expect(br213.balance).toBeCloseTo(581.89, 2);
    expect(br213.tcOccupancy?.forgoneVillagers).toBeCloseTo(3, 4);
    expect(br213.tcOccupancy?.netLabourEquivalentVillagers).toBeCloseTo(1.06, 2);

    const br213_20 = run({ civ: 'Britons', age: 2, target: 213, workers: w20 });
    expect([fmtClock(br213_20.balance!), br213_20.tcOccupancy?.netLabourEquivalentVillagers]).toEqual(['8:31', expect.closeTo(1.24, 2)]);

    const br249 = run({ civ: 'Britons', age: 3, target: 249, known: [213], workers: w20_10 });
    expect([fmtClock(br249.balance!), br249.tcOccupancy?.forgoneVillagers, br249.tcOccupancy?.netLabourEquivalentVillagers]).toEqual([
      '15:16', expect.closeTo(2.2, 4), expect.closeTo(1.44, 2),
    ]);

    const per213 = run({ civ: 'Persians', age: 2, target: 213, workers: w15 });
    const per249 = run({ civ: 'Persians', age: 3, target: 249, known: [213], workers: w20_10 });
    expect([per213.time, per213.tcOccupancy?.forgoneVillagers, fmtClock(per213.balance!)]).toEqual([expect.closeTo(68.18, 2), expect.closeTo(3, 4), '9:35']);
    expect([per249.time, per249.tcOccupancy?.forgoneVillagers, fmtClock(per249.balance!)]).toEqual([expect.closeTo(47.83, 2), expect.closeTo(2.2, 4), '15:09']);

    const pt213 = run({ civ: 'Portuguese', age: 2, target: 213, workers: w15 });
    const pt249 = run({ civ: 'Portuguese', age: 3, target: 249, known: [213], workers: w20_10 });
    expect([pt213.time, pt213.tcOccupancy?.forgoneVillagers, fmtClock(pt213.balance!)]).toEqual([60, expect.closeTo(2.4, 4), '9:26']);
    expect([pt249.time, pt249.tcOccupancy?.forgoneVillagers, fmtClock(pt249.balance!)]).toEqual([44, expect.closeTo(1.76, 4), '15:05']);

    const vn213 = run({ civ: 'Vietnamese', age: 2, target: 213, workers: w15 });
    const vn249 = run({ civ: 'Vietnamese', age: 3, target: 249, known: [213], workers: w20_10 });
    expect([vn213.time, vn213.tcOccupancy?.forgoneVillagers, fmtClock(vn213.balance!)]).toEqual([37.5, expect.closeTo(1.5, 4), '6:28']);
    expect([vn249.time, vn249.tcOccupancy?.forgoneVillagers, fmtClock(vn249.balance!)]).toEqual([27.5, expect.closeTo(1.1, 4), '7:38']);

    const hind213 = run({ civ: 'Hindustanis', age: 2, target: 213, workers: w15 });
    expect([hind213.tcOccupancy?.villagerFoodCost, hind213.tcOccupancy?.equivalentVillagerFood]).toEqual([43.5, expect.closeTo(130.5, 2)]);

    const zeroFarm = run({ civ: 'Britons', age: 2, target: 213, workers: w15, farmTiles: 0 });
    expect(zeroFarm.tcOccupancy?.farmZeroWarning).toBe(true);
    expect(run({ civ: 'Britons', age: 2, target: 213, workers: { Food: '15', Wood: '0', Gold: '0', Stone: '0' }, farmTiles: 0 }).balance).toBeNull();
  });

  it('农田系 14/13/12 储量真源、拆项省木、条顿 36 木、越南纸币与零农夫', () => {
    // evaluateFarmFoodForKnown 直接校验（不列颠无轮作停在 375，拜占庭有轮作达 550）
    expect(evaluateFarmFoodForKnown(ctx, 'Britons', new Set([14, 13, 12])).value).toBe(375);
    expect(evaluateFarmFoodForKnown(ctx, 'Byzantines', new Set([14, 13, 12])).value).toBe(550);
    expect(evaluateFarmFoodForKnown(ctx, 'Sicilians', new Set([14, 13, 12])).value).toBe(1018.75);
    expect(evaluateFarmFoodForKnown(ctx, 'Chinese', new Set([14, 13])).value).toBe(412.5);
    expect(evaluateFarmFoodForKnown(ctx, 'Mayans', new Set([14])).status).toBe('pending');

    const w15 = { Food: '15', Wood: '0', Gold: '0', Stone: '0' };
    const br14 = run({ civ: 'Britons', age: 2, target: 14, workers: w15 });
    expect([br14.farmReseed?.immediateFoodGainPerMin, br14.farmReseed?.woodSavedPerMin, fmtClock(br14.balance!), formatClock(br14.farmReseed!.singleFarmLifespanSec, { hours: true, rounding: 'nearest' })]).toEqual([
      0, expect.closeTo(43.32, 2), '3:10', '6:14',
    ]);
    // 省木绝不混入伐木采集增量
    expect(br14.resources.find((r) => r.key === 'Wood')!.gainPerMinute).toBe(0);

    const br13 = run({ civ: 'Britons', age: 3, target: 13, known: [14], workers: w15 });
    expect([br13.farmReseed?.immediateFoodGainPerMin, br13.farmReseed?.woodSavedPerMin, fmtClock(br13.balance!), formatClock(br13.farmReseed!.singleFarmLifespanSec, { hours: true, rounding: 'nearest' })]).toEqual([
      expect.closeTo(4.53, 2), expect.closeTo(34.06, 2), '6:13', '8:49',
    ]);

    const byz12 = run({ civ: 'Byzantines', age: 4, target: 12, known: [14, 13], workers: w15 });
    expect([byz12.farmReseed?.immediateFoodGainPerMin, byz12.farmReseed?.woodSavedPerMin, fmtClock(byz12.balance!), formatClock(byz12.farmReseed!.singleFarmLifespanSec, { hours: true, rounding: 'nearest' })]).toEqual([
      0, expect.closeTo(21.67, 2), '20:03', '13:13',
    ]);

    const teu14 = run({ civ: 'Teutons', age: 2, target: 14, workers: w15 });
    expect([teu14.farmReseed?.farmWoodCost, teu14.farmReseed?.woodSavedPerMin, fmtClock(teu14.balance!)]).toEqual([36, expect.closeTo(25.99, 2), '5:04']);

    const sic12 = run({ civ: 'Sicilians', age: 4, target: 12, known: [14, 13], workers: w15 });
    expect([sic12.farmReseed?.beforeFoodAmount, sic12.farmReseed?.afterFoodAmount, fmtClock(sic12.balance!)]).toEqual([625, 1018.75, '27:05']);

    // 越南帝王零木费农田科技仍触发纸币告警
    const vn14 = run({ civ: 'Vietnamese', age: 4, target: 14, workers: w15 });
    expect([vn14.precision, vn14.omissions.some((o) => o.key === 'custom:vietnamese-paper-money')]).toEqual(['estimated', true]);
    expect(vn14.balance).toBeCloseTo(76.97, 2);

    // 零农夫门控
    const zeroF = run({ civ: 'Britons', age: 3, target: 13, known: [14], workers: { Food: '0', Wood: '0', Gold: '0', Stone: '0' } });
    expect([zeroF.farmReseed?.zeroFarmers, zeroF.balance]).toEqual([true, null]);
  });

  it('科技侧栏 evaluateTechPreviewTools 开放 213/249/14/13/12 并携带对应默认工人数', () => {
    const check = (id: number, civ: string, age: number, checked: number[] = []) =>
      evaluateTechPreviewTools({
        tech: ctx.core.techById[id]!,
        core: ctx.core,
        trees: ctx.trees,
        treesError: false,
        pickedCiv: civ,
        pickedAge: String(age),
        checkedPrereqs: new Set(checked),
      });
    const wb = check(213, 'Britons', 2).payoff;
    expect(wb.ready).toBe(true);
    expect(wb.href).toContain('food=10');
    expect(wb.href).toContain('wood=10');
    expect(wb.href).toContain('farm=1');

    const hc = check(14, 'Britons', 2).payoff;
    expect(hc.ready).toBe(true);
    expect(hc.href).toContain('food=10');
    expect(hc.href).toContain('wood=0');

    const gm = check(55, 'Byzantines', 2).payoff;
    expect(gm.href).toContain('gold=10');
    const sm = check(278, 'Byzantines', 2).payoff;
    expect(sm.href).toContain('stone=10');

    // 法兰克免费轮作 & 勃艮第黑暗 14/213
    expect(check(12, 'Franks', 4, [14, 13]).payoff.ready).toBe(false);
    expect(check(12, 'Franks', 4, [14, 13]).payoff.note).toContain('免费');
    expect(check(14, 'Burgundians', 1).payoff.ready).toBe(true);
    expect(check(213, 'Burgundians', 1).payoff.ready).toBe(true);
    expect(check(13, 'Britons', 3, []).payoff.ready).toBe(false);
  });
});
