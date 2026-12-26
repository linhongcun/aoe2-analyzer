/** 市场买卖覆盖方案与撤销反馈栏（自 Market.tsx 抽离以控制文件体积，issue 2626）。 */
import type { MarketConfig } from '../../domain/market';
import { Icon } from '../../shared/ui/Icon';
import { areMarketPlansEqual, copyHint, feedbackCopy, planKey, planLetter, type MarketUndoFeedback } from './marketView';

export function MarketCopyTools({
  active,
  plans,
  invalid,
  feedback,
  onOverwrite,
  onUndo,
  onDismiss,
}: {
  active: 0 | 1;
  plans: MarketConfig['plans'];
  invalid: readonly [boolean, boolean];
  feedback: MarketUndoFeedback | null;
  onOverwrite: (source: 0 | 1) => void;
  onUndo: () => void;
  onDismiss: () => void;
}) {
  const same = areMarketPlansEqual(plans[0], plans[1]);
  const hint = copyHint(same, invalid);
  const copy = feedback ? feedbackCopy(feedback, active) : null;
  const undoLabel =
    feedback?.status === 'action'
      ? feedback.action.type === 'reset'
        ? '撤销重置'
        : feedback.action.type === 'merge-edit'
          ? '撤销本次修改'
          : '撤销覆盖'
      : '';
  return (
    <div className="market-copy-tools">
      <div className={`market-copy-row${same ? ' is-same' : ''}`} role="group" aria-label="覆盖方案">
        {([0, 1] as const).map((source) => {
          const target = source === 0 ? 1 : 0;
          const keep = active === source;
          const noteId = `market-copy-${planKey(source)}-note`;
          const describedBy =
            [!same ? noteId : '', hint && (same || invalid[source]) ? 'market-copy-hint' : ''].filter(Boolean).join(' ') || undefined;
          return (
            <div className="market-copy-option" key={source}>
              <button
                type="button"
                className={`btn market-copy-button ${keep ? 'is-keep' : 'is-replace'}`}
                disabled={same || invalid[source]}
                aria-describedby={describedBy}
                onClick={() => onOverwrite(source)}
              >
                <Icon name={source === 0 ? 'arrow-right' : 'arrow-left'} />
                <span>用 {planLetter(source)} 覆盖 {planLetter(target)}</span>
              </button>
              {!same && (
                <span id={noteId} className={`market-copy-direction ${keep ? 'is-keep' : 'is-replace'}`}>
                  {keep ? '保留当前案' : '替换当前案'}
                </span>
              )}
            </div>
          );
        })}
      </div>
      {hint && (
        <p id="market-copy-hint" className={`market-copy-hint ds-row${invalid[0] || invalid[1] ? ' is-error' : ''}`}>
          <Icon name="info" />
          <span>{hint}</span>
        </p>
      )}
      <div id="market-feedback" className={`market-feedback${feedback ? ' is-visible' : ' is-empty'}`}>
        <div id="market-feedback-text" className="market-feedback-text" role="status" aria-live="polite" aria-atomic="true" tabIndex={-1}>
          {copy && (
            <>
              <strong>{copy.primary}</strong>
              <span>{copy.secondary}</span>
            </>
          )}
        </div>
        {feedback?.status === 'action' && (
          <div className="market-feedback-actions ds-row">
            <button id="market-undo" type="button" className="market-undo-button" onClick={onUndo}>
              <Icon name="rotate-ccw" />
              {undoLabel}
            </button>
            <button id="market-dismiss" type="button" className="market-dismiss-button" onClick={onDismiss}>
              关闭
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
