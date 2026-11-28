/** Issue 1548：持续生产、训练总价、阵容新增费用、阵容持续供给及模式互转排除库曼雇佣兵零造价精锐钦察（1260）。 */
import { beforeAll, describe, expect, it } from 'vitest';
import { civs, loadCore, loadTrees } from '../../src/data';
import { ECO as eco } from '../../src/data/eco';
import { evaluateArmyCost } from '../../src/domain/armyCost';
import { emptyArmyCost } from '../../src/domain/armyCostConfig';
import { projectArmySupply } from '../../src/domain/armySupply';
import { CUMAN_MERCENARY_KIPCHAK_ID, ELITE_KIPCHAK_ID } from '../../src/domain/gameIds';
import {
  calculateProduction,
  decodeProduction,
  DEFAULT_PRODUCTION,
  PRODUCTION_UNLOCK_TECH_IDS,
  productionBuildings,
  productionTechs,
  productionUnits,
  type ProductionConfig,
  type ProductionContext,
} from '../../src/domain/production';
import { productionToTrainTotal, trainTotalToProduction } from '../../src/domain/productionTransfer';
import { gatherModel, realCost } from '../../src/domain/realCost';
import { evaluateTrainTotal, type TrainTotalConfig } from '../../src/domain/trainTotal';
import { unitCost } from '../../src/domain/unitCost';
import { decodeArmyCost } from '../../src/features/production/armyCostCodec';
import { armySupplyHref, decodeArmySupply, emptyArmySupply, encodeArmySupply } from '../../src/features/production/armySupplyCodec';
import { decodeTrainTotal } from '../../src/features/production/trainTotalCodec';
import { TRAIN_TOTAL_NONE, trainTotalSummary } from '../../src/features/production/trainTotalCopy';

let ctx: ProductionContext;

beforeAll(async () => {
  ctx = { core: await loadCore(), trees: await loadTrees() };
});

const prodConfig = (fields: Partial<ProductionConfig> = {}): ProductionConfig => ({
  ...DEFAULT_PRODUCTION,
  techs: [],
  rows: [],
  ...fields,
});

const trainConfig = (fields: Partial<TrainTotalConfig> = {}): TrainTotalConfig => ({
  civ: 'Cumans',
  age: 4,
  ageRaw: null,
  techs: [],
  rows: [],
  ...fields,
});

describe('Issue 1548 全站生产可用性排除库曼雇佣兵 1260 与全 56 文明零造价守卫', () => {
  it('全 56 文明 × 4 时代（含未勾与全可用科技）productionUnits 不含 1260 且全部具备非零 realCost', () => {
    const mercenary = ctx.core.unitById[CUMAN_MERCENARY_KIPCHAK_ID]!;
    expect(mercenary).toBeDefined();
    expect(civs).toHaveLength(56);

    let checked = 0;
    for (const { en: civ } of civs) {
      for (const age of [1, 2, 3, 4] as const) {
        const g = gatherModel(age, civ);
        const allTechIds = productionTechs(ctx, { civ, age }).map((t) => t.id);
        for (const techs of [[], [...PRODUCTION_UNLOCK_TECH_IDS], allTechIds]) {
          const cfg = prodConfig({ civ, age, techs });
          expect(productionBuildings(ctx, cfg, mercenary), `${civ}@${age}`).toEqual([]);
          const units = productionUnits(ctx, cfg);
          expect(
            units.some((u) => u.id === CUMAN_MERCENARY_KIPCHAK_ID),
            `${civ}@${age}`,
          ).toBe(false);
          for (const u of units) {
            checked++;
            const ecoCost = eco.units[u.id]?.cost ?? {};
            expect(realCost(ecoCost, g).total, `${civ}@${age} u:${u.id} base realCost`).toBeGreaterThan(0);
            const priced = unitCost({ id: u.id, cost: ecoCost }, civ, age, []).cost;
            expect(realCost(priced, g).total, `${civ}@${age} u:${u.id} priced realCost`).toBeGreaterThan(0);
          }
        }
      }
    }
    expect(checked).toBeGreaterThan(15000);
  });

  it('库曼选择器钦察仅保留 1231/1233，常规 1231/1233 与常规团队兵种零回归', () => {
    const cumansImp = prodConfig({ civ: 'Cumans', age: 4, techs: [...PRODUCTION_UNLOCK_TECH_IDS] });
    const impKipchaks = productionUnits(ctx, cumansImp)
      .filter((u) => u.zh.includes('钦察'))
      .map((u) => u.id)
      .sort((a, b) => a - b);
    expect(impKipchaks).toEqual([1231, ELITE_KIPCHAK_ID]);

    const cumansCastle = prodConfig({ civ: 'Cumans', age: 3 });
    expect(
      productionUnits(ctx, cumansCastle)
        .filter((u) => u.zh.includes('钦察'))
        .map((u) => u.id),
    ).toEqual([1231]);

    // 常规精锐钦察（1233）三模式精确回归
    const prod1233 = calculateProduction(ctx, decodeProduction('?civ=Cumans&age=4&walk=3&farm=1&techs=315&rows=1233:82:2').config);
    expect(prod1233.errors).toEqual([]);
    expect(prod1233.lines).toHaveLength(1);
    expect(prod1233.lines[0]?.unit.id).toBe(ELITE_KIPCHAK_ID);
    expect(prod1233.lines[0]?.cost).toEqual({ Wood: 60, Gold: 35 });
    expect(prod1233.total).toBe(43);

    const prod1231 = calculateProduction(ctx, prodConfig({ civ: 'Cumans', age: 3, rows: [{ unit: 1231, building: 82, count: '2' }] }));
    expect(prod1231.errors).toEqual([]);
    expect(prod1231.lines[0]?.cost).toEqual({ Wood: 60, Gold: 35 });
    expect(prod1231.total).toBeGreaterThan(0);

    const total1233 = evaluateTrainTotal(ctx, trainConfig({ rows: [{ unit: ELITE_KIPCHAK_ID, qty: '10' }] }));
    expect(total1233.blocked).toEqual([]);
    expect(total1233.validCount).toBe(1);
    expect(total1233.lines[0]).toMatchObject({ status: 'ok', cost: { Wood: 60, Gold: 35 }, subtotal: { Wood: 600, Gold: 350 } });
    expect(total1233.total).toEqual({ Wood: 600, Gold: 350 });

    const army1233 = evaluateArmyCost(ctx, { ...emptyArmyCost('Cumans', '4'), rows: [{ unit: ELITE_KIPCHAK_ID, qty: '10' }] });
    expect(army1233.blocked).toEqual([]);
    expect(army1233.hasValue).toBe(true);
    expect(army1233.partial).toBe(false);
    expect(army1233.training.lines[0]).toMatchObject({ status: 'ok', cost: { Wood: 60, Gold: 35 }, subtotal: { Food: 0, Wood: 600, Gold: 350, Stone: 0 } });
    expect(army1233.ledger.some((e) => e.id === 682 && e.status === 'planned')).toBe(true);
    expect(army1233.total).toEqual({ Food: 1100, Wood: 1600, Gold: 350, Stone: 0 });

    // 常规团队兵种与非零造价特色兵种零回归：柏柏尔 1010/1012、意大利 882、越南 1155、勃艮第 1699
    const teamCases: readonly { civ: string; age: number; techs: number[]; unit: number; building: number }[] = [
      { civ: 'Berbers', age: 3, techs: [], unit: 1010, building: 87 },
      { civ: 'Berbers', age: 4, techs: [], unit: 1012, building: 87 },
      { civ: 'Italians', age: 4, techs: [], unit: 882, building: 12 },
      { civ: 'Vietnamese', age: 4, techs: [], unit: 1155, building: 87 },
      { civ: 'Burgundians', age: 2, techs: [], unit: 1699, building: 12 },
      { civ: 'Burgundians', age: 4, techs: [], unit: 1699, building: 12 },
    ];
    for (const c of teamCases) {
      const unit = ctx.core.unitById[c.unit]!;
      expect(productionBuildings(ctx, prodConfig({ civ: c.civ, age: c.age, techs: c.techs }), unit)).toContain(c.building);
      const pRes = calculateProduction(ctx, prodConfig({ civ: c.civ, age: c.age, techs: c.techs, rows: [{ unit: c.unit, building: c.building, count: '1' }] }));
      expect(pRes.errors, `${c.civ}:${c.unit}`).toEqual([]);
      expect(pRes.total, `${c.civ}:${c.unit}`).toBeGreaterThan(0);

      const tRes = evaluateTrainTotal(ctx, trainConfig({ civ: c.civ, age: c.age, techs: c.techs, rows: [{ unit: c.unit, qty: '5' }] }));
      expect(tRes.validCount, `${c.civ}:${c.unit}`).toBe(1);
      expect(tRes.lines[0]?.status, `${c.civ}:${c.unit}`).toBe('ok');

      const aRes = evaluateArmyCost(ctx, { ...emptyArmyCost(c.civ, String(c.age)), rows: [{ unit: c.unit, qty: '5' }] });
      expect(aRes.hasValue, `${c.civ}:${c.unit}`).toBe(true);
      expect(aRes.training.lines[0]?.status, `${c.civ}:${c.unit}`).toBe('ok');
    }
  });
});

describe('Issue 1548 四模式旧 URL 与跨模式互转诚实拦截 1260', () => {
  it('持续生产 rows=1260:82:2 保留原行并报不可用错，不输出 0 造价产出', () => {
    const decoded = decodeProduction('?civ=Cumans&age=4&walk=3&farm=1&techs=315&rows=1260:82:2');
    expect(decoded.errors).toEqual([]);
    expect(decoded.config.rows).toEqual([{ unit: CUMAN_MERCENARY_KIPCHAK_ID, building: 82, count: '2' }]);

    const res = calculateProduction(ctx, decoded.config);
    expect(res.errors).toEqual(['需求 1：单位或生产建筑在当前文明、时代和科技方案下不可用，请重新选择。']);
    expect(res.lines).toEqual([]);
    expect(res.resources.every((r) => r.spend === 0)).toBe(true);
  });

  it('训练总价 units=1260:10 标 unavail 并隐藏总价，混排时仅计入合法行', () => {
    const decoded = decodeTrainTotal('?mode=train-total&civ=Cumans&age=4&units=1260:10');
    expect(decoded.warnings).toEqual([]);
    expect(decoded.config.rows).toEqual([{ unit: CUMAN_MERCENARY_KIPCHAK_ID, qty: '10' }]);

    const evaluated = evaluateTrainTotal(ctx, decoded.config);
    expect(evaluated.blocked).toEqual([]);
    expect(evaluated.validCount).toBe(0);
    expect(evaluated.total).toEqual({});
    expect(evaluated.lines[0]).toMatchObject({
      status: 'unavail',
      reason: '当前条件下不可训练，未计入下面的小计。',
      summary: '第 1 行（精锐钦察）：当前条件下不可训练，未计入下面的小计。',
      needUnlockId: null,
      unlockSelectable: false,
      cost: null,
      subtotal: null,
    });
    expect(evaluated.lines[0]?.unit?.id).toBe(CUMAN_MERCENARY_KIPCHAK_ID);

    const summary = trainTotalSummary({
      blocked: evaluated.blocked.length > 0,
      rowCount: evaluated.lines.length,
      validCount: evaluated.validCount,
      incomplete: evaluated.incomplete,
    });
    expect(summary).toMatchObject({ showCards: false, none: TRAIN_TOTAL_NONE });

    const mixed = evaluateTrainTotal(
      ctx,
      trainConfig({
        rows: [
          { unit: CUMAN_MERCENARY_KIPCHAK_ID, qty: '10' },
          { unit: ELITE_KIPCHAK_ID, qty: '10' },
        ],
      }),
    );
    expect(mixed.validCount).toBe(1);
    expect(mixed.lines.map((l) => l.status)).toEqual(['unavail', 'ok']);
    expect(mixed.total).toEqual({ Wood: 600, Gold: 350 });
    expect(trainTotalSummary({ blocked: false, rowCount: 2, validCount: 1, incomplete: mixed.incomplete })).toMatchObject({
      title: '已计入行小计',
      marks: ['部分训练费用'],
      count: '已计入 1 / 2 行',
      showCards: true,
    });
  });

  it('阵容新增费用 acunits 含 1260 判 unavail、列入未计入清单且隐藏总价', () => {
    const query =
      '?mode=army-cost&acv=1&acdata=188329&civ=Cumans&age=4&acunits=%5B%7B%22unit%22%3A1260%2C%22qty%22%3A%2210%22%7D%5D&acdone=%5B%5D&actargets=%5B%5D';
    const decoded = decodeArmyCost(query);
    expect(decoded.errors).toEqual([]);
    expect(decoded.config?.rows).toEqual([{ unit: CUMAN_MERCENARY_KIPCHAK_ID, qty: '10' }]);

    const evaluated = evaluateArmyCost(ctx, decoded.config!);
    expect(evaluated.blocked).toEqual([]);
    expect(evaluated.hasValue).toBe(false);
    expect(evaluated.partial).toBe(true);
    expect(evaluated.ledger).toEqual([]);
    expect(evaluated.training.lines[0]).toMatchObject({
      status: 'unavail',
      reason: '当前文明、时代或必要解锁条件下不可训练',
      cost: null,
      subtotal: null,
    });
    expect(evaluated.training.lines[0]?.unit?.id).toBe(CUMAN_MERCENARY_KIPCHAK_ID);
  });

  it('阵容持续供给 asSource 含 1260 返回 config: null 并提示无法确认生产地点', () => {
    const source = { ...emptyArmyCost('Cumans', '4'), rows: [{ unit: CUMAN_MERCENARY_KIPCHAK_ID, qty: '10' }] };
    expect(armySupplyHref(source)).toBeTruthy();
    const settings = {
      ...emptyArmySupply(source),
      stance: 'current' as const,
      rows: [{ building: 82, count: '2', confirmed: true }],
    };
    const encoded = encodeArmySupply(source, settings);
    const decoded = decodeArmySupply(encoded);
    expect(decoded.kind).toBe('valid');

    for (const stance of ['current', 'plan'] as const) {
      const projected = projectArmySupply(ctx, source, { ...settings, stance });
      expect(projected.config).toBeNull();
      expect(projected.rows[0]?.buildings).toEqual([]);
      expect(projected.rows[0]?.issue).toBe('现有供给模型无法确认这个形态的生产地点。');
    }
  });

  it('持续生产与训练总价互转安全将 1260 记入 skipped（reason: current）且不抛异常', () => {
    const kipchakZh = ctx.core.unitById[CUMAN_MERCENARY_KIPCHAK_ID]!.zh;

    const toProdOnly = trainTotalToProduction(ctx, trainConfig({ rows: [{ unit: CUMAN_MERCENARY_KIPCHAK_ID, qty: '10' }] }));
    expect(toProdOnly.notice).toEqual({ source: 'total', count: 0, skipped: [{ name: kipchakZh, reason: 'current' }] });
    expect(toProdOnly.config.rows.some((r) => r.unit === CUMAN_MERCENARY_KIPCHAK_ID)).toBe(false);

    const toProdMixed = trainTotalToProduction(
      ctx,
      trainConfig({
        rows: [
          { unit: CUMAN_MERCENARY_KIPCHAK_ID, qty: '10' },
          { unit: ELITE_KIPCHAK_ID, qty: '5' },
        ],
      }),
    );
    expect(toProdMixed.config.rows).toEqual([{ unit: ELITE_KIPCHAK_ID, building: 82, count: '1' }]);
    expect(toProdMixed.notice).toEqual({ source: 'total', count: 1, skipped: [{ name: kipchakZh, reason: 'current' }] });

    const toTotalOnly = productionToTrainTotal(
      ctx,
      prodConfig({ civ: 'Cumans', age: 4, techs: [315], rows: [{ unit: CUMAN_MERCENARY_KIPCHAK_ID, building: 82, count: '2' }] }),
    );
    expect(toTotalOnly.config.rows).toEqual([]);
    expect(toTotalOnly.notice).toEqual({ source: 'production', count: 0, skipped: [{ name: kipchakZh, reason: 'current' }] });

    const toTotalMixed = productionToTrainTotal(
      ctx,
      prodConfig({
        civ: 'Cumans',
        age: 4,
        techs: [315],
        rows: [
          { unit: CUMAN_MERCENARY_KIPCHAK_ID, building: 82, count: '2' },
          { unit: ELITE_KIPCHAK_ID, building: 82, count: '2' },
        ],
      }),
    );
    expect(toTotalMixed.config.rows).toEqual([{ unit: ELITE_KIPCHAK_ID, qty: '' }]);
    expect(toTotalMixed.notice).toEqual({ source: 'production', count: 1, skipped: [{ name: kipchakZh, reason: 'current' }] });
  });
});
