import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type InputHTMLAttributes,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { DEFAULT_FOCUSABLE_SELECTOR, trapFocusTab } from '../ui/focusTrap';
import { Icon } from '../ui/Icon';

export interface PaletteComboboxAria {
  readonly listId?: string;
  readonly expanded: boolean;
  readonly activeOptionId?: string;
}

export interface PaletteBodyRegistration {
  readonly comboboxAria: PaletteComboboxAria | null;
  readonly onKeyDown?: (event: KeyboardEvent<HTMLInputElement>) => void;
}

interface PaletteShellContextValue {
  readonly inputRef: React.RefObject<HTMLInputElement | null>;
  readonly registerBody: (registration: PaletteBodyRegistration | null) => void;
  readonly focusInput: () => void;
}

const PaletteShellContext = createContext<PaletteShellContextValue | null>(null);

export function usePaletteShell(): PaletteShellContextValue {
  const ctx = useContext(PaletteShellContext);
  if (!ctx) throw new Error('CommandPalette 必须渲染在 CommandPaletteShell 内');
  return ctx;
}

const isComposing = (event: KeyboardEvent) => event.nativeEvent.isComposing || event.keyCode === 229;

/** 全局搜索唯一常驻外壳；懒加载状态切换时输入框节点不卸载。 */
export function CommandPaletteShell({
  onClose,
  onClear,
  inputProps,
  children,
}: {
  onClose: () => void;
  onClear?: () => void;
  inputProps: InputHTMLAttributes<HTMLInputElement>;
  children: ReactNode;
}) {
  const mask = useRef<HTMLDivElement>(null);
  const dialog = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [body, setBody] = useState<PaletteBodyRegistration | null>(null);
  const hasValue = typeof inputProps.value === 'string' && inputProps.value.length > 0;

  const registerBody = useCallback((registration: PaletteBodyRegistration | null) => {
    setBody((current) => {
      if (current === registration) return current;
      if (!current || !registration) return registration;
      return current.comboboxAria === registration.comboboxAria && current.onKeyDown === registration.onKeyDown ? current : registration;
    });
  }, []);
  const focusInput = useCallback(() => input.current?.focus(), []);
  const context = useMemo(() => ({ inputRef: input, registerBody, focusInput }), [registerBody, focusInput]);

  useEffect(() => {
    const node = mask.current;
    if (!node || typeof window === 'undefined') return;
    const update = () => {
      const viewport = window.visualViewport;
      node.style.setProperty('--cmdk-vv-h', `${viewport?.height ?? window.innerHeight}px`);
      node.style.setProperty('--cmdk-vv-top', `${viewport?.offsetTop ?? 0}px`);
    };
    update();
    const viewport = window.visualViewport;
    viewport?.addEventListener('resize', update);
    viewport?.addEventListener('scroll', update);
    window.addEventListener('resize', update);
    return () => {
      viewport?.removeEventListener('resize', update);
      viewport?.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
    };
  }, []);

  const { onKeyDown: inputKeyDown, ...restInputProps } = inputProps;
  const aria = body?.comboboxAria ?? null;
  const comboboxProps = aria
    ? {
        role: 'combobox' as const,
        'aria-autocomplete': 'list' as const,
        'aria-controls': aria.listId,
        'aria-expanded': aria.expanded,
        'aria-activedescendant': aria.activeOptionId,
      }
    : {};

  const handleInputKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (isComposing(event)) return;
    inputKeyDown?.(event);
    if (!event.defaultPrevented) body?.onKeyDown?.(event);
    if (!event.defaultPrevented && event.key === 'Escape') {
      event.preventDefault();
      onClose();
    }
  };

  return (
    <PaletteShellContext.Provider value={context}>
      <div ref={mask} className="cmdk-mask" onClick={onClose}>
        <div
          ref={dialog}
          className="cmdk"
          role="dialog"
          aria-modal="true"
          aria-label="全局搜索"
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => {
            if (isComposing(e)) return;
            if (e.key === 'Escape') {
              e.preventDefault();
              onClose();
            } else if (e.key === 'Tab') {
              if (!trapFocusTab(e, dialog.current, DEFAULT_FOCUSABLE_SELECTOR)) {
                e.preventDefault();
                input.current?.focus();
              }
            }
          }}
        >
          <div className="cmdk-in">
            <Icon name="search" />
            <input
              ref={input}
              autoFocus
              aria-label="全局搜索"
              placeholder="搜索文明、单位、科技或工具"
              {...restInputProps}
              {...comboboxProps}
              onKeyDown={handleInputKeyDown}
            />
            {hasValue && onClear && (
              <button
                type="button"
                className="cmdk-clear"
                aria-label="清空搜索"
                title="清空搜索"
                onClick={() => {
                  onClear();
                  input.current?.focus();
                }}
              >
                <span className="cmdk-clear-dot" aria-hidden="true">
                  <Icon name="x" />
                </span>
              </button>
            )}
            <button type="button" className="cmdk-close" aria-label="关闭搜索 Esc" title="关闭搜索（Esc）" onClick={onClose}>
              <kbd className="cmdk-close-kbd" aria-hidden="true">
                Esc
              </kbd>
              <span className="cmdk-close-label" aria-hidden="true">
                关闭
              </span>
            </button>
          </div>
          {children}
        </div>
      </div>
    </PaletteShellContext.Provider>
  );
}
