/** 沙盘底部科学推演口径与未建模边界披露卡（issue 1953 / issue 1954 · 零仿真引擎冷载导入）。 */
import { Icon } from '../../shared/ui/Icon';

export function SandboxScienceFooter() {
  return (
    <section className="sbx-science-footer" aria-labelledby="sbx-science-title" data-testid="sandbox-science-footer">
      <div className="sbx-science-head">
        <Icon name="info" />
        <h2 id="sbx-science-title">科学推演口径与未建模边界</h2>
      </div>
      <p>
        已建模物理口径：基于固定 <span className="num nw">DE {__DATA_SOURCES__.patch.build}</span> <span className="nw">.dat</span> 与{' '}
        <span className="num nw">0.1 秒</span>离散步长个体农民状态机（模型 <span className="num nw">m2-0.2</span>），确定性核算离散交仓、自然食物腐损、停采躲{' '}
        <span className="nw">TC</span>（撤离、抵 <span className="nw">TC</span> 瞬时交仓守恒、驻留与返岗）及主金被压转次金（双站点独立营地门控、
        <span className="num nw">56 文明</span>同源投放建筑费用与建速、等木自动开工零负库存、竞技场墙外三金独立矿耗）。
      </p>
      <p>
        距离来源层级：阿拉伯半岛 <span className="num nw">1v1</span> 副金（<span className="num nw">17.03–19.42 格</span>）与主金至备用金转场（
        <span className="num nw">20.1–32.14 格</span>）取自录像实测直线下界，三金（<span className="num nw">28 格</span>）取自{' '}
        <span className="nw">Arabia.rms</span> 脚本请求半径；竞技场 <span className="num nw">1v1</span> 次金（
        <span className="num nw">12–13 格</span>）与墙外三金（<span className="num nw">26–27 格</span>）取自 <span className="nw">Arena.rms</span>{' '}
        脚本请求半径（非实走距）；通用标准陆图默认次金回 <span className="nw">TC</span> 为基准主金 <span className="num nw">+5 格</span>
        情景输入；未提供实测转场距时由正交几何公式估算；全部距离支持 <span className="num nw">1–60 格</span>显式覆写。
      </p>
      <p>
        未建模边界：全部到达时刻与资源差值均由确定性公式实算，不含敌方兵力路径与微操拉扯、农民血量与阵亡击杀、地形障碍绕行、敲钟全图误招、警戒解除后主金二次回迁、亚美尼亚/格鲁吉亚原主金骡车免费迁徙、胜率预测及中前期多{' '}
        <span className="nw">TC</span> 纵深扩张。
      </p>
    </section>
  );
}
