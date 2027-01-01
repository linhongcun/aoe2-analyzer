/** 竞技场圣物专题牧师战士 2D 标靶常量与可用护送/科技查询（issue 2681 自 Relics 拆出以守 500 行线）。 */
import dataSources from '../../data/sources/data_sources.json';
import type { Core } from '../data';
import { availableUnitAge, hasLitTreeNode, treeNodeEarliestAge } from './availabilityAge';
import { MIXED_RULE } from './mixedFight';
import { getRelicAllowedTechIds, type RelicCarrierUnitId } from './strategyArenaRelicsRoute';
import { buildStrategyMixedDuelHref } from './strategyMixLink';
import type { StrategyAge } from './strategyRoute';
import type { Trees } from './types';

export const NEUTRAL_TARGET_NOTE = '通用标靶（以中国代入，该兵种与时代科技下 100% 无文明战斗与造价加成）';

export interface WarriorPriestBenchmarkRow {
  readonly id: 'wp-vs-scout' | 'wp-vs-scout-up' | 'wp-vs-lightcav' | 'wp-2v1-lightcav-bare' | 'wp-2v1-lightcav-full';
  readonly label: string;
  readonly outcome: 'win' | 'loss';
  readonly summary: string;
  readonly wpQty: 1 | 2;
  readonly targetUid: 448 | 546;
  readonly targetTechs: readonly string[];
  readonly href: string | null;
}

function safeWpMixHref(wpQty: 1 | 2, targetUid: 448 | 546, targetTechs: readonly string[]): string | null {
  try {
    return buildStrategyMixedDuelHref(
      {
        rule: MIXED_RULE,
        a: { civ: 'Armenians', age: '3', techs: [], rows: [{ uid: '1811', qty: String(wpQty) }] },
        b: { civ: 'Chinese', age: '3', techs: [...targetTechs], rows: [{ uid: String(targetUid), qty: '1' }] },
      },
      dataSources,
    );
  } catch {
    return null;
  }
}

export const WARRIOR_PRIEST_BENCHMARKS: readonly WarriorPriestBenchmarkRow[] = [
  { id: 'wp-vs-scout', label: '1 对 1 · 裸斥候', outcome: 'win', summary: '己方胜 · 8.50 秒 · 余 30.0 HP', wpQty: 1, targetUid: 448, targetTechs: [], href: safeWpMixHref(1, 448, []) },
  { id: 'wp-vs-scout-up', label: '1 对 1 · 强化斥候', outcome: 'win', summary: '己方胜 · 12.50 秒 · 余 3.0 HP', wpQty: 1, targetUid: 448, targetTechs: ['67', '81', '435'], href: safeWpMixHref(1, 448, ['67', '81', '435']) },
  { id: 'wp-vs-lightcav', label: '1 对 1 · 裸轻骑', outcome: 'loss', summary: '标靶胜 · 8.55 秒 · 余 5.0 HP', wpQty: 1, targetUid: 546, targetTechs: [], href: safeWpMixHref(1, 546, []) },
  { id: 'wp-2v1-lightcav-bare', label: '2 对 1 · 裸轻骑', outcome: 'win', summary: '己方胜 · 4.80 秒 · 存活 2/2 · 余 112.0 HP', wpQty: 2, targetUid: 546, targetTechs: [], href: safeWpMixHref(2, 546, []) },
  { id: 'wp-2v1-lightcav-full', label: '2 对 1 · 满科技轻骑', outcome: 'win', summary: '己方胜 · 8.50 秒 · 存活 1/2 · 余 80.0 HP', wpQty: 2, targetUid: 546, targetTechs: ['39', '67', '68', '81', '82', '435'], href: safeWpMixHref(2, 546, ['39', '67', '68', '81', '82', '435']) },
];

export const RELIC_ESCORT_UNIT_OPTIONS = [448, 546, 441, 38, 753, 93, 358, 4] as const;

export function availableEscortUnitsForCiv(
  core: Core, trees: Trees, civ: string, age: StrategyAge, extraUnitId?: number | null,
): readonly { id: number; zh: string }[] {
  const seen = new Set<number>();
  const out: { id: number; zh: string }[] = [];
  const pushIfUsable = (id: number) => {
    if (seen.has(id)) return;
    const u = core.unitById[id];
    if (!u || !u.civs.includes(civ) || !hasLitTreeNode(trees, civ, 'u', id)) return;
    if (availableUnitAge(civ, id, u.age, treeNodeEarliestAge(trees, civ, 'u', id)) > age) return;
    seen.add(id);
    out.push({ id, zh: u.zh });
  };
  for (const id of RELIC_ESCORT_UNIT_OPTIONS) pushIfUsable(id);
  if (extraUnitId !== undefined && extraUnitId !== null) pushIfUsable(extraUnitId);
  return out;
}

export function availableRelicTechsForSide(
  core: Core, trees: Trees, civ: string, age: StrategyAge, carrierId: RelicCarrierUnitId,
): readonly { id: number; zh: string }[] {
  const allowed = getRelicAllowedTechIds(core, trees, civ, age, carrierId, { includeGtr: false });
  return [...allowed].sort((a, b) => a - b).map((id) => ({ id, zh: core.techById[id]!.zh }));
}
