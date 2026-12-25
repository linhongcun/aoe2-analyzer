/**
 * issue 2047 / 2230：结果区战场环境复述、被动提示与回到唯一环境编辑处（严禁挂 role="alert"）。
 */
import { Icon } from '../../../shared/ui/Icon';
import type { DuelBattleEnvView } from '../logic/duelEnvView';
import type { DuelEngineKind, Sim2dFallbackNotice } from '../logic/sim2dAdapter';

const fmtMult = (m: number) => `×${m.toFixed(2)}`;
const fmtPct = (delta: number) => `${delta >= 0 ? '+' : ''}${Math.round(delta * 100)}%`;

export function BattleEnvResultBanner({
  envView,
  engineKind = 'sim2d',
  fallbackKind,
}: {
  readonly envView?: DuelBattleEnvView | null;
  readonly engineKind?: DuelEngineKind;
  readonly fallbackKind?: Sim2dFallbackNotice['kind'];
}) {
  if (!envView) return null;
  const { highSide, lowSide, highCivZh, highMult, lowMult, highAtkBonus, lowDefMod, hasHighAtkPassive, hasHighDefPassive, effectiveTerrain, effectiveStaggered, hasAnyStaggered } = envView;
  const H = highSide ? highSide.toUpperCase() : '';
  const L = lowSide ? lowSide.toUpperCase() : '';
  const focusEnvEditor = () => {
    const selected =
      document.querySelector<HTMLElement>('[data-t="duel-env-el-group"] [aria-checked="true"]') ??
      document.querySelector<HTMLElement>('[data-t="duel-env-bar"]');
    if (!selected) return;
    selected.scrollIntoView({
      block: 'center',
      behavior: typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    });
    selected.focus({ preventScroll: true });
  };
  if (engineKind !== 'sim2d') {
    const ending =
      fallbackKind === 'over-unit-cap'
        ? '将每侧调至 120 个实体以内，进入 2D 后生效。'
        : engineKind === 'analytic-fallback'
          ? '重新尝试 2D 推演，成功后生效。'
          : '换用支持 2D 的单位后生效。';
    return (
      <section
        className="env-res-banner"
        role="region"
        aria-label="本场战场环境说明"
        data-t="duel-env-result-banner"
      >
        <div className="env-res-head">
          <strong className="env-res-title">
            <Icon name="map" className="ic" />
            <span>{envView.isDefault ? '本场战场环境：平地 · 标准开阔（默认）' : '已选战场环境（本局暂未计入）'}</span>
          </strong>
          <button type="button" className="br-link-btn env-res-edit" data-t="duel-env-edit" onClick={focusEnvEditor}>
            调整战场环境
          </button>
        </div>
        <div className="env-res-body">
          {envView.isDefault ? (
            <p>{engineKind === 'analytic-fallback' ? '本局快速解析无额外地形修正。' : '本局静态对照无额外地形修正。'}</p>
          ) : (
            <p>
              {envView.shortLabel}。所选参数已保留在页面和分享链接中。{ending}
            </p>
          )}
        </div>
      </section>
    );
  }

  const passiveLead = hasHighAtkPassive
    ? `已按固定数据自动叠加${highCivZh}高地额外 ${fmtPct(highAtkBonus)} 伤害（与常规 +25% 加算合计 ${fmtPct(highMult - 1)}）；`
    : hasHighDefPassive
      ? `已按固定数据自动叠加${highCivZh}高地额外 ${fmtPct(lowDefMod)} 承伤（与常规 -25% 加算合计 ${fmtPct(lowMult - 1)}）；`
      : '';

  return (
    <section
      className={`env-res-banner${envView.hasAnyCivPassive ? ' is-passive' : ''}`}
      role="region"
      aria-label="本场战场环境说明"
      data-t="duel-env-result-banner"
    >
      <div className="env-res-head">
        <strong className="env-res-title">
          <Icon name={highSide ? 'trending-up' : 'map'} className="ic" />
          <span>本场战场环境：{envView.shortLabel}</span>
        </strong>
        <button type="button" className="br-link-btn env-res-edit" data-t="duel-env-edit" onClick={focusEnvEditor}>
          调整战场环境
        </button>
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
                  {hasHighDefPassive ? `${highCivZh}高地被动 · 承伤 ` : `${L} 打 ${H} `}
                  <span className="num nw">{fmtMult(lowMult)}</span>（<span className="num nw">{fmtPct(lowMult - 1)}</span>）
                </span>
              </span>
            </>
          )}
          {effectiveTerrain === 'chokepoint' && (
            <span className="env-res-pill is-accent" data-t="duel-env-res-tf-pill">
              <span>
                窄口 <span className="num nw">4.0 格</span>通道
              </span>
            </span>
          )}
          {hasAnyStaggered && (
            <span className="env-res-pill is-accent" data-t="duel-env-res-sf-pill">
              <span>
                {effectiveStaggered === 'ab' ? '双方散阵' : effectiveStaggered === 'a' ? 'A 散阵' : 'B 散阵'} <span className="num nw">2.0×</span> 错排
              </span>
            </span>
          )}
        </div>
      </div>

      <div className="env-res-body">
        {envView.isDefault && <p>当前为平地 · 标准开阔（默认），已按本局实际模型计入；无高地、阵型或窄口修正。</p>}
        {highSide && (
          <p>
            {passiveLead}全程按固定阵营高程差结算高地倍率（独立副弹丸与固定真伤践踏免高地，最外层保底 <span className="num nw">1 点</span>
            伤害；不模拟战中上下坡移位）。
          </p>
        )}
        {hasAnyStaggered && (
          <p>
            {effectiveStaggered === 'ab' ? '双方' : effectiveStaggered === 'a' ? 'A 方' : 'B 方'}开局按 <span className="num nw">2.0 倍</span>间距与奇偶排交错布阵，显著分散远程溅射与直线穿透覆盖；本局 2D 回放、10
            局均值参照与分享图均已同步生效。
          </p>
        )}
        {effectiveTerrain === 'chokepoint' && (
          <p>
            全员受 <span className="num nw">±2.0 格</span>（净宽 <span className="num nw">4.0 格</span>）对称通道边界约束，限制侧翼绕后包抄；本局 2D 回放、10
            局均值参照与分享图均已同步生效。
          </p>
        )}
      </div>
    </section>
  );
}
