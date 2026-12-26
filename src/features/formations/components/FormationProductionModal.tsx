import { useCallback, useMemo, useRef, useState } from 'react';
import type { BatchProductionAction, FormationBatchEvaluation, FormationCatalog } from '../../../domain/civFormations';
import { FORMATION_PRODUCTION_BUILDING_MAX } from '../../../domain/formationBatchAlloc';
import { validateProductionQueueDraft, type ProductionQueueDraftRow } from '../../../domain/formationProductionQueue';
import type { FormationQueueRowSpec } from '../../../domain/formationRoute';
import { BuildingThumb, UnitIcon } from '../../../shared/ui/art';
import { EntityOptionPicker, EntityReadonlyField, type EntityOptionItem } from '../../../shared/ui/EntityOptionPicker';
import { Icon } from '../../../shared/ui/Icon';
import { FormationModalFrame } from './FormationModalFrame';

interface FormationProductionModalProps {
  readonly open: boolean;
  readonly evaluation: FormationBatchEvaluation;
  readonly production: BatchProductionAction;
  readonly catalog: FormationCatalog;
  readonly onClose: () => void;
  readonly onConfirm: (rows: readonly FormationQueueRowSpec[]) => void;
}

function ProductionModalInner({ evaluation, production, catalog, onClose, onConfirm }: Omit<FormationProductionModalProps, 'open'>) {
  const firstInputRef = useRef<HTMLInputElement>(null);
  const footerRef = useRef<HTMLDivElement>(null);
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

  const focusFirst = useCallback(() => {
    firstInputRef.current?.focus();
    firstInputRef.current?.select();
  }, []);

  const allowedSitesByUnit = useMemo(() => Object.fromEntries(production.rowSites.map((s) => [s.unitId, s.allowedSites])), [production.rowSites]);
  const qtyByUnit = useMemo(() => new Map((evaluation.rows ?? []).map((r) => [r.unitId, r.qty])), [evaluation.rows]);
  const validation = useMemo(() => validateProductionQueueDraft(drafts, allowedSitesByUnit, production.buildingZhById), [allowedSitesByUnit, drafts, production.buildingZhById]);
  const hasPurePopTech = evaluation.costTechOptions.some((opt) => opt.selected && opt.effectKind === 'pop-space');

  const updateRow = (idx: number, patch: Partial<ProductionQueueDraftRow>) =>
    setDrafts((prev) => prev.map((row, i) => (i === idx ? { ...row, ...patch } : row)));
  const stepRowCount = (idx: number, delta: number) => {
    const base = validation.parsedCounts[idx] ?? 0;
    updateRow(idx, { count: String(Math.max(0, Math.min(FORMATION_PRODUCTION_BUILDING_MAX, base + delta))) });
  };

  return (
    <FormationModalFrame
      backdropTestId="fm-production-modal-backdrop"
      dialogTestId="fm-production-modal"
      titleId="fm-prod-modal-title"
      title="确认生产建筑"
      subtitle="只带我方兵种和生产条件。人数供对照，建筑各自专用。"
      closeAriaLabel="关闭确认生产建筑窗口"
      onClose={onClose}
      onMountFocus={focusFirst}
      footer={
        <div ref={footerRef} className="fm-modal-actions">
          <button type="button" className="fm-btn" data-testid="fm-prod-modal-cancel" onClick={onClose}>取消</button>
          <button
            type="button"
            className="fm-btn fm-btn-primary"
            data-testid="fm-prod-modal-submit"
            disabled={!validation.ok}
            onClick={() => validation.ok && onConfirm(drafts.map((row, i) => ({ unit: row.unit, building: row.building, count: validation.parsedCounts[i]! })))}
          >
            按这些建筑测算
          </button>
        </div>
      }
    >
      <div className="fm-modal-body ds-stack-md">
        <ul className="fm-prod-rows ds-stack-md ds-list-reset">
          {drafts.map((row, idx) => {
            const site = production.rowSites[idx]!;
            const unit = catalog.core.unitById[row.unit];
            const rowErr = validation.rowErrors[idx];
            const parsed = validation.parsedCounts[idx];
            const errId = `fm-prod-err-${row.unit}`;
            return (
              <li className="fm-prod-row ds-surface-2 ds-stack-sm" key={row.unit} data-testid={`fm-prod-row-${row.unit}`}>
                <div className="fm-prod-row-unit ds-row">
                  {unit && <UnitIcon u={unit} />}
                  <div className="fm-prod-row-unit-copy">
                    <b>{site.unitZh}</b>
                    <span className="fm-prod-row-qty ds-muted-xs num nw">本批 {qtyByUnit.get(row.unit) ?? 0} 只</span>
                  </div>
                  {parsed === 0 && <span className="fm-pill ds-pill fm-pill-paused" data-testid={`fm-prod-paused-${row.unit}`}>暂停</span>}
                </div>
                <div className="fm-prod-row-controls ds-row-wrap-between">
                  <div className="fm-prod-site-field">
                    {site.allowedSites.length > 1 ? (
                      <EntityOptionPicker
                        testId={`fm-prod-site-${row.unit}`}
                        label={`${site.unitZh}训练建筑`}
                        dialogTitle="选择训练建筑"
                        searchable={false}
                        popoverPreset="site"
                        preferSideDesktop
                        inModal
                        modalFooterRef={footerRef}
                        value={String(row.building)}
                        options={site.allowedSites.map<EntityOptionItem>((bid) => ({
                          value: String(bid),
                          label: production.buildingZhById[bid] ?? catalog.core.buildingById[bid]?.zh ?? `建筑 ${bid}`,
                          icon: <BuildingThumb pic={catalog.core.buildingById[bid]?.pic} />,
                          dataAttrs: { 'data-building': String(bid) },
                        }))}
                        onChange={(val) => updateRow(idx, { building: Number(val) })}
                      />
                    ) : (
                      <EntityReadonlyField
                        className="fm-prod-site-readonly"
                        label={`${site.unitZh}训练建筑`}
                        valueText={production.buildingZhById[row.building] ?? `建筑 ${row.building}`}
                        icon={<BuildingThumb pic={catalog.core.buildingById[row.building]?.pic} />}
                      />
                    )}
                  </div>
                  <div className="fm-stepper-control ds-surface">
                    <button type="button" className="fm-step-btn" aria-label={`减少${site.unitZh}建筑座数`} disabled={parsed !== null && parsed !== undefined && parsed <= 0} onClick={() => stepRowCount(idx, -1)}>
                      <Icon name="minus" />
                    </button>
                    <input
                      ref={idx === 0 ? firstInputRef : undefined}
                      id={`fm-prod-count-${row.unit}`}
                      type="text"
                      inputMode="numeric"
                      className="fm-step-input num"
                      aria-label={`${site.unitZh}建筑座数`}
                      data-testid={`fm-prod-count-${row.unit}`}
                      value={row.count}
                      aria-invalid={rowErr ? true : undefined}
                      aria-describedby={rowErr ? errId : undefined}
                      onChange={(e) => updateRow(idx, { count: e.target.value })}
                    />
                    <span className="fm-step-unit nw" aria-hidden="true">座</span>
                    <button type="button" className="fm-step-btn" aria-label={`增加${site.unitZh}建筑座数`} disabled={parsed !== null && parsed !== undefined && parsed >= FORMATION_PRODUCTION_BUILDING_MAX} onClick={() => stepRowCount(idx, 1)}>
                      <Icon name="plus" />
                    </button>
                  </div>
                </div>
                {rowErr && <p id={errId} className="fm-inline-error-text" role="alert" data-testid={`fm-prod-err-${row.unit}`}>{rowErr}</p>}
              </li>
            );
          })}
        </ul>

        {validation.globalError && (
          <div className="fm-inline-error" role="alert" data-testid="fm-prod-global-error">
            <p>{validation.allPaused ? <><b>全部暂停</b> · 至少让一行在产，再去测算。</> : validation.globalError}</p>
          </div>
        )}
        {validation.ok && (
          <div className="fm-prod-summary ds-stack-sm" data-testid="fm-prod-summary">
            <div className="fm-prod-totals ds-wrap">
              {validation.buildingTotals.map((entry) => (
                <span key={entry.buildingId} className={`fm-pill ds-pill num nw${entry.repeated ? ' fm-pill-warn' : ''}`}>
                  共需 {entry.buildingZh} {entry.totalCount} 座
                </span>
              ))}
            </div>
            {validation.repeatedBuildings.length > 0 && (
              <p className="fm-prod-repeat-warn" role="status" data-testid="fm-prod-repeat-warn">同一座建筑不能同时生产两行。只有一座时，把另一行设为 0。</p>
            )}
          </div>
        )}
        <p className="fm-modal-foot-note ds-muted-xs">
          木、金、石单程 <span className="num nw">3 格</span>，农田 <span className="num nw">1 格</span>。
          {production.techNames.length > 0 ? `已计研究：${production.techNames.join('、')}。` : ''}
          不带入本批人数和战斗专属科技。
          {hasPurePopTech ? '纯人口科技（如阿兹瑙里骑兵）不改变持续生产产能，不带入持续生产。' : ''}
        </p>
      </div>
    </FormationModalFrame>
  );
}

export function FormationProductionModal({ open, ...rest }: FormationProductionModalProps) {
  return open ? <ProductionModalInner {...rest} /> : null;
}
