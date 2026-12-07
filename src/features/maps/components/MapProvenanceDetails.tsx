/**
 * 板块四：物理模型来源与口径说明（默认折叠，Issue 1867 / Issue 1908 / Issue 1952）。
 * 1v1 维持既有 4 行来源 + 12 行距离口径对照表零回归；
 * 2v2–4v4 动态读取当档排位录像号、脚本约束、当前角色全部 spatialRoutes（2 位小数三档与逐槽样本）及背金样本，
 * 并在 <=767px 通过 .map-wb-dist-table 首列 sticky 冻结防止横滑丢行标题。
 */
import type { ReactNode } from 'react';
import type { DistanceMeasurementBasis, DistanceMetric, MapPhysicalModel, MapPlayerRole } from '../../../domain/mapModelTypes';
import { getSpatialRoutes } from '../../../domain/mapSpatial';
import { extractModelReplayMatchId } from '../mapSpatialUi';
import { formatNumber, getDistanceBasisMeta, getProvenanceBadgeMeta } from '../mapWorkbenchFormat';
import { MapOpenProvenanceDetails } from './MapOpenProvenanceDetails';

export interface MapProvenanceDetailsProps {
  readonly model: MapPhysicalModel;
  readonly role?: MapPlayerRole;
}

interface DistanceBasisRow {
  readonly id: string;
  readonly route: string;
  readonly basis: DistanceMeasurementBasis | 'mixed' | 'unknown';
  readonly range: ReactNode;
  readonly evidence: ReactNode;
}

function formatTierTriplet(metric: DistanceMetric, decimals: number): ReactNode {
  if (metric.status !== 'known') return '待校准';
  const { min, typical, max } = metric.range;
  const fmt = (n: number) => (decimals > 0 ? n.toFixed(decimals) : formatNumber(n, 0));
  return (
    <span className="num nw">
      {fmt(min)} / {fmt(typical)} / {fmt(max)} 格
    </span>
  );
}

function formatSampleValues(metric: DistanceMetric): string | null {
  if (metric.status !== 'known' || !metric.samples?.directions.length) return null;
  return metric.samples.directions.map((d) => d.tiles.toFixed(2)).join(' / ');
}

function build1v1DistanceRows(model: MapPhysicalModel): readonly DistanceBasisRow[] {
  const d = model.distances;
  const backRef = model.backGoldReference;
  const gateWallSamples = formatSampleValues(d.ownGateToEnemyGateTiles);
  const gateOnlySamples = formatSampleValues(d.ownGateToEnemyGateOnlyTiles);
  const farRelicSamples = formatSampleValues(d.ownGateToRelicFarthestTiles);
  const tcGateRange = d.tcToOwnGateTiles.status === 'known' ? d.tcToOwnGateTiles.range : null;
  const gateWallRange = d.ownGateToEnemyGateTiles.status === 'known' ? d.ownGateToEnemyGateTiles.range : null;
  const mainGoldRange = d.mainGoldToWallTiles.status === 'known' ? d.mainGoldToWallTiles.range : null;

  return [
    {
      id: 'script-wall-radius',
      route: '出生点至预建石墙',
      basis: 'rms_script_radius',
      range: <span className="num nw">{formatNumber(model.topology.scriptWallRadiusTiles.value, 0)} 格</span>,
      evidence: `${model.rmsAnchor.scriptFile.split('/').pop() ?? 'Arena.rms'} ${model.rmsAnchor.scriptVersion} 脚本生成半径参数，不等同于实际可走步行距离。`,
    },
    {
      id: 'script-relic-min',
      route: '出生点至圣物',
      basis: 'rms_script_radius',
      range: <span className="num nw">≥ {formatNumber(model.zones.center.relicMinDistanceFromPlayerTiles, 0)} 格</span>,
      evidence: (
        <>
          includes/relics.inc 请求全图 <span className="num nw">{model.zones.center.relicCount} 件</span>圣物距玩家出生点{' '}
          <span className="num nw">≥ {formatNumber(model.zones.center.relicMinDistanceFromPlayerTiles, 0)} 格</span>。
        </>
      ),
    },
    {
      id: 'gate-to-enemy-wall',
      route: '己方最近城门至最近敌方前墙或城门',
      basis: 'straight_line_lower_bound',
      range: formatTierTriplet(d.ownGateToEnemyGateTiles, 0),
      evidence: (
        <>
          两局（<span className="num nw">525588965</span>、<span className="num nw">525563805</span>）4 方向直线下界：
          <span className="num nw">{gateWallSamples ?? '34.00 / 34.00 / 40.05 / 40.79'} 格</span>（不含绕行）。
        </>
      ),
    },
    {
      id: 'gate-to-enemy-gate-only',
      route: '己方最近城门至最近敌方城门',
      basis: 'straight_line_lower_bound',
      range: formatTierTriplet(d.ownGateToEnemyGateOnlyTiles, 0),
      evidence: (
        <>
          两局 4 方向直线下界：<span className="num nw">{gateOnlySamples ?? '34.00 / 34.00 / 44.72 / 44.72'} 格</span>（不含绕行）。
        </>
      ),
    },
    {
      id: 'gate-to-farthest-relic',
      route: '己方最近城门至全图最远圣物（5 件）',
      basis: 'straight_line_lower_bound',
      range: formatTierTriplet(d.ownGateToRelicFarthestTiles, 0),
      evidence: (
        <>
          两局 4 方向直线下界：<span className="num nw">{farRelicSamples ?? '38.95 / 41.05 / 53.85 / 61.33'} 格</span>（每件取最近己门，不含绕行）。
        </>
      ),
    },
    {
      id: 'tc-to-own-gate',
      route: '己方城镇中心至己方城门',
      basis: 'scenario_estimate',
      range: formatTierTriplet(d.tcToOwnGateTiles, 0),
      evidence: (
        <>
          基于 <span className="num nw">{formatNumber(model.topology.scriptWallRadiusTiles.value, 0)} 格</span>脚本墙半径与常规折算，未含多种子实走采样。
        </>
      ),
    },
    {
      id: 'tc-to-enemy-wall',
      route: '己方城镇中心至最近敌方前墙或城门（拍堡行军）',
      basis: 'mixed',
      range: formatTierTriplet(d.ownTcToEnemyWallTiles, 0),
      evidence: (
        <>
          严格等于 TC 至己门（
          <span className="num nw">
            {tcGateRange ? `${formatNumber(tcGateRange.min, 0)} / ${formatNumber(tcGateRange.typical, 0)} / ${formatNumber(tcGateRange.max, 0)} 格` : '—'}
          </span>
          ）+ 己门至敌墙/门（
          <span className="num nw">
            {gateWallRange
              ? `${formatNumber(gateWallRange.min, 0)} / ${formatNumber(gateWallRange.typical, 0)} / ${formatNumber(gateWallRange.max, 0)} 格`
              : '—'}
          </span>
          ）。
        </>
      ),
    },
    {
      id: 'workshop-to-enemy-wall',
      route: '前线攻城武器厂至敌方前墙',
      basis: 'scenario_estimate',
      range: formatTierTriplet(d.forwardWorkshopToEnemyWallTiles, 0),
      evidence: '假设前线攻城武器厂落于中场偏前安全位置，实际落点随对局变化。',
    },
    {
      id: 'gate-to-nearest-relic',
      route: '己方最近城门至近侧圣物',
      basis: 'scenario_estimate',
      range: formatTierTriplet(d.ownGateToRelicNearestTiles, 0),
      evidence: (
        <>
          由圣物距出生点 <span className="num nw">≥ {formatNumber(model.zones.center.relicMinDistanceFromPlayerTiles, 0)} 格</span>扣除{' '}
          <span className="num nw">{formatNumber(model.topology.scriptWallRadiusTiles.value, 0)} 格</span>墙半径推导近侧单程情景区间。
        </>
      ),
    },
    {
      id: 'gate-to-median-relic',
      route: '己方最近城门至中位圣物',
      basis: 'scenario_estimate',
      range: formatTierTriplet(d.ownGateToRelicMedianTiles, 0),
      evidence: '由中场轴向中位区域几何推导单程情景区间，未含多局种子采样。',
    },
    {
      id: 'front-gold-to-wall',
      route: '前金：最近金矿格至主金前方石墙内缘',
      basis: 'scenario_estimate',
      range: formatTierTriplet(d.mainGoldToWallTiles, 0),
      evidence: (
        <>
          仅适用前金（叠 <span className="num nw">{model.topology.wallThicknessTiles} 格</span>墙后净距{' '}
          <span className="num nw">
            {mainGoldRange
              ? `${formatNumber(mainGoldRange.min + model.topology.wallThicknessTiles, 0)} / ${formatNumber(mainGoldRange.typical + model.topology.wallThicknessTiles, 0)} / ${formatNumber(mainGoldRange.max + model.topology.wallThicknessTiles, 0)} 格`
              : '—'}
          </span>
          ），按贴主金前方最近石墙外缘判定。
        </>
      ),
    },
    {
      id: 'back-gold-to-wall',
      route: '背金：最近金矿格至石墙',
      basis: 'unknown',
      range: '待校准',
      evidence: backRef ? (
        <>
          对局 <span className="num nw">{backRef.sample.matchId}</span> {backRef.sample.playerLabelZh}（<span className="num nw">1 局 1 家</span>）：距最近侧墙{' '}
          <span className="num nw">{backRef.sample.nearestSideWallTiles.toFixed(2)} 格</span>、距朝敌前门墙段{' '}
          <span className="num nw">{backRef.sample.enemyFacingGateWallTiles.toFixed(2)} 格</span>（隔{' '}
          <span className="num nw">{backRef.wallThicknessTiles} 格</span>
          墙为{' '}
          <span className="num nw">
            {backRef.sample.nearestSideWallAcrossTiles.toFixed(2)} / {backRef.sample.enemyFacingGateWallAcrossTiles.toFixed(2)} 格
          </span>
          ）；多局分布待校准。
        </>
      ) : (
        '背金距墙的多局分布待校准。'
      ),
    },
  ];
}

function buildTeamDistanceRows(model: MapPhysicalModel, role: MapPlayerRole): readonly DistanceBasisRow[] {
  const d = model.distances;
  const backRef = model.backGoldReference;
  const goldSamples = model.goldPositionSamples;
  const matchId = extractModelReplayMatchId(model);
  const roleRoutes = getSpatialRoutes(model, { role });
  const mainGoldRange = d.mainGoldToWallTiles.status === 'known' ? d.mainGoldToWallTiles.range : null;

  const rows: DistanceBasisRow[] = [
    {
      id: 'script-wall-radius',
      route: '出生点至预建石墙 / 名义出生环',
      basis: 'rms_script_radius',
      range: (
        <span className="num nw">
          {formatNumber(model.topology.scriptWallRadiusTiles.value, 0)} 格
          {model.teamLayout.nominalSpawnRingRadiusTiles !== undefined ? ` / 环 ${formatNumber(model.teamLayout.nominalSpawnRingRadiusTiles, 2)} 格` : ''}
        </span>
      ),
      evidence: (
        <>
          {model.rmsAnchor.scriptFile.split('/').pop() ?? 'Arena.rms'} {model.rmsAnchor.scriptVersion} 请求墙半径{' '}
          <span className="num nw">{formatNumber(model.topology.scriptWallRadiusTiles.value, 0)} 格</span>
          {model.teamLayout.nominalSpawnRingRadiusTiles !== undefined ? (
            <>
              、名义出生环半径 <span className="num nw">{formatNumber(model.teamLayout.nominalSpawnRingRadiusTiles, 2)} 格</span>
            </>
          ) : null}
          ；不等同于实走距离。
        </>
      ),
    },
    {
      id: 'script-relic-min',
      route: '出生点至中场圣物（脚本约束）',
      basis: 'rms_script_radius',
      range: <span className="num nw">≥ {formatNumber(model.zones.center.relicMinDistanceFromPlayerTiles, 0)} 格</span>,
      evidence: (
        <>
          全图 <span className="num nw">{model.zones.center.relicCount} 件</span>圣物距玩家{' '}
          <span className="num nw">≥ {formatNumber(model.zones.center.relicMinDistanceFromPlayerTiles, 0)} 格</span>
          {model.zones.center.relicTempMinSpacingTiles !== undefined ? (
            <>
              ，同批临时间距 <span className="num nw">{formatNumber(model.zones.center.relicTempMinSpacingTiles, 2)} 格</span>
            </>
          ) : null}
          {model.zones.center.relicMinEdgeDistanceTiles !== undefined ? (
            <>
              ，最小距图边 <span className="num nw">{formatNumber(model.zones.center.relicMinEdgeDistanceTiles, 2)} 格</span>
            </>
          ) : null}
          。
        </>
      ),
    },
  ];

  for (const route of roleRoutes) {
    const dirs = route.metric.status === 'known' ? (route.metric.samples?.directions ?? []) : [];
    const sampleDetail = dirs
      .map((item) => {
        const pair = item.fromSlot && item.toSlot ? (item.toSlot === 'relic' ? item.fromSlot : `${item.fromSlot}至${item.toSlot}`) : item.labelZh;
        return `${pair} ${item.tiles.toFixed(2)}`;
      })
      .join(' / ');
    rows.push({
      id: `spatial-${route.routeId}`,
      route: route.labelZh,
      basis: route.metric.status === 'known' ? (route.metric.measurementBasis ?? 'straight_line_lower_bound') : 'unknown',
      range: formatTierTriplet(route.metric, 2),
      evidence: (
        <>
          {matchId ? (
            <>
              对局 <span className="num nw">{matchId}</span>（<span className="num nw">1 局</span>单局样本，未多种子校准）直线下界：
            </>
          ) : (
            '单局样本直线下界：'
          )}
          {sampleDetail ? <span className="num nw">{sampleDetail} 格</span> : route.metric.provenance.summary}（不含绕行）。
        </>
      ),
    });
  }

  rows.push(
    {
      id: 'tc-to-own-gate',
      route: '己方城镇中心至己方城门',
      basis: 'scenario_estimate',
      range: formatTierTriplet(d.tcToOwnGateTiles, 0),
      evidence: (
        <>
          基于 <span className="num nw">{formatNumber(model.topology.scriptWallRadiusTiles.value, 0)} 格</span>脚本墙半径折算，未含多种子实走采样。
        </>
      ),
    },
    {
      id: 'front-gold-to-wall',
      route: '前金：最近金矿格至主金前方石墙内缘',
      basis: 'scenario_estimate',
      range: formatTierTriplet(d.mainGoldToWallTiles, 0),
      evidence: (
        <>
          仅适用前金（叠 <span className="num nw">{model.topology.wallThicknessTiles} 格</span>墙后净距{' '}
          <span className="num nw">
            {mainGoldRange
              ? `${formatNumber(mainGoldRange.min + model.topology.wallThicknessTiles, 0)} / ${formatNumber(mainGoldRange.typical + model.topology.wallThicknessTiles, 0)} / ${formatNumber(mainGoldRange.max + model.topology.wallThicknessTiles, 0)} 格`
              : '—'}
          </span>
          ）。{goldSamples?.axisNoteZh ?? ''}
        </>
      ),
    },
    {
      id: 'workshop-to-enemy-wall',
      route: '敌前线攻城武器厂至我方前墙（防守位）',
      basis: d.forwardWorkshopToEnemyWallTiles.status === 'known' ? (d.forwardWorkshopToEnemyWallTiles.measurementBasis ?? 'scenario_estimate') : 'unknown',
      range: formatTierTriplet(d.forwardWorkshopToEnemyWallTiles, 2),
      evidence:
        d.forwardWorkshopToEnemyWallTiles.status === 'unknown'
          ? d.forwardWorkshopToEnemyWallTiles.reason
          : d.forwardWorkshopToEnemyWallTiles.provenance.summary,
    },
    {
      id: 'back-gold-to-wall',
      route: '背金：最近金矿格至石墙',
      basis: 'unknown',
      range: '待校准',
      evidence: backRef ? (
        <>
          对局 <span className="num nw">{backRef.sample.matchId}</span> {backRef.sample.playerLabelZh}（<span className="num nw">1 局 1 家</span>）：距最近侧墙{' '}
          <span className="num nw">{backRef.sample.nearestSideWallTiles.toFixed(2)} 格</span>、距朝敌前门墙段{' '}
          <span className="num nw">{backRef.sample.enemyFacingGateWallTiles.toFixed(2)} 格</span>（隔{' '}
          <span className="num nw">{backRef.wallThicknessTiles} 格</span>
          墙为{' '}
          <span className="num nw">
            {backRef.sample.nearestSideWallAcrossTiles.toFixed(2)} / {backRef.sample.enemyFacingGateWallAcrossTiles.toFixed(2)} 格
          </span>
          ）；多局分布待校准。
        </>
      ) : (
        '背金距墙的多局分布待校准。'
      ),
    },
  );

  return rows;
}

export function MapProvenanceDetails({ model, role }: MapProvenanceDetailsProps) {
  if (model.topology.enclosedKind === 'open') {
    return <MapOpenProvenanceDetails model={model} />;
  }
  const datBadge = getProvenanceBadgeMeta('dat_fixed');
  const rmsBadge = getProvenanceBadgeMeta('rms_script_bound');
  const estBadge = getProvenanceBadgeMeta('modeled_estimate');
  const isTeamSize = model.matchSize !== '1v1';
  const effectiveRole: MapPlayerRole = role ?? model.teamLayout.defaultRole;
  const matchId = extractModelReplayMatchId(model);
  const distanceRows = isTeamSize ? buildTeamDistanceRows(model, effectiveRole) : build1v1DistanceRows(model);

  return (
    <details className="map-wb-provenance" data-testid="map-wb-provenance-details">
      <summary>物理模型来源与口径说明（含待客户端校准项与未建模变量）</summary>
      <div className="map-wb-table-wrap" tabIndex={0} aria-label="物理模型来源与口径说明表">
        <table className="map-wb-prov-table">
          <thead>
            <tr>
              <th>数据项</th>
              <th>口径分类</th>
              <th>固定来源与边界说明</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>{isTeamSize ? '单位移速、建筑射程与科技加成' : '单位移速、攻城破口、施工耗时、圣物产出、建筑射程'}</td>
              <td>
                <span className={`map-wb-pill map-wb-pill-${datBadge.tone} nw`}>{datBadge.label}</span>
              </td>
              <td>固定版本 DE 188329（empires2_x2_p1.dat），经站内同源引擎实时推导。</td>
            </tr>
            <tr>
              <td>
                <span className="num nw">
                  {model.topology.widthTiles} × {model.topology.heightTiles} 格
                </span>
                尺寸、<span className="num nw">{model.topology.scriptWallRadiusTiles.value} 格</span>墙半径、三分区矿块数、
                <span className="num nw">{model.zones.center.relicCount}</span> 圣物 ≥
                <span className="num nw">{model.zones.center.relicMinDistanceFromPlayerTiles} 格</span>
              </td>
              <td>
                <span className={`map-wb-pill map-wb-pill-${rmsBadge.tone} nw`}>{rmsBadge.label}</span>
              </td>
              <td>
                Steam 官方 {model.rmsAnchor.scriptFile} {model.rmsAnchor.scriptVersion} 与 includes/*.inc 生成参数；自然食物毛量未扣腐败。
              </td>
            </tr>
            <tr>
              <td>
                {isTeamSize
                  ? `${model.matchSize} 同角色空间路段直线下界、敌墙外至内主金/主石情景距离、背金样本`
                  : '城门到敌墙与圣物的路程、敌墙外至内主金/主石距离、背靠树林切树深度'}
              </td>
              <td>
                <span className={`map-wb-pill map-wb-pill-${estBadge.tone} nw`}>{estBadge.label}</span>
              </td>
              <td>
                {isTeamSize
                  ? `全部 ${model.matchSize} 空间距离取自 DE 188329 单局排位录像（对局 ${matchId ?? '—'}，sampleMatchCount = 1，未经多种子校准），三档对应本局同角色最小/中位/最大直线下界，不含绕行；背林切树深度、矿点外溢与城内总木量维持未校准占位。`
                  : '三档按直线下界或情景估算给出（逐项见下表），都不是实走距离；未采样变量（如背林切树深度、矿点外溢比例、城门朝向、背金距墙）保留未知占位，待客户端多种子实测后更新校准。'}
              </td>
            </tr>
            <tr>
              <td>未建模实战变量</td>
              <td>
                <span className="map-wb-pill map-wb-pill-neutral nw">边界声明</span>
              </td>
              <td>林线缺口、坡地高差伤害加成、村民堵路微操、建筑寻路遮挡与极端随机种子均未计入理论秒数。</td>
            </tr>
          </tbody>
        </table>
      </div>

      <h4 className="map-wb-dist-table-head ds-title-sm">
        {isTeamSize
          ? `距离口径对照（${model.matchSize} ${effectiveRole === 'pocket' ? '内家' : '边家'} · 偏近 / 典型 / 偏远）`
          : '距离口径对照（偏近 / 典型 / 偏远）'}
      </h4>
      <div className="map-wb-table-wrap" tabIndex={0} aria-label="距离口径对照表">
        <table className="map-wb-prov-table map-wb-dist-table" data-testid="map-distance-basis-table">
          <thead>
            <tr>
              <th>路段（起点至终点）</th>
              <th>口径</th>
              <th>三档</th>
              <th>依据</th>
            </tr>
          </thead>
          <tbody>
            {distanceRows.map((row) => {
              const badge = getDistanceBasisMeta(row.basis);
              return (
                <tr key={row.id} data-dist-row={row.id}>
                  <td>{row.route}</td>
                  <td>
                    <span className={`map-wb-pill map-wb-pill-${badge.tone} nw`}>{badge.label}</span>
                  </td>
                  <td>{row.range}</td>
                  <td>{row.evidence}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="note map-wb-dist-table-note">
        {isTeamSize ? (
          <>
            直线下界取 <span className="num nw">DE 188329</span> 单场 <span className="num nw">{model.matchSize}</span> 竞技场排位录像（对局{' '}
            <span className="num nw">{matchId ?? '—'}</span>，<span className="num nw">1 局</span>
            样本、未经多种子校准）开局对象的占地边缘间距，只是几何下界，不含绕行，也不是跨种子分位数。待采满 <span className="num nw">30 局</span>
            以上同版随机种子后，再按分位数重定三档并给出可走距离。
          </>
        ) : (
          <>
            直线下界取 <span className="num nw">DE 188329</span> 两场 <span className="num nw">1v1</span> 竞技场录像（对局{' '}
            <span className="num nw">525588965</span>、<span className="num nw">525563805</span>
            ）开局对象的占地边缘间距，只是几何下界，不含绕行，也不是多局分布。待采满 <span className="num nw">30 局</span>
            以上同版随机种子后，再按分位数重定三档并给出可走距离。
          </>
        )}
      </p>
    </details>
  );
}
