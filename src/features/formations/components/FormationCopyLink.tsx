import { useEffect, useRef, useState } from 'react';
import { buildFormationsShareUrl } from '../../../domain/formationRoute';
import { Icon } from '../../../shared/ui/Icon';

interface FormationCopyLinkProps {
  readonly civ: string;
  readonly routeId: string;
}

interface CopyState {
  readonly targetKey: string;
  readonly mode: 'idle' | 'copied' | 'fallback';
  readonly fallbackUrl: string;
}

export function FormationCopyLink({ civ, routeId }: FormationCopyLinkProps) {
  const targetKey = `${civ}:${routeId}`;
  const [copyState, setCopyState] = useState<CopyState>({ targetKey, mode: 'idle', fallbackUrl: '' });
  const timerRef = useRef<ReturnType<typeof setTimeout>>();
  const inputRef = useRef<HTMLInputElement>(null);

  const mode = copyState.targetKey === targetKey ? copyState.mode : 'idle';
  const fallbackUrl = copyState.targetKey === targetKey ? copyState.fallbackUrl : '';

  useEffect(() => {
    clearTimeout(timerRef.current);
    return () => clearTimeout(timerRef.current);
  }, [targetKey]);

  useEffect(() => {
    if (mode !== 'fallback') return;
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [mode, fallbackUrl]);

  const handleCopy = async () => {
    clearTimeout(timerRef.current);
    const url = buildFormationsShareUrl(document.baseURI, { civ, route: routeId });
    try {
      if (!navigator.clipboard || typeof navigator.clipboard.writeText !== 'function') {
        throw new Error('Clipboard API unavailable');
      }
      await navigator.clipboard.writeText(url);
      setCopyState({ targetKey, mode: 'copied', fallbackUrl: '' });
      timerRef.current = setTimeout(() => {
        setCopyState((prev) => (prev.targetKey === targetKey ? { targetKey, mode: 'idle', fallbackUrl: '' } : prev));
      }, 2000);
    } catch {
      setCopyState({ targetKey, mode: 'fallback', fallbackUrl: url });
    }
  };

  return (
    <div className="formation-copy-wrap">
      <button
        type="button"
        className={`formation-copy-btn${mode === 'copied' ? ' is-copied' : ''}`}
        data-testid="formation-copy-link"
        onClick={() => void handleCopy()}
      >
        <Icon name={mode === 'copied' ? 'check' : 'copy'} />
        <span>{mode === 'copied' ? '已复制' : '复制路线链接'}</span>
      </button>
      <span className="sr-only" role="status" aria-live="polite">
        {mode === 'copied' ? '路线链接已复制' : ''}
      </span>
      {mode === 'fallback' && (
        <div className="formation-copy-fallback" data-testid="formation-copy-fallback">
          <p className="formation-copy-fallback-label">自动复制失败，请手动复制</p>
          <input
            ref={inputRef}
            type="text"
            readOnly
            className="formation-copy-input"
            aria-label="路线链接"
            value={fallbackUrl}
            onFocus={(event) => event.currentTarget.select()}
            onClick={(event) => event.currentTarget.select()}
          />
        </div>
      )}
    </div>
  );
}
