import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import type { BatchProductionAction, FormationBatchEvaluation, FormationCatalog } from '../../../domain/civFormations';
import { FORMATION_PRODUCTION_BUILDING_MAX } from '../../../domain/formationBatchAlloc';
import { validateProductionQueueDraft, type ProductionQueueDraftRow } from '../../../domain/formationProductionQueue';
import type { FormationQueueRowSpec } from '../../../domain/formationRoute';
import { UnitIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';

interface FormationProductionModalProps {
  readonly open: boolean;
  readonly evaluation: FormationBatchEvaluation;
  readonly production: BatchProductionAction;
  readonly catalog: FormationCatalog;
  readonly onClose: () => void;
  readonly onConfirm: (rows: readonly FormationQueueRowSpec[]) => void;
}

function ProductionModalInner({
  evaluation,
  production,
  catalog,
  onClose,
  onConfirm,
}: Omit<FormationProductionModalProps, 'open'>) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const firstInputRef = useRef<HTMLInputElement>(null);

  const [drafts, setDrafts] = useState<ProductionQueueDraftRow[]>(() =>
    production.rowSites.map((site) => {
      const matched = production.activeQueue.find((r) => r.unit === site.unitId);
      return {
        unit: site.unitId,
        building: matched && site.allowedSites.includes(matched.building) ? matched.building : site.defaultBuildingId,
        count: String(matched ? matched.count : 1),
      };
    }),
  );

  useEffect(() => {
    firstInputRef.current?.focus();
    firstInputRef.current?.select();
  }, []);

  useEffect(() => {
    const onDocKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      onClose();
    };
    document.addEventListener('keydown', onDocKeyDown, true);
    return () => document.removeEventListener('keydown', onDocKeyDown, true);
  }, [onClose]);

  const allowedSitesByUnit = useMemo(() => {
    const map: Record<number, readonly number[]> = {};
    for (const site of production.rowSites) map[site.unitId] = site.allowedSites;
    return map;
  }, [production.rowSites]);

  const qtyByUnit = useMemo(() => {
    const map = new Map<number, number>();
    if (evaluation.rows) {
      for (const row of evaluation.rows) map.set(row.unitId, row.qty);
    }
    return map;
  }, [evaluation.rows]);

  const validation = useMemo(
    () => validateProductionQueueDraft(drafts, allowedSitesByUnit, production.buildingZhById),
    [allowedSitesByUnit, drafts, production.buildingZhById],
  );

  const updateRow = (index: number, patch: Partial<ProductionQueueDraftRow>) => {
    setDrafts((prev) => prev.map((row, idx) => (idx === index ? { ...row, ...patch } : row)));
  };

  const stepRowCount = (index: number, delta: number) => {
    const cur = validation.parsedCounts[index];
    const base = cur !== null && cur !== undefined ? cur : 0;
    const next = Math.max(0, Math.min(FORMATION_PRODUCTION_BUILDING_MAX, base + delta));
    updateRow(index, { count: String(next) });
  };

  const handleDialogKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      event.preventDefault();
      onClose();
      return;
    }
    if (event.key !== 'Tab' || !dialogRef.current) return;
    const focusables = dialogRef.current.querySelectorAll<HTMLElement>(
      'button:not(:disabled), input:not(:disabled), select:not(:disabled), [tabindex]:not([tabindex="-1"])',
    );
    if (!focusables.length) return;
    const first = focusables[0]!;
    const last = focusables[focusables.length - 1]!;
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  const handleSubmit = () => {
    if (!validation.ok) return;
    const confirmed: FormationQueueRowSpec[] = drafts.map((row, idx) => ({
      unit: row.unit,
      building: row.building,
      count: validation.parsedCounts[idx]!,
    }));
    onConfirm(confirmed);
  };

  return (
    <div
      className="fm-modal-backdrop"
      data-testid="fm-production-modal-backdrop"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        className="fm-modal-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="fm-prod-modal-title"
        data-testid="fm-production-modal"
        onKeyDown={handleDialogKeyDown}
      >
        <div className="fm-modal-head">
          <div>
            <h4 id="fm-prod-modal-title">确认生产建筑</h4>
            <p className="fm-modal-sub">只带我方兵种和生产条件。人数供对照，建筑各自专用。</p>
          </div>
          <button type="button" className="fm-modal-close" aria-label="关闭确认生产建筑窗口" onClick={onClose}>
            <Icon name="x" />
          </button>
        </div>

        <div className="fm-modal-body">
          <ul className="fm-prod-rows">
            {drafts.map((row, idx) => {
              const site = production.rowSites[idx]!;
              const unit = catalog.core.unitById[row.unit];
              const batchQty = qtyByUnit.get(row.unit) ?? 0;
              const rowErr = validation.rowErrors[idx];
              const parsed = validation.parsedCounts[idx];
              const isPaused = parsed === 0;
              const inputId = `fm-prod-count-${row.unit}`;
              const errId = `fm-prod-err-${row.unit}`;
              return (
                <li className="fm-prod-row" key={row.unit} data-testid={`fm-prod-row-${row.unit}`}>
                  <div className="fm-prod-row-unit">
                    {unit && <UnitIcon u={unit} />}
                    <div className="fm-prod-row-unit-copy">
                      <b>{site.unitZh}</b>
                      <span className="fm-prod-row-qty num nw">本批 {batchQty} 名</span>
                    </div>
                    {isPaused && (
                      <span className="fm-pill fm-pill-paused" data-testid={`fm-prod-paused-${row.unit}`}>
                        暂停
                      </span>
                    )}
                  </div>

                  <div className="fm-prod-row-controls">
                    <div className="fm-prod-site-field">
                      {site.allowedSites.length > 1 ? (
                        <select
                          className="fm-prod-select"
                          aria-label={`${site.unitZh}训练建筑`}
                          data-testid={`fm-prod-site-${row.unit}`}
                          value={row.building}
                          onChange={(event) => updateRow(idx, { building: Number(event.target.value) })}
                        >
                          {site.allowedSites.map((bid) => (
                            <option key={bid} value={bid}>
                              {production.buildingZhById[bid] ?? `建筑 ${bid}`}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span className="fm-prod-site-readonly">
                          {production.buildingZhById[row.building] ?? `建筑 ${row.building}`}
                        </span>
                      )}
                    </div>

                    <div className="fm-stepper-control">
                      <button
                        type="button"
                        className="fm-step-btn"
                        aria-label={`减少${site.unitZh}建筑座数`}
                        disabled={parsed !== null && parsed !== undefined && parsed <= 0}
                        onClick={() => stepRowCount(idx, -1)}
                      >
                        <Icon name="minus" />
                      </button>
                      <input
                        ref={idx === 0 ? firstInputRef : undefined}
                        id={inputId}
                        type="text"
                        inputMode="numeric"
                        className="fm-step-input num"
                        aria-label={`${site.unitZh}建筑座数`}
                        data-testid={`fm-prod-count-${row.unit}`}
                        value={row.count}
                        aria-invalid={rowErr ? true : undefined}
                        aria-describedby={rowErr ? errId : undefined}
                        onChange={(event) => updateRow(idx, { count: event.target.value })}
                      />
                      <span className="fm-step-unit nw" aria-hidden="true">
                        座
                      </span>
                      <button
                        type="button"
                        className="fm-step-btn"
                        aria-label={`增加${site.unitZh}建筑座数`}
                        disabled={parsed !== null && parsed !== undefined && parsed >= FORMATION_PRODUCTION_BUILDING_MAX}
                        onClick={() => stepRowCount(idx, 1)}
                      >
                        <Icon name="plus" />
                      </button>
                    </div>
                  </div>

                  {rowErr && (
                    <p id={errId} className="fm-inline-error-text" role="alert" data-testid={`fm-prod-err-${row.unit}`}>
                      {rowErr}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>

          {validation.globalError && (
            <div className="fm-inline-error" role="alert" data-testid="fm-prod-global-error">
              <p>
                {validation.allPaused ? (
                  <>
                    <b>全部暂停</b> · 至少让一行在产，再去测算。
                  </>
                ) : (
                  validation.globalError
                )}
              </p>
            </div>
          )}

          {validation.ok && (
            <div className="fm-prod-summary" data-testid="fm-prod-summary">
              <div className="fm-prod-totals">
                {validation.buildingTotals.map((entry) => (
                  <span key={entry.buildingId} className={`fm-pill num nw${entry.repeated ? ' fm-pill-warn' : ''}`}>
                    共需 {entry.buildingZh} {entry.totalCount} 座
                  </span>
                ))}
              </div>
              {validation.repeatedBuildings.length > 0 && (
                <p className="fm-prod-repeat-warn" role="status" data-testid="fm-prod-repeat-warn">
                  同一座建筑不能同时生产两行。只有一座时，把另一行设为 0。
                </p>
              )}
            </div>
          )}

          <p className="fm-modal-foot-note">
            木、金、石单程 <span className="num nw">3 格</span>，农田 <span className="num nw">1 格</span>。
            {production.techNames.length > 0 ? `已计研究：${production.techNames.join('、')}。` : ''}
            不带敌军、人数和战斗专属科技。
          </p>
        </div>

        <div className="fm-modal-actions">
          <button type="button" className="fm-btn" data-testid="fm-prod-modal-cancel" onClick={onClose}>
            取消
          </button>
          <button
            type="button"
            className="fm-btn fm-btn-primary"
            data-testid="fm-prod-modal-submit"
            disabled={!validation.ok}
            onClick={handleSubmit}
          >
            按这些建筑测算
          </button>
        </div>
      </div>
    </div>
  );
}

export function FormationProductionModal({ open, ...rest }: FormationProductionModalProps) {
  if (!open) return null;
  return <ProductionModalInner {...rest} />;
}
