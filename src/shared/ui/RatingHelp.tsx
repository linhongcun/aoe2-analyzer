import { useEffect, useId, useRef, useState } from 'react';
import { DATA_SOURCES } from '../utils/dataInfo';
import FeedbackLink from './FeedbackLink';
import { Icon } from './Icon';

/** Issue 1563: 客观能力评估问号口径说明按钮与浮层（桌面与移动端均 >= 44×44）。 */
export function RatingHelp({ patch = String(DATA_SOURCES.patch?.build ?? '') }: { patch?: string }) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLSpanElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const id = useId();
  useEffect(() => {
    if (!open) return;
    pop.current?.focus();
    const down = (e: PointerEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      btn.current?.focus();
    };
    document.addEventListener('pointerdown', down);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('pointerdown', down);
      document.removeEventListener('keydown', key);
    };
  }, [open]);
  return (
    <span className="rl-wrap" ref={wrap}>
      <button
        ref={btn}
        type="button"
        className="rl-btn"
        aria-label="评估口径说明"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen((v) => !v)}
      >
        <Icon name="circle-help" className="ic rl-ic" />
      </button>
      {open && (
        <div id={id} ref={pop} className="rl-pop" role="dialog" aria-label="客观评估口径说明" tabIndex={-1}>
          <strong className="rl-title">客观评估口径说明</strong>
          <p>
            陆战 <span className="num nw">7</span> 维与海战 <span className="num nw">6</span> 维均由 DE <span className="num nw">{patch}</span>{' '}
            游戏数据确定性派生（
            <span className="num nw">0–10</span> 模型指数，不是胜率或精确战力）；顶部可一键切换陆海视图，底部团战位置仍为主观参考。
          </p>
          <p>
            点开任一维度可核对双方满科技面板、加成、缺口与未折算机制。
            <FeedbackLink
              label={
                <>
                  数据来源与反馈 <Icon name="arrow-right" />
                </>
              }
            />
          </p>
        </div>
      )}
    </span>
  );
}
