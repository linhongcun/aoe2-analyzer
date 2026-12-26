import { useEffect, useRef, useState } from 'react';
import type { FormationBatchProjection, FormationCatalog } from '../../../domain/civFormations';
import type { BatchDuelScaleAction } from '../../../domain/civFormations';
import { UnitIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import { fmtOneDec, fmtSignedPp } from '../logic/formationQueryParams';

export function FormationDuelScalePreview({
  batch,
  catalog,
  resetKey,
  disabled,
  isManualBatch = false,
  onNavigateTool,
}: {
  readonly batch: FormationBatchProjection;
  readonly catalog: FormationCatalog;
  readonly resetKey: string;
  readonly disabled: boolean;
  readonly isManualBatch?: boolean;
  readonly onNavigateTool: (href: string, domId: string) => void;
}) {
  const duel = batch.duel;
  const triggerRefs = useRef<Partial<Record<120 | 200, HTMLButtonElement | null>>>({});
  const [expandedState, setExpandedState] = useState<{ resetKey: string; cap: 120 | 200 } | null>(null);
  const expandedCap = expandedState?.resetKey === resetKey ? expandedState.cap : null;
  const setExpandedCap = (cap: 120 | 200 | null) => setExpandedState(cap === null ? null : { resetKey, cap });
  const closeAndFocusTrigger = (cap: 120 | 200) => {
    setExpandedState(null);
    requestAnimationFrame(() => triggerRefs.current[cap]?.focus({ preventScroll: true }));
  };
  useEffect(() => {
    if (expandedCap === null) return undefined;
    const triggerCap = expandedCap;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setExpandedState(null);
      requestAnimationFrame(() => triggerRefs.current[triggerCap]?.focus({ preventScroll: true }));
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [expandedCap]);

  const total = duel.aFieldTotal;
  const over200 = total > 200;
  const hardBlocked = Boolean(duel.blockedReason) && !over200;
  if (total <= 120 || hardBlocked || duel.needsUnlock || batch.evaluation.linkError || batch.evaluation.inPlaceError || duel.ourTooManyRows || duel.ourUnsupportedUnits.length > 0) return null;
  const entries = ([duel.scale120, ...(over200 ? [duel.scale200] : [])].filter(Boolean) as BatchDuelScaleAction[]);
  if (!entries.length) return null;
  const expanded = entries.find((entry) => entry.targetCap === expandedCap) ?? null;

  return (
    <div className="fm-duel-scale ds-stack-sm" data-testid="fm-duel-scale">
      {over200 && (
        <p className="fm-duel-scale-warning" role="alert" data-testid="fm-duel-over-200-note">
          当前{isManualBatch ? '手动本批' : '稳态'}实编 <span className="num nw">{total} 名</span>，超过单位 PK 单侧 <span className="num nw">200</span> 实体上限。
        </p>
      )}
      <div className="fm-duel-scale-actions ds-row-wrap" role="group" aria-label="按比例缩编进入单位 PK">
        {entries.map((entry) => (
          <button
            key={entry.targetCap}
            id={`fm-duel-scale-${entry.targetCap}`}
            ref={(el) => { triggerRefs.current[entry.targetCap] = el; }}
            type="button"
            className="fm-duel-scale-btn"
            data-testid={`fm-duel-scale-${entry.targetCap}`}
            aria-expanded={expandedCap === entry.targetCap}
            disabled={disabled}
            onClick={() => setExpandedCap(expandedCap === entry.targetCap ? null : entry.targetCap)}
          >
            <Icon name="scale" />
            <span>{entry.targetCap === 120 ? `按比例缩至 ≤120 看 2D${over200 ? '（推荐）' : ''}` : '按比例缩至 ≤200 进快速解析'}</span>
          </button>
        ))}
      </div>
      {expanded && (
        <div className="fm-duel-scale-preview" data-testid="fm-duel-scale-preview">
          <div className="fm-duel-scale-head">
            <strong>按野战实体占比缩编</strong>
            <span className="num nw">{expanded.originalTotal} <Icon name="arrow-right" className="ic fm-inline-arrow" /> {expanded.scaledTotal} 名</span>
          </div>
          <ul className="fm-duel-scale-list ds-list-reset">
            {expanded.rows.map((row) => {
              const unit = catalog.core.unitById[row.unitId];
              return (
                <li key={row.unitId} data-testid={`fm-duel-scale-row-${row.unitId}`}>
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
            <button type="button" className="fm-btn fm-btn-primary" data-testid="fm-duel-scale-confirm" disabled={disabled} onClick={() => onNavigateTool(expanded.href, `fm-duel-scale-${expanded.targetCap}`)}>
              <Icon name="swords" /><span>按此规模进入 PK</span>
            </button>
            <button type="button" className="fm-btn" data-testid="fm-duel-scale-cancel" onClick={() => closeAndFocusTrigger(expanded.targetCap)}>取消</button>
          </div>
        </div>
      )}
    </div>
  );
}
