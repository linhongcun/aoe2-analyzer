/** 建筑详情侧栏「造价与工期」与「用工具继续研究」卡片（零静态导入 garrisonGeneral / garrisonHealing）。 */
import { useId } from 'react';
import { Link } from 'react-router-dom';
import { civByEn } from '../../../data';
import type { BuildingConstructionPlan, BuildingResearchSummaryView } from '../../../domain/buildingConditionState';
import { TOWN_CENTER_ID } from '../../../domain/buildTimeFacts';
import { fmtTrim } from '../../../domain/civRankShared';
import { costSum } from '../../../domain/duel';
import { AGE_ZH } from '../../../domain/ratings';
import type { SimEffectiveCostView } from '../../../domain/simEffectiveCost';
import { formatBaseCostText } from '../../../domain/simResearchCost';
import type { Building } from '../../../domain/types';
import { Icon } from '../../../shared/ui/Icon';
import { CostDeltaPills, OrderedCost } from '../../../shared/ui/sim/SimEffectiveCost';
import type { BuildingHealingLinkState } from '../useBuildingHealingLink';

export type BuildingToolTarget = 'construction' | 'healing';

export interface BuildingCivUnlockNotice {
  readonly scopeKey: string;
  readonly civName: string;
  readonly targetLabel: string;
  readonly fromUnavailable: boolean;
}

export interface BuildingCostSidebarCardProps {
  readonly b: Building;
  readonly civ: string | null;
  readonly age: number;
  readonly selectedTechCount: number;
  readonly unavailableCivName: string | null;
  readonly effectiveCost: SimEffectiveCostView | null;
  readonly researchSummary: BuildingResearchSummaryView | null;
  readonly constructionPlan: BuildingConstructionPlan;
  readonly showSiege: boolean;
  readonly healingState: BuildingHealingLinkState;
  readonly showCivRank: boolean;
  readonly treesPending: boolean;
  readonly treesError: boolean;
  readonly unlockNotice: BuildingCivUnlockNotice | null;
  readonly onRetryTrees: () => void;
  readonly onJumpHeroCost: () => void;
  readonly onCompareCurrentAgeCost?: (trigger: HTMLElement | null) => void;
  readonly onFocusAgeControl: () => void;
  readonly onOpenUnlockPanel: () => void;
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
  age,
  selectedTechCount,
  unavailableCivName,
  effectiveCost,
  researchSummary,
  constructionPlan,
  showSiege,
  healingState,
  showCivRank,
  treesPending,
  treesError,
  unlockNotice,
  onRetryTrees,
  onJumpHeroCost,
  onCompareCurrentAgeCost,
  onFocusAgeControl,
  onOpenUnlockPanel,
  onGuideSelect,
}: BuildingCostSidebarCardProps) {
  const guideDescId = useId();
  const uniqueCivs = [...new Set(b.civs)];
  const singleOwnerEn = uniqueCivs.length === 1 ? (uniqueCivs[0] ?? null) : null;
  const singleOwnerZh = singleOwnerEn ? (civByEn(singleOwnerEn)?.zh ?? singleOwnerEn) : null;
  const guideMode = singleOwnerZh ? 'single-civ' : 'multi-civ';
  const isUnavailable = Boolean(unavailableCivName);
  const constructionSupported = constructionPlan.status !== 'unsupported-building';
  const showGuideGroup = !civ && (constructionSupported || healingState.supported);
  const copy = buildGuideCopy(singleOwnerZh, unavailableCivName, constructionSupported && healingState.supported);
  const activeUnlockNotice = unlockNotice && unlockNotice.scopeKey === `${b.id}:${civ ?? ''}` ? unlockNotice : null;
  const showConstructionReady = constructionPlan.status === 'ready' && Boolean(constructionPlan.href);
  const showTcFeudalBlocked = constructionPlan.status === 'tc-feudal-blocked';
  const showShapeUnlock = constructionPlan.status === 'needs-shape-unlock';
  const showHealingItem = healingState.supported;
  const hasCivToolStackItems = showConstructionReady || showTcFeudalBlocked || showShapeUnlock || showHealingItem || showSiege;
  const showToolsWrap = civ ? hasCivToolStackItems || Boolean(activeUnlockNotice) : showSiege || showGuideGroup;
  const civZh = civ ? (civByEn(civ)?.zh ?? civ) : null;
  const hasDiscountOrChange =
    effectiveCost !== null && (effectiveCost.deltas.length > 0 || effectiveCost.appliedSources.length > 0 || effectiveCost.undecodedTechNames.length > 0);
  const hasEstimatedCost = effectiveCost !== null && (effectiveCost.undecodedTechNames.length > 0 || effectiveCost.unsupportedDiscountLabels.length > 0);
  const totalRes = effectiveCost ? fmtTrim(costSum(effectiveCost.cost), 1) : null;

  return (
    <div className="bd-cost-col ds-card" data-t="building-cost-sidebar">
      <h2 className="ds-card-title">造价与工期</h2>

      {!civ ? (
        <div className="bd-cost-base-box" data-t="cost-unspecified">
          <p className="bd-cost-base-title">基础造价</p>
          <p className="bd-kicker">未计文明折扣与科技</p>
          <button type="button" className="bd-link-btn" data-t="jump-hero-cost" onClick={onJumpHeroCost}>
            查看目录造价与面板工期
          </button>
        </div>
      ) : treesError ? (
        <div className="bd-inline-notice is-warn" role="alert" data-t="cost-trees-error">
          <span>当前造价待核</span>
          <button type="button" className="bd-btn" onClick={onRetryTrees}>
            <Icon name="rotate-ccw" />
            <span>重试</span>
          </button>
        </div>
      ) : treesPending || !effectiveCost ? (
        <p className="bd-kicker" data-t="cost-trees-pending">
          当前造价待核（正在读取文明数据…）
        </p>
      ) : (
        <div
          className={`bd-effective-card${hasDiscountOrChange ? ' is-changed' : ''}`}
          data-t={hasDiscountOrChange ? 'building-discount-price' : 'building-effective-cost'}
          data-age={age}
        >
          <div className="bd-effective-head">
            <span className="bd-discount-label">
              当前单座 · {civZh}（{AGE_ZH[age] ?? `第 ${age} 时代`}）
            </span>
          </div>

          <div className="bd-discount-price-row ds-wrap" data-t="building-discount-amount">
            <span className="bd-discount-main">
              <OrderedCost cost={effectiveCost.cost} base={effectiveCost.base} />
            </span>
          </div>

          <p className="bd-cost-total" data-t="building-cost-total">
            合计 <span className="num nw">{totalRes} 资源</span>
          </p>

          <div className="bd-cost-deltas" data-t="building-discount-deltas">
            {effectiveCost.deltas.length > 0 ? (
              <>
                <span className="bd-kicker">比目录</span>
                <CostDeltaPills deltas={effectiveCost.deltas} />
              </>
            ) : (
              <p className="bd-kicker">与目录造价相同</p>
            )}
          </div>

          <p className="bd-cost-source" data-t="building-discount-source">
            {effectiveCost.appliedSources.length > 0 ? `已计入 · ${effectiveCost.appliedSources.join('、')}` : '未计入额外折扣。'}
          </p>

          {hasEstimatedCost && (
            <details className="bd-cost-estimated" data-t="building-cost-estimated">
              <summary>估算，含未解码项。</summary>
              <ul>
                {effectiveCost.undecodedTechNames.map((name) => (
                  <li key={`u-${name}`}>{name}（未解码科技造价效果）</li>
                ))}
                {effectiveCost.unsupportedDiscountLabels.map((label) => (
                  <li key={`d-${label}`}>{label}</li>
                ))}
              </ul>
            </details>
          )}

          {researchSummary && (researchSummary.simSummary.selectedCount > 0 || researchSummary.extraUnlockQuotes.length > 0) && (
            <div className="bd-research-cost" data-t="building-research-cost">
              {researchSummary.simSummary.selectedCount > 0 && (
                <>
                  <p className="bd-research-title">
                    一次性研究 · <span className="num nw">{researchSummary.simSummary.selectedCount} 项</span>
                    <span className="bd-kicker">（不计入单座建造价）</span>
                  </p>
                  {researchSummary.simSummary.state === 'unverified-only' ? (
                    <p className="bd-kicker">研究费用待核</p>
                  ) : researchSummary.simSummary.state === 'free' ? (
                    <p className="bd-kicker">免费</p>
                  ) : (
                    <div className="bd-research-amount">
                      <OrderedCost cost={researchSummary.simSummary.cost} />
                      {researchSummary.simSummary.state === 'partial' && <span className="bd-kicker">仅已核实小计</span>}
                    </div>
                  )}
                </>
              )}
              {researchSummary.extraUnlockQuotes.map((item) => (
                <p key={item.id} className="bd-kicker bd-unlock-quote" data-t="shape-unlock-research-quote">
                  形态解锁研究：{item.zh}（{item.quote.state === 'free' ? '免费' : item.quote.cost ? formatBaseCostText(item.quote.cost) : '研究费用待核'}
                  ，另计，不计入单座建造价）
                </p>
              ))}
            </div>
          )}

          {showCivRank && onCompareCurrentAgeCost && (
            <a
              href="#building-civ-rank"
              className="bd-link-btn bd-compare-cost-btn"
              data-t="compare-current-age-cost"
              onClick={(e) => {
                e.preventDefault();
                onCompareCurrentAgeCost(e.currentTarget);
              }}
            >
              比较当代满科技造价
            </a>
          )}
        </div>
      )}

      {b.id === TOWN_CENTER_ID && <p className="bd-kicker bd-tc-base-note">施工按单人基准 150 秒计算，另计适用加成。</p>}

      {constructionPlan.status === 'unsupported-building' && constructionPlan.reason && (
        <p className="bd-inline-notice" data-t="construction-unsupported">
          {constructionPlan.reason}
        </p>
      )}

      {civ && constructionPlan.status === 'ready' && constructionPlan.singleSeconds !== null && (
        <dl className="bd-construction-metrics" data-t="construction-metrics">
          <div>
            <dt>1 人施工</dt>
            <dd className="num nw">{fmtTrim(constructionPlan.singleSeconds, 1)} 秒</dd>
          </div>
          <div>
            <dt>4 人完工</dt>
            <dd className="num nw">{fmtTrim(constructionPlan.fourBuilderSeconds ?? 0, 1)} 秒</dd>
          </div>
          <div>
            <dt>4 人合计</dt>
            <dd className="num nw">{fmtTrim(constructionPlan.fourBuilderVillagerSeconds ?? 0, 1)} 村民秒</dd>
          </div>
        </dl>
      )}

      {showToolsWrap && (
        <div className="bd-tools-wrap" data-t={civ && constructionPlan.status === 'ready' ? 'construction-entry-block' : undefined}>
          <h3 className="bd-tools-heading">用工具继续研究</h3>

          {civ ? (
            <>
              {hasCivToolStackItems && (
                <div className="bd-tools-stack">
                  {showConstructionReady && constructionPlan.href && (
                    <div className="bd-tool-item">
                      <Link
                        id="building-construction-entry"
                        className="bd-btn ds-cta-primary bd-tool-full"
                        to={constructionPlan.href}
                        data-t="construction-entry"
                        data-testid="building-construction-entry"
                      >
                        <Icon name="users" />
                        <span>比较多人施工</span>
                      </Link>
                      <p className="bd-kicker bd-tool-note" data-t="construction-note">
                        {b.id === TOWN_CENTER_ID ? (constructionPlan.isStartTownCenter ? '起始首座 · ' : '额外一座 · ') : ''}4 人对 1 人 ·{' '}
                        {selectedTechCount > 0 ? `带入 ${selectedTechCount} 项科技` : '未选科技'}
                      </p>
                    </div>
                  )}

                  {showTcFeudalBlocked && (
                    <div className="bd-tool-item bd-tool-blocked" data-t="construction-tc-blocked">
                      <p className="bd-kicker">{constructionPlan.reason}</p>
                      <button
                        id="building-construction-entry"
                        type="button"
                        className="bd-btn bd-tool-full"
                        data-testid="building-construction-entry"
                        onClick={onFocusAgeControl}
                      >
                        改选时代
                      </button>
                    </div>
                  )}

                  {showShapeUnlock && (
                    <div className="bd-tool-item bd-tool-blocked" data-t="construction-shape-unlock">
                      <p className="bd-kicker">{constructionPlan.reason}</p>
                      <button
                        id="building-construction-entry"
                        type="button"
                        className="bd-btn bd-tool-full"
                        data-testid="building-construction-entry"
                        onClick={onOpenUnlockPanel}
                      >
                        查看解锁条件
                      </button>
                    </div>
                  )}

                  {showHealingItem && (
                    <div className="bd-tool-item" data-t="healing-tool-item">
                      {healingState.status === 'ready' && healingState.href ? (
                        <>
                          <Link id="building-healing-entry" className="bd-btn bd-tool-full" to={healingState.href} data-testid="building-healing-entry">
                            <Icon name="heart-pulse" />
                            <span>算驻军回血</span>
                          </Link>
                          {healingState.summary && (
                            <p className="bd-kicker bd-tool-note" data-t="healing-summary">
                              {healingState.summary}
                            </p>
                          )}
                        </>
                      ) : healingState.status === 'error' ? (
                        <div className="bd-inline-notice is-warn" role="alert" data-t="healing-error">
                          <span>驻军回血数据未能读取，请重试。</span>
                          <button type="button" className="bd-btn" data-t="healing-retry" onClick={healingState.retry}>
                            <Icon name="rotate-ccw" />
                            <span>重试</span>
                          </button>
                        </div>
                      ) : healingState.status === 'no-target' ? (
                        <p className="bd-kicker" data-t="healing-no-target">
                          当前条件没有可用的回血目标。
                        </p>
                      ) : (
                        <p className="bd-kicker" data-t="healing-loading">
                          正在读取驻军回血数据…
                        </p>
                      )}
                    </div>
                  )}

                  {showSiege && (
                    <div className="bd-tool-item">
                      <Link className="bd-btn bd-tool-full" to={`/siege?bldg=${b.id}`} data-testid="building-siege-entry">
                        <Icon name="hammer" />
                        <span>算攻城拆这座</span>
                      </Link>
                      <p className="bd-kicker bd-tool-note">仅带入{b.zh}，按通用目标计算。</p>
                    </div>
                  )}
                </div>
              )}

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
                  <p className="bd-kicker bd-tool-note">仅带入{b.zh}，按通用目标计算。</p>
                </div>
              )}

              {showGuideGroup && (
                <div className={`bd-tools-guide${isUnavailable ? ' is-unavailable' : ''}`} data-t="tools-civ-guide-group" data-guide-mode={guideMode}>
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
                    {constructionSupported && (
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
                    )}
                    {healingState.supported && (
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
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
