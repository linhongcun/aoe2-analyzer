/** 地图目录与详情共用的规范链接复制按钮与剪贴板失败手动复制降级面板。 */
import { useEffect, useRef, useState } from 'react';
import { Icon } from '../../../shared/ui/Icon';
import { buildMapShareUrlFromSearch } from '../mapAnalysisParams';

export interface MapShareCopyControlProps {
  readonly kind: 'catalog' | 'detail';
  readonly canonicalSearch: string;
  readonly disabled?: boolean;
  readonly className?: string;
}

export function MapShareCopyControl({ kind, canonicalSearch, disabled = false, className }: MapShareCopyControlProps) {
  const label = kind === 'catalog' ? '复制筛选链接' : '复制地图资料';
  const copiedLabel = kind === 'catalog' ? '已复制筛选链接' : '已复制地图资料';
  const resetKey = `${kind}|${canonicalSearch}`;

  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'fallback'>('idle');
  const [fallbackUrl, setFallbackUrl] = useState('');
  const [fallbackSelectable, setFallbackSelectable] = useState(true);
  const [observedKey, setObservedKey] = useState(resetKey);
  const reqIdRef = useRef(0);
  const timerRef = useRef<ReturnType<typeof setTimeout>>();
  const fallbackInputRef = useRef<HTMLTextAreaElement>(null);

  if (observedKey !== resetKey) {
    setObservedKey(resetKey);
    if (copyState !== 'idle') setCopyState('idle');
    if (fallbackUrl !== '') setFallbackUrl('');
  }

  useEffect(() => {
    reqIdRef.current += 1;
    clearTimeout(timerRef.current);
  }, [resetKey]);

  useEffect(() => () => clearTimeout(timerRef.current), []);

  useEffect(() => {
    if (copyState !== 'fallback') return;
    const el = fallbackInputRef.current;
    if (!el) return;
    el.focus();
    try {
      el.select();
      const selected = el.selectionStart === 0 && el.selectionEnd === el.value.length;
      setFallbackSelectable(selected);
    } catch {
      setFallbackSelectable(false);
    }
  }, [copyState, fallbackUrl]);

  const handleCopy = async () => {
    if (disabled) return;
    clearTimeout(timerRef.current);
    const reqId = ++reqIdRef.current;
    const baseHref = typeof document !== 'undefined' ? document.baseURI : window.location.href;
    const fullUrl = buildMapShareUrlFromSearch(baseHref, canonicalSearch);

    try {
      if (!navigator.clipboard || typeof navigator.clipboard.writeText !== 'function') {
        throw new Error('Clipboard unavailable');
      }
      await navigator.clipboard.writeText(fullUrl);
      if (reqId !== reqIdRef.current) return;
      setFallbackUrl('');
      setCopyState('copied');
      timerRef.current = setTimeout(() => {
        if (reqId === reqIdRef.current) setCopyState('idle');
      }, 2000);
    } catch {
      if (reqId !== reqIdRef.current) return;
      setFallbackUrl(fullUrl);
      setFallbackSelectable(true);
      setCopyState('fallback');
    }
  };

  const fallbackMessage = fallbackSelectable ? '未能自动复制，已选中完整链接。请手动复制。' : '未能自动复制。请选中下方链接并复制。';

  return (
    <div className={`map-share-ctrl${className ? ` ${className}` : ''}`} data-testid={kind === 'catalog' ? 'map-copy-filter-link' : 'map-copy-detail-link'}>
      <button type="button" className={`map-share-btn${copyState === 'copied' ? ' is-copied' : ''}`} disabled={disabled} onClick={() => void handleCopy()}>
        <Icon name={copyState === 'copied' ? 'check' : 'copy'} className="ic" />
        <span>{copyState === 'copied' ? copiedLabel : label}</span>
      </button>
      <span className="map-sr" role="status" aria-live="polite">
        {copyState === 'copied' ? copiedLabel : copyState === 'fallback' ? fallbackMessage : ''}
      </span>
      {copyState === 'fallback' && fallbackUrl && (
        <div className="map-share-fallback" role="status" data-testid="map-share-fallback">
          <p className="map-share-fallback-msg">{fallbackMessage}</p>
          <label className="map-share-fallback-field">
            <span>手动复制完整链接</span>
            <textarea
              ref={fallbackInputRef}
              readOnly
              rows={2}
              value={fallbackUrl}
              aria-label="手动复制完整链接"
              onFocus={(e) => {
                try {
                  e.currentTarget.select();
                } catch {
                  // 忽略部分受限环境无法全选。
                }
              }}
              onClick={(e) => {
                try {
                  e.currentTarget.select();
                } catch {
                  // 忽略部分受限环境无法全选。
                }
              }}
            />
          </label>
        </div>
      )}
    </div>
  );
}
