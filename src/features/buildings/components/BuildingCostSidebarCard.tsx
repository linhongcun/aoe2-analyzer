/* issue 1779：建筑详情右栏吸顶权威造价、折后价、面板工期与工具入口卡片（无平行施工公式，零导入 RealCost / SimPanel）。 */
import { Link } from 'react-router-dom';
import { civByEn } from '../../../data';
import type { BuildingDiscountView } from '../../../domain/buildingDetailView';
import { AGE_ZH, RES_ZH } from '../../../domain/ratings';
import type { Building } from '../../../domain/types';
import { Icon } from '../../../shared/ui/Icon';
import { radioKeyboard } from '../../../shared/ui/radioKeyboard';
import { CostDeltaPills, OrderedCost } from '../../../shared/ui/sim/SimEffectiveCost';

interface BuildingCostSidebarCardProps {
  readonly b: Building;
  readonly civ: string | null;
  readonly discount: BuildingDiscountView;
  readonly setDiscountAge: (age: number) => void;
  readonly construction: string | null;
  readonly showSiege: boolean;
  readonly healingHref: string | null;
}

export function BuildingCostSidebarCard({ b, civ, discount, setDiscountAge, construction, showSiege, healingHref }: BuildingCostSidebarCardProps) {
  return (
    <div className="bd-cost-col ds-card">
      <h2 className="ds-card-title">权威造价与工期</h2>
      <p className="bd-kicker">目录基础价，未计文明折扣与科技。</p>
      <div className="bd-cost" data-t="catalog-cost">
        <OrderedCost cost={b.cost} />
      </div>
      {discount.kind === 'price' && (
        <div className="bd-discount-card" data-t="building-discount-price" data-age={discount.selectedAge}>
          <div className="bd-discount-head">
            <span className="bd-discount-label">{civByEn(civ!)?.zh ?? civ}折后造价</span>
            {discount.variesByAge ? (
              <div className="bd-age-seg" role="radiogroup" aria-label="折后造价时代" onKeyDown={radioKeyboard}>
                {discount.ages.map((ageOption) => {
                  const checked = ageOption === discount.selectedAge;
                  return (
                    <button
                      key={ageOption}
                      type="button"
                      role="radio"
                      aria-checked={checked}
                      tabIndex={checked ? 0 : -1}
                      className={checked ? 'on' : undefined}
                      onClick={() => setDiscountAge(ageOption)}
                    >
                      {AGE_ZH[ageOption]}
                    </button>
                  );
                })}
              </div>
            ) : (
              <span className="bd-age-badge nw" data-t="building-discount-age">
                按{AGE_ZH[discount.selectedAge]}
              </span>
            )}
          </div>
          {discount.activeAtSelectedAge ? (
            <>
              <div className="bd-discount-price-row" data-t="building-discount-amount">
                <span className="bd-discount-main">
                  <OrderedCost cost={discount.cost} base={discount.base} />
                </span>
                <span className="bd-discount-base">
                  目录原价{' '}
                  <s>
                    <OrderedCost cost={discount.base} />
                  </s>
                </span>
              </div>
              <div data-t="building-discount-deltas">
                <CostDeltaPills deltas={discount.deltas} />
              </div>
              <p className="bd-discount-source" data-t="building-discount-source">
                <Icon name="check" className="ic" />
                <span>
                  已计入：
                  {discount.applied
                    .map((line) => `${line.label}（\u2212${line.pct}%${line.res ? `，仅${line.res.map((r) => RES_ZH[r] ?? r).join('、')}` : ''}）`)
                    .join('、')}
                  （{AGE_ZH[discount.selectedAge]}）
                </span>
              </p>
            </>
          ) : (
            <p className="bd-discount-wait" data-t="building-discount-wait">
              <OrderedCost cost={discount.base} /> · {AGE_ZH[discount.selectedAge]}暂无此折扣，{AGE_ZH[discount.firstDiscountAge]}起生效。
            </p>
          )}
          <p className="bd-discount-scope">仅含文明被动折扣，不含下方建筑科技模拟器内的科技改价。</p>
        </div>
      )}
      {discount.kind === 'unapplied' && (
        <p className="bd-discount-card is-warn" data-t="building-discount-unapplied">
          文明折扣暂未计入，当前仍按目录原价展示。
        </p>
      )}
      <div className="bd-time" data-t="panel-time">
        <div className="bd-stat-lab">
          <Icon name="clock" />
          面板工期
        </div>
        <div className="bd-stat-val">
          <span className="num nw">{b.bt}秒</span>
        </div>
        <p className="bd-kicker">目录记录的面板工期，不是多人施工里的村民工时。</p>
      </div>
      <div className="bd-tools-wrap" data-t={construction ? 'construction-entry-block' : undefined}>
        <div className="bd-tools">
          {construction ? (
            <Link className="bd-btn ds-cta-primary" to={construction} data-t="construction-entry" data-testid="building-construction-entry">
              比较多人施工
            </Link>
          ) : (
            <p className="bd-kicker" data-t="construction-needs-civ">
              先选择文明。
            </p>
          )}
          {showSiege && (
            <Link className="bd-btn" to={`/siege?bldg=${b.id}`} data-testid="building-siege-entry">
              <Icon name="hammer" /> 算攻城拆这座
            </Link>
          )}
          {healingHref && (
            <Link className="bd-btn" to={healingHref} data-testid="building-healing-entry">
              <Icon name="heart-pulse" /> 算驻军回血
            </Link>
          )}
        </div>
        {construction && (
          <p className="bd-kicker bd-tool-note" data-t="construction-note">
            {healingHref ? '施工预填目录时代，非解锁条件；回血以当前文明直达有效计算态。' : '施工预填目录时代，非解锁条件。'}
          </p>
        )}
      </div>
    </div>
  );
}
