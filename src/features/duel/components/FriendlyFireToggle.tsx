/** issue 2022：非 1v1 含已建模标准远程溅射单位时的条件轻量战场级「远程溅射友军误伤」全局开关。 */
import { SIM2D_MAX_PER_SIDE } from '../../../domain/sim2d/types';
import { Icon } from '../../../shared/ui/Icon';
import { radioKeyboard } from './radioKeyboard';
import '../friendly-fire.css';

export interface FriendlyFireToggleProps {
  readonly enabled: boolean;
  readonly splashUnitNames: readonly string[];
  readonly hasJurchenReduction: boolean;
  readonly isOverCap?: boolean;
  readonly capLimit?: number;
  readonly onChange: (enabled: boolean) => void;
}

export function FriendlyFireToggle({
  enabled,
  splashUnitNames,
  hasJurchenReduction,
  isOverCap = false,
  capLimit = SIM2D_MAX_PER_SIDE,
  onChange,
}: FriendlyFireToggleProps) {
  const isOff = !enabled && !isOverCap;
  const statusTone = isOverCap ? 'is-neutral' : isOff ? 'is-warn' : hasJurchenReduction ? 'is-good' : 'is-default';

  return (
    <section
      className={`ds-subcard ff-toggle${isOff ? ' is-off' : ''}${isOverCap ? ' is-overcap' : ''}`}
      data-t="duel-ff-toggle"
      aria-label="远程溅射友军误伤"
    >
      <div className="ff-toggle-info">
        <div className="ff-toggle-head">
          <span className="ff-toggle-title">
            <Icon name={enabled ? 'crosshair' : 'shield'} className="ic" />
            <span>远程溅射友军误伤</span>
          </span>{' '}
          <span className={`ff-status-pill ${statusTone}`} data-t="duel-ff-status">
            {isOverCap ? (
              '超 2D 上限 · 解析暂不计'
            ) : isOff ? (
              '已关闭 · 链接保留'
            ) : hasJurchenReduction ? (
              <>
                默认开启 · 含女真 <span className="num nw">-50%</span>
              </>
            ) : (
              '默认开启'
            )}
          </span>
        </div>
        <p className="ff-toggle-desc" data-t="duel-ff-desc">
          {isOverCap ? (
            <>
              当前单侧人数超过 2D 上限，已回落快速解析引擎（不计友军误伤）；将单侧人数降至{' '}
              <span className="num nw">{capLimit}</span> 以内即可按此设置实算。
            </>
          ) : !enabled ? (
            '当前假设远程溅射完全避开友军（微操避伤参照，非真实物理）；复制分享链接将保留此关闭设置。'
          ) : (
            <>本场含{splashUnitNames.join('、')}远程溅射，2D 仿真默认按真实物理伤及落点内友军；可切关闭对照微操避伤。</>
          )}
        </p>
      </div>
      <div
        className="ff-toggle-seg"
        role="radiogroup"
        aria-label="远程溅射友军误伤"
        data-t="duel-ff-radiogroup"
        onKeyDown={radioKeyboard}
      >
        <button
          type="button"
          role="radio"
          aria-checked={enabled}
          tabIndex={enabled ? 0 : -1}
          className={`ff-seg-btn is-on-opt${enabled ? ' is-selected' : ''}`}
          data-t="duel-ff-opt-on"
          onClick={() => onChange(true)}
        >
          <Icon name="crosshair" className="ic ff-opt-ic" />
          <span>开启 · 真实物理</span>
        </button>
        <button
          type="button"
          role="radio"
          aria-checked={!enabled}
          tabIndex={!enabled ? 0 : -1}
          className={`ff-seg-btn is-off-opt${!enabled ? ' is-selected' : ''}`}
          data-t="duel-ff-opt-off"
          onClick={() => onChange(false)}
        >
          <Icon name="shield" className="ic ff-opt-ic" />
          <span>关闭 · 假设避开友军</span>
        </button>
      </div>
    </section>
  );
}
