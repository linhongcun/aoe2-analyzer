import { useEffect, useState } from 'react';
/**
 * issue 2017：「等资源 → 加权性价比」辅助条：公式明示、1500/3000 快捷预算与一键适配 2D 精算上限。
 */
import { SIM2D_MAX_PER_SIDE } from '../../../domain/sim2d/types';
import { unitTrainCount } from '../../../domain/trainBatch';
import { fit2dWeightedBudget, WEIGHTED_BUDGET_PRESETS } from '../../../domain/weightedCost';
import { isUnavail, type SideState } from '../logic/duelSide';
import { Icon } from '../../../shared/ui/Icon';

export function WeightedBudgetBar({
  bud,
  A,
  B,
  cntA,
  cntB,
  hasInputErrors,
  hideCapControls = false,
  onSelectBudget,
}: {
  bud: number;
  A: SideState;
  B: SideState;
  cntA: number | null;
  cntB: number | null;
  hasInputErrors: boolean;
  hideCapControls?: boolean;
  onSelectBudget: (nextBud: number) => void;
}) {
  const readNarrow = () => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(max-width: 720px)').matches;
  const [narrow, setNarrow] = useState(readNarrow);
  const [open, setOpen] = useState(() => !readNarrow());
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(max-width: 720px)');
    const sync = () => { setNarrow(mq.matches); setOpen(!mq.matches); };
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  const bothAvail = !isUnavail(A) && !isUnavail(B);
  const hasStone =
    bothAvail &&
    ((A.training.price.cost.Stone ?? 0) > 0 || (B.training.price.cost.Stone ?? 0) > 0);
  const fitBud = bothAvail && !hideCapControls
    ? fit2dWeightedBudget(
        A.training.price.cost,
        unitTrainCount(A.owner),
        B.training.price.cost,
        unitTrainCount(B.owner),
        SIM2D_MAX_PER_SIDE,
      )
    : null;
  const overCap =
    bothAvail &&
    !hasInputErrors &&
    ((cntA !== null && cntA > SIM2D_MAX_PER_SIDE) || (cntB !== null && cntB > SIM2D_MAX_PER_SIDE));

  return (
    <div className="wbb" data-t="weighted-budget-bar">
      {narrow && (
        <button type="button" className="wbb-toggle" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          <span>加权规则与快捷预算</span>
          <Icon name="chevron-down" className="ic wbb-chevron" />
        </button>
      )}
      {(!narrow || open) && (
        <>
      <div className="wbb-formula">
        <span className="wbb-formula-text">
          加权口径：食 <span className="num nw">×1.0</span> · 木 <span className="num nw">×0.9</span> · 金{' '}
          <span className="num nw">×1.1</span>
          {hasStone && (
            <>
              {' '}· 石 <span className="num nw">×1.0</span>
            </>
          )}
        </span>
      </div>
      <div className="wbb-actions">
        <div className="wbb-presets" role="group" aria-label="快捷加权预算">
          {WEIGHTED_BUDGET_PRESETS.map((preset) => (
            <button
              key={preset}
              type="button"
              className={`wbb-btn${!hasInputErrors && bud === preset ? ' is-on' : ''}`}
              data-t={`weighted-preset-${preset}`}
              onClick={() => onSelectBudget(preset)}
            >
              <span className="num nw">{preset}</span>
            </button>
          ))}
          {fitBud !== null && (
            <button
              type="button"
              className={`wbb-btn wbb-fit-btn${overCap ? ' is-pri' : ''}`}
              data-t="weighted-fit-2d-btn"
              onClick={() => onSelectBudget(fitBud)}
            >
              {overCap ? (
                <>
                  一键降至 2D 上限（<span className="num nw">{fitBud}</span>）
                </>
              ) : (
                <>
                  2D 满编上限（<span className="num nw">{fitBud}</span>）
                </>
              )}
            </button>
          )}
        </div>
        {bothAvail && !hasInputErrors && !hideCapControls && (
          <span
            className={`wbb-cap-pill ds-pill ${overCap ? 'is-over' : 'is-in'}`}
            data-t="weighted-cap-pill"
          >
            {overCap ? (
              <>
                超 2D 上限（每侧 <span className="num nw">≤ {SIM2D_MAX_PER_SIDE}</span>）· 已回落解析
              </>
            ) : (
              <>
                2D 精算规模内（每侧 <span className="num nw">≤ {SIM2D_MAX_PER_SIDE}</span>）
              </>
            )}
          </span>
        )}
      </div>
        </>
      )}
    </div>
  );
}
