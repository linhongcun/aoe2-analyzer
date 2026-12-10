/** issue 2022：按需远程溅射友军误伤统计卡（friendlyFireDamage > 0 时呈现）与关闭态非真实物理提醒横幅。 */
import { formatHp } from '../../../domain/hpFormat';
import { UnitIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import type { FriendlyFireResultView } from '../logic/friendlyFireView';
import type { DuelEngineKind } from '../logic/sim2dAdapter';
import '../friendly-fire.css';

export interface FriendlyFireResultBoxProps {
  readonly engineKind: DuelEngineKind;
  readonly friendlyFireOnAllies: boolean;
  readonly hasModeledSplash: boolean;
  readonly result: FriendlyFireResultView | null;
  readonly onRestore?: () => void;
}

export function FriendlyFireResultBox({
  engineKind,
  friendlyFireOnAllies,
  hasModeledSplash,
  result,
  onRestore,
}: FriendlyFireResultBoxProps) {
  if (engineKind !== 'sim2d') return null;

  if (!friendlyFireOnAllies && hasModeledSplash) {
    return (
      <div className="ff-off-banner ds-subcard" role="status" data-t="duel-ff-off-banner">
        <div className="ff-off-body">
          <p className="ff-head-line">
            <Icon name="triangle-alert" className="ic ff-warn-ic" />
            <strong>已关闭远程溅射友军误伤（微操避伤参照）</strong>{' '}
            <span className="ff-badge is-warn">非真实物理</span>
          </p>
          <p className="ff-off-text">
            当前结果假设远程溅射完全避开己方友军，仅用于对照手动微操避伤的收益；实战默认物理下同侧落点内友军会受到溅射伤害。
          </p>
        </div>
        {onRestore && (
          <button type="button" className="ff-restore-btn" data-t="duel-ff-restore" onClick={onRestore}>
            <Icon name="rotate-ccw" className="ic" />
            <span>恢复真实友伤</span>
          </button>
        )}
      </div>
    );
  }

  if (!friendlyFireOnAllies || !result || !result.anyFriendlyFire) return null;

  return (
    <section
      className="ff-card ds-subcard"
      role="region"
      aria-label="本场远程溅射友军误伤统计"
      data-t="duel-ff-summary"
    >
      <p className="ff-head-line">
        <Icon name="crosshair" className="ic ff-bad-ic" />
        <strong>本场发生远程溅射友军误伤</strong>{' '}
        <span className="ff-badge is-bad">2D 真实物理实算</span>
      </p>
      <p className="ff-lead">以下为同侧远程溅射对己方单位造成的实际扣血与误杀，独立统计，不计入对敌累计输出与击杀：</p>
      <div className={`ff-sides${result.sides.length > 1 ? ' is-two' : ''}`}>
        {result.sides.map((s) => (
          <div key={s.side} className="ff-side-box" data-t={`duel-ff-side-${s.side}`}>
            <p className="ff-side-head">
              <strong>
                {s.side.toUpperCase()} 方 · {s.civZh}
              </strong>
              {s.civReduced && (
                <>
                  {' '}
                  <span className="ff-badge is-good" data-t={`duel-ff-jurchen-${s.side}`}>
                    <Icon name="shield-half" className="ic" />
                    女真减免 <span className="num nw">-50%</span> 已生效
                  </span>
                </>
              )}
            </p>
            <div className="ff-kpis">
              <div className="ff-kpi">
                <span className="ff-kpi-label">友伤造成伤害</span>
                <span className="ff-kpi-val num nw" data-t={`duel-ff-dmg-${s.side}`}>
                  {formatHp(s.totalDamage)} 点
                </span>
              </div>
              {s.totalKills > 0 && (
                <div className="ff-kpi">
                  <span className="ff-kpi-label">友伤误杀友军</span>
                  <span className="ff-kpi-val num nw" data-t={`duel-ff-kills-${s.side}`}>
                    {s.totalKills} 人
                  </span>
                </div>
              )}
            </div>
            {s.sources.length > 0 && (
              <div className="ff-sources">
                <span className="ff-sources-label">友伤来源：</span>
                <ul className="ff-sources-list">
                  {s.sources.map((src) => (
                    <li key={`${s.side}-${src.rowIndex}`} className="ff-source-item" data-t={`duel-ff-src-${s.side}-${src.rowIndex}`}>
                      <UnitIcon u={src.unit} />
                      <span>
                        {src.label}（友伤 <span className="num nw">{formatHp(src.damage)} 点</span>，
                        {src.kills > 0 ? (
                          <>
                            误杀 <span className="num nw">{src.kills} 人</span>
                          </>
                        ) : (
                          '未造成友军阵亡'
                        )}
                        ）
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {s.civReduced && (
              <p className="ff-jurchen-note" data-t={`duel-ff-jurchen-note-${s.side}`}>
                女真文明特性已按固定数据实算：本方军事单位受到的友军误伤伤害已减半（
                <span className="num nw">-50%</span>；村民、僧侣等非军事单位仍受{' '}
                <span className="num nw">100%</span>）。
              </p>
            )}
          </div>
        ))}
      </div>
      <p className="ff-foot">
        上方胜负、2D 回放、逐兵种战损与 <span className="num nw">10 局</span>均值参照均已同步计入本次友伤；如需对照手动微操避伤效果，可在上方切换关闭。
      </p>
    </section>
  );
}
