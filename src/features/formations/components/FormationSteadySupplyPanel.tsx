/** 帝王稳态农田补种闭环开关与 9 类供给轻控件（issue 2584）。 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import type { FormationBatchProjection, FormationCatalog } from '../../../domain/civFormations';
import type { FormationImperialSteadySuccess } from '../../../domain/formationImperialSteady';
import { hasNonDefaultSteadySupply, type FormationSteadyQueryValues } from '../../../domain/formationSteadyRoute';
import {
  LEDGER_RESOURCE_ORDER,
  SUPPLY_FEITORIA_MAX,
  SUPPLY_LIVESTOCK_MAX,
  SUPPLY_TUNTIAN_MAX,
} from '../../../domain/productionSupplyTypes';
import type { GatherRes } from '../../../domain/realCost';
import type { RelicIncomeLoadState } from '../../../shared/hooks/useRelicIncomeData';
import { Icon } from '../../../shared/ui/Icon';
import { fmtInt } from '../logic/formationQueryParams';
import type { FormationSteadyControlPatch } from '../logic/useFormationsBatchControls';

const RELIC_QUICK = [0, 1, 2, 3] as const;
const FEITORIA_QUICK = [0, 1, 2, 3, 4] as const;
const CHURCH_OPTIONS: ReadonlyArray<{ readonly res: GatherRes; readonly label: string }> = [
  { res: 'Food', label: '食物' },
  { res: 'Wood', label: '木材' },
  { res: 'Gold', label: '黄金' },
  { res: 'Stone', label: '石料' },
];
const RES_SHORT_ZH: Readonly<Record<GatherRes, string>> = { Food: '食', Wood: '木', Gold: '金', Stone: '石' };
const NON_ELIGIBLE_TUNTIAN_CLASSES = new Set([16, 20, 25]); // 船、攻城、僧侣

function computeTuntianPrefillQty(steady: FormationImperialSteadySuccess | null, catalog: FormationCatalog): number {
  if (!steady || !steady.allocation?.ok) return 0;
  let sum = 0;
  for (const row of steady.allocation.rows) {
    if (row.lockedByTrainLimit) continue;
    const unit = catalog.core.unitById[row.unitId];
    if (!unit || unit.cls.some((c) => NON_ELIGIBLE_TUNTIAN_CLASSES.has(c))) continue;
    sum += row.qty;
  }
  return Math.max(0, Math.min(SUPPLY_TUNTIAN_MAX, sum));
}

function buildSupplyChips(civ: string, v: FormationSteadyQueryValues): string[] {
  const chips: string[] = [];
  if (v.relics > 0) chips.push(`圣物 ${v.relics} 件`);
  if (v.atheism) chips.push('无神论');
  if (civ === 'Bengalis' && v.mahayana === false) chips.push('大乘关');
  if (civ === 'Portuguese' && v.feitoria > 0) chips.push(`大商站 ${v.feitoria} 座`);
  if (civ === 'Georgians' && v.churchAura.length > 0) {
    chips.push(`教堂光环 ${LEDGER_RESOURCE_ORDER.filter((r) => v.churchAura.includes(r)).map((r) => RES_SHORT_ZH[r]).join('')}`);
  }
  if (civ === 'Gurjaras' && (v.millSheep > 0 || v.millCows > 0)) {
    const parts = [v.millSheep > 0 ? `${v.millSheep}羊` : '', v.millCows > 0 ? `${v.millCows}牛` : ''].filter(Boolean);
    chips.push(`磨坊 ${parts.join('+')}`);
  }
  if (civ === 'Wei' && v.tuntian) chips.push(v.tuntianSoldiers > 0 ? `屯田 ${v.tuntianSoldiers} 名` : '屯田开');
  if (civ === 'Burgundians' && v.vineyards) chips.push('葡萄园');
  if (civ === 'Vietnamese' && v.paperMoney) chips.push('纸币');
  return chips;
}

function BoundedIntStepper({
  label,
  testId,
  value,
  max,
  decAria,
  incAria,
  disabled,
  onCommit,
  onDraftErrorChange,
}: {
  readonly label: string;
  readonly testId: string;
  readonly value: number;
  readonly max: number;
  readonly decAria: string;
  readonly incAria: string;
  readonly disabled: boolean;
  readonly onCommit: (next: number) => void;
  readonly onDraftErrorChange: (key: string, hasError: boolean) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const shown = draft ?? String(value);
  const invalid = draft !== null && (!/^\d+$/.test(draft.trim()) || Number(draft.trim()) > max);
  const inputId = `${testId}-field`;
  const errId = `${testId}-err`;

  useEffect(() => () => onDraftErrorChange(testId, false), [onDraftErrorChange, testId]);

  const applyDraft = (raw: string) => {
    setDraft(raw);
    const trimmed = raw.trim();
    if (/^\d+$/.test(trimmed) && Number(trimmed) >= 0 && Number(trimmed) <= max) {
      const num = Number(trimmed);
      onDraftErrorChange(testId, false);
      setDraft(null);
      if (num !== value) onCommit(num);
    } else {
      onDraftErrorChange(testId, true);
    }
  };
  const restore = () => {
    setDraft(null);
    onDraftErrorChange(testId, false);
  };
  const step = (delta: number) => {
    const next = Math.max(0, Math.min(max, value + delta));
    restore();
    if (next !== value) onCommit(next);
  };

  return (
    <div className="fm-supply-stepper-wrap">
      <div className="fm-supply-stepper">
        <label htmlFor={inputId} className="fm-supply-stepper-label">{label}</label>
        <div className="fm-supply-stepper-ctrl">
          <button type="button" className="fm-stepper-btn" aria-label={decAria} disabled={disabled || value <= 0} onClick={() => step(-1)}>
            <Icon name="minus" />
          </button>
          <input
            id={inputId}
            type="text"
            inputMode="numeric"
            maxLength={3}
            data-testid={testId}
            aria-invalid={invalid || undefined}
            aria-describedby={invalid ? errId : undefined}
            value={shown}
            disabled={disabled}
            onChange={(e) => applyDraft(e.target.value)}
          />
          <button type="button" className="fm-stepper-btn" aria-label={incAria} disabled={disabled || value >= max} onClick={() => step(1)}>
            <Icon name="plus" />
          </button>
        </div>
      </div>
      {invalid && (
        <div id={errId} className="fm-supply-field-err" role="alert">
          <span>{label}须为 0–{max} 的整数。</span>
          <button type="button" className="fm-inline-btn" onClick={restore}>恢复有效值</button>
        </div>
      )}
    </div>
  );
}

export function FormationSteadySupplyPanel({
  civ,
  values,
  batch,
  catalog,
  steady,
  open,
  disabled,
  toolsDisabled = disabled,
  relic,
  relicBlocked,
  hasBackfillRelicSource,
  productionHref,
  onToggleOpen,
  onUpdateSteady,
  onSupplyDraftErrorChange,
  onOpenSteadyDetails,
  onNavigateTool,
}: {
  readonly civ: string;
  readonly values: FormationSteadyQueryValues;
  readonly batch: FormationBatchProjection | null;
  readonly catalog: FormationCatalog;
  readonly steady: FormationImperialSteadySuccess | null;
  readonly open: boolean;
  readonly disabled: boolean;
  readonly toolsDisabled?: boolean;
  readonly relic: RelicIncomeLoadState;
  readonly relicBlocked: boolean;
  readonly hasBackfillRelicSource: boolean;
  readonly productionHref?: string;
  readonly onToggleOpen: () => void;
  readonly onUpdateSteady: (patch: FormationSteadyControlPatch) => void;
  readonly onSupplyDraftErrorChange: (hasError: boolean) => void;
  readonly onOpenSteadyDetails: () => void;
  readonly onNavigateTool: (href: string, domId: string) => void;
}) {
  const draftErrorsRef = useRef<Record<string, boolean>>({});
  useEffect(() => {
    draftErrorsRef.current = {};
    return () => onSupplyDraftErrorChange(false);
  }, [civ, onSupplyDraftErrorChange]);
  const handleFieldError = useCallback((key: string, hasError: boolean) => {
    if (Boolean(draftErrorsRef.current[key]) === hasError) return;
    draftErrorsRef.current = { ...draftErrorsRef.current, [key]: hasError };
    onSupplyDraftErrorChange(Object.values(draftErrorsRef.current).some(Boolean));
  }, [onSupplyDraftErrorChange]);

  const reseedKind = steady?.farmReseed.kind;
  const reseedDisabledByCiv = civ === 'Khitans' || civ === 'Mayans' || reseedKind === 'unmodeled-khitans' || reseedKind === 'unmodeled-pending';
  const reseedHint = civ === 'Khitans' || reseedKind === 'unmodeled-khitans'
    ? '牧场取代农田，暂不估算农田补种木耗。'
    : civ === 'Mayans' || reseedKind === 'unmodeled-pending'
      ? '持久农田实收待核，暂不估算补种木耗。'
      : steady?.farmReseedClosed && reseedKind === 'zero-food'
        ? '无需农田供粮，补种为 0。'
        : steady?.farmReseedClosed && reseedKind === 'ok'
          ? `其中含补种伐木工 ${fmtInt(steady.reseedVillagersApplied)} 名，已计入总人数。${steady.farmReseed.polishNote ? '未计入大庄园即时收获。' : ''}`
          : steady && reseedKind === 'unavailable'
            ? '暂无法估算补种木耗。'
            : null;

  const chips = buildSupplyChips(civ, values);
  const nonDefault = hasNonDefaultSteadySupply(civ, values);
  const prefillQty = civ === 'Wei' ? computeTuntianPrefillQty(steady, catalog) : 0;
  const showAth = values.relics > 0 || values.atheism;
  const toggleChurchRes = (res: GatherRes) => {
    const next = values.churchAura.includes(res)
      ? values.churchAura.filter((r) => r !== res)
      : LEDGER_RESOURCE_ORDER.filter((r) => values.churchAura.includes(r) || r === res);
    onUpdateSteady({ churchAura: next });
  };
  const effectiveHref = productionHref ?? batch?.production.href;

  return (
    <div className="fm-supply-block">
      <div className={`fm-reseed-row${reseedDisabledByCiv ? ' is-disabled' : ''}`}>
        <button
          type="button"
          role="switch"
          aria-checked={values.closeFarmReseed}
          className="fm-reseed-switch"
          data-testid="fm-steady-reseed-toggle"
          disabled={disabled || reseedDisabledByCiv || relicBlocked}
          onClick={() => onUpdateSteady({ closeFarmReseed: !values.closeFarmReseed })}
        >
          <span className="fm-reseed-copy">
            <strong>计入农田补种木耗闭环</strong>
            {reseedHint && <span className="fm-reseed-hint">{reseedHint}</span>}
          </span>
          <span className={`fm-switch-track${values.closeFarmReseed ? ' is-on' : ''}`} aria-hidden="true">
            <span className="fm-switch-thumb" />
          </span>
        </button>
        {steady?.farmReseedClosed && reseedKind === 'ok' && (
          <button
            type="button"
            className="fm-inline-btn fm-reseed-detail-link"
            data-testid="fm-steady-reseed-details-link"
            onClick={onOpenSteadyDetails}
          >
            查看明细
          </button>
        )}
      </div>

      <section className="fm-supply-panel" data-testid="fm-steady-supply-panel" aria-label="供给与文明加成">
        <button
          type="button"
          className="fm-supply-toggle"
          data-testid="fm-steady-supply-toggle"
          aria-expanded={open}
          onClick={onToggleOpen}
        >
          <span className="fm-supply-toggle-main">
            <strong>供给与文明加成</strong>
            {!open && nonDefault && chips.length > 0 && (
              <span className="fm-supply-summary-chips">
                {chips.map((chip) => <span key={chip} className="fm-supply-chip nw">{chip}</span>)}
              </span>
            )}
          </span>
          <Icon name="chevron-down" className={`ic fm-supply-chevron${open ? ' is-open' : ''}`} />
        </button>

        {open && (
          <div className="fm-supply-body">
            <div className="fm-supply-grid">
              <div className="fm-supply-group">
                <span className="fm-supply-label">圣物</span>
                <div className="fm-supply-relic-row">
                  <div className="fm-segmented fm-supply-relic-seg" role="group" aria-label="圣物数量">
                    {RELIC_QUICK.map((n) => (
                      <button
                        key={n}
                        type="button"
                        data-testid={`fm-steady-relics-${n}`}
                        aria-pressed={values.relics === n}
                        disabled={disabled}
                        onClick={() => onUpdateSteady({ relics: n })}
                      >
                        <span className="num nw">{n}</span>
                      </button>
                    ))}
                  </div>
                  {values.relics > 3 && (
                    <span className="fm-supply-chip is-extra nw" data-testid="fm-steady-relics-extra">
                      {hasBackfillRelicSource ? `${values.relics} 件（来自持续生产）` : `${values.relics} 件`}
                    </span>
                  )}
                </div>
                {relic.loading && (
                  <p className="fm-supply-status" aria-busy="true">正在加载圣物收益…</p>
                )}
                {relic.error && (
                  <div className="fm-supply-status is-error" role="alert">
                    <span>圣物收益加载失败。{values.relics > 0 ? '暂不计算余军和变阵。' : '当前 0 件圣物仍可独立计算。'}</span>
                    <div className="fm-supply-status-actions">
                      <button type="button" className="fm-inline-btn" onClick={relic.retry}>重试</button>
                      {values.relics > 0 && (
                        <button type="button" className="fm-inline-btn" onClick={() => onUpdateSteady({ relics: 0 })}>改用 0 件圣物</button>
                      )}
                    </div>
                  </div>
                )}
                {showAth && (
                  <label className="fm-steady-check fm-supply-check">
                    <input
                      type="checkbox"
                      data-testid="fm-steady-ath"
                      checked={values.atheism}
                      disabled={disabled}
                      onChange={(e) => onUpdateSteady({ atheism: e.target.checked })}
                    />
                    <span>无神论{values.relics === 0 ? '（当前没有圣物收益。）' : ''}</span>
                  </label>
                )}
              </div>

              {civ === 'Bengalis' && (
                <div className="fm-supply-group">
                  <span className="fm-supply-label">孟加拉</span>
                  <label className="fm-steady-check fm-supply-check">
                    <input
                      type="checkbox"
                      data-testid="fm-steady-maha"
                      checked={values.mahayana !== false}
                      disabled={disabled}
                      onChange={(e) => onUpdateSteady({ mahayana: e.target.checked })}
                    />
                    <span>大乘佛教 · 每名村民占 0.9 人口。</span>
                  </label>
                </div>
              )}

              {civ === 'Georgians' && (
                <div className="fm-supply-group">
                  <span className="fm-supply-label">强化教堂光环</span>
                  <div className="fm-supply-pills">
                    {CHURCH_OPTIONS.map((opt) => {
                      const pressed = values.churchAura.includes(opt.res);
                      return (
                        <button
                          key={opt.res}
                          type="button"
                          className={`fm-supply-pill${pressed ? ' is-pressed' : ''}`}
                          data-testid={`fm-steady-fc-${opt.res.toLowerCase()}`}
                          aria-pressed={pressed}
                          disabled={disabled}
                          onClick={() => toggleChurchRes(opt.res)}
                        >
                          {pressed && <Icon name="check" />}
                          <span>{opt.label}</span>
                        </button>
                      );
                    })}
                    <button type="button" className="fm-inline-btn" disabled={disabled} onClick={() => onUpdateSteady({ churchAura: [...LEDGER_RESOURCE_ORDER] })}>全选</button>
                    <button type="button" className="fm-inline-btn" disabled={disabled} onClick={() => onUpdateSteady({ churchAura: [] })}>清空</button>
                  </div>
                </div>
              )}

              {civ === 'Burgundians' && (
                <div className="fm-supply-group">
                  <span className="fm-supply-label">勃艮第</span>
                  <label className="fm-steady-check fm-supply-check">
                    <input
                      type="checkbox"
                      data-testid="fm-steady-vin"
                      checked={values.vineyards}
                      disabled={disabled}
                      onChange={(e) => onUpdateSteady({ vineyards: e.target.checked })}
                    />
                    <span>葡萄园</span>
                  </label>
                </div>
              )}

              {civ === 'Vietnamese' && (
                <div className="fm-supply-group">
                  <span className="fm-supply-label">越南</span>
                  <label className="fm-steady-check fm-supply-check">
                    <input
                      type="checkbox"
                      data-testid="fm-steady-pm"
                      checked={values.paperMoney}
                      disabled={disabled}
                      onChange={(e) => onUpdateSteady({ paperMoney: e.target.checked })}
                    />
                    <span>纸币</span>
                  </label>
                </div>
              )}

              {civ === 'Portuguese' && (
                <div className="fm-supply-group">
                  <span className="fm-supply-label">大商站（每座占 20 人口，已占 <span className="num nw">{values.feitoria * 20} 人口</span>。）</span>
                  <div className="fm-segmented fm-supply-quick-5" role="group" aria-label="大商站快捷座数">
                    {FEITORIA_QUICK.map((n) => (
                      <button
                        key={n}
                        type="button"
                        aria-pressed={values.feitoria === n}
                        disabled={disabled}
                        onClick={() => onUpdateSteady({ feitoria: n })}
                      >
                        <span className="num nw">{n}</span>
                      </button>
                    ))}
                  </div>
                  <BoundedIntStepper
                    label="大商站座数"
                    testId="fm-steady-feit-input"
                    value={values.feitoria}
                    max={SUPPLY_FEITORIA_MAX}
                    decAria="减少大商站"
                    incAria="增加大商站"
                    disabled={disabled}
                    onCommit={(next) => onUpdateSteady({ feitoria: next })}
                    onDraftErrorChange={handleFieldError}
                  />
                </div>
              )}

              {civ === 'Wei' && (
                <div className="fm-supply-group">
                  <span className="fm-supply-label">魏 · 屯田</span>
                  <label className="fm-steady-check fm-supply-check">
                    <input
                      type="checkbox"
                      data-testid="fm-steady-tuntian"
                      checked={values.tuntian}
                      disabled={disabled}
                      onChange={(e) => onUpdateSteady({ tuntian: e.target.checked })}
                    />
                    <span>屯田</span>
                  </label>
                  <BoundedIntStepper
                    label="合资格陆军存量"
                    testId="fm-steady-tunt-input"
                    value={values.tuntianSoldiers}
                    max={SUPPLY_TUNTIAN_MAX}
                    decAria="减少合资格陆军存量"
                    incAria="增加合资格陆军存量"
                    disabled={disabled || !values.tuntian}
                    onCommit={(next) => onUpdateSteady({ tuntianSoldiers: next })}
                    onDraftErrorChange={handleFieldError}
                  />
                  <div className="fm-supply-tunt-meta">
                    <span>0–200 名，按填写值计算。</span>
                    <button
                      type="button"
                      className="fm-inline-btn"
                      data-testid="fm-steady-tunt-prefill"
                      disabled={disabled || !values.tuntian || prefillQty <= 0 || relicBlocked}
                      onClick={() => onUpdateSteady({ tuntianSoldiers: prefillQty })}
                    >
                      填入当前兵数
                    </button>
                  </div>
                </div>
              )}

              {civ === 'Gurjaras' && (
                <div className="fm-supply-group">
                  <span className="fm-supply-label">磨坊驻扎（各可填 0–30 头。）</span>
                  <div className="fm-supply-dual-stepper">
                    <BoundedIntStepper
                      label="绵羊"
                      testId="fm-steady-msheep-input"
                      value={values.millSheep}
                      max={SUPPLY_LIVESTOCK_MAX}
                      decAria="减少绵羊"
                      incAria="增加绵羊"
                      disabled={disabled}
                      onCommit={(next) => onUpdateSteady({ millSheep: next })}
                      onDraftErrorChange={handleFieldError}
                    />
                    <BoundedIntStepper
                      label="牛"
                      testId="fm-steady-mcow-input"
                      value={values.millCows}
                      max={SUPPLY_LIVESTOCK_MAX}
                      decAria="减少牛"
                      incAria="增加牛"
                      disabled={disabled}
                      onCommit={(next) => onUpdateSteady({ millCows: next })}
                      onDraftErrorChange={handleFieldError}
                    />
                  </div>
                </div>
              )}
            </div>

            <div className="fm-supply-footer">
              {effectiveHref && !toolsDisabled && !relicBlocked ? (
                <Link
                  className="fm-inline-btn"
                  data-testid="fm-steady-supply-production"
                  to={effectiveHref}
                  onClick={(e) => {
                    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                    e.preventDefault();
                    onNavigateTool(effectiveHref, 'fm-steady-supply-production');
                  }}
                >
                  去持续生产精调
                </Link>
              ) : (
                <button type="button" className="fm-inline-btn" data-testid="fm-steady-supply-production" disabled>
                  去持续生产精调
                </button>
              )}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
