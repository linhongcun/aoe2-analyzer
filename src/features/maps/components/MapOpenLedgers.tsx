/**
 * 开放图（1v1）物理行军与转矿参照账（严格 2 组，Issue 1958）。
 * 100% 经 calculateTravelTime 与固定 .dat 实算，零破墙/零前堡/零圣物/零玩法推演卡，
 * 仅保留指向初始侦察单位百科的纯百科链接（零 /sandbox /builds /civ 跳转）。
 */
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { availableUnitAge, hasLitTreeNode, treeNodeEarliestAge } from '../../../domain/availabilityAge';
import { calculateTravelTime, type MapAnalysisContext } from '../../../domain/mapAnalysis';
import { resolveStartingScoutUnitId, type DistanceMetric, type DistanceTier, type MapPhysicalModel } from '../../../domain/mapModel';
import { AGE_ZH } from '../../../domain/ratings';
import { UnitIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import type { MapAnalysisState } from '../mapWorkbenchContract';
import { formatNumber, formatSeedLabel } from '../mapWorkbenchFormat';

export interface MapOpenLedgersProps {
  readonly model: MapPhysicalModel;
  readonly analysisCtx: Readonly<Required<MapAnalysisContext>>;
  readonly state: MapAnalysisState;
}

interface TravelUnitRow {
  readonly unitId: number;
  readonly name: string;
  readonly speed: number;
  readonly gameSec: number;
  readonly realSec: number;
  readonly minGameSec: number;
  readonly maxGameSec: number;
}

interface GatherComparisonRow {
  readonly id: string;
  readonly label: ReactNode;
  readonly metric: DistanceMetric | undefined;
  readonly scriptNote: ReactNode;
}

function formatMeasuredCell(metric: DistanceMetric | undefined, seed: DistanceTier): ReactNode {
  if (!metric || metric.status !== 'known') return '待校准';
  const r = metric.range;
  return (
    <>
      <strong className="num nw">{r[seed].toFixed(2)} 格</strong>{' '}
      <span className="note num nw">
        ({r.min.toFixed(2)}–{r.max.toFixed(2)})
      </span>
    </>
  );
}

export function MapOpenLedgers({ model, analysisCtx, state }: MapOpenLedgersProps) {
  const { core, trees } = analysisCtx;
  const seed = state.seed;
  const seedLabel = formatSeedLabel(seed);
  const ageLabel = AGE_ZH[state.age] ?? '城堡时代';
  const tcMetric = model.distances.ownTcToEnemyTcTiles;
  const relocMetric = model.distances.mainGoldToSecondaryGoldTiles;

  const scoutId = resolveStartingScoutUnitId(state.civ, core);
  const hasArcher = Boolean(core.unitById[4]?.civs.includes(state.civ) && hasLitTreeNode(trees, state.civ, 'u', 4));
  const knightUnit = core.unitById[38];
  const hasKnightNode = Boolean(knightUnit?.civs.includes(state.civ) && hasLitTreeNode(trees, state.civ, 'u', 38));
  const knightUnlockAge = hasKnightNode && knightUnit ? availableUnitAge(state.civ, 38, knightUnit.age, treeNodeEarliestAge(trees, state.civ, 'u', 38)) : null;
  const showKnight = hasKnightNode && knightUnlockAge !== null && state.age >= knightUnlockAge;
  const knightNote = !hasKnightNode ? '当前文明科技树无骑士，已自动过滤骑士行。' : !showKnight ? '骑士于城堡时代解锁，当前封建时代已隐藏。' : null;

  const candidateIds: number[] = [];
  if (scoutId !== null) candidateIds.push(scoutId);
  if (hasArcher) candidateIds.push(4);
  if (showKnight) candidateIds.push(38);
  candidateIds.push(83);

  const travelRows: TravelUnitRow[] = [];
  if (tcMetric) {
    for (const unitId of candidateIds) {
      const unit = core.unitById[unitId];
      if (!unit) continue;
      const res = calculateTravelTime(analysisCtx, {
        mode: 'one_way',
        outbound: { unitId, civ: state.civ, age: state.age, distance: tcMetric },
      });
      if (res.status !== 'known' || !res.gameSeconds || !res.realSeconds || res.outbound.effectiveSpeed === null) continue;
      travelRows.push({
        unitId,
        name: unit.zh,
        speed: res.outbound.effectiveSpeed,
        gameSec: res.gameSeconds[seed],
        realSec: res.realSeconds[seed],
        minGameSec: res.gameSeconds.min,
        maxGameSec: res.gameSeconds.max,
      });
    }
  }

  const scoutRow = scoutId !== null ? (travelRows.find((r) => r.unitId === scoutId) ?? null) : null;
  const darkScoutRes =
    scoutId !== null && tcMetric
      ? calculateTravelTime(analysisCtx, {
          mode: 'one_way',
          outbound: { unitId: scoutId, civ: state.civ, age: 1, distance: tcMetric },
        })
      : null;

  const relocRes = relocMetric
    ? calculateTravelTime(analysisCtx, {
        mode: 'one_way',
        outbound: { unitId: 83, civ: state.civ, age: state.age, distance: relocMetric },
      })
    : null;

  const tcTilesCur = tcMetric?.status === 'known' ? tcMetric.range[seed] : null;
  const relocTilesCur = relocMetric?.status === 'known' ? relocMetric.range[seed] : null;

  const mainGoldCluster = model.zones.inside.gold.clusters[0];
  const secGoldCluster = model.zones.outsideNear.gold.clusters.find((c) => c.id === 'secondary_gold');
  const thirdGoldCluster = model.zones.outsideNear.gold.clusters.find((c) => c.id === 'third_gold');
  const mainStoneCluster = model.zones.inside.stone.clusters[0];
  const secStoneCluster = model.zones.outsideNear.stone.clusters[0];

  const gatherRows: readonly GatherComparisonRow[] = [
    {
      id: 'main-gold',
      label: (
        <>
          主金（<span className="num nw">{mainGoldCluster?.tiles ?? 7} 块</span>）
        </>
      ),
      metric: model.distances.siteGoldFromTcTiles,
      scriptNote: <span className="num nw">≥ {formatNumber(mainGoldCluster?.requestedRadiusFromPlayer.min ?? 12, 0)} 格</span>,
    },
    {
      id: 'secondary-gold',
      label: (
        <>
          备用金（近 <span className="num nw">{secGoldCluster?.tiles ?? 4} 块</span>）
        </>
      ),
      metric: model.distances.secondaryGoldFromTcTiles,
      scriptNote: (
        <>
          <span className="num nw">≥ {formatNumber(secGoldCluster?.requestedRadiusFromPlayer.min ?? 22, 0)} 格</span>
          {thirdGoldCluster ? (
            <>
              （三金 <span className="num nw">≥ {formatNumber(thirdGoldCluster.requestedRadiusFromPlayer.min, 0)}</span>）
            </>
          ) : null}
        </>
      ),
    },
    {
      id: 'relocate-gold',
      label: (
        <span className="map-open-inline-label ds-inline-wrap">
          <span>主金</span>
          <Icon name="arrow-right" className="ic map-wb-inline-ic" />
          <span>备用金</span>
        </span>
      ),
      metric: model.distances.mainGoldToSecondaryGoldTiles,
      scriptNote: '无固定脚本值',
    },
    {
      id: 'main-stone',
      label: (
        <>
          主石（<span className="num nw">{mainStoneCluster?.tiles ?? 5} 块</span>）
        </>
      ),
      metric: model.distances.siteStoneFromTcTiles,
      scriptNote: (
        <>
          <span className="num nw">≥ {formatNumber(mainStoneCluster?.requestedRadiusFromPlayer.min ?? 16, 0)} 格</span>
          {secStoneCluster ? (
            <>
              （副石 <span className="num nw">≥ {formatNumber(secStoneCluster.requestedRadiusFromPlayer.min, 0)}</span>）
            </>
          ) : null}
        </>
      ),
    },
    {
      id: 'berries',
      label: (
        <>
          主浆果（<span className="num nw">{model.zones.inside.naturalFood.berries.count.typical} 丛</span>）
        </>
      ),
      metric: model.distances.siteBerriesFromTcTiles,
      scriptNote: <span className="num nw">≥ 12 格</span>,
    },
    {
      id: 'wood',
      label: (
        <>
          最近林缘（<span className="num nw">≥ 10 格</span>）
        </>
      ),
      metric: model.distances.siteWoodFromTcTiles,
      scriptNote: '零散林团（随机）',
    },
    {
      id: 'boar',
      label: (
        <>
          大型引猎（<span className="num nw">{model.zones.inside.naturalFood.boar.count.typical} 头</span>）
        </>
      ),
      metric: model.distances.siteBoarFromTcTiles,
      scriptNote: <span className="num nw">≥ 18 格</span>,
    },
  ];

  return (
    <section className="map-wb-section" aria-labelledby="map-open-ledgers-head" data-testid="map-open-ledgers">
      <div className="map-wb-section-head ds-row-wrap-between">
        <h4 id="map-open-ledgers-head" className="map-wb-section-title ds-row">
          <span className="ds-diamond" aria-hidden="true" />
          开放图物理行军与转矿参照账（2 组）
        </h4>
        <span className="map-wb-pill map-wb-pill-warn nw">直线下界 · 3 局 6 出生位实测</span>
      </div>

      <div className="map-ledgers-grid">
        {/* Card ①：双方 TC 间直线下界行军时间账 */}
        <section className="map-wb-card map-ledger-card ds-card ds-stack-md" aria-labelledby="map-open-travel-head" data-testid="map-open-travel-ledger">
          <div className="map-wb-card-head ds-row-wrap-between">
            <h5 id="map-open-travel-head" className="map-wb-card-title ds-row-sm ds-title-sm">
              <Icon name="footprints" className="ic map-wb-head-ic" />
              双方 TC 间直线下界行军时间账
            </h5>
            <span className="map-wb-pill map-wb-pill-good nw">.dat 移速 · {ageLabel}</span>
          </div>

          {scoutRow && (
            <div className="map-ledger-total-bar ds-row-wrap-between">
              <div>
                <div className="map-ledger-total-title">{scoutRow.name}单程直驱敌 TC</div>
                <div className="map-ledger-submeta map-scout-route ds-inline-sm">
                  <span>己方 TC 边缘</span>
                  <Icon name="arrow-right" className="ic map-wb-inline-ic" />
                  <span>敌方 TC 边缘</span>
                  {tcTilesCur !== null && (
                    <>
                      {' · '}
                      <span className="num nw">{tcTilesCur.toFixed(2)} 格</span>
                    </>
                  )}
                </div>
              </div>
              <div className="map-open-total-stack ds-stack-md">
                <div className="map-ledger-total-val num nw">{formatNumber(scoutRow.gameSec, 1)} 秒</div>
                <div className="map-ledger-submeta num nw">实时 {formatNumber(scoutRow.realSec, 1)} 秒</div>
              </div>
            </div>
          )}

          <ul className="map-open-travel-list ds-stack-md ds-list-reset" data-testid="map-open-travel-rows">
            {travelRows.map((row) => {
              const unit = core.unitById[row.unitId];
              return (
                <li key={row.unitId} className="map-open-travel-row ds-surface-2 ds-row-wrap-between" data-travel-unit={row.unitId}>
                  <div className="map-open-travel-unit ds-row">
                    {unit && <UnitIcon u={unit} />}
                    <div className="map-open-travel-name ds-stack-md">
                      <strong>{row.name}</strong>
                      <span className="note num nw">{formatNumber(row.speed, 2)} 格/秒</span>
                    </div>
                  </div>
                  <div className="map-open-travel-times ds-stack-md">
                    <span className="map-open-travel-main num nw">{formatNumber(row.gameSec, 1)} 秒</span>
                    <span className="note num nw">
                      实时 {formatNumber(row.realSec, 1)} 秒 · 区间 {formatNumber(row.minGameSec, 1)}–{formatNumber(row.maxGameSec, 1)} 秒
                    </span>
                  </div>
                </li>
              );
            })}
          </ul>

          {knightNote && (
            <p className="note map-ledger-foot-note" data-testid="map-open-knight-note">
              {knightNote}
            </p>
          )}

          {darkScoutRes?.status === 'known' && darkScoutRes.gameSeconds && darkScoutRes.realSeconds && darkScoutRes.outbound.effectiveSpeed !== null && (
            <p className="note map-ledger-foot-note">
              黑暗开局初始侦察参考（<span className="num nw">{formatNumber(darkScoutRes.outbound.effectiveSpeed, 2)} 格/秒</span>）：当前档单程{' '}
              <span className="num nw">{formatNumber(darkScoutRes.gameSeconds[seed], 1)} 秒</span>（实时{' '}
              <span className="num nw">{formatNumber(darkScoutRes.realSeconds[seed], 1)} 秒</span>）。
            </p>
          )}

          <p className="map-ledger-warn-note ds-row-sm ds-tone-warn">
            <Icon name="triangle-alert" className="ic map-wb-inline-ic" />
            <span>
              直线下界理论最快参考（按 <span className="num nw">3 局</span> TC 边缘 <span className="num nw">66.22 / 68.07 / 73.00 格</span>
              直算），不含树林、建筑、坡地与微操绕行。
            </span>
          </p>

          <div className="map-ledger-footer ds-row-wrap-between">
            <span className="note">经本页「复制分析链接」分享复现</span>
            {scoutId !== null && (
              <Link className="map-wb-deeplink" to={`/unit/${scoutId}`}>
                查看初始侦察百科
                <Icon name="external-link" className="ic map-wb-link-ic" />
              </Link>
            )}
          </div>
        </section>

        {/* Card ②：本侧采集与转矿直线下界参照账 */}
        <section className="map-wb-card map-ledger-card ds-card ds-stack-md" aria-labelledby="map-open-gather-head" data-testid="map-open-gather-ledger">
          <div className="map-wb-card-head ds-row-wrap-between">
            <h5 id="map-open-gather-head" className="map-wb-card-title ds-row-sm ds-title-sm">
              <Icon name="move-horizontal" className="ic map-wb-head-ic" />
              本侧采集与转矿直线下界参照账
            </h5>
            <span className="map-wb-pill map-wb-pill-link nw">实测 vs 脚本半径</span>
          </div>

          {relocRes?.status === 'known' && relocRes.gameSeconds && relocRes.realSeconds && relocRes.outbound.effectiveSpeed !== null && (
            <div className="map-ledger-total-bar ds-row-wrap-between">
              <div>
                <div className="map-ledger-total-title map-open-inline-label ds-inline-wrap">
                  <span>主金</span>
                  <Icon name="arrow-right" className="ic map-wb-inline-ic" />
                  <span>备用金村民单程转场下界</span>
                </div>
                <div className="map-ledger-submeta">
                  村民 <span className="num nw">{formatNumber(relocRes.outbound.effectiveSpeed, 2)} 格/秒</span>
                  {relocTilesCur !== null && (
                    <>
                      {' · '}
                      <span className="num nw">{relocTilesCur.toFixed(2)} 格</span>（{seedLabel}档）
                    </>
                  )}
                </div>
              </div>
              <div className="map-open-total-stack ds-stack-md">
                <div className="map-ledger-total-val num nw">{formatNumber(relocRes.gameSeconds[seed], 1)} 秒</div>
                <div className="map-ledger-submeta num nw">实时 {formatNumber(relocRes.realSeconds[seed], 1)} 秒</div>
              </div>
            </div>
          )}

          <div className="map-wb-table-wrap" tabIndex={0} aria-label="本侧采集与转矿直线下界参照表">
            <table className="map-wb-prov-table map-open-sticky-table" data-testid="map-open-gather-table">
              <thead>
                <tr>
                  <th>采集对象</th>
                  <th>{seedLabel}档（三档区间）</th>
                  <th>脚本最小距</th>
                </tr>
              </thead>
              <tbody>
                {gatherRows.map((row) => (
                  <tr key={row.id} data-gather-row={row.id}>
                    <td>{row.label}</td>
                    <td>{formatMeasuredCell(row.metric, seed)}</td>
                    <td>{row.scriptNote}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <p className="note map-ledger-foot-note">
            脚本最小距离按玩家出生点中心参数约束，而实测值为 TC（<span className="num nw">4×4</span>
            ）至矿/浆果占地边缘的最近欧氏直线下界，故实测边距通常小于脚本中心半径。
          </p>
          <p className="map-ledger-warn-note ds-row-sm ds-tone-warn">
            <Icon name="triangle-alert" className="ic map-wb-inline-ic" />
            <span>
              <span className="num nw">3 局 6 出生位</span>实测直线下界尚不足 <span className="num nw">30 局</span>
              以上多种子统计分位；可走路径与高地坡度保持未校准。
            </span>
          </p>
        </section>
      </div>

      {/* 底部常驻边界声明卡 */}
      <div className="map-wb-notice-bar is-status map-wb-scope-note ds-row" data-testid="map-wb-open-scope-note">
        <Icon name="info" className="ic map-wb-inline-ic" />
        <span>
          开放图模式专注{model.name} <span className="num nw">{model.matchSize}</span>{' '}
          物理尺度、开放地形拓扑、资源规则与几何距离时间账；不含玩法推演卡、开局推荐或 <span className="num nw">2v2–4v4</span> 多规模。
        </span>
      </div>
    </section>
  );
}
