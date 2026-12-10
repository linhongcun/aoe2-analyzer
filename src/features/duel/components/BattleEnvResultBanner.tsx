/**
 * issue 2047：结果区非默认 2D 战场环境与高地文明被动提示卡（仅在 2D 仿真生效且非默认态渲染，严禁挂 role="alert"）。
 */
import { Icon } from '../../../shared/ui/Icon';
import type { DuelBattleEnvView } from '../logic/duelEnvView';

const fmtMult = (m: number) => `×${m.toFixed(2)}`;
const fmtPct = (delta: number) => `${delta >= 0 ? '+' : ''}${Math.round(delta * 100)}%`;

export function BattleEnvResultBanner({ envView }: { readonly envView?: DuelBattleEnvView | null }) {
  if (!envView || envView.isDefault) return null;

  const { highSide, lowSide, highCivZh, highMult, lowMult, highAtkBonus, lowDefMod, hasHighAtkPassive, hasHighDefPassive, effectiveTf } = envView;
  const H = highSide ? highSide.toUpperCase() : '';
  const L = lowSide ? lowSide.toUpperCase() : '';

  const passiveLead = hasHighAtkPassive
    ? `已按固定数据自动叠加${highCivZh}高地额外 ${fmtPct(highAtkBonus)} 伤害（与常规 +25% 加算合计 ${fmtPct(highMult - 1)}）；`
    : hasHighDefPassive
      ? `已按固定数据自动叠加${highCivZh}高地额外 ${fmtPct(lowDefMod)} 承伤（与常规 -25% 加算合计 ${fmtPct(lowMult - 1)}）；`
      : '';

  return (
    <section
      className={`ds-subcard env-res-banner${envView.hasAnyCivPassive ? ' is-passive' : ''}`}
      role="region"
      aria-label="本场战场环境说明"
      data-t="duel-env-result-banner"
    >
      <div className="env-res-head">
        <strong className="env-res-title">
          <Icon name={highSide ? 'trending-up' : 'map'} className="ic" />
          <span>本场战场环境：{envView.shortLabel}</span>
        </strong>
        <div className="env-res-pills">
          {highSide && lowSide && (
            <>
              <span className={`env-res-pill${hasHighAtkPassive ? ' is-good' : ' is-accent'}`} data-t="duel-env-res-high-pill">
                {hasHighAtkPassive && <Icon name="check" className="ic" />}
                <span>
                  {hasHighAtkPassive ? `${highCivZh}高地被动 · ` : ''}
                  {H} 打 {L} <span className="num nw">{fmtMult(highMult)}</span>（<span className="num nw">{fmtPct(highMult - 1)}</span>）
                </span>
              </span>
              <span className={`env-res-pill${hasHighDefPassive ? ' is-good' : ' is-neutral'}`} data-t="duel-env-res-low-pill">
                {hasHighDefPassive && <Icon name="shield" className="ic" />}
                <span>
                  {hasHighDefPassive
                    ? `${highCivZh}高地被动 · 承伤 `
                    : `${L} 打 ${H} `}
                  <span className="num nw">{fmtMult(lowMult)}</span>（<span className="num nw">{fmtPct(lowMult - 1)}</span>）
                </span>
              </span>
            </>
          )}
          {effectiveTf === 'staggered' && (
            <span className="env-res-pill is-accent" data-t="duel-env-res-tf-pill">
              <span>
                散阵 <span className="num nw">2.0×</span> 错排
              </span>
            </span>
          )}
          {effectiveTf === 'chokepoint' && (
            <span className="env-res-pill is-accent" data-t="duel-env-res-tf-pill">
              <span>
                窄口 <span className="num nw">4.0 格</span>通道
              </span>
            </span>
          )}
        </div>
      </div>

      <div className="env-res-body">
        {highSide && (
          <p>
            {passiveLead}全程按固定阵营高程差结算高地倍率（独立副弹丸与固定真伤践踏免高地，最外层保底 <span className="num nw">1 点</span>伤害；不模拟战中上下坡移位）。
          </p>
        )}
        {effectiveTf === 'staggered' && (
          <p>
            双方开局按 <span className="num nw">2.0 倍</span>间距与奇偶排交错布阵，显著分散远程溅射与直线穿透覆盖；下方 2D 回放、10 局均值参照与分享图均已同步生效。
          </p>
        )}
        {effectiveTf === 'chokepoint' && (
          <p>
            全员受 <span className="num nw">±2.0 格</span>（净宽 <span className="num nw">4.0 格</span>）对称通道边界约束，限制侧翼绕后包抄；下方 2D 回放、10 局均值参照与分享图均已同步生效。
          </p>
        )}
      </div>
    </section>
  );
}
