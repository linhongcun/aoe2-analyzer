import { Link } from 'react-router-dom';
import { HOME_GROUPS } from '../../../shared/nav/sections';
import { TechIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import { SimPlainCost } from './SimCostAtoms';
import type { SimSelectedReceiptRow } from './simWorkbenchTechView';
import type { SimDuelExport } from './simWorkbenchUrlAudit';

const COMBAT_GROUP = HOME_GROUPS.find((g) => g.key === 'combat');

/** Itemized selected tech bill card. */
export function SimSelectedReceiptCard({
  selectedReceipt,
  onBeforeDetailLink,
}: {
  selectedReceipt: readonly SimSelectedReceiptRow[];
  onBeforeDetailLink?: (el: HTMLElement | null) => void;
}) {
  return (
    <section
      id="sim-selected-bill"
      tabIndex={-1}
      className="simw-section-card ds-panel"
      aria-labelledby="sim-selected-bill-heading"
      data-t="simw-selected-bill"
    >
      <div className="simw-receipt-head">
        <h3 id="sim-selected-bill-heading" className="simw-card-title">
          已选科技 · <span className="num nw">{selectedReceipt.length} 项</span>
        </h3>
        <p className="simw-card-sub">按科技核对一次性实付与目录时长。</p>
      </div>

      {selectedReceipt.length === 0 ? (
        <p className="simw-receipt-empty">尚未勾选科技，自动效果照常计入。</p>
      ) : (
        <div className="simw-receipt-list">
          {selectedReceipt.map(({ tech, quote, hasBaseCost }) => (
            <div key={tech.id} className="simw-receipt-row" data-receipt-tech={tech.id}>
              <Link className="simw-receipt-link" to={`/tech/${tech.id}`} onClick={(e) => onBeforeDetailLink?.(e.currentTarget)}>
                <TechIcon t={tech} />
                <span>{tech.zh}</span>
              </Link>
              <div className="simw-receipt-vals">
                {quote.state === 'free' ? (
                  <span className="simw-receipt-free nw">免费</span>
                ) : quote.state === 'unverified' ? (
                  <span className="simw-receipt-unverified nw">费用未核实</span>
                ) : (
                  quote.cost && <SimPlainCost cost={quote.cost} base={quote.discounted ? quote.baseCost : undefined} />
                )}
                {(quote.state === 'free' || quote.state === 'discounted') && hasBaseCost && (
                  <span className="simw-receipt-base">
                    目录原价 <SimPlainCost cost={quote.baseCost} />
                  </span>
                )}
                <span className="simw-receipt-rt num nw">{tech.rt} 秒</span>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

/** Methodology 4-card explanation block and approximation disclaimer. */
export function SimMethodologyCard() {
  return (
    <section className="simw-section-card ds-panel" aria-labelledby="sim-method-heading" data-t="simw-methodology">
      <h3 id="sim-method-heading" className="simw-card-title simw-method-title">
        <Icon name="calculator" />
        <span>计算方式</span>
      </h3>
      <div className="simw-method-grid">
        <div className="simw-method-item">
          <h4>本次差额</h4>
          <p>对比刚才和现在的方案，升时代时整套重算。减少的费用不代表退款。</p>
        </div>
        <div className="simw-method-item">
          <h4>较基础</h4>
          <p>当前值减去基础属性，包含适用的文明、团队、科技与圣物效果。</p>
        </div>
        <div className="simw-method-item">
          <h4>裸 DPS</h4>
          <p>单次主攻击除以有效间隔。未计命中、额外弹道、克制与目标护甲。</p>
        </div>
        <div className="simw-method-item">
          <h4>研究与训练</h4>
          <p>科技只计一次，训练价另列。自动效果不计项、不收费、不计时。</p>
        </div>
      </div>
      <p className="note simw-approx-note" data-t="sim-approx-note">
        <Icon name="triangle-alert" className="ic warn" />
        近似属性只计已建模科技与文明加成。仅文本的独特科技与效果不计入；未建模的文明加成、圣物和英雄效果可能改变实战数值。
      </p>
    </section>
  );
}

/** Related tools card separating parameterized actions from generic combat group navigation. */
export function SimRelatedToolsCard({ civ, civZh, duelExport }: { civ: string; civZh: string; duelExport: SimDuelExport }) {
  return (
    <section className="simw-section-card ds-panel" aria-labelledby="sim-related-heading" data-t="simw-related-tools">
      <h3 id="sim-related-heading" className="simw-card-title">
        相关工具
      </h3>
      {!duelExport.supported && (
        <p className="simw-related-limit" data-t="simw-duel-unsupported">
          单位 PK 无法完整接收当前方案。可单独打开单位 PK 重新选择。
        </p>
      )}
      <div className="simw-related-actions">
        {duelExport.supported && (
          <Link className="simw-related-primary" to={duelExport.href} data-t="simw-goto-duel">
            <span>带方案去单位 PK</span>
            <Icon name="arrow-right" />
          </Link>
        )}
        <Link className="simw-related-pill" to={`/formations?civ=${encodeURIComponent(civ)}`} data-t="simw-goto-formations">
          看{civZh}阵容
        </Link>
        <Link className="simw-related-pill" to="/techs">
          科技百科
        </Link>
        <Link className="simw-related-pill" to="/units">
          单位百科
        </Link>
      </div>
      <p className="simw-related-note">
        {duelExport.supported ? '方案只带入 A 方，B 方使用默认设置。阵容只带文明。单位详情只带单位形态和文明。' : '阵容只带文明。单位详情只带单位形态和文明。'}
      </p>

      {COMBAT_GROUP && (
        <nav className="simw-group-nav" aria-label={COMBAT_GROUP.title}>
          <span className="simw-group-nav-label">{COMBAT_GROUP.title}</span>
          <div className="simw-group-nav-links">
            {COMBAT_GROUP.sections.map((section) =>
              section.key === 'simulator' ? (
                <span key={section.key} className="simw-group-nav-current" aria-current="page">
                  {section.label}
                </span>
              ) : (
                <Link key={section.key} className="simw-group-nav-link" to={section.path}>
                  {section.label}
                </Link>
              ),
            )}
          </div>
        </nav>
      )}
    </section>
  );
}
