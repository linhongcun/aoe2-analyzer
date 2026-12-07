import { useRef, type InputHTMLAttributes, type ReactNode } from 'react';
import { Icon } from '../ui/Icon';

/** CommandPalette 正式态与懒加载占位态共享的外壳（零搜索索引依赖，保 issue 280 / issue 412 拆包）。 */
export function CommandPaletteShell({
  onClose,
  inputProps,
  children,
}: {
  onClose: () => void;
  inputProps: InputHTMLAttributes<HTMLInputElement>;
  children: ReactNode;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className="cmdk-mask" onClick={onClose}>
      <div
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
            e.preventDefault();
            input.current?.focus();
          }
        }}
      >
        <div className="cmdk-in">
          <Icon name="search" />
          <input ref={input} autoFocus aria-label="全局搜索" placeholder="搜索文明、单位、科技、沙盘、开局" {...inputProps} />
          <kbd>Esc</kbd>
        </div>
        {children}
      </div>
    </div>
  );
}
