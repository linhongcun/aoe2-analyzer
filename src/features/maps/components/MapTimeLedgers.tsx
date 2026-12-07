/**
 * 板块三：竞技场物理时间账（4 组）外壳，含 ① 前置拍堡/拍塔与 ④ 侦察摸墙时间（issue 1867）。
 * 严格执行行军段与作业段分列、合计仅叠加一次行军；②③ 由 MapBreachRelicLedgers 渲染。
 */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { MapAnalysisContext } from '../../../domain/mapAnalysis';
import type { MapPhysicalModel } from '../../../domain/mapModel';
import { AGE_ZH } from '../../../domain/ratings';
import { UnitIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import type { MapAnalysisState, MapRelicLoadStatus, MapWorkbenchActions, MapWorkbenchDerived } from '../mapWorkbenchContract';
import { buildSafeConstructionLink, costsDiffer, formatCostCompact, formatNumber, formatSeedLabel } from '../mapWorkbenchViewModel';
import { defaultOverlayFor, MAX_FORWARD_BUILDERS, MIN_FORWARD_BUILDERS } from '../mapAnalysisParams';
import { MapBreachLedgerCard } from './MapBreachLedgerCard';
import { MapRelicLedgerCard } from './MapRelicLedgerCard';

export interface MapTimeLedgersProps {
  readonly model: MapPhysicalModel;
  readonly analysisCtx: Readonly<Required<MapAnalysisContext>>;
  readonly state: MapAnalysisState;
  readonly derived: Readonly<MapWorkbenchDerived>;
  readonly relicStatus: MapRelicLoadStatus;
  readonly actions: MapWorkbenchActions;
}

const BUILDER_PRESETS = [2, 4, 6, 8, 10] as const;

export function MapTimeLedgers({ model, analysisCtx, state, derived, relicStatus, actions }: MapTimeLedgersProps) {
  const { core } = analysisCtx;
  const seedLabel = formatSeedLabel(state.seed);
  const [draftBuilders, setDraftBuilders] = useState<string | null>(null);
  const [builderError, setBuilderError] = useState<string>('');

  const { forwardDrop, scoutActive, scoutGateOnly, scoutDark } = derived;
  const fwdBldg = core.buildingById[forwardDrop.buildingId];
  const constructionLink = buildSafeConstructionLink(forwardDrop);
  const travelDistMetric = model.distances.ownTcToEnemyWallTiles;
  const travelDistTiles = travelDistMetric.status === 'known' ? travelDistMetric.range[state.seed] : null;
  const tcToGateTiles = model.distances.tcToOwnGateTiles.status === 'known' ? model.distances.tcToOwnGateTiles.range[state.seed] : null;
  const gateToWallTiles = model.distances.ownGateToEnemyGateTiles.status === 'known' ? model.distances.ownGateToEnemyGateTiles.range[state.seed] : null;
  const isDiscounted = costsDiffer(forwardDrop.baseBuildingCost, forwardDrop.effectiveBuildingCost);

  const scoutUnit = scoutActive.scoutUnitId !== null ? core.unitById[scoutActive.scoutUnitId] : undefined;
  const scoutCurSec = scoutActive.travel.gameSeconds?.[state.seed] ?? null;
  const scoutRangeSec = scoutActive.travel.gameSeconds;
  const scoutGateOnlyCurSec = scoutGateOnly.travel.gameSeconds?.[state.seed] ?? null;
  const scoutGateOnlyRangeSec = scoutGateOnly.travel.gameSeconds;
  const scoutDarkSec = scoutDark.travel.gameSeconds?.[state.seed] ?? null;
  const gateDistMetric = model.distances.ownGateToEnemyGateTiles;
  const gateOnlyDistMetric = model.distances.ownGateToEnemyGateOnlyTiles;
  const gateOnlyCurTiles = gateOnlyDistMetric.status === 'known' ? gateOnlyDistMetric.range[state.seed] : null;

  const commitBuilders = (raw: string) => {
    setDraftBuilders(raw);
    const trimmed = raw.trim();
    if (!/^[1-9]\d*$/.test(trimmed)) {
      setBuilderError(`请输入 ${MIN_FORWARD_BUILDERS}–${MAX_FORWARD_BUILDERS} 的整数`);
      return;
    }
    const n = Number(trimmed);
    if (n < MIN_FORWARD_BUILDERS || n > MAX_FORWARD_BUILDERS) {
      setBuilderError(`施工人数范围须为 ${MIN_FORWARD_BUILDERS}–${MAX_FORWARD_BUILDERS}`);
      return;
    }
    setBuilderError('');
    setDraftBuilders(null);
    actions.patchState({ builders: n });
  };

  const selectPresetBuilders = (n: number) => {
    setDraftBuilders(null);
    setBuilderError('');
    actions.patchState({ builders: n });
  };

  const forwardDowngraded = forwardDrop.status === 'unavailable' || forwardDrop.status === 'invalid';
  const fallbackOverlay = defaultOverlayFor(state.civ, state.age);

  return (
    <section className="map-wb-section" aria-labelledby="map-wb-ledgers-head" data-testid="map-time-ledgers">
      <div className="map-wb-section-head ds-row-wrap-between">
        <h4 id="map-wb-ledgers-head" className="map-wb-section-title ds-row">
          <span className="ds-diamond" aria-hidden="true" />
          竞技场物理时间账（4 组）
        </h4>
        <span className="map-wb-pill map-wb-pill-link">行军段与作业段严格分列 · 合计仅叠加一次行军</span>
      </div>

      <div className="map-ledgers-grid">
        {/* ① 前置拍堡 / 拍塔时间账 */}
        <section className="map-wb-card map-ledger-card ds-card ds-stack-md" aria-labelledby="map-ledger-fwd-head" data-testid="map-ledger-forward">
          <div className="map-wb-card-head ds-row-wrap-between">
            <h5 id="map-ledger-fwd-head" className="map-wb-card-title ds-row-sm ds-title-sm">
              <Icon name="hammer" className="ic map-wb-head-ic" />
              前置拍堡 / 拍塔时间账
            </h5>
            <span className="map-wb-pill map-wb-pill-good nw">
              {fwdBldg?.zh ?? '建筑'}（<span className="num nw">{forwardDrop.buildingId}</span>）
            </span>
          </div>

          <div className="map-builder-controls ds-row-wrap">
            <span className="map-wb-label">施工村民</span>
            <div className="map-wb-chip-group ds-wrap" role="group" aria-label="施工村民人数">
              {BUILDER_PRESETS.map((n) => (
                <button
                  key={n}
                  type="button"
                  className={state.builders === n && !builderError ? 'on' : undefined}
                  aria-pressed={state.builders === n && !builderError}
                  onClick={() => selectPresetBuilders(n)}
                >
                  <span className="num nw">{n} 农</span>
                </button>
              ))}
            </div>
            <label className="map-builder-input-wrap ds-row-sm">
              <span className="map-wb-label nw">自定义</span>
              <input
                type="number"
                inputMode="numeric"
                min={MIN_FORWARD_BUILDERS}
                max={MAX_FORWARD_BUILDERS}
                value={draftBuilders ?? String(state.builders)}
                aria-label="施工村民自定义人数"
                onChange={(e) => commitBuilders(e.target.value)}
                onBlur={() => {
                  if (builderError) {
                    setDraftBuilders(null);
                    setBuilderError('');
                  }
                }}
              />
            </label>
          </div>
          {builderError && (
            <p className="map-wb-input-err" role="status">
              {builderError}
            </p>
          )}

          {forwardDowngraded ? (
            <div className="map-wb-warn-box" data-testid="map-forward-downgrade">
              <p>{forwardDrop.errors.join('；') || '当前文明或时代不可建造该防御建筑，不生成施工计算器链接。'}</p>
              <button
                type="button"
                className="map-wb-action-btn ds-surface"
                onClick={() => (state.age < 3 ? actions.switchAge(3) : actions.switchOverlay(fallbackOverlay))}
              >
                {state.age < 3 ? '切至城堡时代查看拍堡' : '切至当前可用防御建筑'}
              </button>
            </div>
          ) : (
            <>
              <div className="map-ledger-split ds-grid-2">
                <div className="map-ledger-subbox ds-surface-2">
                  <div className="map-ledger-sublabel ds-row-sm ds-field-label">行军段（理论最快）</div>
                  <div className="map-ledger-subval num nw">
                    {forwardDrop.status === 'unknown_travel' || !forwardDrop.travelSeconds
                      ? '行军距离待补'
                      : `${formatNumber(forwardDrop.travelSeconds[state.seed], 1)} 秒`}
                  </div>
                  <div className="map-ledger-submeta">
                    {travelDistTiles !== null && forwardDrop.villagerSpeed !== null ? (
                      <>
                        <span className="num nw">{formatNumber(travelDistTiles, 0)} 格</span> ÷{' '}
                        <span className="num nw">{formatNumber(forwardDrop.villagerSpeed, 2)} 格/秒</span>（{seedLabel}档）
                      </>
                    ) : (
                      '出门行军距离待补'
                    )}
                  </div>
                  {tcToGateTiles !== null && gateToWallTiles !== null && (
                    <div className="map-ledger-submeta">
                      TC 到己门 <span className="num nw">{formatNumber(tcToGateTiles, 0)} 格</span>（情景估算）+ 己门到敌墙/门{' '}
                      <span className="num nw">{formatNumber(gateToWallTiles, 0)} 格</span>（直线下界）
                    </div>
                  )}
                  {forwardDrop.travelForgone && (
                    <div className="map-ledger-submeta">
                      行军停采 <span className="num nw">{formatNumber(forwardDrop.travelForgone[state.seed], 2)} 木</span>
                    </div>
                  )}
                </div>

                <div className="map-ledger-subbox ds-surface-2">
                  <div className="map-ledger-sublabel ds-row-sm ds-field-label">到场施工段（.dat）</div>
                  <div className="map-ledger-subval num nw">{forwardDrop.buildSeconds !== null ? `${formatNumber(forwardDrop.buildSeconds, 2)} 秒` : '—'}</div>
                  <div className="map-ledger-submeta">
                    停采 <span className="num nw">{forwardDrop.buildForgone !== null ? `${formatNumber(forwardDrop.buildForgone, 2)} 木` : '—'}</span>
                  </div>
                </div>
              </div>

              <div className="map-ledger-total-bar ds-row-wrap-between" data-testid="map-forward-total">
                <div>
                  <div className="map-ledger-total-title">端到端合计（行军 + 施工）</div>
                  <div className="map-ledger-submeta">
                    造价 <span className="num nw">{formatCostCompact(forwardDrop.effectiveBuildingCost)}</span>
                    {isDiscounted && (
                      <>
                        {' '}
                        （原价 <span className="num nw">{formatCostCompact(forwardDrop.baseBuildingCost)}</span> · 文明折扣已生效）
                      </>
                    )}
                    {forwardDrop.totalForgone && (
                      <>
                        {' · 总停采 '}
                        <span className="num nw">{formatNumber(forwardDrop.totalForgone[state.seed], 2)} 木</span>
                      </>
                    )}
                  </div>
                </div>
                <div className="map-ledger-total-val num nw">
                  {forwardDrop.totalSeconds ? `${formatNumber(forwardDrop.totalSeconds[state.seed], 2)} 秒` : '行军距离待补'}
                </div>
              </div>

              <p className="note map-ledger-foot-note">
                注：施工段停采按原伐木单程交仓 <span className="num nw">3 格</span>计，不与出门行军距离混算。
              </p>
              <p className="map-ledger-warn-note ds-row-sm ds-tone-warn">
                <Icon name="triangle-alert" className="ic map-wb-inline-ic" />
                <span>直线下界理论最快参考（不含绕行）；实战可走耗时待客户端多种子校准。</span>
              </p>

              <div className="map-ledger-footer ds-row-wrap-between">
                <span className="note">原工具仅复算到场后施工段</span>
                {constructionLink && (
                  <Link className="map-wb-deeplink" to={constructionLink}>
                    在施工计算器复算施工段
                    <Icon name="external-link" className="ic map-wb-link-ic" />
                  </Link>
                )}
              </div>
            </>
          )}
        </section>

        {/* ② 破石墙 / 拆城门时间账 */}
        <MapBreachLedgerCard model={model} analysisCtx={analysisCtx} state={state} breachWall={derived.breachWall} breachGate={derived.breachGate} actions={actions} />

        {/* ③ 中场 5 圣物争夺时间账 */}
        <MapRelicLedgerCard
          model={model}
          analysisCtx={analysisCtx}
          state={state}
          relicStatus={relicStatus}
          relicControl={derived.relicControl}
          relicEscortNearest={derived.relicEscortNearest}
          relicEscortFarthest={derived.relicEscortFarthest}
          actions={actions}
        />

        {/* ④ 侦察摸墙时间 */}
        <section className="map-wb-card map-ledger-card ds-card ds-stack-md" aria-labelledby="map-ledger-scout-head" data-testid="map-ledger-scout">
          <div className="map-wb-card-head ds-row-wrap-between">
            <h5 id="map-ledger-scout-head" className="map-wb-card-title ds-row-sm ds-title-sm">
              <Icon name="footprints" className="ic map-wb-head-ic" />
              侦察摸墙时间
            </h5>
            <span className="map-wb-pill map-wb-pill-warn nw">直线下界</span>
          </div>

          <div className="map-scout-head ds-row-wrap-between">
            <span className="map-breach-unit-name ds-row-sm">
              {scoutUnit && <UnitIcon u={scoutUnit} />}
              <strong>
                {scoutUnit?.zh ?? '初始斥候'}（{AGE_ZH[state.age] ?? '城堡时代'}移速）
              </strong>
            </span>
            <span className="map-wb-pill map-wb-pill-good nw">
              生效移速{' '}
              <span className="num nw">
                {scoutActive.travel.outbound.effectiveSpeed !== null ? `${formatNumber(scoutActive.travel.outbound.effectiveSpeed, 2)} 格/秒` : '—'}
              </span>
            </span>
          </div>

          <div className="map-ledger-total-bar ds-row-wrap-between">
            <div>
              <div className="map-ledger-total-title">当前档位单程摸墙</div>
              <div className="map-ledger-submeta map-scout-route ds-inline-sm">
                己方最近城门 <Icon name="arrow-right" className="ic map-wb-inline-ic" /> 最近敌墙或敌门
                {gateToWallTiles !== null && (
                  <>
                    {' · '}
                    <span className="num nw">{formatNumber(gateToWallTiles, 0)} 格</span>
                  </>
                )}
              </div>
            </div>
            <div className="map-ledger-total-val num nw">{scoutCurSec !== null ? `${formatNumber(scoutCurSec, 1)} 秒` : '待补'}</div>
          </div>

          <div className="map-ledger-split ds-grid-2">
            <div className="map-ledger-subbox ds-surface-2">
              <div className="map-ledger-sublabel ds-row-sm ds-field-label">只算到最近敌门</div>
              <div className="map-ledger-subval num nw">{scoutGateOnlyCurSec !== null ? `${formatNumber(scoutGateOnlyCurSec, 1)} 秒` : '待补'}</div>
              <div className="map-ledger-submeta">
                {gateOnlyCurTiles !== null ? (
                  <>
                    {seedLabel} <span className="num nw">{formatNumber(gateOnlyCurTiles, 0)} 格</span>
                  </>
                ) : (
                  '距离待补'
                )}
              </div>
            </div>

            <div className="map-ledger-subbox ds-surface-2">
              <div className="map-ledger-sublabel ds-row-sm ds-field-label">黑暗开局移速参考</div>
              <div className="map-ledger-subval num nw">{scoutDarkSec !== null ? `${formatNumber(scoutDarkSec, 1)} 秒` : '待补'}</div>
              <div className="map-ledger-submeta">
                黑暗{' '}
                <span className="num nw">
                  {scoutDark.travel.outbound.effectiveSpeed !== null ? `${formatNumber(scoutDark.travel.outbound.effectiveSpeed, 2)} 格/秒` : '—'}
                </span>
              </div>
            </div>
          </div>

          <p className="note map-ledger-foot-note">
            三档区间：到敌墙/门{' '}
            {gateDistMetric.status === 'known' && scoutRangeSec ? (
              <>
                <span className="num nw">
                  {formatNumber(gateDistMetric.range.min, 0)}–{formatNumber(gateDistMetric.range.max, 0)} 格
                </span>
                （
                <span className="num nw">
                  {formatNumber(scoutRangeSec.min, 1)}–{formatNumber(scoutRangeSec.max, 1)} 秒
                </span>
                ）
              </>
            ) : (
              '待补'
            )}
            {' · 到敌门 '}
            {gateOnlyDistMetric.status === 'known' && scoutGateOnlyRangeSec ? (
              <>
                <span className="num nw">
                  {formatNumber(gateOnlyDistMetric.range.min, 0)}–{formatNumber(gateOnlyDistMetric.range.max, 0)} 格
                </span>
                （
                <span className="num nw">
                  {formatNumber(scoutGateOnlyRangeSec.min, 1)}–{formatNumber(scoutGateOnlyRangeSec.max, 1)} 秒
                </span>
                ）
              </>
            ) : (
              '待补'
            )}
          </p>
          <p className="map-ledger-warn-note ds-row-sm ds-tone-warn">
            <Icon name="triangle-alert" className="ic map-wb-inline-ic" />
            <span>直线下界理论最快参考（不含绕行）；实战可走耗时待客户端多种子校准。</span>
          </p>

          <div className="map-ledger-footer ds-row-wrap-between">
            <span className="note">经本页「复制分析链接」分享复现</span>
            {scoutActive.scoutUnitId !== null && (
              <Link className="map-wb-deeplink" to={`/unit/${scoutActive.scoutUnitId}`}>
                查看单位百科
                <Icon name="external-link" className="ic map-wb-link-ic" />
              </Link>
            )}
          </div>
        </section>
      </div>
    </section>
  );
}
