import { useRef, type InputHTMLAttributes, type ReactNode } from 'react';
import { DEFAULT_FOCUSABLE_SELECTOR, trapFocusTab } from '../ui/focusTrap';
import { Icon } from '../ui/Icon';

/** CommandPalette 正式态与懒加载占位态共享的外壳（零搜索索引依赖，保 issue 280 / issue 412 拆包）。 */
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
  const dialog = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const hasValue = typeof inputProps.value === 'string' && inputProps.value.length > 0;
  return (
    <div className="cmdk-mask" onClick={onClose}>
      <div
        ref={dialog}
        className="cmdk"
        role="dialog"
        aria-modal="true"
        aria-label="全局搜索"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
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
          <input ref={input} autoFocus aria-label="全局搜索" placeholder="搜索文明、单位、科技或工具" {...inputProps} />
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
          <button type="button" className="cmdk-close" aria-label="关闭搜索" title="关闭搜索（Esc）" onClick={onClose}>
            <kbd className="cmdk-close-kbd" aria-hidden="true">Esc</kbd>
            <span className="cmdk-close-label" aria-hidden="true">关闭</span>
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
