/**
 * Issue #2387 账本、用途聚合、双资源骡车、终点未完工边界、逐字文案与页脚冷加载隔离单测。
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { loadTrees } from '../../src/data';
import { CORE } from '../../src/data/core';
import { ECO } from '../../src/data/eco';
import '../../src/data/mapModels';
import { ASSUMPTIONS, type EcoData } from '../../src/domain/buildSim';
import { createCashflowRecorder } from '../../src/domain/buildSimOpening';
import type { BuildSimObservationTrace } from '../../src/domain/buildSimObservationTypes';
import type { TimelineSeriesTrace } from '../../src/domain/buildSimTimelineSeries';
import { planCustomBuild, type CustomBuildPlannerContext } from '../../src/domain/customBuildPlanner';
import { georgianAssumption, georgianContext } from '../../src/domain/georgianEconomy';
import { buildSpendPurposeGroupKey, computeRollingResourceLedger } from '../../src/domain/sandboxRollingLedger';
import { buildSpendSummaryEntries } from '../../src/features/builds/sandboxSpendSummary';
import { resolveAutoCampPayment } from '../../src/features/builds/custom/sandboxCashflowLabel';
import { decodeCustomBuildQuery } from '../../src/features/builds/custom/customBuildCodec';
import { reconcileDraftForCivAge, rulesForCustomBuild } from '../../src/features/builds/custom/customBuildCatalog';
import { goalFromDraft } from '../../src/features/builds/custom/plannerAdapter';
import type { GoldRelocateReceipt } from '../../src/domain/buildHarassmentTypes';
import {
  classifyGoldRelocateCompareEntry,
  evaluateArenaBuyStoneOutcome,
  extractTargetCastleDoneAt,
  isArenaCastleBuyStoneEligible,
  runArenaBuyStoneCompare,
  runHarassmentGoldCompare,
} from '../../src/domain/sandboxCounterfactual';

const eco = ECO as unknown as EcoData;
let ctx: CustomBuildPlannerContext;

beforeAll(async () => {
  ctx = { core: CORE, trees: await loadTrees(), eco };
});

describe('#2387 账本隔离、复合 groupKey、双资源骡车与未完工边界', () => {
  it('auto_camp 纳入 sandboxRollingLedger.SPEND_KINDS 且严格排除于 buildSimOpening.SPEND_KINDS', () => {
    const rec = createCashflowRecorder({ food: 200, wood: 200, gold: 100, stone: 200 }, { used: 4, cap: 5 });
    rec.recordSpend(5, null, 'auto_camp', { food: 200, wood: 200, gold: 100, stone: 200 }, { food: 0, wood: 100, gold: 0, stone: 0 }, {
      entityKind: 'building',
      entityId: 562,
      count: 1,
      labelZh: '建筑 562',
      campSource: 'auto_camp',
      campTask: 'wood',
    });
    const summary = rec.buildSummary();
    // 开局首笔付款不得把 auto_camp 算作开局延迟支出
    expect(summary.firstDeferredPayment).toBeNull();

    // 滚动账本必须把 auto_camp 计入 paidOut 且守恒残差为 0
    const obs: BuildSimObservationTrace = {
      schemaVersion: 1,
      preSpendStock: { food: 200, wood: 200, gold: 100, stone: 200 },
      stepPreStock: [],
      cashflowEvents: rec.events(),
      buildings: [],
      units: [],
      stepActions: [],
      ledgerComplete: true,
    };
    const series: TimelineSeriesTrace = {
      endSec: 10,
      landingEndSec: 10,
      samples: [
        { atSec: 0, reachedAge: 1, activeTcCount: 1, aliveVillagers: 3, combatArmyCount: 0, fishingShips: 0, stock: { food: 200, wood: 200, gold: 100, stone: 200 }, villagers: { food: 3, wood: 0, gold: 0, stone: 0, build: 0, harassed: 0, idle: 0 }, cumulativeGathered: { food: 0, wood: 0, gold: 0, stone: 0 }, popUsed: 4, popCap: 5 },
        { atSec: 10, reachedAge: 1, activeTcCount: 1, aliveVillagers: 3, combatArmyCount: 0, fishingShips: 0, stock: { food: 200, wood: 100, gold: 100, stone: 200 }, villagers: { food: 3, wood: 0, gold: 0, stone: 0, build: 0, harassed: 0, idle: 0 }, cumulativeGathered: { food: 0, wood: 0, gold: 0, stone: 0 }, popUsed: 4, popCap: 5 },
      ],
    };
    const wood10 = computeRollingResourceLedger(obs, series, 10, 'wood');
    expect(wood10.paidOut).toBe(100);
    expect(wood10.residualError).toBeLessThan(1e-9);
    expect(wood10.spendByPurpose).toHaveLength(1);
    expect(wood10.spendByPurpose[0]!.campSource).toBe('auto_camp');
    expect(wood10.spendByPurpose[0]!.campTask).toBe('wood');
    expect(wood10.spendByPurpose[0]!.groupKey).toBe(buildSpendPurposeGroupKey(rec.events()[0]!));
  });

  it('同窗同建筑族不同来源/工种不碰撞；按 maxSeq 为最近建营优先留位并保留完整无障碍名', () => {
    const rec = createCashflowRecorder({ food: 500, wood: 500, gold: 200, stone: 200 }, { used: 4, cap: 5 });
    let cur = { food: 500, wood: 500, gold: 200, stone: 200 };
    const spend = (
      atSec: number,
      kind: 'build_foundation' | 'auto_camp' | 'train_start',
      cost: { food?: number; wood?: number; gold?: number },
      meta: { entityKind: 'building' | 'unit'; entityId: number; labelZh: string; campSource?: 'step' | 'auto_camp'; campTask?: 'wood' | 'gold' | 'stone' },
    ) => {
      const before = { ...cur };
      const c = { food: cost.food ?? 0, wood: cost.wood ?? 0, gold: cost.gold ?? 0, stone: 0 };
      rec.recordSpend(atSec, kind === 'auto_camp' ? null : 1, kind, before, c, { ...meta, count: 1 });
      cur = { food: cur.food - c.food, wood: cur.wood - c.wood, gold: cur.gold - c.gold, stone: cur.stone };
    };
    // 大额非建营项 + 规划采金营地 + 较新的亚美尼亚双资源骡车自动增营（采石）
    spend(10, 'train_start', { food: 180, gold: 150 }, { entityKind: 'unit', entityId: 38, labelZh: '单位 38 ×1' });
    spend(20, 'build_foundation', { wood: 100 }, { entityKind: 'building', entityId: 584, labelZh: '建筑 584', campSource: 'step', campTask: 'gold' });
    spend(25, 'build_foundation', { wood: 175 }, { entityKind: 'building', entityId: 101, labelZh: '建筑 101' });
    spend(30, 'auto_camp', { food: 15, wood: 60 }, { entityKind: 'building', entityId: 1808, labelZh: '建筑 1808', campSource: 'auto_camp', campTask: 'stone' });

    const obs: BuildSimObservationTrace = {
      schemaVersion: 1,
      preSpendStock: { food: 500, wood: 500, gold: 200, stone: 200 },
      stepPreStock: [],
      cashflowEvents: rec.events(),
      buildings: [],
      units: [],
      stepActions: [],
      ledgerComplete: true,
    };
    const series: TimelineSeriesTrace = {
      endSec: 40,
      landingEndSec: 40,
      samples: [
        { atSec: 0, reachedAge: 1, activeTcCount: 1, aliveVillagers: 3, combatArmyCount: 0, fishingShips: 0, stock: { food: 500, wood: 500, gold: 200, stone: 200 }, villagers: { food: 3, wood: 0, gold: 0, stone: 0, build: 0, harassed: 0, idle: 0 }, cumulativeGathered: { food: 0, wood: 0, gold: 0, stone: 0 }, popUsed: 4, popCap: 5 },
        { atSec: 40, reachedAge: 1, activeTcCount: 1, aliveVillagers: 3, combatArmyCount: 0, fishingShips: 0, stock: cur, villagers: { food: 3, wood: 0, gold: 0, stone: 0, build: 0, harassed: 0, idle: 0 }, cumulativeGathered: { food: 0, wood: 0, gold: 0, stone: 0 }, popUsed: 4, popCap: 5 },
      ],
    };
    const byRes = {
      food: computeRollingResourceLedger(obs, series, 40, 'food'),
      wood: computeRollingResourceLedger(obs, series, 40, 'wood'),
      gold: computeRollingResourceLedger(obs, series, 40, 'gold'),
      stone: computeRollingResourceLedger(obs, series, 40, 'stone'),
    };
    // 同建筑 ID 若来源或工种不同（如 584 step/gold vs 1808 auto_camp/stone）绝不合并
    expect(byRes.wood.spendByPurpose).toHaveLength(3);
    // 最近建营（maxSeq 最大：自动增营 · 骡车（采石））必然置顶留位并跨食木合并展示
    const entries = buildSpendSummaryEntries(byRes, CORE);
    expect(entries).toHaveLength(4);
    expect(entries[0]!.isCamp).toBe(true);
    expect(entries[0]!.parts.food).toBe(15);
    expect(entries[0]!.parts.wood).toBe(60);
    expect(entries[0]!.fullLabel).toContain('自动增营');
    expect(entries[0]!.fullLabel).toContain('采石');
    expect(entries[0]!.level1Label).not.toContain('（采石）');
    expect(entries[0]!.level2Label).toBe('自动增营');
    expect(entries[0]!.ariaLabel).toContain('自动增营');
    expect(entries[0]!.ariaLabel).toContain('采石');
    expect(entries[0]!.ariaLabel).toContain('食 15');
    expect(entries[0]!.ariaLabel).toContain('木 60');
  });

  it('亚美尼亚 25:00 多 TC 触发骡车自动增营：单笔现金流同刻扣食+木且零残差；终点未完工营地不提前计入 autoCampsBuilt', () => {
    // 亚美尼亚双资源骡车建营（规划建营与/或延展自动增营）同刻单笔扣食+木且双资源滚动账本零残差
    const arm = planCustomBuild(ctx, {
      civ: 'Armenians',
      targetAge: 3,
      milestoneBuildings: [{ buildingId: 109, count: 1 }, { buildingId: 87, count: 2 }],
      steadyProduction: [
        { unitId: 83, buildingId: 109, count: 2 },
        { unitId: 24, buildingId: 87, count: 2 },
      ],
      techs: { loom: 'dark', ecoTechs: [14, 202, 203, 213] },
      horizonSec: 1500,
    });
    expect(arm.status).toBe('feasible');
    const obs = arm.timeline!.observationTrace!;
    const muleEvs = obs.cashflowEvents.filter((e) => e.entityId === 1808 && (e.kind === 'auto_camp' || e.kind === 'build_foundation'));
    expect(muleEvs.length).toBeGreaterThanOrEqual(2);
    const muleEv = muleEvs.find((e) => e.kind === 'auto_camp') ?? muleEvs[0]!;
    expect(muleEv.delta.food).toBeLessThan(0);
    expect(muleEv.delta.wood).toBeLessThan(0);
    // 双资源单次付款在食物与木材滚动账本均严格守恒
    const ser = arm.timeline!.timelineSeries!;
    expect(computeRollingResourceLedger(obs, ser, muleEv.atSec, 'food').residualError).toBeLessThan(1e-5);
    expect(computeRollingResourceLedger(obs, ser, muleEv.atSec, 'wood').residualError).toBeLessThan(1e-5);
    // autoCampsBuilt 只计已完成座数，与 observationTrace.buildings 中 source==='auto_camp' 且 doneAt!==null 严格一致
    const completedAuto = obs.buildings.filter((b) => b.source === 'auto_camp' && b.doneAt !== null && b.doneAt <= 1500).length;
    expect(arm.timeline!.macroTrace?.autoCampsBuilt).toBe(completedAuto);
  });

  it('逐字说明文案去旧句且 SandboxScienceFooter 保持零仿真引擎静态冷加载导入', () => {
    expect(ASSUMPTIONS.join('\n')).not.toContain('行走距离固定');
    expect(ASSUMPTIONS.join('\n')).toContain('同一营地内，伐木从第 3 人、第 5 人和第 7 人起逐档变慢');
    // 格鲁吉亚禁用赠车分支（移除 tech:925）保留正常提示且不含旧「行走距离固定」
    const ecoNoGeo = structuredClone(eco);
    ecoNoGeo.civEco.Georgians = ecoNoGeo.civEco.Georgians!.filter((r) => (r as { tech?: number }).tech !== 925);
    const geoNoCart = georgianContext(ecoNoGeo);
    expect(geoNoCart.start).toBe(false);
    const geoNote = georgianAssumption(ecoNoGeo, geoNoCart);
    expect(geoNote).toContain('未应用起始免费骡车');
    expect(geoNote).not.toContain('行走距离固定');

    // SandboxScienceFooter 不得静态导入 buildSim / customBuildPlanner / CORE
    const footerSrc = readFileSync(resolve('src/features/builds/SandboxScienceFooter.tsx'), 'utf8');
    expect(footerSrc).not.toMatch(/from\s+['"][^'"]*(?:buildSim|customBuildPlanner|data\/core)['"]/);
    expect(footerSrc).toContain('同一营地人多时，外侧村民回仓更慢');
    expect(footerSrc).toContain('预计在剩余时间内能收回造价和停采损失时，才会增营、刷新或前移');
  });

  it('P2-2：自动增营 cashflowSeqs 指向缺失或无扣款事件时禁用跳时并按缺记录兜底', () => {
    const cfBySeq = new Map([
      [10, { delta: { food: -15, wood: -60, gold: 0, stone: 0 } }],
      [11, { delta: { food: 0, wood: 0, gold: 0, stone: 0 } }],
    ]);
    // 正常记录：解析出完整食+木扣款并允许跳时
    expect(resolveAutoCampPayment({ paidAt: 1184, cashflowSeqs: [10] }, cfBySeq, true)).toEqual({
      costs: [
        { res: 'food', amount: 15 },
        { res: 'wood', amount: 60 },
      ],
      missingRecord: false,
    });
    // 损坏引用（seq 不存在）即使 ledgerComplete=true 且 paidAt 合法，也必须禁用跳时且清空金额
    expect(resolveAutoCampPayment({ paidAt: 1184, cashflowSeqs: [999] }, cfBySeq, true)).toEqual({
      costs: [],
      missingRecord: true,
    });
    // 空引用或无实际负扣款事件同样按缺记录兜底
    expect(resolveAutoCampPayment({ paidAt: 1184, cashflowSeqs: [] }, cfBySeq, true)).toEqual({
      costs: [],
      missingRecord: true,
    });
    expect(resolveAutoCampPayment({ paidAt: 1184, cashflowSeqs: [11] }, cfBySeq, true)).toEqual({
      costs: [],
      missingRecord: true,
    });
  });

  it('recordGatherDeposit：共享 prevAfter、有界 delta 缓存、同刻夹入采集、-0 归一化与大库存边界', () => {
    // 1) 连续入账共享 prevAfter 与 delta；超 4096 上限后仍正常分配并保持不可变只读值
    const rec = createCashflowRecorder({ food: 0, wood: 0, gold: 0, stone: 0 }, { used: 4, cap: 5 });
    const stock = { food: 0, wood: 0, gold: 0, stone: 0 };
    const prev1 = stock.food;
    stock.food += 0.5;
    rec.recordGatherDeposit(1.0, 'food', prev1, 0.5, stock, '食物交存');
    const prev2 = stock.food;
    stock.food += 0.5;
    rec.recordGatherDeposit(1.1, 'food', prev2, 0.5, stock, '食物交存');
    const [ev1, ev2] = rec.events();
    expect(ev2!.before).toBe(ev1!.after);
    expect(ev2!.delta).toBe(ev1!.delta);
    expect(Object.getPrototypeOf(ev1)).toBe(Object.prototype);
    expect(Object.keys(ev1!)).toEqual(['atSec', 'seq', 'stepIndex', 'kind', 'entityKind', 'before', 'delta', 'after', 'labelZh']);
    // 极小正数 / -0 / NaN 均跳过记账且不推进 seq
    expect(rec.recordGatherDeposit(1.2, 'food', stock.food, 1e-10, stock, '食物交存')).toBeNull();
    expect(rec.recordGatherDeposit(1.2, 'food', stock.food, -0, stock, '食物交存')).toBeNull();
    expect(rec.recordGatherDeposit(1.2, 'food', stock.food, Number.NaN, stock, '食物交存')).toBeNull();
    expect(rec.events()).toHaveLength(2);
    // 库存外部不连续变更时断链重置，绝不沿用过期 prevAfter
    stock.wood = 11;
    const prev3 = stock.food;
    stock.food += 1;
    rec.recordGatherDeposit(1.3, 'food', prev3, 1, stock, '食物交存');
    const ev3 = rec.events()[2]!;
    expect(ev3.before).not.toBe(ev2!.after);
    expect(ev3.before.wood).toBe(11);
    expect(ev3.after.food).toBe(2);
    // 超过每资源 4096 项缓存上限后仍精确记账
    for (let i = 1; i <= 4100; i++) {
      const amt = 0.01 * i;
      const pv = stock.gold;
      stock.gold += amt;
      rec.recordGatherDeposit(2.0, 'gold', pv, amt, stock, '黄金交存');
    }
    const lastGold = rec.events().at(-1)!;
    expect(lastGold.delta.gold).toBeCloseTo(41, 12);
    // 大库存 1e8 + 1e-8 边界保持与 before + amount 完全一致
    const bigRec = createCashflowRecorder({ food: 1e8, wood: 0, gold: 0, stone: -0 }, { used: 4, cap: 5 });
    const bigStock = { food: 1e8, wood: 0, gold: 0, stone: -0 };
    bigStock.food += 1e-8;
    bigRec.recordGatherDeposit(3.0, 'food', 1e8, 1e-8, bigStock, '食物交存');
    const bigEv = bigRec.events()[0]!;
    expect(Object.is(bigEv.before.stone, -0)).toBe(true);
    expect(Object.is(bigEv.after.stone, 0)).toBe(true);
    expect(Object.is(bigEv.delta.food, 1e-8)).toBe(true);
    expect(Object.is(bigEv.after.food, 1e8 + 1e-8)).toBe(true);

    // 2) 5s 同刻夹入采集（含与不含前置 mule_relocate）必须完整保留全部同刻非采集事件与 lastAtPay.after
    for (const withPreMarker of [false, true]) {
      const r = createCashflowRecorder({ food: 200, wood: 200, gold: 0, stone: 0 }, { used: 4, cap: 5 });
      const st = { food: 200, wood: 200, gold: 0, stone: 0 };
      if (withPreMarker) r.recordMarker(5, null, 'mule_relocate', { ...st }, { labelZh: '骡车前移' });
      const dep = () => {
        const pv = st.food;
        st.food += 1;
        r.recordGatherDeposit(5, 'food', pv, 1, st, '食物交存');
      };
      dep();
      const b1 = { ...st };
      st.food -= 50;
      r.recordSpend(5, null, 'train_start', b1, { food: 50, wood: 0, gold: 0, stone: 0 }, { entityKind: 'unit', entityId: 83, count: 1, labelZh: '村民 ×1' });
      dep();
      const b2 = { ...st };
      st.wood -= 25;
      r.recordSpend(5, null, 'auto_house', b2, { food: 0, wood: 25, gold: 0, stone: 0 }, { entityKind: 'building', entityId: 70, count: 1, labelZh: '自动补房 ×1' });
      dep();
      const fdp = r.buildSummary().firstDeferredPayment!;
      expect(fdp.eventsAtPaymentSec.map((e) => `${e.seq}:${e.kind}`)).toEqual(
        withPreMarker ? ['1:mule_relocate', '3:train_start', '5:auto_house'] : ['2:train_start', '4:auto_house'],
      );
      expect(fdp.depositsBeforePayment).toEqual({ food: 1, wood: 0, gold: 0, stone: 0 });
      expect(fdp.afterStock).toEqual({ food: 152, wood: 175, gold: 0, stone: 0 });
    }
  });
});

describe('issue 2587 module B & C: harassment compare & arena castle buy-stone', () => {
  const solveQuery = (query: string) => {
    const qs = query.startsWith('?') ? query.slice(1) : query;
    const decoded = decodeCustomBuildQuery(new URLSearchParams(qs), rulesForCustomBuild(ctx));
    const reconciled = reconcileDraftForCivAge(ctx, decoded.draft);
    return planCustomBuild(ctx, goalFromDraft(reconciled.draft));
  };

  it('classifies gold_relocate 7 states and short-circuits both unbuilt_no_miners & unbuilt_insufficient_resources', () => {
    const makeGr = (patch: Partial<GoldRelocateReceipt>): GoldRelocateReceipt => ({
      type: 'gold_relocate', inputIndex: 0, atSec: 720, campStrategy: 'build_camp', targetSite: 'secondary',
      relocatedMiners: 4, delayedToFirstArrival: false,
      distances: { targetSite: 'secondary', secondaryGoldToTcTiles: 10, secondarySourceTier: 'generic_default', secondarySourceLabelZh: '默认', relocateWalkTiles: 6, relocateSourceTier: 'orthogonal_formula', relocateSourceLabelZh: '正交', isOutsideWallThirdGold: false },
      relocateSecPerWorker: 6, carriedPreservedGold: 0, campBuildingId: 584, campBuildingNameZh: '采矿场',
      campCost: { food: 0, wood: 100, gold: 0, stone: 0 }, campPaid: false, campPaidAt: null, campCompletedAt: null,
      campBuildersCount: 1, campBuildDurationSec: 35, campWaitResourceSec: 0, campPopAdded: 0,
      campStatus: 'completed', unbuiltReasonZh: null, outsideThirdGoldMinedGross: 0, outsideThirdGoldMinedNet: 0,
      ...patch,
    });
    expect(classifyGoldRelocateCompareEntry(makeGr({ campStatus: 'unbuilt_insufficient_resources', campWaitResourceSec: 200 }))).toBe('short_circuit_unbuilt');
    expect(classifyGoldRelocateCompareEntry(makeGr({ campStatus: 'unbuilt_no_miners' }))).toBe('no_relocation');
    expect(classifyGoldRelocateCompareEntry(makeGr({ campStatus: 'after_sim_end' }))).toBe('no_relocation');
    expect(classifyGoldRelocateCompareEntry(makeGr({ campStatus: 'completed_after_wait', campWaitResourceSec: 30 }))).toBe('primary_build_vs_tc');
    expect(classifyGoldRelocateCompareEntry(makeGr({ campStatus: 'completed_after_wait', campWaitResourceSec: 29.9 }))).toBe('secondary_build_vs_tc');
    expect(classifyGoldRelocateCompareEntry(makeGr({ campStrategy: 'walk_tc', campStatus: 'walk_tc' }))).toBe('secondary_tc_vs_build');

    const britArena = solveQuery('?v=1&civ=Britons&map=arena&loom=0&deer=3&ev=gr:720:t');
    const britGr = britArena.timeline!.harassmentReport!.receipts.find((r): r is GoldRelocateReceipt => r.type === 'gold_relocate')!;
    const britCmp = runHarassmentGoldCompare({ ctx, result: britArena, timeline: britArena.timeline!, receipt: britGr });
    expect(britCmp).toMatchObject({ status: 'identical_unbuilt', identicalReason: 'no_miners', canApply: false });

    const genArena = solveQuery('?v=1&map=arena&loom=0&deer=3&ev=gr:720:t');
    const genGr = genArena.timeline!.harassmentReport!.receipts.find((r): r is GoldRelocateReceipt => r.type === 'gold_relocate')!;
    const genCmp = runHarassmentGoldCompare({ ctx, result: genArena, timeline: genArena.timeline!, receipt: genGr });
    expect(genCmp).toMatchObject({ status: 'identical_unbuilt', identicalReason: 'insufficient_resources', canApply: false });
  });

  it('replays Britons and Generic 12:00 build_camp vs walk_tc preserving 10:30 raid', () => {
    const brit = solveQuery('?v=1&civ=Britons&map=arabia&bld=109:1&prod=83:109:2&ev=rs:630:w:4:30,gr:720:c&hz=20');
    const britGr = brit.timeline!.harassmentReport!.receipts.find((r): r is GoldRelocateReceipt => r.type === 'gold_relocate')!;
    expect(britGr.campWaitResourceSec).toBeCloseTo(121.8, 1);
    const cmp = runHarassmentGoldCompare({ ctx, result: brit, timeline: brit.timeline!, receipt: britGr });
    expect(cmp.status).toBe('ok');
    expect(cmp.hasMacroLedger).toBe(true);
    expect(cmp.canApply).toBe(true);
    expect(cmp.alternative!.timeSec! - cmp.current.timeSec!).toBeCloseTo(-31.5, 1);
    expect(cmp.alternative!.villagers! - cmp.current.villagers!).toBe(2);
    expect(Math.round(cmp.alternative!.netEcoSurplus! - cmp.current.netEcoSurplus!)).toBe(-11);
    expect(cmp.preservedOtherLabelZh).toContain('10:30');

    const gen = solveQuery('?v=1&map=arabia&bld=109:1&prod=83:109:2&ev=rs:630:w:4:30,gr:720:c&hz=20');
    const genGr = gen.timeline!.harassmentReport!.receipts.find((r): r is GoldRelocateReceipt => r.type === 'gold_relocate')!;
    const genCmp = runHarassmentGoldCompare({ ctx, result: gen, timeline: gen.timeline!, receipt: genGr });
    expect(genCmp.status).toBe('ok');
    expect(Math.abs(genCmp.alternative!.timeSec! - genCmp.current.timeSec!)).toBeLessThanOrEqual(0.1);
    expect(Math.round(genCmp.alternative!.netEcoSurplus! - genCmp.current.netEcoSurplus!)).toBe(129);
  });

  it('uses real timelineSeries end villagers (not last step trigger) for non-horizon Bengalis & Generic compare', () => {
    const ben = solveQuery('?v=1&civ=Bengalis&map=arabia&bld=109:1&prod=83:109:2&ev=rs:630:w:4:30,gr:720:c');
    const benGr = ben.timeline!.harassmentReport!.receipts.find((r): r is GoldRelocateReceipt => r.type === 'gold_relocate')!;
    const benCmp = runHarassmentGoldCompare({ ctx, result: ben, timeline: ben.timeline!, receipt: benGr });
    expect(benCmp.status).toBe('ok');
    expect(benCmp.hasMacroLedger).toBe(false);
    expect([benCmp.current.villagers, benCmp.alternative!.villagers]).toEqual([47, 46]);
    expect(ben.timeline!.timelineSeries!.endSec).toBeCloseTo(1242.1, 1);
    expect(benCmp.current.timeLabelZh).toBe('到达城堡时代');
    expect(benCmp.current.timeSec).toBeCloseTo(1065.2, 1);

    const genNoHz = solveQuery('?v=1&map=arabia&bld=109:1&prod=83:109:2&ev=rs:630:w:4:30,gr:720:c');
    const genNoHzGr = genNoHz.timeline!.harassmentReport!.receipts.find((r): r is GoldRelocateReceipt => r.type === 'gold_relocate')!;
    const genNoHzCmp = runHarassmentGoldCompare({ ctx, result: genNoHz, timeline: genNoHz.timeline!, receipt: genNoHzGr });
    expect(genNoHzCmp.status).toBe('ok');
    expect(genNoHzCmp.hasMacroLedger).toBe(false);
    expect([genNoHzCmp.current.villagers, genNoHzCmp.alternative!.villagers]).toEqual([42, 42]);
    expect([Math.round(genNoHzCmp.current.stockTotal!), Math.round(genNoHzCmp.alternative!.stockTotal!)]).toEqual([1298, 1427]);
  });

  const assertArenaCivs = (cases: readonly [string, string, number, number][]) => {
    for (const [civ, expectedVerdict, expectedDelta, expectedGold] of cases) {
      const base = solveQuery(`?v=1&civ=${civ}&map=arena&bld=82:1&loom=0&deer=3`);
      const cmp = runArenaBuyStoneCompare({ ctx, result: base, timeline: base.timeline! });
      expect(cmp.verdict, civ).toBe(expectedVerdict);
      expect(cmp.deltaSec, civ).toBeCloseTo(expectedDelta, 1);
      expect(cmp.goldSpent, civ).toBe(expectedGold);
      expect(cmp.stoneGained, civ).toBe(200);
      expect(cmp.executedLots, civ).toBe(2);
    }
  };

  it('arena buy-stone eligibility, buy2_faster civs & Saracens 276G', () => {
    expect(isArenaCastleBuyStoneEligible({ mapId: 'arena', buildings: [{ buildingId: 82, count: 1 }], marketStrategy: 'none' })).toBe(true);
    expect(isArenaCastleBuyStoneEligible({ mapId: 'arabia', buildings: [{ buildingId: 82, count: 1 }], marketStrategy: 'none' })).toBe(false);
    expect(isArenaCastleBuyStoneEligible({ mapId: 'arena', buildings: [{ buildingId: 1251, count: 1 }], marketStrategy: 'none' })).toBe(false);
    expect(isArenaCastleBuyStoneEligible({ mapId: 'arena', buildings: [{ buildingId: 82, count: 1 }], marketStrategy: 'buy-stone-castle' })).toBe(false);
    assertArenaCivs([
      ['Franks', 'buy2_faster', -201.5, 341],
      ['Saracens', 'buy2_faster', -172.6, 276],
      ['Incas', 'buy2_faster', -102.9, 341],
    ]);
  });

  it('arena buy-stone near_tie civs (Italians, Shu)', () => {
    assertArenaCivs([
      ['Italians', 'near_tie', -0.6, 341],
      ['Shu', 'near_tie', 2.0, 341],
    ]);
  });

  it('arena buy-stone mine_faster civs (Sicilians, Spanish, Generic)', () => {
    assertArenaCivs([
      ['Sicilians', 'mine_faster', 47.6, 341],
      ['Spanish', 'mine_faster', 8.2, 341],
      ['Generic', 'mine_faster', 47.6, 341],
    ]);
  });

  it('arena buy-stone 1/2 gold shortfall, missing_market, multi-castle N-th & 3.0/3.1s tie boundary', () => {
    const shortBase = solveQuery('?v=1&map=arena&bld=82:1&loom=0&deer=3&ev=gr:720:t&ov=gd:25');
    const shortCmp = runArenaBuyStoneCompare({ ctx, result: shortBase, timeline: shortBase.timeline! });
    expect(shortCmp).toMatchObject({ verdict: 'insufficient_lots', executedLots: 1, goldSpent: 169, stoneGained: 100, isGoldShortfall: true, canApplyBuy2: false });

    const mm = evaluateArenaBuyStoneOutcome({
      noneTimeline: shortBase.timeline,
      targetCastleCount: 1,
      buy2Result: {
        status: 'feasible',
        timeline: {
          ...shortBase.timeline!,
          marketTrades: [],
          marketFailures: [{
            step: 1, at: 500, reason: 'missing_market', resource: 'Stone', direction: 'buy',
            plannedLots: 2, executedLots: 0, failedLot: 1, shortfallResource: null,
            needed: 0, available: 0, shortfall: 0, fee: 0.3, basePriceUnchanged: 130,
            stockAfter: { food: 0, wood: 0, gold: 0, stone: 0 }, reasonZh: '尚未建成市场，无法买石。',
          }],
        },
      },
    });
    expect(mm).toMatchObject({ verdict: 'insufficient_lots', isGoldShortfall: false, failureReasonZh: '尚未建成市场，无法买石。', canApplyBuy2: false });

    const fakeTl = (doneAtList: number[]) => ({
      ...shortBase.timeline!,
      marketTrades: [
        { step: 1, at: 500, lot: 1, plannedLots: 2, resource: 'Stone' as const, direction: 'buy' as const, fee: 0.3, baseBefore: 130, goldDelta: -169, resourceDelta: 100, stockBefore: { food: 0, wood: 0, gold: 0, stone: 0 }, stockAfter: { food: 0, wood: 0, gold: 0, stone: 0 }, nextQuote: { base: 132, buy: 172, sell: 92 } },
        { step: 1, at: 500, lot: 2, plannedLots: 2, resource: 'Stone' as const, direction: 'buy' as const, fee: 0.3, baseBefore: 132, goldDelta: -172, resourceDelta: 100, stockBefore: { food: 0, wood: 0, gold: 0, stone: 0 }, stockAfter: { food: 0, wood: 0, gold: 0, stone: 0 }, nextQuote: { base: 134, buy: 174, sell: 94 } },
      ],
      marketFailures: [],
      customTrace: { ...shortBase.timeline!.customTrace!, buildingEvents: doneAtList.map((d) => ({ building: 82, count: 1, startedAt: d - 100, doneAt: d, builders: 4, villagerSeconds: 400, returned: {} })) },
    });
    expect(extractTargetCastleDoneAt(fakeTl([1000, 1200]), 2)).toBe(1200);
    expect(extractTargetCastleDoneAt(fakeTl([1000]), 2)).toBeNull();
    expect(evaluateArenaBuyStoneOutcome({ noneTimeline: fakeTl([1000]), buy2Result: { status: 'feasible', timeline: fakeTl([1003.0]) }, targetCastleCount: 1 }).verdict).toBe('near_tie');
    expect(evaluateArenaBuyStoneOutcome({ noneTimeline: fakeTl([1000]), buy2Result: { status: 'feasible', timeline: fakeTl([1003.1]) }, targetCastleCount: 1 }).verdict).toBe('mine_faster');
  });
});
