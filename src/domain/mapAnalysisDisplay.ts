/** 地图物理分析纯领域展示筛选与三工具安全深链编码（零 React / features 依赖）。 */
import { civByEn, type Core } from '../data';
import { encodeConstruction } from './construction';
import type { BreachLedgerResult, ForwardDropLedgerResult, RelicControlLedgerResult } from './mapAnalysisTypes';
import { encodeRelicIncome } from './relicIncome';
import { encodeSiege } from './siege';

export { dedupeDefenderCaveats, type DedupedDefenderCaveat } from './mapDefenderCaveats';

export type BreachRowKind = 'supported' | 'petard' | 'mangonel_unsupported' | 'mangonel_unavailable' | 'rocket_cart';
export interface BreachDisplayRow { readonly unitId: number; readonly unitZh: string; readonly kind: BreachRowKind; readonly wall: BreachLedgerResult; readonly gate: BreachLedgerResult | null; }

export const buildSafeConstructionLink = (r: ForwardDropLedgerResult): string | null =>
  (r.status === 'ok' || r.status === 'unknown_travel') && r.constructionConfig && civByEn(r.constructionConfig.civ) ? `/construction?${encodeConstruction(r.constructionConfig)}` : null;

export const buildSafeSiegeLink = (row: BreachLedgerResult | null): string | null =>
  row?.siegeToolSupported && row.siegeConfig ? `/siege?${encodeSiege(row.siegeConfig)}` : null;

export const buildSafeRelicLink = (r: RelicControlLedgerResult | null): string | null =>
  r && r.status !== 'invalid' && r.relicIncomeConfig && civByEn(r.relicIncomeConfig.civ) ? `/relic-income?${encodeRelicIncome(r.relicIncomeConfig)}` : null;

const RAM_LINE = [548, 422, 1258] as const;
const ELEPHANT_LINE = [1746, 1744] as const;
const EXTRA_SUPPORTED_IDS = [36, 331, 1942] as const;

export function selectDisplayBreachRows(
  wallRows: readonly BreachLedgerResult[], gateRows: readonly BreachLedgerResult[], age: 2 | 3 | 4, unitById: Core['unitById'],
): readonly BreachDisplayRow[] {
  const wallMap = new Map(wallRows.map((r) => [r.unitId, r])), gateMap = new Map(gateRows.map((r) => [r.unitId, r]));
  const out: BreachDisplayRow[] = [];
  const pushRow = (unitId: number, kind: BreachRowKind) => {
    const wall = wallMap.get(unitId);
    if (wall) out.push({ unitId, unitZh: unitById[unitId]?.zh ?? String(unitId), kind, wall, gate: gateMap.get(unitId) ?? null });
  };
  for (const line of [RAM_LINE, ELEPHANT_LINE] as const) {
    const top = line.find((id) => wallMap.get(id)?.breachStatus === 'supported');
    if (top !== undefined) pushRow(top, 'supported');
  }
  for (const id of EXTRA_SUPPORTED_IDS) if (wallMap.get(id)?.breachStatus === 'supported') pushRow(id, 'supported');
  if (age >= 3) {
    const petard = wallMap.get(440);
    if (petard && petard.breachStatus !== 'unavailable') pushRow(440, 'petard');
    const mangonel = wallMap.get(280);
    if (mangonel?.breachStatus === 'unavailable') {
      pushRow(280, 'mangonel_unavailable');
      if (wallMap.get(1904)?.breachStatus === 'unsupported') pushRow(1904, 'rocket_cart');
    } else if (mangonel?.breachStatus === 'unsupported') pushRow(280, 'mangonel_unsupported');
  }
  return out;
}
