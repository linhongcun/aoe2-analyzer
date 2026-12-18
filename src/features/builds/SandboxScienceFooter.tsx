/** 沙盘底部单行默认折叠模型说明（issue 2004 / issue 2005 冻结共享契约 · 零仿真引擎冷载导入）。 */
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
          <strong>计算依据：</strong>
          基于固定 <span className="num nw">DE {__DATA_SOURCES__.patch.build}</span> 游戏数据确定性推算村民采集、交仓、建造、自然食物腐损、外部骚扰停工及多{' '}
          <span className="nw">TC</span> 自动扩田、补房和增营，所有到达时刻与分民均由当前参数实时计算，同一版本下结果完全一致。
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
        </p>
        <p>
          <strong>回仓距离：</strong>
          无营地时按地图站距回城镇中心，未设站距时按走距估算。有营地后，走距只调整摆位松紧，以 <span className="num nw">4 格</span>为基准，不再叠加地图站距。
        </p>
        <p>
          <strong>营地分流：</strong>
          同一营地人多时，外侧村民回仓更慢。新营地完工后，同工种村民均匀分流。只有剩余时间内预计能收回造价和停采损失时，才会增建。
        </p>
        <p>
          <strong>交仓限制：</strong>
          每座采矿场、每座聚落或每辆骡车只服务一个工种。骡车不收浆果，同一片果丛多建磨坊也不会增加采集位置。
        </p>
        <p>
          <strong>未包含内容：</strong>
          不含敌方兵力路径与拉扯战损、地形障碍绕行、超过 <span className="num nw">3 座 TC</span> 或超过 <span className="num nw">35 分钟</span>
          的后帝王战局，也不做对局胜率预测。暂未计入林线后退及就近补建伐木场、骡车贴林前移和多圈农田的走距差异。
        </p>
      </div>
    </details>
  );
}
