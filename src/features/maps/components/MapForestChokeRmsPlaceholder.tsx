/**
 * 黑森林 1v1 极端 0 局静态 RMS 约束占位卡（Issue 1997，态 C）。
 * 严禁编造实测数值或灰显 1v1 规模按钮；诚实披露 2026-09-16 退池原因并提供一键切回已满校准 4v4 边家主按钮。
 */
import { getMapPhysicalModel } from '../../../data/mapModels';
import { resolveMapCalibrationSummary, type MapCalibrationSummary } from '../../../domain/mapCalibrationSummary';
import { formatMapInt } from '../../../domain/mapMetricFormat';
import type { MapPhysicalModel } from '../../../domain/mapModelTypes';
import { Icon } from '../../../shared/ui/Icon';

interface MapForestChokeRmsPlaceholderProps {
  readonly model: MapPhysicalModel;
  readonly calibration: MapCalibrationSummary;
  readonly onSwitchTo4v4: () => void;
}

export function MapForestChokeRmsPlaceholder({ model, calibration, onSwitchTo4v4 }: MapForestChokeRmsPlaceholderProps) {
  const model4v4 = getMapPhysicalModel(model.mapId, '4v4');
  const cal4v4 = model4v4 ? resolveMapCalibrationSummary(model4v4) : null;
  const n4Text = cal4v4 && cal4v4.sampleMatchCount > 0 ? `${formatMapInt(cal4v4.sampleMatchCount)} 局排位实测` : '团战满校准档';
  const insideGoldTiles = model.zones.inside.gold.clusters.map((c) => c.tiles).join(' + ');
  const insideStoneTiles = model.zones.inside.stone.clusters.reduce((sum, c) => sum + c.tiles, 0);

  return (
    <section className="map-wb-card map-bf-rms-placeholder ds-card ds-stack-md" data-testid="map-bf-rms-placeholder">
      <div className="map-wb-card-head ds-row-wrap-between">
        <h4 className="map-wb-card-title ds-row-sm ds-title-sm">
          <Icon name="info" className="ic map-wb-head-ic" />
          <span className="map-bf-rms-title-text">
            黑森林 <span className="num nw">{model.matchSize}</span> 暂无 <span className="nw">DE {calibration.dataBuild}</span> 实测录像样本（
            <span className="num nw">0 局</span>）
          </span>
        </h4>
        <span className="map-wb-pill map-wb-pill-neutral nw">仅 {calibration.scriptFile} 静态约束</span>
      </div>

      <p className="note map-bf-rms-desc">
        Black Forest 1v1 自 <span className="num nw">2026-09-16</span> 起未入 1v1 排位地图池；本页严守同版{' '}
        <span className="nw">DE {calibration.dataBuild}</span>、无 RMS mod 与不编造数据的诚实口径，当前未检出符合标准设置的 2 人局录像，故不渲染 2D
        树海实测拓扑与隘口分位，下方仅保留官方脚本静态三分区资源账本。
      </p>

      <div>
        <button type="button" className="map-bf-switch-4v4-btn" data-testid="map-bf-switch-4v4-btn" onClick={onSwitchTo4v4}>
          <Icon name="arrow-left" className="ic map-wb-inline-ic" />
          <span>
            切回已满校准的 <span className="num nw">4v4</span> 边家视图（<span className="num nw">{n4Text}</span>）
          </span>
        </button>
      </div>

      <div className="map-bf-rms-grid">
        <div className="map-bf-rms-item ds-subcard ds-stack-md">
          <span className="map-wb-label">尺寸与树海分隔</span>
          <strong className="num nw">
            {model.topology.widthTiles} × {model.topology.heightTiles} 格（极小）
          </strong>
          <span className="map-stat-kv-sub">无预建石墙与城门，树海自然分隔两家空地，允许概率生成内陆小池塘（岸鱼）。</span>
        </div>
        <div className="map-bf-rms-item ds-subcard ds-stack-md">
          <span className="map-wb-label">林道步距与隘口宽</span>
          <strong>未采样（0 局）</strong>
          <span className="map-stat-kv-sub">待同版 DE {calibration.dataBuild} 标准 2 人局样本补齐后自动点亮 2D 拓扑与分位统计。</span>
        </div>
        <div className="map-bf-rms-item ds-subcard ds-stack-md">
          <span className="map-wb-label">{calibration.scriptFile} 固定资源约束</span>
          <strong className="num nw">
            主副金 {insideGoldTiles} 块 · 主石 {insideStoneTiles} 块 · {model.zones.center.relicCount} 圣物
          </strong>
          <span className="map-stat-kv-sub">标准开局 1 TC、3 村民、1 斥候与 8 羊 / 7 牛牲畜变体，详情见下方资源账本。</span>
        </div>
      </div>
    </section>
  );
}
