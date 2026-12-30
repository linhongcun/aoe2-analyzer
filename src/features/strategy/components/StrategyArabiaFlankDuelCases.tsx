/**
 * 阿拉伯边路步弓页尾 F1–F5 预校验 2D 实景复跑卡（issue 2673 / issue 2682）。
 * 零 sim2d-runtime 导入；折叠头含 F1–F5 编号与编组；仅在 modelStatus === 'ready' 且无非法条件时启用链接。
 */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ARABIA_FLANK_DUEL_CASES } from '../../../domain/strategyArabiaFlankMatrix';
import { Icon } from '../../../shared/ui/Icon';

export interface StrategyArabiaFlankDuelCasesProps {
  readonly disabled: boolean;
  readonly disabledReason?: string;
}

const TOKEN_RE = /(\d+,\d+|\d+\/\d+|\d+\.\d+\s*秒|\d+\.\d+\s*–\s*\d+\.\d+\s*秒|\d+(?:\.\d+)?:\d+|\d+\s*资|\d+\s*次)/gu;

function renderTokens(text: string) {
  return text.split(TOKEN_RE).map((part, i) => (i % 2 === 1 ? <span key={i} className="num nw">{part}</span> : part));
}

export function StrategyArabiaFlankDuelCases({ disabled, disabledReason }: StrategyArabiaFlankDuelCasesProps) {
  const [sectionOpen, setSectionOpen] = useState(true);
  return (
    <section className="st-card" aria-labelledby="af-duel-cases-heading">
      <div className="st-afi-duel-head">
        <h2 id="af-duel-cases-heading">固定编组复跑（F1–F5）</h2>
        <button
          type="button"
          className="st-btn st-btn-ghost st-duel-toggle"
          aria-expanded={sectionOpen}
          aria-controls="af-duel-cases-grid"
          onClick={() => setSectionOpen((v) => !v)}
        >
          <span>{sectionOpen ? '收起 F1–F5 编组' : '展开 F1–F5 编组'}</span>
          <Icon name={sectionOpen ? 'chevron-up' : 'chevron-down'} className="ic" />
        </button>
      </div>
      <p className="st-muted-xs">以下 <span className="num nw">5 组</span>单局与十局样本不随己方条件改变（中性标靶中国）。</p>
      {sectionOpen && (
        <div id="af-duel-cases-grid" className="st-af-duel-grid">
          {ARABIA_FLANK_DUEL_CASES.map((c) => {
            const href = disabled ? null : c.href();
            return (
              <article key={c.key} className="st-fi-duel-card">
                <div className="st-afi-duel-head">
                  <h3>F{c.index} · {c.title}</h3>
                  <span className="st-fi-tag is-over">随机交战</span>
                </div>
                <p className="st-muted-xs">{c.matchup}</p>
                <p className="st-muted-xs">{renderTokens(c.costNote)}</p>
                <div className="st-fi-sample-cell">
                  <span className="st-fi-kv-label">默认单局 · 种子 188329</span>
                  <strong>{renderTokens(c.singleResult)}</strong>
                </div>
                <div className="st-fi-sample-cell">
                  <span className="st-fi-kv-label">另跑 10 局蒙特卡洛（不含首局）</span>
                  <span>{renderTokens(c.batch10Result)}</span>
                </div>
                <p className="st-muted-xs">{renderTokens(c.extraNote)}</p>
                {href ? (
                  <Link className="st-fi-duel-link" to={href}>
                    <Icon name="swords" className="ic" />
                    <span>在单位 PK 复跑 · F{c.index}</span>
                  </Link>
                ) : (
                  <span className="st-muted-xs" aria-disabled="true">
                    {disabledReason ?? '修正条件并等待数据就绪后可用。'}
                  </span>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
