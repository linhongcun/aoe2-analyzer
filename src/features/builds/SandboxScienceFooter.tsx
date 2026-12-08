/** 沙盘底部科学推演口径与未建模边界披露卡（issue 1953 / issue 1954 / issue 1955 / issue 1995 · 零仿真引擎冷载导入）。 */
import { getMapPhysicalModel } from '../../data/mapModels';
import { resolveMapCalibrationSummary } from '../../domain/mapCalibrationSummary';
import { formatMapTiles1 } from '../../domain/mapMetricFormat';
import { Icon } from '../../shared/ui/Icon';

export function SandboxScienceFooter() {
  const arabiaModel = getMapPhysicalModel('arabia', '1v1');
  const arabiaCal = arabiaModel ? resolveMapCalibrationSummary(arabiaModel) : null;
  const arabiaSec = arabiaModel?.distances.secondaryGoldFromTcTiles;
  const arabiaReloc = arabiaModel?.distances.mainGoldToSecondaryGoldTiles;
  const arabiaCalibrated = arabiaCal?.state === 'calibrated' && arabiaSec?.status === 'known';
  const arenaModel = getMapPhysicalModel('arena', '1v1');
  const arenaCal = arenaModel ? resolveMapCalibrationSummary(arenaModel) : null;
  const arenaSec = arenaModel?.distances.secondaryGoldFromTcTiles;
  const arenaReloc = arenaModel?.distances.mainGoldToSecondaryGoldTiles;
  const arenaCalibrated = arenaCal?.state === 'calibrated' && arenaSec?.status === 'known';
  return (
    <section className="sbx-science-footer ds-subcard ds-text2-xs" aria-labelledby="sbx-science-title" data-testid="sandbox-science-footer">
      <div className="sbx-science-head ds-row">
        <Icon name="info" />
        <h2 id="sbx-science-title">科学推演口径与未建模边界</h2>
      </div>
      <p>
        已建模物理口径：基于固定 <span className="num nw">DE {__DATA_SOURCES__.patch.build}</span> <span className="nw">.dat</span> 与{' '}
        <span className="num nw">0.1 秒</span>离散步长个体农民状态机（模型 <span className="num nw">m2-0.2</span>），确定性核算离散交仓、自然食物腐损、停采躲{' '}
        <span className="nw">TC</span>（撤离、抵 <span className="nw">TC</span> 瞬时交仓守恒、驻留与返岗）、主金被压转次金（双站点独立营地门控、
        <span className="num nw">56 文明</span>同源投放建筑费用与建速、等木自动开工零负库存、竞技场墙外三金独立矿耗），以及中前期多{' '}
        <span className="nw">TC</span> 两段式纵深推演（<span className="num nw">12–30 分钟</span>、帝王可至 <span className="num nw">35 分钟</span>
        ；动态入池、实建新农田、并发 <span className="num nw">2 座</span>自动房、主 <span className="nw">TC</span> 研究不阻塞副 <span className="nw">TC</span>{' '}
        产农、库曼封建双 <span className="nw">TC</span> 与磨坊农田容量完工刻生效）。
      </p>
      <p>
        距离来源层级：
        {arabiaCalibrated && arabiaCal && arabiaSec?.status === 'known' ? (
          <>
            阿拉伯半岛 <span className="num nw">1v1</span> 基地采集、副金（
            <span className="num nw">
              {formatMapTiles1(arabiaSec.range.min)}–{formatMapTiles1(arabiaSec.range.max)} 格
            </span>
            ）
            {arabiaReloc?.status === 'known' && (
              <>
                与主金至备用金转场（
                <span className="num nw">
                  {formatMapTiles1(arabiaReloc.range.min)}–{formatMapTiles1(arabiaReloc.range.max)} 格
                </span>
                ）
              </>
            )}
            取自 <span className="num nw">{arabiaCal.sampleMatchCount} 局</span> <span className="nw">DE {arabiaCal.dataBuild}</span> 排位录像实测分位，三金（
            <span className="num nw">28 格</span>）取自 <span className="nw">Arabia.rms</span> 脚本请求半径；
          </>
        ) : (
          <>
            阿拉伯半岛 <span className="num nw">1v1</span> 副金与主金至备用金转场取自同版录像实测直线下界，三金（<span className="num nw">28 格</span>）取自{' '}
            <span className="nw">Arabia.rms</span> 脚本请求半径；
          </>
        )}
        {arenaCalibrated && arenaCal && arenaSec?.status === 'known' ? (
          <>
            竞技场 <span className="num nw">1v1</span> 墙内采集、次金（
            <span className="num nw">
              {formatMapTiles1(arenaSec.range.min)}–{formatMapTiles1(arenaSec.range.max)} 格
            </span>
            ）
            {arenaReloc?.status === 'known' && (
              <>
                与主金至次金转场（
                <span className="num nw">
                  {formatMapTiles1(arenaReloc.range.min)}–{formatMapTiles1(arenaReloc.range.max)} 格
                </span>
                ）
              </>
            )}
            取自 <span className="num nw">{arenaCal.sampleMatchCount} 局</span> <span className="nw">DE {arenaCal.dataBuild}</span> 排位录像实测分位，墙外三金回{' '}
            <span className="nw">TC</span>（<span className="num nw">26–27 格</span>）沿用 <span className="nw">Arena.rms</span> 脚本请求半径（距外墙与己门见地图工作台实测）；
          </>
        ) : (
          <>
            竞技场 <span className="num nw">1v1</span> 次金（
            <span className="num nw">12–13 格</span>）与墙外三金（<span className="num nw">26–27 格</span>）取自 <span className="nw">Arena.rms</span>{' '}
            脚本请求半径（非实走距）；
          </>
        )}
        通用标准陆图默认次金回 <span className="nw">TC</span> 为基准主金 <span className="num nw">+5 格</span>
        情景输入；未提供实测转场距时由正交几何公式估算；全部距离支持 <span className="num nw">1–60 格</span>显式覆写。
      </p>
      <p>
        未建模边界：全部到达时刻、三层宏观账本与交叉反超均由确定性公式实算，不含敌方兵力路径与微操拉扯、战损阵亡、自动交战、地形障碍绕行、敲钟全图误招、警戒解除后主金二次回迁、亚美尼亚/格鲁吉亚原主金骡车免费迁徙、超过{' '}
        <span className="num nw">3 座 TC</span> 或超过 <span className="num nw">35 分钟</span>的后帝王战局及胜率预测。
      </p>
    </section>
  );
}
