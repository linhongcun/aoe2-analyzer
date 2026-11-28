import { describe, expect, it } from 'vitest';
import { loadTrees } from '../../src/data';
import { CORE } from '../../src/data/core';
import { armyResearchChoices, evaluateArmyCost } from '../../src/domain/armyCost';
import { armySupplyResearch, projectArmySupply } from '../../src/domain/armySupply';
import { ARMY_COST_DATA, emptyArmyCost } from '../../src/domain/armyCostConfig';
import { calculateProduction } from '../../src/domain/production';
import { encodeArmyCost } from '../../src/features/production/armyCostCodec';
import { armySupplyHref, decodeArmySupply, emptyArmySupply, encodeArmySupply } from '../../src/features/production/armySupplyCodec';
import { productionMode, selectedProductionMode } from '../../src/domain/productionMode';

const ctx = { core: CORE, trees: await loadTrees() };
const ledger = { ...emptyArmyCost('Goths', '4'), rows: [761, 359, 36].map((unit) => ({ unit, qty: '1' })) };
const setups = [
  { building: 12, count: '2', confirmed: true },
  { building: 12, count: '3', confirmed: true },
  { building: 49, count: '1', confirmed: true },
];
const plan = { ...emptyArmySupply(ledger), stance: 'plan' as const, planned: [16, 47], rows: setups };

describe('阵容账本的持续生产交接', () => {
  it('保留每个原形态和原数量，等待逐行产能与研究口径', () => {
    const draft = emptyArmySupply(ledger);
    expect(draft.rows).toEqual(ledger.rows.map(() => ({ building: 0, count: '', confirmed: false })));
    const result = projectArmySupply(ctx, ledger, draft);
    expect(result.rows.map((row) => row.original)).toEqual(ledger.rows);
    expect(result.rows[0]?.issue).toContain('无政府');
    expect(result.rows[1]?.buildings).toContain(12);
    expect(result.rows[2]?.issue).toContain('化学');
    expect(result.config).toBeNull();
    expect(armySupplyHref(emptyArmyCost())).toBeNull();
  });

  it('完成和计划分别核对；当前口径不可借用计划科技', () => {
    const research = armySupplyResearch(ctx, ledger);
    expect(research.completed).toEqual([]);
    expect(
      research.planned
        .filter((choice) => choice.supported)
        .map((choice) => choice.entry.id)
        .sort((a, b) => Number(a) - Number(b)),
    ).toEqual([16, 47]);
    const current = projectArmySupply(ctx, ledger, { ...plan, stance: 'current' });
    expect(current.rows.map((row) => row.buildings)).toEqual([[], [12], []]);
    expect(current.config).toBeNull();
    const completed = projectArmySupply(ctx, { ...ledger, done: ['t:16', 't:47'] }, { ...plan, stance: 'current', planned: [] });
    expect(completed.research.completed.filter((choice) => choice.supported).map((choice) => choice.entry.id)).toEqual([16, 47]);
    expect(completed.config?.techs).toEqual([16, 47]);
  });

  it('按选定研究、行和专用建筑计算固定示例；缺一项不出全阵容汇总', () => {
    const result = projectArmySupply(ctx, ledger, plan);
    expect(result.rows[0]?.buildings).toEqual([12]);
    expect(result.config?.rows).toEqual(ledger.rows.map(({ unit }, index) => ({ unit, building: setups[index]!.building, count: setups[index]!.count })));
    expect(result.config?.techs).toEqual([16, 47]);
    const supply = calculateProduction(ctx, result.config!);
    expect(supply.errors).toEqual([]);
    expect(supply.total).toBe(76);
    expect(supply.lines.map((row) => row.perMinute.toFixed(2))).toEqual(['9.00', '9.82', '1.07']);
    expect(projectArmySupply(ctx, ledger, { ...plan, planned: [47] }).config).toBeNull();
    expect(projectArmySupply(ctx, ledger, { ...plan, planned: [16, 47, 99999] }).invalidPlan).toBe(true);
    expect(projectArmySupply(ctx, ledger, { ...plan, rows: setups.map((row) => ({ ...row, confirmed: false })) }).config).toBeNull();
  });

  it('缺形态或不支持的地点逐行说明；保留其他设置和原账本', () => {
    const source = { ...ledger, rows: [ledger.rows[0]!, { unit: 999999, qty: '1' }, ledger.rows[2]!] };
    const result = projectArmySupply(ctx, source, plan);
    expect(result.rows).toHaveLength(3);
    expect(result.rows[1]?.issue).toBe('无法识别来源兵种形态。');
    expect(result.rows[2]?.issue).toBe('');
    expect(result.config).toBeNull();
    expect(source.rows[1]?.unit).toBe(999999);
    expect(projectArmySupply(ctx, ledger, { ...plan, rows: [{ ...setups[0]!, building: 82 }, ...setups.slice(1)] }).config).toBeNull();
  });

  it('新链接完整恢复原账本与独立供给设置；拒绝重复、过期和缺字段', () => {
    const source = { ...ledger, done: ['t:16'], targets: ['t:47'], rows: [{ unit: 761, qty: '4' }, ...ledger.rows.slice(1)] };
    const query = encodeArmySupply(source, plan);
    expect(productionMode('?' + query).kind).toBe('supply');
    expect(selectedProductionMode(productionMode(query))).toBe('legacy');
    expect(decodeArmySupply(query)).toEqual({ kind: 'valid', source, sourceQuery: encodeArmyCost(source), settings: plan });
    expect(decodeArmySupply(query + '&asv=1')).toMatchObject({ kind: 'invalid' });
    expect(decodeArmySupply(query + '&mode=army-cost')).toMatchObject({ kind: 'invalid' });
    for (const invalidPlan of [
      { ...plan, walk: 4.2 },
      { ...plan, farm: 0.1 },
      { ...plan, rows: [{ ...plan.rows[0]!, count: '123456789' }, ...plan.rows.slice(1)] },
    ]) {
      expect(decodeArmySupply(encodeArmySupply(source, invalidPlan))).toMatchObject({ kind: 'invalid', returnTo: '/production?' + encodeArmyCost(source) });
    }
    expect(productionMode('?asv=1').kind).toBe('supply');
    expect(decodeArmySupply('mode=army-supply&asv=1')).toMatchObject({ kind: 'invalid' });
    const stale = new URLSearchParams(query);
    stale.set('asSource', encodeArmyCost(source, 'old'));
    expect(ARMY_COST_DATA).not.toBe('old');
    expect(decodeArmySupply(stale.toString())).toEqual({
      kind: 'invalid',
      reason: '原账本数据版本已变化。请核对原账本后重新规划。',
      returnTo: '/production?' + encodeArmyCost(source, 'old'),
    });
    const unrelated = new URLSearchParams(query);
    unrelated.set('asSource', 'https://example.org/?' + encodeArmyCost(source));
    expect(decodeArmySupply(unrelated.toString())).toMatchObject({ kind: 'invalid' });
    expect(productionMode('?mode=army-cost&civ=Goths').kind).toBe('army');
    expect(productionMode('?civ=Goths&age=4').kind).toBe('legacy');
  });

  it('#1463 AC3：含布图马普（t:1380）的马普切账本在计划口径纳入后按折后单价重算并透传估算告警', () => {
    const source = {
      ...emptyArmyCost('Mapuche', '4'),
      rows: [
        { unit: 2568, qty: '20' },
        { unit: 2571, qty: '20' },
      ],
      targets: ['t:1380'],
    };
    const research = armySupplyResearch(ctx, source);
    expect(research.planned.find((choice) => choice.entry.id === 1380)?.supported).toBe(true);
    const mapucheRows = [
      { building: 82, count: '2', confirmed: true },
      { building: 87, count: '4', confirmed: true },
    ];
    const current = projectArmySupply(ctx, source, { ...emptyArmySupply(source), stance: 'current', rows: mapucheRows }, research);
    const planned = projectArmySupply(ctx, source, { ...emptyArmySupply(source), stance: 'plan', planned: [1380], rows: mapucheRows }, research);
    expect(current.config).not.toBeNull();
    expect(planned.config).not.toBeNull();
    const baseProd = calculateProduction(ctx, current.config!);
    const estProd = calculateProduction(ctx, planned.config!);
    expect(baseProd.errors).toEqual([]);
    expect(estProd.errors).toEqual([]);
    expect(estProd.lines[0]!.cost).toEqual({ Food: 55, Gold: 34 });
    expect(estProd.lines[0]!.applied).toContain('布图马普');
    expect(estProd.lines[1]!.cost).toEqual({ Wood: 42.5, Gold: 47 });
    expect(estProd.total).toBeLessThan(baseProd.total);
    expect(estProd.warnings).toContain('布图马普：已按可解码生产或费用效果计入；另含未解码资源或条件效果，结果仅为估算。');
  });

  it('Issue 1539：波希米亚榴弹炮（1709）当前口径缺化学阻断，完成 t:47 或 t:787 后恢复供给', () => {
    const source = { ...emptyArmyCost('Bohemians', '4'), rows: [{ unit: 1709, qty: '2' }] };
    expect(armyResearchChoices(ctx, source)).toContain(47);
    const quote = evaluateArmyCost(ctx, source);
    expect(quote.blocked).toEqual([]);
    expect(quote.total).toEqual({ Food: 1400, Wood: 450, Gold: 1450, Stone: 0 });

    const rows = [{ building: 49, count: '1', confirmed: true }];
    const blocked = projectArmySupply(ctx, source, { ...emptyArmySupply(source), stance: 'current', rows });
    expect(blocked.rows[0]?.buildings).toEqual([]);
    expect(blocked.rows[0]?.issue).toBe('供给模型需要确认相关研究：化学。');
    expect(blocked.config).toBeNull();

    for (const doneKey of ['t:47', 't:787'] as const) {
      const doneSource = { ...source, done: [doneKey] };
      const ready = projectArmySupply(ctx, doneSource, { ...emptyArmySupply(doneSource), stance: 'current', rows });
      expect(ready.rows[0]?.buildings).toEqual([49]);
      expect(ready.rows[0]?.issue).toBe('');
      expect(ready.config?.techs).toEqual([47]);
      const prod = calculateProduction(ctx, ready.config!);
      expect(prod.errors).toEqual([]);
      expect(prod.total).toBe(26);
    }

    const planned = projectArmySupply(ctx, source, { ...emptyArmySupply(source), stance: 'plan', planned: [47], rows });
    expect(planned.rows[0]?.buildings).toEqual([49]);
    expect(planned.config?.techs).toEqual([47]);
    expect(calculateProduction(ctx, planned.config!).total).toBe(26);
  });
});
