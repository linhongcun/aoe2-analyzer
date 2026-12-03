/** issue 1795：早一时代解锁清单的确定性扫描与链接派生。 */
import { civByEn } from '../data';
import { buildingAge, treeRowAge } from './availabilityAge';
import { buildBuildingRankSimHref } from './buildingCivRank';
import { buildCeilingsDuelHref, getSingleBuildingRank, getSingleUnitRank, pickMetricOpponent, unitSideRow, type CeilingsPool } from './dashboardCeilingsPool';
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

const zhOf = (en: string) => civByEn(en)?.zh ?? en;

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
  const push = (kind: EarlyKind, entity: Building | Unit | Tech, civ: string, earlyAge: number, mode: { mode: number; count: number; total: number }) => {
    if (earlyAge < mode.mode) out.push({ kind, entity, civ, earlyAge, modeAge: mode.mode, modeCount: mode.count, totalCivs: mode.total });
  };

  for (const b of pool.core.buildings) {
    const pairs = b.civs.map((civ) => ({ civ, age: buildingAge(b, civ, pool.trees) })).filter((x) => Number.isFinite(x.age) && x.age >= 1 && x.age <= 4);
    const mode = strictUniqueMode(pairs.map((x) => x.age));
    if (mode) for (const pair of pairs) push('building', b, pair.civ, pair.age, mode);
  }
  const litAges = new Map<string, { civ: string; age: number }[]>();
  for (const civ of Object.keys(pool.trees.t)) {
    const earliest = new Map<string, number>();
    for (const block of pool.trees.t[civ] ?? []) {
      for (const cell of block[3]) {
        if (cell[4] !== 1 || (cell[2] !== 'u' && cell[2] !== 't')) continue;
        const key = `${cell[2]}:${cell[3]}`;
        earliest.set(key, Math.min(earliest.get(key) ?? Infinity, treeRowAge(cell[0])));
      }
    }
    for (const [key, age] of earliest) {
      const list = litAges.get(key) ?? [];
      list.push({ civ, age });
      litAges.set(key, list);
    }
  }
  for (const u of pool.core.units) {
    const pairs = litAges.get(`u:${u.id}`) ?? [];
    const mode = strictUniqueMode(pairs.map((x) => x.age));
    if (mode) for (const pair of pairs) push('unit', u, pair.civ, pair.age, mode);
  }
  for (const t of pool.core.techs) {
    const pairs = litAges.get(`t:${t.id}`) ?? [];
    const mode = strictUniqueMode(pairs.map((x) => x.age));
    if (mode) for (const pair of pairs) push('tech', t, pair.civ, pair.age, mode);
  }
  return out;
}

/** 区块三：全量扫描科技树点亮节点与建筑时代，自动检出早一时代解锁。 */
export function computeEarlyUnlocks(pool: CeilingsPool): EarlyUnlockItem[] {
  const kindOrder: Record<EarlyKind, number> = { building: 0, unit: 1, tech: 2 };
  const items = scanEarlyEntries(pool).map((entry): EarlyUnlockItem => {
    const { entity } = entry;
    const base = {
      key: `${entry.kind}:${entity.id}:${entry.civ}`,
      kind: entry.kind,
      id: entity.id,
      zh: entity.zh,
      pic: entity.pic,
      civ: entry.civ,
      civZh: zhOf(entry.civ),
      earlyAge: entry.earlyAge,
      modeAge: entry.modeAge,
      modeCount: entry.modeCount,
      totalCivs: entry.totalCivs,
      catalogAge: entity.age,
      canDuel: false,
      opponentCiv: null,
      opponentCivZh: null,
      simHref: null,
      detailHref: `/${entry.kind === 'unit' ? 'unit' : entry.kind === 'building' ? 'building' : 'tech'}/${entity.id}`,
      techTreeHref: null,
      techHref: null,
      duelHref: null,
    };
    if (entry.kind === 'tech') {
      return { ...base, techTreeHref: `/civ/${entry.civ}?tab=techtree`, techHref: `/tech/${entity.id}?civ=${entry.civ}` };
    }
    if (entry.kind === 'building') {
      const b = entity as Building;
      const res = getSingleBuildingRank(pool, b, entry.earlyAge);
      const row = res.age === entry.earlyAge ? res.rows.find((r) => r.civ === entry.civ) : undefined;
      return { ...base, simHref: row ? buildBuildingRankSimHref(b.id, row, entry.earlyAge) : null };
    }
    const u = entity as Unit;
    const res = getSingleUnitRank(pool, u, entry.earlyAge);
    const row = res.age === entry.earlyAge ? res.rows.find((r) => r.civ === entry.civ) : undefined;
    const opponent = res.canDuel && res.rows.length >= 2 ? pickMetricOpponent(res.rows, res.defaultSortCol, new Set([entry.civ])) : null;
    return {
      ...base,
      canDuel: res.canDuel,
      opponentCiv: opponent?.civ ?? null,
      opponentCivZh: opponent?.civZh ?? null,
      simHref: row ? buildCivRankSimHref(u.id, row, entry.earlyAge) : null,
      duelHref: row && opponent ? buildCeilingsDuelHref(u.id, unitSideRow(row), unitSideRow(opponent), entry.earlyAge) : null,
    };
  });
  return items.sort((a, b) => a.earlyAge - b.earlyAge || kindOrder[a.kind] - kindOrder[b.kind] || a.civ.localeCompare(b.civ) || a.id - b.id);
}
