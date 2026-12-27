/** 竞技场第 4 专题「反直帝」页尾 5 组预校验 2D 实景复跑卡（issue 2662）。 */
import { Link } from 'react-router-dom';
import { ANTI_FI_DUEL_CASES } from '../../../domain/strategyArenaAntiFastImperialMatrix';
import { Icon } from '../../../shared/ui/Icon';

export interface StrategyAntiFastImperialDuelCasesProps {
  readonly disabled: boolean;
}

const TOKEN_RE = /(\d+,\d+|\d+\/\d+|\d+\.\d+\s*秒|\d+\.\d+\s*–\s*\d+\.\d+\s*秒|\d+\s*–\s*\d+|\d+\s*资|\d+\s*伤|\d+\s*次)/gu;

/** 仅给独立数值与单位组加 .num.nw，允许句内自然换行防窄屏重叠（issue 2662）。 */
function renderTokens(text: string) {
  return text.split(TOKEN_RE).map((part, i) => (i % 2 === 1 ? <span key={i} className="num nw">{part}</span> : part));
}

export function StrategyAntiFastImperialDuelCases({ disabled }: StrategyAntiFastImperialDuelCasesProps) {
  return (
    <section className="st-card" aria-labelledby="afi-duel-cases-heading">
      <h2 id="afi-duel-cases-heading">5 组实景复跑</h2>
      <p className="st-muted-xs">固定样本对照，不随上方文明改变。建筑倒塌时刻与终局时刻分开列示，随机交战分开标示默认单局与另跑 10 局蒙特卡洛。</p>
      <div className="st-afi-duel-grid">
        {ANTI_FI_DUEL_CASES.map((c) => {
          const href = disabled ? null : c.href();
          return (
            <article key={c.key} className={`st-fi-duel-card${c.index === 3 ? ' is-wide' : ''}`}>
              <div className="st-afi-duel-head">
                <h3>第 {c.index} 组 · {c.title}</h3>
                {c.stochastic && <span className="st-fi-tag is-over">随机交战</span>}
              </div>
              <p className="st-muted-xs">{c.matchup}</p>
              <p className="st-muted-xs">{renderTokens(c.techAndCost)}</p>
              <div className="st-afi-duel-split">
                <div className="st-fi-sample-cell">
                  <span className="st-fi-kv-label">{c.buildingLabel}</span>
                  <strong>{renderTokens(c.buildingResult)}</strong>
                </div>
                <div className="st-fi-sample-cell">
                  <span className="st-fi-kv-label">{c.stochastic ? '默认单局结果' : '终局与幸存'}</span>
                  <strong>{renderTokens(c.endResult)}</strong>
                </div>
              </div>
              <p className="st-muted-xs">{c.stochastic ? `另跑 10 局 · 不含默认局：${c.batch10}` : c.batch10} {c.extraNote}</p>
              {href ? (
                <Link className="st-fi-duel-link" to={href}>
                  <Icon name="swords" className="ic" />
                  <span>带入单位 PK · 第 {c.index} 组</span>
                </Link>
              ) : (
                <span className="st-muted-xs" aria-disabled="true">
                  {disabled ? '修正条件后可用。' : '暂不可用'}
                </span>
              )}
            </article>
          );
        })}
      </div>
    </section>
  );
}
