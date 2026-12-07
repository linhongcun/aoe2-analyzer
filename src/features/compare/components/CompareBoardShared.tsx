import { Fragment, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { formatEvalDelta } from '../../../domain/civEvaluationMeta';
import type { Civ } from '../../../domain/types';
import { CivIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';

export function isAxisLeading(ownStatus: string, otherStatus: string, ownScore: number, otherScore: number): boolean {
  if (ownStatus !== 'ok') return false;
  if (otherStatus !== 'ok') return true;
  return Math.round(ownScore * 10) > Math.round(otherScore * 10);
}

export function EvalCivHead({ civ, side }: { civ: Civ; side: 'a' | 'b' }) {
  return (
    <th className={side === 'a' ? 'compare-side-a' : 'compare-side-b'}>
      <Link className="ctx-civ-link compare-civ-link" to={`/civ/${civ.en}`}>
        <CivIcon c={civ} />
        <span>{civ.zh}</span>
      </Link>
    </th>
  );
}

export function EvalAxisToggleBtn({ axisZh, isOpen, panelId, onToggle }: { axisZh: string; isOpen: boolean; panelId: string; onToggle: () => void }) {
  return (
    <button type="button" className="compare-axis-btn" aria-expanded={isOpen} aria-controls={panelId} onClick={onToggle}>
      <span className="compare-axis-name">{axisZh}</span>
      <span className="compare-axis-toggle ds-inline-sm ds-field-label">
        <span className="compare-axis-toggle-text">{isOpen ? '收起' : '证据'}</span>
        <Icon name={isOpen ? 'chevron-up' : 'chevron-down'} className="ic" />
      </span>
    </button>
  );
}

export function EvalScoreTd({
  score,
  emptyKind,
  emptyLabel,
  leading,
  side,
  delta,
}: {
  score: number;
  emptyKind?: 'locked' | 'dash';
  emptyLabel?: string;
  leading: boolean;
  side: 'a' | 'b';
  delta?: number | null;
}) {
  if (emptyKind === 'locked') {
    return (
      <td className="compare-score-cell">
        <span className="compare-empty-state ds-center ds-field-label">{emptyLabel ?? '未解锁'}</span>
      </td>
    );
  }
  if (emptyKind === 'dash') {
    return (
      <td className="compare-score-cell">
        <span className="compare-empty-state is-nofree ds-center ds-field-label">
          <span className="compare-nofree-dash">—</span>
          <span className="compare-nofree-paren">（</span>
          <span className="compare-nofree-label">{emptyLabel}</span>
          <span className="compare-nofree-paren">）</span>
        </span>
      </td>
    );
  }
  const cls = `compare-score num nw${leading ? ` compare-higher compare-higher-${side}` : ''}`;
  const fd = delta !== null && delta !== undefined ? formatEvalDelta(delta) : null;
  return (
    <td className="compare-score-cell">
      {fd ? (
        <span className="compare-score-wrap ds-inline-sm">
          <span className={cls}>{score.toFixed(1)}</span>
          <span className={`compare-delta num nw is-${fd.kind}`} aria-label={fd.ariaLabel}>
            <span className="compare-delta-paren">(</span>
            {fd.text}
            <span className="compare-delta-paren">)</span>
          </span>
        </span>
      ) : (
        <span className={cls}>{score.toFixed(1)}</span>
      )}
    </td>
  );
}

export function EvalRadarLegend({ a, b, showEmpty = false }: { a: Civ; b: Civ; showEmpty?: boolean }) {
  return (
    <p className="compare-legend ds-wrap ds-muted-sm" data-testid="compare-legend">
      <span>
        <span className="compare-swatch compare-swatch-a" aria-hidden="true" />
        琥珀 = 文明 A「{a.zh}」
      </span>
      <span>
        <span className="compare-swatch compare-swatch-b" aria-hidden="true" />
        蓝色 = 文明 B「{b.zh}」
      </span>
      {showEmpty && (
        <span className="compare-legend-empty ds-row-sm">
          <span className="compare-swatch-empty" aria-hidden="true" />
          空心环 / 跨轴虚线 = 无免金单位（非 <span className="num nw">0.0</span> 分）
        </span>
      )}
    </p>
  );
}

export function CompareEvidenceCard({
  civ,
  side,
  axisKey,
  badge,
  children,
}: {
  civ: Civ;
  side: 'a' | 'b';
  axisKey: string;
  badge: ReactNode;
  children: ReactNode;
}) {
  return (
    <article className={`ev-card ev-card-${side}`} data-testid={`compare-ev-card-${axisKey}-${side}`}>
      <header className="ev-card-head">
        <span className="ev-card-civ">
          <CivIcon c={civ} />
          <strong>{civ.zh}</strong>
        </span>
        {badge}
      </header>
      <div className="ev-card-body">{children}</div>
    </article>
  );
}

export function CompareEvidenceRow({ panelId, axisKey, children }: { panelId: string; axisKey: string; children: ReactNode }) {
  return (
    <tr className="ev-row" id={panelId} data-testid={`compare-ev-${axisKey}`}>
      <td colSpan={3}>
        <div className="ev-grid">{children}</div>
      </td>
    </tr>
  );
}

export function EvalScoreTable<K extends string, A extends { key: K; zh: string }>({
  a,
  b,
  axes,
  scoresA,
  scoresB,
  statusA,
  statusB,
  emptyProps,
  expanded,
  onToggle,
  deltaA,
  deltaB,
  renderEvidence,
}: {
  a: Civ;
  b: Civ;
  axes: readonly A[];
  scoresA: readonly number[];
  scoresB: readonly number[];
  statusA: (key: K) => string;
  statusB: (key: K) => string;
  emptyProps: (status: string) => { emptyKind?: 'locked' | 'dash'; emptyLabel?: string };
  expanded: Partial<Record<K, boolean>>;
  onToggle: (key: K) => void;
  deltaA?: (index: number) => number | null | undefined;
  deltaB?: (index: number) => number | null | undefined;
  renderEvidence: (axis: A, index: number, panelId: string) => ReactNode;
}) {
  return (
    <table id="ctab">
      <tbody>
        <tr>
          <th>维度</th>
          <EvalCivHead civ={a} side="a" />
          <EvalCivHead civ={b} side="b" />
        </tr>
        {axes.map((axis, index) => {
          const sa = scoresA[index] ?? 0;
          const sb = scoresB[index] ?? 0;
          const stA = statusA(axis.key);
          const stB = statusB(axis.key);
          const isOpen = !!expanded[axis.key];
          const panelId = `compare-ev-panel-${axis.key}`;
          return (
            <Fragment key={axis.key}>
              <tr data-axis={axis.key} className={isOpen ? 'is-expanded' : undefined}>
                <td>
                  <EvalAxisToggleBtn axisZh={axis.zh} isOpen={isOpen} panelId={panelId} onToggle={() => onToggle(axis.key)} />
                </td>
                <EvalScoreTd score={sa} {...emptyProps(stA)} leading={isAxisLeading(stA, stB, sa, sb)} side="a" delta={deltaA?.(index)} />
                <EvalScoreTd score={sb} {...emptyProps(stB)} leading={isAxisLeading(stB, stA, sb, sa)} side="b" delta={deltaB?.(index)} />
              </tr>
              {isOpen && renderEvidence(axis, index, panelId)}
            </Fragment>
          );
        })}
      </tbody>
    </table>
  );
}
