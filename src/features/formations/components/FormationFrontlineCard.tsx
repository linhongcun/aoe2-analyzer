/**
 * 阵容推荐 · 帝王时代前线拍建筑外算（另计）折叠卡（issue 2636）。
 * 纯开环外算：绝不扣主稳态余军、绝不改补齐时长、绝不挤占 200/210 人口上限。
 */
import { useEffect, useMemo, useState } from 'react';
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
  isValidFrontlinePeriod,
  parseFrontlinePeriodText,
  serializeFrontlineKey,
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
  readonly rawInvalidPeriods?: Readonly<Record<number, string>>;
  readonly prodHref?: string;
  readonly disabled?: boolean;
  readonly onErrorChange?: (hasError: boolean) => void;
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
  rawInvalidPeriods,
  prodHref,
  disabled = false,
  onErrorChange,
  onChange,
  onNavigateTool,
}: FormationFrontlineCardProps) {
  const initialShouldOpen = rows.length > 0 || Boolean(frontlineError);
  const [open, setOpen] = useState(initialShouldOpen);
  const [seenAutoExpand, setSeenAutoExpand] = useState(initialShouldOpen);
  const [confirmPreset, setConfirmPreset] = useState(false);
  const [periodDrafts, setPeriodDrafts] = useState<Record<number, string>>({});
  const [periodErrors, setPeriodErrors] = useState<Record<number, string>>({});
  const rowsKey = serializeFrontlineKey(rows, detinets);
  const [pendingCommitKey, setPendingCommitKey] = useState<string | null>(null);
  const [syncedRowsKey, setSyncedRowsKey] = useState(rowsKey);

  // 初次带行/报错或 0->1 添加时展开一次，之后完全尊重用户手动开合（issue 2636）
  const shouldAutoExpand = rows.length > 0 || Boolean(frontlineError);
  if (shouldAutoExpand && !seenAutoExpand) {
    setSeenAutoExpand(true);
    setOpen(true);
  } else if (!shouldAutoExpand && seenAutoExpand) {
    setSeenAutoExpand(false);
  }

  // 外部导航（前进/后退/重置/换路线）变更 rows 时同步输入框草稿与报错（issue 2636）
  if (syncedRowsKey !== rowsKey) {
    const isSelfCommit = pendingCommitKey !== null && pendingCommitKey === rowsKey;
    setSyncedRowsKey(rowsKey);
    setPendingCommitKey(null);
    if (!isSelfCommit) {
      setPeriodDrafts({});
      setPeriodErrors({});
    }
  }

  const isExpanded = open;
  const options = useMemo(() => availableFrontlineBuildings(catalog, civ, 4), [catalog, civ]);
  const presets = useMemo(() => deriveFormationFrontlinePresets(catalog, civ, 4, route), [catalog, civ, route]);
  const evaluation = useMemo(
    () => evaluateFrontlineBuildings(catalog, { civ, age: 4, frontline: rows, frontlineDetinets: detinets }, gatherRatesPerMin),
    [catalog, civ, detinets, gatherRatesPerMin, rows],
  );
  const spentRes = PRODUCTION_RES.filter((r) => evaluation.spendTotals[r] > 0);
  const hasAnyError = Boolean(
    frontlineError ||
    evaluation.errors.length > 0 ||
    Object.keys(periodErrors).length > 0 ||
    rows.some((r) => !isValidFrontlinePeriod(r.periodMin)),
  );
  useEffect(() => {
    onErrorChange?.(hasAnyError);
  }, [hasAnyError, onErrorChange]);
  useEffect(() => () => {
    onErrorChange?.(false);
  }, [onErrorChange]);
  const badge = hasAnyError ? '待修正' : rows.length > 0 ? `${rows.length} 行另计` : '未启用';

  const commit = (nextRows: readonly FrontlineBuildingRow[], nextDet = detinets) => {
    const keepDet = nextDet && civ === 'Slavs' && nextRows.some((r) => DETINETS_BUILDING_ID_SET.has(r.buildingId));
    setPendingCommitKey(serializeFrontlineKey(nextRows, keepDet));
    onChange(nextRows, keepDet);
  };

  const shiftRowState = (idx: number) => {
    setPeriodDrafts((prev) => {
      const copy: Record<number, string> = {};
      Object.entries(prev).forEach(([k, v]) => { const n = Number(k); if (n < idx) copy[n] = v; else if (n > idx) copy[n - 1] = v; });
      return copy;
    });
    setPeriodErrors((prev) => {
      const copy: Record<number, string> = {};
      Object.entries(prev).forEach(([k, v]) => { const n = Number(k); if (n < idx) copy[n] = v; else if (n > idx) copy[n - 1] = v; });
      return copy;
    });
  };

  const restorePeriod = (idx: number) => {
    const row = rows[idx];
    setPeriodDrafts((p) => { const c = { ...p }; delete c[idx]; return c; });
    setPeriodErrors((p) => { const c = { ...p }; delete c[idx]; return c; });
    if (row && !isValidFrontlinePeriod(row.periodMin)) {
      commit(rows.map((r, i) => (i === idx ? { ...r, periodMin: defaultFrontlinePeriod(r.buildingId) } : r)));
    }
  };

  const applyPreset = () => {
    if (!presets.length) return;
    if (rows.length > 0 && !confirmPreset) {
      setConfirmPreset(true);
      return;
    }
    setConfirmPreset(false);
    setPeriodDrafts({});
    setPeriodErrors({});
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
          <span className={`sc-chip num nw${hasAnyError ? ' is-error' : rows.length > 0 ? ' is-extra' : ''}`} data-testid="fm-frontline-badge">{badge}</span>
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
              <button type="button" className="sc-inline-btn" data-testid="fm-frontline-clear-btn" disabled={disabled} onClick={() => { setPeriodDrafts({}); setPeriodErrors({}); setConfirmPreset(false); commit([], false); }}>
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
            const periodValid = isValidFrontlinePeriod(row.periodMin) && !periodErrors[idx];
            const draft = periodDrafts[idx] ?? rawInvalidPeriods?.[idx] ?? (Number.isFinite(row.periodMin) ? String(row.periodMin) : '');
            const rowErr = periodErrors[idx] ?? (line && !line.valid ? line.error : undefined);
            const errId = `fm-frontline-err-${idx}`;
            const triggerMeta = line && !line.valid
              ? <span className="uop-status-bad nw">{line.error ?? '不可建造'}</span>
              : periodValid
                ? <span className="num nw">{formatFrontlineCostSummary(line?.unitCost ?? frontlineBuildingUnitCost(catalog, row.buildingId, civ, 4, evaluation.detinetsApplied))} · 每 {num(row.periodMin)} 分</span>
                : <span className="num nw">周期无效</span>;
            const constructHref = constructionLink(catalog, {
              buildingId: row.buildingId,
              civ,
              age: 4,
              hasTownCenter: true,
              techs: constructionShapeUnlockChain(catalog, row.buildingId),
            });
            return (
              <article key={`${idx}-${row.buildingId}`} className={`fm-fl-row${rowErr ? ' is-error' : ''}`} data-testid={`fm-frontline-row-${idx}`}>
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
                      invalid={Boolean(rowErr)}
                      describedBy={rowErr ? errId : undefined}
                      triggerMeta={triggerMeta}
                      optionMeta={(opt) => <span className="num nw">{formatFrontlineCostSummary(frontlineBuildingUnitCost(catalog, opt.id, civ, 4, evaluation.detinetsApplied))}</span>}
                      onChange={(bid) => commit(rows.map((r, i) => (i === idx ? { ...r, buildingId: Number(bid) } : r)))}
                    />
                  </div>
                  <div className="sc-stepper-ctrl">
                    <button type="button" className="sc-stepper-btn" aria-label="周期减 0.5" disabled={disabled || (periodValid && row.periodMin <= FRONTLINE_PERIOD_MIN)} onClick={() => {
                      const base = isValidFrontlinePeriod(row.periodMin) ? row.periodMin : defaultFrontlinePeriod(row.buildingId);
                      setPeriodDrafts((p) => { const c = { ...p }; delete c[idx]; return c; });
                      setPeriodErrors((p) => { const c = { ...p }; delete c[idx]; return c; });
                      commit(rows.map((r, i) => (i === idx ? { ...r, periodMin: clampPeriod(base - FRONTLINE_PERIOD_STEP) } : r)));
                    }}><Icon name="minus" /></button>
                    <input className="sc-stepper-input" data-testid={`fm-frontline-period-${idx}`} type="text" inputMode="decimal" value={draft} aria-label={`前线建筑 ${idx + 1} 推进周期`} aria-invalid={Boolean(rowErr) || undefined} aria-describedby={rowErr ? errId : undefined} disabled={disabled} onChange={(e) => {
                      const val = e.target.value;
                      setPeriodDrafts((p) => ({ ...p, [idx]: val }));
                      const parsed = parseFrontlinePeriodText(val);
                      if (parsed === null) {
                        setPeriodErrors((p) => ({ ...p, [idx]: '每座用时请填 0.25–15 分钟。' }));
                        return;
                      }
                      setPeriodErrors((p) => { const c = { ...p }; delete c[idx]; return c; });
                      commit(rows.map((r, i) => (i === idx ? { ...r, periodMin: parsed } : r)));
                    }} />
                    <button type="button" className="sc-stepper-btn" aria-label="周期加 0.5" disabled={disabled || (periodValid && row.periodMin >= FRONTLINE_PERIOD_MAX)} onClick={() => {
                      const base = isValidFrontlinePeriod(row.periodMin) ? row.periodMin : defaultFrontlinePeriod(row.buildingId);
                      setPeriodDrafts((p) => { const c = { ...p }; delete c[idx]; return c; });
                      setPeriodErrors((p) => { const c = { ...p }; delete c[idx]; return c; });
                      commit(rows.map((r, i) => (i === idx ? { ...r, periodMin: clampPeriod(base + FRONTLINE_PERIOD_STEP) } : r)));
                    }}><Icon name="plus" /></button>
                    <button type="button" className="sc-inline-btn" data-testid={`fm-frontline-del-${idx}`} disabled={disabled} onClick={() => { shiftRowState(idx); commit(rows.filter((_, i) => i !== idx)); }}>删除</button>
                  </div>
                </div>
                {rowErr && (
                  <p id={errId} className="sc-field-err" data-testid={`fm-frontline-error-${idx}`}>
                    <span>{rowErr}</span>
                    {(periodErrors[idx] || !isValidFrontlinePeriod(row.periodMin)) && (
                      <button type="button" className="sc-inline-btn" data-testid={`fm-frontline-restore-${idx}`} onClick={() => restorePeriod(idx)}>恢复上次有效值</button>
                    )}
                  </p>
                )}
                <div className="fl-quick-row">
                  {FRONTLINE_QUICK_PERIODS.map((qp) => (
                    <button key={qp} type="button" className={`sc-pill num nw${periodValid && Math.abs(row.periodMin - qp) < 1e-9 ? ' is-pressed' : ''}`} disabled={disabled} onClick={() => {
                      setPeriodDrafts((p) => { const c = { ...p }; delete c[idx]; return c; });
                      setPeriodErrors((p) => { const c = { ...p }; delete c[idx]; return c; });
                      commit(rows.map((r, i) => (i === idx ? { ...r, periodMin: qp } : r)));
                    }}>{num(qp)} 分钟</button>
                  ))}
                  {line?.valid && <Link className="fl-construct-link" to={constructHref}><Icon name="external-link" /><span>核对多人施工</span></Link>}
                </div>
              </article>
            );
          })}

          {rows.length > 0 && !hasAnyError && (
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
