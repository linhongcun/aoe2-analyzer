/** 沙盘底部单行默认折叠模型说明（Issue 2004 / Issue 2005 / Issue 2388 冻结共享契约 · 零仿真引擎冷载导入）。 */
import { getMapPhysicalModel } from '../../data/mapModels';
import { resolveMapCalibrationSummary } from '../../domain/mapCalibrationSummary';
import { formatMapTiles1 } from '../../domain/mapMetricFormat';
import { Icon } from '../../shared/ui/Icon';

export function SandboxScienceFooter() {
  const arabiaModel = getMapPhysicalModel('arabia', '1v1');
  const arabiaCal = arabiaModel ? resolveMapCalibrationSummary(arabiaModel) : null;
  const arabiaSec = arabiaModel?.distances.secondaryGoldFromTcTiles;
  const arabiaCalibrated = arabiaCal?.state === 'calibrated' && arabiaSec?.status === 'known';

  const arenaModel = getMapPhysicalModel('arena', '1v1');
  const arenaCal = arenaModel ? resolveMapCalibrationSummary(arenaModel) : null;
  const arenaSec = arenaModel?.distances.secondaryGoldFromTcTiles;
  const arenaCalibrated = arenaCal?.state === 'calibrated' && arenaSec?.status === 'known';

  return (
    <details className="sbx-model-note" data-testid="sandbox-science-footer">
      <summary className="sbx-model-note-head">
        <Icon name="info" />
        <strong>模型说明</strong>
        <span className="sbx-model-note-sub">
          DE <span className="num nw">{__DATA_SOURCES__.patch.build}</span> · 确定性经济模拟与边界
        </span>
        <Icon name="chevron-down" className="ic sbx-fold-chevron" />
      </summary>
      <div className="sbx-model-note-body">
        <p>
          <strong>固定游戏数据：</strong>
          建筑费用、工期和文明加成取自 <span className="num nw">DE {__DATA_SOURCES__.patch.build}</span>。玛雅木材耐久为{' '}
          <span className="num nw">1.15 倍</span>，工作率系数为 <span className="num nw">0.87</span>。林线后退一层需要多采回{' '}
          <span className="num nw">15%</span> 的木材。
        </p>
        <p>
          <strong>地图距离：</strong>
          {arabiaCalibrated && arabiaCal && arabiaSec?.status === 'known' ? (
            <>
              阿拉伯半岛 <span className="num nw">1v1</span> 取自 <span className="num nw">{arabiaCal.sampleMatchCount} 局</span>实测统计（副金约{' '}
              <span className="num nw">
                {formatMapTiles1(arabiaSec.range.min)}–{formatMapTiles1(arabiaSec.range.max)} 格
              </span>
              ）；
            </>
          ) : (
            <>
              阿拉伯半岛 <span className="num nw">1v1</span> 取自同版录像实测下界；
            </>
          )}
          {arenaCalibrated && arenaCal && arenaSec?.status === 'known' ? (
            <>
              竞技场 <span className="num nw">1v1</span> 取自 <span className="num nw">{arenaCal.sampleMatchCount} 局</span>实测统计（次金约{' '}
              <span className="num nw">
                {formatMapTiles1(arenaSec.range.min)}–{formatMapTiles1(arenaSec.range.max)} 格
              </span>
              ）。
            </>
          ) : (
            <>
              竞技场 <span className="num nw">1v1</span> 取自脚本约束区间。
            </>
          )}
          通用陆图按默认走距估算。有营地后，走距只调整摆位松紧，以 <span className="num nw">4 格</span>为基准，不再叠加地图站距。
        </p>
        <p>
          <strong>分流估算：</strong>
          同一营地人多时，外侧村民回仓更慢。新营地完工后，同工种村民均匀分流。每座采矿场、每座聚落或每辆骡车只服务一个工种。骡车不收浆果，同一片果丛多建磨坊也不会增加采集位置。
        </p>
        <p>
          <strong>林线估算：</strong>
          按林区分别累计从树上采走的木材。每消耗 <span className="num nw">600 木</span>，单程多走 <span className="num nw">1 格</span>，最多增加{' '}
          <span className="num nw">6 格</span>。补建伐木场或木区聚落只刷新这片林区，旧址退出分流。伐木骡车可前移，不花资源，本区伐木暂停{' '}
          <span className="num nw">4.1–5 秒</span>，时长随推车科技变化。矿区骡车不参与。
        </p>
        <p>
          <strong>农田估算：</strong>
          每座城镇中心、磨坊、大庄园或食物聚落可就近接收首圈 <span className="num nw">8 块</span>田，二圈 <span className="num nw">12 块</span>
          田单程多走 <span className="num nw">3 格</span>，其余归三圈，多走 <span className="num nw">6 格</span>
          。新交存点完工后从下一趟起重新分配。伐木、采矿或已退出分流的聚落都不扩首圈，骡车也不扩首圈。
        </p>
        <p>
          <strong>自动建造与前移：</strong>
          先留足补房和续田用木。预计在剩余时间内能收回造价和停采损失时，才会增营、刷新或前移。延展期间也可为外圈农田补建交存点。
        </p>
        <p>
          <strong>文明差异：</strong>
          高棉农田直接入库，外圈也不用回仓。仍计田内走动、工作率降低 <span className="num nw">5%</span> 和每块田{' '}
          <span className="num nw">0.40 食/秒</span>的供给上限。高棉不会为外圈农田自动补磨坊。波兰大庄园能扩首圈，农田即时收获未计入。契丹牧场按通用农田近似。撒克逊人建成资源点的赠资 <span className="num nw">+35 食</span>、<span className="num nw">+10 石</span> 未计入沙盘。吴建成军事建筑或码头的赠资 <span className="num nw">+55 食</span> 未计入沙盘。
        </p>
        <p>
          <strong>模拟边界：</strong>
          同版本、同条件得出相同结果。采集、交仓、建造、自然食物腐损和骚扰停工按模型推算。团队加成默认不计。不含敌方兵力路径与拉扯战损、地形障碍绕行、超过{' '}
          <span className="num nw">3 座 TC</span> 或超过 <span className="num nw">35 分钟</span>的后帝王战局，也不做对局胜率预测。
        </p>
      </div>
    </details>
  );
}
