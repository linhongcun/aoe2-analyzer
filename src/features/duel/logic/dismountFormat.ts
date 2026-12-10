/**
 * issue 2027：骑乘与下马存活拆解纯格式化辅助与 4 键资源投影（零 React、零 CORE、零 sim2d 运行时依赖）。
 */
import type { Sim2dCostBreakdown } from '../../../domain/sim2d/types';
import type { Cost } from '../../../domain/types';

/** 将 5 键 Sim2dCostBreakdown 投影为非零 4 键 Cost，防 costSum 重复计入 total 及 CostView/costText 泄漏英文键。 */
export function toCost(c: Sim2dCostBreakdown): Cost {
  const out: Cost = {};
  if (c.Food > 0) out.Food = c.Food;
  if (c.Wood > 0) out.Wood = c.Wood;
  if (c.Gold > 0) out.Gold = c.Gold;
  if (c.Stone > 0) out.Stone = c.Stone;
  return out;
}

/** 单兵群战或混编下马行：返回骑乘存活数（严禁用于混编总计级）。 */
export function mountedAliveOf(alive: number, dismountedAlive: number): number {
  return Math.max(0, alive - dismountedAlive);
}

/** 完整拆解：`{mounted} 骑乘 + {dis} 下马` */
export function formatMountedLong(alive: number, dismountedAlive: number): string {
  return `${mountedAliveOf(alive, dismountedAlive)} 骑乘 + ${dismountedAlive} 下马`;
}

/** 紧凑拆解：`{mounted} 骑 + {dis} 下马` */
export function formatMountedShort(alive: number, dismountedAlive: number): string {
  return `${mountedAliveOf(alive, dismountedAlive)} 骑 + ${dismountedAlive} 下马`;
}

/** 窄屏定位条 / 分享图极简标签：全下马返回 `全下马`，部分下马返回 `{mounted}骑+{dis}下马`。 */
export function formatMountedCompactTag(alive: number, dismountedAlive: number): string {
  const mounted = mountedAliveOf(alive, dismountedAlive);
  return mounted === 0 ? '全下马' : `${mounted}骑+${dismountedAlive}下马`;
}

/** 混编总计级防误标文案：`含 {dis} 下马`（compact=true 时为 `含{dis}下马`）。 */
export function formatMixedDismountTag(dismountedAlive: number, compact = false): string {
  return compact ? `含${dismountedAlive}下马` : `含 ${dismountedAlive} 下马`;
}

/** 1v1 当前存活形态满血分母保护（全灭或非下马时回落初始满血，杜绝 0/0）。 */
export function effectiveOneMaxHp(aliveMaxHp: number, initialMaxHp: number, dismountedAlive: number): number {
  return dismountedAlive > 0 && aliveMaxHp > 0 ? aliveMaxHp : initialMaxHp;
}

/** 分享图单兵群战存活值：无下马返回原 number；有下马返回 `17（全下马）` 或 `23（3骑+20下马）`。 */
export function formatShareGroupAlive(alive: number, dismountedAlive: number): number | string {
  if (dismountedAlive <= 0) return alive;
  return `${alive}（${formatMountedCompactTag(alive, dismountedAlive)}）`;
}

/** 分享图混编存活值：无下马返回 `29 / 30`；有下马返回 `29/30（含17下马）`。 */
export function formatShareMixedAlive(alive: number, initial: number, dismountedAlive: number): string {
  if (dismountedAlive <= 0) return `${alive} / ${initial}`;
  return `${alive}/${initial}（${formatMixedDismountTag(dismountedAlive, true)}）`;
}

/** 零彻底阵亡有下马侧的失马描述短语：`17 骑全员失马` 或 `16 骑失马`。 */
export function formatZeroDeadDismountPhrase(dismountedAlive: number, initial: number): string {
  return dismountedAlive >= initial ? `${dismountedAlive} 骑全员失马` : `${dismountedAlive} 骑失马`;
}
