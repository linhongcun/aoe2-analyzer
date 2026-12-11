/** 单位 PK 底部近似模型说明（Issue 1456 / Issue 2016，严格保留 id="duel-model" 锚点）。 */
import { isChampiUnit } from '../../../domain/champiCounters';
import type { KiteOptions } from '../../../domain/contactKite';
import type { Mode } from '../../../domain/duelState';
import { SIM2D_MAX_PER_SIDE } from '../../../domain/sim2d/types';
import { Icon } from '../../../shared/ui/Icon';
import { DUEL_COST_MODEL } from '../logic/trainingCostView';
import { KiteContactBoundary } from './KiteSummaryCard';

export function DuelModelNote({
  formulaTitle,
  damageFormula,
  kiteOpt,
  mode,
  unitIdA,
  unitIdB,
}: {
  formulaTitle: string;
  damageFormula: string;
  kiteOpt: KiteOptions | undefined;
  mode: Mode;
  unitIdA: number;
  unitIdB: number;
}) {
  return (
    <p className="note duel-note" id="duel-model">
      <Icon name="triangle-alert" className="ic warn" />
      近似模型：
      <span role="math" title={formulaTitle} aria-label={`${formulaTitle} ${damageFormula}`}>
        {damageFormula}
      </span>
      （来源：Fandom「Armor class」、aoe2.rocks 伤害计算）。攻击方带「无视护甲」且目标不抵抗时，近战、穿刺护甲按 <span className="num nw">0</span>{' '}
      计。目标带「额外伤害减免」时，近战、穿刺之外的每类伤害先按同类相减再按比例折减，合计后仍最低为 <span className="num nw">1</span>
      。同型满额多弹丸单位按单发保底 <span className="num nw">1</span> 伤害后再乘以每轮发数结算；在 2D
      逐单位仿真中已实算高频特色战斗机制（近战蓄力、保加利亚阵亡下马、战斗回血、撕裂护甲、击杀成长、独立副弹丸/风琴炮散射、躲箭盾、混编胡斯派战车后排{' '}
      <span className="num nw">50%</span>{' '}
      远程减伤、编队与英雄光环、充能近战格挡盾与近战伤害反弹、命中状态特效、伤员/低血/阵亡动态状态、陆战充能远程爆发与火绳枪追踪提速），其余未建模机制及超限回落解析时暂未计入的项均在结果区逐条标注。
      {kiteOpt ? (
        <KiteContactBoundary />
      ) : mode === '1' ? (
        <>
          <span className="num nw">1v1</span> 有有效碰撞与常规普攻时运行确定性 2D
          逐单位仿真（支持高地坡度及鞑靼/格鲁吉亚被动；自爆或无普攻单位回落静态对照且暂不计高地）；
          <span className="num nw">1v1</span> 仅单一目标，近战践踏、远程溅射与直线穿透都不触发副伤；不含僧侣招降/治疗、建筑攻防（防御建筑与驻军请在混编模式体验）、战中切形态与微操躲箭，
          {isChampiUnit(unitIdA) || isChampiUnit(unitIdB)
            ? '未建模的独特/特殊效果未计入；已建模数值科技按实际选择计算。'
            : '未建模特殊能力与仅文本科技另行提示。'}
        </>
      ) : (
        <>
          单侧 <span className="num nw">{SIM2D_MAX_PER_SIDE} 人</span>以内运行 2D 逐单位仿真（默认开阔平地，支持高地坡度含鞑靼/格鲁吉亚被动、散阵{' '}
          <span className="num nw">2.0×</span> 错排与窄口 <span className="num nw">4.0 格</span>
          通道；含碰撞挤压、攻击前摇、弹道飞行、目标分散与空间范围溅射/践踏/穿透；标准远程溅射默认开启真实友军误伤及女真军事单位{' '}
          <span className="num nw">-50%</span> 减免，可于页面切换关闭对照，近战践踏与直线穿透免友伤；单侧超{' '}
          <span className="num nw">{SIM2D_MAX_PER_SIDE} 人</span>
          自动回落快速解析引擎且不计高地、散阵、窄口与友军误伤）。不含战中上下坡移位、僧侣招降/治疗、箭塔/城堡建筑攻防（防御建筑与驻军请在混编模式体验）、战中切形态与微操躲箭，适合对比方案趋势。
        </>
      )}
      {DUEL_COST_MODEL}
    </p>
  );
}
