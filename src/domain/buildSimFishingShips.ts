/**
 * 渔船离散采集与交仓推进纯函数（自 buildSimWorkerHeap 迁出以维持单文件行数预算，Issue 2388）。
 * 零 React / CORE / JSON 依赖，仅依赖 buildSimWorkerTypes。
 */
import { WorkerPhase, type FishingShipAgent } from './buildSimWorkerTypes';

const EPS = 1e-9;

export function advanceFishingShips(
  ships: FishingShipAgent[],
  tick: number,
  fillRate: number,
  carryCap: number,
  dropSec: number,
  onDeposit: (amount: number) => void,
) {
  if (ships.length === 0 || !(fillRate > EPS) || !(carryCap > EPS)) return;
  for (let i = 0; i < ships.length; i++) {
    const s = ships[i]!;
    if (s.phase === WorkerPhase.Gathering) {
      s.carried += fillRate * tick;
      if (s.carried >= carryCap - EPS) {
        const overflow = Math.max(0, s.carried - carryCap);
        s.carried = carryCap;
        if (dropSec <= EPS) {
          onDeposit(carryCap);
          s.carried = overflow;
        } else {
          s.phase = WorkerPhase.WalkToDrop;
          s.walkLeft = dropSec;
        }
      }
    } else if ((s.walkLeft -= tick) <= EPS) {
      if (s.phase === WorkerPhase.WalkToDrop) {
        const amount = s.carried;
        s.carried = 0;
        if (amount > EPS) onDeposit(amount);
        s.phase = dropSec <= EPS ? WorkerPhase.Gathering : WorkerPhase.WalkBack;
        s.walkLeft = dropSec <= EPS ? 0 : dropSec;
      } else {
        s.phase = WorkerPhase.Gathering;
        s.walkLeft = 0;
      }
    }
  }
}
