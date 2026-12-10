/**
 * issue 2022：单位 PK 远程溅射友军误伤的纯视图逻辑模块（零 React、零运行时 sim2d 导入，仅 import type）。
 */
import { civByEn } from '../../../data';
import { isStandardRangedBlastLevel } from '../../../domain/rangedAoeGeom';
import type { Sim2dSide, Sim2dSummary } from '../../../domain/sim2d/types';
import type { Unit } from '../../../domain/types';
import { isUnavail, type Resolved, type SideState } from './duelSide';
import type { MixedSideView } from './mixedDuel';

export interface FriendlyFireSourceItem {
  readonly rowIndex: number;
  readonly label: string;
  readonly unit: Unit;
  readonly damage: number;
  readonly kills: number;
}

export interface FriendlyFireSideSummary {
  readonly side: Sim2dSide;
  readonly civZh: string;
  readonly totalDamage: number;
  readonly totalKills: number;
  readonly civReduced: boolean;
  readonly sources: readonly FriendlyFireSourceItem[];
}

export interface FriendlyFireResultView {
  readonly anyFriendlyFire: boolean;
  readonly sides: readonly FriendlyFireSideSummary[];
}

/** 仅已建模标准远程圆形溅射（含战狼号 331/42 的 bal∈{0,1,2}，不含未建模掷弹兵 1911 与火焰弓 bal=6）返回 true。 */
export function isModeledFriendlyFireSplashUnit(resolved: Resolved | undefined | null): boolean {
  return Boolean(resolved?.rangedSplash && isStandardRangedBlastLevel(resolved.u.blastAttackLevel));
}

export function singleSideHasModeledSplash(side: SideState | null | undefined): boolean {
  return Boolean(side && !isUnavail(side) && isModeledFriendlyFireSplashUnit(side));
}

export function singleDuelHasModeledSplash(a: SideState | null | undefined, b: SideState | null | undefined): boolean {
  return singleSideHasModeledSplash(a) || singleSideHasModeledSplash(b);
}

export function mixedSideHasModeledSplash(view: MixedSideView | null | undefined): boolean {
  return Boolean(view?.rows.some((r) => isModeledFriendlyFireSplashUnit(r.resolved)));
}

export function mixedDuelHasModeledSplash(a: MixedSideView | null | undefined, b: MixedSideView | null | undefined): boolean {
  return mixedSideHasModeledSplash(a) || mixedSideHasModeledSplash(b);
}

export function collectModeledSplashNames(rows: readonly (Resolved | undefined | null)[]): string[] {
  const names: string[] = [];
  const seen = new Set<string>();
  for (const r of rows) {
    if (!r || !isModeledFriendlyFireSplashUnit(r)) continue;
    if (!seen.has(r.u.zh)) {
      seen.add(r.u.zh);
      names.push(r.u.zh);
    }
  }
  return names;
}

export function hasJurchenFriendlyFireReduction(rows: readonly (Resolved | undefined | null)[]): boolean {
  return rows.some((r) => Boolean(r?.friendlyFire.civReduced));
}

export function buildSingleFriendlyFireResultView(summary: Sim2dSummary, a: Resolved, b: Resolved): FriendlyFireResultView {
  return buildFriendlyFireResultView(summary, [a], [b], false);
}

export function buildMixedFriendlyFireResultView(summary: Sim2dSummary, a: MixedSideView, b: MixedSideView): FriendlyFireResultView {
  return buildFriendlyFireResultView(
    summary,
    a.rows.map((r) => r.resolved),
    b.rows.map((r) => r.resolved),
    true,
  );
}

function buildFriendlyFireResultView(
  summary: Sim2dSummary,
  aRows: readonly (Resolved | undefined)[],
  bRows: readonly (Resolved | undefined)[],
  mixed: boolean,
): FriendlyFireResultView {
  const sides: FriendlyFireSideSummary[] = [];
  for (const [side, rows] of [
    ['a', aRows],
    ['b', bRows],
  ] as const) {
    const sideSum = summary[side];
    const totalDamage = sideSum.total.friendlyFireDamage;
    const totalKills = sideSum.total.friendlyFireKills;
    if (!(totalDamage > 0) && !(totalKills > 0)) continue;
    const prefix = side.toUpperCase();
    const sources: FriendlyFireSourceItem[] = [];
    for (let i = 0; i < sideSum.rows.length; i++) {
      const rSum = sideSum.rows[i]!;
      const resolved = rows[i];
      if (!resolved) continue;
      if (!(rSum.friendlyFireDamage > 0) && !(rSum.friendlyFireKills > 0)) continue;
      sources.push({
        rowIndex: i,
        label: mixed ? `${prefix}${i + 1} ${resolved.u.zh}` : `${prefix} · ${resolved.u.zh}`,
        unit: resolved.u,
        damage: rSum.friendlyFireDamage,
        kills: rSum.friendlyFireKills,
      });
    }
    const firstCiv = rows.find(Boolean)?.civ ?? '';
    sides.push({
      side,
      civZh: civByEn(firstCiv)?.zh ?? firstCiv,
      totalDamage,
      totalKills,
      civReduced: hasJurchenFriendlyFireReduction(rows),
      sources,
    });
  }
  return { anyFriendlyFire: sides.length > 0, sides };
}
