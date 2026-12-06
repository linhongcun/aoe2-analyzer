/** 沙盘底部科学推演口径与未建模边界披露卡（issue 1953 · 零仿真引擎冷载导入）。 */
import { Icon } from '../../shared/ui/Icon';

export function SandboxScienceFooter() {
  return (
    <section className="sbx-science-footer" aria-labelledby="sbx-science-title" data-testid="sandbox-science-footer">
      <div className="sbx-science-head">
        <Icon name="info" />
        <h2 id="sbx-science-title">科学推演口径与未建模边界</h2>
      </div>
      <p>
        数据来源：<span className="num nw">DE {__DATA_SOURCES__.patch.build}</span> 固定 <span className="nw">.dat</span> · 仿真引擎：
        <span className="nw">buildSim</span> <span className="num nw">0.1 秒</span>确定性离散步长（模型{' '}
        <span className="num nw">m2-0.2</span>）与物理前提（离散交仓、营地完工门控、自然食物腐损）。
      </p>
      <p>
        客观边界：全部到达时刻与资源差值均由固定公式实算，不含主观评分或实战胜率预测；当前未建模外部骚扰干扰、以常规单{' '}
        <span className="nw">TC</span> 开局节奏为主、不含敌方微操 <span className="nw">AI</span>。
      </p>
    </section>
  );
}
