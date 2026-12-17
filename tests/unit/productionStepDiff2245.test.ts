import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import trees from '../../data/game/trees.json';
import { RELIC_INCOME_RAW } from '../../src/data/relicIncome';
import { formatProductionNumber } from '../../src/domain/formatTime';
import { calculateProduction, DEFAULT_PRODUCTION, type ProductionConfig, type ProductionContext } from '../../src/domain/production';
import { DEFAULT_PRODUCTION_SUPPLY } from '../../src/domain/productionSupplyTypes';
import { validRelicIncomeData, type RelicIncomeData } from '../../src/domain/relicIncome';
import type { Trees } from '../../src/domain/types';
import { armySupplyHref } from '../../src/features/production/armySupplyCodec';
import { resolveArmySupplyReturnTarget } from '../../src/features/production/ProductionModeNav';
import { partitionProductionResources } from '../../src/features/production/productionResourceGroups';
import {
  computeProductionStepDiff,
  formatSignedDelta,
  matchProductionLines,
  type ProductionStepRecord,
} from '../../src/features/production/productionStepDiff';
import { buildProductionTargets } from '../../src/features/production/productionTargets';

const ctx: ProductionContext = { core: CORE, trees: trees as unknown as Trees };
if (!validRelicIncomeData(RELIC_INCOME_RAW)) throw new Error('invalid relic data fixture');
const relicData: RelicIncomeData = RELIC_INCOME_RAW;

function makeRecord(prevConfig: ProductionConfig, afterConfig: ProductionConfig, kind: ProductionStepRecord['kind'], rowIndex = 0): ProductionStepRecord {
  return {
    kind,
    rowIndex,
    rowKey: `row-${rowIndex}`,
    prevSearch: '?prev',
    prevConfig,
    prevRowKeys: prevConfig.rows.map((_, i) => `row-${i}`),
    afterSearch: '?after',
    afterConfig,
    focusAfterUndo: { rowKey: `row-${rowIndex}`, rowIndex, control: 'count-inc' },
  };
}

describe('issue 2245：持续生产上一步差额、撤销边界、补给回程与模式目标副行', () => {
  const burg2WithTc: ProductionConfig = {
    civ: 'Burgundians',
    age: 3,
    techs: [],
    walk: 3,
    farm: 1,
    rows: [
      { unit: 38, building: 101, count: '2' },
      { unit: 83, building: 109, count: '1' },
    ],
  };

  it('勃艮第 2 到 3 座马厩三组固定回归（含产民、仅骑士/停产民、含 4 件圣物）差额精确一致', () => {
    const burg3WithTc: ProductionConfig = {
      ...burg2WithTc,
      rows: [
        { unit: 38, building: 101, count: '3' },
        { unit: 83, building: 109, count: '1' },
      ],
    };
    const diff1 = computeProductionStepDiff(ctx, makeRecord(burg2WithTc, burg3WithTc, 'count', 0), burg3WithTc, null, false);
    expect(diff1).not.toBeNull();
    expect(diff1!.beforeTotal).toBe(30);
    expect(diff1!.afterTotal).toBe(44);
    expect(diff1!.totalDelta).toBe(14);
    expect(diff1!.headlineSr).toBe('上一步，原配置 30 人，现配置 44 人，增加 14 人');
    expect(diff1!.outputParts).toEqual({ before: '4', after: '6 名/分', suffix: '（+2）' });
    expect(diff1!.resources.map((r) => [r.key, r.beforeSpend, r.afterSpend, r.beforeVillagers, r.afterVillagers, r.villagersDelta])).toEqual([
      ['Food', 360, 480, 13, 18, 5],
      ['Gold', 300, 450, 17, 26, 9],
    ]);
    expect(diff1!.unchangedCount).toBe(2);

    // 3 到 4 座：44 到 56 (+12)
    const burg4WithTc: ProductionConfig = {
      ...burg2WithTc,
      rows: [
        { unit: 38, building: 101, count: '4' },
        { unit: 83, building: 109, count: '1' },
      ],
    };
    const diff34 = computeProductionStepDiff(ctx, makeRecord(burg3WithTc, burg4WithTc, 'count', 0), burg4WithTc, null, false);
    expect(diff34?.totalDelta).toBe(12);
    expect(diff34?.beforeTotal).toBe(44);
    expect(diff34?.afterTotal).toBe(56);

    // 反向 3 到 2 座：-14
    const diffRev = computeProductionStepDiff(ctx, makeRecord(burg3WithTc, burg2WithTc, 'count', 0), burg2WithTc, null, false);
    expect(diffRev?.totalDelta).toBe(-14);
    expect(diffRev?.headlineSr).toContain('减少 14 人');

    // 只留骑士或产民置 0：26 到 39 (+13)
    const knightOnly2: ProductionConfig = { ...burg2WithTc, rows: [{ unit: 38, building: 101, count: '2' }, { unit: 83, building: 109, count: '0' }] };
    const knightOnly3: ProductionConfig = { ...burg2WithTc, rows: [{ unit: 38, building: 101, count: '3' }, { unit: 83, building: 109, count: '0' }] };
    const diff2 = computeProductionStepDiff(ctx, makeRecord(knightOnly2, knightOnly3, 'count', 0), knightOnly3, null, false);
    expect(diff2?.beforeTotal).toBe(26);
    expect(diff2?.afterTotal).toBe(39);
    expect(diff2?.totalDelta).toBe(13);
    expect(diff2?.resources.map((r) => [r.key, r.beforeVillagers, r.afterVillagers, r.villagersDelta])).toEqual([
      ['Food', 9, 13, 4],
      ['Gold', 17, 26, 9],
    ]);

    // 含产民 + 4 件圣物就绪：21 到 34 (+13)，净缺口 280/180 到 400/330
    const withRelics2: ProductionConfig = { ...burg2WithTc, supply: { ...DEFAULT_PRODUCTION_SUPPLY, enabled: true, relics: '4' } };
    const withRelics3: ProductionConfig = { ...burg3WithTc, supply: { ...DEFAULT_PRODUCTION_SUPPLY, enabled: true, relics: '4' } };
    const diff3 = computeProductionStepDiff(ctx, makeRecord(withRelics2, withRelics3, 'count', 0), withRelics3, relicData, false);
    expect(diff3?.beforeTotal).toBe(21);
    expect(diff3?.afterTotal).toBe(34);
    expect(diff3?.totalDelta).toBe(13);
    expect(diff3?.resources.map((r) => [r.key, r.hasNetGap, r.beforeNetGap, r.afterNetGap, r.beforeVillagers, r.afterVillagers])).toEqual([
      ['Food', true, 280, 400, 10, 15],
      ['Gold', true, 180, 330, 11, 19],
    ]);
  });

  it('圣物未就绪、方案非法、跨越空表与换产地/换兵差额均满足边界约定', () => {
    const withRelics3: ProductionConfig = {
      ...burg2WithTc,
      rows: [
        { unit: 38, building: 101, count: '3' },
        { unit: 83, building: 109, count: '1' },
      ],
      supply: { ...DEFAULT_PRODUCTION_SUPPLY, enabled: true, relics: '4' },
    };
    expect(computeProductionStepDiff(ctx, makeRecord(burg2WithTc, withRelics3, 'count', 0), withRelics3, relicData, true)).toBeNull();

    // 跨越合法空表：保留撤销但不画资源差额表
    const emptyAfter: ProductionConfig = { ...DEFAULT_PRODUCTION, rows: [] };
    const crossDiff = computeProductionStepDiff(ctx, makeRecord(DEFAULT_PRODUCTION, emptyAfter, 'delete', 0), emptyAfter, null, false);
    expect(crossDiff?.crossesEmpty).toBe(true);
    expect(crossDiff?.resources).toEqual([]);
    expect(crossDiff?.headline).toContain('删除');

    // 穆伊斯卡 2587 换产地（兵营 12 改为修道院 104）：14 到 18 (+4)
    const muisca1: ProductionConfig = { civ: 'Muisca', age: 4, techs: [], walk: 3, farm: 1, rows: [{ unit: 2587, building: 12, count: '1' }] };
    const muisca2: ProductionConfig = { civ: 'Muisca', age: 4, techs: [], walk: 3, farm: 1, rows: [{ unit: 2587, building: 104, count: '1' }] };
    const bDiff = computeProductionStepDiff(ctx, makeRecord(muisca1, muisca2, 'building', 0), muisca2, null, false);
    expect(bDiff?.beforeTotal).toBe(14);
    expect(bDiff?.afterTotal).toBe(18);
    expect(bDiff?.totalDelta).toBe(4);
    expect(bDiff?.outputParts?.before).toBe('2.5');
    expect(bDiff?.outputParts?.after).toBe('3.33 名/分');
    expect(formatSignedDelta(0)).toBe('0');
    expect(formatSignedDelta(-3)).toBe('−3');
  });

  it('重复相同行与非法行逐索引精准匹配 calculateProduction 行结果', () => {
    const cfg: ProductionConfig = {
      civ: 'Franks',
      age: 3,
      techs: [],
      walk: 3,
      farm: 1,
      rows: [
        { unit: 83, building: 109, count: '1' },
        { unit: 83, building: 109, count: '-1' },
        { unit: 83, building: 109, count: '1' },
      ],
    };
    const res = calculateProduction(ctx, cfg);
    const matched = matchProductionLines(cfg, res, [
      { unitInvalid: false, buildingInvalid: false, countInvalid: false },
      { unitInvalid: false, buildingInvalid: false, countInvalid: true },
      { unitInvalid: false, buildingInvalid: false, countInvalid: false },
    ]);
    expect(matched[0]?.count).toBe(1);
    expect(matched[1]).toBeUndefined();
    expect(matched[2]?.count).toBe(1);
  });

  it('阵容补给两条回程解析一致，且无来源损坏链接回落新开空账', () => {
    const href = armySupplyHref({ civ: 'Franks', age: '4', rows: [{ unit: 569, qty: '10' }], done: [], targets: [] });
    expect(href).toBeTruthy();
    const validReturn = resolveArmySupplyReturnTarget(href!.slice('/production'.length));
    expect(validReturn.hasVerifiedSource).toBe(true);
    expect(validReturn.subtitle).toBe('回原账');
    expect(validReturn.state).toEqual({ fromArmySupply: true });
    expect(validReturn.to).toContain('mode=army-cost');
    expect(validReturn.to).toContain('569');

    const badReturn = resolveArmySupplyReturnTarget('?mode=army-supply&asv=1&asSource=corrupt&asPlan=bad');
    expect(badReturn.hasVerifiedSource).toBe(false);
    expect(badReturn.to).toBe('/production?mode=army-cost');
    expect(badReturn.subtitle).toBe('新开空账');
  });

  it('模式导航副行与点击目标同一派生', () => {
    const targets = buildProductionTargets({
      ctx,
      current: 'legacy',
      search: '?civ=Burgundians&age=3&rows=38:101:2,83:109:1',
      productionConfig: burg2WithTc,
      drafts: { v: 1, production: {}, trainTotal: {} },
    });
    expect(targets.total?.subtitle).toBe('2 行待填');
    expect(targets.army?.subtitle).toBe('同文明时代新账');
  });

  it('1 座减至 0 座停产步骤差额与数字格式化均输出正零且不出现负零', () => {
    const paused: ProductionConfig = { ...DEFAULT_PRODUCTION, rows: [{ unit: 83, building: 109, count: '0' }] };
    const diff = computeProductionStepDiff(ctx, makeRecord(DEFAULT_PRODUCTION, paused, 'count', 0), paused, null, false);
    expect(diff).not.toBeNull();
    expect(Object.is(diff!.afterTotal, 0)).toBe(true);
    expect(diff!.totalDelta).toBe(-5);
    const food = diff!.resources.find((r) => r.key === 'Food');
    expect(food).toBeDefined();
    expect(Object.is(food!.afterVillagers, 0)).toBe(true);
    expect(formatProductionNumber(food!.afterVillagers)).toBe('0');
    expect(formatProductionNumber(-0)).toBe('0');
    expect(formatProductionNumber(-5)).toBe('-5');
  });

  it('主显与无开销资源分组严格遵守被抵扣必显护栏与三层固定顺序', () => {
    const base = calculateProduction(ctx, DEFAULT_PRODUCTION);
    const basePart = partitionProductionResources(base.resources);
    expect(basePart.active.map((x) => [x.resource.key, x.tier])).toEqual([['Food', 'villagers']]);
    expect(basePart.inactive.map((x) => x.key)).toEqual(['Wood', 'Gold', 'Stone']);

    const portFeitCfg: ProductionConfig = {
      civ: 'Portuguese',
      age: 4,
      techs: [],
      walk: 3,
      farm: 1,
      rows: [{ unit: 38, building: 101, count: '1' }],
      supply: { ...DEFAULT_PRODUCTION_SUPPLY, enabled: true, civSpecific: { feitoria: '2' } },
    };
    const portRes = calculateProduction(ctx, portFeitCfg, { relicData });
    const portPart = partitionProductionResources(portRes.supply!.resources, portRes.supply!.externalItems, portRes.supply!.byproductItems);
    expect(portPart.active.map((x) => [x.resource.key, x.tier])).toEqual([
      ['Food', 'covered-spend'],
      ['Gold', 'covered-spend'],
      ['Wood', 'zero-spend-supply'],
      ['Stone', 'zero-spend-supply'],
    ]);
    expect(portPart.inactive).toEqual([]);

    const pausedRelicsCfg: ProductionConfig = {
      ...DEFAULT_PRODUCTION,
      rows: [{ unit: 83, building: 109, count: '0' }],
      supply: { ...DEFAULT_PRODUCTION_SUPPLY, enabled: true, relics: '3' },
    };
    const pausedRelics = calculateProduction(ctx, pausedRelicsCfg, { relicData });
    const pausedPart = partitionProductionResources(
      pausedRelics.supply!.resources,
      pausedRelics.supply!.externalItems,
      pausedRelics.supply!.byproductItems,
    );
    expect(pausedPart.active.map((x) => [x.resource.key, x.tier])).toEqual([['Gold', 'zero-spend-supply']]);
    expect(pausedPart.inactive.map((x) => x.key)).toEqual(['Food', 'Wood', 'Stone']);

    const synthetic = partitionProductionResources(
      [
        { key: 'Stone', spend: 0, rounded: 0 },
        { key: 'Gold', spend: 100, rounded: 0 },
        { key: 'Wood', spend: 0, rounded: 0 },
        { key: 'Food', spend: 120, rounded: 5 },
      ],
      [
        { sourceKind: 'relic', resource: 'Gold', amount: 100, label: '圣物', count: 4 },
        { sourceKind: 'facility', resource: 'Stone', amount: 0, label: '空外供', count: 0 },
      ],
      [{ source: 'Food', target: 'Wood', amount: 40, ratio: 1 / 3, label: '采果副产' }],
    );
    expect(synthetic.active.map((x) => [x.resource.key, x.tier])).toEqual([
      ['Food', 'villagers'],
      ['Gold', 'covered-spend'],
      ['Wood', 'zero-spend-supply'],
    ]);
    expect(synthetic.inactive.map((x) => x.key)).toEqual(['Stone']);
  });
});
