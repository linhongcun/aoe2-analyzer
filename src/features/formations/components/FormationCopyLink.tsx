import { useEffect, useId, useRef, useState } from 'react';
import { buildFormationsShareUrl, type FormationsSearchParams } from '../../../domain/formationRoute';
import { Icon } from '../../../shared/ui/Icon';

interface FormationCopyLinkProps {
  readonly shareParams: FormationsSearchParams;
  readonly disabled?: boolean;
  readonly disabledHint?: string;
}

interface CopyState {
  readonly mode: 'idle' | 'copied' | 'fallback';
  readonly fallbackUrl: string;
}

export function FormationCopyLink({ shareParams, disabled = false, disabledHint }: FormationCopyLinkProps) {
  const [copyState, setCopyState] = useState<CopyState>({ mode: 'idle', fallbackUrl: '' });
  const timerRef = useRef<ReturnType<typeof setTimeout>>();
  const copySeqRef = useRef(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const disabledHintId = useId();

  const mode = disabled ? 'idle' : copyState.mode;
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
    if (disabled) return;
    clearTimeout(timerRef.current);
    const requestSeq = ++copySeqRef.current;
    setCopyState({ mode: 'idle', fallbackUrl: '' });
    const url = buildFormationsShareUrl(document.baseURI, shareParams);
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
        disabled={disabled}
        title={disabled ? (disabledHint ?? '请先更正冲突参数后再复制链接') : undefined}
        aria-describedby={disabled && disabledHint ? disabledHintId : undefined}
        onClick={() => void handleCopy()}
      >
        <Icon name={mode === 'copied' ? 'check' : 'copy'} />
        <span>{mode === 'copied' ? '已复制方案链接。' : '复制方案链接'}</span>
      </button>
      {disabled && disabledHint && (
        <span id={disabledHintId} className="sr-only">
          {disabledHint}
        </span>
      )}
      <span className="sr-only" role="status" aria-live="polite">
        {mode === 'copied' ? '已复制方案链接。' : ''}
      </span>
      {mode === 'fallback' && (
        <div className="formation-copy-fallback" data-testid="formation-copy-fallback">
          <p className="formation-copy-fallback-label">请手动复制</p>
          <input
            ref={inputRef}
            type="text"
            readOnly
            className="formation-copy-input"
            aria-label="方案链接"
            value={fallbackUrl}
            onFocus={(event) => event.currentTarget.select()}
            onClick={(event) => event.currentTarget.select()}
          />
        </div>
      )}
    </div>
  );
}
