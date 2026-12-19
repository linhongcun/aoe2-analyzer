import { useEffect, useId, useRef, useState } from 'react';
import { buildFormationsShareUrl, type FormationsSearchParams } from '../../../domain/formationRoute';
import { Icon } from '../../../shared/ui/Icon';

interface FormationCopyLinkProps {
  readonly shareParams: FormationsSearchParams;
  readonly disabled?: boolean;
  readonly disabledHint?: string;
}

export function FormationCopyLink({ shareParams, disabled = false, disabledHint }: FormationCopyLinkProps) {
  const [copyState, setCopyState] = useState<{ mode: 'idle' | 'copied' | 'fallback'; url: string }>({ mode: 'idle', url: '' });
  const timerRef = useRef<ReturnType<typeof setTimeout>>();
  const copySeqRef = useRef(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const disabledHintId = useId();
  const mode = disabled ? 'idle' : copyState.mode;

  useEffect(() => () => { copySeqRef.current += 1; clearTimeout(timerRef.current); }, []);
  useEffect(() => {
    if (mode !== 'fallback') return;
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [mode, copyState.url]);

  const handleCopy = async () => {
    if (disabled) return;
    clearTimeout(timerRef.current);
    const seq = ++copySeqRef.current;
    setCopyState({ mode: 'idle', url: '' });
    const url = buildFormationsShareUrl(document.baseURI, shareParams);
    try {
      if (!navigator.clipboard || typeof navigator.clipboard.writeText !== 'function') throw new Error('Clipboard unavailable');
      await navigator.clipboard.writeText(url);
      if (copySeqRef.current !== seq) return;
      setCopyState({ mode: 'copied', url: '' });
      timerRef.current = setTimeout(() => { if (copySeqRef.current === seq) setCopyState({ mode: 'idle', url: '' }); }, 2000);
    } catch {
      if (copySeqRef.current === seq) setCopyState({ mode: 'fallback', url });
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
      {disabled && disabledHint && <span id={disabledHintId} className="sr-only">{disabledHint}</span>}
      <span className="sr-only" role="status" aria-live="polite">{mode === 'copied' ? '已复制方案链接。' : ''}</span>
      {mode === 'fallback' && (
        <div className="formation-copy-fallback ds-surface ds-stack-xs" data-testid="formation-copy-fallback">
          <p className="formation-copy-fallback-label">请手动复制</p>
          <input
            ref={inputRef}
            type="text"
            readOnly
            className="formation-copy-input"
            aria-label="方案链接"
            value={copyState.url}
            onFocus={(e) => e.currentTarget.select()}
            onClick={(e) => e.currentTarget.select()}
          />
        </div>
      )}
    </div>
  );
}
