/** 阵容整批训练总价链接构造；位于 civFormations 动态分包子树内。 */
import { FORMATION_PRODUCTION_ROW_LIMIT } from './formationBatchAlloc';
import type { FormationBatchEvaluation } from './formationBatch';
import type { BatchTrainTotalAction } from './formationBatchActions';
import type { DirectedFormationProjection } from './formationCounters';
import { encodeTrainTotal, TRAIN_TOTAL_QTY_MAX } from './trainTotal';

export function buildBatchTrainTotalAction(
  batch: FormationBatchEvaluation,
  directed: DirectedFormationProjection,
): BatchTrainTotalAction {
  const rows = batch.rows ? batch.rows.map((r) => ({ unitId: r.unitId, qty: r.qty })) : [];
  const techIds = [...batch.activePaidUnlockIds, ...batch.activeCostTechIds].sort((a, b) => a - b);

  if (directed.adjustmentError) {
    return { href: undefined, techIds, rows, blockedReason: '请先还原冲突的调整条件后再核对训练总价。', needsUnlock: false, isEstimate: false };
  }
  if (batch.linkError) {
    return { href: undefined, techIds, rows, blockedReason: '请先重设损坏的链接参数后再核对训练总价。', needsUnlock: false, isEstimate: false };
  }
  if (batch.inPlaceError) {
    return { href: undefined, techIds, rows, blockedReason: batch.inPlaceError.message, needsUnlock: false, isEstimate: false };
  }
  if (batch.pricingStatus === 'unlock-required') {
    const names = batch.missingUnlocks.map((u) => u.zh).join('、');
    return {
      href: undefined,
      techIds,
      rows,
      blockedReason: `需先确认训练解锁条件（${names}）后再核对训练总价。`,
      needsUnlock: true,
      isEstimate: false,
    };
  }
  if (batch.pricingStatus === 'estimate') {
    return {
      href: undefined,
      techIds,
      rows,
      blockedReason: '当前含未完整核实的费用减免或科技效果，暂不提供整队精确核费。',
      needsUnlock: false,
      isEstimate: true,
    };
  }
  if (batch.pricingStatus === 'unavailable' || !batch.rows) {
    return {
      href: undefined,
      techIds,
      rows,
      blockedReason: batch.unavailableReason ?? '当前组合暂无法核对训练总价。',
      needsUnlock: false,
      isEstimate: false,
    };
  }
  if (rows.length === 0 || rows.length > FORMATION_PRODUCTION_ROW_LIMIT) {
    return {
      href: undefined,
      techIds,
      rows,
      blockedReason: `训练总价最多支持 ${FORMATION_PRODUCTION_ROW_LIMIT} 行，请先缩减阵容行数。`,
      needsUnlock: false,
      isEstimate: false,
    };
  }
  if (rows.some((r) => r.qty < 1 || r.qty > TRAIN_TOTAL_QTY_MAX)) {
    return {
      href: undefined,
      techIds,
      rows,
      blockedReason: `每行人数须为 1–${TRAIN_TOTAL_QTY_MAX} 的整数。`,
      needsUnlock: false,
      isEstimate: false,
    };
  }

  const encoded = encodeTrainTotal({
    civ: batch.civ,
    age: batch.age,
    ageRaw: null,
    techs: techIds,
    rows: rows.map((r) => ({ unit: r.unitId, qty: String(r.qty) })),
  });
  return {
    href: `/production?${encoded}`,
    techIds,
    rows,
    blockedReason: null,
    needsUnlock: false,
    isEstimate: false,
  };
}

