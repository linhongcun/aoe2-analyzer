/** 竞技场直帝专题页尾 2 组纯自身 2D 自检卡片（issue 2661，分离标注默认单局与 10 局蒙特卡洛）。 */
import { Link } from 'react-router-dom';
import { FAST_IMPERIAL_SELF_CHECK_SCENARIOS } from '../../../domain/strategyArenaFastImperialEco';
import { Icon } from '../../../shared/ui/Icon';

export interface StrategyFastImperialSelfChecksProps {
  readonly disabled: boolean;
}

const TOKEN_RE = /(\d+A–\d+B|\d+\/\d+|\d+\.\d+\s*秒|\d+\.\d+)/gu;

/** 仅给独立数值与单位组加 .num.nw，允许句内自然换行以免窄屏双列互盖（issue 2661 R1 P1-3）。 */
function renderResultText(text: string) {
  return text.split(TOKEN_RE).map((part, i) => (i % 2 === 1 ? <span key={i} className="num nw">{part}</span> : part));
}

export function StrategyFastImperialSelfChecks({ disabled }: StrategyFastImperialSelfChecksProps) {
  return (
    <section className="st-card" aria-labelledby="fi-selfcheck-heading">
      <h2 id="fi-selfcheck-heading">直帝自身 2D 自检</h2>
      <p className="st-muted-xs">固定样本对照自身配兵与科技取舍。切换上方文明不改变以下固定例题，默认单局与另跑 10 局蒙特卡洛分开列示。</p>
      <div className="st-fi-ledger-grid">
        {FAST_IMPERIAL_SELF_CHECK_SCENARIOS.map((sc) => {
          const variants = [
            { k: 'p', lbl: sc.primaryLabel, det: sc.primaryDetail, s: sc.primarySingleSeed, b: sc.primaryBatch10, href: disabled ? null : sc.primaryHref(), btn: sc.key === 'screen' ? '护炮' : '满科技' },
            { k: 'a', lbl: sc.altLabel, det: sc.altDetail, s: sc.altSingleSeed, b: sc.altBatch10, href: disabled ? null : sc.altHref(), btn: sc.key === 'screen' ? '无前排' : '裸直帝' },
          ];
          return (
            <article key={sc.key} className="st-fi-duel-card">
              <h3>{sc.title}</h3>
              <p className="st-muted-xs">{sc.techSummary} · {sc.costNote}</p>
              {variants.map((v) => (
                <div key={v.k} className="st-fi-var">
                  <div className="st-fi-kv-sub"><strong>{v.lbl}</strong> · {v.det}</div>
                  <div className="st-fi-duel-samples">
                    {[['默认单局', v.s], ['10 局蒙特卡洛', v.b]].map(([k, val]) => (
                      <div key={k} className="st-fi-sample-cell">
                        <span className="st-fi-kv-label">{k}</span>
                        <strong>{renderResultText(val!)}</strong>
                      </div>
                    ))}
                  </div>
                  {v.href ? (
                    <Link className="st-fi-duel-link" to={v.href}>
                      <Icon name="swords" className="ic" />
                      <span>带入单位 PK（{v.btn}）</span>
                    </Link>
                  ) : (
                    <span className="st-muted-xs" aria-disabled="true">{disabled ? '修正条件后可用。' : '暂不可用'}</span>
                  )}
                </div>
              ))}
            </article>
          );
        })}
      </div>
    </section>
  );
}
