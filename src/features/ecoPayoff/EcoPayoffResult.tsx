import { Link } from 'react-router-dom';
import { RES_ZH } from '../../domain/ratings';
import { fmtClock } from '../../domain/realCost';
import type { EcoPayoffResult as EcoPayoffResultData } from '../../domain/ecoPayoff';
import { Icon } from '../../shared/ui/Icon';

const number = (n: number) => n.toLocaleString('zh-CN', { maximumFractionDigits: 2 });

function payoffLead(result: EcoPayoffResultData) {
  const name = result.target?.zh ?? '这项科技';
  if (result.state === 'free') return `${name}：自动免费，已获得。`;
  if (result.state === 'already') return `${name}：已研究，无新增投入。`;
  if (!result.complete) return `${name}：机制未完整核实，下面只展示已支持部分。`;
  if (result.balance === null) return `${name}：暂无有限的等采集平衡时间。`;
  return name;
}

/** Issue 1477：将非阻断说明中的百分比数值（如 +10%、10%）套上 .num.nw 防窄屏折行。 */
function renderInlineNumbers(text: string) {
  return text.split(/([+\-\u2212]?\d+(?:\.\d+)?%)/g).map((part, index) =>
    index % 2 === 1 ? (
      <span className="num nw" key={index}>
        {part}
      </span>
    ) : (
      part
    ),
  );
}

export function EcoPayoffResult({ result, errors }: { result: EcoPayoffResultData; errors: string[] }) {
  return (
    <div className="eco-results calc-dock-target" id="eco-result" tabIndex={-1} aria-live="polite">
      {errors.length ? (
        <section className="eco-card eco-errors ds-panel" role="alert">
          <p className="eco-lead" data-testid="eco-lead">
            当前方案无法计算，请先修正或重置。
          </p>
          <h2>当前方案无法计算</h2>
          <ul>
            {errors.map((e, i) => (
              <li key={i}>{e}</li>
            ))}
          </ul>
        </section>
      ) : (
        <>
          <section className={`ds-panel eco-card eco-result-card${result.state !== 'ready' ? ' is-good' : !result.complete ? ' is-warn' : ''}`}>
            <p className="eco-lead" data-testid="eco-lead">
              {result.balance !== null && result.state === 'ready' && result.complete ? (
                <>
                  {payoffLead(result)}：从现在起约 <span className="eco-number num nw">{fmtClock(result.balance)}</span>。
                </>
              ) : (
                payoffLead(result)
              )}
            </p>
            <h2>
              {result.target?.zh}：{result.state === 'free' ? '自动免费，已获得' : result.state === 'already' ? '已研究，无新增投入' : '现在研究'}
            </h2>
            {result.state === 'ready' && result.extraNotes.length > 0 && (
              <aside className="eco-extra-note ds-alert" data-testid="eco-extra-note" role="note">
                <Icon name="info" />
                <p>
                  <strong>额外未计入收益：</strong>
                  {renderInlineNumbers(result.extraNotes.join(' '))}
                </p>
              </aside>
            )}
            {result.state !== 'ready' && (
              <p className="note" data-testid="eco-already">
                基准已经拥有这项科技，不重复收费或计算增益。
              </p>
            )}
            {!result.complete && (
              <p className="eco-incomplete" data-testid="eco-incomplete">
                该文明存在未完整计入的机制，以下为已支持部分；停止等采集时间平衡结论。
              </p>
            )}
            <div className="eco-stat">
              <span>研究用时</span>
              <strong className="num nw" data-testid="eco-research-time">
                {number(result.time)} 秒
              </strong>
            </div>
            <h3>新增研究费用</h3>
            <div className="eco-costs ds-grid-2">
              {result.resources.map((r) => (
                <span key={r.key}>
                  {RES_ZH[r.key]}{' '}
                  <b className="num nw" data-testid={'eco-cost-' + r.key}>
                    {number(r.cost)}
                  </b>
                </span>
              ))}
            </div>
            {result.costNotes.length > 0 && <p className="note">科研修正：{result.costNotes.join('；')}</p>}
            <p className="note">研究期间村民照常采集；完成后才开始累计额外收入。</p>
          </section>
          <section className="eco-card ds-panel">
            <h2>逐资源收入与增量</h2>
            <div className="eco-resource-grid ds-grid-2">
              {result.resources.map((r) => (
                <article className="eco-resource ds-inset" key={r.key} data-testid={'eco-resource-' + r.key}>
                  <h3>
                    {RES_ZH[r.key]} · <span className="eco-number num nw">{r.workers} 人</span>
                  </h3>
                  <dl>
                    <div>
                      <dt>基准收入</dt>
                      <dd className="num nw">{number(r.beforeIncome)} / 分钟</dd>
                    </div>
                    <div>
                      <dt>完成后收入</dt>
                      <dd className="num nw">{number(r.afterIncome)} / 分钟</dd>
                    </div>
                    <div>
                      <dt>每分钟增量</dt>
                      <dd className="num nw">{number(r.gainPerMinute)}</dd>
                    </div>
                    <div>
                      <dt>观察期累计增量</dt>
                      <dd className="num nw" data-testid={'eco-gain-' + r.key}>
                        {number(r.gain)}
                      </dd>
                    </div>
                  </dl>
                  <small>
                    单村民：<span className="num nw">{number(r.beforeRate * 60)}</span> 至 <span className="num nw">{number(r.afterRate * 60)} / 分钟</span>
                  </small>
                </article>
              ))}
            </div>
            <p className="note">累计增量是额外采集量，尚未扣除上方研究费用；各资源分别核对，不直接相加。</p>
          </section>
          <section className="eco-card ds-panel">
            <h2>等采集时间收支平衡</h2>
            <p className="eco-balance" data-testid="eco-balance">
              {!result.complete ? (
                '机制未完整核实，暂不提供'
              ) : result.state !== 'ready' ? (
                '基准已拥有，无需再次计算'
              ) : result.balance === null ? (
                '零人数或无增益，无有限平衡时间'
              ) : (
                <>
                  从现在起约 <span className="num nw">{fmtClock(result.balance)}</span>
                </>
              )}
            </p>
            <p className="note">这是一种静态村民劳动量估算，不是现金流回本、市场换算或实战建议。</p>
            {result.complete && (
              <>
                <div className="eco-stat">
                  <span>投入折合劳动量</span>
                  <b className="eco-number num nw">{number(result.investment)} 村民秒</b>
                </div>
                <div className="eco-stat">
                  <span>观察期额外劳动量</span>
                  <b className="eco-number num nw">{number(result.windowLabourGain)} 村民秒</b>
                </div>
              </>
            )}
            <details>
              <summary>查看折算公式与限制</summary>
              <p>投入劳动量 = 各资源研究费用分别除以该资源基准单村民每秒速率，再合计。每秒收益劳动量 = 各资源每秒增量分别除以其基准单村民每秒速率，再合计。</p>
              <p>平衡时刻 = 研究用时 + 投入劳动量 ÷ 每秒收益劳动量。累计增量 = 完成后的每秒增量 × max(0，观察期秒数 − 研究用时)。</p>
              <p>
                食物按农田基准，不计播种、农田容量和补种木材。资源点不耗尽，不计人口增长、研究奖励、TC 机会成本、军压或战斗损失；推车的实战价值不由本页评判。
              </p>
            </details>
          </section>
          {result.warnings.length > 0 && (
            <section className="eco-card eco-warnings ds-panel">
              <h2>具体未计入项</h2>
              <ul>
                {result.warnings.map((w) => (
                  <li key={w}>{w}</li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
      <p className="note eco-source">
        数据：DE Update {__DATA_SOURCES__.patch.build}，固定游戏 .dat 导出。<Link to="/about-data">查看数据来源</Link>
      </p>
    </div>
  );
}
