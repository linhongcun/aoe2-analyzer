/** 帝王稳态农田补种闭环开关与 9 类共享供给轻适配（issue 2621）。 */
import { useCallback, useEffect, useRef, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { FormationBatchProjection, FormationCatalog } from '../../../domain/civFormations';
import type { FormationImperialSteadySuccess } from '../../../domain/formationImperialSteady';
import { hasNonDefaultSteadySupply, type FormationSteadyQueryValues } from '../../../domain/formationSteadyRoute';
import { LEDGER_RESOURCE_ORDER, SUPPLY_TUNTIAN_MAX } from '../../../domain/productionSupplyTypes';
import type { GatherRes } from '../../../domain/realCost';
import type { RelicIncomeLoadState } from '../../../shared/hooks/useRelicIncomeData';
import { Icon } from '../../../shared/ui/Icon';
import {
  SupplyChurchAuraControl,
  SupplyFeitoriaControl,
  SupplyGurjaraMillControl,
  SupplyMahayanaControl,
  SupplyRelicControl,
  SupplySimpleToggleControl,
  SupplyTuntianControl,
} from '../../../shared/ui/supply';
import { fmtInt } from '../logic/formationQueryParams';
import type { FormationSteadyControlPatch } from '../logic/useFormationsBatchControls';
import { rememberSteadyDetailsTrigger } from '../logic/useSteadyFeedback';

const RES_SHORT_ZH: Readonly<Record<GatherRes, string>> = { Food: '食', Wood: '木', Gold: '金', Stone: '石' };
const NON_ELIGIBLE_TUNTIAN_CLASSES = new Set([16, 20, 25]); // 船、攻城、僧侣

function fmtFoodPerFarm(value: number): string {
  return Number.isInteger(value) ? String(value) : String(Math.round(value * 100) / 100);
}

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

export function FormationSteadySupplyPanel({
  civ,
  values,
  batch,
  catalog,
  steady,
  open,
  disabled,
  toolsDisabled = disabled,
  hideSteadyResults = false,
  feitoriaAdjustNotice = null,
  relic,
  relicBlocked,
  frontlineBlocked = false,
  hasBackfillRelicSource,
  detailsOpen = false,
  detailsBodyId,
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
  readonly hideSteadyResults?: boolean;
  readonly feitoriaAdjustNotice?: string | null;
  readonly relic: RelicIncomeLoadState;
  readonly relicBlocked: boolean;
  readonly frontlineBlocked?: boolean;
  readonly hasBackfillRelicSource: boolean;
  readonly detailsOpen?: boolean;
  readonly detailsBodyId?: string;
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

  const reseed = steady?.farmReseed;
  const reseedKind = reseed?.kind;
  const isPastureCiv = civ === 'Khitans';
  const reseedDisabledByCiv =
    reseedKind === 'unmodeled-khitans' || reseedKind === 'unmodeled-pending';
  const mayanNote =
    reseed?.kind === 'ok' && reseed.mayanDatNote
      ? `按 .dat 资源持续 ×1.15（${fmtFoodPerFarm(reseed.foodPerFarm)} 粮/田）折算，客户端末次交粮取整未实测。`
      : '';
  const fmtWood2 = (v: number) => v.toFixed(2);
  const reseedHint: ReactNode =
    reseedKind === 'unmodeled-khitans'
      ? '缺少牧场储量数据，暂未估算补种木耗。'
      : reseedKind === 'unmodeled-pending'
        ? '持久农田实收待核，暂不估算补种木耗。'
        : hideSteadyResults
          ? null
          : steady?.farmReseedClosed && reseedKind === 'zero-food'
          ? '无需农田供粮，补种为 0。'
          : isPastureCiv && steady && reseed?.kind === 'ok' && reseed.isPasture
            ? steady.farmReseedClosed
              ? (
                <>
                  已计入 <span className="num nw">{fmtWood2(reseed.woodPerMin)} 木/分</span> · 含 <span className="num nw">{fmtInt(steady.reseedVillagersApplied)} 名</span>伐木工。按 <span className="num nw">DE 188329</span> 实数 <span className="num nw">{fmtInt(reseed.farmWoodCost)} 木</span> / <span className="num nw">{fmtInt(reseed.foodPerFarm)} 食</span>（畜牧季移 <span className="num nw">{fmtInt(reseed.pastureAnimals ?? 9)} 只</span>）计入补种木耗。产食村民人数暂以农田速率代理，双牧民实收待实测。
                </>
              )
              : (
                <>
                  补种另计 <span className="num nw">{fmtWood2(reseed.woodPerMin)} 木/分</span> · 另需 <span className="num nw">{fmtInt(reseed.villagers)} 名</span>伐木工。按 <span className="num nw">DE 188329</span> 实数 <span className="num nw">{fmtInt(reseed.farmWoodCost)} 木</span> / <span className="num nw">{fmtInt(reseed.foodPerFarm)} 食</span>（畜牧季移 <span className="num nw">{fmtInt(reseed.pastureAnimals ?? 9)} 只</span>）估算补种木耗，尚未计入。产食村民人数暂以农田速率代理，双牧民实收待实测。
                </>
              )
            : steady?.farmReseedClosed && reseed?.kind === 'ok'
              ? `其中含补种伐木工 ${fmtInt(steady.reseedVillagersApplied)} 名，已计入总人数。${reseed.polishNote ? '未计入大庄园即时收获。' : ''}${mayanNote}`
              : mayanNote || (steady && reseedKind === 'unavailable' ? '暂无法估算补种木耗。' : null);

  const chips = buildSupplyChips(civ, values);
  const nonDefault = hasNonDefaultSteadySupply(civ, values);
  const prefillQty = !hideSteadyResults && civ === 'Wei' ? computeTuntianPrefillQty(steady, catalog) : 0;
  const effectiveHref = toolsDisabled ? undefined : (productionHref ?? batch?.production.href);
  const feitoriaUnitPop =
    steady?.feitoriaUnitPopMilli === null
      ? null
      : steady?.feitoriaUnitPopMilli !== undefined
        ? steady.feitoriaUnitPopMilli / 1000
        : undefined;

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
            <strong>{isPastureCiv ? '计入牧场补种木耗闭环' : '计入农田补种木耗闭环'}</strong>
            {reseedHint && <span className="fm-reseed-hint">{reseedHint}</span>}
          </span>
          <span className={`fm-switch-track${values.closeFarmReseed ? ' is-on' : ''}`} aria-hidden="true">
            <span className="fm-switch-thumb" />
          </span>
        </button>
        {!hideSteadyResults && steady?.farmReseedClosed && reseedKind === 'ok' && (
          <button
            type="button"
            className="fm-inline-btn fm-reseed-detail-link"
            data-testid="fm-steady-reseed-details-link"
            aria-expanded={detailsOpen}
            aria-controls={detailsBodyId}
            onClick={(e) => {
              rememberSteadyDetailsTrigger(e.currentTarget);
              onOpenSteadyDetails();
            }}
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
              <SupplyRelicControl
                variant="compact"
                relics={values.relics}
                atheism={values.atheism}
                disabled={disabled}
                loading={relic.loading}
                error={relic.error ? 'error' : null}
                suppressRelicAlert={relicBlocked}
                fromProductionSource={hasBackfillRelicSource}
                onChangeRelics={(relics) => onUpdateSteady({ relics })}
                onChangeAtheism={(atheism) => onUpdateSteady({ atheism })}
                onRetryRelic={relic.retry}
              />

              {civ === 'Bengalis' && (
                <div className="fm-supply-group">
                  <span className="fm-supply-label">孟加拉</span>
                  <SupplyMahayanaControl
                    checked={values.mahayana !== false}
                    disabled={disabled}
                    onChange={(mahayana) => onUpdateSteady({ mahayana })}
                  />
                </div>
              )}

              {civ === 'Georgians' && (
                <SupplyChurchAuraControl
                  variant="compact"
                  aura={values.churchAura}
                  disabled={disabled}
                  onChangeAura={(churchAura) => onUpdateSteady({ churchAura })}
                />
              )}

              {civ === 'Burgundians' && (
                <SupplySimpleToggleControl
                  groupLabel="勃艮第"
                  checked={values.vineyards}
                  label="葡萄园"
                  testId="fm-steady-vin"
                  disabled={disabled}
                  onChange={(vineyards) => onUpdateSteady({ vineyards })}
                />
              )}

              {civ === 'Vietnamese' && (
                <SupplySimpleToggleControl
                  groupLabel="越南"
                  checked={values.paperMoney}
                  label="纸币"
                  testId="fm-steady-pm"
                  disabled={disabled}
                  onChange={(paperMoney) => onUpdateSteady({ paperMoney })}
                />
              )}

              {civ === 'Portuguese' && (
                <SupplyFeitoriaControl
                  variant="compact"
                  value={values.feitoria}
                  unitPop={feitoriaUnitPop}
                  adjustNotice={feitoriaAdjustNotice}
                  disabled={disabled}
                  onChange={(feitoria) => onUpdateSteady({ feitoria })}
                  onDraftErrorChange={handleFieldError}
                />
              )}

              {civ === 'Wei' && (
                <SupplyTuntianControl
                  variant="compact"
                  checked={values.tuntian}
                  soldiers={values.tuntianSoldiers}
                  disabled={disabled}
                  onToggle={(tuntian) => onUpdateSteady({ tuntian })}
                  onChangeSoldiers={(tuntianSoldiers) => onUpdateSteady({ tuntianSoldiers })}
                  onDraftErrorChange={handleFieldError}
                  extraAction={
                    <button
                      type="button"
                      className="fm-inline-btn"
                      data-testid="fm-steady-tunt-prefill"
                      disabled={disabled || !values.tuntian || prefillQty <= 0 || relicBlocked}
                      onClick={() => onUpdateSteady({ tuntianSoldiers: prefillQty })}
                    >
                      填入当前兵数
                    </button>
                  }
                />
              )}

              {civ === 'Gurjaras' && (
                <SupplyGurjaraMillControl
                  variant="compact"
                  sheep={values.millSheep}
                  cows={values.millCows}
                  disabled={disabled}
                  onChangeSheep={(millSheep) => onUpdateSteady({ millSheep })}
                  onChangeCows={(millCows) => onUpdateSteady({ millCows })}
                  onDraftErrorChange={handleFieldError}
                />
              )}
            </div>

            <div className="fm-supply-footer">
              {effectiveHref && !toolsDisabled && !relicBlocked && !frontlineBlocked ? (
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
                <button
                  type="button"
                  className="fm-inline-btn"
                  data-testid="fm-steady-supply-production"
                  disabled
                  title={frontlineBlocked ? '前线建筑存在错误，请先修正或删除后再前往精调' : undefined}
                >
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
