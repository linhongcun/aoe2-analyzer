/** issue 2726：单位 PK 特色机制按真实引擎模式分流（duel-engine，供静态中性摘要与 2D 机制账本共用）。 */
import type { Sim2dSpecialMechId } from './sim2d/types';
import type { DuelUnmodeledEntry, UnmodeledMechanism } from './duelUnmodeled';

export interface DuelSpecialPartition {
  readonly modeled: DuelUnmodeledEntry[];
  readonly unmodeled: DuelUnmodeledEntry[];
  readonly staticModeled: DuelUnmodeledEntry[];
  readonly hasRecoverable: boolean;
}

const khmerPassThroughUnmodeled = (item: UnmodeledMechanism): UnmodeledMechanism => ({
  ...item,
  pill: '双箭弩 · 副弹穿透',
  detail: '已计入主弹和副弹对单个目标的伤害。副弹对后排的穿透伤害仅在 2D 仿真中计算。',
});

/** 按当前真实引擎模式与实际启用的 2D 机制集合，将检测结果无损分流为『机制核算与边界』已计入项与剩余未建模提示。 */
export function partitionDuelSpecialMechanisms(
  entries: readonly DuelUnmodeledEntry[],
  opts: { engineMode: 'sim2d' | 'analytic' | 'static'; activeSim2dMechs?: ReadonlySet<Sim2dSpecialMechId> },
): DuelSpecialPartition {
  const modeled: DuelUnmodeledEntry[] = [], unmodeled: DuelUnmodeledEntry[] = [], staticModeled: DuelUnmodeledEntry[] = [];
  let hasRecoverable = false;
  for (const entry of entries) {
    if (opts.engineMode === 'sim2d') {
      const mList: UnmodeledMechanism[] = [], uList: UnmodeledMechanism[] = [];
      for (const item of entry.mechanisms) (item.sim2dMechId && opts.activeSim2dMechs?.has(item.sim2dMechId) ? mList : uList).push(item);
      if (mList.length) modeled.push({ ...entry, mechanisms: mList });
      if (uList.length) unmodeled.push({ ...entry, mechanisms: uList });
      continue;
    }

    const sList: UnmodeledMechanism[] = [], uList: UnmodeledMechanism[] = [];
    for (const item of entry.mechanisms) {
      if (item.staticModeled === 'full') {
        sList.push(item);
      } else if (item.staticModeled === 'single-target-only') {
        sList.push(item);
        uList.push(khmerPassThroughUnmodeled(item));
        hasRecoverable = true;
      } else {
        uList.push(item);
        if (item.sim2dMechId !== undefined) hasRecoverable = true;
      }
    }
    if (sList.length) staticModeled.push({ ...entry, mechanisms: sList });
    if (uList.length) unmodeled.push({ ...entry, mechanisms: uList });
  }
  return { modeled, unmodeled, staticModeled, hasRecoverable };
}
