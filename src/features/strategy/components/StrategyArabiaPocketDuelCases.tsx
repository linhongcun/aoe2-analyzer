/**
 * 阿拉伯中路斥候与骑兵支援页尾 P1–P5 固定基准 2D 实景复跑卡（issue 2674 / issue 2682）。
 * 零 sim2d-runtime 导入；折叠头含 P1–P5 编号与编组；当 invalidFields 非空或模型未就绪时彻底剥离可导航 href。
 */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ARABIA_POCKET_DUEL_CASES } from '../../../domain/strategyArabiaPocketMatrix';
import { Icon } from '../../../shared/ui/Icon';

export interface StrategyArabiaPocketDuelCasesProps {
  readonly disabled: boolean;
  readonly disabledReason?: string;
}

const TOKEN_RE = /(\d+,\d+|\d+\/\d+|\d+\.\d+\s*秒|\d+\.\d+×|\d+\s*对\s*\d+\s*资|\d+\s*资)/gu;

function renderTokens(text: string) {
  return text.split(TOKEN_RE).map((part, i) => (i % 2 === 1 ? <span key={i} className="num nw">{part}</span> : part));
}

export function StrategyArabiaPocketDuelCases({ disabled, disabledReason }: StrategyArabiaPocketDuelCasesProps) {
  const [sectionOpen, setSectionOpen] = useState(true);
  return (
    <section className="st-card" aria-labelledby="pk-duel-cases-heading">
      <div className="st-afi-duel-head">
        <h2 id="pk-duel-cases-heading">固定编组复跑（P1–P5）</h2>
        <button
          type="button"
          className="st-btn st-btn-ghost st-duel-toggle"
          aria-expanded={sectionOpen}
          aria-controls="pk-duel-cases-grid"
          onClick={() => setSectionOpen((v) => !v)}
        >
          <span>{sectionOpen ? '收起 P1–P5 编组' : '展开 P1–P5 编组'}</span>
          <Icon name={sectionOpen ? 'chevron-up' : 'chevron-down'} className="ic" />
        </button>
      </div>
      <p className="st-muted-xs">
        以下 <span className="num nw">5 组</span>单局与十局样本不随己方条件改变，也不代表实战胜率；标准中性标靶以中国代入（研究费降 <span className="num nw">5%</span> 不入 2D 仿真）。
      </p>
      {sectionOpen && (
        <div id="pk-duel-cases-grid" className="st-pk-duel-grid">
          {ARABIA_POCKET_DUEL_CASES.map((c) => {
            const href = disabled ? null : c.href();
            return (
              <article key={c.key} className={`st-fi-duel-card${c.index === 3 ? ' is-wide' : ''}`}>
                <div className="st-afi-duel-head">
                  <h3>P{c.index} · {c.title}</h3>
                  <span className={`st-fi-tag${c.deterministic ? '' : ' is-over'}`}>{c.conditionTag}</span>
                </div>
                <p className="st-muted-xs">{c.matchup}</p>
                <p className="st-muted-xs">{renderTokens(c.budgetNote)}</p>
                <div className={c.batch10Result ? 'st-afi-duel-split' : ''}>
                  <div className="st-fi-sample-cell">
                    <span className="st-fi-kv-label">{c.deterministic ? '确定性单局' : '默认单局 · 种子 188329'}</span>
                    <strong>{renderTokens(c.singleResult)}</strong>
                  </div>
                  {c.batch10Result && (
                    <div className="st-fi-sample-cell">
                      <span className="st-fi-kv-label">另跑 10 局蒙特卡洛（不含首局）</span>
                      <span>{renderTokens(c.batch10Result)}</span>
                    </div>
                  )}
                </div>
                <p className="st-muted-xs">{renderTokens(c.extraNote)}</p>
                {href ? (
                  <Link className="st-fi-duel-link" to={href}>
                    <Icon name="swords" className="ic" />
                    <span>复跑 P{c.index}</span>
                  </Link>
                ) : (
                  <span className="st-muted-xs" aria-disabled="true">
                    {disabledReason ?? '请先修正条件并等待地图数据就绪。'}
                  </span>
                )}
              </article>
            );
          })}
        </div>
      )}
      <p className="st-muted-xs st-fi-mt">P2、P3 页底「回查科技体检」只针对单兵入口，不影响混编实算。</p>
    </section>
  );
}
