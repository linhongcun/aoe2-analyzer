/**
 * Issue #2387 账本、用途聚合、双资源骡车、终点未完工边界、逐字文案与页脚冷加载隔离单测。
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { loadTrees } from '../../src/data';
import { CORE } from '../../src/data/core';
import { ECO } from '../../src/data/eco';
import { ASSUMPTIONS, type EcoData } from '../../src/domain/buildSim';
import { createCashflowRecorder } from '../../src/domain/buildSimOpening';
import type { BuildSimObservationTrace } from '../../src/domain/buildSimObservationTypes';
import type { TimelineSeriesTrace } from '../../src/domain/buildSimTimelineSeries';
import { planCustomBuild, type CustomBuildPlannerContext } from '../../src/domain/customBuildPlanner';
import { georgianAssumption, georgianContext } from '../../src/domain/georgianEconomy';
import { buildSpendPurposeGroupKey, computeRollingResourceLedger } from '../../src/domain/sandboxRollingLedger';
import { buildSpendSummaryEntries } from '../../src/features/builds/sandboxSpendSummary';
import { resolveAutoCampPayment } from '../../src/features/builds/custom/sandboxCashflowLabel';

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
});
