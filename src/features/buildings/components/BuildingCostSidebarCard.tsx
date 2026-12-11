/* issue 1779 / issue 2058：建筑详情右栏吸顶权威造价、折后价、面板工期与工具入口卡片（无平行施工公式，零导入 RealCost / SimPanel）。 */
import { useId } from 'react';
import { Link } from 'react-router-dom';
import { civByEn } from '../../../data';
import type { BuildingDiscountView } from '../../../domain/buildingDetailView';
import { AGE_ZH, RES_ZH } from '../../../domain/ratings';
import type { Building } from '../../../domain/types';
import { AgePicker, buildAgeOptions, type AgeNum } from '../../../shared/ui/AgePicker';
import { Icon } from '../../../shared/ui/Icon';
import { CostDeltaPills, OrderedCost } from '../../../shared/ui/sim/SimEffectiveCost';

export type BuildingToolTarget = 'construction' | 'healing';

export interface BuildingCivUnlockNotice {
  readonly scopeKey: string;
  readonly civName: string;
  readonly targetLabel: string;
  readonly fromUnavailable: boolean;
}

interface BuildingCostSidebarCardProps {
  readonly b: Building;
  readonly civ: string | null;
  readonly unavailableCivName: string | null;
  readonly discount: BuildingDiscountView;
  readonly setDiscountAge: (age: number) => void;
  readonly construction: string | null;
  readonly showSiege: boolean;
  readonly showHealing: boolean;
  readonly healingHref: string | null;
  readonly unlockNotice: BuildingCivUnlockNotice | null;
  readonly onGuideSelect: (target: BuildingToolTarget, trigger: HTMLElement | null) => void;
}

function buildGuideCopy(singleOwnerZh: string | null, unavailableCivName: string | null, isDual: boolean) {
  const entryPhrase = isDual ? '任一入口' : '入口';
  if (unavailableCivName) {
    if (singleOwnerZh) {
      return {
        title: `需切换为${singleOwnerZh}`,
        desc: `${unavailableCivName}无法建造，仅${singleOwnerZh}拥有；点击${entryPhrase}一步切回并解锁。`,
        cue: `切回${singleOwnerZh}`,
      };
    }
    return {
      title: '需切换可用文明',
      desc: `${unavailableCivName}无法建造，点击${entryPhrase}改选可用文明。`,
      cue: '改选文明',
    };
  }
  if (singleOwnerZh) {
    return {
      title: `需先选定${singleOwnerZh}`,
      desc: `仅${singleOwnerZh}可建造，点击${entryPhrase}一步选定并解锁。`,
      cue: `选${singleOwnerZh}`,
    };
  }
  return {
    title: '需先选择文明',
    desc: `点击${entryPhrase}打开文明选择，选完回到此处解锁。`,
    cue: '去选文明',
  };
}

export function BuildingCostSidebarCard({
  b,
  civ,
  unavailableCivName,
  discount,
  setDiscountAge,
  construction,
  showSiege,
  showHealing,
  healingHref,
  unlockNotice,
  onGuideSelect,
}: BuildingCostSidebarCardProps) {
  const guideDescId = useId();
  const singleOwnerEn = b.civs.length === 1 ? (b.civs[0] ?? null) : null;
  const singleOwnerZh = singleOwnerEn ? (civByEn(singleOwnerEn)?.zh ?? singleOwnerEn) : null;
  const guideMode = singleOwnerZh ? 'single-civ' : 'multi-civ';
  const isUnavailable = Boolean(unavailableCivName);
  const copy = buildGuideCopy(singleOwnerZh, unavailableCivName, showHealing);
  const activeUnlockNotice = unlockNotice && unlockNotice.scopeKey === `${b.id}:${civ ?? ''}` ? unlockNotice : null;
  return (
    <div className="bd-cost-col ds-card">
      <h2 className="ds-card-title">权威造价与工期</h2>
      <p className="bd-kicker">目录基础价，未计文明折扣与科技。</p>
      <div className="bd-cost" data-t="catalog-cost">
        <OrderedCost cost={b.cost} />
      </div>
      {discount.kind === 'price' && (
        <div className="bd-discount-card" data-t="building-discount-price" data-age={discount.selectedAge}>
          <div className="bd-discount-head ds-row-wrap-between">
            <span className="bd-discount-label">{civByEn(civ!)?.zh ?? civ}折后造价</span>
            {discount.variesByAge ? (
              <AgePicker
                variant="inline"
                inlineStyle="chips"
                compact
                className="bd-age-seg"
                label="折后造价时代"
                value={String(discount.selectedAge)}
                options={buildAgeOptions(discount.ages as AgeNum[])}
                onChange={(v) => setDiscountAge(Number(v))}
              />
            ) : (
              <span className="bd-age-badge nw" data-t="building-discount-age">
                按{AGE_ZH[discount.selectedAge]}
              </span>
            )}
          </div>
          {discount.activeAtSelectedAge ? (
            <>
              <div className="bd-discount-price-row ds-wrap" data-t="building-discount-amount">
                <span className="bd-discount-main">
                  <OrderedCost cost={discount.cost} base={discount.base} />
                </span>
                <span className="bd-discount-base ds-inline-wrap ds-muted-sm">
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
            <p className="bd-discount-wait ds-row-wrap ds-text2-sm" data-t="building-discount-wait">
              <OrderedCost cost={discount.base} /> · {AGE_ZH[discount.selectedAge]}暂无此折扣，{AGE_ZH[discount.firstDiscountAge]}起生效。
            </p>
          )}
          <p className="bd-discount-scope ds-muted-xs">仅含文明被动折扣，不含下方建筑科技模拟器内的科技改价。</p>
        </div>
      )}
      {discount.kind === 'unapplied' && (
        <p className="bd-discount-card is-warn" data-t="building-discount-unapplied">
          文明折扣暂未计入，当前仍按目录原价展示。
        </p>
      )}
      <div className="bd-time" data-t="panel-time">
        <div className="bd-stat-lab ds-row ds-muted-sm">
          <Icon name="clock" />
          面板工期
        </div>
        <div className="bd-stat-val">
          <span className="num nw">{b.bt}秒</span>
        </div>
        <p className="bd-kicker">目录记录的面板工期，不是多人施工里的村民工时。</p>
      </div>
      <div className="bd-tools-wrap" data-t={construction ? 'construction-entry-block' : undefined}>
        {construction ? (
          <>
            <div className="bd-tools ds-row-wrap">
              <Link
                id="building-construction-entry"
                className="bd-btn ds-cta-primary"
                to={construction}
                data-t="construction-entry"
                data-testid="building-construction-entry"
              >
                比较多人施工
              </Link>
              {showSiege && (
                <Link className="bd-btn" to={`/siege?bldg=${b.id}`} data-testid="building-siege-entry">
                  <Icon name="hammer" /> 算攻城拆这座
                </Link>
              )}
              {healingHref && (
                <Link id="building-healing-entry" className="bd-btn" to={healingHref} data-testid="building-healing-entry">
                  <Icon name="heart-pulse" /> 算驻军回血
                </Link>
              )}
            </div>
            <p className="bd-kicker bd-tool-note" data-t="construction-note">
              {healingHref ? '施工预填目录时代，非解锁条件；回血以当前文明直达有效计算态。' : '施工预填目录时代，非解锁条件。'}
            </p>
            {activeUnlockNotice && (
              <p className="bd-unlock-status" data-t="civ-unlock-status" role="status" aria-live="polite">
                <Icon name="check" className="ic" />
                <span>
                  {activeUnlockNotice.fromUnavailable
                    ? `已切换为${activeUnlockNotice.civName}，点「${activeUnlockNotice.targetLabel}」进入。`
                    : `已选定${activeUnlockNotice.civName}，点「${activeUnlockNotice.targetLabel}」进入。`}
                </span>
              </p>
            )}
          </>
        ) : (
          <>
            {showSiege && (
              <div className="bd-tools-ready" data-t="tools-ready-group">
                <div className="bd-tools-group-head">
                  <span className="bd-tools-ready-label">
                    <Icon name="check" className="ic" />
                    立即可用
                  </span>
                  <span className="bd-tools-group-meta">无需选择文明</span>
                </div>
                <Link className="bd-btn bd-btn-ready" to={`/siege?bldg=${b.id}`} data-testid="building-siege-entry">
                  <span className="bd-tool-main">
                    <Icon name="hammer" className="ic" />
                    算攻城拆这座
                  </span>
                  <Icon name="arrow-right" className="ic bd-tool-arrow" />
                </Link>
              </div>
            )}
            <div
              className={`bd-tools-guide${isUnavailable ? ' is-unavailable' : ''}`}
              data-t="tools-civ-guide-group"
              data-guide-mode={guideMode}
            >
              <div className="bd-tools-group-head">
                <span className="bd-tools-guide-title">
                  <Icon name={isUnavailable ? 'triangle-alert' : 'flag'} className="ic" />
                  {copy.title}
                </span>
              </div>
              <p id={guideDescId} className="bd-tools-guide-desc" data-t="construction-needs-civ">
                {copy.desc}
              </p>
              <div className="bd-tools-guide-list">
                <button
                  type="button"
                  className="bd-btn bd-btn-guide"
                  data-t="construction-guide"
                  data-testid="building-construction-guide"
                  aria-describedby={guideDescId}
                  onClick={(e) => onGuideSelect('construction', e.currentTarget)}
                >
                  <span className="bd-tool-main">
                    <Icon name="users" className="ic" />
                    比较多人施工
                  </span>{' '}
                  <span className="bd-guide-cue">
                    {copy.cue}
                    <Icon name="arrow-right" className="ic bd-tool-arrow" />
                  </span>
                </button>
                {showHealing && (
                  <button
                    type="button"
                    className="bd-btn bd-btn-guide"
                    data-t="healing-guide"
                    data-testid="building-healing-guide"
                    aria-describedby={guideDescId}
                    onClick={(e) => onGuideSelect('healing', e.currentTarget)}
                  >
                    <span className="bd-tool-main">
                      <Icon name="heart-pulse" className="ic" />
                      算驻军回血
                    </span>{' '}
                    <span className="bd-guide-cue">
                      {copy.cue}
                      <Icon name="arrow-right" className="ic bd-tool-arrow" />
                    </span>
                  </button>
                )}
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
