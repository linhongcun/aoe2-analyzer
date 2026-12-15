/** 盈亏平衡逐档对照、其余探测档折叠、唯一主打开按钮、复制链接与计算说明。 */
import type { ReactNode } from 'react';
import type { BreakEvenResult } from '../../../domain/breakEven';
import type { BreakEven2dAnalysis, BreakEven2dPrimaryTarget } from '../../../domain/breakEven2d';
import { NumericText } from './NumericText';
import { Icon } from '../../../shared/ui/Icon';
import { formatGameSeconds, type BreakEvenRowView, type BreakEvenSnapshot } from '../logic/breakEven2dView';

const r1 = (x: number) => String(Math.round(x * 10) / 10);

export interface BreakEvenRowListProps {
  readonly snapshot: BreakEvenSnapshot;
  readonly quick: BreakEvenResult;
  readonly stale: boolean;
  readonly analysis: BreakEven2dAnalysis;
  readonly rows: readonly BreakEvenRowView[];
  readonly overflowRows: readonly BreakEvenRowView[];
  readonly currentNa: number | null;
  readonly primaryTarget: BreakEven2dPrimaryTarget | null;
  readonly copied: boolean;
  readonly copyStatus: string;
  readonly manualLink: string | null;
  readonly assumeHitSides: readonly string[];
  readonly onOpen: (n: number, nb: number) => void;
  readonly onCopy: () => void;
}

function MetricLine({ aAlive, bAlive, seconds, quick }: { aAlive: number; bAlive: number; seconds: number; quick?: boolean }) {
  const t = quick ? r1(seconds) : formatGameSeconds(seconds);
  return (
    <span className="bx-metrics">
      <span className="num nw">A 剩 {aAlive}</span>
      <span className="num nw">B 剩 {bAlive}</span>
      <span className="num nw">{t} 秒</span>
    </span>
  );
}

function RowAction({ row, props }: { row: BreakEvenRowView; props: BreakEvenRowListProps }) {
  const { currentNa, primaryTarget, snapshot, stale, onOpen } = props;
  if (stale || !row.tested) return null;
  const isCurrent = snapshot.mode === 'n' && currentNa === row.n;
  if (isCurrent) return <span className="bx-current">当前对阵</span>;
  if (primaryTarget?.n === row.n) {
    return (
      <span className="bx-row-shortcut" aria-hidden="true" onClick={() => onOpen(row.n, snapshot.nb)}>
        打开此档 <Icon name="arrow-right" />
      </span>
    );
  }
  return (
    <button type="button" className="bx-row-open" onClick={() => onOpen(row.n, snapshot.nb)}>
      打开{' '}
      <span className="num nw">
        {row.n} vs {snapshot.nb}
      </span>
    </button>
  );
}

function CompareRow({ row, props }: { row: BreakEvenRowView; props: BreakEvenRowListProps }) {
  const isCurrent = props.snapshot.mode === 'n' && props.currentNa === row.n;
  const classes = [
    'bx-row',
    row.opposite ? 'is-opposite' : '',
    row.reversalPoint ? 'is-reversal' : '',
    isCurrent ? 'is-current' : '',
    row.quickOutcome && props.quick.n === row.n ? 'is-quick-n' : '',
  ]
    .filter(Boolean)
    .join(' ');
  const quick = row.quickOutcome;
  const state = row.state;
  const hasSimMetrics = state.kind === 'win-a' || state.kind === 'win-b' || state.kind === 'draw' || state.kind === 'unfinished';
  return (
    <li data-n={row.n} className={classes}>
      <div className="bx-num">
        <b className="num nw">{row.n} 人</b>
        <span className={`bx-src ${row.source === 'probe' ? 'is-probe' : ''}`}>{row.source === 'probe' ? '探测档' : '估算档'}</span>
      </div>
      <div className="bx-quick" data-kind="quick">
        <span className="bx-model">快速解析估算</span>
        <strong>{row.quickLabel}</strong>
        {quick && <MetricLine aAlive={quick.aAlive} bAlive={quick.bAlive} seconds={quick.duration} quick />}
      </div>
      <div className="bx-sim" data-kind="sim2d">
        <span className="bx-model">当前战场 2D</span>
        <strong className={`bx-state is-${state.kind}`}>
          <NumericText text={row.stateLabel} />
        </strong>
        {row.stateDetail && (
          <span className="bx-detail">
            <NumericText text={row.stateDetail} />
          </span>
        )}
        {(row.opposite || row.reversalPoint) && (
          <span className="bx-tags">
            {row.opposite && <span className="bx-tag is-opposite">与估算相反</span>}
            {row.reversalPoint && <span className="bx-tag is-reversal">局部反转点</span>}
          </span>
        )}
        {hasSimMetrics && <MetricLine aAlive={state.aAlive} bAlive={state.bAlive} seconds={state.duration} />}
      </div>
      <div className="bx-op">
        <RowAction row={row} props={props} />
      </div>
    </li>
  );
}

function RowList({ rows, props }: { rows: readonly BreakEvenRowView[]; props: BreakEvenRowListProps }) {
  return (
    <ol className="be-tab">
      {rows.map((row) => (
        <CompareRow key={row.n} row={row} props={props} />
      ))}
    </ol>
  );
}

function BottomActions(props: BreakEvenRowListProps): ReactNode {
  const { quick, stale, primaryTarget, snapshot, currentNa, copied, copyStatus, manualLink, onOpen, onCopy } = props;
  if (stale || quick.interrupted) return null;
  const target = primaryTarget;
  const current = target !== null && snapshot.mode === 'n' && currentNa === target.n;
  return (
    <>
      <div className="be-act">
        {target !== null &&
          (current ? (
            <span className="bx-current-pill" data-t="be-primary-current">
              当前对阵{' '}
              <span className="num nw">
                {target.n} vs {snapshot.nb}
              </span>
            </span>
          ) : (
            <button type="button" className="be-pri" data-t="be-open-primary" onClick={() => onOpen(target.n, snapshot.nb)}>
              <Icon name="arrow-right" /> 在 N vs M 中打开{' '}
              <span className="num nw">
                {target.n} vs {snapshot.nb}
              </span>
            </button>
          ))}
        <button type="button" className="be-sec" data-t="be-copy" onClick={onCopy}>
          {copied ? '已复制' : '复制链接'}
        </button>
        <span className="share-link-status">{copied ? copyStatus : ''}</span>
        <small className="note">链接保留对战条件，不含额外探测结果。</small>
        {target?.isFallbackEstimate && <small className="note">主按钮打开估算档。</small>}
      </div>
      {manualLink && (
        <>
          <p className="note">{copyStatus}</p>
          <label className="note share-link-manual">
            手动复制盈亏平衡链接
            <textarea aria-label="手动复制盈亏平衡链接" readOnly value={manualLink} rows={3} onFocus={(e) => e.currentTarget.select()} />
          </label>
        </>
      )}
    </>
  );
}

export function BreakEvenRowList(props: BreakEvenRowListProps) {
  const { analysis, rows, overflowRows, stale, quick, snapshot, assumeHitSides } = props;
  return (
    <>
      <div className="be-list-head">
        <h3>逐档对照</h3>
        <span>
          {stale ? '上次已测' : '2D 已测'} <span className="num nw">{analysis.testedCount} 档</span> · 用时为游戏秒
        </span>
      </div>
      {rows.length > 0 && <RowList rows={rows} props={props} />}
      {overflowRows.length > 0 && (
        <details className="be-more">
          <summary>
            其余已探测档位（<span className="num nw">{overflowRows.length}</span>）
          </summary>
          <RowList rows={overflowRows} props={props} />
        </details>
      )}
      <BottomActions {...props} />
      <details className="be-how-details">
        <summary>怎样计算盈亏平衡点</summary>
        <div className="be-how-copy">
          <p>
            固定 <span className="num nw">B × {quick.nb}</span>，快速解析从 <span className="num nw">1 人</span>逐档计算到{' '}
            <span className="num nw">{quick.cap} 人</span>，取直到上限每档均胜的最少人数。拉扯按接触面近似估算，不使用随机种子。平局和未分胜负均不算 A 胜。
          </p>
          <p>即使在平地，两种结果也可能不同。2D 按当前单局种子逐单位模拟，仅复核可用档位。人数增加，胜负也可能反复。</p>
          {assumeHitSides.length > 0 && (
            <p className="be-how" data-t="be-assume-hit">
              {assumeHitSides.join('、')} · 按每击命中估算：目录准确度 <span className="num nw">0%</span>{' '}
              不表示打不中。本场把每次主弹都算作命中主目标，这是主弹对单个目标的输出上限（同上方结果口径）。
            </p>
          )}
          <p className="note">
            <NumericText text={snapshot.summaryText} /> · 开阔平地快速解析模型
          </p>
        </div>
      </details>
    </>
  );
}
