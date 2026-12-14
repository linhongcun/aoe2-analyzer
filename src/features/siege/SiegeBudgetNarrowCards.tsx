/** 同预算换攻方的窄屏单列卡片视图（默认折叠前 5 项、榜外当前配置附显、相对用时差与无障碍增强）。 */
import type { RefObject } from 'react';
import { SIEGE_MAX_COUNT } from '../../domain/siege';
import type { SiegeBudgetBreakableRow } from '../../domain/siegeBudgetCompare';
import type { Unit } from '../../domain/types';
import { UnitIcon } from '../../shared/ui/art';
import { Icon } from '../../shared/ui/Icon';
import { PrereqBlock } from './SiegeBudgetZones';
import { formatBudgetNumber, formatSiegeRealSeconds, formatSiegeSeconds, siegeBarPercent, siegeTimeDelta } from './siegeDisplay';

export const NARROW_PREVIEW_COUNT = 5;

interface SiegeBudgetCardProps {
  row: SiegeBudgetBreakableRow;
  active: boolean;
  unit: Unit | undefined;
  mainGameSeconds: number | null;
  maxSeconds: number;
  onApply: (row: SiegeBudgetBreakableRow) => void;
}

function SiegeBudgetCard({ row, active, unit, mainGameSeconds, maxSeconds, onApply }: SiegeBudgetCardProps) {
  const visibleLabel = active ? '当前配置' : '载入主面板';
  const buttonLabel = `${visibleLabel}：#${row.rank} ${row.unitZh}（${row.schemeLabel}，${row.count} ${row.counter}）`;
  const delta = !active ? siegeTimeDelta(row.gameSeconds, mainGameSeconds) : null;
  const barWidth = siegeBarPercent(row.gameSeconds, maxSeconds);

  return (
    <article
      className={active ? 'sbg-card sbg-card-active ds-subcard ds-stack-md' : 'sbg-card ds-subcard ds-stack-md'}
      data-testid="sbg-card"
      data-unit-id={row.unitId}
      data-rep-civ={row.repCiv}
      aria-current={active ? 'true' : undefined}
    >
      <div className="sbg-card-top">
        <div className="sbg-card-id ds-row">
          <span className="sbg-card-rank">
            <span className="num nw sbg-rank-num">{`#${row.rank}`}</span>
            {row.tied && <span className="sbg-tie-tag nw">并列</span>}
          </span>
          {unit && <UnitIcon u={unit} />}
          <div className="sbg-scheme-body ds-stack-md">
            <span className="sbg-scheme-title ds-row-wrap">
              <span className="nw">{row.unitZh}</span>
              <span className="sbg-civ-badge nw">{row.schemeLabel}</span>
            </span>
            <span className="sbg-sub">{row.techNames.length ? row.techNames.join('、') : '无攻方科技'}</span>
          </div>
        </div>
        <div className="sbg-card-time">
          {row.isFirstVolleyKill ? (
            <span className="siege-first-kill nw">
              首轮击毁 · <span className="num nw">0 秒</span>
            </span>
          ) : (
            <span className="sbg-time-main num nw">{`${formatSiegeSeconds(row.gameSeconds)} 游戏秒`}</span>
          )}
          <span className="sbg-sub nw">
            <span className="num nw">{`${row.hits} 轮`}</span> · 现实 <span className="num nw">{`${formatSiegeRealSeconds(row.realSeconds)} 秒`}</span>
          </span>
        </div>
      </div>

      <div className="sbg-card-bar-row">
        <span className="siege-bar-track" aria-hidden="true">
          {barWidth > 0 && <span className={active ? 'siege-bar-fill is-current' : 'siege-bar-fill'} style={{ width: `${barWidth}%` }} />}
        </span>
        {delta && <span className={`siege-delta is-${delta.kind} num nw`}>{delta.text}</span>}
      </div>

      <div className="sbg-card-mid ds-grid-2">
        <div>
          <span className="sbg-card-label ds-muted-xs">单价 × 数量</span>
          <span className="sbg-main-val nw">
            <span className="num nw">{`${formatBudgetNumber(row.unitTotal)} 资`}</span> × <span className="num nw">{`${row.count} ${row.counter}`}</span>
          </span>
          <span className="sbg-sub">
            实花 <span className="num nw">{formatBudgetNumber(row.spent)}</span> · 余 <span className="num nw">{formatBudgetNumber(row.remain)}</span>
          </span>
          {row.cappedByMaxCount && (
            <span className="sbg-cap-tag nw">
              受主面板上限 <span className="num nw">{SIEGE_MAX_COUNT}</span> 约束
            </span>
          )}
        </div>
        <div>
          <span className="sbg-card-label ds-muted-xs">一次性前置门槛</span>
          <PrereqBlock row={row} />
        </div>
      </div>
      <button type="button" className={active ? 'sbg-card-apply is-active' : 'sbg-card-apply'} aria-label={buttonLabel} onClick={() => onApply(row)}>
        {visibleLabel}
      </button>
    </article>
  );
}

interface SiegeBudgetNarrowCardsProps {
  breakable: readonly SiegeBudgetBreakableRow[];
  expanded: boolean;
  isRowActive: (row: SiegeBudgetBreakableRow) => boolean;
  unitById: Record<number, Unit>;
  mainGameSeconds: number | null;
  maxSeconds: number;
  toggleBtnRef: RefObject<HTMLButtonElement>;
  onToggleFold: () => void;
  onApply: (row: SiegeBudgetBreakableRow) => void;
}

export function SiegeBudgetNarrowCards({
  breakable,
  expanded,
  isRowActive,
  unitById,
  mainGameSeconds,
  maxSeconds,
  toggleBtnRef,
  onToggleFold,
  onApply,
}: SiegeBudgetNarrowCardsProps) {
  const total = breakable.length;
  const canFold = total > NARROW_PREVIEW_COUNT;
  const isExpanded = canFold && expanded;
  const visibleRows = canFold && !isExpanded ? breakable.slice(0, NARROW_PREVIEW_COUNT) : breakable;
  const lastVisible = breakable[NARROW_PREVIEW_COUNT - 1];
  const firstHidden = breakable[NARROW_PREVIEW_COUNT];
  const boundaryTieRank = canFold && !isExpanded && lastVisible && firstHidden && lastVisible.rank === firstHidden.rank ? lastVisible.rank : null;
  const activeIndex = canFold && !isExpanded ? breakable.findIndex((row) => isRowActive(row)) : -1;
  const pinnedRow = activeIndex >= NARROW_PREVIEW_COUNT ? (breakable[activeIndex] ?? null) : null;

  return (
    <div className="sbg-narrow ds-stack-md">
      {canFold && (
        <p className="sbg-fold-summary ds-text2-sm" data-testid="sbg-fold-summary">
          {isExpanded ? (
            <>
              已列出全部 <span className="num nw">{`${total} 项`}</span>可拆方案。
            </>
          ) : (
            <>
              共 <span className="num nw">{`${total} 项`}</span>可拆方案，先列最快的 <span className="num nw">{`${NARROW_PREVIEW_COUNT} 项`}</span>。
              {boundaryTieRank !== null && (
                <>
                  {' '}
                  折叠部分还有并列 <span className="num nw">{`#${boundaryTieRank}`}</span> 的方案。
                </>
              )}
            </>
          )}
        </p>
      )}

      <div id="sbg-card-list" className="sbg-cards ds-grid" data-testid="sbg-cards">
        {visibleRows.map((row) => (
          <SiegeBudgetCard
            key={row.key}
            row={row}
            active={isRowActive(row)}
            unit={unitById[row.unitId]}
            mainGameSeconds={mainGameSeconds}
            maxSeconds={maxSeconds}
            onApply={onApply}
          />
        ))}
      </div>

      {pinnedRow && (
        <div className="sbg-pinned ds-stack-md" data-testid="sbg-pinned" role="group" aria-labelledby="sbg-pinned-label">
          <div id="sbg-pinned-label" className="sbg-pinned-label ds-row">
            <Icon name="crosshair" />
            <span>
              当前载入的方案 · 排在 <span className="num nw">{`#${pinnedRow.rank}`}</span>
            </span>
          </div>
          <SiegeBudgetCard
            row={pinnedRow}
            active
            unit={unitById[pinnedRow.unitId]}
            mainGameSeconds={mainGameSeconds}
            maxSeconds={maxSeconds}
            onApply={onApply}
          />
        </div>
      )}

      {canFold && (
        <button
          ref={toggleBtnRef}
          type="button"
          className="sbg-fold-toggle"
          data-testid="sbg-fold-toggle"
          aria-expanded={isExpanded}
          aria-controls="sbg-card-list"
          onClick={onToggleFold}
        >
          <Icon name={isExpanded ? 'chevron-up' : 'chevron-down'} />
          <span>
            {isExpanded ? (
              <>
                收起至前 <span className="num nw">{`${NARROW_PREVIEW_COUNT} 项`}</span>
              </>
            ) : (
              <>
                展开全部 <span className="num nw">{`${total} 项`}</span>
              </>
            )}
          </span>
        </button>
      )}
    </div>
  );
}
