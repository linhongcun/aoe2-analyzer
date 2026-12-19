import { describe, expect, it } from 'vitest';
import { RELIC_INCOME_RAW } from '../../src/data/relicIncome';
import { formatProductionNumber } from '../../src/domain/formatTime';
import { calculateProduction, DEFAULT_PRODUCTION, type ProductionConfig } from '../../src/domain/production';
import { DEFAULT_PRODUCTION_SUPPLY } from '../../src/domain/productionSupplyTypes';
import { canStepQuantity, stepQuantity, type QtyStepBounds } from '../../src/domain/qtyStepper';
import { validRelicIncomeData, type RelicIncomeData } from '../../src/domain/relicIncome';
import { armySupplyHref } from '../../src/features/production/armySupplyCodec';
import { resolveArmySupplyReturnTarget } from '../../src/features/production/ProductionModeNav';
import { partitionProductionResources } from '../../src/features/production/productionResourceGroups';
import { computeProductionStepDiff, formatSignedDelta, matchProductionLines, type ProductionStepRecord } from '../../src/features/production/productionStepDiff';
import { buildProductionTargets } from '../../src/features/production/productionTargets';
import { CORE_CATALOG as ctx } from './helpers/coreContext';

if (!validRelicIncomeData(RELIC_INCOME_RAW)) throw new Error('invalid relic data');
const relicData: RelicIncomeData = RELIC_INCOME_RAW;

const makeRecord = (prevConfig: ProductionConfig, afterConfig: ProductionConfig, kind: ProductionStepRecord['kind'], rowIndex = 0): ProductionStepRecord => ({
  kind, rowIndex, rowKey: `row-${rowIndex}`, prevSearch: '?prev', prevConfig, prevRowKeys: prevConfig.rows.map((_, i) => `row-${i}`),
  afterSearch: '?after', afterConfig, focusAfterUndo: { rowKey: `row-${rowIndex}`, rowIndex, control: 'count-inc' },
});

describe('持续生产上一步差额、资源分组、补给回程与数量步进器', () => {
  const burg2WithTc: ProductionConfig = {
    civ: 'Burgundians', age: 3, techs: [], walk: 3, farm: 1,
    rows: [{ unit: 38, building: 101, count: '2' }, { unit: 83, building: 109, count: '1' }],
  };

  it('勃艮第 2/3/4 马厩、停产民、圣物净缺口、穆伊斯卡换产地、空表与正零格式化', () => {
    const burg3: ProductionConfig = { ...burg2WithTc, rows: [{ unit: 38, building: 101, count: '3' }, { unit: 83, building: 109, count: '1' }] };
    const burg4: ProductionConfig = { ...burg2WithTc, rows: [{ unit: 38, building: 101, count: '4' }, { unit: 83, building: 109, count: '1' }] };
    const d1 = computeProductionStepDiff(ctx, makeRecord(burg2WithTc, burg3, 'count'), burg3, null, false)!;
    expect([d1.beforeTotal, d1.afterTotal, d1.totalDelta, d1.headlineSr, d1.outputParts, d1.unchangedCount]).toEqual([
      30, 44, 14, '上一步，原配置 30 人，现配置 44 人，增加 14 人', { before: '4', after: '6 名/分', suffix: '（+2）' }, 2,
    ]);
    expect(d1.resources.map((r) => [r.key, r.beforeSpend, r.afterSpend, r.beforeVillagers, r.afterVillagers, r.villagersDelta])).toEqual([
      ['Food', 360, 480, 13, 18, 5], ['Gold', 300, 450, 17, 26, 9],
    ]);
    expect(computeProductionStepDiff(ctx, makeRecord(burg3, burg4, 'count'), burg4, null, false)).toMatchObject({ beforeTotal: 44, afterTotal: 56, totalDelta: 12 });
    expect(computeProductionStepDiff(ctx, makeRecord(burg3, burg2WithTc, 'count'), burg2WithTc, null, false)).toMatchObject({ totalDelta: -14 });

    const k2: ProductionConfig = { ...burg2WithTc, rows: [{ unit: 38, building: 101, count: '2' }, { unit: 83, building: 109, count: '0' }] };
    const k3: ProductionConfig = { ...burg2WithTc, rows: [{ unit: 38, building: 101, count: '3' }, { unit: 83, building: 109, count: '0' }] };
    expect(computeProductionStepDiff(ctx, makeRecord(k2, k3, 'count'), k3, null, false)).toMatchObject({ beforeTotal: 26, afterTotal: 39, totalDelta: 13 });

    const rel2: ProductionConfig = { ...burg2WithTc, supply: { ...DEFAULT_PRODUCTION_SUPPLY, enabled: true, relics: '4' } };
    const rel3: ProductionConfig = { ...burg3, supply: { ...DEFAULT_PRODUCTION_SUPPLY, enabled: true, relics: '4' } };
    const dRel = computeProductionStepDiff(ctx, makeRecord(rel2, rel3, 'count'), rel3, relicData, false)!;
    expect([dRel.beforeTotal, dRel.afterTotal, dRel.totalDelta]).toEqual([21, 34, 13]);
    expect(dRel.resources.map((r) => [r.key, r.beforeNetGap, r.afterNetGap, r.beforeVillagers, r.afterVillagers])).toEqual([['Food', 280, 400, 10, 15], ['Gold', 180, 330, 11, 19]]);
    expect(computeProductionStepDiff(ctx, makeRecord(burg2WithTc, rel3, 'count'), rel3, relicData, true)).toBeNull();

    const emptyAfter: ProductionConfig = { ...DEFAULT_PRODUCTION, rows: [] };
    expect(computeProductionStepDiff(ctx, makeRecord(DEFAULT_PRODUCTION, emptyAfter, 'delete'), emptyAfter, null, false)).toMatchObject({ crossesEmpty: true, resources: [] });

    const m1: ProductionConfig = { civ: 'Muisca', age: 4, techs: [], walk: 3, farm: 1, rows: [{ unit: 2587, building: 12, count: '1' }] };
    const m2: ProductionConfig = { civ: 'Muisca', age: 4, techs: [], walk: 3, farm: 1, rows: [{ unit: 2587, building: 104, count: '1' }] };
    expect(computeProductionStepDiff(ctx, makeRecord(m1, m2, 'building'), m2, null, false)).toMatchObject({ beforeTotal: 14, afterTotal: 18, totalDelta: 4, outputParts: { before: '2.5', after: '3.33 名/分' } });

    const paused: ProductionConfig = { ...DEFAULT_PRODUCTION, rows: [{ unit: 83, building: 109, count: '0' }] };
    const dZero = computeProductionStepDiff(ctx, makeRecord(DEFAULT_PRODUCTION, paused, 'count'), paused, null, false)!;
    expect([Object.is(dZero.afterTotal, 0), dZero.totalDelta, formatProductionNumber(-0), formatProductionNumber(-5), formatSignedDelta(0), formatSignedDelta(-3)]).toEqual([
      true, -5, '0', '-5', '0', '−3',
    ]);
  });

  it('行匹配、补给回程、模式导航、资源三层分组与 qtyStepper 全边界恢复', () => {
    const dupCfg: ProductionConfig = {
      civ: 'Franks', age: 3, techs: [], walk: 3, farm: 1,
      rows: [{ unit: 83, building: 109, count: '1' }, { unit: 83, building: 109, count: '-1' }, { unit: 83, building: 109, count: '1' }],
    };
    const matched = matchProductionLines(dupCfg, calculateProduction(ctx, dupCfg), [
      { unitInvalid: false, buildingInvalid: false, countInvalid: false },
      { unitInvalid: false, buildingInvalid: false, countInvalid: true },
      { unitInvalid: false, buildingInvalid: false, countInvalid: false },
    ]);
    expect([matched[0]?.count, matched[1], matched[2]?.count]).toEqual([1, undefined, 1]);

    const href = armySupplyHref({ civ: 'Franks', age: '4', rows: [{ unit: 569, qty: '10' }], done: [], targets: [] })!;
    expect(resolveArmySupplyReturnTarget(href.slice('/production'.length))).toMatchObject({ hasVerifiedSource: true, subtitle: '回原账', state: { fromArmySupply: true } });
    expect(resolveArmySupplyReturnTarget('?mode=army-supply&asv=1&asSource=corrupt&asPlan=bad')).toMatchObject({ hasVerifiedSource: false, to: '/production?mode=army-cost', subtitle: '新开空账' });

    const targets = buildProductionTargets({ ctx, current: 'legacy', search: '?civ=Burgundians&age=3&rows=38:101:2,83:109:1', productionConfig: burg2WithTc, drafts: { v: 1, production: {}, trainTotal: {} } });
    expect([targets.total?.subtitle, targets.army?.subtitle]).toEqual(['2 行待填', '同文明时代新账']);

    const basePart = partitionProductionResources(calculateProduction(ctx, DEFAULT_PRODUCTION).resources);
    expect([basePart.active.map((x) => [x.resource.key, x.tier]), basePart.inactive.map((x) => x.key)]).toEqual([[['Food', 'villagers']], ['Wood', 'Gold', 'Stone']]);
    const portRes = calculateProduction(ctx, { civ: 'Portuguese', age: 4, techs: [], walk: 3, farm: 1, rows: [{ unit: 38, building: 101, count: '1' }], supply: { ...DEFAULT_PRODUCTION_SUPPLY, enabled: true, civSpecific: { feitoria: '2' } } }, { relicData });
    expect(partitionProductionResources(portRes.supply!.resources, portRes.supply!.externalItems, portRes.supply!.byproductItems).active.map((x) => [x.resource.key, x.tier])).toEqual([
      ['Food', 'covered-spend'], ['Gold', 'covered-spend'], ['Wood', 'zero-spend-supply'], ['Stone', 'zero-spend-supply'],
    ]);
    const synPart = partitionProductionResources(
      [{ key: 'Stone', spend: 0, rounded: 0 }, { key: 'Gold', spend: 100, rounded: 0 }, { key: 'Wood', spend: 0, rounded: 0 }, { key: 'Food', spend: 120, rounded: 5 }],
      [{ sourceKind: 'relic', resource: 'Gold', amount: 100, label: '圣物', count: 4 }, { sourceKind: 'facility', resource: 'Stone', amount: 0, label: '空外供', count: 0 }],
      [{ source: 'Food', target: 'Wood', amount: 40, ratio: 1 / 3, label: '采果副产' }],
    );
    expect([synPart.active.map((x) => [x.resource.key, x.tier]), synPart.inactive.map((x) => x.key)]).toEqual([
      [['Food', 'villagers'], ['Gold', 'covered-spend'], ['Wood', 'zero-spend-supply']], ['Stone'],
    ]);

    const boundsList: readonly QtyStepBounds[] = [{ min: 0, max: 100 }, { min: 0, max: 20 }, { min: 0, max: 10 }, { min: 0, max: 30 }, { min: 0, max: 200 }];
    for (const b of boundsList) {
      expect([
        stepQuantity('', -1, b), stepQuantity('', 1, b), stepQuantity('abc', 1, b), stepQuantity('1.5', -1, b), stepQuantity('1.5', 1, b),
        stepQuantity('-1', -1, b), stepQuantity(String(b.max + 1), -1, b),
        canStepQuantity('0', -1, b), canStepQuantity('0', 1, b), canStepQuantity(String(b.max), 1, b), canStepQuantity('', -1, b), canStepQuantity('', 1, b),
      ]).toEqual(['0', '1', '1', '1', '2', '0', String(b.max), false, true, false, false, true]);
    }
  });
});
