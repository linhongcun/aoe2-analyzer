/**
 * 板块四：物理模型来源与口径说明（默认折叠，issue 1867）。
 */
import type { MapPhysicalModel } from '../../../domain/mapModel';
import { getProvenanceBadgeMeta } from '../mapWorkbenchViewModel';

export interface MapProvenanceDetailsProps {
  readonly model: MapPhysicalModel;
}

export function MapProvenanceDetails({ model }: MapProvenanceDetailsProps) {
  const datBadge = getProvenanceBadgeMeta('dat_fixed');
  const rmsBadge = getProvenanceBadgeMeta('rms_script_bound');
  const estBadge = getProvenanceBadgeMeta('modeled_estimate');

  return (
    <details className="map-wb-provenance" data-testid="map-wb-provenance-details">
      <summary>物理模型来源与口径说明（含待客户端校准项与未建模变量）</summary>
      <div className="map-wb-table-wrap">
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
              <td>单位移速、攻城破口、施工耗时、圣物产出、建筑射程</td>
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
              <td>双基门距、敌墙外至内主金/主石实际可走距、城门至圣物分布、背靠树林切树深度</td>
              <td>
                <span className={`map-wb-pill map-wb-pill-${estBadge.tone} nw`}>{estBadge.label}</span>
              </td>
              <td>
                当前按 RMS
                放置半径推导三档区间（偏近/典型/偏远），未采样变量（如背林切树深度、矿点外溢比例、城门朝向）严格保留未知占位，待客户端多种子实测后更新校准。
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
    </details>
  );
}
