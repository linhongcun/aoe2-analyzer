/**
 * 撒克逊 Tech 1465 资源点木转石持续供给与物理隔离累计凑石速查卡（issue 2636）。
 */
import { useEffect, useState } from 'react';
import { formatProductionNumber as num } from '../../domain/formatTime';
import { frontlineBuildingUnitCost } from '../../domain/frontlineBuildings';
import type { ProductionConfig, ProductionContext } from '../../domain/productionCatalog';
import { formatSaxonsDropOffRate, parseSaxonsDropOffRate, readCivSupplyData, saxonsDropOffTargetRate } from '../../domain/productionCivSupply';
import {
  RES_ZH_SHORT,
  SUPPLY_SAXONS_DROPOFF_MAX,
  SUPPLY_SAXONS_DROPOFF_STEP,
  type ProductionCivSupplyConfig,
  type ProductionSupplyLedger,
} from './saxonsDropOffHelpers';
import { Icon } from '../../shared/ui/Icon';
import { SupplyOriginOnlyBadge } from '../../shared/ui/supply';

export interface SaxonsDropOffCardProps {
  readonly ctx: ProductionContext;
  readonly config: ProductionConfig;
  readonly rawRate: string;
  readonly invalid: boolean;
  readonly errorText?: string;
  readonly ledger?: ProductionSupplyLedger;
  readonly fromFormationOrigin?: boolean;
  readonly navResetToken?: number;
  readonly onDraftErrorChange?: (error: string | null) => void;
  readonly onPatchCiv: (part: Partial<ProductionCivSupplyConfig>) => void;
}

const clampRate = (v: number) =>
  Math.round(Math.min(SUPPLY_SAXONS_DROPOFF_MAX, Math.max(0, v)) * 2) / 2;

export function SaxonsDropOffCard({
  ctx,
  config,
  rawRate,
  invalid,
  errorText,
  ledger,
  fromFormationOrigin = false,
  navResetToken = 0,
  onDraftErrorChange,
  onPatchCiv,
}: SaxonsDropOffCardProps) {
  const cs = readCivSupplyData()?.saxonsDropOff;
  const [cumCount, setCumCount] = useState(13);
  const [cumDraft, setCumDraft] = useState('13');
  const [cumError, setCumError] = useState<string | null>(null);
  const [linkedIdx, setLinkedIdx] = useState<number | null>(null);
  const [zeroedNote, setZeroedNote] = useState(false);
  const [draft, setDraft] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const [synced, setSynced] = useState({ rawRate, navResetToken });
  const [pendingCommit, setPendingCommit] = useState<string | null>(null);

  if (synced.navResetToken !== navResetToken) {
    setSynced({ rawRate, navResetToken });
    setPendingCommit(null);
    setDraft(null);
    setLocalError(null);
  } else if (synced.rawRate !== rawRate) {
    const isSelfCommit = pendingCommit !== null && pendingCommit === rawRate;
    setSynced({ rawRate, navResetToken });
    if (isSelfCommit) {
      setPendingCommit(null);
    } else {
      setPendingCommit(null);
      setDraft(null);
      setLocalError(null);
    }
  }

  useEffect(() => {
    onDraftErrorChange?.(localError);
  }, [localError, onDraftErrorChange]);

  useEffect(() => () => {
    onDraftErrorChange?.(null);
  }, [onDraftErrorChange]);

  if (!cs) return null;

  const displayRaw = draft !== null ? draft : (rawRate === '' ? '0' : rawRate);
  const isInvalid = invalid || Boolean(localError);
  const displayError = localError ?? errorText ?? '请填 0–15 座/分，每次调整 0.5 座/分。';
  const parsedRate = parseSaxonsDropOffRate(rawRate);
  const activeRate = parsedRate ?? 0;
  const stoneRow = ledger?.resources.find((r) => r.key === 'Stone');
  const netStoneGap = stoneRow?.netGap ?? 0;
  const stoneGapBefore = ledger?.stoneGapBeforeDropOff ?? 0;
  const recommendedRate = saxonsDropOffTargetRate(stoneGapBefore);
  const surplusRows = ledger?.resources.filter((r) => r.surplus > 0) ?? [];

  const stoneBuildings = (config.frontline ?? []).map((row, idx) => {
    const cost = frontlineBuildingUnitCost(ctx, row.buildingId, config.civ, config.age, Boolean(config.frontlineDetinets));
    return { idx, buildingId: row.buildingId, zh: ctx.core.buildingById[row.buildingId]?.zh ?? `建筑 ${row.buildingId}`, wood: cost.Wood ?? 0, stone: cost.Stone ?? 0 };
  }).filter((b) => b.stone > 0);
  const linked = linkedIdx !== null ? stoneBuildings.find((b) => b.idx === linkedIdx) ?? null : null;

  const updateRate = (next: number) => {
    const clamped = clampRate(next);
    const nextStr = clamped === 0 ? '0' : formatSaxonsDropOffRate(clamped);
    setPendingCommit(nextStr);
    setDraft(null);
    setLocalError(null);
    setZeroedNote(clamped === 0 && activeRate > 0);
    onPatchCiv({ saxonsDropOffRate: clamped === 0 ? undefined : nextStr });
  };

  const restoreLastValid = () => {
    setDraft(null);
    setLocalError(null);
    if (invalid) {
      setPendingCommit('0');
      onPatchCiv({ saxonsDropOffRate: undefined });
    }
  };

  const handleRateInput = (val: string) => {
    setZeroedNote(false);
    setDraft(val);
    if (val.trim() === '') {
      setLocalError('请填 0–15 座/分，每次调整 0.5 座/分。');
      return;
    }
    const parsed = parseSaxonsDropOffRate(val);
    if (parsed === null) {
      setLocalError('请填 0–15 座/分，每次调整 0.5 座/分。');
      return;
    }
    setLocalError(null);
    const nextStr = parsed === 0 ? '0' : formatSaxonsDropOffRate(parsed);
    setPendingCommit(nextStr);
    onPatchCiv({ saxonsDropOffRate: parsed === 0 ? undefined : nextStr });
  };

  const handleCumInput = (raw: string) => {
    setCumDraft(raw);
    if (!/^[1-9]\d*$/.test(raw.trim())) {
      setCumError('累计资源点请填 1–30 的整数。');
      return;
    }
    const n = Number(raw.trim());
    if (!Number.isSafeInteger(n) || n < 1 || n > 30) {
      setCumError('累计资源点请填 1–30 的整数。');
      return;
    }
    setCumError(null);
    setCumCount(n);
  };

  const woodCostPer = cs.cost.Wood ?? 100;
  const stonePer = cs.grant.Stone;
  const foodPer = cs.grant.Food;
  const cumWood = cumCount * woodCostPer;
  const cumStone = cumCount * stonePer;
  const cumFood = cumCount * foodPer;
  const netWood = linked ? cumWood + linked.wood : cumWood;
  const stoneDiff = linked ? cumStone - linked.stone : cumStone;

  const baseBuilders = (activeRate * cs.buildTime) / 60;
  const craneBuilders = (activeRate * (cs.buildTime / 1.2)) / 60;
  const errId = 'production-supply-sdrop-error';

  return (
    <section className="supply-section supply-civ-section ds-grid" aria-labelledby="supply-civ-title" data-testid="supply-civ-section">
      <div className="supply-section-head ds-row-wrap-between">
        <h3 id="supply-civ-title">
          <Icon name="hammer" />
          <span>撒克逊专属 · 资源点木转石</span>
        </h3>
        <span className={`supply-badge num nw${isInvalid ? ' is-error' : activeRate > 0 ? ' is-active' : ''}`} data-testid="supply-civ-badge">
          {isInvalid ? '待修正节奏' : activeRate > 0 ? `${formatSaxonsDropOffRate(activeRate)} 座/分` : '未启用'}
        </span>
      </div>

      {fromFormationOrigin && <SupplyOriginOnlyBadge />}

      <p className="note">
        磨坊、伐木场或采矿场，每座耗 <span className="num nw">100 木</span>，建成返 <span className="num nw">10 石</span>和 <span className="num nw">35 食</span>。
      </p>

      <div className="sc-stepper-wrap">
        <div className="sc-stepper">
          <label htmlFor="production-supply-sdrop" className="sc-stepper-label">资源点建成节奏（0–15 座/分）</label>
          <div className="sc-stepper-ctrl">
            <button
              type="button"
              className="sc-stepper-btn"
              aria-label="资源点节奏减 0.5 座/分"
              disabled={!isInvalid && activeRate <= 0}
              onClick={() => updateRate(activeRate - SUPPLY_SAXONS_DROPOFF_STEP)}
            >
              <Icon name="minus" />
            </button>
            <input
              id="production-supply-sdrop"
              data-testid="production-supply-sdrop"
              className="sc-stepper-input"
              type="text"
              inputMode="decimal"
              value={displayRaw}
              aria-invalid={isInvalid || undefined}
              aria-describedby={isInvalid ? errId : undefined}
              onChange={(e) => handleRateInput(e.target.value)}
            />
            <button
              type="button"
              className="sc-stepper-btn"
              aria-label="资源点节奏加 0.5 座/分"
              disabled={!isInvalid && activeRate >= SUPPLY_SAXONS_DROPOFF_MAX}
              onClick={() => updateRate(activeRate + SUPPLY_SAXONS_DROPOFF_STEP)}
            >
              <Icon name="plus" />
            </button>
          </div>
        </div>
        {isInvalid && (
          <p id={errId} className="sc-field-err" data-testid="sdrop-error">
            <span>{displayError}</span>
            <button type="button" className="sc-inline-btn" data-testid="sdrop-restore" onClick={restoreLastValid}>恢复上次有效值</button>
          </p>
        )}
      </div>

      <div className="sdrop-actions">
        <button
          type="button"
          className="sc-inline-btn"
          data-testid="sdrop-fill-gap"
          disabled={isInvalid || netStoneGap <= 0 || recommendedRate <= activeRate}
          onClick={() => updateRate(recommendedRate)}
        >
          按当前石料缺口补齐
        </button>
        <button
          type="button"
          className="sc-inline-btn"
          data-testid="sdrop-zero"
          disabled={!isInvalid && activeRate === 0}
          onClick={() => updateRate(0)}
        >
          归零
        </button>
      </div>

      {zeroedNote && (
        <p className="note" role="status" data-testid="sdrop-zero-note">资源点已归零，木耗与返还已撤销。</p>
      )}

      {!isInvalid && ledger && (
        <div className="sdrop-status-list" data-testid="sdrop-status">
          {netStoneGap > 0 && (
            <p className="supply-civ-banner is-info">
              {activeRate >= SUPPLY_SAXONS_DROPOFF_MAX ? (
                <>已达 <span className="num nw">15 座/分</span>，仍缺 <span className="num nw">{num(netStoneGap)} 石/分</span>。</>
              ) : (
                <>石料缺口 <span className="num nw">{num(netStoneGap)} 石/分</span></>
              )}
            </p>
          )}
          {surplusRows.length > 0 && (
            <div className="sdrop-surplus-row">
              {surplusRows.map((row) => (
                <span key={row.key} className="sc-chip is-extra num nw">
                  {RES_ZH_SHORT[row.key]}稳态盈余 +{num(row.surplus)} {RES_ZH_SHORT[row.key]}/分
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="sdrop-cum-card ds-subcard" data-testid="sdrop-cum-card">
        <div className="sdrop-cum-head">
          <strong>累计建点凑石速查</strong>
          <span className="sc-chip">单次对照</span>
        </div>
        <p className="note">不叠加进上方每分钟账本。</p>
        <div className="sc-stepper">
          <label htmlFor="sdrop-cum-input" className="sc-stepper-label">累计资源点（1–30 座）</label>
          <div className="sc-stepper-ctrl">
            <button
              type="button"
              className="sc-stepper-btn"
              aria-label="累计资源点减 1 座"
              disabled={cumCount <= 1}
              onClick={() => handleCumInput(String(cumCount - 1))}
            >
              <Icon name="minus" />
            </button>
            <input
              id="sdrop-cum-input"
              data-testid="sdrop-cum-input"
              className="sc-stepper-input"
              type="text"
              inputMode="numeric"
              value={cumDraft}
              aria-invalid={Boolean(cumError) || undefined}
              onChange={(e) => handleCumInput(e.target.value)}
            />
            <button
              type="button"
              className="sc-stepper-btn"
              aria-label="累计资源点加 1 座"
              disabled={cumCount >= 30}
              onClick={() => handleCumInput(String(cumCount + 1))}
            >
              <Icon name="plus" />
            </button>
          </div>
        </div>
        {cumError ? (
          <p className="sc-field-err" data-testid="sdrop-cum-error">{cumError}</p>
        ) : (
          <>
            {stoneBuildings.length > 0 && (
              <div className="sdrop-link-btns">
                {stoneBuildings.map((b) => {
                  const needed = Math.min(30, Math.ceil(b.stone / stonePer));
                  return (
                    <button
                      key={`${b.idx}-${b.buildingId}`}
                      type="button"
                      className={`sc-pill${linked?.idx === b.idx ? ' is-pressed' : ''}`}
                      data-testid={`sdrop-link-${b.idx}`}
                      onClick={() => {
                        setLinkedIdx(b.idx);
                        handleCumInput(String(needed));
                      }}
                    >
                      凑齐 1 座{b.zh}所需座数
                    </button>
                  );
                })}
              </div>
            )}
            <div className="sdrop-cum-facts">
              <span className="num nw">净耗 {num(netWood)} 木</span>
              <span className="num nw">{stoneDiff >= 0 ? `余石 +${num(stoneDiff)} 石` : `仍缺 ${num(Math.abs(stoneDiff))} 石`}</span>
              <span className="num nw">回流 +{num(cumFood)} 食</span>
            </div>
          </>
        )}
        <p className="note">
          建成一次性发放，拆除不扣回。单座基础 <span className="num nw">35 秒</span>，脚踏起重机下 <span className="num nw">29.2 秒</span>。按当前节奏，基础施工约需 <span className="num nw">{num(baseBuilders)} 人</span>，有起重机约 <span className="num nw">{num(craneBuilders)} 人</span>。建拆工时不并入采集村民数，未计占地。
        </p>
      </div>
    </section>
  );
}
