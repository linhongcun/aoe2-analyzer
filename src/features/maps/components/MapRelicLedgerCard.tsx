/**
 * 板块三子组件：③ 中场 5 圣物争夺时间账（issue 1867）。
 * 100% 动态读取僧侣与探路移速（禁写死 0.70），支持渐进加载、失败重试与 7 键规范深链。
 */
import { Link } from 'react-router-dom';
import type { MapAnalysisContext, RelicControlLedgerResult, TravelTimeResult } from '../../../domain/mapAnalysis';
import type { MapPhysicalModel } from '../../../domain/mapModel';
import { UnitIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import type { MapAnalysisState, MapRelicLoadStatus, MapRelicMinutes, MapWorkbenchActions } from '../mapWorkbenchContract';
import { buildSafeRelicLink, formatNumber, formatSeedLabel } from '../mapWorkbenchViewModel';

export interface MapRelicLedgerCardProps {
  readonly model: MapPhysicalModel;
  readonly analysisCtx: Readonly<Required<MapAnalysisContext>>;
  readonly state: MapAnalysisState;
  readonly relicStatus: MapRelicLoadStatus;
  readonly relicControl: RelicControlLedgerResult | null;
  readonly relicEscortNearest: TravelTimeResult | null;
  readonly relicEscortFarthest: TravelTimeResult | null;
  readonly actions: MapWorkbenchActions;
}

const RELIC_COUNTS = [1, 2, 3, 4, 5] as const;
const RELIC_MINUTES: readonly MapRelicMinutes[] = [10, 20];

export function MapRelicLedgerCard({
  model,
  analysisCtx,
  state,
  relicStatus,
  relicControl,
  relicEscortNearest,
  relicEscortFarthest,
  actions,
}: MapRelicLedgerCardProps) {
  const { core } = analysisCtx;
  const seedLabel = formatSeedLabel(state.seed);
  const relicLink = buildSafeRelicLink(relicControl);
  const escortId = relicControl?.collection.escortUnit.unitId ?? null;
  const escortUnit = escortId !== null ? core.unitById[escortId] : undefined;
  const monkUnit = core.unitById[125];
  const nearDist = model.distances.ownGateToRelicNearestTiles.status === 'known' ? model.distances.ownGateToRelicNearestTiles.range[state.seed] : null;
  const medianDist = model.distances.ownGateToRelicMedianTiles.status === 'known' ? model.distances.ownGateToRelicMedianTiles.range[state.seed] : null;
  const farDist = model.distances.ownGateToRelicFarthestTiles.status === 'known' ? model.distances.ownGateToRelicFarthestTiles.range[state.seed] : null;

  const goldTotal = relicControl?.income.resources.Gold.total ?? null;
  const foodTotal = relicControl?.income.resources.Food.total ?? null;
  const monkSpeed = relicControl?.collection.monkRoundTrip.outbound.effectiveSpeed ?? null;
  const monkRoundSec = relicControl?.collection.monkRoundTrip.gameSeconds?.[state.seed] ?? null;
  const escortMedSec = relicControl?.collection.escortTravel?.gameSeconds?.[state.seed] ?? null;
  const escortNearSec = relicEscortNearest?.gameSeconds?.[state.seed] ?? null;
  const escortFarSec = relicEscortFarthest?.gameSeconds?.[state.seed] ?? null;

  return (
    <section className="map-wb-card map-ledger-card ds-card ds-stack-md" aria-labelledby="map-ledger-relic-head" data-testid="map-ledger-relic">
      <div className="map-wb-card-head ds-row-wrap-between">
        <h5 id="map-ledger-relic-head" className="map-wb-card-title ds-row-sm ds-title-sm">
          <Icon name="sparkles" className="ic map-wb-head-ic" />
          中场 <span className="num nw">{model.zones.center.relicCount}</span> 圣物争夺时间账
        </h5>
        <span className="map-wb-pill map-wb-pill-good nw">.dat 实算</span>
      </div>

      <div className="map-relic-controls ds-stack-md">
        <div className="map-relic-control-row ds-row-wrap">
          <span className="map-wb-label">控圣物</span>
          <div className="map-wb-chip-group ds-wrap" role="group" aria-label="控圣物数量">
            {RELIC_COUNTS.map((n) => (
              <button
                key={n}
                type="button"
                className={state.relics === n ? 'on' : undefined}
                aria-pressed={state.relics === n}
                onClick={() => actions.patchState({ relics: n })}
              >
                <span className="num nw">{n} 件</span>
              </button>
            ))}
          </div>
        </div>
        <div className="map-relic-control-row ds-row-wrap">
          <span className="map-wb-label">统计窗口</span>
          <div className="map-wb-chip-group ds-wrap" role="group" aria-label="圣物统计窗口">
            {RELIC_MINUTES.map((m) => (
              <button
                key={m}
                type="button"
                className={state.rmin === m ? 'on' : undefined}
                aria-pressed={state.rmin === m}
                onClick={() => actions.patchState({ rmin: m })}
              >
                <span className="num nw">{m} 分钟</span>
              </button>
            ))}
          </div>
        </div>
      </div>

      {relicStatus === 'loading' && (
        <p className="note map-wb-loading" role="status">
          正在加载固定圣物数据…
        </p>
      )}
      {relicStatus === 'error' && (
        <div className="map-wb-warn-box" role="alert">
          <p>固定圣物数据加载失败，暂无法计算圣物产出。</p>
          <button type="button" className="map-wb-action-btn ds-surface" onClick={actions.retryRelic}>
            重试加载数据
          </button>
        </div>
      )}

      {relicControl && (
        <>
          <div className="map-ledger-split ds-grid-2">
            <div className="map-ledger-subbox ds-surface-2">
              <div className="map-ledger-sublabel ds-row-sm ds-field-label">
                {escortUnit && <UnitIcon u={escortUnit} />}
                <span>{escortUnit?.zh ?? '探路单位'}探路</span>
              </div>
              <div className="map-ledger-subval num nw">{escortMedSec !== null ? `${formatNumber(escortMedSec, 1)} 秒` : '待补'}</div>
              <div className="map-ledger-submeta">
                到中位圣物 · {seedLabel} <span className="num nw">{medianDist !== null ? `${formatNumber(medianDist, 0)} 格` : '待补'}</span>
              </div>
              {relicControl.collection.escortUnit.note && <div className="map-ledger-submeta">{relicControl.collection.escortUnit.note}</div>}
            </div>

            <div className="map-ledger-subbox ds-surface-2">
              <div className="map-ledger-sublabel ds-row-sm ds-field-label">
                {monkUnit && <UnitIcon u={monkUnit} />}
                <span>僧侣单件往返</span>
              </div>
              {relicControl.collection.monkAvailableAtAge ? (
                <>
                  <div className="map-ledger-subval num nw">{monkRoundSec !== null ? `${formatNumber(monkRoundSec, 1)} 秒` : '待补'}</div>
                  <div className="map-ledger-submeta">
                    中位 <span className="num nw">{medianDist !== null ? `${formatNumber(medianDist, 0)} 格` : '待补'}</span>
                    往返（
                    <span className="num nw">{monkSpeed !== null ? `${formatNumber(monkSpeed, 2)} 格/秒` : '—'}</span>）
                  </div>
                </>
              ) : (
                <>
                  <div className="map-ledger-subval">城堡解锁</div>
                  <div className="map-ledger-submeta">封建期不可训练僧侣，仅示探路与预设收益</div>
                </>
              )}
            </div>
          </div>

          <div className="map-dist-section ds-stack-md">
            <div className="map-dist-title">
              {escortUnit?.zh ?? '探路单位'}从己方最近城门到圣物（{seedLabel}档）
            </div>
            <ul className="map-dist-list ds-stack-md ds-list-reset">
              <li>
                <span className="map-dist-name">近侧圣物</span>
                <span className="map-wb-pill map-wb-pill-neutral nw">情景估算</span>
                <span className="map-dist-vals ds-inline-sm">
                  <span className="num nw">{nearDist !== null ? `${formatNumber(nearDist, 0)} 格` : '待补'}</span>
                  <span className="num nw">{escortNearSec !== null ? `${formatNumber(escortNearSec, 1)} 秒` : '待补'}</span>
                </span>
              </li>
              <li>
                <span className="map-dist-name">中位圣物</span>
                <span className="map-wb-pill map-wb-pill-neutral nw">情景估算</span>
                <span className="map-dist-vals ds-inline-sm">
                  <span className="num nw">{medianDist !== null ? `${formatNumber(medianDist, 0)} 格` : '待补'}</span>
                  <span className="num nw">{escortMedSec !== null ? `${formatNumber(escortMedSec, 1)} 秒` : '待补'}</span>
                </span>
              </li>
              <li>
                <span className="map-dist-name">全图最远圣物</span>
                <span className="map-wb-pill map-wb-pill-warn nw">直线下界</span>
                <span className="map-dist-vals ds-inline-sm">
                  <span className="num nw">{farDist !== null ? `${formatNumber(farDist, 0)} 格` : '待补'}</span>
                  <span className="num nw">{escortFarSec !== null ? `${formatNumber(escortFarSec, 1)} 秒` : '待补'}</span>
                </span>
              </li>
            </ul>
            <p className="note map-ledger-foot-note">
              脚本只保证圣物距出生点 <span className="num nw">≥{model.zones.center.relicMinDistanceFromPlayerTiles} 格</span>
              ，和从城门起算的路程不是同一个起点。最远一件按直线下界计，不含绕行，实走耗时待校准。
            </p>
          </div>

          <div className="map-ledger-total-bar ds-row-wrap-between" data-testid="map-relic-income-total">
            <div>
              <div className="map-ledger-total-title">
                已存放 <span className="num nw">{state.rmin} 分钟</span>累计产出
              </div>
              <div className="map-ledger-submeta">
                <span className="num nw">{state.relics} 件</span>存放 <span className="num nw">{state.rmin} 分钟</span>
              </div>
            </div>
            <div className="map-ledger-total-val">
              <span className="num nw">{goldTotal !== null ? `${formatNumber(goldTotal, 0)} 黄金` : '—'}</span>
              {foodTotal !== null && foodTotal > 0 && (
                <>
                  {' / '}
                  <span className="num nw">{formatNumber(foodTotal, 0)} 食物</span>
                </>
              )}
            </div>
          </div>

          {relicControl.civHighlights.opponentHunsAtheismWarning && (
            <div className="map-wb-warn-box map-wb-inline-notice" data-testid="map-relic-huns-warning">
              <Icon name="triangle-alert" className="ic map-wb-inline-ic" />
              <span>{relicControl.civHighlights.opponentHunsAtheismWarning}（深链默认 atheism=none，可在工具内勾选核对。）</span>
            </div>
          )}

          {relicControl.civHighlights.lithuanianAttackBonus && (
            <p className="note map-relic-note">
              立陶宛圣物加攻：当前 <span className="num nw">+{relicControl.civHighlights.lithuanianAttackBonus.bonus}</span>（上限{' '}
              <span className="num nw">+{relicControl.civHighlights.lithuanianAttackBonus.cap}</span>
              ，仅限骑士线与烈堤司，不含翼骑兵）。
            </p>
          )}
          {relicControl.civHighlights.burmeseRelicsVisibleAtStart && <p className="note map-relic-note">缅甸特例：开局即显示全图圣物位置。</p>}
          {relicControl.civHighlights.armenianFreeRelicNote && <p className="note map-relic-note">{relicControl.civHighlights.armenianFreeRelicNote}</p>}
          {state.civ === 'Hindustanis' && state.age === 4 && (
            <p className="note map-relic-note">印度斯坦帝王可于圣物工具内勾选「大干道」（+10% 产金，深链默认 gtr=0）。</p>
          )}
          <p className="note map-relic-note">{relicControl.collection.depositStartRuleNote}</p>

          <div className="map-ledger-footer ds-row-wrap-between">
            <span className="note">原工具仅复算已存放后的持续产出</span>
            {relicLink && (
              <Link className="map-wb-deeplink" to={relicLink}>
                在圣物收益计算器复算
                <Icon name="external-link" className="ic map-wb-link-ic" />
              </Link>
            )}
          </div>
        </>
      )}
    </section>
  );
}
