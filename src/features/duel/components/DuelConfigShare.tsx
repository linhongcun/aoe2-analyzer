import { useEffect, useRef, useState } from 'react';
import { Icon } from '../../../shared/ui/Icon';

/** 单兵种 PK 配置链接复制：与结果分享分区，失败时保留可全选手动复制路径。 */
export function DuelConfigShare({ disabled = false, disabledNote }: { readonly disabled?: boolean; readonly disabledNote?: string }) {
  const url = typeof window === 'undefined' ? '' : window.location.href;
  const [state, setState] = useState<{ url: string; kind: 'success' | 'failure' } | null>(null);
  const requestRef = useRef(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const active = !disabled && state?.url === url ? state : null;

  useEffect(() => {
    if (disabled) requestRef.current++;
  }, [disabled]);

  useEffect(() => {
    if (active?.kind !== 'failure') return;
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [active]);

  const copy = async () => {
    if (disabled) return;
    const request = ++requestRef.current;
    const current = () => requestRef.current === request && window.location.href === url;
    try {
      if (!navigator.clipboard) throw new Error('clipboard unavailable');
      await navigator.clipboard.writeText(url);
      if (current()) setState({ url, kind: 'success' });
    } catch {
      if (current()) setState({ url, kind: 'failure' });
    }
  };

  return (
    <section className="duel-config-share" data-t="duel-config-share" aria-label="复制当前配置链接">
      <div className="duel-config-share-row">
        <button type="button" className="duel-config-share-btn" data-t="duel-copy-config" disabled={disabled} onClick={() => void copy()}>
          <Icon name="copy" />
          复制当前配置链接
        </button>
        <p className="duel-config-share-note">
          {disabled ? (disabledNote ?? '当前配置无效或预算不足，修正后可复制配置链接。') : '链接只带配置，打开后重新计算。设备异常导致的回落可能不同。'}
        </p>
      </div>
      {active?.kind === 'success' && (
        <p className="duel-config-share-status" role="status" data-t="duel-copy-config-success">
          配置链接已复制
        </p>
      )}
      {active?.kind === 'failure' && (
        <div className="duel-config-share-fallback" data-t="duel-copy-config-failure">
          <p role="alert">自动复制失败，请手动复制下方完整链接。</p>
          <div className="duel-config-share-manual">
            <input ref={inputRef} className="num" readOnly value={url} aria-label="完整配置链接" onFocus={(ev) => ev.currentTarget.select()} />
            <button
              type="button"
              className="duel-config-share-btn"
              data-t="duel-copy-config-select-all"
              onClick={() => {
                inputRef.current?.focus();
                inputRef.current?.select();
              }}
            >
              全选链接
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
