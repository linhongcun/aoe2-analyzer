import { useEffect } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Icon } from '../../../shared/ui/Icon';
import { useSuppressAnchorOnHistoryPop } from '../../../shared/utils/routeScrollOwner';
import {
  GEORGIANS_EN,
  REPAIR_ANCHOR,
  UGC_REPAIR_HREF,
  formatRepairDiscount,
  formatRepairPatch,
  repairCostFacts,
  type RepairCostFacts,
} from '../repairCost';

interface RepairUnavailableCiv {
  en: string;
}

/**
 * 建筑详情「适用说明」卡内的紧凑修复费用说明条；来源默认收起，异常态 fail-closed 单句降级。
 */
export function RepairCosts({
  facts,
  civ: currentCiv,
  unavailableCiv,
}: {
  facts?: RepairCostFacts;
  civ?: string | null;
  unavailableCiv?: RepairUnavailableCiv | null;
}) {
  const location = useLocation();
  const suppressAnchorOnHistoryPop = useSuppressAnchorOnHistoryPop();
  const data = facts ?? repairCostFacts();
  const patchLabel = formatRepairPatch(data.patch);
  const discount = data.georgians ? formatRepairDiscount(data.georgians.v) : null;
  const saxonRatePct =
    typeof data.saxonRepairRatePct === 'number' && Number.isInteger(data.saxonRepairRatePct) && data.saxonRepairRatePct > 0
      ? data.saxonRepairRatePct
      : null;
  const isNormal = patchLabel !== null && discount !== null && !data.otherRepairEffects;

  const isOwnGeorgians = currentCiv === GEORGIANS_EN;
  const isUnavailableGeorgians = !isOwnGeorgians && unavailableCiv?.en === GEORGIANS_EN;
  const isOtherCiv =
    !isOwnGeorgians && !isUnavailableGeorgians && (Boolean(currentCiv) || Boolean(unavailableCiv));

  useEffect(() => {
    if (suppressAnchorOnHistoryPop || location.hash !== `#${REPAIR_ANCHOR}`) return;
    let inner = 0;
    const outer = window.requestAnimationFrame(() => {
      inner = window.requestAnimationFrame(() => {
        document.getElementById(REPAIR_ANCHOR)?.scrollIntoView({ block: 'start' });
      });
    });
    return () => {
      window.cancelAnimationFrame(outer);
      if (inner) window.cancelAnimationFrame(inner);
    };
  }, [location.hash, suppressAnchorOnHistoryPop]);

  if (!isNormal) {
    return (
      <div className="bd-repair is-error" id={REPAIR_ANCHOR} role="group" aria-label="修复费用" data-t="repair-cost">
        <p className="bd-repair-error" role="alert" data-t="repair-cost-conflict">
          <strong className="bd-repair-title">修复费用</strong>与耗时暂未核实，不能按造价和工期推算，加成数据异常，已隐藏折扣。
        </p>
      </div>
    );
  }

  const tagLabel = isOwnGeorgians ? '本方具备' : '条件加成';
  const conditionLead = isOwnGeorgians
    ? '格鲁吉亚团队加成，仅修复费 '
    : isUnavailableGeorgians
      ? '需格鲁吉亚队友，仅修复费 '
      : isOtherCiv
        ? '有格鲁吉亚队友时，仅修复费 '
        : '己方或队友选格鲁吉亚，仅修复费 ';

  return (
    <div className="bd-repair" id={REPAIR_ANCHOR} role="group" aria-label="修复费用" data-t="repair-cost">
      <div className="bd-repair-main">
        <p className="bd-repair-lead" data-t="repair-cost-status">
          <strong className="bd-repair-title">修复费用</strong>与耗时暂未核实，不能按造价和工期推算。
        </p>
        <p className="bd-repair-cond" data-t="repair-cost-civ-banner">
          <span className={`bd-repair-tag${isOwnGeorgians ? ' is-own' : ''}`} data-t="repair-cost-tag">
            {tagLabel}
          </span>
          <span className="bd-repair-cond-text">
            {conditionLead}
            <strong className="bd-repair-factor num nw">{`${discount.delta}（${discount.factor}）`}</strong>
            {'，非造价的 '}
            <span className="num nw">{discount.costPct}</span>
          </span>
        </p>
      </div>
      <details className="bd-repair-source-details ds-disclosure" data-t="repair-cost-source">
        <summary>
          <span>说明与来源</span>
          <Icon name="chevron-down" className="ic ds-disclosure-chevron" />
        </summary>
        <div className="bd-repair-source-body" data-t="repair-cost-limits">
          <p>
            <strong className="bd-repair-source-k">外部参考</strong>
            建筑和攻城单位、船只的修复费用分开计算，各按造价的一定比例收取。
          </p>
          <p>
            <strong className="bd-repair-source-k">数据范围</strong>
            游戏数据未导出估算所需的基础比例、城镇中心和城门的特殊规则及修复速率。
          </p>
          <p>
            <strong className="bd-repair-source-k">团队加成</strong>
            {saxonRatePct !== null ? (
              <>
                已核实的格鲁吉亚团队加成只降低建筑修复费用，不改变造价或修复速度；撒克逊团队加成使修理工修复速率{' '}
                <span className="num nw">+{saxonRatePct}%</span>
                （含建筑、船只与攻城武器），只加快修复速度，不改变建筑修复总费用。
              </>
            ) : (
              '已核实的格鲁吉亚团队加成只降低建筑修复费用，不改变造价或修复速度。'
            )}
          </p>
          <div className="bd-repair-source-meta">
            <span className="bd-repair-patch num nw">{patchLabel}</span>
            <div className="bd-repair-links">
              <Link className="bd-repair-link" to={`/civ/${GEORGIANS_EN}`}>
                格鲁吉亚文明
              </Link>
              <a
                className="bd-repair-link"
                href={UGC_REPAIR_HREF}
                target="_blank"
                rel="noreferrer"
                aria-label="外部参考资料（新窗口打开）"
              >
                <span>外部参考资料</span>
                <Icon name="external-link" className="ic bd-repair-ext-ic" />
              </a>
            </div>
          </div>
        </div>
      </details>
    </div>
  );
}
