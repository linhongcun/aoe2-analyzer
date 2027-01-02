/**
 * 非标准开局（无城 0-TC、全零/低木、1 民、超人口）与动态开局步骤文案生成。
 * 与 planGenerator.ts 分离以守住文件行数上限并确保标准快路径零退化。
 */
import type { Action, Task } from '../buildOrder';
import type { EcoData } from '../buildSim';
import { canBuildingServeCampTask, isCampResourceTask } from '../buildSimCampSlots';
import { resolveCivBuildingPop } from '../buildSimMechanisms';
import { evaluateZeroTcOpening, type ZeroTcFeasibilityCheck } from '../sandboxStartConfig';
import type { Trees } from '../types';
import type { BuilderPlan, NormalizedCustomBuildGoal } from './types';
import type { createPlanWriter } from './planHelpers';

type Writer = ReturnType<typeof createPlanWriter>;

export interface OpeningPlanResult {
  readonly openingBuilders: number;
  readonly loomAtOpening: boolean;
  readonly zeroTcUsed: boolean;
  readonly extraWaitForTc: boolean;
}

/** 排放开局步骤与可选前期施工计划；标准开局快路径 100% 保持原动作序列。 */
export function emitOpeningSteps(input: {
  readonly goal: NormalizedCustomBuildGoal;
  readonly eco: EcoData;
  readonly trees?: Trees;
  readonly writer: Writer;
  readonly noHouses: boolean;
  readonly builderPlans: BuilderPlan[];
}): OpeningPlanResult {
  const { goal, eco, trees, writer, noHouses, builderPlans } = input;
  const { emit, addSame, safeMove } = writer;
  const opening = goal.opening;
  const startVils = opening.villagers;
  const isChinese = goal.civ === 'Chinese';
  const housePop = Math.max(1, resolveCivBuildingPop(eco, goal.civ, 70));
  const herdWord = goal.mapFood.herd === 'cow' ? '牛' : '羊';
  const loomAtOpening =
    opening.townCenterCount === 1 && !noHouses && (goal.civ === 'Chinese' || goal.civ === 'Mayans') && goal.techs.loom === 'dark';

  // 1) 通用无城（tc = 0）分支 A / B
  if (opening.townCenterCount === 0) {
    const check: ZeroTcFeasibilityCheck = evaluateZeroTcOpening(opening, goal.civ, eco, trees);
    const tcBuilders = Math.min(startVils, 3);
    const defBonusVils = opening.deferredOnFirstTc.bonusVillagers.reduce((s, x) => s + x.count, 0);

    if (check.kind === 'build_tc_immediately') {
      emit(
        startVils,
        [
          { type: 'gather', task: 'hunt', count: startVils },
          { type: 'build', building: 109, count: 1 },
        ],
        `通用无城开局，${tcBuilders} 人立即建造首座城镇中心。`,
      );
      builderPlans.push({
        buildingId: 109,
        builders: tcBuilders,
        fromPriority: ['hunt', 'wood', 'berries', 'gold', 'stone'],
        returnPlan: { hunt: tcBuilders },
        onlyBeforeFirstTc: true,
      });
      const remWood = Math.max(0, opening.stock.wood - check.tcCost.wood);
      const postTcActs: Action[] = [];
      if (defBonusVils > 0) postTcActs.push({ type: 'gather', task: 'hunt', count: defBonusVils });
      const needHouseNow = !noHouses && goal.simParams.autoHouses && remWood >= 25;
      const houseCount = needHouseNow ? (isChinese ? 1 : remWood >= 50 ? 2 : 1) : 0;
      if (houseCount > 0) postTcActs.push({ type: 'build', building: 70, count: houseCount });
      if (!noHouses && remWood < 25 && startVils + defBonusVils >= 2) {
        postTcActs.push(...safeMove('hunt', 'wood', 1));
      }
      if (postTcActs.length > 0) {
        const note =
          defBonusVils > 0
            ? `首城完工获得 ${defBonusVils} 名赠民${houseCount > 0 ? `并盖 ${houseCount} 座房子` : ''}。`
            : houseCount > 0
              ? `首城完工，盖 ${houseCount} 座房子并开始训练村民。`
              : '首城完工，分派 1 人伐木准备住房。';
        emit(startVils + defBonusVils, postTcActs, note, undefined, {
          waitForBuilt: [109],
          ...(houseCount > 0 ? { houseText: [`盖 ${houseCount} 座房子`] } : {}),
        });
      }
      return { openingBuilders: 0, loomAtOpening: false, zeroTcUsed: true, extraWaitForTc: postTcActs.length === 0 };
    }

    if (check.kind === 'build_dropoff_then_tc' && check.campSequence.length > 0) {
      const seq = check.campSequence;
      const firstCamp = seq[0]!;
      const firstTask: Task = firstCamp.gatherTaskAfterBuilt === 'berries' && goal.mapFood.berries === 0 ? 'hunt' : firstCamp.gatherTaskAfterBuilt;
      const firstCampTask = isCampResourceTask(firstTask) && canBuildingServeCampTask(firstCamp.buildingId, firstTask) ? firstTask : undefined;
      emit(
        startVils,
        [
          { type: 'gather', task: firstTask, count: startVils },
          { type: 'build', building: firstCamp.buildingId, count: 1, ...(firstCampTask ? { campTask: firstCampTask } : {}) },
        ],
        '通用无城开局，先建交存建筑以采集首城所需资源。',
      );
      builderPlans.push({
        buildingId: firstCamp.buildingId,
        builders: 1,
        fromPriority: [firstTask, 'wood', 'berries', 'hunt', 'stone'],
        returnPlan: { [firstTask]: 1 },
      });

      let prevCampId = firstCamp.buildingId;
      for (let i = 1; i < seq.length; i++) {
        const camp = seq[i]!;
        const cTask =
          isCampResourceTask(camp.gatherTaskAfterBuilt) && canBuildingServeCampTask(camp.buildingId, camp.gatherTaskAfterBuilt)
            ? camp.gatherTaskAfterBuilt
            : undefined;
        addSame(
          '前置交存建筑完工后补建下一处交存点。',
          [{ type: 'build', building: camp.buildingId, count: 1, ...(cTask ? { campTask: cTask } : {}) }],
          undefined,
          { waitForBuilt: [prevCampId] },
        );
        builderPlans.push({
          buildingId: camp.buildingId,
          builders: 1,
          fromPriority: [firstTask, 'wood', 'berries', 'hunt', 'stone'],
          returnPlan: { [firstTask]: 1 },
        });
        prevCampId = camp.buildingId;
      }

      const lastCamp = seq[seq.length - 1]!;
      const tcPrepActs: Action[] = [];
      const needWood = opening.stock.wood < check.tcCost.wood || seq.some((c) => c.cost.wood > 0);
      const needStone = opening.stock.stone < check.tcCost.stone;
      if (needWood && writer.alloc.wood === 0) {
        const moveFrom: Task = writer.alloc.berries > 0 ? 'berries' : writer.alloc.stone > 0 ? 'stone' : 'hunt';
        const wantWood = needStone && startVils >= 2 ? Math.max(1, startVils - 1) : startVils;
        tcPrepActs.push(...safeMove(moveFrom, 'wood', wantWood));
      }
      if (needStone && writer.alloc.stone === 0 && startVils >= 2) {
        const moveFrom: Task = writer.alloc.wood > 1 ? 'wood' : writer.alloc.berries > 0 ? 'berries' : 'hunt';
        tcPrepActs.push(...safeMove(moveFrom, 'stone', 1));
      }
      tcPrepActs.push({ type: 'build', building: 109, count: 1 });
      addSame('攒够首城资源后立即建造首座城镇中心。', tcPrepActs, undefined, { waitForBuilt: [lastCamp.buildingId] });
      const tcReturnB: Partial<Record<Task, number>> =
        writer.alloc.wood >= tcBuilders
          ? { wood: tcBuilders }
          : {
              ...(writer.alloc.wood > 0 ? { wood: writer.alloc.wood } : {}),
              ...(writer.alloc.stone > 0 ? { stone: Math.min(writer.alloc.stone, tcBuilders - writer.alloc.wood) } : {}),
            };
      builderPlans.push({
        buildingId: 109,
        builders: tcBuilders,
        fromPriority: ['wood', 'stone', 'berries', 'hunt', 'gold'],
        returnPlan: Object.keys(tcReturnB).length > 0 ? tcReturnB : { wood: tcBuilders },
        onlyBeforeFirstTc: true,
      });

      const postActs: Action[] = [];
      if (defBonusVils > 0) postActs.push({ type: 'gather', task: 'hunt', count: defBonusVils });
      if (writer.alloc.stone > 0) postActs.push(...safeMove('stone', 'hunt', writer.alloc.stone));
      if (writer.alloc.berries > 0) postActs.push(...safeMove('berries', 'hunt', writer.alloc.berries));
      const keepWood = !noHouses && startVils >= 2 ? 1 : 0;
      if (writer.alloc.wood > keepWood) postActs.push(...safeMove('wood', 'hunt', writer.alloc.wood - keepWood));
      else if (writer.alloc.wood < keepWood && writer.alloc.hunt > 1) postActs.push(...safeMove('hunt', 'wood', keepWood - writer.alloc.wood));
      if (postActs.length > 0) {
        emit(
          startVils + defBonusVils,
          postActs,
          defBonusVils > 0 ? `首城完工获得 ${defBonusVils} 名赠民并转入常规采集。` : '首城完工，转入常规采食与伐木。',
          undefined,
          { waitForBuilt: [109] },
        );
      }
      return { openingBuilders: 0, loomAtOpening: false, zeroTcUsed: true, extraWaitForTc: postActs.length === 0 };
    }
  }

  // 2) 超人口开局（如 10 民 + 3 侦察 = 13/5）
  if (opening.overPop) {
    const housesNeeded = Math.max(1, Math.ceil((opening.popUsed - opening.popCap + 2) / housePop));
    const houseCostWood = housesNeeded * 25;
    if (goal.simParams.autoHouses && !noHouses) {
      if (opening.stock.wood >= houseCostWood) {
        const builders = Math.min(2, startVils);
        const acts: Action[] = [
          { type: 'gather', task: 'build', count: builders },
          { type: 'build', building: 70, count: housesNeeded },
        ];
        if (startVils > builders) acts.push({ type: 'gather', task: 'hunt', count: startVils - builders });
        if (loomAtOpening) acts.push({ type: 'research', tech: 22 });
        emit(
          startVils,
          acts,
          `开局人口超容，${builders} 人立即盖 ${housesNeeded} 座房子，其余村民采食。`,
          undefined,
          { houseText: [`盖 ${housesNeeded} 座房子`] },
        );
        return { openingBuilders: builders, loomAtOpening, zeroTcUsed: false, extraWaitForTc: false };
      }
      const woodWorkers = Math.min(3, Math.max(1, startVils - 1));
      const foodWorkers = startVils - woodWorkers;
      const gatherActs: Action[] = [{ type: 'gather', task: 'wood', count: woodWorkers }];
      if (foodWorkers > 0) gatherActs.push({ type: 'gather', task: 'hunt', count: foodWorkers });
      emit(startVils, gatherActs, `开局人口超容且木材不足，先派 ${woodWorkers} 人伐木交存以补建房屋。`);
      addSame(`木材就绪后补盖 ${housesNeeded} 座房子恢复训练。`, [{ type: 'build', building: 70, count: housesNeeded }], undefined, {
        houseText: [`补盖 ${housesNeeded} 座房子`],
      });
      return { openingBuilders: 0, loomAtOpening: false, zeroTcUsed: false, extraWaitForTc: false };
    }
    emit(startVils, [{ type: 'gather', task: 'hunt', count: startVils }], '开局人口超容且已关闭自动造房，全部村民先采食。');
    return { openingBuilders: 0, loomAtOpening: false, zeroTcUsed: false, extraWaitForTc: false };
  }

  // 3) 全零 / 低木开局（t = 0 木材不足以盖首房，严禁 t = 0 锁定施工者）
  const firstHouseWoodNeed = noHouses ? 0 : isChinese ? 25 : 50;
  if (!noHouses && opening.stock.wood < firstHouseWoodNeed) {
    if (startVils === 1) {
      const startTask: Task = opening.popUsed >= opening.popCap ? 'wood' : 'hunt';
      emit(
        1,
        [{ type: 'gather', task: startTask, count: 1 }],
        startTask === 'wood' ? '开局木材与住房不足，1 名村民先伐木交存再补房。' : '开局库存不足，1 名村民先采食交存再训练村民。',
      );
      if (opening.popUsed >= opening.popCap && goal.simParams.autoHouses) {
        addSame('交存足够木材后盖 1 座房子。', [{ type: 'build', building: 70, count: 1 }], undefined, { houseText: ['盖 1 座房子'] });
      }
      return { openingBuilders: 0, loomAtOpening: false, zeroTcUsed: false, extraWaitForTc: false };
    }
    const woodWorkers = 1;
    const foodWorkers = startVils - woodWorkers;
    emit(
      startVils,
      [
        { type: 'gather', task: 'hunt', count: foodWorkers },
        { type: 'gather', task: 'wood', count: woodWorkers },
      ],
      `开局木材不足，${foodWorkers} 人先采食、${woodWorkers} 人先伐木交存，攒够后再补建房屋。`,
    );
    if (opening.popUsed >= opening.popCap && goal.simParams.autoHouses) {
      addSame('木材交存后补盖 1 座房子恢复训练。', [{ type: 'build', building: 70, count: 1 }], undefined, { houseText: ['补盖 1 座房子'] });
    }
    return { openingBuilders: 0, loomAtOpening: false, zeroTcUsed: false, extraWaitForTc: false };
  }

  // 4) 1 民有木开局
  if (startVils === 1) {
    emit(1, [{ type: 'gather', task: 'hunt', count: 1 }], '单民开局先集中采食以尽快产出第 2 名村民。');
    return { openingBuilders: 0, loomAtOpening: false, zeroTcUsed: false, extraWaitForTc: false };
  }

  // 5) 标准兼容快路径（100% 保持既有动作序列，仅动态修复中国关织布机文案）
  const openingBuilders = noHouses || isChinese ? 0 : 1;
  const openingHouses = noHouses ? 0 : isChinese || housePop >= 10 ? 1 : 2;
  const openingActs: Action[] = [];
  if (isChinese) {
    openingActs.push({ type: 'gather', task: 'hunt', count: startVils }, { type: 'build', building: 70, count: 1 });
  } else {
    if (openingBuilders > 0) openingActs.push({ type: 'gather', task: 'build', count: openingBuilders }, { type: 'build', building: 70, count: openingHouses });
    if (startVils > openingBuilders) openingActs.push({ type: 'gather', task: 'hunt', count: startVils - openingBuilders });
  }
  if (loomAtOpening) openingActs.push({ type: 'research', tech: 22 });
  const openingNote = noHouses
    ? '匈奴开局零造房，全部村民立即吃肉。'
    : isChinese
      ? loomAtOpening
        ? `中国开局 ${Math.max(0, startVils - 1)} 人吃${herdWord}，1 人盖 1 座房子。城镇中心研究织布机。`
        : `中国开局 ${Math.max(0, startVils - 1)} 人吃${herdWord}，1 人盖 1 座房子。`
      : `开局 ${openingBuilders} 人盖 ${openingHouses} 座房子，其余村民立即吃肉。`;
  emit(startVils, openingActs, openingNote, undefined, openingHouses ? { houseText: [`盖 ${openingHouses} 座房子`] } : {});
  return { openingBuilders, loomAtOpening, zeroTcUsed: false, extraWaitForTc: false };
}
