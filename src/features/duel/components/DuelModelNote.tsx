/** 单位 PK 底部近似模型说明（Issue 1456 从 Duel 抽离，严格保留 id="duel-model" 锚点）。 */
import { isChampiUnit } from '../../../domain/champiCounters';
import type { KiteOptions } from '../../../domain/contactKite';
import type { Mode } from '../../../domain/duelState';
import { Icon } from '../../../shared/ui/Icon';
import { DUEL_COST_MODEL } from '../logic/trainingCostView';
import { CONTACT_BOUNDARY } from './ContactSummary';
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
      。常规远程按命中率取期望伤害。目录准确度为 <span className="num nw">0%</span> 的特殊远程攻击按每击命中主目标估算。同型满额多弹丸单位按单发保底{' '}
      <span className="num nw">1</span> 伤害后再乘以每轮发数结算；含独立副弹丸、散射或溅射的多弹丸单位仍按单发主攻击估算并在结果区标注未计入。
      {kiteOpt ? (
        <KiteContactBoundary />
      ) : mode === '1' ? (
        <>
          <span className="num nw">1v1</span> 有有效碰撞数据时按一维接敌与射程先手模拟（自爆或无普攻单位降级为 <span className="num nw">t=0</span> 静态对照）；
          <span className="num nw">1v1</span>{' '}
          仅单一目标，近战践踏、远程溅射与直线穿透都不触发副伤；不含走位/风筝、地形高低差、冲锋攻击、多弹丸与蓄力的溅射和穿透、
          {isChampiUnit(unitIdA) || isChampiUnit(unitIdB) ? '未建模的独特/特殊效果未计入；已建模数值科技按实际选择计算。' : '特殊能力与独特科技（仅文本）。'}
        </>
      ) : (
        CONTACT_BOUNDARY
      )}
      {DUEL_COST_MODEL}
    </p>
  );
}
