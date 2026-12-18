/**
 * 目标阶段实际落地分民硬锁校验纯辅助（Issue 2388 R2 P1-3）。
 * 零运行期副作用：核对目标阶段（封建/城堡/帝王）实际落地分民是否严格满足 goal.overrides.phaseSplits 硬锁。
 */
import type { Res } from '../buildSim';
import { targetAgeKey } from './evaluateAdvanced';
import type { NormalizedCustomBuildGoal, PlanBlocker } from './types';

const LOCK_RES: readonly Res[] = ['food', 'wood', 'gold', 'stone'];
const LOCK_RES_ZH: Record<Res, string> = { food: '食物', wood: '木材', gold: '黄金', stone: '石料' };
const LOCK_PHASE_ZH: Record<'feudal' | 'castle' | 'imperial', string> = {
  feudal: '封建',
  castle: '城堡',
  imperial: '帝王',
};

export function evaluateTargetPhaseSplitLockBlockers(
  goal: NormalizedCustomBuildGoal,
  actualLanding: Readonly<Record<Res, number>>,
): PlanBlocker[] {
  const phase = targetAgeKey(goal.targetAge);
  const lock = goal.overrides.phaseSplits?.[phase];
  if (!lock) return [];
  const blockers: PlanBlocker[] = [];
  for (const r of LOCK_RES) {
    const expected = lock[r];
    if (expected === undefined) continue;
    const actual = actualLanding[r];
    if (actual !== expected) {
      blockers.push({
        code: 'override_conflict',
        stepIndex: null,
        at: null,
        resource: r,
        shortfall: Math.abs(expected - actual),
        reasonZh: `${LOCK_PHASE_ZH[phase]}落地${LOCK_RES_ZH[r]}村民实际为 ${actual} 人，未满足锁定值 ${expected} 人。`,
        suggestionZh: `调整其他阶段分配或放开${LOCK_PHASE_ZH[phase]}${LOCK_RES_ZH[r]}硬锁。`,
      });
    }
  }
  return blockers;
}
