/** 单位 PK 深链状态提示。 */
import { DUEL_UNIT_REPLACED_NOTE } from '../../../domain/duelBudget';
import type { DuelNumericAdjustment } from '../../../domain/duelParams';
import { DuelParamAdjustedNotice } from './DuelNumericFeedback';

export function DuelLinkNotices({
  invalidLink,
  unitReplaced,
  mixedQtyNotice = '',
  adjusted,
}: {
  invalidLink: boolean;
  unitReplaced: boolean;
  mixedQtyNotice?: string;
  adjusted: readonly DuelNumericAdjustment[];
}) {
  return (
    <>
      {invalidLink && (
        <p className="note" role="status">
          链接中的单位或科技无效，已回退为默认对决；地址栏已写成实际使用的参数。
        </p>
      )}
      {unitReplaced && (
        <p className="note" role="status" data-t="duel-unit-replaced">
          {DUEL_UNIT_REPLACED_NOTE}
        </p>
      )}
      {mixedQtyNotice && (
        <p className="note" role="status" data-t="duel-mixed-qty-notice">
          {mixedQtyNotice}
        </p>
      )}
      <DuelParamAdjustedNotice items={adjusted} />
    </>
  );
}
