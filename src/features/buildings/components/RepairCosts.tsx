import { useEffect, useState, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { civByEn } from '../../../data';
import { Icon } from '../../../shared/ui/Icon';
import {
  BUILDING_REPAIR_RES,
  GEORGIANS_EN,
  REPAIR_ANCHOR,
  UGC_BUILDING_REPAIR_EN,
  UGC_REPAIR_CHECKED,
  UGC_REPAIR_HREF,
  UGC_UNIT_REPAIR_EN,
  UNIT_REPAIR_RES,
  formatRepairFactor,
  repairCostFacts,
  type RepairCostFacts,
} from '../repairCost';

function Num({ children, field }: { children: ReactNode; field?: string }) {
  return (
    <span className="detail-number num nw" data-field={field}>
      {children}
    </span>
  );
}

/**
 * 建筑详情独立修复费用章节；使用 detail-cost-grid，不新增 table。
 */
export function RepairCosts({ facts, civ: currentCiv, onRecheck }: { facts?: RepairCostFacts; civ?: string | null; onRecheck?: () => void }) {
  const location = useLocation();
  const [recheckTick, setRecheckTick] = useState(0);
  const data = facts ?? repairCostFacts();
  const georgiansZh = civByEn(GEORGIANS_EN)?.zh ?? GEORGIANS_EN;
  const hasVerifiedMultiplier = data.georgians !== null && data.patch !== null;
  const isOwnGeorgians = currentCiv === GEORGIANS_EN;

  useEffect(() => {
    if (location.hash !== `#${REPAIR_ANCHOR}`) return;
    const timer = window.setTimeout(() => document.getElementById(REPAIR_ANCHOR)?.scrollIntoView({ block: 'start' }), 0);
    return () => window.clearTimeout(timer);
  }, [location.hash]);

  const handleRecheck = () => {
    setRecheckTick((n) => n + 1);
    onRecheck?.();
  };

  return (
    <section className="bd-section ds-card bd-repair-section" id={REPAIR_ANCHOR} aria-label="修复费用" data-recheck={recheckTick}>
      <h2>修复费用</h2>
      <div data-t="repair-cost">
        <div data-t="repair-cost-main">
          <p className="bd-repair-badge" data-t="repair-cost-status">
            部分数据待确认
          </p>
          <p>修理攻城单位和船、修理建筑分开计算，都按造价计算的比例。</p>
          <p className="note">建造价和面板工期不能直接换算成修复费用或耗时。这里不估算要花多少资源，也不把建造时间当成修复时间。</p>

          {hasVerifiedMultiplier && data.georgians ? (
            <div className={`bd-repair-civ-banner${isOwnGeorgians ? ' is-own' : ''}`} data-t="repair-cost-civ-banner">
              <strong>{isOwnGeorgians ? `本方具备 · ${georgiansZh}团队` : `条件资料 · ${georgiansZh}团队`}</strong>
              <span>
                建筑修复系数 <Num>{data.georgians.text}</Num>
                {isOwnGeorgians ? '，只影响建筑修复。' : '，未假定你有这位队友。'}
              </span>
            </div>
          ) : (
            <div className="bd-inline-notice is-warn" role="alert" data-t="repair-cost-conflict">
              <span>修复来源缺失或不一致，暂不显示对应数值。</span>
              <button type="button" className="bd-btn" data-t="repair-cost-recheck" onClick={handleRecheck}>
                <Icon name="rotate-ccw" />
                <span>重新核对</span>
              </button>
            </div>
          )}

          {hasVerifiedMultiplier && data.otherRepairEffects && (
            <div className="bd-inline-notice is-warn" data-t="repair-cost-mixed-recheck">
              <span>站内存在其他修复相关效果，请结合下方来源核对。</span>
              <button type="button" className="bd-btn" data-t="repair-cost-recheck" onClick={handleRecheck}>
                <Icon name="rotate-ccw" />
                <span>重新核对</span>
              </button>
            </div>
          )}

          <dl className="detail-cost-grid" data-t="repair-cost-table">
            <div data-step="base-ratio">
              <dt>基础比例</dt>
              <dd>
                <Num field="limit">待确认</Num>
              </dd>
            </div>
            <div data-step="georgians">
              <dt>{georgiansZh}团队</dt>
              <dd>
                <Num field="mul">{hasVerifiedMultiplier && data.georgians ? data.georgians.text : '待确认'}</Num>
              </dd>
            </div>
            <div data-step="tc-gate">
              <dt>城镇中心与城门</dt>
              <dd>
                <Num field="limit">待确认</Num>
              </dd>
            </div>
            <div data-step="rate">
              <dt>修复速率</dt>
              <dd>
                <Num field="limit">待确认</Num>
              </dd>
            </div>
          </dl>
          <p data-t="repair-cost-pending">
            {hasVerifiedMultiplier ? null : <>{georgiansZh}建筑修复倍率待确认。</>}
            {data.otherRepairEffects ? <>基准比例仍待确认。</> : <>基准比例待确认。</>}
            城镇中心、城门复合体倍率待确认。固定每分钟修复量待确认。
          </p>
        </div>

        <details className="bd-repair-source-details ds-disclosure" open data-t="repair-cost-source">
          <summary>
            <span>数据来源</span>
            <Icon name="chevron-down" className="ic ds-disclosure-chevron" />
          </summary>
          <p className="note">
            修理攻城单位和船，看资源 <Num>{UNIT_REPAIR_RES}</Num>。修理建筑，看资源 <Num>{BUILDING_REPAIR_RES}</Num>。UGC 把这两项写成按造价计算的比例。
          </p>
          <dl className="detail-cost-grid">
            <div data-step="unit">
              <dt>单位修复</dt>
              <dd>
                <Num field="res">{UNIT_REPAIR_RES}</Num>
              </dd>
            </div>
            <div data-step="building">
              <dt>建筑修复</dt>
              <dd>
                <Num field="res">{BUILDING_REPAIR_RES}</Num>
              </dd>
            </div>
          </dl>
          <p className="note" data-t="repair-cost-ugc">
            资源 <Num>{UNIT_REPAIR_RES}</Num> 的 UGC 名称是 {UGC_UNIT_REPAIR_EN}，用于攻城单位和船。资源 <Num>{BUILDING_REPAIR_RES}</Num> 的 UGC 名称是{' '}
            {UGC_BUILDING_REPAIR_EN}，用于建筑。核对 <Num>{UGC_REPAIR_CHECKED}</Num>。这不是 DE 导出的基准比例。
          </p>
          <p className="note" data-t="repair-cost-georgians">
            {hasVerifiedMultiplier && data.georgians ? (
              <>
                {georgiansZh}团队加成把资源 <Num>{data.georgians.res}</Num> 乘以 <Num>{formatRepairFactor(data.georgians.v)}</Num>
                。来源：eco.json civEco.{GEORGIANS_EN} 的 team 行，与 effects.json 同一条相乘对上
                {data.patch ? (
                  <>
                    {' '}
                    · <Num>{data.patch}</Num>
                  </>
                ) : (
                  <> · 版本待确认</>
                )}
                。
              </>
            ) : (
              <>{georgiansZh}建筑修复倍率待确认。</>
            )}
          </p>
          <p className="note" data-t="repair-cost-limits">
            {data.otherRepairEffects ? (
              <>
                站内的资源 <Num>{UNIT_REPAIR_RES}</Num> 或 <Num>{BUILDING_REPAIR_RES}</Num> 效果对不上单独这一条团队相乘，基准比例仍待确认。
              </>
            ) : (
              <>
                站内 eco.json 与 effects.json 没有资源 <Num>{UNIT_REPAIR_RES}</Num> 或 <Num>{BUILDING_REPAIR_RES}</Num>{' '}
                的基准比例，也没有城镇中心、城门复合体倍率或固定每分钟修复量。
              </>
            )}
            城镇中心、城门复合体倍率待确认。固定每分钟修复量待确认。
          </p>
          <div className="community-tool-row ds-row-wrap">
            <Link className="community-tool-entry" to={`/civ/${GEORGIANS_EN}`}>
              {georgiansZh}
            </Link>
            <a className="community-tool-entry" href={UGC_REPAIR_HREF} target="_blank" rel="noreferrer">
              UGC 资源表
            </a>
          </div>
        </details>
      </div>
    </section>
  );
}
