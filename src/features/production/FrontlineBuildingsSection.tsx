/**
 * 持续生产 · 前线持续拍防御建筑四资源外算编辑区（0..3 行，issue 2636）。
 * 复用 shared/ui/BuildingOptionPicker（零原生 select）；支持斯拉夫罗斯堡垒 455 与完整施工直达链接。
 */
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { constructionLink, constructionShapeUnlockChain } from '../../domain/construction';
import { formatProductionNumber as num } from '../../domain/formatTime';
import {
  availableFrontlineBuildings,
  formatFrontlineCostSummary,
  frontlineBuildingUnitCost,
  type FrontlineBuildingsEvaluation,
} from '../../domain/frontlineBuildings';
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
} from '../../domain/frontlineRoute';
import { PRODUCTION_RES, type ProductionConfig, type ProductionContext } from '../../domain/productionCatalog';
import { RES_ZH } from '../../domain/ratings';
import { BuildingOptionPicker } from '../../shared/ui/BuildingOptionPicker';
import { Icon } from '../../shared/ui/Icon';

export interface FrontlineBuildingsSectionProps {
  readonly ctx: ProductionContext;
  readonly config: ProductionConfig;
  readonly evaluation: FrontlineBuildingsEvaluation;
  readonly rawInvalidFb?: string;
  readonly rawInvalidFb455?: string;
  readonly rawInvalidPeriods?: Readonly<Record<number, string>>;
  readonly navResetToken?: number;
  readonly onDraftErrorsChange?: (errors: Record<number, string>) => void;
  readonly onChange: (rows: readonly FrontlineBuildingRow[], detinets: boolean) => void;
}

const clampPeriod = (v: number) =>
  Math.round(Math.min(FRONTLINE_PERIOD_MAX, Math.max(FRONTLINE_PERIOD_MIN, v)) * 100) / 100;

export function FrontlineBuildingsSection({
  ctx,
  config,
  evaluation,
  rawInvalidFb,
  rawInvalidFb455,
  rawInvalidPeriods,
  navResetToken = 0,
  onDraftErrorsChange,
  onChange,
}: FrontlineBuildingsSectionProps) {
  const rows = config.frontline ?? [];
  const detinets = Boolean(config.frontlineDetinets);
  const rowsKey = serializeFrontlineKey(rows, detinets);
  const options = availableFrontlineBuildings(ctx, config.civ, config.age);
  const canAdd = options.length > 0 && rows.length < FRONTLINE_MAX_ROWS;
  const addBtnRef = useRef<HTMLButtonElement>(null);
  const [pendingCommitKey, setPendingCommitKey] = useState<string | null>(null);

  const [expanded, setExpanded] = useState<Record<number, boolean>>(() => {
    const init: Record<number, boolean> = {};
    if (rawInvalidPeriods) {
      for (const k of Object.keys(rawInvalidPeriods)) init[Number(k)] = true;
    }
    return init;
  });
  const [periodDrafts, setPeriodDrafts] = useState<Record<number, string>>({});
  const [periodErrors, setPeriodErrors] = useState<Record<number, string>>({});
  const [clearedNote, setClearedNote] = useState(false);
  const [synced, setSynced] = useState({ rowsKey, navResetToken });

  if (synced.navResetToken !== navResetToken) {
    setSynced({ rowsKey, navResetToken });
    setPendingCommitKey(null);
    setPeriodDrafts({});
    setPeriodErrors({});
    if (rawInvalidPeriods) {
      const nextExp: Record<number, boolean> = {};
      for (const k of Object.keys(rawInvalidPeriods)) nextExp[Number(k)] = true;
      setExpanded((prev) => ({ ...prev, ...nextExp }));
    }
  } else if (synced.rowsKey !== rowsKey) {
    const isSelfCommit = pendingCommitKey !== null && pendingCommitKey === rowsKey;
    setSynced({ rowsKey, navResetToken });
    setPendingCommitKey(null);
    if (!isSelfCommit) {
      setPeriodDrafts({});
      setPeriodErrors({});
      if (rawInvalidPeriods) {
        const nextExp: Record<number, boolean> = {};
        for (const k of Object.keys(rawInvalidPeriods)) nextExp[Number(k)] = true;
        setExpanded((prev) => ({ ...prev, ...nextExp }));
      }
    }
  }

  useEffect(() => {
    onDraftErrorsChange?.(periodErrors);
  }, [onDraftErrorsChange, periodErrors]);

  useEffect(() => () => {
    onDraftErrorsChange?.({});
  }, [onDraftErrorsChange]);

  const isRowOpen = (idx: number) => (rows.length === 1 ? true : Boolean(expanded[idx] || periodErrors[idx] || rawInvalidPeriods?.[idx] !== undefined));

  const commitRows = (nextRows: readonly FrontlineBuildingRow[], nextDetinets = detinets) => {
    const keepDet = nextDetinets && config.civ === 'Slavs' && config.age >= 3 && nextRows.some((r) => DETINETS_BUILDING_ID_SET.has(r.buildingId));
    setPendingCommitKey(serializeFrontlineKey(nextRows, keepDet));
    onChange(nextRows, keepDet);
  };

  const handleAdd = () => {
    if (!canAdd) return;
    const first = options[0]!;
    const nextRows = [...rows, { buildingId: first.id, periodMin: defaultFrontlinePeriod(first.id) }];
    const nextIdx = nextRows.length - 1;
    setClearedNote(false);
    setExpanded((prev) => ({ ...prev, [nextIdx]: true }));
    commitRows(nextRows, detinets);
    requestAnimationFrame(() => document.getElementById(`frontline-bldg-${nextIdx}`)?.focus());
  };

  const handleDelete = (idx: number) => {
    const nextRows = rows.filter((_, i) => i !== idx);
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
    if (nextRows.length === 0) setClearedNote(true);
    commitRows(nextRows);
    requestAnimationFrame(() => {
      if (nextRows.length === 0) addBtnRef.current?.focus();
      else document.getElementById(`frontline-bldg-${Math.min(idx, nextRows.length - 1)}`)?.focus();
    });
  };

  const handleClear = () => {
    setPeriodDrafts({});
    setPeriodErrors({});
    setExpanded({});
    setClearedNote(true);
    setPendingCommitKey(serializeFrontlineKey([], false));
    onChange([], false);
    requestAnimationFrame(() => addBtnRef.current?.focus());
  };

  const handlePeriodStep = (idx: number, delta: number) => {
    const row = rows[idx];
    if (!row) return;
    const base = isValidFrontlinePeriod(row.periodMin) ? row.periodMin : defaultFrontlinePeriod(row.buildingId);
    const nextPeriod = clampPeriod(base + delta);
    setPeriodDrafts((prev) => { const c = { ...prev }; delete c[idx]; return c; });
    setPeriodErrors((prev) => { const c = { ...prev }; delete c[idx]; return c; });
    commitRows(rows.map((r, i) => (i === idx ? { ...r, periodMin: nextPeriod } : r)));
  };

  const handlePeriodInput = (idx: number, raw: string) => {
    setExpanded((prev) => (prev[idx] ? prev : { ...prev, [idx]: true }));
    setPeriodDrafts((prev) => ({ ...prev, [idx]: raw }));
    const parsed = parseFrontlinePeriodText(raw);
    if (parsed === null) {
      setPeriodErrors((prev) => ({ ...prev, [idx]: '每座用时请填 0.25–15 分钟。' }));
      return;
    }
    setPeriodErrors((prev) => { const c = { ...prev }; delete c[idx]; return c; });
    commitRows(rows.map((r, i) => (i === idx ? { ...r, periodMin: parsed } : r)));
  };

  const restorePeriod = (idx: number) => {
    const row = rows[idx];
    setPeriodDrafts((prev) => { const c = { ...prev }; delete c[idx]; return c; });
    setPeriodErrors((prev) => { const c = { ...prev }; delete c[idx]; return c; });
    if (row && !isValidFrontlinePeriod(row.periodMin)) {
      commitRows(rows.map((r, i) => (i === idx ? { ...r, periodMin: defaultFrontlinePeriod(r.buildingId) } : r)));
    }
  };

  return (
    <section className="production-frontline ds-surface" aria-labelledby="frontline-title" data-testid="frontline-section">
      <div className="fl-head">
        <div>
          <h2 id="frontline-title" className="fl-title"><Icon name="shield" /><span>前线拍建筑</span></h2>
          <p className="note">最多 <span className="num nw">3</span> 行。建筑材料并入右侧总账合并取整，不含施工跑图与停采损失。</p>
        </div>
        <div className="fl-head-actions">
          <button
            ref={addBtnRef}
            type="button"
            className="btn"
            id="frontline-add-btn"
            data-testid="frontline-add-btn"
            disabled={!canAdd}
            onClick={handleAdd}
          >
            <Icon name="plus" /><span>{rows.length >= FRONTLINE_MAX_ROWS ? '已达 3 行上限' : '添加建筑'}</span>
          </button>
          {rows.length > 0 && (
            <button type="button" className="btn" data-testid="frontline-clear-btn" onClick={handleClear}>
              清空前线建筑
            </button>
          )}
        </div>
      </div>

      {options.length === 0 && (
        <p className="note fl-empty-note" data-testid="frontline-no-options">当前文明与时代没有可用防御建筑，请切换时代。</p>
      )}
      {clearedNote && rows.length === 0 && (
        <p className="note fl-status" role="status" data-testid="frontline-cleared-note">已清空前线建筑，已恢复原产线。</p>
      )}
      {(rawInvalidFb !== undefined || rawInvalidFb455 !== undefined) && (
        <p className="sc-field-err" data-testid="frontline-url-error">
          {rawInvalidFb !== undefined ? '每座用时请填 0.25–15 分钟。' : '链接中的罗斯堡垒参数格式无效。'}
        </p>
      )}

      {evaluation.detinetsEligible && (
        <label className="sc-check fl-detinets-check" data-testid="frontline-detinets-wrap">
          <input
            type="checkbox"
            checked={detinets}
            data-testid="frontline-detinets-checkbox"
            onChange={(e) => commitRows(rows, e.target.checked)}
          />
          <span>计入罗斯堡垒（<span className="num nw">40%</span> 石改木）</span>
        </label>
      )}

      {rows.length > 0 && (
        <div className="fl-list">
          {rows.map((row, idx) => {
            const line = evaluation.lines[idx];
            const b = ctx.core.buildingById[row.buildingId];
            const open = isRowOpen(idx);
            const draftVal = periodDrafts[idx] ?? rawInvalidPeriods?.[idx] ?? (Number.isFinite(row.periodMin) ? String(row.periodMin) : '');
            const err = periodErrors[idx] ?? (line && !line.valid ? line.error : undefined);
            const errId = `frontline-err-${idx}`;
            const unitCost = line?.valid ? line.unitCost : frontlineBuildingUnitCost(ctx, row.buildingId, config.civ, config.age, evaluation.detinetsApplied);
            const costText = formatFrontlineCostSummary(unitCost);
            const periodValid = isValidFrontlinePeriod(row.periodMin) && !periodErrors[idx];
            const triggerMeta = line && !line.valid
              ? <span className="uop-status-bad nw">{line.error ?? '不可建造'}</span>
              : periodValid
                ? <span className="num nw">{costText} · 每 {num(row.periodMin)} 分钟 1 座</span>
                : <span className="num nw">{costText} · 周期无效</span>;
            const constructHref = constructionLink(ctx, {
              buildingId: row.buildingId,
              civ: config.civ,
              age: config.age,
              hasTownCenter: true,
              techs: constructionShapeUnlockChain(ctx, row.buildingId),
            });
            const spentRes = line ? PRODUCTION_RES.filter((r) => line.spendPerMin[r] > 0) : [];

            return (
              <article key={`${idx}-${row.buildingId}`} className={`fl-row${err ? ' is-error' : ''}`} data-testid={`frontline-row-${idx}`}>
                <div className="fl-row-head">
                  <div className="fl-picker-wrap">
                    <BuildingOptionPicker
                      id={`frontline-bldg-${idx}`}
                      value={String(row.buildingId)}
                      options={options}
                      fallbackBuilding={b}
                      civ={config.civ}
                      trees={ctx.trees}
                      label={`前线建筑 ${idx + 1}`}
                      dialogTitle="防御建筑 · 单座造价"
                      searchable={false}
                      invalid={Boolean(line && !line.valid)}
                      describedBy={err ? errId : undefined}
                      triggerMeta={triggerMeta}
                      optionMeta={(opt) => (
                        <span className="num nw">
                          {formatFrontlineCostSummary(frontlineBuildingUnitCost(ctx, opt.id, config.civ, config.age, evaluation.detinetsApplied))}
                        </span>
                      )}
                      onChange={(bid) => {
                        const nextBid = Number(bid);
                        commitRows(rows.map((r, i) => (i === idx ? { ...r, buildingId: nextBid } : r)));
                      }}
                    />
                  </div>
                  <div className="fl-row-actions">
                    {rows.length > 1 && (
                      <button
                        type="button"
                        className="btn fl-mini-btn"
                        aria-expanded={open}
                        onClick={() => setExpanded((prev) => ({ ...prev, [idx]: !open }))}
                      >
                        {open ? '收起' : '编辑'}
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn fl-mini-btn"
                      data-testid={`frontline-del-${idx}`}
                      onClick={() => handleDelete(idx)}
                    >
                      删除
                    </button>
                  </div>
                </div>

                {row.buildingId === 236 && (
                  <p className="note fl-hint">需化学和炮塔科技。单座不耗木材。</p>
                )}

                {open && (
                  <div className="fl-row-body">
                    <div className="fl-period-row">
                      <label htmlFor={`frontline-period-${idx}`} className="sc-stepper-label">推进周期（分钟 / 座）</label>
                      <div className="sc-stepper-ctrl">
                        <button
                          type="button"
                          className="sc-stepper-btn"
                          aria-label={`前线建筑 ${idx + 1} 周期减 0.5 分钟`}
                          disabled={row.periodMin <= FRONTLINE_PERIOD_MIN}
                          onClick={() => handlePeriodStep(idx, -FRONTLINE_PERIOD_STEP)}
                        >
                          <Icon name="minus" />
                        </button>
                        <input
                          id={`frontline-period-${idx}`}
                          data-testid={`frontline-period-${idx}`}
                          className="sc-stepper-input"
                          type="text"
                          inputMode="decimal"
                          value={draftVal}
                          aria-invalid={Boolean(err) || undefined}
                          aria-describedby={err ? errId : undefined}
                          onFocus={() => setExpanded((prev) => (prev[idx] ? prev : { ...prev, [idx]: true }))}
                          onChange={(e) => handlePeriodInput(idx, e.target.value)}
                        />
                        <button
                          type="button"
                          className="sc-stepper-btn"
                          aria-label={`前线建筑 ${idx + 1} 周期加 0.5 分钟`}
                          disabled={row.periodMin >= FRONTLINE_PERIOD_MAX}
                          onClick={() => handlePeriodStep(idx, FRONTLINE_PERIOD_STEP)}
                        >
                          <Icon name="plus" />
                        </button>
                      </div>
                    </div>
                    <div className="fl-quick-row">
                      {FRONTLINE_QUICK_PERIODS.map((qp) => (
                        <button
                          key={qp}
                          type="button"
                          className={`sc-pill num nw${Math.abs(row.periodMin - qp) < 1e-9 && !periodErrors[idx] ? ' is-pressed' : ''}`}
                          onClick={() => {
                            restorePeriod(idx);
                            commitRows(rows.map((r, i) => (i === idx ? { ...r, periodMin: qp } : r)));
                          }}
                        >
                          {num(qp)} 分钟
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {err && (
                  <p id={errId} className="sc-field-err" data-testid={`frontline-error-${idx}`}>
                    <span>{err}</span>
                    {(periodErrors[idx] || !isValidFrontlinePeriod(row.periodMin)) && (
                      <button type="button" className="sc-inline-btn" data-testid={`frontline-restore-${idx}`} onClick={() => restorePeriod(idx)}>恢复上次有效值</button>
                    )}
                  </p>
                )}

                {line?.valid && !periodErrors[idx] && (
                  <div className="fl-metrics">
                    <span className="note">每 <span className="num nw">{num(row.periodMin)} 分钟</span> 新建 <span className="num nw">1 座</span></span>
                    <div className="fl-metric-grid">
                      {spentRes.map((r) => (
                        <div key={r} className="fl-metric-item">
                          <span className="ds-muted-xs">{RES_ZH[r]}</span>
                          <span className="num nw">{num(line.spendPerMin[r])}/分</span>
                          <span className="num nw ds-muted-xs">精确 {num(line.exactVillagers[r])} 人</span>
                          <strong className="num nw">单独 {line.roundedVillagers[r]} 人</strong>
                        </div>
                      ))}
                    </div>
                    <div className="fl-row-foot">
                      <span className="num nw">小计 <strong>{line.standaloneTotal} 人</strong></span>
                      <Link className="fl-construct-link" data-testid={`frontline-construct-${idx}`} to={constructHref}>
                        <Icon name="external-link" /><span>核对多人施工</span>
                      </Link>
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {rows.length > 0 && (
        <p className="note fl-boundary">
          仅计建筑材料木/石/金采集人力，不含施工农民跑图、建造耗时与停采损失。
        </p>
      )}
    </section>
  );
}
