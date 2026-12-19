/** 生产建筑确认弹窗草稿的纯校验逻辑；零 CORE 依赖，可与阵容分包安全复用。 */
import { FORMATION_PRODUCTION_BUILDING_MAX, FORMATION_PRODUCTION_ROW_LIMIT } from './formationBatchAlloc';

export interface ProductionQueueDraftRow { readonly unit: number; readonly building: number; readonly count: string; }
export interface ProductionQueueBuildingTotal {
  readonly buildingId: number; readonly buildingZh: string; readonly totalCount: number;
  readonly activeRowCount: number; readonly repeated: boolean;
}
export interface ProductionQueueDraftValidation {
  readonly ok: boolean; readonly rowErrors: readonly (string | null)[]; readonly parsedCounts: readonly (number | null)[];
  readonly allPaused: boolean; readonly globalError: string | null;
  readonly buildingTotals: readonly ProductionQueueBuildingTotal[]; readonly repeatedBuildings: readonly ProductionQueueBuildingTotal[];
}

const NON_NEG_INT_RE = /^(?:0|[1-9]\d*)$/;

/** 零 CORE 依赖的生产建筑确认弹窗实时校验（0–100 整数、0 暂停、非全零、同建筑合计告警）。 */
export function validateProductionQueueDraft(
  rows: readonly ProductionQueueDraftRow[],
  allowedSitesByUnit: Readonly<Record<number, readonly number[]>>,
  buildingZhById: Readonly<Record<number, string>>,
): ProductionQueueDraftValidation {
  const fail = (
    globalError: string | null, rowErrors: readonly (string | null)[] = [], parsedCounts: readonly (number | null)[] = [], allPaused = false,
  ): ProductionQueueDraftValidation => ({ ok: false, rowErrors, parsedCounts, allPaused, globalError, buildingTotals: [], repeatedBuildings: [] });

  if (rows.length === 0) return fail('当前没有可带入持续生产的兵种。');
  if (rows.length > FORMATION_PRODUCTION_ROW_LIMIT) {
    return fail(`持续生产最多支持 ${FORMATION_PRODUCTION_ROW_LIMIT} 行，请先缩减阵容行数。`, rows.map(() => null), rows.map(() => null));
  }

  const rowErrors: (string | null)[] = [], parsedCounts: (number | null)[] = [];
  let hasRowError = false;
  const rangeMsg = `请输入 0–${FORMATION_PRODUCTION_BUILDING_MAX} 之间的整数，填 0 暂停。`;
  for (const row of rows) {
    if (!(allowedSitesByUnit[row.unit] ?? []).includes(row.building)) {
      rowErrors.push('当前训练点不可用，请重新选择。'); parsedCounts.push(null); hasRowError = true; continue;
    }
    const raw = row.count.trim(), num = Number(raw);
    if (!NON_NEG_INT_RE.test(raw) || !Number.isSafeInteger(num) || num < 0 || num > FORMATION_PRODUCTION_BUILDING_MAX) {
      rowErrors.push(rangeMsg); parsedCounts.push(null); hasRowError = true; continue;
    }
    rowErrors.push(null); parsedCounts.push(num);
  }
  if (hasRowError) return fail(null, rowErrors, parsedCounts);
  if (parsedCounts.every((c) => c === 0)) return fail('全部暂停。至少让一行在产，再去测算。', rowErrors, parsedCounts, true);

  const order: number[] = [], byBuilding = new Map<number, { totalCount: number; activeRowCount: number }>();
  rows.forEach((row, i) => {
    const count = parsedCounts[i]!;
    if (count <= 0) return;
    const prev = byBuilding.get(row.building);
    if (!prev) { order.push(row.building); byBuilding.set(row.building, { totalCount: count, activeRowCount: 1 }); }
    else { prev.totalCount += count; prev.activeRowCount += 1; }
  });
  const buildingTotals: ProductionQueueBuildingTotal[] = order.map((buildingId) => {
    const e = byBuilding.get(buildingId)!;
    return { buildingId, buildingZh: buildingZhById[buildingId] ?? `建筑 ${buildingId}`, totalCount: e.totalCount, activeRowCount: e.activeRowCount, repeated: e.activeRowCount > 1 };
  });
  return { ok: true, rowErrors, parsedCounts, allPaused: false, globalError: null, buildingTotals, repeatedBuildings: buildingTotals.filter((e) => e.repeated) };
}
