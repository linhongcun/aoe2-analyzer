/**
 * 阵容推荐 · 帝王时代前线拍建筑外算（另计）折叠卡（issue 2636）。
 * 纯开环外算：绝不扣主稳态余军、绝不改补齐时长、绝不挤占 200/210 人口上限。
 */
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import type { CivFormationRoute, FormationCatalog } from '../../../domain/civFormations';
import { constructionLink, constructionShapeUnlockChain } from '../../../domain/construction';
import { formatProductionNumber as num } from '../../../domain/formatTime';
import {
  availableFrontlineBuildings,
  deriveFormationFrontlinePresets,
  evaluateFrontlineBuildings,
  formatFrontlineCostSummary,
  frontlineBuildingUnitCost,
} from '../../../domain/frontlineBuildings';
import {
  DETINETS_BUILDING_ID_SET,
  FRONTLINE_MAX_ROWS,
  FRONTLINE_PERIOD_MAX,
  FRONTLINE_PERIOD_MIN,
  FRONTLINE_PERIOD_STEP,
  FRONTLINE_QUICK_PERIODS,
  defaultFrontlinePeriod,
  parseFrontlinePeriodText,
  type FrontlineBuildingRow,
} from '../../../domain/frontlineRoute';
import { PRODUCTION_RES } from '../../../domain/productionCatalog';
import { RES_ZH } from '../../../domain/ratings';
import { BuildingOptionPicker } from '../../../shared/ui/BuildingOptionPicker';
import { Icon } from '../../../shared/ui/Icon';
import type { GatherRes } from '../../../domain/realCost';

export interface FormationFrontlineCardProps {
  readonly civ: string;
  readonly route: CivFormationRoute;
  readonly catalog: FormationCatalog;
  readonly gatherRatesPerMin: Readonly<Record<GatherRes, number>>;
  readonly rows: readonly FrontlineBuildingRow[];
  readonly detinets: boolean;
  readonly frontlineError?: string;
  readonly prodHref?: string;
  readonly disabled?: boolean;
  readonly onChange: (rows: readonly FrontlineBuildingRow[], detinets: boolean) => void;
  readonly onNavigateTool: (href: string, domId: string) => void;
}

const clampPeriod = (v: number) =>
  Math.round(Math.min(FRONTLINE_PERIOD_MAX, Math.max(FRONTLINE_PERIOD_MIN, v)) * 100) / 100;

export function FormationFrontlineCard({
  civ,
  route,
  catalog,
  gatherRatesPerMin,
  rows,
  detinets,
  frontlineError,
  prodHref,
  disabled = false,
  onChange,
  onNavigateTool,
}: FormationFrontlineCardProps) {
  const [open, setOpen] = useState(() => rows.length > 0 || Boolean(frontlineError));
  const [confirmPreset, setConfirmPreset] = useState(false);
  const [periodDrafts, setPeriodDrafts] = useState<Record<number, string>>({});

  const isExpanded = open || rows.length > 0 || Boolean(frontlineError);
  const options = useMemo(() => availableFrontlineBuildings(catalog, civ, 4), [catalog, civ]);
  const presets = useMemo(() => deriveFormationFrontlinePresets(catalog, civ, 4, route), [catalog, civ, route]);
  const evaluation = useMemo(
    () => evaluateFrontlineBuildings(catalog, { civ, age: 4, frontline: rows, frontlineDetinets: detinets }, gatherRatesPerMin),
    [catalog, civ, detinets, gatherRatesPerMin, rows],
  );
  const spentRes = PRODUCTION_RES.filter((r) => evaluation.spendTotals[r] > 0);
  const badge = rows.length > 0 ? `${rows.length} 行另计` : '未启用';

  const commit = (nextRows: readonly FrontlineBuildingRow[], nextDet = detinets) => {
    const keepDet = nextDet && civ === 'Slavs' && nextRows.some((r) => DETINETS_BUILDING_ID_SET.has(r.buildingId));
    onChange(nextRows, keepDet);
  };

  const applyPreset = () => {
    if (!presets.length) return;
    if (rows.length > 0 && !confirmPreset) {
      setConfirmPreset(true);
      return;
    }
    setConfirmPreset(false);
    setPeriodDrafts({});
    setOpen(true);
    commit(presets, false);
  };

  return (
    <section className="fm-fl-card" data-testid="fm-frontline-card" aria-labelledby="fm-frontline-title">
      <button
        type="button"
        id="fm-frontline-title"
        className="fm-fl-toggle"
        aria-expanded={isExpanded}
        aria-controls="fm-frontline-body"
        onClick={() => setOpen((v) => !v)}
      >
        <span className="fm-fl-toggle-left">
          <Icon name="shield" />
          <strong>前线拍建筑外算（另计）</strong>
          <span className={`sc-chip num nw${rows.length > 0 ? ' is-extra' : ''}`} data-testid="fm-frontline-badge">{badge}</span>
          <span className="sc-chip">不占主稳态</span>
        </span>
        <Icon name={isExpanded ? 'chevron-up' : 'chevron-down'} />
      </button>

      {isExpanded && (
        <div id="fm-frontline-body" className="fm-fl-body">
          <div className="fm-fl-actions">
            {presets.length > 0 && (
              <button type="button" className="sc-inline-btn" data-testid="fm-frontline-preset-btn" disabled={disabled} onClick={applyPreset}>
                一键按本路线推荐防御建筑预设
              </button>
            )}
            <button
              type="button"
              className="sc-inline-btn"
              data-testid="fm-frontline-add-btn"
              disabled={disabled || options.length === 0 || rows.length >= FRONTLINE_MAX_ROWS}
              onClick={() => {
                const first = options[0];
                if (!first) return;
                commit([...rows, { buildingId: first.id, periodMin: defaultFrontlinePeriod(first.id) }]);
              }}
            >
              <Icon name="plus" /><span>{rows.length >= FRONTLINE_MAX_ROWS ? '已达 3 行上限' : '添加建筑'}</span>
            </button>
            {rows.length > 0 && (
              <button type="button" className="sc-inline-btn" data-testid="fm-frontline-clear-btn" disabled={disabled} onClick={() => { setPeriodDrafts({}); setConfirmPreset(false); commit([], false); }}>
                清空前线建筑
              </button>
            )}
          </div>

          {confirmPreset && (
            <div className="fm-fl-confirm" role="status" data-testid="fm-frontline-confirm-preset">
              <span>替换当前前线计划？</span>
              <button type="button" className="sc-inline-btn" data-testid="fm-frontline-confirm-replace" onClick={applyPreset}>替换</button>
              <button type="button" className="sc-inline-btn" onClick={() => setConfirmPreset(false)}>取消</button>
            </div>
          )}

          {frontlineError && <p className="sc-field-err" data-testid="fm-frontline-error">{frontlineError}</p>}

          {evaluation.detinetsEligible && (
            <label className="sc-check">
              <input type="checkbox" checked={detinets} data-testid="fm-frontline-detinets" onChange={(e) => commit(rows, e.target.checked)} />
              <span>计入罗斯堡垒（<span className="num nw">40%</span> 石改木）</span>
            </label>
          )}

          {rows.map((row, idx) => {
            const line = evaluation.lines[idx];
            const b = catalog.core.buildingById[row.buildingId];
            const draft = periodDrafts[idx] ?? String(row.periodMin);
            const constructHref = constructionLink(catalog, {
              buildingId: row.buildingId,
              civ,
              age: 4,
              hasTownCenter: true,
              techs: constructionShapeUnlockChain(catalog, row.buildingId),
            });
            return (
              <article key={`${idx}-${row.buildingId}`} className="fm-fl-row" data-testid={`fm-frontline-row-${idx}`}>
                <div className="fm-fl-row-head">
                  <div className="fl-picker-wrap">
                    <BuildingOptionPicker
                      id={`fm-fl-bldg-${idx}`}
                      value={String(row.buildingId)}
                      options={options}
                      fallbackBuilding={b}
                      civ={civ}
                      trees={catalog.trees}
                      label={`阵容前线建筑 ${idx + 1}`}
                      dialogTitle="防御建筑 · 单座造价"
                      searchable={false}
                      disabled={disabled}
                      triggerMeta={<span className="num nw">{formatFrontlineCostSummary(line?.unitCost ?? frontlineBuildingUnitCost(catalog, row.buildingId, civ, 4, evaluation.detinetsApplied))} · 每 {num(row.periodMin)} 分</span>}
                      optionMeta={(opt) => <span className="num nw">{formatFrontlineCostSummary(frontlineBuildingUnitCost(catalog, opt.id, civ, 4, evaluation.detinetsApplied))}</span>}
                      onChange={(bid) => commit(rows.map((r, i) => (i === idx ? { ...r, buildingId: Number(bid) } : r)))}
                    />
                  </div>
                  <div className="sc-stepper-ctrl">
                    <button type="button" className="sc-stepper-btn" aria-label="周期减 0.5" disabled={disabled || row.periodMin <= FRONTLINE_PERIOD_MIN} onClick={() => commit(rows.map((r, i) => (i === idx ? { ...r, periodMin: clampPeriod(r.periodMin - FRONTLINE_PERIOD_STEP) } : r)))}><Icon name="minus" /></button>
                    <input className="sc-stepper-input" type="text" inputMode="decimal" value={draft} aria-label={`前线建筑 ${idx + 1} 推进周期`} disabled={disabled} onChange={(e) => {
                      const val = e.target.value;
                      setPeriodDrafts((p) => ({ ...p, [idx]: val }));
                      const parsed = parseFrontlinePeriodText(val);
                      if (parsed !== null) commit(rows.map((r, i) => (i === idx ? { ...r, periodMin: parsed } : r)));
                    }} onBlur={() => setPeriodDrafts((p) => { const c = { ...p }; delete c[idx]; return c; })} />
                    <button type="button" className="sc-stepper-btn" aria-label="周期加 0.5" disabled={disabled || row.periodMin >= FRONTLINE_PERIOD_MAX} onClick={() => commit(rows.map((r, i) => (i === idx ? { ...r, periodMin: clampPeriod(r.periodMin + FRONTLINE_PERIOD_STEP) } : r)))}><Icon name="plus" /></button>
                    <button type="button" className="sc-inline-btn" data-testid={`fm-frontline-del-${idx}`} disabled={disabled} onClick={() => commit(rows.filter((_, i) => i !== idx))}>删除</button>
                  </div>
                </div>
                <div className="fl-quick-row">
                  {FRONTLINE_QUICK_PERIODS.map((qp) => (
                    <button key={qp} type="button" className={`sc-pill num nw${Math.abs(row.periodMin - qp) < 1e-9 ? ' is-pressed' : ''}`} disabled={disabled} onClick={() => commit(rows.map((r, i) => (i === idx ? { ...r, periodMin: qp } : r)))}>{num(qp)} 分钟</button>
                  ))}
                  <Link className="fl-construct-link" to={constructHref}><Icon name="external-link" /><span>核对多人施工</span></Link>
                </div>
              </article>
            );
          })}

          {rows.length > 0 && (
            <div className="fm-fl-summary" data-testid="fm-frontline-summary">
              <div className="fl-metric-grid">
                {spentRes.map((r) => (
                  <div key={r} className="fl-metric-item">
                    <span className="ds-muted-xs">{RES_ZH[r]}另计</span>
                    <span className="num nw">{num(evaluation.spendTotals[r])}/分</span>
                    <strong className="num nw">{evaluation.combinedRoundedByRes[r]} 人</strong>
                  </div>
                ))}
              </div>
              <p className="note">
                另计后勤：若从当前余军中预留这批后勤村民，约另占 <strong className="num nw">{num(evaluation.combinedRoundedTotal)} 人口</strong>（上方主稳态与补齐时长未扣减）。
              </p>
              {prodHref && (
                <button type="button" className="sc-inline-btn" id="fm-frontline-to-prod" data-testid="fm-frontline-to-prod" disabled={disabled} onClick={() => onNavigateTool(prodHref, 'fm-frontline-to-prod')}>
                  去持续生产精调
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
