/** 详情页资源核心三格（主金/主石/圣物）与单家基础开局四格（TC/村民或散民/斥候/墙门）共享原语。 */
import type { ReactNode } from 'react';
import type { MapCalibrationState } from '../../../domain/mapCalibrationSummary';
import { formatMapInt } from '../../../domain/mapMetricFormat';
import type { DistanceTier, MapHerdPresetId, MapPhysicalModel, MapPlayerRole, MapSpatialRouteId, MapZoneResourceSummary } from '../../../domain/mapModelTypes';
import { resolveMapSandboxGuidance } from '../mapSandboxMeta';

export function MapResourceCoreSummary({ model, zoneSummary }: { readonly model: MapPhysicalModel; readonly zoneSummary: MapZoneResourceSummary }) {
  const isNomad = Boolean(model.nomadProfile) || model.startingAssets.townCenterCount === 0;
  const mainGoldCluster = zoneSummary.inside.gold.clusters[0];
  const mainStoneCluster = zoneSummary.inside.stone.clusters[0];
  const mainGoldTiles = mainGoldCluster?.tiles ?? 0;
  const mainGoldPerTile = zoneSummary.inside.gold.perTileAmount;
  const mainGoldNominal = mainGoldTiles * mainGoldPerTile;
  const mainStoneTiles = mainStoneCluster?.tiles ?? 0;
  const mainStonePerTile = zoneSummary.inside.stone.perTileAmount;
  const mainStoneNominal = mainStoneTiles * mainStonePerTile;
  const scriptMinRadius = mainGoldCluster?.requestedRadiusFromPlayer?.min;

  return (
    <div className="map-res-core ds-stack-md" data-testid="map-resource-core-summary">
      <div className="map-res-core-head">
        <span className="map-wb-pill map-wb-pill-neutral nw">脚本请求 · 名义储量</span>
        <span className="map-res-core-note">
          {isNomad ? '分母是有效落城观测数。全岛人均资源不能当作自家存量。' : '脚本请求不保证实际生成，储量按固定数据折算。'}
        </span>
      </div>

      {!isNomad && (
        <div className="map-res-core-grid">
          <div className="map-res-core-card ds-subcard">
            <span className="map-res-core-label">主金 · 每家</span>
            <strong className="num nw">{formatMapInt(mainGoldNominal)} 金</strong>
            <span className="map-res-core-sub">
              <span className="num nw">{mainGoldTiles} 块</span> × <span className="num nw">{formatMapInt(mainGoldPerTile)}</span> 名义合计
            </span>
          </div>
          <div className="map-res-core-card ds-subcard">
            <span className="map-res-core-label">主石 · 每家</span>
            <strong className="num nw">{formatMapInt(mainStoneNominal)} 石</strong>
            <span className="map-res-core-sub">
              <span className="num nw">{mainStoneTiles} 块</span> × <span className="num nw">{formatMapInt(mainStonePerTile)}</span> 名义合计
            </span>
          </div>
          <div className="map-res-core-card ds-subcard">
            <span className="map-res-core-label">圣物 · 公共区域</span>
            <strong className="num nw">{formatMapInt(zoneSummary.center.relicCount)} 件</strong>
            <span className="map-res-core-sub">
              全图按 <span className="num nw">{model.matchSize}</span> 脚本请求
            </span>
          </div>
        </div>
      )}

      {!isNomad && typeof scriptMinRadius === 'number' && Number.isFinite(scriptMinRadius) && (
        <p className="note map-res-radius-note">
          主金距玩家的脚本最小距离为 <span className="num nw">{formatMapInt(scriptMinRadius)} 格</span>，不代表实际步距。
        </p>
      )}
    </div>
  );
}

interface MapBaseOpeningGridProps {
  readonly model: MapPhysicalModel;
  readonly role?: MapPlayerRole;
  readonly route?: MapSpatialRouteId | null;
  readonly seed?: DistanceTier;
  readonly herd?: MapHerdPresetId;
  readonly calibrationState: MapCalibrationState;
}

const Nw = ({ children }: { readonly children: ReactNode }) => <span className="nw">{children}</span>;

function openingScopeSuffix(model: MapPhysicalModel, calibrationState: MapCalibrationState): ReactNode {
  if (model.mapId === 'black-forest') {
    if (calibrationState === 'calibrated') {
      return '可按偏近、典型或偏远的可走距离试算开局。';
    }
    return calibrationState === 'rms_only'
      ? '暂无同版录像，暂不提供林道试算。'
      : '未满 30 局，沙盘仅按样本中位值试算。';
  }
  if (model.mapId === 'nomad') return '从散民汇合、建城算到首名新训村民，外环可捕鱼，但试算不含后续经济、船坞或渔船。';
  return '支持完整开局方案，可结合文明看差异。';
}

export function MapBaseOpeningGrid({ model, role, route, seed, herd, calibrationState }: MapBaseOpeningGridProps) {
  const isNomad = Boolean(model.nomadProfile) || model.startingAssets.townCenterCount === 0;
  const isForestChoke = model.topology.enclosedKind === 'forest_choke';
  const hasPresetWallAndGate = model.startingAssets.initialPresetWall && model.startingAssets.initialPresetGate;
  const wallText = hasPresetWallAndGate ? '预建石墙与城门' : isForestChoke ? '无预建墙门' : '无预置墙门';
  const wallQualifier =
    model.topology.enclosedKind === 'open' ? '开放地形' : isForestChoke ? '树海分隔，林间隘口需自行封堵' : hasPresetWallAndGate ? '城门朝向中场' : null;
  const guidance = resolveMapSandboxGuidance({ mapId: model.mapId, mapName: model.name, size: model.matchSize, role, route, seed, herd, calibrationState });
  const canUseSandbox = Boolean(guidance.href && guidance.actionLabel);
  const scopeText: ReactNode = canUseSandbox ? (
    model.matchSize === '1v1' ? (
      <>
        <Nw>1v1</Nw> 沙盘{openingScopeSuffix(model, calibrationState)}
      </>
    ) : (
      <>
        <Nw>{model.matchSize}</Nw> 仅查资料，试算需改用 <Nw>1v1</Nw>，{openingScopeSuffix(model, calibrationState)}
      </>
    )
  ) : (
    guidance.description
  );

  return (
    <section id="sec-opening" className="map-wb-section map-opening-section" aria-labelledby="map-opening-head" data-testid="map-opening-section">
      <div className="map-wb-section-head ds-row-wrap-between">
        <h2 id="map-opening-head" className="map-wb-section-title ds-row" tabIndex={-1}>
          <span className="ds-diamond" aria-hidden="true" />
          开局条件
        </h2>
        <span className="note map-opening-head-note">每家基础开局 · 按地图脚本，未计文明特例。</span>
      </div>
      <dl className="map-opening-grid">
        <div className="map-opening-cell ds-subcard">
          <dt>城镇中心</dt>
          <dd>
            <span className="num nw">{formatMapInt(model.startingAssets.townCenterCount)} 座</span>
          </dd>
        </div>
        <div className="map-opening-cell ds-subcard">
          <dt>{isNomad ? '散民' : '村民'}</dt>
          <dd>
            <span className="num nw">{formatMapInt(model.startingAssets.baseVillagerCount)} 名</span>
          </dd>
          {isNomad && <dd className="map-opening-sub">随机分散</dd>}
        </div>
        <div className="map-opening-cell ds-subcard">
          <dt>初始斥候</dt>
          <dd>
            <span className="num nw">{formatMapInt(model.startingAssets.scoutCount)} 名</span>
          </dd>
        </div>
        <div className="map-opening-cell ds-subcard">
          <dt>预置墙门</dt>
          <dd>{wallText}</dd>
          {wallQualifier && <dd className="map-opening-sub">{wallQualifier}</dd>}
        </div>
      </dl>
      <p className="map-opening-scope" data-testid="map-opening-sandbox-scope">
        {scopeText}
      </p>
    </section>
  );
}
