/** 雷达右侧竖排核心输出 KPI 栈（裸 DPS 主卡 + 攻击节奏：竖排攻击间隔与出手前摇；零 Router 依赖，issue 1941）。 */
import type { ReactNode } from 'react';
import { formatAttackDelaySeconds } from '../../../domain/attackDelayFormat';
import { DPS_UNAVAILABLE_REASON } from '../../../domain/duel';
import type { Unit } from '../../../domain/types';
import { fmtFixed2, type UnitCorePreviewResult, type UnitCoreStatDelta } from '../../../domain/unitCorePreview';
import type { UnitPortraitDpsView } from '../../../domain/unitPortrait';
import { Icon } from '../../../shared/ui/Icon';
import { CoreDeltaParts } from './unitCoreDeltaParts';

function BaseRef({ delta }: { delta: UnitCoreStatDelta }) {
  return (
    <span className="ud-core-base-ref">
      基础 <span className="num nw">{delta.baseText}</span>
    </span>
  );
}

function EliteRofDelta({ n }: { n: number | undefined }) {
  if (n == null || n === 0) return null;
  const good = n < 0;
  const text = `${n > 0 ? '+' : ''}${Math.round(n * 100) / 100}`;
  return (
    <span className={good ? 'ud-up' : 'ud-down'}>
      相对普通 <span className="num nw">{text}</span>
    </span>
  );
}

export function UnitCoreOutputStack({
  u,
  base,
  elite,
  hasAttack,
  dps,
  preview,
  showDps = true,
}: {
  u: Unit;
  base: Unit;
  elite: boolean;
  hasAttack: boolean;
  dps: UnitPortraitDpsView;
  preview?: UnitCorePreviewResult;
  showDps?: boolean;
}) {
  const packed = u.id === 331;
  const canShowInterval = packed || hasAttack;
  const delay = u.attackDelaySeconds;
  const hasDelay = typeof delay === 'number' && Number.isFinite(delay) && delay >= 0;
  const rof = preview?.rof;
  const repeats = preview ? rof?.applicable === true : canShowInterval && u.rof > 0;
  const rofValue = preview ? rof?.valueText : fmtFixed2(u.rof);
  const timingHeading = preview ? preview.timingHeading : '攻击节奏（目录基础值）';

  const rofSub: ReactNode = repeats ? (
    preview ? (
      rof?.delta ? (
        <BaseRef delta={rof.delta} />
      ) : null
    ) : (
      <>
        {!packed && <div>连续攻击时，两次出手的间隔。</div>}
        <EliteRofDelta n={elite && base.rof > 0 ? u.rof - base.rof : undefined} />
      </>
    )
  ) : undefined;

  return (
    <div className="ud-output-stack ds-stack-md" data-t="unit-core-output-stack">
      {showDps && (
        <div className="ud-dps-kpi ds-subcard" data-t="unit-core-dps">
          <div className="ud-stat-lab">
            <Icon name="swords" />
            <span>裸 DPS</span>
          </div>
          {dps.applicable ? (
            <>
              <div className="ud-stat-val-row ds-wrap">
                <div className="ud-stat-val ud-dps-val">
                  <span className="num nw">{dps.valueText}</span>
                </div>
                {dps.clampNoteText && (
                  <span className={`ud-clamp-pill is-${dps.clampKind}`} data-t="unit-core-dps-clamp">
                    {dps.clampNoteText}
                  </span>
                )}
              </div>
              {preview && dps.delta && <CoreDeltaParts parts={dps.delta.parts} />}
              <div className="ud-stat-sub">
                {preview && dps.delta ? (
                  <>
                    <BaseRef delta={dps.delta} />
                    {' · '}
                    <span>{dps.footnote}</span>
                  </>
                ) : (
                  dps.footnote
                )}
              </div>
            </>
          ) : (
            <>
              <div className="ud-stat-val ud-dps-val">
                <span className="ud-stat-reason" data-t="dps-reason">
                  不适用
                </span>
              </div>
              <div className="ud-stat-sub">{dps.unavailableReason}</div>
            </>
          )}
        </div>
      )}

      <p className="ud-timing-head">{timingHeading}</p>

      <div className="ud-attack-timing" role="group" aria-label={preview ? preview.timingHeading : '目录基础攻击计时'}>
        <div className="ud-stat" data-stat="rof">
          <div className="ud-stat-lab">
            <Icon name="clock" />
            {packed ? '攻击间隔（展开态）' : '攻击间隔'}
          </div>
          <div className="ud-stat-val">
            {repeats ? (
              <span className="num nw">
                {rofValue}
                {packed ? '秒' : ' 秒'}
              </span>
            ) : canShowInterval ? (
              <span className="ud-stat-reason" data-t="rof-reason">
                {DPS_UNAVAILABLE_REASON}
              </span>
            ) : (
              <span className="ud-stat-reason">不适用：无普通攻击</span>
            )}
          </div>
          {repeats && rof?.delta ? <CoreDeltaParts parts={rof.delta.parts} /> : null}
          {rofSub ? <div className="ud-stat-sub">{rofSub}</div> : null}
        </div>

        {hasAttack && !packed && (
          <div className="ud-stat" data-stat="attack-delay">
            <div className="ud-stat-lab">
              <Icon name="sword" />
              出手前摇
            </div>
            <div className="ud-stat-val">
              {hasDelay ? (
                <span className="num nw">{formatAttackDelaySeconds(delay)} 秒</span>
              ) : (
                <span className="ud-stat-reason">暂无数据</span>
              )}
            </div>
            <div className="ud-stat-sub">{hasDelay ? '从攻击动作开始到出手，不含弹道飞行时间。' : '当前形态未收录前摇秒数。'}</div>
          </div>
        )}
      </div>
    </div>
  );
}
