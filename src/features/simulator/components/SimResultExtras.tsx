import { useId } from 'react';
import { Link } from 'react-router-dom';
import { TechIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import { ToolFooter } from '../../../shared/ui/ToolShell';
import { SimPlainCost } from './SimCostAtoms';
import type { SimSelectedReceiptRow } from './simWorkbenchTechView';
import type { SimDuelExport } from './simWorkbenchUrlAudit';

const METHOD_ITEMS = [
  ['本次差额', '对比刚才和现在的方案，升时代时整套重算。减少的费用不代表退款。'],
  ['较基础', '当前值减去基础属性，包含适用的文明、团队、科技与圣物效果。'],
  ['裸 DPS', '单次主攻击除以有效间隔。未计命中、额外弹道、克制与目标护甲。'],
  ['研究与训练', '科技只计一次，训练价另列。自动效果不计项、不收费、不计时。'],
] as const;

export function SimSelectedReceiptCard({
  selectedReceipt,
  onBeforeDetailLink,
}: {
  selectedReceipt: readonly SimSelectedReceiptRow[];
  onBeforeDetailLink?: (el: HTMLElement | null) => void;
}) {
  return (
    <section id="sim-selected-bill" tabIndex={-1} className="simw-section-card ds-panel" aria-labelledby="sim-selected-bill-heading" data-t="simw-selected-bill">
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
                  <span className="simw-receipt-base">目录原价 <SimPlainCost cost={quote.baseCost} /></span>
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

export function SimMethodologyCard() {
  return (
    <section className="simw-section-card ds-panel" aria-labelledby="sim-method-heading" data-t="simw-methodology">
      <h3 id="sim-method-heading" className="simw-card-title simw-method-title">
        <Icon name="calculator" />
        <span>计算方式</span>
      </h3>
      <div className="simw-method-grid">
        {METHOD_ITEMS.map(([title, body]) => (
          <div className="simw-method-item" key={title}>
            <h4>{title}</h4>
            <p>{body}</p>
          </div>
        ))}
      </div>
      <p className="note simw-approx-note" data-t="sim-approx-note">
        <Icon name="triangle-alert" className="ic warn" />
        近似属性只计已建模科技与文明加成。仅文本的独特科技与效果不计入；未建模的文明加成、圣物和英雄效果可能改变实战数值。
      </p>
    </section>
  );
}

export function SimRelatedToolsCard({ civ, civZh, duelExport }: { civ: string; civZh: string; duelExport: SimDuelExport }) {
  const noteId = useId();
  return (
    <ToolFooter
      dataT="simw-related-tools"
      related={{
        label: '相关工具',
        layout: 'pairs-2',
        links: [
          duelExport.supported
            ? {
                to: duelExport.href,
                label: '带方案去单位 PK',
                primary: true,
                testHook: 'simw-goto-duel',
                describedBy: noteId,
              }
            : {
                to: '/duel',
                label: '单位 PK',
                suffix: '（默认条件）',
                describedBy: noteId,
              },
          {
            to: `/formations?civ=${encodeURIComponent(civ)}`,
            label: `看${civZh}阵容`,
            suffix: '（仅带入文明）',
            testHook: 'simw-goto-formations',
          },
          { to: '/siege', label: '攻城拆建筑', suffix: '（默认条件）' },
          { to: `/building/82?tab=garrison&gmode=heal&civ=${encodeURIComponent(civ)}&age=3`, label: '建筑驻军回血' },
          { to: '/techs', label: '科技百科' },
          { to: '/units', label: '单位百科' },
        ],
      }}
    >
      {duelExport.supported && duelExport.mode === 'pair' ? (
        <div id={noteId} className="simw-duel-pair-note" data-t="simw-duel-pair-note">
          <p>
            <strong>A 方 · {duelExport.selfLabel}　B 方 · {duelExport.oppLabel}</strong>
          </p>
          <p>带入当前方案（A 方）与当前体检对手（B 方）打 1v1。不额外试加单项科技，对照文明不作敌方，对手圣物按 0 件计。</p>
        </div>
      ) : duelExport.supported && duelExport.mode === 'opp-degraded' ? (
        <p id={noteId} className="tool-foot-warn" data-t="simw-duel-opp-degraded">
          对手未带入。{duelExport.reason}仅带入 A 方，B 方默认，对照文明不作敌方。
        </p>
      ) : duelExport.supported ? (
        <p id={noteId}>方案仅带入 A 方，B 方默认，对照文明不作敌方。</p>
      ) : (
        <p id={noteId} className="tool-foot-warn" data-t="simw-duel-unsupported">
          单位 PK 无法完整接收当前方案，请重新选择。
        </p>
      )}
    </ToolFooter>
  );
}
