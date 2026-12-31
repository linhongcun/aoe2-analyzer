/** 单位 PK 单兵种页尾唯一完整模型说明（默认收起，保留 id="duel-model" 锚点）。 */
import type { KiteOptions } from '../../../domain/contactKite';
import type { Mode } from '../../../domain/duelState';
import { SIM2D_MAX_PER_SIDE } from '../../../domain/sim2d/types';
import { Icon } from '../../../shared/ui/Icon';
import { DATA_SOURCES } from '../../../shared/utils/dataInfo';
import { DUEL_COST_MODEL } from '../logic/trainingCostView';
import { KiteContactBoundary } from './KiteSummaryCard';

export type DuelModelResultKind = 'sim2d' | 'analytic-fallback' | 'static-fallback' | 'none';

export function DuelModelNote({
  formulaTitle,
  damageFormula,
  kiteOpt,
  mode,
  resultKind,
}: {
  formulaTitle: string;
  damageFormula: string;
  kiteOpt: KiteOptions | undefined;
  mode: Mode;
  resultKind: DuelModelResultKind;
}) {
  const build = DATA_SOURCES.patch?.build ?? '待确认';
  const isOne = mode === '1';
  const isAnalytic = resultKind === 'analytic-fallback';
  const isStatic = resultKind === 'static-fallback';
  const isSim2d = resultKind === 'sim2d';

  return (
    <details id="duel-model" className="duel-note ds-disclosure" data-t="duel-model">
      <summary>
        <span className="ds-disclosure-title">计算方法与未计入的机制</span>
        <Icon name="chevron-down" className="ic ds-disclosure-chevron" />
      </summary>
      <div className="duel-model-grid">
        <section className="duel-model-sec">
          <h2>伤害公式</h2>
          <p className="duel-model-formula">
            <span role="math" title={formulaTitle} aria-label={`${formulaTitle} ${damageFormula}`}>
              {damageFormula}
            </span>
          </p>
          <p>
            据 Fandom「Armor class」和 aoe2.rocks，按匹配的护甲类别计算。攻击方能无视护甲且目标不抵抗时，近战与穿刺护甲按{' '}
            <span className="num nw">0</span> 计。
          </p>
          <p>
            目标有额外伤害减免时，近战与穿刺之外的伤害先减去对应护甲，再按比例折减。合计最低{' '}
            <span className="num nw">1 点</span>。同型满额多弹丸每发最低 <span className="num nw">1 点</span>，再乘每轮发数。
          </p>
        </section>

        <section className="duel-model-sec">
          <h2>已计入的模拟项</h2>
          {isStatic ? (
            <p>本局为静态对照，仅比较静态攻防数值。</p>
          ) : isAnalytic ? (
            <p>本局使用快速解析。双方共用接敌周长，后排按移速绕侧补位。首轮实际攻击看起初出手人数，全场峰值看同时接敌人数的最大值。</p>
          ) : isOne ? (
            <>
              <p>碰撞数据有效且有常规普攻时，2D 单挑计入移动、碰撞、攻击前摇与弹道飞行。高地按固定高差和文明被动结算。</p>
              {isSim2d && <p>蓄力、护盾、光环和命中效果等特色机制，有适用项时见战果区「本场已计入特色机制」。</p>}
            </>
          ) : (
            <>
              <p>
                {resultKind === 'none' ? <>单侧 <span className="num nw">{SIM2D_MAX_PER_SIDE} 人</span>以内且符合条件时，</> : null}
                2D 仿真逐单位计算移动、碰撞、攻击前摇、弹道飞行与目标分散。高地按固定高差和文明被动结算，可选散阵{' '}
                <span className="num nw">2.0×</span> 错排或窄口 <span className="num nw">4.0 格</span>通道。
              </p>
              <p>
                计入溅射、践踏与穿透。标准远程溅射默认开启友伤，可关闭作对照。女真军事单位所受友伤{' '}
                <span className="num nw">-50%</span>。近战践踏与直线穿透不伤友军。
              </p>
              {isSim2d && <p>蓄力、护盾、光环和命中效果等特色机制，有适用项时见战果区「本场已计入特色机制」。</p>}
            </>
          )}
          <p>
            只有诸葛弩、钦察和研发弩箭匣的蜀步弓系延长周期。每支副箭增加 <span className="num nw">0.221667</span> 秒。钦察和蜀弩箭匣按诸葛弩的间隔估算，待实机复测。
          </p>
          <p>单挑静态对照和快速解析按整轮估算。2D 仿真逐箭释放，发射者阵亡后停止发射。</p>
          <p>本局实际贡献见『机制核算与边界』。</p>
          {kiteOpt && !isStatic && (
            <p>
              <KiteContactBoundary />
            </p>
          )}
        </section>

        <section className="duel-model-sec">
          <h2>未计入的机制与适用边界</h2>
          <p>
            碰撞半径、移速、攻击前摇与投射物速度取自 <span className="num nw">DE {build}</span>。单侧最多{' '}
            <span className="num nw">{SIM2D_MAX_PER_SIDE} 人</span>可运行 2D 仿真，超限自动回落快速解析。
          </p>
          <p>
            {isOne && !isAnalytic
              ? '单挑只有一个目标，践踏、溅射与穿透不触发副伤。自爆或无普通攻击时回落静态对照，不计高地。'
              : '快速解析按开阔平地共享接触面估算，不计高地、散阵、窄口、远程溅射友伤及 2D 专属机制。'}
          </p>
          <p>不模拟战中上下坡、僧侣招降与治疗、手动切换形态或微操躲箭。单兵种不计建筑攻防，请切换到混编查看。</p>
        </section>

        <section className="duel-model-sec">
          <h2>费用口径</h2>
          <p>{DUEL_COST_MODEL}</p>
        </section>
      </div>
    </details>
  );
}
