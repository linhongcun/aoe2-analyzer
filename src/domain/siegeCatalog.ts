/** issue 2613：纯数据驱动 248 单位三桶分类、量词、最低可训时代与机制边界说明（无 core.ts 静态边）。 */
import { trainingUnitAge } from './availabilityAge';
import { isDuelExcludedUnit } from './duelBudget';
import { unitHasNormalAttack } from './duelFighter';
import { civZhOf } from './shared/formatNumbers';
import {
  SIEGE_AGE_LABELS,
  SIEGE_MANGONEL_IDS,
  SIEGE_MANGONEL_REASON,
  type SiegeTargetAge,
  type SiegeUnitClassification,
  type SiegeUnitCounter,
} from './siegeTypes';
import type { Unit } from './types';

export const SIEGE_CAMEL_CATAPULT_ID = 1923;
export const SIEGE_DROMON_ID = 1795;

/** 严格互斥分桶：248 单位 = 211 标准可算 + 24 机制停算 + 5 自爆 + 7 无普攻 + 1 零造价（240 可选）。 */
export function classifySiegeUnit(u: Unit): SiegeUnitClassification {
  if (isDuelExcludedUnit(u.id)) {
    return {
      kind: 'zero-cost-summon',
      selectable: false,
      calculable: false,
      heading: '不支持免费召唤单位',
      reason: '这是库曼雇佣兵召唤的精锐钦察，没有训练造价，不参与拆除测算。',
    };
  }
  if (!unitHasNormalAttack(u)) {
    return {
      kind: 'no-normal-attack',
      selectable: false,
      calculable: false,
      heading: '没有普通攻击',
      reason: `${u.zh}无法用普通攻击拆除建筑，请换一个单位。`,
    };
  }
  if (!Number.isFinite(u.rof) || u.rof <= 0) {
    return {
      kind: 'suicide',
      selectable: true,
      calculable: false,
      heading: '一次性自爆，暂不计算',
      reason: `${u.zh}引爆后消失，无法按连续齐射估算轮数和用时。`,
    };
  }
  if (u.id === SIEGE_CAMEL_CATAPULT_ID) {
    return {
      kind: 'burning-ground',
      selectable: true,
      calculable: false,
      heading: '持续燃烧伤害未核实',
      reason: '骆驼投石机会点燃地面。只算命中瞬间会漏掉后续的燃烧伤害。',
    };
  }
  if (u.id === SIEGE_DROMON_ID) {
    return {
      kind: 'scatter-dromon',
      selectable: true,
      calculable: false,
      heading: '散射伤害未核实',
      reason: '德罗蒙战舰的弹丸会散射，命中和溅射伤害尚未核实。',
    };
  }
  if (SIEGE_MANGONEL_IDS.includes(u.id)) {
    return {
      kind: 'mangonel-secondary',
      selectable: true,
      calculable: false,
      heading: '多枚弹丸的伤害未核实',
      reason: SIEGE_MANGONEL_REASON,
    };
  }
  if (u.hasSecondaryProjectile) {
    return {
      kind: 'secondary-projectile',
      selectable: true,
      calculable: false,
      heading: '多枚弹丸的伤害未核实',
      reason: `${u.zh}同时发射主弹与独立副弹，多弹命中与护甲结算尚未核实。`,
    };
  }
  if ((u.totalProjectiles ?? 1) > 1) {
    return {
      kind: 'multi-projectile',
      selectable: true,
      calculable: false,
      heading: '多枚弹丸的伤害未核实',
      reason: `${u.zh}单轮发射 ${u.totalProjectiles} 枚弹丸，多发命中与散布结算尚未核实。`,
    };
  }
  if (u.civs.length > 0) {
    return { kind: 'calculable', selectable: true, calculable: true };
  }
  return {
    kind: 'no-normal-attack',
    selectable: false,
    calculable: false,
    heading: '没有普通攻击',
    reason: `${u.zh}无法用普通攻击拆除建筑，请换一个单位。`,
  };
}

export const isSiegeCalculableUnit = (u: Unit): boolean => classifySiegeUnit(u).calculable;

export const isSiegeSelectableUnit = (u: Unit): boolean => classifySiegeUnit(u).selectable;

/** 自然中文量词：象类（cls 5，优先于 cls 20）用「头」、舰船（cls 16）用「艘」、非象攻城器械（cls 20）用「台」、其余用「名」。 */
export function siegeUnitCounter(unitOrId: Pick<Unit, 'id' | 'cls'> | number): SiegeUnitCounter {
  if (typeof unitOrId === 'number') {
    if (unitOrId === 1744 || unitOrId === 1746) return '头';
    return '台';
  }
  if (unitOrId.cls.includes(5)) return '头';
  if (unitOrId.cls.includes(16)) return '艘';
  if (unitOrId.cls.includes(20)) return '台';
  return '名';
}

/** 当前单位在指定文明下的最早可训时代（复用 trainingUnitAge，兼容 EARLY_UNIT_AGES 与亚美尼亚黑暗长矛）。 */
export function minSiegeAttackerAge(u: Pick<Unit, 'id' | 'age'>, civ: string): SiegeTargetAge {
  const raw = trainingUnitAge(civ, u.id, u.age);
  if (raw <= 1) return 1;
  if (raw === 2) return 2;
  if (raw === 3) return 3;
  return 4;
}

/** 文明提前解锁单位时的提示文案；无提前解锁返回 null。 */
export function siegeEarlyUnlockNote(u: Pick<Unit, 'id' | 'age' | 'zh'>, civ: string): string | null {
  if (!civ) return null;
  const minAge = minSiegeAttackerAge(u, civ);
  if (minAge >= u.age) return null;
  return `${civZhOf(civ)}可在${SIEGE_AGE_LABELS[minAge]}时代提前训练${u.zh}。`;
}

/** 按单位与文明返回需要明示的未建模机制边界提示。 */
export function siegeBoundaryNotes(
  u: Pick<Unit, 'id' | 'acc' | 'rng' | 'chargeType' | 'chargeTarget' | 'chargeEvent'>,
  civ: string,
): string[] {
  const notes: string[] = [];
  if (u.id === 422 || u.id === 548 || u.id === 1746) notes.push('只算主目标，未计邻近溅射。');
  if (u.id === 1948) notes.push('仅计普通攻击，未计蓄力箭雨。');
  if (u.acc === 0 && u.rng > 1) notes.push('按命中估算，实际命中率未核实。');
  if (u.id === 331) notes.push('按展开态持续攻击，未计打包和展开。');
  if ((u.id === 1942 || u.id === 1948) && civ === 'Wu') notes.push('未计吴国卧虎副弹。');
  if ((u.id === 1968 || u.id === 1970) && civ === 'Wu') notes.push('未计吴国赤壁战术对建筑持续火伤。');
  if ((u.id === 1911 || u.id === 1948) && civ === 'Jurchens') notes.push('未计女真帝王独科「霹雳炸弹」的弹丸延时爆炸（对建筑附加伤害）与阵亡自爆。');
  if (u.chargeType === 6 && typeof u.chargeTarget === 'number' && u.chargeTarget > 0 && (u.chargeTarget & 0x100) !== 0) {
    notes.push(
      typeof u.chargeEvent === 'number' && u.chargeEvent > 0 && u.rng === 0
        ? `未计入对建筑的 ${u.chargeEvent} 格远程充能攻击（火炬弹丸），当前仅按近战贴脸拆建口径估算。`
        : '未计入对建筑的远程充能攻击，当前仅按基础主攻击拆建口径估算。',
    );
  }
  return notes;
}
