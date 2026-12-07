/**
 * 地图物理分析纯领域展示筛选与三工具安全深链编码（issue 1868，下沉自 mapWorkbenchFormat.ts）。
 * 零 React / features 依赖，严格只引用 mapAnalysisTypes，避免 domain-upward 与循环依赖。
 */
import { civByEn, type Core } from '../data';
import { encodeConstruction } from './construction';
import type { BreachLedgerResult, DefenderWallCaveat, ForwardDropLedgerResult, RelicControlLedgerResult } from './mapAnalysisTypes';
import { encodeRelicIncome } from './relicIncome';
import { encodeSiege } from './siege';

export interface DedupedDefenderCaveat {
  readonly key: string;
  readonly targetBuildingId: number;
  readonly targetLabel: string;
  readonly caveat: DefenderWallCaveat;
}

export type BreachRowKind = 'supported' | 'petard' | 'mangonel_unsupported' | 'mangonel_unavailable' | 'rocket_cart';

export interface BreachDisplayRow {
  readonly unitId: number;
  readonly unitZh: string;
  readonly kind: BreachRowKind;
  readonly wall: BreachLedgerResult;
  readonly gate: BreachLedgerResult | null;
}

/** 按 (targetBuildingId, caveat.kind, caveat.techId ?? 0) 去重守方墙血警示。 */
export function dedupeDefenderCaveats(rows: readonly BreachLedgerResult[], buildingById?: Core['buildingById']): readonly DedupedDefenderCaveat[] {
  const seen = new Set<string>();
  const out: DedupedDefenderCaveat[] = [];
  for (const row of rows) {
    const targetLabel =
      row.targetBuildingId === 117
        ? '石墙'
        : row.targetBuildingId === 487
          ? '城门'
          : (buildingById?.[row.targetBuildingId]?.zh ?? `建筑 ${row.targetBuildingId}`);
    for (const caveat of row.defenderCaveats) {
      const key = `${row.targetBuildingId}:${caveat.kind}:${caveat.techId ?? 0}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ key, targetBuildingId: row.targetBuildingId, targetLabel, caveat });
    }
  }
  return out;
}

export function buildSafeConstructionLink(result: ForwardDropLedgerResult): string | null {
  if ((result.status !== 'ok' && result.status !== 'unknown_travel') || !result.constructionConfig || !civByEn(result.constructionConfig.civ)) return null;
  return `/construction?${encodeConstruction(result.constructionConfig)}`;
}

export function buildSafeSiegeLink(row: BreachLedgerResult | null): string | null {
  if (!row || !row.siegeToolSupported || !row.siegeConfig) return null;
  return `/siege?${encodeSiege(row.siegeConfig)}`;
}

export function buildSafeRelicLink(result: RelicControlLedgerResult | null): string | null {
  if (!result || result.status === 'invalid' || !result.relicIncomeConfig || !civByEn(result.relicIncomeConfig.civ)) return null;
  return `/relic-income?${encodeRelicIncome(result.relicIncomeConfig)}`;
}

const RAM_LINE = [548, 422, 1258] as const;
const ELEPHANT_LINE = [1746, 1744] as const;
const EXTRA_SUPPORTED_IDS = [36, 331, 1942] as const;

export function selectDisplayBreachRows(
  wallRows: readonly BreachLedgerResult[],
  gateRows: readonly BreachLedgerResult[],
  age: 2 | 3 | 4,
  unitById: Core['unitById'],
): readonly BreachDisplayRow[] {
  const wallMap = new Map(wallRows.map((row) => [row.unitId, row]));
  const gateMap = new Map(gateRows.map((row) => [row.unitId, row]));
  const out: BreachDisplayRow[] = [];
  const pushRow = (unitId: number, kind: BreachRowKind) => {
    const wall = wallMap.get(unitId);
    if (!wall) return;
    out.push({ unitId, unitZh: unitById[unitId]?.zh ?? String(unitId), kind, wall, gate: gateMap.get(unitId) ?? null });
  };
  for (const line of [RAM_LINE, ELEPHANT_LINE] as const) {
    const top = line.find((id) => wallMap.get(id)?.breachStatus === 'supported');
    if (top !== undefined) pushRow(top, 'supported');
  }
  for (const id of EXTRA_SUPPORTED_IDS) {
    if (wallMap.get(id)?.breachStatus === 'supported') pushRow(id, 'supported');
  }
  if (age >= 3) {
    const petard = wallMap.get(440);
    if (petard && petard.breachStatus !== 'unavailable') pushRow(440, 'petard');
    const mangonel = wallMap.get(280);
    if (mangonel) {
      if (mangonel.breachStatus === 'unavailable') {
        pushRow(280, 'mangonel_unavailable');
        const rocket = wallMap.get(1904);
        if (rocket && rocket.breachStatus === 'unsupported') pushRow(1904, 'rocket_cart');
      } else if (mangonel.breachStatus === 'unsupported') {
        pushRow(280, 'mangonel_unsupported');
      }
    }
  }
  return out;
}
