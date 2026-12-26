/** 单位 PK 缩编预览（issue 2621 区分 main/trial 作用域、隔离 Esc 并合并主区重复告警）。 */
import { useEffect, useRef, useState } from 'react';
import type { BatchDuelAction, BatchDuelScaleAction, FormationBatchEvaluation, FormationCatalog } from '../../../domain/civFormations';
import { UnitIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import { fmtOneDec, fmtSignedPp } from '../logic/formationQueryParams';

export function FormationDuelScalePreview({
  scope = 'main',
  duel,
  evaluation,
  catalog,
  resetKey,
  disabled,
  isManualBatch = false,
  onNavigateTool,
}: {
  readonly scope?: 'main' | 'trial';
  readonly duel: BatchDuelAction;
  readonly evaluation: FormationBatchEvaluation;
  readonly catalog: FormationCatalog;
  readonly resetKey: string;
  readonly disabled: boolean;
  readonly isManualBatch?: boolean;
  readonly onNavigateTool: (href: string, domId: string) => void;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRefs = useRef<Partial<Record<120 | 200, HTMLButtonElement | null>>>({});
  const [expandedState, setExpandedState] = useState<{ resetKey: string; cap: 120 | 200 } | null>(null);
  const expandedCap = expandedState?.resetKey === resetKey ? expandedState.cap : null;
  const setExpandedCap = (cap: 120 | 200 | null) => setExpandedState(cap === null ? null : { resetKey, cap });
  const idPrefix = scope === 'trial' ? 'fm-trial-duel-scale' : 'fm-duel-scale';
  const testIdPrefix = scope === 'trial' ? 'fm-trial-duel-scale' : 'fm-duel-scale';

  const closeAndFocusTrigger = (cap: 120 | 200) => {
    setExpandedState(null);
    requestAnimationFrame(() => triggerRefs.current[cap]?.focus({ preventScroll: true }));
  };

  useEffect(() => {
    if (expandedCap === null) return undefined;
    const triggerCap = expandedCap;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      const active = document.activeElement;
      if (active && active !== document.body && active !== document.documentElement && !rootRef.current?.contains(active)) {
        return;
      }
      event.stopPropagation();
      setExpandedState(null);
      requestAnimationFrame(() => triggerRefs.current[triggerCap]?.focus({ preventScroll: true }));
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [expandedCap]);

  const total = duel.aFieldTotal;
  const over200 = total > 200;
  const hardBlocked = Boolean(duel.blockedReason) && !over200;
  if (total <= 120 || hardBlocked || duel.needsUnlock || evaluation.linkError || evaluation.inPlaceError || duel.ourTooManyRows || duel.ourUnsupportedUnits.length > 0) return null;
  const entries = ([duel.scale120, ...(over200 ? [duel.scale200] : [])].filter(Boolean) as BatchDuelScaleAction[]);
  if (!entries.length) return null;
  const expanded = entries.find((entry) => entry.targetCap === expandedCap) ?? null;

  return (
    <div ref={rootRef} className="fm-duel-scale ds-stack-sm" data-testid={testIdPrefix}>
      {over200 && (
        // R2 P2-2: 主区 FormationCostPanel 的 fm-duel-cap-note 已带唯一 role="alert"，主预览不再重复播报。
        <p
          className="fm-duel-scale-warning"
          role={scope === 'trial' ? 'alert' : undefined}
          data-testid={scope === 'trial' ? 'fm-trial-duel-over-200-note' : 'fm-duel-over-200-note'}
        >
          当前{isManualBatch ? '手动本批' : '稳态'}实编 <span className="num nw">{total} 名</span>，超过单位 PK 单侧 <span className="num nw">200 实体</span>上限。
        </p>
      )}
      <div className="fm-duel-scale-actions ds-row-wrap" role="group" aria-label="按比例缩编进入单位 PK">
        {entries.map((entry) => {
          const domId = `${idPrefix}-${entry.targetCap}`;
          return (
            <button
              key={entry.targetCap}
              id={domId}
              ref={(el) => { triggerRefs.current[entry.targetCap] = el; }}
              type="button"
              className="fm-duel-scale-btn"
              data-testid={domId}
              aria-expanded={expandedCap === entry.targetCap}
              disabled={disabled}
              onClick={() => setExpandedCap(expandedCap === entry.targetCap ? null : entry.targetCap)}
            >
              <Icon name="scale" />
              <span>{entry.targetCap === 120 ? `按比例缩至 ≤120 看 2D${over200 ? '（推荐）' : ''}` : '按比例缩至 ≤200 进快速解析'}</span>
            </button>
          );
        })}
      </div>
      {expanded && (
        <div className="fm-duel-scale-preview" data-testid={`${testIdPrefix}-preview`}>
          <div className="fm-duel-scale-head">
            <strong>按野战实体占比缩编</strong>
            <span className="num nw">{expanded.originalTotal} <Icon name="arrow-right" className="ic fm-inline-arrow" /> {expanded.scaledTotal} 名</span>
          </div>
          <ul className="fm-duel-scale-list ds-list-reset">
            {expanded.rows.map((row) => {
              const unit = catalog.core.unitById[row.unitId];
              return (
                <li key={row.unitId} data-testid={`${testIdPrefix}-row-${row.unitId}`}>
                  {unit && <UnitIcon u={unit} />}
                  <span className="fm-duel-scale-name">{unit?.zh ?? row.unitZh ?? `单位 ${row.unitId}`}</span>
                  <span className="num nw">{row.origQty} <Icon name="arrow-right" className="ic fm-inline-arrow" /> {row.scaledQty} 名</span>
                  <span className="num nw">{fmtOneDec(row.origSharePct)}% <Icon name="arrow-right" className="ic fm-inline-arrow" /> {fmtOneDec(row.scaledSharePct)}%（{fmtSignedPp(row.deltaPp)}）</span>
                  {row.lockedByTrainLimit && <span className="fm-duel-scale-hero">唯一英雄锁定</span>}
                </li>
              );
            })}
          </ul>
          <p className="fm-duel-scale-note">仅本次带入缩编后的数量，不修改当前阵容。</p>
          <div className="fm-duel-scale-preview-actions ds-row-wrap">
            <button
              type="button"
              className="fm-btn fm-btn-primary"
              data-testid={`${testIdPrefix}-confirm`}
              disabled={disabled}
              onClick={() => onNavigateTool(expanded.href, `${idPrefix}-${expanded.targetCap}`)}
            >
              <Icon name="swords" /><span>按此规模进入 PK</span>
            </button>
            <button
              type="button"
              className="fm-btn"
              data-testid={`${testIdPrefix}-cancel`}
              onClick={() => closeAndFocusTrigger(expanded.targetCap)}
            >
              取消
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
