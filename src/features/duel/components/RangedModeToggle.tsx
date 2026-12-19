import { Icon } from '../../../shared/ui/Icon';
import { radioKeyboard } from './radioKeyboard';
import '../duel-extras.css';

export interface RangedModeToggleProps {
  side: 'a' | 'b';
  active: boolean;
  hasMeleeFront?: boolean;
  analyticFallback?: boolean;
  onChange: (kite: boolean) => void;
}

/** issue 1295：单兵与混编共用的 A/B 独立「远程作战模式」分段开关（不含 <h*> 保护标题大纲）。 */
export function RangedModeToggle({ side, active, hasMeleeFront = false, analyticFallback = false, onChange }: RangedModeToggleProps) {
  const showBackline = !analyticFallback && hasMeleeFront;
  const title = showBackline ? '后排远程作战模式' : '远程作战模式';
  const groupLabel = `${side.toUpperCase()} 方${title}`;
  return (
    <div className={`duel-kite-block${active ? ' is-active' : ''}`} data-t={`duel-kite-block-${side}`}>
      <div className="duel-kite-head">
        <span className="duel-kite-title">
          <Icon name="bow-arrow" className="ic" />
          <span>{title}</span>
        </span>
        <span className={`duel-kite-tag${active ? ' is-active' : ''}`}>
          {active ? (
            <>
              退距上限 <span className="num nw">40 格</span>
            </>
          ) : (
            '默认行为'
          )}
        </span>
      </div>
      <div className="duel-kite-seg" role="radiogroup" aria-label={groupLabel} data-t={`duel-kite-toggle-${side}`} onKeyDown={radioKeyboard}>
        <button
          type="button"
          role="radio"
          aria-checked={!active}
          tabIndex={!active ? 0 : -1}
          className={`is-stand${!active ? ' is-on' : ''}`}
          onClick={() => onChange(false)}
        >
          站桩输出
        </button>
        <button
          type="button"
          role="radio"
          aria-checked={active}
          tabIndex={active ? 0 : -1}
          className={`is-kite${active ? ' is-on' : ''}`}
          onClick={() => onChange(true)}
        >
          <Icon name="footprints" className="ic" />
          边走边射（拉扯）
        </button>
      </div>
      {active && (
        <p className="duel-kite-hint" data-t={`duel-kite-hint-${side}`}>
          {showBackline ? (
            <>
              2D 仿真中，后排远程先站桩输出。己方近战全部阵亡后，远程可边走边射，累计最多后撤 <span className="num nw">40 格</span>。
            </>
          ) : analyticFallback ? (
            <>
              快速解析按填写顺序估算。远程行在最前方时可拉扯，累计最多后撤 <span className="num nw">40 格</span>。
            </>
          ) : (
            <>
              按真实出手前摇停顿估算，单方最多后撤 <span className="num nw">40 格</span>（触底后接战）。
            </>
          )}
        </p>
      )}
    </div>
  );
}
