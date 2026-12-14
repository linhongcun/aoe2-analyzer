/**
 * 阵容推荐同兵量整数分配、受限让位池均衡、千分比占比与生产队列草稿校验。
 * 严格零外部依赖，可供 UI 与动态分包层共同安全静态导入，不引入 CORE。
 */

export const FORMATION_BATCH_DEFAULT_TOTAL = 30;
export const FORMATION_BATCH_MAX_TOTAL = 200;
export const FORMATION_BATCH_DEFAULT_SHIFT = 1;
export const FORMATION_DUEL_SIM2D_ENTITY_CAP = 120;
export const FORMATION_PRODUCTION_ROW_LIMIT = 12;
export const FORMATION_PRODUCTION_BUILDING_MAX = 100;

export type FormationGoldTierId = 'high' | 'base' | 'low';

export interface FormationBatchRowConstraint {
  readonly unitId: number;
  /** 最低必留人数，正整数，默认 1（若上游规则更严则取其值）。 */
  readonly minQty: number;
  /** 仅当该行具备上游独立小队依据且被玩家锁定时有值，须满足 lockedQty >= minQty。 */
  readonly lockedQty?: number;
  /** 上游限定可让位行（缺省表示所有其余未锁定可调行均可让位；设置时必须为非空可调行子集）。 */
  readonly allowedDonorIds?: readonly number[];
  readonly unitZh?: string;
}

export interface FormationAllocationSuccess {
  readonly ok: true;
  readonly total: number;
  readonly minTotal: number;
  readonly maxTotal: number;
  readonly qtys: readonly number[];
  readonly adjustableIndices: readonly number[];
  readonly lockedIndices: readonly number[];
  readonly maxShift: number;
}

export interface FormationAllocationFailure {
  readonly ok: false;
  readonly code:
    | 'invalid-rows'
    | 'invalid-lock'
    | 'invalid-donor-pool'
    | 'invalid-total-format'
    | 'below-min'
    | 'above-max'
    | 'all-locked-with-remainder'
    | 'locked-exceeds-cap'
    | 'donor-cap-exceeded';
  readonly minTotal: number;
  readonly maxTotal: number;
  readonly message: string;
  readonly suggestedTotal?: number;
  readonly donorUnitIds?: readonly number[];
  readonly donorMaxGive?: number;
}

export type FormationAllocationResult = FormationAllocationSuccess | FormationAllocationFailure;

function resolveName(row: FormationBatchRowConstraint, nameMap?: Readonly<Record<number, string>>): string {
  return row.unitZh ?? nameMap?.[row.unitId] ?? `单位 ${row.unitId}`;
}

function buildBelowMinMessage(
  rows: readonly FormationBatchRowConstraint[],
  lockedIndices: readonly number[],
  adjustableIndices: readonly number[],
  minTotal: number,
  nameMap?: Readonly<Record<number, string>>,
): string {
  if (lockedIndices.length > 0 && adjustableIndices.length > 0) {
    const lockedDesc = lockedIndices
      .map((idx) => `${resolveName(rows[idx]!, nameMap)} ${rows[idx]!.lockedQty} 名`)
      .join('、');
    const allMinOne = adjustableIndices.every((idx) => rows[idx]!.minQty === 1);
    if (allMinOne) {
      return `已锁定${lockedDesc}，其余 ${adjustableIndices.length} 种兵各需至少 1 名。总兵量须为 ${minTotal}–${FORMATION_BATCH_MAX_TOTAL} 的整数。`;
    }
    return `已锁定${lockedDesc}，其余兵种需留足最低人数。总兵量须为 ${minTotal}–${FORMATION_BATCH_MAX_TOTAL} 的整数。`;
  }
  return `总兵量须为 ${minTotal}–${FORMATION_BATCH_MAX_TOTAL} 的整数。`;
}

/**
 * 确定性两阶段整数基线分配：
 * - 情形一（无受限让位池）：先留锁定行与可调行下限，余量在可调行按原行序均分。
 * - 情形二（含受限让位池）：先对未插入受限锁定行的总兵量按原行序均分得到 before，
 *   再对每个受限锁定行 c 仅从 D_c 内执行带上下界 [minQty, working] 的原序注水均衡扣除，
 *   绝不向 A \ D_c 借兵。
 */
export function allocateFormationBatchBaseline(
  rows: readonly FormationBatchRowConstraint[],
  total: number,
  unitNameById?: Readonly<Record<number, string>>,
): FormationAllocationResult {
  if (!rows.length) {
    return {
      ok: false,
      code: 'invalid-rows',
      minTotal: 1,
      maxTotal: FORMATION_BATCH_MAX_TOTAL,
      message: '当前没有可分配的兵种。',
    };
  }

  const indexByUnitId = new Map<number, number>();
  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i]!;
    if (!Number.isSafeInteger(row.unitId) || row.unitId <= 0 || !Number.isSafeInteger(row.minQty) || row.minQty < 1) {
      return {
        ok: false,
        code: 'invalid-rows',
        minTotal: rows.length,
        maxTotal: FORMATION_BATCH_MAX_TOTAL,
        message: '兵种或最低人数配置无效，请重新选组。',
      };
    }
    if (indexByUnitId.has(row.unitId)) {
      return {
        ok: false,
        code: 'invalid-rows',
        minTotal: rows.length,
        maxTotal: FORMATION_BATCH_MAX_TOTAL,
        message: `${resolveName(row, unitNameById)}重复了，请重新选组。`,
      };
    }
    indexByUnitId.set(row.unitId, i);
  }

  const adjustable: number[] = [];
  const unrestrictedLocked: number[] = [];
  const constrainedLocked: number[] = [];

  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i]!;
    if (row.lockedQty === undefined) {
      adjustable.push(i);
    } else {
      if (!Number.isSafeInteger(row.lockedQty) || row.lockedQty < row.minQty) {
        return {
          ok: false,
          code: 'invalid-lock',
          minTotal: rows.reduce((sum, item) => sum + item.minQty, 0),
          maxTotal: FORMATION_BATCH_MAX_TOTAL,
          message: `${resolveName(row, unitNameById)}锁定人数须为不小于 ${row.minQty} 的整数。`,
        };
      }
      if (row.allowedDonorIds === undefined) unrestrictedLocked.push(i);
      else constrainedLocked.push(i);
    }
  }

  const adjustableSet = new Set(adjustable);
  const donorPools = new Map<number, number[]>();
  for (const c of constrainedLocked) {
    const rawDonors = rows[c]!.allowedDonorIds ?? [];
    if (rawDonors.length === 0) {
      return {
        ok: false,
        code: 'invalid-donor-pool',
        minTotal: rows.reduce((sum, item) => sum + (item.lockedQty ?? item.minQty), 0),
        maxTotal: FORMATION_BATCH_MAX_TOTAL,
        message: `${resolveName(rows[c]!, unitNameById)}缺少可用的让位兵种。`,
      };
    }
    const seen = new Set<number>();
    const indices: number[] = [];
    for (const donorUid of rawDonors) {
      if (seen.has(donorUid) || donorUid === rows[c]!.unitId) {
        return {
          ok: false,
          code: 'invalid-donor-pool',
          minTotal: rows.reduce((sum, item) => sum + (item.lockedQty ?? item.minQty), 0),
          maxTotal: FORMATION_BATCH_MAX_TOTAL,
          message: `${resolveName(rows[c]!, unitNameById)}的让位兵种配置无效。`,
        };
      }
      seen.add(donorUid);
      const donorIdx = indexByUnitId.get(donorUid);
      if (donorIdx === undefined || !adjustableSet.has(donorIdx)) {
        return {
          ok: false,
          code: 'invalid-donor-pool',
          minTotal: rows.reduce((sum, item) => sum + (item.lockedQty ?? item.minQty), 0),
          maxTotal: FORMATION_BATCH_MAX_TOTAL,
          message: `${resolveName(rows[c]!, unitNameById)}指定的让位兵种当前不可调整。`,
        };
      }
      indices.push(donorIdx);
    }
    indices.sort((a, b) => a - b);
    donorPools.set(c, indices);
  }

  const lockedIndices = [...unrestrictedLocked, ...constrainedLocked].sort((a, b) => a - b);
  const minTotal =
    lockedIndices.reduce((sum, idx) => sum + rows[idx]!.lockedQty!, 0) +
    adjustable.reduce((sum, idx) => sum + rows[idx]!.minQty, 0);

  if (minTotal > FORMATION_BATCH_MAX_TOTAL) {
    return {
      ok: false,
      code: 'locked-exceeds-cap',
      minTotal,
      maxTotal: FORMATION_BATCH_MAX_TOTAL,
      message: `锁定人数与其余必留人数合计已超过 ${FORMATION_BATCH_MAX_TOTAL} 名，请先减少锁定人数。`,
    };
  }

  if (!Number.isSafeInteger(total) || total <= 0) {
    return {
      ok: false,
      code: 'invalid-total-format',
      minTotal,
      maxTotal: FORMATION_BATCH_MAX_TOTAL,
      message: `总兵量须为 ${minTotal}–${FORMATION_BATCH_MAX_TOTAL} 的整数。`,
      suggestedTotal: Math.max(minTotal, Math.min(FORMATION_BATCH_MAX_TOTAL, FORMATION_BATCH_DEFAULT_TOTAL)),
    };
  }

  if (total < minTotal) {
    return {
      ok: false,
      code: 'below-min',
      minTotal,
      maxTotal: FORMATION_BATCH_MAX_TOTAL,
      message: buildBelowMinMessage(rows, lockedIndices, adjustable, minTotal, unitNameById),
      suggestedTotal: minTotal,
    };
  }

  if (total > FORMATION_BATCH_MAX_TOTAL) {
    return {
      ok: false,
      code: 'above-max',
      minTotal,
      maxTotal: FORMATION_BATCH_MAX_TOTAL,
      message: `总兵量须为 ${minTotal}–${FORMATION_BATCH_MAX_TOTAL} 的整数。`,
      suggestedTotal: FORMATION_BATCH_MAX_TOTAL,
    };
  }

  if (adjustable.length === 0) {
    if (total === minTotal) {
      return {
        ok: true,
        total,
        minTotal,
        maxTotal: FORMATION_BATCH_MAX_TOTAL,
        qtys: rows.map((row) => row.lockedQty!),
        adjustableIndices: [],
        lockedIndices,
        maxShift: 0,
      };
    }
    return {
      ok: false,
      code: 'all-locked-with-remainder',
      minTotal,
      maxTotal: FORMATION_BATCH_MAX_TOTAL,
      message: '所有兵种均已锁定，请调整总兵量或锁定人数。',
      suggestedTotal: minTotal,
    };
  }

  const qtys = new Array<number>(rows.length).fill(0);

  if (constrainedLocked.length === 0) {
    for (const u of unrestrictedLocked) qtys[u] = rows[u]!.lockedQty!;
    const remainder = total - minTotal;
    const baseAdd = Math.floor(remainder / adjustable.length);
    const extra = remainder % adjustable.length;
    for (let j = 0; j < adjustable.length; j += 1) {
      const idx = adjustable[j]!;
      qtys[idx] = rows[idx]!.minQty + baseAdd + (j < extra ? 1 : 0);
    }
  } else {
    const preReserved =
      unrestrictedLocked.reduce((sum, u) => sum + rows[u]!.lockedQty!, 0) +
      adjustable.reduce((sum, a) => sum + rows[a]!.minQty, 0);
    const preRem = total - preReserved;
    const preAdd = Math.floor(preRem / adjustable.length);
    const preExtra = preRem % adjustable.length;

    const working = new Array<number>(rows.length).fill(0);
    for (const u of unrestrictedLocked) working[u] = rows[u]!.lockedQty!;
    for (const c of constrainedLocked) working[c] = 0;
    for (let j = 0; j < adjustable.length; j += 1) {
      const idx = adjustable[j]!;
      working[idx] = rows[idx]!.minQty + preAdd + (j < preExtra ? 1 : 0);
    }

    for (const c of constrainedLocked) {
      const pool = donorPools.get(c)!;
      const need = rows[c]!.lockedQty!;
      let totalSlack = 0;
      let poolSum = 0;
      let poolMinSum = 0;
      for (const d of pool) {
        totalSlack += working[d]! - rows[d]!.minQty;
        poolSum += working[d]!;
        poolMinSum += rows[d]!.minQty;
      }
      if (need > totalSlack) {
        const donorNames = pool.map((d) => resolveName(rows[d]!, unitNameById));
        const message =
          donorNames.length === 1
            ? `${donorNames[0]}最多能让出 ${totalSlack} 名，请减少小队人数。`
            : `${donorNames.join('、')}合计最多能让出 ${totalSlack} 名，请减少小队人数。`;
        return {
          ok: false,
          code: 'donor-cap-exceeded',
          minTotal,
          maxTotal: FORMATION_BATCH_MAX_TOTAL,
          message,
          donorUnitIds: pool.map((d) => rows[d]!.unitId),
          donorMaxGive: totalSlack,
        };
      }
      const targetSum = poolSum - need;
      const next = new Map<number, number>();
      const active = new Set<number>();
      for (const d of pool) {
        next.set(d, rows[d]!.minQty);
        if (working[d]! > rows[d]!.minQty) active.add(d);
      }
      let budget = targetSum - poolMinSum;
      while (budget > 0) {
        const ordered = pool.filter((d) => active.has(d));
        const m = ordered.length;
        if (m === 0) break;
        let minRoom = Number.POSITIVE_INFINITY;
        for (const d of ordered) {
          const room = working[d]! - next.get(d)!;
          if (room < minRoom) minRoom = room;
        }
        const step = Math.floor(budget / m);
        if (step === 0) {
          for (let j = 0; j < budget; j += 1) {
            const d = ordered[j]!;
            next.set(d, next.get(d)! + 1);
          }
          budget = 0;
        } else {
          const each = Math.min(step, minRoom);
          for (const d of ordered) {
            const updated = next.get(d)! + each;
            next.set(d, updated);
            if (updated >= working[d]!) active.delete(d);
          }
          budget -= each * m;
        }
      }
      for (const d of pool) working[d] = next.get(d)!;
      working[c] = need;
    }

    for (let i = 0; i < rows.length; i += 1) qtys[i] = working[i]!;
  }

  const maxShift =
    adjustable.length < 2
      ? 0
      : adjustable.reduce((best, idx) => Math.max(best, qtys[idx]! - rows[idx]!.minQty), 0);

  return {
    ok: true,
    total,
    minTotal,
    maxTotal: FORMATION_BATCH_MAX_TOTAL,
    qtys,
    adjustableIndices: adjustable,
    lockedIndices,
    maxShift,
  };
}

/** 精确千分比最大余数法（0–1000 整数，总和恒为 1000‰ 即 100.0%，同余按原行序）。 */
export function computeFormationShareTenths(qtys: readonly number[], total: number): number[] {
  if (!qtys.length || total <= 0) return qtys.map(() => 0);
  const floors = qtys.map((qty) => Math.floor((qty * 1000) / total));
  const remainders = qtys.map((qty, index) => ({ index, rem: (qty * 1000) % total }));
  const deficit = 1000 - floors.reduce((sum, value) => sum + value, 0);
  remainders.sort((a, b) => (b.rem !== a.rem ? b.rem - a.rem : a.index - b.index));
  const out = [...floors];
  for (let i = 0; i < deficit && i < remainders.length; i += 1) {
    out[remainders[i]!.index] = out[remainders[i]!.index]! + 1;
  }
  return out;
}

export function formatShareTenths(tenths: number): string {
  return `${(tenths / 10).toFixed(1)}%`;
}

export interface ProductionQueueDraftRow {
  readonly unit: number;
  readonly building: number;
  readonly count: string;
}

export interface ProductionQueueBuildingTotal {
  readonly buildingId: number;
  readonly buildingZh: string;
  readonly totalCount: number;
  readonly activeRowCount: number;
  readonly repeated: boolean;
}

export interface ProductionQueueDraftValidation {
  readonly ok: boolean;
  readonly rowErrors: readonly (string | null)[];
  readonly parsedCounts: readonly (number | null)[];
  readonly allPaused: boolean;
  readonly globalError: string | null;
  readonly buildingTotals: readonly ProductionQueueBuildingTotal[];
  readonly repeatedBuildings: readonly ProductionQueueBuildingTotal[];
}

const NON_NEG_INT_RE = /^(?:0|[1-9]\d*)$/;

/** 零 CORE 依赖的生产建筑确认弹窗实时校验（0–100 整数、0 暂停、非全零、同建筑合计告警）。 */
export function validateProductionQueueDraft(
  rows: readonly ProductionQueueDraftRow[],
  allowedSitesByUnit: Readonly<Record<number, readonly number[]>>,
  buildingZhById: Readonly<Record<number, string>>,
): ProductionQueueDraftValidation {
  if (rows.length === 0) {
    return {
      ok: false,
      rowErrors: [],
      parsedCounts: [],
      allPaused: false,
      globalError: '当前没有可带入持续生产的兵种。',
      buildingTotals: [],
      repeatedBuildings: [],
    };
  }
  if (rows.length > FORMATION_PRODUCTION_ROW_LIMIT) {
    return {
      ok: false,
      rowErrors: rows.map(() => null),
      parsedCounts: rows.map(() => null),
      allPaused: false,
      globalError: `持续生产最多支持 ${FORMATION_PRODUCTION_ROW_LIMIT} 行，请先缩减阵容行数。`,
      buildingTotals: [],
      repeatedBuildings: [],
    };
  }

  const rowErrors: (string | null)[] = [];
  const parsedCounts: (number | null)[] = [];
  let hasRowError = false;

  for (const row of rows) {
    const allowed = allowedSitesByUnit[row.unit] ?? [];
    if (!allowed.includes(row.building)) {
      rowErrors.push('当前训练点不可用，请重新选择。');
      parsedCounts.push(null);
      hasRowError = true;
      continue;
    }
    const raw = row.count.trim();
    if (!NON_NEG_INT_RE.test(raw)) {
      rowErrors.push(`请输入 0–${FORMATION_PRODUCTION_BUILDING_MAX} 之间的整数，填 0 暂停。`);
      parsedCounts.push(null);
      hasRowError = true;
      continue;
    }
    const num = Number(raw);
    if (!Number.isSafeInteger(num) || num < 0 || num > FORMATION_PRODUCTION_BUILDING_MAX) {
      rowErrors.push(`请输入 0–${FORMATION_PRODUCTION_BUILDING_MAX} 之间的整数，填 0 暂停。`);
      parsedCounts.push(null);
      hasRowError = true;
      continue;
    }
    rowErrors.push(null);
    parsedCounts.push(num);
  }

  if (hasRowError) {
    return {
      ok: false,
      rowErrors,
      parsedCounts,
      allPaused: false,
      globalError: null,
      buildingTotals: [],
      repeatedBuildings: [],
    };
  }

  const allPaused = parsedCounts.every((cnt) => cnt === 0);
  if (allPaused) {
    return {
      ok: false,
      rowErrors,
      parsedCounts,
      allPaused: true,
      globalError: '全部暂停。至少让一行在产，再去测算。',
      buildingTotals: [],
      repeatedBuildings: [],
    };
  }

  const order: number[] = [];
  const byBuilding = new Map<number, { totalCount: number; activeRowCount: number }>();
  for (let i = 0; i < rows.length; i += 1) {
    const count = parsedCounts[i]!;
    if (count <= 0) continue;
    const bid = rows[i]!.building;
    if (!byBuilding.has(bid)) {
      order.push(bid);
      byBuilding.set(bid, { totalCount: count, activeRowCount: 1 });
    } else {
      const prev = byBuilding.get(bid)!;
      prev.totalCount += count;
      prev.activeRowCount += 1;
    }
  }

  const buildingTotals: ProductionQueueBuildingTotal[] = order.map((buildingId) => {
    const entry = byBuilding.get(buildingId)!;
    return {
      buildingId,
      buildingZh: buildingZhById[buildingId] ?? `建筑 ${buildingId}`,
      totalCount: entry.totalCount,
      activeRowCount: entry.activeRowCount,
      repeated: entry.activeRowCount > 1,
    };
  });

  return {
    ok: true,
    rowErrors,
    parsedCounts,
    allPaused: false,
    globalError: null,
    buildingTotals,
    repeatedBuildings: buildingTotals.filter((entry) => entry.repeated),
  };
}
