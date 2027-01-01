import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import { evaluateArmyCost } from '../../src/domain/armyCost';
import { armySupplyResearch, projectArmySupply, type ArmySupplySettings } from '../../src/domain/armySupply';
import { calculateProduction, type ProductionConfig } from '../../src/domain/production';
import { productionUnits } from '../../src/domain/productionCatalog';
import { buildArmyCostDuelHandoff, buildTrainTotalDuelHandoff, mixedDataVersion } from '../../src/domain/productionToDuel';
import { trainTotalToProduction } from '../../src/domain/productionTransfer';
import { runSim2d } from '../../src/domain/sim2d/engine';
import { evaluateTrainTotal } from '../../src/domain/trainTotal';
import { MIXED_RULE } from '../../src/domain/mixedFight';
import { buildPeerDuelSpec, resolveUnitPeers } from '../../src/domain/unitPeers';
import { computeUnitSustainedPreview } from '../../src/domain/unitSustainedPreview';
import {
  buildBreakEvenHeroLimit,
  clampHeroCountForMixed,
  clampImplicitHeroGroupParams,
  duelNumericHeroBounds,
  evaluateDuelHeroBlock,
  getDuelHeroTrainLimit,
  heroUnitSwitchQtyPatch,
} from '../../src/features/duel/logic/duelHeroPolicy';
import {
  createDuelModeMemory,
  memoryDecodedDuelParams,
  reconcileDuelModeMemory,
  recordDuelNumericEdit,
  recordMixedFirstRowsAsGroup,
  seedDuelModeMemory,
  setMixedEntryQuantities,
  setMixedRowQtySource,
  swapDuelGroupMemory,
} from '../../src/features/duel/logic/duelModeMemory';
import { decodeDuelParams } from '../../src/domain/duelParams';
import { buildEnterMixedParams } from '../../src/features/duel/logic/duelKiteView';
import { resolve as resolveDuelSide, isUnavail } from '../../src/features/duel/logic/duelSide';
import { resolveMixedSide } from '../../src/features/duel/logic/mixedDuel';
import { buildMixedHeroBannerErrors, isHeroExhaustedElsewhere, remainingMixedHeroQuota } from '../../src/features/duel/logic/mixedHeroPolicy';
import { buildMixedPresetInput, MIXED_HIGHLIGHT_PRESETS } from '../../src/features/duel/logic/mixedPresets';
import { buildSim2dSpecialBundle } from '../../src/features/duel/logic/sim2dSpecialAdapter';
import { evaluateLegacyHeroRows, filterSustainedProductionUnits, heroQtyOnSwitch, summarizeTrainTotalHeroState } from '../../src/features/production/productionHeroPolicy';
import { computeProductionStepDiff, type ProductionStepRecord } from '../../src/features/production/productionStepDiff';
import { DATA_SOURCES } from '../../src/shared/utils/dataInfo';
import { CORE_CATALOG as prodCtx, SIM_CTX as ctx, TREES } from './helpers/coreContext';

const DATA_VER = mixedDataVersion(DATA_SOURCES);
const byId = CORE.unitById;
const getLim = (uid: string | number | null | undefined) => getDuelHeroTrainLimit(uid != null ? byId[Number(uid)] : undefined);
const mustDuel = (uid: number, civ: string, age: 1 | 2 | 3 | 4 = 4, techs: 'f' | [] = 'f') => {
  const s = resolveDuelSide(ctx, byId, { uid, civ, age, ageSet: true, techs }, uid);
  if (isUnavail(s)) throw new Error(`unavailable ${uid} ${civ}`);
  return s;
};
const sideView = (civ: string, rows: { uid: string; qty: string; garrison?: { uid: string; qty: string } }[], buildings?: { bid: string; pos: 'front' | 'middle' | 'rear'; garrison?: { uid: string; qty: string }[] }[]) =>
  resolveMixedSide(ctx, CORE, { civ, age: '4', techs: [], rows, ...(buildings ? { buildings } : {}) }, 'a');

describe('Issue #2812 三国唯一英雄跨工具数量策略', () => {
  it('AC1 & Area A：唯一真源 trainLimit 仅命中 1954/1966/1978 且不误伤非英雄', () => {
    const hits = CORE.units.filter((u) => typeof u.trainLimit === 'number' && u.trainLimit > 0).map((u) => [u.id, u.trainLimit]);
    expect(hits).toEqual([[1954, 1], [1966, 1], [1978, 1]]);
    for (const id of [1790, 1792, 1744, 1746, 2579, 2581, 1123, 1125, 125, 569, 1260]) {
      expect(getDuelHeroTrainLimit(byId[id]), `non-hero ${id}`).toBeNull();
    }
    for (const id of [1954, 1966, 1978]) {
      const peers = resolveUnitPeers(byId[id]!, CORE.units, { unitById: byId })!;
      const spec = buildPeerDuelSpec(peers.columns[0]!, peers.columns[1]!, byId)!;
      expect([spec.mode, spec.budget]).toEqual(['1', null]);
      const prev = computeUnitSustainedPreview({ u: byId[id]!, core: CORE, trees: TREES, context: undefined, canTrain: true, isAlternateForm: false, routeAge: 4 });
      expect(prev?.kind).toBe('single-train');
      if (prev?.kind === 'single-train') {
        expect(prev.trainLimit).toBe(1);
        expect(prev.trainTotalHref).toContain(`units=${id}%3A1`);
      }
    }
  });

  it('Area B：持续生产过滤、B12 旧链、双向转移、单行/重复阻断与转混编双守卫', () => {
    const weiUnits = productionUnits(prodCtx, { civ: 'Wei', age: 4, techs: [], walk: 0, farm: 0, rows: [] });
    const filtered = filterSustainedProductionUnits(weiUnits);
    expect(weiUnits.some((u) => u.id === 1954)).toBe(true);
    expect(filtered.some((u) => u.id === 1954)).toBe(false);
    expect(heroQtyOnSwitch(byId[1954]!, '10')).toBe('1');
    expect(heroQtyOnSwitch(byId[569]!, '10')).toBeUndefined();

    const weiLegacy = evaluateLegacyHeroRows(prodCtx, { civ: 'Wei', age: 4, techs: [], walk: 0, farm: 0, rows: [{ unit: 1954, building: 82, count: '1' }] });
    expect(weiLegacy.get(0)?.linkLabel).toBe('查看训练总价');
    expect(weiLegacy.get(0)?.summaryText).toBe('请更换第 1 行单位或删除该行。');

    const frLegacy = evaluateLegacyHeroRows(prodCtx, { civ: 'Franks', age: 4, techs: [], walk: 0, farm: 0, rows: [{ unit: 1954, building: 82, count: '3' }] });
    expect(frLegacy.get(0)?.linkLabel).toBe('按魏·帝王查看训练总价');
    expect(frLegacy.get(0)?.trainTotalHref).toContain('civ=Wei');
    expect(frLegacy.get(0)?.trainTotalHref).toContain('age=4');
    expect(frLegacy.get(0)?.trainTotalHref).toContain('units=1954%3A1');

    const mixedXfer = trainTotalToProduction(prodCtx, { civ: 'Wei', age: 4, ageRaw: null, techs: [], rows: [{ unit: 1954, qty: '1' }, { unit: 1949, qty: '10' }] });
    expect(mixedXfer.config.rows.map((r) => r.unit)).toEqual([1949]);
    expect(mixedXfer.notice?.source === 'total' && mixedXfer.notice.skipped).toEqual([{ name: '曹操', reason: 'hero' }]);

    const heroOnlyXfer = trainTotalToProduction(prodCtx, { civ: 'Wei', age: 4, ageRaw: null, techs: [], rows: [{ unit: 1954, qty: '1' }] });
    expect(heroOnlyXfer.config.rows).toEqual([]);
    expect(heroOnlyXfer.notice?.source === 'total' && heroOnlyXfer.notice.count).toBe(0);

    const over1 = evaluateTrainTotal(prodCtx, { civ: 'Wei', age: 4, ageRaw: null, techs: [], rows: [{ unit: 1954, qty: '5' }] });
    expect(over1.lines[0]?.status).toBe('badqty');
    expect(over1.lines[0]?.reason).toBe('同场仅限 1 名，请减少数量。');
    expect(summarizeTrainTotalHeroState(over1.lines).alertText).toBe('请修正第 1 行数量。');

    const dup2 = evaluateTrainTotal(prodCtx, { civ: 'Wei', age: 4, ageRaw: null, techs: [], rows: [{ unit: 1954, qty: '1' }, { unit: 1954, qty: '1' }] });
    expect(dup2.lines.map((l) => l.reason)).toEqual(['曹操合计 2 名，请删除一行。', '曹操合计 2 名，请删除一行。']);
    expect(summarizeTrainTotalHeroState(dup2.lines).alertText).toBe('请移除重复的英雄行。');

    const dup3 = evaluateTrainTotal(prodCtx, { civ: 'Wei', age: 4, ageRaw: null, techs: [], rows: [{ unit: 1954, qty: '1' }, { unit: 1954, qty: '1' }, { unit: 1954, qty: '1' }] });
    expect(dup3.lines.every((l) => l.reason === '曹操合计 3 名，请移除重复行。')).toBe(true);

    const armyDup = evaluateArmyCost(prodCtx, { civ: 'Wei', age: '4', done: [], targets: [], rows: [{ unit: 1954, qty: '1' }, { unit: 1954, qty: '1' }] });
    expect(armyDup.training.lines.every((l) => l.status === 'badqty' && l.reason === '曹操合计 2 名，请删除一行。')).toBe(true);

    const armyLeadZero = evaluateArmyCost(prodCtx, { civ: 'Wei', age: '4', done: [], targets: [], rows: [{ unit: 1954, qty: '05' }] });
    expect([armyLeadZero.training.lines[0]?.status, armyLeadZero.training.lines[0]?.reason, armyLeadZero.trainingTotal.Food ?? 0]).toEqual(['badqty', '同场仅限 1 名，请减少数量。', 0]);
    expect(armySupplyResearch(prodCtx, { civ: 'Wei', age: '4', done: [], targets: [], rows: [{ unit: 1954, qty: '05' }] }).heroError).toBe('同场仅限 1 名，请减少数量。');

    const armyLeadDupCfg = { civ: 'Wei', age: '4', done: [], targets: [], rows: [{ unit: 1954, qty: '01' }, { unit: 1954, qty: '1' }] };
    const armyLeadDup = evaluateArmyCost(prodCtx, armyLeadDupCfg);
    expect(armyLeadDup.training.lines.every((l) => l.status === 'badqty' && l.reason === '曹操合计 2 名，请删除一行。')).toBe(true);
    expect([armyLeadDup.trainingTotal.Food ?? 0, armySupplyResearch(prodCtx, armyLeadDupCfg).heroError]).toEqual([0, '曹操合计 2 名，请删除一行。']);
    const armyLeadBig = evaluateArmyCost(prodCtx, { civ: 'Wei', age: '4', done: [], targets: [], rows: [{ unit: 1954, qty: '01001' }] });
    expect([armyLeadBig.training.lines[0]?.status, armyLeadBig.training.lines[0]?.reason]).toEqual(['badqty', '同场仅限 1 名，请减少数量。']);

    const hOver = buildTrainTotalDuelHandoff({ ctx, units: CORE.units, unitById: byId, techById: CORE.techById, civ: 'Wei', age: 4, selectedTechIds: [], lines: [{ unit: byId[1954]!, status: 'ok', qtyValue: 5, deliveredQty: 5, trainCount: 1 }], dataVersion: DATA_VER });
    const hDup = buildTrainTotalDuelHandoff({ ctx, units: CORE.units, unitById: byId, techById: CORE.techById, civ: 'Wei', age: 4, selectedTechIds: [], lines: [{ unit: byId[1954]!, status: 'ok', qtyValue: 1, deliveredQty: 1, trainCount: 1 }, { unit: byId[1954]!, status: 'ok', qtyValue: 1, deliveredQty: 1, trainCount: 1 }], dataVersion: DATA_VER });
    const hArmyDup = buildArmyCostDuelHandoff({ ctx, unitById: byId, techById: CORE.techById, civ: 'Wei', age: 4, ledger: [], lines: [{ unit: byId[1954]!, status: 'ok', qtyValue: 1, deliveredQty: 1, trainCount: 1 }, { unit: byId[1954]!, status: 'ok', qtyValue: 1, deliveredQty: 1, trainCount: 1 }], dataVersion: DATA_VER });
    expect([hOver.enabled, hDup.enabled, hArmyDup.enabled]).toEqual([false, false, false]);
  });

  it('P1-1：ArmySupply 免补给行与源行/配置行双下标解耦 stepDiff', () => {
    const badSrc = { civ: 'Wei', age: '4', done: [], targets: [], rows: [{ unit: 1954, qty: '2' }, { unit: 1949, qty: '5' }] };
    expect(armySupplyResearch(prodCtx, badSrc).heroError).toBe('同场仅限 1 名，请减少数量。');

    const onlyHeroSrc = { civ: 'Wei', age: '4', done: [], targets: [], rows: [{ unit: 1954, qty: '1' }] };
    const onlyHeroProj = projectArmySupply(prodCtx, onlyHeroSrc, { stance: 'current', planned: [], walk: 0, farm: 0, rows: [{ building: 82, count: '2', confirmed: true }] });
    expect([onlyHeroProj.allHeroExempt, onlyHeroProj.config, onlyHeroProj.rows[0]?.isHeroExempt, onlyHeroProj.rows[0]?.configRowIndex]).toEqual([true, null, true, null]);

    const runStep = (sourceRows: { unit: number; qty: string }[], settingsRows: ArmySupplySettings['rows'], expectedBefore: number, expectedAfter: number) => {
      const src = { civ: 'Wei', age: '4', done: [], targets: [], rows: sourceRows };
      const stBefore: ArmySupplySettings = { stance: 'current', planned: [], walk: 0, farm: 0, rows: settingsRows };
      const stAfter: ArmySupplySettings = { ...stBefore, rows: settingsRows.map((r, i) => (i === 1 ? { ...r, count: '2' } : r)) };
      const pBefore = projectArmySupply(prodCtx, src, stBefore);
      const pAfter = projectArmySupply(prodCtx, src, stAfter);
      expect(pBefore.rows[0]?.isHeroExempt).toBe(true);
      expect(pBefore.rows[0]?.configRowIndex).toBeNull();
      expect(pBefore.rows[1]?.configRowIndex).toBe(0);
      const resBefore = calculateProduction(prodCtx, pBefore.config!);
      const resAfter = calculateProduction(prodCtx, pAfter.config!);
      expect([resBefore.total, resAfter.total]).toEqual([expectedBefore, expectedAfter]);
      const rec: ProductionStepRecord = {
        kind: 'count', rowIndex: pBefore.rows[1]!.configRowIndex!, rowKey: null,
        prevSearch: '', prevConfig: pBefore.config as ProductionConfig, prevRowKeys: [],
        afterSearch: '', afterConfig: pAfter.config as ProductionConfig,
        focusAfterUndo: { rowKey: null, rowIndex: 1, control: 'count-input' }, labelPrefix: '第',
      };
      const diff = computeProductionStepDiff(prodCtx, rec, pAfter.config!, null, false);
      expect(diff?.beforeTotal).toBe(expectedBefore);
      expect(diff?.afterTotal).toBe(expectedAfter);
      expect(diff?.outputParts?.before).toBe('3.33');
      expect(diff?.outputParts?.after).toBe('6.67 名/分');
    };

    runStep(
      [{ unit: 1954, qty: '1' }, { unit: 1949, qty: '5' }, { unit: 83, qty: '5' }],
      [{ building: 82, count: '1', confirmed: true }, { building: 82, count: '1', confirmed: true }, { building: 109, count: '1', confirmed: true }],
      23, 41,
    );
    runStep(
      [{ unit: 1954, qty: '1' }, { unit: 1949, qty: '5' }],
      [{ building: 82, count: '1', confirmed: true }, { building: 82, count: '1', confirmed: true }],
      19, 37,
    );
  });

  it('Area C：混编跨通道不变量、多槽冲突文案、配额查询与 #9 后排光环守恒', () => {
    const fieldOver = sideView('Wei', [{ uid: '1954', qty: '2' }]);
    expect(fieldOver.army).toBeNull();
    expect(fieldOver.errors.find((e) => e.heroKey)?.message).toBe('本方曹操限 1 名，请减少数量。');

    const tripleCastleInput = {
      civ: 'Wei', age: '4', techs: [],
      rows: [{ uid: '1954', qty: '1' }],
      buildings: [0, 1, 2].map(() => ({ bid: '82', pos: 'front' as const, garrison: [{ uid: '1954', qty: '20' }] })),
    };
    const tripleOver = sideView('Wei', tripleCastleInput.rows, tripleCastleInput.buildings);
    expect(tripleOver.army).toBeNull();
    expect(tripleOver.errors.filter((e) => e.heroKey)).toHaveLength(4);
    expect(buildMixedHeroBannerErrors(tripleOver.errors).heroBanners).toEqual([expect.objectContaining({ heroKey: 'a:1954', message: '修正 A 方曹操数量' })]);
    expect(remainingMixedHeroQuota(CORE, tripleCastleInput, byId[1954], { kind: 'field', rowIndex: 0 })).toBe(0);
    expect(isHeroExhaustedElsewhere(CORE, tripleCastleInput, byId[1954], { kind: 'field', rowIndex: 0 })).toBe(true);

    const twoCastleInput = {
      civ: 'Wei', age: '4', techs: [], rows: [],
      buildings: [
        { bid: '82', pos: 'front' as const, garrison: [{ uid: '1954', qty: '1' }] },
        { bid: '82', pos: 'rear' as const, garrison: [{ uid: '1954', qty: '1' }] },
      ],
    };
    const twoOver = sideView('Wei', [], twoCastleInput.buildings);
    expect(twoOver.errors.filter((e) => e.heroKey).map((e) => e.message)).toEqual(['曹操驻两处，请移除一处。', '曹操驻两处，请移除一处。']);

    const ram2Over = sideView('Shu', [{ uid: '548', qty: '2', garrison: { uid: '1966', qty: '1' } }]);
    expect(ram2Over.errors.find((e) => e.heroKey)?.message).toBe('2 台共 2 名刘备，请减至 1 台 或空车。');

    expect(sideView('Shu', [{ uid: '548', qty: '1', garrison: { uid: '1966', qty: '2' } }]).errors.find((e) => e.heroKey)?.message).toBe('每车请改为 1 名刘备。');

    expect(sideView('Shu', [{ uid: '548', qty: '1', garrison: { uid: '1966', qty: '1' } }, { uid: '1966', qty: '1' }]).errors.filter((e) => e.heroKey).map((e) => e.message).sort()).toEqual(['冲车已载刘备，请移除一处。', '野战已有刘备，请移除一处。'].sort());

    expect(sideView('Shu', [{ uid: '548', qty: '1', garrison: { uid: '1966', qty: '1' } }]).errors.filter((e) => e.heroKey)).toEqual([]);

    const preset = MIXED_HIGHLIGHT_PRESETS.find((p) => p.id === 'rear-aura-caocao')!;
    const built = buildMixedPresetInput(ctx, CORE, DATA_VER, preset);
    expect(built.ok).toBe(true);
    if (built.ok) {
      const viewA = resolveMixedSide(ctx, CORE, built.input.a, 'a');
      const viewB = resolveMixedSide(ctx, CORE, built.input.b, 'b');
      const bundle = buildSim2dSpecialBundle(
        ctx,
        viewA.rows.map((r, i) => ({ resolved: r.resolved!, count: Number(built.input.a.rows[i]!.qty) })),
        viewB.rows.map((r, i) => ({ resolved: r.resolved!, count: Number(built.input.b.rows[i]!.qty) })),
      );
      const sim = runSim2d({ a: bundle.a, b: bundle.b, options: { seed: 1, recordReplay: false, enabledHookIds: bundle.enabledHookIds } });
      expect(sim.status).toBe('ok');
      if (sim.status === 'ok') {
        expect(sim.summary.winner).toBe('a');
        expect(sim.summary.duration).toBeCloseTo(86.95, 1);
        expect([sim.summary.a.total.alive, sim.summary.a.total.initial + sim.summary.a.total.spawned]).toEqual([41, 100]);
      }
    }
  });

  it('Area D (AC3) & P1-2：单兵恢复精确值、不可行禁用、BreakEven 与 duelModeMemory 防污染', () => {
    const cao = mustDuel(1954, 'Wei');
    const liu = mustDuel(1966, 'Shu');
    const pal = mustDuel(569, 'Franks');

    const rBlock = evaluateDuelHeroBlock({ mode: 'r', A: cao, B: pal, cntA: 3, cntB: 22, budgetErrorParts: null, hasNumericErrors: false, vils: 10, mins: 10 });
    expect(rBlock?.kind).toBe('budget');
    if (rBlock?.kind === 'budget') {
      expect(rBlock.primary).toEqual({ enabled: true, mode: 'r', bud: 1000 });
      expect(rBlock.secondary).toEqual({ enabled: true, label: '切 N vs M（1 vs 22）', na: 1, nb: 22 });
    }

    const wBlock = evaluateDuelHeroBlock({ mode: 'w', A: pal, B: cao, cntA: 21, cntB: 2, budgetErrorParts: null, hasNumericErrors: false, vils: 10, mins: 10 });
    expect(wBlock?.kind === 'budget' && wBlock.primary).toEqual({ enabled: true, mode: 'w', bud: 1050 });
    expect(wBlock?.kind === 'budget' && wBlock.secondary).toEqual({ enabled: true, label: '切 N vs M（21 vs 1）', na: 21, nb: 1 });
    expect(evaluateDuelHeroBlock({ mode: 'w', A: pal, B: cao, cntA: 7, cntB: 0, budgetErrorParts: null, hasNumericErrors: false, vils: 10, mins: 10 })).toBeNull();

    const tBlock = evaluateDuelHeroBlock({ mode: 't', A: cao, B: pal, cntA: 3, cntB: 20, budgetErrorParts: null, hasNumericErrors: false, vils: 10, mins: 10 });
    expect(tBlock?.kind === 'budget' && tBlock.primary).toEqual({ enabled: true, mode: 't', vils: 9, mins: 4 });
    expect(tBlock?.kind === 'budget' && tBlock.secondary).toEqual({ enabled: true, label: '切 N vs M（1 vs 20）', na: 1, nb: 20 });

    const dualBlock = evaluateDuelHeroBlock({ mode: 'r', A: cao, B: liu, cntA: 5, cntB: 5, budgetErrorParts: null, hasNumericErrors: false, vils: 10, mins: 10 });
    expect(dualBlock?.kind === 'budget' && dualBlock.primary).toEqual({ enabled: true, mode: 'r', bud: 1000 });
    expect(dualBlock?.kind === 'budget' && dualBlock.secondary).toEqual({ enabled: true, label: '切 N vs M（1 vs 1）', na: 1, nb: 1 });

    const overSec = evaluateDuelHeroBlock({ mode: 'r', A: cao, B: pal, cntA: 50, cntB: 201, budgetErrorParts: null, hasNumericErrors: false, vils: 10, mins: 10 });
    expect(overSec?.kind === 'budget' && overSec.secondary.enabled).toBe(false);

    const impA = { ...cao, owner: { ...cao.owner, trainLimit: 1 }, training: { ...cao.training, price: { ...cao.training.price, cost: { food: 120000, gold: 0, wood: 0, stone: 0 } } } };
    const noBud = evaluateDuelHeroBlock({ mode: 'r', A: impA, B: pal, cntA: 2, cntB: 2, budgetErrorParts: null, hasNumericErrors: false, vils: 10, mins: 10 });
    expect(noBud?.kind === 'budget' && noBud.primary).toEqual({ enabled: false, disabledReason: '没有双方都能训练的单英雄预算。' });

    expect(buildBreakEvenHeroLimit(cao, pal)).toEqual({ aBlocked: true, bMax: null });
    expect(buildBreakEvenHeroLimit(pal, cao)).toEqual({ aBlocked: false, bMax: 1 });
    expect(duelNumericHeroBounds('na', 'n', cao, pal)).toEqual({ min: 1, max: 1 });
    expect(heroUnitSwitchQtyPatch('n', 'na', byId[1954], {})).toEqual({ na: '1' });
    expect(clampHeroCountForMixed(byId[1954], 10)).toBe(1);
    expect(clampHeroCountForMixed(byId[569], 12)).toBe(12);

    const mem = createDuelModeMemory();
    const spMissA = new URLSearchParams('a=1954.Wei.4.f&b=569.Franks.4.f&m=n&nb=12');
    seedDuelModeMemory(mem, spMissA, null);
    expect(mem.group).toEqual({ na: 10, nb: 10, source: 'default' });
    reconcileDuelModeMemory(mem, spMissA, 'POP', 'k1', 0, getLim);
    expect(mem.group).toEqual({ na: 1, nb: 12, source: 'link' });
    const dMissA = memoryDecodedDuelParams(mem, decodeDuelParams(spMissA), spMissA, { a: 1, b: null });
    expect(clampImplicitHeroGroupParams(spMissA, 'n', cao, pal, dMissA.na, dMissA.nb)).toEqual({ na: 1, nb: 12 });

    const spBad = new URLSearchParams('a=1954.Wei.4.f&b=569.Franks.4.f&m=n&na=5&nb=12');
    const memBad = createDuelModeMemory();
    seedDuelModeMemory(memBad, spBad, getLim);
    expect(memBad.group).toEqual({ na: 10, nb: 10, source: 'default' });
    recordDuelNumericEdit(memBad, 'na', 5, 1);
    expect(memBad.group.na).toBe(10);
    setMixedRowQtySource(memBad, 'a', '5', 1);
    expect(memBad.mixedQty).toBeNull();
    expect(recordMixedFirstRowsAsGroup(memBad, { rule: MIXED_RULE, data: DATA_VER, a: { civ: 'Wei', age: '4', techs: [], rows: [{ uid: '1954', qty: '5' }] }, b: { civ: 'Franks', age: '4', techs: [], rows: [{ uid: '569', qty: '20' }] } }, getLim)).toBe(false);
    expect(memBad.group).toEqual({ na: 10, nb: 10, source: 'manual' });
    swapDuelGroupMemory(mem);
    expect(mem.group).toEqual({ na: 12, nb: 1, source: 'link' });
    setMixedEntryQuantities(mem, '1', 10, 12, undefined, { a: 1, b: null });
    const enterSp = buildEnterMixedParams(cao, pal, '1', { na: 1, nb: 12, cntA: 10, cntB: 12 }, { a: false, b: false });
    expect([JSON.parse(enterSp.get('ma')!).rows[0].qty, JSON.parse(enterSp.get('mb')!).rows[0].qty]).toEqual(['1', '12']);
  });
});
