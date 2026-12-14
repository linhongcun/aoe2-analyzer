import { describe, expect, it } from 'vitest';
import { civs } from '../../src/data';
import { CORE } from '../../src/data/core';
import { ECO } from '../../src/data/eco';
import { getMapPhysicalModel } from '../../src/data/mapModels';
import { trees } from './helpers';
import { planCustomBuild } from '../../src/domain/customBuildPlanner';
import {
  createNomadModelProvider,
  formatNomadClockSec,
  NOMAD_1V1_MODEL_PROVIDER,
  runNomadFirstVillagerTrial,
} from '../../src/domain/nomadTrial';
import { makeSimContext } from '../../src/domain/simulator';
import { planSnapshotSide } from '../../src/domain/sandboxDuelSidePlan';
import { setNomadTrialPublicEnabledForTest } from '../../src/domain/sandboxMapCapability';
import { extractSandboxSnapshotAt } from '../../src/domain/sandboxSnapshotCore';
import {
  getNomadModelProvider,
  registerNomadModelProvider,
  resolveOpeningState,
} from '../../src/domain/sandboxStartConfig';
import type { InitialSetupConfig } from '../../src/domain/sandboxStartTypes';
import { cloneCustomBuildDraft, DEFAULT_CUSTOM_BUILD_DRAFT } from '../../src/features/builds/custom/customBuildCodec';
import { previewSteadyState } from '../../src/features/builds/custom/plannerAdapter';

const nomad1v1 = getMapPhysicalModel('nomad', '1v1')!;

function runFranks(
  overrides: Partial<InitialSetupConfig['overrides']> = {},
  tier: 'min' | 'typical' | 'max' = 'typical',
  loom: 'none' | 'dark' | 'feudal' = 'none',
) {
  const config: InitialSetupConfig = { version: 1, preset: 'nomad', overrides };
  const opening = resolveOpeningState({ config, civ: 'Franks', effectiveMapId: 'nomad', tier, core: CORE, eco: ECO });
  return {
    opening,
    trial: runNomadFirstVillagerTrial({
      civ: 'Franks',
      tier,
      opening,
      loom,
      targetAge: 3,
      eco: ECO,
      modelOverride: nomad1v1,
    }),
  };
}

describe('标准游牧 1v1 落城至首名新训村民试算（全 56 文明、单次扣费、缺口、失败码与 0 侦察 PK 联验）', () => {
  it('法兰克三档验收正例：中档关织布 3:02.43、近档开织布 3:12.83、远档关织布 3:26.88，单次扣费且建成前 0 产民', () => {
    const mid = runFranks({}, 'typical', 'none').trial;
    expect(mid.status).toBe('completed');
    expect(mid.walkToTcMaxTiles).toBeCloseTo(53.94, 2);
    expect(mid.tcDropAtSec).toBeCloseTo(67.425, 3);
    expect(mid.tcCompleteAtSec).toBeCloseTo(157.425, 3);
    expect(mid.firstVilCompleteAtSec).toBeCloseTo(182.425, 3);
    expect(formatNomadClockSec(mid.firstVilCompleteAtSec!)).toBe('约 3:02.43');
    expect(mid.startVillagers).toBe(3);
    expect(mid.endVillagers).toBe(4);
    expect(mid.startStock).toEqual({ food: 200, wood: 475, gold: 100, stone: 300 });
    expect(mid.afterTcDropStock).toEqual({ food: 200, wood: 200, gold: 100, stone: 200 });
    expect(mid.endStock).toEqual({ food: 150, wood: 200, gold: 100, stone: 200 });

    // 现金流守恒：首城地基恰 1 笔，建成前零其他事件，入列首民恰 1 笔
    const foundationEvents = mid.cashflowEvents.filter((e) => e.kind === 'build_foundation');
    expect(foundationEvents).toHaveLength(1);
    expect(foundationEvents[0]!.delta).toEqual({ food: 0, wood: -275, gold: 0, stone: -100 });
    expect(mid.cashflowEvents.filter((e) => e.atSec < mid.tcCompleteAtSec! && e.kind !== 'build_foundation')).toEqual([]);
    const trainEvents = mid.cashflowEvents.filter((e) => e.kind === 'train_start');
    expect(trainEvents).toHaveLength(1);
    expect(trainEvents[0]!.atSec).toBeCloseTo(mid.tcCompleteAtSec!, 6);
    expect(trainEvents[0]!.delta).toEqual({ food: -50, wood: 0, gold: 0, stone: 0 });
    expect(mid.preservedGoalNoteZh).toContain('城堡时代');

    // 近档 + 开织布：42.26 / 0.8 = 52.825 + 90 + 25(织布) + 25(首民) = 192.825s => 3:12.83
    const nearLoom = runFranks({}, 'min', 'dark').trial;
    expect(nearLoom.status).toBe('completed');
    expect(nearLoom.loomExecuted).toBe(true);
    expect(nearLoom.loomCompleteAtSec).toBeCloseTo(52.825 + 90 + 25, 3);
    expect(nearLoom.firstVilCompleteAtSec).toBeCloseTo(192.825, 3);
    expect(formatNomadClockSec(nearLoom.firstVilCompleteAtSec!)).toBe('约 3:12.83');
    expect(nearLoom.endStock).toEqual({ food: 150, wood: 200, gold: 50, stone: 200 });

    // 远档 + 关织布：73.50 / 0.8 = 91.875 + 90 + 25 = 206.875s => 3:26.88
    const far = runFranks({}, 'max', 'none').trial;
    expect(far.status).toBe('completed');
    expect(far.firstVilCompleteAtSec).toBeCloseTo(206.875, 3);
    expect(formatNomadClockSec(far.firstVilCompleteAtSec!)).toBe('约 3:26.88');
  });

  it('精确库存边界与缺口反例：275W/100S 用尽可建，274W/99S 零扣费，49F 建城不扣训练费，满人口拒入列', () => {
    // 恰好 275W/100S/50F：完整用尽建成并出首民
    const exact = runFranks({ food: 50, wood: 275, gold: 0, stone: 100 }).trial;
    expect(exact.status).toBe('completed');
    expect(exact.endStock).toEqual({ food: 0, wood: 0, gold: 0, stone: 0 });

    // 274W -> cannot_drop_tc，零扣费
    const shortWood = runFranks({ food: 200, wood: 274, gold: 100, stone: 100 }).trial;
    expect(shortWood.status).toBe('cannot_drop_tc');
    expect(shortWood.deficits).toEqual([{ res: 'wood', need: 275, have: 274, shortfall: 1 }]);
    expect(shortWood.cashflowEvents).toEqual([]);
    expect(shortWood.tcCompleteAtSec).toBeNull();
    expect(shortWood.firstVilCompleteAtSec).toBeNull();

    // 99S -> cannot_drop_tc，零扣费
    const shortStone = runFranks({ food: 200, wood: 275, gold: 100, stone: 99 }).trial;
    expect(shortStone.status).toBe('cannot_drop_tc');
    expect(shortStone.deficits).toEqual([{ res: 'stone', need: 100, have: 99, shortfall: 1 }]);
    expect(shortStone.cashflowEvents).toEqual([]);

    // 274W & 99S 双缺 -> cannot_drop_tc，零扣费
    const shortBoth = runFranks({ food: 200, wood: 274, gold: 100, stone: 99 }).trial;
    expect(shortBoth.status).toBe('cannot_drop_tc');
    expect(shortBoth.deficits).toEqual([
      { res: 'wood', need: 275, have: 274, shortfall: 1 },
      { res: 'stone', need: 100, have: 99, shortfall: 1 },
    ]);

    // 49F -> 首城建成且单次扣 275W/100S，但未扣 50F 训练费
    const shortFood = runFranks({ food: 49, wood: 275, gold: 0, stone: 100 }).trial;
    expect(shortFood.status).toBe('cannot_train_food');
    expect(shortFood.deficits).toEqual([{ res: 'food', need: 50, have: 49, shortfall: 1 }]);
    expect(shortFood.tcCompleteAtSec).toBeCloseTo(157.425, 3);
    expect(shortFood.firstVilCompleteAtSec).toBeNull();
    expect(shortFood.cashflowEvents.filter((e) => e.kind === 'build_foundation')).toHaveLength(1);
    expect(shortFood.cashflowEvents.filter((e) => e.kind === 'train_start')).toHaveLength(0);
    expect(shortFood.endStock).toEqual({ food: 49, wood: 0, gold: 0, stone: 0 });

    // 满人口 -> 首城建成但无法入列，未扣训练费
    const baseOpening = resolveOpeningState({
      config: { version: 1, preset: 'nomad', overrides: {} },
      civ: 'Franks',
      effectiveMapId: 'nomad',
      core: CORE,
      eco: ECO,
    });
    const fullPopOpening = { ...baseOpening, tcPopulationPerTc: 3 };
    const fullPop = runNomadFirstVillagerTrial({
      civ: 'Franks',
      tier: 'typical',
      opening: fullPopOpening,
      loom: 'none',
      targetAge: 3,
      eco: ECO,
      modelOverride: nomad1v1,
    });
    expect(fullPop.status).toBe('cannot_train_pop');
    expect(fullPop.tcCompleteAtSec).not.toBeNull();
    expect(fullPop.firstVilCompleteAtSec).toBeNull();
    expect(fullPop.cashflowEvents.filter((e) => e.kind === 'train_start')).toHaveLength(0);
  });

  it('全 56 文明扫描：每文明首城单次扣 275W/100S、建成前 0 产民/0 补房，特殊文明逐条核实', () => {
    expect(civs.length).toBe(56);
    for (const c of civs) {
      const opening = resolveOpeningState({
        config: { version: 1, preset: 'nomad', overrides: {} },
        civ: c.en,
        effectiveMapId: 'nomad',
        tier: 'typical',
        core: CORE,
        eco: ECO,
      });
      expect(opening.playability, `${c.en} playability`).toEqual({ kind: 'playable', mode: 'nomad_first_vil_trial' });
      expect(opening.nomadSupplyIncluded, `${c.en} supply`).toEqual({ food: 0, wood: 275, gold: 0, stone: 100 });

      const res = runNomadFirstVillagerTrial({
        civ: c.en,
        tier: 'typical',
        opening,
        loom: 'none',
        targetAge: 3,
        eco: ECO,
        modelOverride: nomad1v1,
      });

      // 首城扣费恰 1 次且精准 -275W/-100S（不含马里木折）
      const foundations = res.cashflowEvents.filter((e) => e.kind === 'build_foundation');
      expect(foundations, `${c.en} foundation`).toHaveLength(1);
      expect(foundations[0]!.delta, `${c.en} foundation delta`).toEqual({ food: 0, wood: -275, gold: 0, stone: -100 });
      // 建成前严禁任何产民或非地基事件
      expect(
        res.cashflowEvents.filter((e) => e.atSec < res.tcCompleteAtSec! && e.kind !== 'build_foundation'),
        `${c.en} no pre-TC events`,
      ).toEqual([]);

      if (c.en === 'Chinese') {
        expect(res.status).toBe('cannot_train_food');
        expect(res.deficits).toEqual([{ res: 'food', need: 50, have: 0, shortfall: 50 }]);
        expect(res.postTcVillagers).toBe(6);
        expect(res.endVillagers).toBe(6);
        expect(res.milestones.find((m) => m.kind === 'tc_complete')?.popCap).toBe(15);
      } else {
        expect(res.status, `${c.en} status`).toBe('completed');
        expect(res.firstVilCompleteAtSec, `${c.en} doneAt`).not.toBeNull();
      }

      if (c.en === 'Berbers') {
        expect(res.villagerSpeedTilesPerSec).toBeCloseTo(0.84, 6);
        expect(res.tcDropAtSec).toBeCloseTo(53.94 / 0.84, 3);
      }
      if (c.en === 'Romans') {
        expect(res.tcBuildDurationSec).toBeCloseTo(90 / 1.05, 3);
      }
      if (c.en === 'Spanish' || c.en === 'Sicilians') {
        expect(res.tcBuildDurationSec).toBeCloseTo(90, 4);
      }
      if (c.en === 'Persians') {
        expect(res.milestones.some((m) => m.kind === 'post_tc_grant')).toBe(true);
        expect(res.firstVilCompleteAtSec! - res.firstVilQueueAtSec!).toBeCloseTo(25 / 1.05, 3);
      }
      if (c.en === 'Hindustanis') {
        const trainEv = res.cashflowEvents.find((e) => e.kind === 'train_start');
        expect(trainEv?.delta.food).toBe(-46);
      }
      if (c.en === 'Mayans') {
        expect(res.postTcVillagers).toBe(4);
        expect(res.endVillagers).toBe(5);
      }
      if (c.en === 'Huns') {
        expect(res.milestones.find((m) => m.kind === 'tc_complete')?.popCap).toBe(200);
        expect(res.startStock.wood).toBe(375);
      }
      if (c.en === 'Georgians') {
        expect(res.milestones.some((m) => m.kind === 'post_tc_bonus_building')).toBe(true);
      }
    }

    // 中国手填 50F 可完成首名新训村民（6 -> 7）
    const cnWith50F = resolveOpeningState({
      config: { version: 1, preset: 'nomad', overrides: { food: 50 } },
      civ: 'Chinese',
      effectiveMapId: 'nomad',
      tier: 'typical',
      core: CORE,
      eco: ECO,
    });
    const cnTrial = runNomadFirstVillagerTrial({
      civ: 'Chinese',
      tier: 'typical',
      opening: cnWith50F,
      loom: 'none',
      targetAge: 3,
      eco: ECO,
      modelOverride: nomad1v1,
    });
    expect(cnTrial.status).toBe('completed');
    expect(cnTrial.endVillagers).toBe(7);
    expect(formatNomadClockSec(cnTrial.firstVilCompleteAtSec!)).toBe('约 3:02.43');

    // 哥特 1 秒织布 + 西班牙织布 +20 金
    const gothsLoom = runNomadFirstVillagerTrial({
      civ: 'Goths',
      tier: 'typical',
      opening: resolveOpeningState({
        config: { version: 1, preset: 'nomad', overrides: {} },
        civ: 'Goths',
        effectiveMapId: 'nomad',
        core: CORE,
        eco: ECO,
      }),
      loom: 'dark',
      targetAge: 3,
      eco: ECO,
      modelOverride: nomad1v1,
    });
    expect(gothsLoom.loomCompleteAtSec! - gothsLoom.tcCompleteAtSec!).toBeCloseTo(1, 4);

    const spanishLoom = runNomadFirstVillagerTrial({
      civ: 'Spanish',
      tier: 'typical',
      opening: resolveOpeningState({
        config: { version: 1, preset: 'nomad', overrides: {} },
        civ: 'Spanish',
        effectiveMapId: 'nomad',
        core: CORE,
        eco: ECO,
      }),
      loom: 'dark',
      targetAge: 3,
      eco: ECO,
      modelOverride: nomad1v1,
    });
    expect(spanishLoom.endStock.gold).toBe(70); // 100 - 50 + 20
  });

  it('4 类 failureCode 1 对 1 映射 OpeningPlayability；手填四项库存绕过 unverified_supply 且不叠加补给', () => {
    const prev = getNomadModelProvider();
    try {
      // 1. release_gated
      setNomadTrialPublicEnabledForTest(false);
      const stGated = resolveOpeningState({
        config: { version: 1, preset: 'nomad', overrides: {} },
        civ: 'Franks',
        effectiveMapId: 'nomad',
        core: CORE,
        eco: ECO,
      });
      expect(stGated.playability.kind).toBe('restricted_nomad');
      setNomadTrialPublicEnabledForTest(null);

      // 2. missing_walk_path
      const noWalkModel = structuredClone(nomad1v1);
      if (noWalkModel.nomadProfile?.villagerSpreadTiles) {
        noWalkModel.nomadProfile = {
          ...noWalkModel.nomadProfile,
          villagerSpreadTiles: {
            ...noWalkModel.nomadProfile.villagerSpreadTiles,
            walkToTcMax: { min: 0, p10: 0, p50: 0, p90: 0, max: 0 },
          },
        };
      }
      registerNomadModelProvider(createNomadModelProvider({ modelOverride: noWalkModel }));
      const stPath = resolveOpeningState({
        config: { version: 1, preset: 'nomad', overrides: {} },
        civ: 'Franks',
        effectiveMapId: 'nomad',
        core: CORE,
        eco: ECO,
      });
      expect(stPath.playability).toMatchObject({ kind: 'missing_evidence', failureCode: 'missing_walk_path' });

      // 3. unverified_supply -> 默认缺证，手填四项后绕过且不叠加补给
      registerNomadModelProvider(createNomadModelProvider({ supplyVerifiedOverride: false }));
      const stUnverified = resolveOpeningState({
        config: { version: 1, preset: 'nomad', overrides: {} },
        civ: 'Franks',
        effectiveMapId: 'nomad',
        core: CORE,
        eco: ECO,
      });
      expect(stUnverified.playability).toMatchObject({ kind: 'missing_evidence', failureCode: 'unverified_supply' });

      const stManual = resolveOpeningState({
        config: { version: 1, preset: 'nomad', overrides: { food: 200, wood: 475, gold: 100, stone: 300 } },
        civ: 'Franks',
        effectiveMapId: 'nomad',
        core: CORE,
        eco: ECO,
      });
      expect(stManual.playability).toEqual({ kind: 'playable', mode: 'nomad_first_vil_trial' });
      expect(stManual.stock).toEqual({ food: 200, wood: 475, gold: 100, stone: 300 });
      expect(stManual.nomadSupplyIncluded).toEqual({ food: 0, wood: 0, gold: 0, stone: 0 });

      // 4. unverified_civ_rule
      registerNomadModelProvider(createNomadModelProvider({ unverifiedRuleZh: '建造速度' }));
      const stRule = resolveOpeningState({
        config: { version: 1, preset: 'nomad', overrides: {} },
        civ: 'Franks',
        effectiveMapId: 'nomad',
        core: CORE,
        eco: ECO,
      });
      expect(stRule.playability).toMatchObject({
        kind: 'missing_evidence',
        failureCode: 'unverified_civ_rule',
        headlineZh: '建造速度尚未核实',
      });
    } finally {
      setNomadTrialPublicEnabledForTest(null);
      registerNomadModelProvider(prev ?? NOMAD_1V1_MODEL_PROVIDER);
    }
  });

  it('previewSteadyState 游牧分流绕过 validateCustomBuildGoal；三散民 0 侦察快照带入 PK 判 zero_starting_scout 绝不凭空多算 1 名侦察', () => {
    const nomadDraft = {
      ...cloneCustomBuildDraft(DEFAULT_CUSTOM_BUILD_DRAFT),
      civ: 'Franks',
      mapId: 'nomad',
      opening: { version: 1 as const, preset: 'nomad' as const, overrides: {} },
    };
    const preview = previewSteadyState({ core: CORE, trees }, nomadDraft);
    expect(preview.ok).toBe(true);
    if (preview.ok) {
      expect(preview.mode).toBe('nomad_trial');
    }

    // 通用三散民 0 侦察（自定义 opening: scouts=0）走完整方案后导出单位 PK 快照：绝不凭空多算 1 名侦察单位
    const zeroScoutPlan = planCustomBuild(
      { core: CORE, trees, eco: ECO },
      {
        schemaVersion: 1,
        civ: 'Franks',
        targetAge: 2,
        milestoneBuildings: [],
        steadyProduction: [{ unitId: 83, buildingId: 109, count: 1 }],
        techs: { loom: 'dark', ecoTechs: [] },
        opening: { version: 1, preset: 'standard', overrides: { scouts: 0 } },
      },
    );
    expect(zeroScoutPlan.status).toBe('feasible');
    expect(zeroScoutPlan.timeline).toBeDefined();
    expect(zeroScoutPlan.timeline!.combatTrace?.startScouts).toBe(0);

    const snapshot = extractSandboxSnapshotAt(zeroScoutPlan.timeline!, 300);
    expect(snapshot.startingScoutCount).toBe(0);

    const sidePlan = planSnapshotSide({
      side: 'a',
      snapshot,
      core: CORE,
      trees,
      simCtx: makeSimContext(CORE.techs, trees),
      options: { includeStartingScout: true },
    });
    expect(sidePlan.startingScout).toMatchObject({
      count: 0,
      available: false,
      included: false,
      unavailableKind: 'zero_starting_scout',
      disabledReasonZh: '本次开局没有初始侦察单位。',
    });
    expect(sidePlan.rows.some((r) => r.unitId === 448)).toBe(false);
  });
});
