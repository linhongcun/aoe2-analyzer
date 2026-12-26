import { Link, useNavigate } from 'react-router-dom';
import type { FormationBackfillReceipt } from '../../domain/formationProductionOrigin';
import type { FormationOriginUiState, ProductionBackfillEvaluation } from '../../domain/formationProductionBackfill';
import type { ProductionContext } from '../../domain/production';
import { Icon } from '../../shared/ui/Icon';

function blockText(kind: string): string {
  if (kind === 'context') return '文明或时代已变更，无法回填原帝王阵容。';
  if (kind === 'invalid-input') return '当前链接或输入存在错误，请先修正后再带回。';
  if (kind === 'multi-site') return '请为原阵容兵种保留一个训练地点后再带回。';
  if (kind === 'limit') return '同一训练地点合计不能超过 100 座。';
  if (kind === 'all-paused') return '请先为原阵容保留至少一路生产。';
  if (kind === 'calc-error') return '当前生产需求仍有错误，请先修正后再带回。';
  if (kind === 'loading') return '正在核对来源阵容。';
  return '来源阵容暂不可回填。';
}

export function ProductionOriginBanner({
  ctx,
  originState,
  evaluation,
  applyHref,
  applyReceipt,
  returnHref,
  onDiscardDamagedRows,
  onRestoreOriginRows,
  showDamagedRowActions,
  suppressAlert = false,
}: {
  readonly ctx: ProductionContext;
  readonly originState: FormationOriginUiState;
  readonly evaluation: ProductionBackfillEvaluation | null;
  readonly applyHref?: string;
  readonly applyReceipt?: FormationBackfillReceipt;
  readonly returnHref?: string;
  readonly onDiscardDamagedRows: () => void;
  readonly onRestoreOriginRows: () => void;
  readonly showDamagedRowActions: boolean;
  readonly suppressAlert?: boolean;
}) {
  const navigate = useNavigate();
  if (originState.kind === 'absent') return null;
  if (originState.kind === 'invalid') {
    return (
      <section className="prod-origin-banner is-invalid" data-testid="production-origin-invalid" role="status">
        <Icon name="triangle-alert" />
        <p>来源方案无法识别，可继续独立测算。</p>
      </section>
    );
  }

  const loading = originState.kind === 'loading';
  const verified = originState.kind === 'verified' ? originState.verified : null;
  const canApply = Boolean(!loading && evaluation?.canApply && applyHref);
  const canReturn = Boolean(!loading && evaluation?.canReturnOriginal && returnHref);
  const names = (ids: readonly number[]) => ids.map((id) => ctx.core.unitById[id]?.zh ?? `单位 ${id}`).join('、');

  return (
    <section className="prod-origin-banner" data-testid="production-origin-banner" aria-label="阵容来源">
      <div className="prod-origin-copy">
        <h2><Icon name="swords" /><span>来自阵容推荐{verified ? `：${verified.title}` : ''}</span></h2>
        {loading ? <p>正在核对来源阵容，稍后可将当前调整带回。</p> : (
          <>
            {evaluation && !evaluation.canApply && <p role={suppressAlert ? 'status' : 'alert'} data-testid="production-origin-blocked">{blockText(evaluation.blockKind)}</p>}
            {evaluation?.canApply && (
              <div className="prod-origin-diff" data-testid="production-origin-diff">
                {evaluation.queueChanged && verified && verified.origin.prevMode !== 'bldg' && (
                  <p>已修改建筑队列，带回后将切为按建筑座数。</p>
                )}
                {applyReceipt && applyReceipt.changes.length > 0 && (
                  <ul className="prod-origin-changes">
                    {applyReceipt.changes.map((line) => <li key={line}>{line}</li>)}
                  </ul>
                )}
                {evaluation.removedUnits.length > 0 && <p>已暂停：{names(evaluation.removedUnits)}</p>}
                {evaluation.extraUnits.length > 0 && <p>额外兵种不带回：{names(evaluation.extraUnits)}</p>}
                {evaluation.ignoredExternalSupplies.length > 0 && (
                  <p>{evaluation.ignoredExternalSupplies.join('、')}仅在持续生产生效。</p>
                )}
                {evaluation.missingPaidUnlocks.length > 0 && <p>未勾选的解锁科技将保持未研究：{evaluation.missingPaidUnlocks.map((id) => ctx.core.techById[id]?.zh ?? `科技 ${id}`).join('、')}</p>}
                {!(applyReceipt && applyReceipt.changes.length > 0) && !evaluation.removedUnits.length && !evaluation.extraUnits.length && !evaluation.ignoredExternalSupplies.length && !evaluation.missingPaidUnlocks.length && <p>当前调整可回填到原帝王阵容。</p>}
              </div>
            )}
          </>
        )}
      </div>
      <div className="prod-origin-actions">
        {showDamagedRowActions && (
          <>
            <button type="button" className="prod-origin-secondary" data-testid="production-origin-discard-rows" onClick={onDiscardDamagedRows}>忽略损坏行</button>
            <button type="button" className="prod-origin-secondary" data-testid="production-origin-restore-rows" disabled={!canReturn} onClick={onRestoreOriginRows}>恢复原阵容队列</button>
          </>
        )}
        {canApply && applyHref ? (
          <Link
            className="prod-origin-primary"
            data-testid="production-apply-backfill"
            to={applyHref}
            state={applyReceipt ? { formationBackfillReceipt: applyReceipt } : undefined}
            onClick={(e) => {
              if (!applyReceipt || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
              e.preventDefault();
              const receiptId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
              navigate(applyHref, { state: { formationBackfillReceipt: { ...applyReceipt, receiptId } } });
            }}
          >
            <Icon name="arrow-left-right" /><span>应用调整并带回阵容</span>
          </Link>
        ) : (
          <button type="button" className="prod-origin-primary" data-testid="production-apply-backfill" disabled title={evaluation && !evaluation.canApply ? blockText(evaluation.blockKind) : undefined}><Icon name="arrow-left-right" /><span>应用调整并带回阵容</span></button>
        )}
        {canReturn && returnHref ? (
          <Link className="prod-origin-secondary" data-testid="production-return-original" to={returnHref}><span>返回原阵容</span><Icon name="chevron-right" /></Link>
        ) : (
          <button type="button" className="prod-origin-secondary" data-testid="production-return-original" disabled><span>返回原阵容</span><Icon name="chevron-right" /></button>
        )}
      </div>
    </section>
  );
}
