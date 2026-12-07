/**
 * 板块三子组件：② 破石墙 / 拆城门时间账（issue 1867）。
 * 严守 440/280/1904 零错误攻城深链、动态读取移速/造价与守方墙血警示去重加前缀（R2 P2-3）。
 */
import { Link } from 'react-router-dom';
import { simulateBuilding } from '../../../domain/buildingSim';
import type { BreachLedgerResult, MapAnalysisContext } from '../../../domain/mapAnalysis';
import type { MapPhysicalModel } from '../../../domain/mapModelTypes';
import { AGE_ZH } from '../../../domain/ratings';
import { UnitIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import type { MapAnalysisState, MapWorkbenchActions } from '../mapWorkbenchContract';
import { buildSafeSiegeLink, dedupeDefenderCaveats, formatCostCompact, formatNumber, formatSeedLabel, selectDisplayBreachRows } from '../mapWorkbenchViewModel';

export interface MapBreachLedgerCardProps {
  readonly model: MapPhysicalModel;
  readonly analysisCtx: Readonly<Required<MapAnalysisContext>>;
  readonly state: MapAnalysisState;
  readonly breachWall: readonly BreachLedgerResult[];
  readonly breachGate: readonly BreachLedgerResult[];
  readonly actions: MapWorkbenchActions;
}

function unitClassifier(unitId: number): string {
  if (unitId === 1744 || unitId === 1746) return '头';
  if (unitId === 36) return '门';
  if (unitId === 331 || unitId === 1942) return '架';
  return '台';
}

export function MapBreachLedgerCard({ model, analysisCtx, state, breachWall, breachGate, actions }: MapBreachLedgerCardProps) {
  const { core, simCtx } = analysisCtx;
  const seedLabel = formatSeedLabel(state.seed);
  const workshopDistMetric = model.distances.forwardWorkshopToEnemyWallTiles;
  const workshopDistTiles = workshopDistMetric.status === 'known' ? workshopDistMetric.range[state.seed] : null;
  const wallBldg = core.buildingById[117];
  const gateBldg = core.buildingById[487];
  const wallFeudalHp = wallBldg ? Math.round(simulateBuilding(simCtx, wallBldg, '', 2, new Set()).hp) : 1080;
  const wallCastleHp = wallBldg ? Math.round(simulateBuilding(simCtx, wallBldg, '', 3, new Set()).hp) : 1800;
  const gateFeudalHp = gateBldg ? Math.round(simulateBuilding(simCtx, gateBldg, '', 2, new Set()).hp) : 1650;
  const gateCastleHp = gateBldg ? Math.round(simulateBuilding(simCtx, gateBldg, '', 3, new Set()).hp) : 2750;
  const isFeudal = state.age === 2;
  const displayRows = selectDisplayBreachRows(breachWall, breachGate, state.age, core.unitById);
  const caveats = dedupeDefenderCaveats([...breachWall, ...breachGate], core.buildingById);

  return (
    <section className="map-wb-card map-ledger-card ds-card ds-stack-md" aria-labelledby="map-ledger-breach-head" data-testid="map-ledger-breach">
      <div className="map-wb-card-head ds-row-wrap-between">
        <h5 id="map-ledger-breach-head" className="map-wb-card-title ds-row-sm ds-title-sm">
          <Icon name="swords" className="ic map-wb-head-ic" />
          破石墙 / 拆城门时间账
        </h5>
        <span className="map-wb-pill map-wb-pill-good nw">目标：{AGE_ZH[state.age] ?? '城堡时代'}</span>
      </div>

      <div className="map-breach-hp-bar ds-inset ds-stack-md ds-text2-xs">
        <div className="map-breach-hp-row ds-row-wrap">
          <span>石墙：</span>
          <span className={isFeudal ? 'map-breach-hp-active' : undefined}>
            <span className="num nw">{formatNumber(wallFeudalHp, 0)} HP</span>（封建）
          </span>
          <Icon name="arrow-right" className="ic map-wb-inline-ic" />
          <span className={!isFeudal ? 'map-breach-hp-active' : undefined}>
            <span className="num nw">{formatNumber(wallCastleHp, 0)} HP</span>（城堡/帝王）
          </span>
        </div>
        <div className="map-breach-hp-row ds-row-wrap">
          <span>城门：</span>
          <span className={isFeudal ? 'map-breach-hp-active' : undefined}>
            <span className="num nw">{formatNumber(gateFeudalHp, 0)} HP</span>（封建）
          </span>
          <Icon name="arrow-right" className="ic map-wb-inline-ic" />
          <span className={!isFeudal ? 'map-breach-hp-active' : undefined}>
            <span className="num nw">{formatNumber(gateCastleHp, 0)} HP</span>（城堡/帝王）
          </span>
        </div>
      </div>

      <p className="map-breach-route ds-row-wrap ds-text2-xs">
        行军起点：前线攻城武器厂 <Icon name="arrow-right" className="ic map-wb-inline-ic" /> 敌方前墙 · {seedLabel}{' '}
        <span className="num nw">{workshopDistTiles !== null ? `${formatNumber(workshopDistTiles, 0)} 格` : '待补'}</span>（情景估算）
      </p>

      {displayRows.length === 0 ? (
        <div className="map-wb-warn-box" data-testid="map-breach-empty-feudal">
          <p>当前文明在封建时代无常规攻城破墙单位（仅库曼在封建时代提前解锁攻城锤），不生成无效攻城工具链接。</p>
          <button type="button" className="map-wb-action-btn ds-surface" onClick={() => actions.switchAge(3)}>
            切至城堡时代查看破墙方案
          </button>
        </div>
      ) : (
        <div className="map-breach-list ds-stack-md">
          {displayRows.map((row) => {
            const unit = core.unitById[row.unitId];
            const travelSec = row.wall.travel?.gameSeconds?.[state.seed] ?? null;
            if (row.kind === 'supported') {
              const wallLink = buildSafeSiegeLink(row.wall);
              const gateLink = buildSafeSiegeLink(row.gate);
              const wallTotal = row.wall.totalSeconds?.[state.seed] ?? null;
              const gateTotal = row.gate?.totalSeconds?.[state.seed] ?? null;
              return (
                <div key={row.unitId} className="map-breach-item ds-surface ds-stack-md" data-breach-unit={row.unitId}>
                  <div className="map-breach-item-head ds-row-wrap-between">
                    <span className="map-breach-unit-name ds-row-sm">
                      {unit && <UnitIcon u={unit} />}
                      <strong>
                        <span className="num nw">
                          {row.wall.count} {unitClassifier(row.unitId)}
                        </span>
                        {row.unitZh}
                      </strong>
                    </span>
                    <span className="map-wb-pill map-wb-pill-good nw">.dat 实算</span>
                  </div>
                  <p className="map-breach-line">
                    行军 <span className="num nw">{travelSec !== null ? `${formatNumber(travelSec, 1)} 秒` : '待补'}</span>
                    {' · 破石墙 '}
                    <span className="num nw">{row.wall.breachSeconds !== null ? `${formatNumber(row.wall.breachSeconds, 1)} 秒` : '—'}</span>
                    {wallTotal !== null && (
                      <>
                        （合计 <span className="num nw">{formatNumber(wallTotal, 1)} 秒</span>）
                      </>
                    )}
                  </p>
                  {row.gate && row.gate.breachSeconds !== null && (
                    <p className="map-breach-line">
                      拆城门 <span className="num nw">{formatNumber(row.gate.breachSeconds, 1)} 秒</span>
                      {gateTotal !== null && (
                        <>
                          （合计 <span className="num nw">{formatNumber(gateTotal, 1)} 秒</span>）
                        </>
                      )}
                      {' · 造价 '}
                      <span className="num nw">{formatCostCompact(row.wall.totalTrainingCost)}</span>
                    </p>
                  )}
                  <p className="note map-breach-scope">{row.wall.costScopeNote}</p>
                  {(wallLink || gateLink) && (
                    <div className="map-breach-links ds-wrap">
                      {wallLink && (
                        <Link className="map-wb-deeplink" to={wallLink}>
                          在攻城计算器复算石墙
                          <Icon name="external-link" className="ic map-wb-link-ic" />
                        </Link>
                      )}
                      {gateLink && (
                        <Link className="map-wb-deeplink" to={gateLink}>
                          复算城门
                          <Icon name="external-link" className="ic map-wb-link-ic" />
                        </Link>
                      )}
                    </div>
                  )}
                </div>
              );
            }

            if (row.kind === 'mangonel_unavailable') {
              return (
                <div key={row.unitId} className="map-breach-item is-muted ds-surface ds-stack-md" data-breach-unit={row.unitId}>
                  <div className="map-breach-item-head ds-row-wrap-between">
                    <span className="map-breach-unit-name ds-row-sm">
                      {unit && <UnitIcon u={unit} />}
                      <strong>{row.unitZh}</strong>
                    </span>
                    <span className="map-wb-pill map-wb-pill-neutral nw">本文明不可训练</span>
                  </div>
                  <p className="note map-breach-line">当前文明科技树不可训练轻型投石车，不推算拆墙用时。</p>
                </div>
              );
            }

            const badgeText = row.kind === 'mangonel_unsupported' ? '规则未核实' : '破口暂不推算';
            const badgeCls = row.kind === 'mangonel_unsupported' ? 'map-wb-pill-warn' : 'map-wb-pill-neutral';
            return (
              <div key={row.unitId} className="map-breach-item is-muted ds-surface ds-stack-md" data-breach-unit={row.unitId}>
                <div className="map-breach-item-head ds-row-wrap-between">
                  <span className="map-breach-unit-name ds-row-sm">
                    {unit && <UnitIcon u={unit} />}
                    <strong>{row.unitZh}</strong>
                  </span>
                  <span className={`map-wb-pill ${badgeCls} nw`}>{badgeText}</span>
                </div>
                <p className="map-breach-line">
                  单价 <span className="num nw">{formatCostCompact(row.wall.unitCost?.cost)}</span>
                  {' · 移速 '}
                  <span className="num nw">{row.wall.effectiveSpeed !== null ? `${formatNumber(row.wall.effectiveSpeed, 2)} 格/秒` : '—'}</span>
                  {' · 行军 '}
                  <span className="num nw">{travelSec !== null ? `${formatNumber(travelSec, 1)} 秒` : '待补'}</span>
                </p>
                {row.wall.reason && <p className="note map-breach-line">{row.wall.reason}</p>}
                <div className="map-breach-links ds-wrap">
                  <Link className="map-wb-deeplink" to={`/unit/${row.unitId}`}>
                    查看{row.unitZh}百科
                    <Icon name="external-link" className="ic map-wb-link-ic" />
                  </Link>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {caveats.length > 0 && (
        <ul className="map-breach-caveats ds-stack-md ds-list-reset ds-tone-warn" data-testid="map-breach-defender-caveats">
          {caveats.map((item) => (
            <li key={item.key}>
              <Icon name="triangle-alert" className="ic map-wb-inline-ic" />
              <span>
                <strong>{item.targetLabel}：</strong>
                {item.caveat.message}
              </span>
            </li>
          ))}
        </ul>
      )}

      <p className="note map-ledger-foot-note">目标血量按对手时代；爆破兵与投石车系绝不输出会被改写或未核实的攻城深链。</p>
    </section>
  );
}
