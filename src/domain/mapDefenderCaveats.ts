/** 无圣物静态依赖的守方墙血警示去重纯函数（issue 2644）。 */
import type { Core } from '../data';
import type { BreachLedgerResult, DefenderWallCaveat } from './mapAnalysisTypes';

export interface DedupedDefenderCaveat {
  readonly key: string;
  readonly targetBuildingId: number;
  readonly targetLabel: string;
  readonly caveat: DefenderWallCaveat;
}

/** 按 (targetBuildingId, caveat.kind, caveat.techId ?? 0) 去重守方墙血警示。 */
export function dedupeDefenderCaveats(rows: readonly BreachLedgerResult[], buildingById?: Core['buildingById']): readonly DedupedDefenderCaveat[] {
  const seen = new Set<string>(), out: DedupedDefenderCaveat[] = [];
  for (const row of rows) {
    const targetLabel = row.targetBuildingId === 117 ? '石墙' : row.targetBuildingId === 487 ? '城门' : (buildingById?.[row.targetBuildingId]?.zh ?? `建筑 ${row.targetBuildingId}`);
    for (const caveat of row.defenderCaveats) {
      const key = `${row.targetBuildingId}:${caveat.kind}:${caveat.techId ?? 0}`;
      if (!seen.has(key)) {
        seen.add(key);
        out.push({ key, targetBuildingId: row.targetBuildingId, targetLabel, caveat });
      }
    }
  }
  return out;
}
