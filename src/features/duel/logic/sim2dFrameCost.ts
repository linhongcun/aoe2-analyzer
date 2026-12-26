import { SIM2D_UNIT_FRAME_STRIDE, SIM2D_UNIT_STATE, type Sim2dSide } from '../../../domain/sim2d/types';
import { formatWeighted, weightedCost } from '../../../domain/weightedCost';
import { formatHp } from '../../../domain/hpFormat';
import type { Sim2dReplayViewModel } from './sim2dViewModel';

export interface ResourceLossBreakdown {
  readonly Food: number;
  readonly Wood: number;
  readonly Gold: number;
  readonly Stone: number;
  readonly total: number;
  readonly weighted: number;
}

const ZERO: ResourceLossBreakdown = { Food: 0, Wood: 0, Gold: 0, Stone: 0, total: 0, weighted: 0 };

/** 按当前帧逐实体结算彻底阵亡 / 建筑损毁造价；弹出驻军未阵亡、受伤存活与圣物均不计。 */
export function getSim2dFrameLossBreakdown(vm: Sim2dReplayViewModel, frameIndex: number, side: Sim2dSide): ResourceLossBreakdown {
  const { replay } = vm;
  if (!replay.frameCount || !replay.unitCount) return ZERO;
  const f = Math.max(0, Math.min(replay.frameCount - 1, frameIndex));
  const base = f * replay.unitCount;
  const acc = { Food: 0, Wood: 0, Gold: 0, Stone: 0, total: 0, weighted: 0 };
  const dismountGroups = new Map<string, { deadPrimary: number; aliveDismount: number; cost: typeof replay.units[number]['cost'] }>();
  for (let i = 0; i < replay.unitCount; i++) {
    const unit = replay.units[i]!;
    if (unit.side !== side) continue;
    const state = replay.unitFrames[(base + i) * SIM2D_UNIT_FRAME_STRIDE + 4];
    if (unit.entityKind === 'building') {
      if (state !== SIM2D_UNIT_STATE.Dead) continue;
      const cost = unit.cost;
      const food = cost.Food ?? 0;
      const wood = cost.Wood ?? 0;
      const gold = cost.Gold ?? 0;
      const stone = cost.Stone ?? 0;
      acc.Food += food;
      acc.Wood += wood;
      acc.Gold += gold;
      acc.Stone += stone;
      acc.total += food + wood + gold + stone;
      acc.weighted += weightedCost(cost);
      continue;
    }
    const gKey =
      unit.entityKind === 'garrison'
        ? `g:${unit.sourceGarrisonType ?? 'building'}:${unit.sourceGarrisonGroupIndex ?? `${unit.sourceBuildingIndex ?? -1}:${unit.uid}`}`
        : `f:${unit.rowIndex}`;
    let grp = dismountGroups.get(gKey);
    if (!grp) {
      grp = { deadPrimary: 0, aliveDismount: 0, cost: unit.spawnKind === 'dismount' ? {} : unit.cost };
      dismountGroups.set(gKey, grp);
    } else if (unit.spawnKind !== 'dismount' && Object.keys(grp.cost).length === 0 && Object.keys(unit.cost).length > 0) {
      grp.cost = unit.cost;
    }
    if (unit.spawnKind === 'dismount') {
      if (state !== SIM2D_UNIT_STATE.Dead && state !== SIM2D_UNIT_STATE.Unborn) grp.aliveDismount++;
    } else if (state === SIM2D_UNIT_STATE.Dead) {
      grp.deadPrimary++;
    }
  }
  for (const grp of dismountGroups.values()) {
    const trueDead = Math.max(0, grp.deadPrimary - grp.aliveDismount);
    if (trueDead <= 0) continue;
    const cost = grp.cost;
    const food = (cost.Food ?? 0) * trueDead;
    const wood = (cost.Wood ?? 0) * trueDead;
    const gold = (cost.Gold ?? 0) * trueDead;
    const stone = (cost.Stone ?? 0) * trueDead;
    acc.Food += food;
    acc.Wood += wood;
    acc.Gold += gold;
    acc.Stone += stone;
    acc.total += food + wood + gold + stone;
    acc.weighted += weightedCost(cost) * trueDead;
  }
  acc.total = Math.round(acc.total * 1000) / 1000;
  acc.weighted = Math.round(acc.weighted * 100) / 100;
  return acc;
}

export function costBreakdownParts(cost: Pick<ResourceLossBreakdown, 'Food' | 'Wood' | 'Gold' | 'Stone'>): string[] {
  const parts: string[] = [];
  if (cost.Food > 0) parts.push(`${formatHp(cost.Food)} 食`);
  if (cost.Wood > 0) parts.push(`${formatHp(cost.Wood)} 木`);
  if (cost.Gold > 0) parts.push(`${formatHp(cost.Gold)} 金`);
  if (cost.Stone > 0) parts.push(`${formatHp(cost.Stone)} 石`);
  return parts;
}

export function formatCostBreakdown(cost: Pick<ResourceLossBreakdown, 'Food' | 'Wood' | 'Gold' | 'Stone' | 'total'>): string {
  if (cost.total <= 0) return '0';
  const parts = costBreakdownParts(cost);
  return parts.length ? `${formatHp(cost.total)}（${parts.join(' · ')}）` : formatHp(cost.total);
}

export function formatWeightedLoss(value: number): string {
  return formatWeighted(value);
}
