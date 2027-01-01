/** 早一时代解锁清单的确定性扫描与链接派生。 */
import { buildingAge, treeBlocks, treeRowAge } from './availabilityAge';
import { buildBuildingRankSimHref } from './buildingCivRank';
import { buildCeilingsDuelHref, getSingleBuildingRank, getSingleUnitRank, pickMetricOpponent, unitSideRow, type CeilingsPool } from './dashboardCeilingsPool';
import { civZhOf } from './shared/formatNumbers';
import type { Building, Tech, Unit } from './types';
import { buildCivRankSimHref } from './unitCivRank';

export type EarlyKind = 'building' | 'unit' | 'tech';
export interface EarlyUnlockItem {
  key: string;
  kind: EarlyKind;
  id: number;
  zh: string;
  pic: number | string;
  civ: string;
  civZh: string;
  earlyAge: number;
  modeAge: number;
  modeCount: number;
  totalCivs: number;
  catalogAge: number;
  canDuel: boolean;
  opponentCiv: string | null;
  opponentCivZh: string | null;
  simHref: string | null;
  detailHref: string;
  techTreeHref: string | null;
  techHref: string | null;
  duelHref: string | null;
}

/** 严格唯一众数；样本不足两个或最高频平票时不判定标准时代。 */
export function strictUniqueMode(ages: readonly number[]): { mode: number; count: number; total: number } | null {
  if (ages.length < 2) return null;
  const freq = new Map<number, number>();
  for (const age of ages) freq.set(age, (freq.get(age) ?? 0) + 1);
  const count = Math.max(...freq.values());
  const modes = [...freq.entries()].filter(([, n]) => n === count).map(([age]) => age);
  return modes.length === 1 ? { mode: modes[0]!, count, total: ages.length } : null;
}

interface EarlyScanEntry {
  kind: EarlyKind;
  entity: Building | Unit | Tech;
  civ: string;
  earlyAge: number;
  modeAge: number;
  modeCount: number;
  totalCivs: number;
}

function scanEarlyEntries(pool: CeilingsPool): EarlyScanEntry[] {
  const out: EarlyScanEntry[] = [];
  const collect = (kind: EarlyKind, entity: Building | Unit | Tech, pairs: readonly { civ: string; age: number }[]) => {
    const mode = strictUniqueMode(pairs.map((x) => x.age));
    if (!mode) return;
    for (const pair of pairs)
      if (pair.age < mode.mode) out.push({ kind, entity, civ: pair.civ, earlyAge: pair.age, modeAge: mode.mode, modeCount: mode.count, totalCivs: mode.total });
  };

  for (const b of pool.core.buildings) {
    collect(
      'building',
      b,
      b.civs.map((civ) => ({ civ, age: buildingAge(b, civ, pool.trees) })).filter((x) => Number.isFinite(x.age) && x.age >= 1 && x.age <= 4),
    );
  }
  const litAges = new Map<string, { civ: string; age: number }[]>();
  for (const civ of Object.keys(pool.trees.t)) {
    const earliest = new Map<string, number>();
    for (const block of treeBlocks(pool.trees, civ) ?? []) {
      for (const cell of block[3]) {
        if (cell[4] !== 1 || (cell[2] !== 'u' && cell[2] !== 't')) continue;
        const key = `${cell[2]}:${cell[3]}`;
        earliest.set(key, Math.min(earliest.get(key) ?? Infinity, treeRowAge(cell[0])));
      }
    }
    for (const [key, age] of earliest) (litAges.get(key) ?? (litAges.set(key, []), litAges.get(key)!)).push({ civ, age });
  }
  for (const u of pool.core.units) collect('unit', u, litAges.get(`u:${u.id}`) ?? []);
  for (const t of pool.core.techs) collect('tech', t, litAges.get(`t:${t.id}`) ?? []);
  return out;
}

/** 区块三：全量扫描科技树点亮节点与建筑时代，自动检出早一时代解锁。 */
export function computeEarlyUnlocks(pool: CeilingsPool): EarlyUnlockItem[] {
  const kindOrder: Record<EarlyKind, number> = { building: 0, unit: 1, tech: 2 };
  const items = scanEarlyEntries(pool).map((entry): EarlyUnlockItem => {
    const { entity } = entry;
    const base: EarlyUnlockItem = {
      key: `${entry.kind}:${entity.id}:${entry.civ}`,
      kind: entry.kind,
      id: entity.id,
      zh: entity.zh,
      pic: entity.pic,
      civ: entry.civ,
      civZh: civZhOf(entry.civ),
      earlyAge: entry.earlyAge,
      modeAge: entry.modeAge,
      modeCount: entry.modeCount,
      totalCivs: entry.totalCivs,
      catalogAge: entity.age,
      canDuel: false,
      opponentCiv: null,
      opponentCivZh: null,
      simHref: null,
      detailHref: `/${entry.kind}/${entity.id}`,
      techTreeHref: null,
      techHref: null,
      duelHref: null,
    };
    if (entry.kind === 'tech') return { ...base, techTreeHref: `/civ/${entry.civ}?tab=techtree`, techHref: `/tech/${entity.id}?civ=${entry.civ}` };
    if (entry.kind === 'building') {
      const res = getSingleBuildingRank(pool, entity as Building, entry.earlyAge);
      const row = res.age === entry.earlyAge ? res.rows.find((r) => r.civ === entry.civ) : undefined;
      return { ...base, simHref: row ? buildBuildingRankSimHref(entity.id, row, entry.earlyAge) : null };
    }
    const res = getSingleUnitRank(pool, entity as Unit, entry.earlyAge);
    const row = res.age === entry.earlyAge ? res.rows.find((r) => r.civ === entry.civ) : undefined;
    const opponent = res.canDuel && res.rows.length >= 2 ? pickMetricOpponent(res.rows, res.defaultSortCol, new Set([entry.civ])) : null;
    return {
      ...base,
      canDuel: res.canDuel,
      opponentCiv: opponent?.civ ?? null,
      opponentCivZh: opponent?.civZh ?? null,
      simHref: row ? buildCivRankSimHref(entity.id, row, entry.earlyAge) : null,
      duelHref: row && opponent ? buildCeilingsDuelHref(entity.id, unitSideRow(row), unitSideRow(opponent), entry.earlyAge) : null,
    };
  });
  return items.sort((a, b) => a.earlyAge - b.earlyAge || kindOrder[a.kind] - kindOrder[b.kind] || a.civ.localeCompare(b.civ) || a.id - b.id);
}
