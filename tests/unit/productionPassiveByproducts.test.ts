import { beforeAll, describe, expect, it } from 'vitest';
import { civs, loadCore, loadTrees } from '../../src/data';
import { civFormationContent } from '../../src/data/civFormations';
import { RELIC_INCOME_RAW } from '../../src/data/relicIncome';
import { evaluateFormationBatch } from '../../src/domain/formationBatch';
import { solveFormationImperialSteady } from '../../src/domain/formationImperialSteady';
import { evaluateFrontlineBuildings, quoteFrontlineSpend } from '../../src/domain/frontlineBuildings';
import { calculateProduction, decodeProduction, encodeProduction, type ProductionConfig, type ProductionContext } from '../../src/domain/production';
import { encodeProductionPreservingUnfixed } from '../../src/domain/productionSupplyCodec';
import { validateCivSupplyConfig } from '../../src/domain/productionCivSupply';
import { collectUnconditionalPassiveByproducts, productionSupplyGather } from '../../src/domain/productionSupplyGather';
import { DEFAULT_PRODUCTION_SUPPLY, type ProductionSupplyConfig } from '../../src/domain/productionSupplyTypes';
import { gatherModel } from '../../src/domain/realCost';
import { validRelicIncomeData, type RelicIncomeData } from '../../src/domain/relicIncome';
import { litTreeIds } from '../../src/domain/availabilityAge';
import { defaultFormationSteadyValues } from '../../src/domain/formationSteadyRoute';
import { FORMATION_CATALOG } from './helpers/formations';

let ctx: ProductionContext;
let relicData: RelicIncomeData;

beforeAll(async () => {
  const [core, trees] = await Promise.all([loadCore(), loadTrees()]);
  ctx = { core, trees };
  relicData = validRelicIncomeData(RELIC_INCOME_RAW) ? RELIC_INCOME_RAW : null!;
});

const zeroExternalSupply = (atheism = false, mahayana = false): ProductionSupplyConfig => ({
  ...DEFAULT_PRODUCTION_SUPPLY,
  enabled: true,
  relics: '0',
  ships: '0',
  foodTask: 'farm',
  atheism,
  mahayana,
});

describe('常驻被动副产默认基线化与等价重构回归', () => {
  it('全 56 国 × 4 时代基础采集速率与唯一 2 条无条件常驻被动副产边核验', () => {
    const passiveCivs: string[] = [];
    for (const civ of civs) {
      for (const age of [1, 2, 3, 4] as const) {
        const gather = gatherModel(age, civ.en, {
          techIds: new Set(),
          availableTechIds: litTreeIds(ctx.trees, civ.en, 't'),
          walkTiles: 3,
          farmTiles: 1,
          includeCivEcoTechs: true,
        });
        const sup = productionSupplyGather(
          { civ: civ.en, age, walk: 3, farm: 1, techs: [], rows: [], supply: zeroExternalSupply() },
          new Set(),
        );
        expect(Math.abs(gather.rate.farm * 60 - sup.baseRatesPerMinute.Food), `${civ.en} a${age} Food`).toBeLessThanOrEqual(1e-9);
        expect(Math.abs(gather.rate.wood * 60 - sup.baseRatesPerMinute.Wood), `${civ.en} a${age} Wood`).toBeLessThanOrEqual(1e-9);
        expect(Math.abs(gather.rate.gold * 60 - sup.baseRatesPerMinute.Gold), `${civ.en} a${age} Gold`).toBeLessThanOrEqual(1e-9);
        expect(Math.abs(gather.rate.stone * 60 - sup.baseRatesPerMinute.Stone), `${civ.en} a${age} Stone`).toBeLessThanOrEqual(1e-9);

        const passive = collectUnconditionalPassiveByproducts(civ.en, age);
        if (passive.edges.length > 0 && age === 1) passiveCivs.push(civ.en);
        if (civ.en === 'Shu') {
          expect(passive.edges.map((e) => `${e.source}->${e.target}`)).toEqual(['Wood->Food']);
          expect(passive.edges[0]!.ratio).toBeCloseTo(0.07, 6);
          expect(passive.handledUnsupportedKeys).toEqual(['res:502']);
        } else if (civ.en === 'Poles') {
          expect(passive.edges.map((e) => `${e.source}->${e.target}`)).toEqual(['Stone->Gold']);
          expect(passive.edges[0]!.ratio).toBeCloseTo(0.33333302, 6);
          expect(passive.handledUnsupportedKeys).toEqual(['res:241']);
        } else {
          expect(passive.edges, `${civ.en} a${age}`).toEqual([]);
        }
      }
    }
    expect(passiveCivs.sort()).toEqual(['Poles', 'Shu']);
  });

  it('全 56 国 × 4 时代持续生产 sup=OFF 与零外供 sup=ON 严格零偏差且零误报省人', () => {
    let checked = 0;
    for (const civ of civs) {
      for (const age of [1, 2, 3, 4] as const) {
        const cfg: ProductionConfig = {
          civ: civ.en,
          age,
          walk: 3,
          farm: 1,
          techs: [],
          rows: [{ unit: 83, building: 109, count: '1' }],
        };
        const off = calculateProduction(ctx, cfg);
        const on = calculateProduction(ctx, { ...cfg, supply: zeroExternalSupply(false) });
        expect(off.errors, `${civ.en} a${age} off errors`).toEqual([]);
        expect(on.errors, `${civ.en} a${age} on errors`).toEqual([]);
        expect(off.supply).toBeUndefined();
        expect(on.supply).toBeDefined();
        expect(on.supply!.savedVillagers, `${civ.en} a${age} savedVillagers`).toBe(0);
        expect(on.supply!.savedPopulation, `${civ.en} a${age} savedPopulation`).toBe(0);
        expect(off.total, `${civ.en} a${age} total`).toBe(on.total);
        for (const key of ['Food', 'Wood', 'Gold', 'Stone'] as const) {
          const ro = off.resources.find((r) => r.key === key)!;
          const rn = on.resources.find((r) => r.key === key)!;
          expect(ro.rounded, `${civ.en} a${age} ${key} rounded`).toBe(rn.rounded);
          expect(Math.abs(ro.villagers - rn.villagers), `${civ.en} a${age} ${key} vil`).toBeLessThanOrEqual(1e-9);
          expect(Math.abs(ro.spend - rn.spend), `${civ.en} a${age} ${key} spend`).toBeLessThanOrEqual(1e-9);
        }
        checked += 1;
      }
    }
    expect(checked).toBe(civs.length * 4);
  });

  it('全 287 条正式帝王变体 × 3 档节奏默认态与 0 外供 ath=1 零偏差（含蜀 4 变体与 reseed=1）', () => {
    let variantCount = 0;
    let shuVariants = 0;
    for (const entry of civFormationContent) {
      for (const route of entry.routes) {
        if (route.age !== 4 || route.style === 'fun' || route.candidate === true) continue;
        const groups = route.units.choices?.length ? route.units.choices : [[]];
        for (const group of groups) {
          variantCount += 1;
          const allUnits = [...new Set([...route.units.core, ...group])];
          const heroIds = allUnits.filter((uid) => FORMATION_CATALOG.core.unitById[uid]?.trainLimit !== undefined);
          const refillIds = allUnits.filter((uid) => FORMATION_CATALOG.core.unitById[uid]?.trainLimit === undefined);
          if (entry.civ === 'Shu') shuVariants += 1;
          const baseEval = evaluateFormationBatch({ civ: entry.civ, age: 4, effectiveOurUnits: allUnits, catalog: FORMATION_CATALOG, batchRoleOverrides: route.batchRoleOverrides });
          const unlockIds = baseEval.requiredUnlocks.map((u) => u.techId);
          for (const paceMinutes of [4.5, 3, 2] as const) {
            const steady = { ...defaultFormationSteadyValues(false), mode: 'pace' as const, paceMinutes };
            const off = solveFormationImperialSteady({ ctx: FORMATION_CATALOG, civ: entry.civ, heroUnitIds: heroIds, refillUnitIds: refillIds, activePaidUnlockIds: unlockIds, roleOverrides: route.batchRoleOverrides, steady });
            const ath = solveFormationImperialSteady({ ctx: FORMATION_CATALOG, civ: entry.civ, heroUnitIds: heroIds, refillUnitIds: refillIds, activePaidUnlockIds: unlockIds, roleOverrides: route.batchRoleOverrides, steady, supply: zeroExternalSupply(true, entry.civ === 'Bengalis') });
            expect(off.ok && ath.ok, `${entry.civ}/${route.id} p=${paceMinutes}`).toBe(true);
            if (!off.ok || !ath.ok) continue;
            expect(off.villagers, `${entry.civ}/${route.id} p=${paceMinutes} vil`).toBe(ath.villagers);
            expect(off.remainingPopMilli, `${entry.civ}/${route.id} p=${paceMinutes} army`).toBe(ath.remainingPopMilli);
            expect(off.queueRows.map((q) => q.count), `${entry.civ}/${route.id} p=${paceMinutes} q`).toEqual(ath.queueRows.map((q) => q.count));
          }
        }
      }
    }
    expect(variantCount).toBe(287);
    expect(shuVariants).toBe(4);

    // 显式锁死蜀免金 3.0 分档与闭环 reseed=1
    const shuOff = solveFormationImperialSteady({
      ctx: FORMATION_CATALOG,
      civ: 'Shu',
      refillUnitIds: [359, 6],
      steady: { ...defaultFormationSteadyValues(false), mode: 'pace', paceMinutes: 3 },
    });
    const shuReseedOff = solveFormationImperialSteady({
      ctx: FORMATION_CATALOG,
      civ: 'Shu',
      refillUnitIds: [359, 6],
      closeFarmReseed: true,
      steady: { ...defaultFormationSteadyValues(false), mode: 'pace', paceMinutes: 3 },
    });
    const shuReseedAth = solveFormationImperialSteady({
      ctx: FORMATION_CATALOG,
      civ: 'Shu',
      refillUnitIds: [359, 6],
      closeFarmReseed: true,
      steady: { ...defaultFormationSteadyValues(false), mode: 'pace', paceMinutes: 3 },
      supply: zeroExternalSupply(true),
    });
    expect(shuOff.ok && shuReseedOff.ok && shuReseedAth.ok).toBe(true);
    if (shuOff.ok && shuReseedOff.ok && shuReseedAth.ok) {
      expect(shuOff.villagers).toBe(77);
      expect(shuOff.remainingPopMilli).toBe(123_000);
      expect(shuOff.queueRows.map((q) => q.count)).toEqual([6, 5]);
      expect(shuReseedOff.villagers).toBe(83);
      expect(shuReseedAth.villagers).toBe(83);
    }
  });

  it('蜀与波兰生产原例、0 木/0 石消误告警、盈余覆盖及 disablePassiveByproducts 基线', () => {
    const shuDecoded = decodeProduction('?civ=Shu&age=4&walk=3&farm=1&techs=13,14,55,182,202,203,213,249,278,315&rows=359:12:5,6:87:6');
    const shuOff = calculateProduction(ctx, shuDecoded.config);
    const shuOn = calculateProduction(ctx, { ...shuDecoded.config, supply: zeroExternalSupply(false) });
    const shuDisabled = calculateProduction(ctx, shuDecoded.config, { disablePassiveByproducts: true });
    expect(shuOff.errors).toEqual([]);
    expect(shuOff.supply).toBeUndefined();
    expect(shuOff.total).toBe(80);
    expect(shuOff.resources.find((r) => r.key === 'Food')?.rounded).toBe(37);
    expect(shuOff.passiveByproducts?.find((b) => b.source === 'Wood' && b.target === 'Food')?.amount).toBeCloseTo(85.06, 1);
    expect(shuOff.warnings.some((w) => w.includes('伐木工产生食物'))).toBe(false);
    expect(shuOn.supply?.savedVillagers).toBe(0);
    expect(shuOn.supply?.savedPopulation).toBe(0);
    expect(shuDisabled.total).toBe(83);
    expect(shuDisabled.passiveByproducts).toBeUndefined();

    // 蜀 0 木耗
    const shuZeroWood = calculateProduction(ctx, { civ: 'Shu', age: 4, walk: 3, farm: 1, techs: [], rows: [{ unit: 83, building: 109, count: '1' }] });
    expect(shuZeroWood.warnings.some((w) => w.includes('伐木工产生食物'))).toBe(false);
    expect(shuZeroWood.passiveByproducts?.find((b) => b.source === 'Wood' && b.target === 'Food')?.amount).toBe(0);

    // 波兰合法科技集 + 前线拍城堡 fb=82:4（含 4 圣物与无前线对照）
    const polesDecoded = decodeProduction('?civ=Poles&age=4&walk=3&farm=1&techs=13,14,55,202,203,213,249,278,279,315&rows=1707:101:5,283:101:2&fb=82:4');
    const fq = quoteFrontlineSpend(ctx, polesDecoded.config);
    const polesOff = calculateProduction(ctx, polesDecoded.config, { frontline: fq });
    const polesOn = calculateProduction(ctx, { ...polesDecoded.config, supply: zeroExternalSupply(false) }, { frontline: fq });
    const poles4Relics = calculateProduction(ctx, { ...polesDecoded.config, supply: { ...zeroExternalSupply(false), relics: '4' } }, { frontline: fq, relicData });
    const polesNoFb = calculateProduction(ctx, { ...polesDecoded.config, frontline: undefined });
    expect(polesOff.errors).toEqual([]);
    expect(polesOff.total).toBe(69);
    expect(polesOff.resources.find((r) => r.key === 'Gold')?.rounded).toBe(16);
    expect(polesOff.passiveByproducts?.find((b) => b.source === 'Stone' && b.target === 'Gold')?.amount).toBeCloseTo(54.17, 1);
    expect(polesOff.warnings.some((w) => w.includes('石矿工') && w.includes('黄金'))).toBe(false);
    expect(polesOff.warnings.some((w) => w.includes('磨坊') || w.includes('农田'))).toBe(true);
    const ratesMap = Object.fromEntries(polesNoFb.resources.map((r) => [r.key, r.income])) as Record<'Food' | 'Wood' | 'Gold' | 'Stone', number>;
    const flEval = evaluateFrontlineBuildings(ctx, polesDecoded.config, ratesMap);
    expect(flEval.standaloneRoundedTotal).toBe(7);
    expect(polesNoFb.total).toBe(64);
    expect(polesOff.total - polesNoFb.total).toBe(5);
    expect(polesOn.supply?.savedVillagers).toBe(0);
    expect(polesOn.supply?.savedPopulation).toBe(0);
    expect(poles4Relics.total).toBe(63);
    expect(poles4Relics.supply?.savedVillagers).toBe(6);
    expect(polesNoFb.warnings.some((w) => w.includes('石矿工') && w.includes('黄金'))).toBe(false);

    // 副产盈余 > 毛需（波兰仅前线城堡：石耗产生副产金，黄金毛需 0）
    const polesSurplus = calculateProduction(ctx, { ...polesDecoded.config, rows: [] }, { frontline: fq });
    const goldRow = polesSurplus.resources.find((r) => r.key === 'Gold')!;
    expect(goldRow.spend).toBe(0);
    expect(goldRow.rounded).toBe(0);
    expect(goldRow.netGap).toBe(0);
    expect(goldRow.surplus).toBeGreaterThan(50);
  });

  it('AC5 等价收紧核验：validateCivSupplyConfig 边界顺序与 productionSupplyGather 全任务分支', () => {
    // 不适用文明：仅原串 '0' 豁免，'00'/''/'1' 报错；多字段错误顺序保持一致
    expect(validateCivSupplyConfig('Franks', 4, new Set(), { feitoria: '0', millSheep: '0', millCows: '0', tuntianSoldiers: '0' }).errors).toEqual([]);
    const multiBad = validateCivSupplyConfig('Franks', 4, new Set(), {
      feitoria: '00',
      millSheep: '',
      millCows: '1',
      vineyards: true,
      paperMoney: true,
      tuntian: true,
      tuntianSoldiers: '1',
    });
    expect(multiBad.errors).toEqual([
      '大商站仅适用于葡萄牙帝王时代。',
      '磨坊驻扎牲畜仅适用于瞿折罗。',
      '勃艮第葡萄园仅适用于勃艮第城堡时代及以后。',
      '纸币仅适用于越南帝王时代。',
      '屯田仅适用于魏城堡时代及以后。',
      '屯田陆军存量仅在魏城堡时代及以上且已研究屯田时生效。',
    ]);
    // 葡萄牙严格 age === 4
    expect(validateCivSupplyConfig('Portuguese', 3, new Set(), { feitoria: '1' }).errors).toEqual(['大商站仅适用于葡萄牙帝王时代。']);
    expect(validateCivSupplyConfig('Portuguese', 4, new Set(), { feitoria: '11' }).fieldErrors.feitoria).toContain('0–10');
    // 魏 tuntian 需已研究或勾选
    expect(validateCivSupplyConfig('Wei', 3, new Set(), { tuntianSoldiers: '1' }).errors).toContain('屯田陆军存量仅在魏城堡时代及以上且已研究屯田时生效。');
    expect(validateCivSupplyConfig('Wei', 3, new Set([1061]), { tuntianSoldiers: '201' }).fieldErrors.tuntianSoldiers).toContain('0–200');

    // productionSupplyGather 全部 5 种 foodTask 与条件文明分支
    for (const foodTask of ['farm', 'berries', 'sheep', 'hunt', 'fish'] as const) {
      const pt = productionSupplyGather({ civ: 'Portuguese', age: 4, walk: 3, farm: 1, techs: [], rows: [], supply: { ...zeroExternalSupply(), foodTask } }, new Set());
      expect(pt.byproductEdges.some((e) => e.source === 'Food' && e.target === 'Wood')).toBe(foodTask === 'berries');
      const vr = productionSupplyGather({ civ: 'Varangians', age: 4, walk: 3, farm: 1, techs: [], rows: [], supply: { ...zeroExternalSupply(), foodTask } }, new Set());
      expect(vr.byproductEdges.some((e) => e.source === 'Food' && e.target === 'Gold')).toBe(['sheep', 'hunt', 'fish'].includes(foodTask));
      const kh = productionSupplyGather({ civ: 'Khmer', age: 4, walk: 3, farm: 1, techs: [], rows: [], supply: { ...zeroExternalSupply(), foodTask } }, new Set());
      expect(kh.handledUnsupportedKeys.has('task:farm:workRate')).toBe(foodTask === 'farm');
      const tt = productionSupplyGather({ civ: 'Tatars', age: 4, walk: 3, farm: 1, techs: [], rows: [], supply: { ...zeroExternalSupply(), foodTask } }, new Set());
      expect(tt.appliedLabels.some((l) => l.includes('鞑靼牧羊'))).toBe(foodTask === 'sheep');
    }
    const khZeroFarm = productionSupplyGather({ civ: 'Khmer', age: 4, walk: 3, farm: 0, techs: [], rows: [], supply: zeroExternalSupply() }, new Set());
    expect(khZeroFarm.handledUnsupportedKeys.has('task:farm:workRate')).toBe(false);
  });

  it('P1-1 回归：relics/ships 仅原串 0 省略，空串与 00 原样往返且修改无关字段保留', () => {
    const baseCfg: ProductionConfig = {
      civ: 'Shu',
      age: 4,
      walk: 3,
      farm: 1,
      techs: [],
      rows: [{ unit: 359, building: 12, count: '5' }, { unit: 6, building: 87, count: '6' }],
      supply: zeroExternalSupply(false),
    };
    const encZero = encodeProduction(baseCfg);
    expect(new URLSearchParams(encZero).has('relics')).toBe(false);
    expect(new URLSearchParams(encZero).has('ships')).toBe(false);
    expect(decodeProduction(`?${encZero}`).config.supply?.relics).toBe('0');
    expect(decodeProduction(`?${encZero}`).config.supply?.ships).toBe('0');

    const enc00 = encodeProduction({ ...baseCfg, supply: { ...zeroExternalSupply(false), relics: '00', ships: '00' } });
    expect(enc00).toContain('relics=00');
    expect(enc00).toContain('ships=00');
    expect(decodeProduction(`?${enc00}`).config.supply?.relics).toBe('00');
    expect(decodeProduction(`?${enc00}`).config.supply?.ships).toBe('00');

    const encEmptyShip = encodeProduction({ ...baseCfg, supply: { ...zeroExternalSupply(false), relics: '2', ships: '' } });
    expect(new URLSearchParams(encEmptyShip).get('ships')).toBe('');
    expect(new URLSearchParams(encEmptyShip).get('relics')).toBe('2');
    const encBothEmpty = encodeProduction({ ...baseCfg, supply: { ...zeroExternalSupply(false), relics: '', ships: '' } });
    const pBoth = new URLSearchParams(encBothEmpty);
    expect(pBoth.get('relics')).toBe('');
    expect(pBoth.get('ships')).toBe('');

    const decBoth = decodeProduction(`?${encBothEmpty}`);
    expect(decBoth.config.supply?.relics).toBe('');
    expect(decBoth.config.supply?.ships).toBe('');
    const calcBoth = calculateProduction(ctx, decBoth.config);
    expect(calcBoth.errors).toEqual(['圣物数量须为 0–20 的整数。', '捕鱼船数量须为 0–100 的整数。']);

    const encEdited = encodeProductionPreservingUnfixed({ ...decBoth.config, walk: 4 }, {}, { kind: 'walk' });
    const pEdited = new URLSearchParams(encEdited);
    expect(pEdited.get('walk')).toBe('4');
    expect(pEdited.get('relics')).toBe('');
    expect(pEdited.get('ships')).toBe('');

    const encRestored = encodeProduction({ ...baseCfg, walk: 4, supply: { ...zeroExternalSupply(false), relics: '0', ships: '0' } });
    expect(new URLSearchParams(encRestored).has('relics')).toBe(false);
    expect(new URLSearchParams(encRestored).has('ships')).toBe(false);
    expect(calculateProduction(ctx, decodeProduction(`?${encRestored}`).config).errors).toEqual([]);
  });
});
