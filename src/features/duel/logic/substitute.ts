/**
 * issue 124 PK：所选文明造不了这个单位时的区域替代单位。
 * 只做产品定下的两对（issue 133 Steve 决定 3）：骑射手(39) -> 骑马弩兵(2700)，重装骑射手(474) -> 重装骑马弩兵(2701)。
 * 替代单位是否可用完全由 units.json 的 civs 判定，不手写文明清单。
 */

/** 原单位 id → 区域替代单位 id（只做这两对，其他替代关系进 v0.9.0 候选） */
export const SUBSTITUTES: Readonly<Record<number, number>> = { 39: 2700, 474: 2701 };

type CivUnit = { civs: readonly string[] };

/**
 * 返回该文明在这个位置上能用的单位 id：能造就是原单位；造不了时返回能造的替代单位；没有替代返回 null。
 * 由调用方传入 core.unitById，避免在 Duel 路由 chunk 静态拉入 core。
 */
export function substituteIn(byId: Readonly<Record<number, CivUnit | undefined>>, uid: number, civ: string): number | null {
  const u = byId[uid];
  if (u?.civs.includes(civ)) return uid;
  const s = SUBSTITUTES[uid];
  return s !== undefined && byId[s]?.civs.includes(civ) ? s : null;
}
