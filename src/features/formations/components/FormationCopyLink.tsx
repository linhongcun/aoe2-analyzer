import { useEffect, useRef, useState } from 'react';
import { buildFormationsShareUrl } from '../../../domain/formationRoute';
import { Icon } from '../../../shared/ui/Icon';

interface FormationCopyLinkProps {
  readonly civ: string;
  readonly routeId: string;
  readonly age: 2 | 3 | 4;
  readonly pick?: string;
}

interface CopyState {
  readonly mode: 'idle' | 'copied' | 'fallback';
  readonly fallbackUrl: string;
}

export function FormationCopyLink({ civ, routeId, age, pick }: FormationCopyLinkProps) {
  const [copyState, setCopyState] = useState<CopyState>({ mode: 'idle', fallbackUrl: '' });
  const timerRef = useRef<ReturnType<typeof setTimeout>>();
  const copySeqRef = useRef(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const mode = copyState.mode;
  const fallbackUrl = copyState.fallbackUrl;

  useEffect(() => {
    return () => {
      copySeqRef.current += 1;
      clearTimeout(timerRef.current);
    };
  }, []);

  useEffect(() => {
    if (mode !== 'fallback') return;
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [mode, fallbackUrl]);

  const handleCopy = async () => {
    clearTimeout(timerRef.current);
    const requestSeq = ++copySeqRef.current;
    setCopyState({ mode: 'idle', fallbackUrl: '' });
    const url = buildFormationsShareUrl(document.baseURI, { civ, route: routeId, age, ...(pick ? { pick } : {}) });
    try {
      if (!navigator.clipboard || typeof navigator.clipboard.writeText !== 'function') {
        throw new Error('Clipboard API unavailable');
      }
      await navigator.clipboard.writeText(url);
      if (copySeqRef.current !== requestSeq) return;
      setCopyState({ mode: 'copied', fallbackUrl: '' });
      timerRef.current = setTimeout(() => {
        if (copySeqRef.current !== requestSeq) return;
        setCopyState({ mode: 'idle', fallbackUrl: '' });
      }, 2000);
    } catch {
      if (copySeqRef.current !== requestSeq) return;
      setCopyState({ mode: 'fallback', fallbackUrl: url });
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
