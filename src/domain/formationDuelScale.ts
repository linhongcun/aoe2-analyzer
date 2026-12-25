/** 单位 PK 双档无损缩编：严格按野战实体占比分配，零 CORE 依赖。 */

export interface FormationDuelScaleInputRow {
  readonly unitId: number;
  readonly unitZh?: string;
  readonly qty: number;
  readonly trainCount?: number;
  readonly trainLimit?: number;
}

export interface FormationDuelScaledRow {
  readonly unitId: number;
  readonly unitZh?: string;
  readonly origQty: number;
  readonly scaledQty: number;
  readonly stepQty: number;
  readonly lockedByTrainLimit: boolean;
  readonly origSharePct: number;
  readonly scaledSharePct: number;
  readonly deltaPp: number;
}

export type FormationDuelScaleResult =
  | {
      readonly ok: true;
      readonly targetCap: number;
      readonly rows: readonly FormationDuelScaledRow[];
      readonly scaledTotal: number;
      readonly heroEntities: number;
      readonly originalTotal: number;
    }
  | { readonly ok: false; readonly reason: string };

function validPositiveInt(value: number | undefined): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

interface WorkingRow {
  readonly input: FormationDuelScaleInputRow;
  readonly index: number;
  readonly isHero: boolean;
  readonly stepQty: number;
  readonly maxSteps: number;
  steps: number;
  entities: number;
}

/**
 * 按实体占比整步缩编。非英雄行先保最低一步，再在容量内贪心补偿相对原实体占比最不足的行；
 * 行数至多 3、容量至多 200，循环有界且完全确定，平手按原始行序。
 */
export function scaleFormationDuelRows(rows: readonly FormationDuelScaleInputRow[], targetCap: number): FormationDuelScaleResult {
  if (!Number.isSafeInteger(targetCap) || targetCap <= 0) return { ok: false, reason: '缩编上限无效。' };
  if (!rows.length) return { ok: false, reason: '没有可缩编的野战单位。' };
  const originalTotal = rows.reduce((sum, row) => sum + row.qty, 0);
  if (!rows.every((row) => validPositiveInt(row.qty)) || originalTotal <= 0) return { ok: false, reason: '原始野战人数无效。' };

  const work: WorkingRow[] = rows.map((input, index) => {
    const isHero = input.trainLimit !== undefined;
    const stepQty = isHero ? 1 : validPositiveInt(input.trainCount) ? input.trainCount! : 1;
    const maxSteps = isHero ? input.trainLimit! : Math.max(1, Math.floor(input.qty / stepQty));
    const steps = isHero ? input.trainLimit! : 1;
    return { input, index, isHero, stepQty, maxSteps, steps, entities: steps * stepQty };
  });
  if (work.some((row) => row.isHero && (!validPositiveInt(row.input.trainLimit) || row.input.trainLimit! > row.input.qty))) {
    return { ok: false, reason: '唯一英雄缩编配置无效。' };
  }

  const heroEntities = work.filter((row) => row.isHero).reduce((sum, row) => sum + row.entities, 0);
  const remCap = targetCap - heroEntities;
  const minNonHeroEntities = work.filter((row) => !row.isHero).reduce((sum, row) => sum + row.entities, 0);
  if (remCap < 0 || minNonHeroEntities > remCap) return { ok: false, reason: '缩编上限不足以保留每路至少一批与固定英雄。' };

  let total = work.reduce((sum, row) => sum + row.entities, 0);
  const nonHeroOriginalTotal = work.filter((row) => !row.isHero).reduce((sum, row) => sum + row.input.qty, 0);
  for (;;) {
    let best: WorkingRow | null = null;
    let bestScore: bigint | null = null;
    const nonHeroTotal = work.filter((row) => !row.isHero).reduce((sum, row) => sum + row.entities, 0);
    for (const row of work) {
      if (row.isHero || row.steps >= row.maxSteps || total + row.stepQty > targetCap) continue;
      // score = current * originalTotal - original * currentTotal；越小表示越低于应有实体占比。
      const score = BigInt(row.entities) * BigInt(nonHeroOriginalTotal) - BigInt(row.input.qty) * BigInt(nonHeroTotal);
      if (best === null || score < bestScore! || (score === bestScore && row.index < best.index)) {
        best = row;
        bestScore = score;
      }
    }
    if (!best) break;
    best.steps += 1;
    best.entities += best.stepQty;
    total += best.stepQty;
  }

  const scaledTotal = work.reduce((sum, row) => sum + row.entities, 0);
  const outRows: FormationDuelScaledRow[] = work.map((row) => {
    const origSharePct = (row.input.qty / originalTotal) * 100;
    const scaledSharePct = scaledTotal > 0 ? (row.entities / scaledTotal) * 100 : 0;
    return {
      unitId: row.input.unitId,
      ...(row.input.unitZh !== undefined ? { unitZh: row.input.unitZh } : {}),
      origQty: row.input.qty,
      scaledQty: row.entities,
      stepQty: row.stepQty,
      lockedByTrainLimit: row.isHero,
      origSharePct,
      scaledSharePct,
      deltaPp: scaledSharePct - origSharePct,
    };
  });
  return { ok: true, targetCap, rows: outRows, scaledTotal, heroEntities, originalTotal };
}

export interface FormationDuelCoScaledSide {
  readonly targetCap: number;
  readonly rows: readonly FormationDuelScaledRow[];
  readonly scaledTotal: number;
  readonly heroEntities: number;
  readonly originalTotal: number;
}

export type FormationDuelCoScaleResult =
  | {
      readonly ok: true;
      readonly maxPerSide: number;
      readonly scaled: boolean;
      readonly scaleFactor: number;
      readonly a: FormationDuelCoScaledSide;
      readonly b: FormationDuelCoScaledSide;
    }
  | { readonly ok: false; readonly reason: string };

function validateCoScaleSide(
  rows: readonly FormationDuelScaleInputRow[],
): { readonly ok: true; readonly total: number; readonly minRequired: number } | { readonly ok: false; readonly reason: string } {
  if (!rows.length) return { ok: false, reason: '没有可缩编的野战单位。' };
  let total = 0;
  let minRequired = 0;
  for (const row of rows) {
    if (!validPositiveInt(row.qty)) return { ok: false, reason: '原始野战人数无效。' };
    total += row.qty;
    if (row.trainLimit !== undefined) {
      if (!validPositiveInt(row.trainLimit) || row.trainLimit > row.qty) {
        return { ok: false, reason: '唯一英雄缩编配置无效。' };
      }
      minRequired += row.trainLimit;
    } else {
      minRequired += validPositiveInt(row.trainCount) ? row.trainCount! : 1;
    }
  }
  return total > 0 ? { ok: true, total, minRequired } : { ok: false, reason: '原始野战人数无效。' };
}

function unscaledSide(rows: readonly FormationDuelScaleInputRow[], originalTotal: number): FormationDuelCoScaledSide {
  let heroEntities = 0;
  const outRows: FormationDuelScaledRow[] = rows.map((row) => {
    const isHero = row.trainLimit !== undefined;
    const stepQty = isHero ? 1 : validPositiveInt(row.trainCount) ? row.trainCount! : 1;
    if (isHero) heroEntities += row.trainLimit!;
    const sharePct = (row.qty / originalTotal) * 100;
    return {
      unitId: row.unitId,
      ...(row.unitZh !== undefined ? { unitZh: row.unitZh } : {}),
      origQty: row.qty,
      scaledQty: row.qty,
      stepQty,
      lockedByTrainLimit: isHero,
      origSharePct: sharePct,
      scaledSharePct: sharePct,
      deltaPp: 0,
    };
  });
  return { targetCap: originalTotal, rows: outRows, scaledTotal: originalTotal, heroEntities, originalTotal };
}

/** 双侧等比共缩编（默认上限 120，零 CORE 依赖，严格 A/B 交换对称）。 */
export function coScaleFormationDuelPair(
  aRows: readonly FormationDuelScaleInputRow[],
  bRows: readonly FormationDuelScaleInputRow[],
  maxPerSide = 120,
): FormationDuelCoScaleResult {
  if (!Number.isSafeInteger(maxPerSide) || maxPerSide <= 0) return { ok: false, reason: '双侧缩编上限无效。' };
  const aCheck = validateCoScaleSide(aRows);
  if (!aCheck.ok) return aCheck;
  const bCheck = validateCoScaleSide(bRows);
  if (!bCheck.ok) return bCheck;

  const peak = Math.max(aCheck.total, bCheck.total);
  if (peak <= maxPerSide) {
    return {
      ok: true,
      maxPerSide,
      scaled: false,
      scaleFactor: 1,
      a: unscaledSide(aRows, aCheck.total),
      b: unscaledSide(bRows, bCheck.total),
    };
  }
  if (aCheck.minRequired > maxPerSide || bCheck.minRequired > maxPerSide) {
    return { ok: false, reason: '缩编上限不足以保留每路至少一批与固定英雄。' };
  }
  const scaleFactor = maxPerSide / peak;
  const capFor = (sum: number, minRequired: number) =>
    sum === peak ? maxPerSide : Math.min(maxPerSide, Math.max(minRequired, Math.round(sum * scaleFactor)));
  const aCap = capFor(aCheck.total, aCheck.minRequired);
  const bCap = capFor(bCheck.total, bCheck.minRequired);
  const aScaled = scaleFormationDuelRows(aRows, aCap);
  if (!aScaled.ok) return aScaled;
  const bScaled = scaleFormationDuelRows(bRows, bCap);
  if (!bScaled.ok) return bScaled;
  return {
    ok: true,
    maxPerSide,
    scaled: true,
    scaleFactor,
    a: {
      targetCap: aScaled.targetCap,
      rows: aScaled.rows,
      scaledTotal: aScaled.scaledTotal,
      heroEntities: aScaled.heroEntities,
      originalTotal: aScaled.originalTotal,
    },
    b: {
      targetCap: bScaled.targetCap,
      rows: bScaled.rows,
      scaledTotal: bScaled.scaledTotal,
      heroEntities: bScaled.heroEntities,
      originalTotal: bScaled.originalTotal,
    },
  };
}
