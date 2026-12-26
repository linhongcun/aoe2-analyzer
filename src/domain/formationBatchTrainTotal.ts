/** 阵容整批训练总价链接构造；位于 civFormations 动态分包子树内。 */
import type { FormationBatchEvaluation } from './formationBatch';
import type { BatchTrainTotalAction } from './formationBatchActions';
import { FORMATION_PRODUCTION_ROW_LIMIT } from './formationBatchAlloc';
import { encodeTrainTotal, TRAIN_TOTAL_QTY_MAX } from './trainTotal';

export function buildBatchTrainTotalAction(batch: FormationBatchEvaluation, steadyBlockedReason: string | null = null): BatchTrainTotalAction {
  const rows = batch.rows ? batch.rows.map((r) => ({ unitId: r.unitId, qty: r.qty })) : [];
  const techIds = [...batch.activePaidUnlockIds, ...batch.activeCostTechIds].sort((a, b) => a - b);
  const block = (blockedReason: string, extra: { needsUnlock?: boolean; isEstimate?: boolean } = {}): BatchTrainTotalAction => ({
    href: undefined, techIds, rows, blockedReason, needsUnlock: extra.needsUnlock ?? false, isEstimate: extra.isEstimate ?? false,
  });

  if (steadyBlockedReason) return block(steadyBlockedReason);
  if (batch.linkError) return block('请先重设损坏的链接参数后再核对训练总价。');
  if (batch.inPlaceError) return block(batch.inPlaceError.message);
  if (batch.pricingStatus === 'unlock-required') return block(`需先确认${batch.missingUnlocks.map((u) => u.zh).join('、')}，才能核费并带入其他工具。`, { needsUnlock: true });
  if (batch.pricingStatus === 'estimate') return block('当前含未完整核实的费用减免或科技效果，暂不提供整队精确核费。', { isEstimate: true });
  if (batch.pricingStatus === 'unavailable' || !batch.rows) return block(batch.unavailableReason ?? '当前搭配暂时无法核费。');
  if (rows.length === 0 || rows.length > FORMATION_PRODUCTION_ROW_LIMIT) return block(`训练总价最多支持 ${FORMATION_PRODUCTION_ROW_LIMIT} 行，请先缩减阵容行数。`);
  if (rows.some((r) => r.qty < 1 || r.qty > TRAIN_TOTAL_QTY_MAX)) return block(`每行人数须为 1–${TRAIN_TOTAL_QTY_MAX} 的整数。`);

  const stc = batch.civ === 'Saxons' ? batch.saxonTcCastles : undefined;
  const encoded = encodeTrainTotal({
    civ: batch.civ, age: batch.age, ageRaw: null, techs: techIds,
    rows: rows.map((r) => ({ unit: r.unitId, qty: String(r.qty) })),
    ...(stc && stc > 0 ? { saxonTcCastles: stc } : {}),
  });
  return { href: `/production?${encoded}`, techIds, rows, blockedReason: null, needsUnlock: false, isEstimate: false };
}
