import {
  useEffect,
  useRef,
  useState,
  type CompositionEvent as ReactCompositionEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { createPortal } from 'react-dom';
import { CopyPageLink } from './DetailBlocks';
import { DRAWER_FOCUSABLE_SELECTOR, trapFocusTab } from './focusTrap';
import { Icon } from './Icon';
import './entity-catalog.css';

export interface EntitySortOption<T extends string> {
  readonly value: T;
  readonly label: string;
  readonly ariaLabel: string;
}

export interface EntityActiveChip {
  readonly key: string;
  readonly label: string;
  readonly removeLabel: string;
  readonly onRemove: () => void;
}

export interface EntityInvalidParam {
  readonly key: string;
  readonly label: string;
  readonly dimLabel: string;
  readonly onRemove: () => void;
}

interface EntitySearchBoxProps {
  id: string;
  label: string;
  placeholder: string;
  mobilePlaceholder: string;
  value: string;
  onChange: (value: string) => void;
  inputRef: RefObject<HTMLInputElement>;
}

export function EntitySearchBox({
  id,
  label,
  placeholder,
  mobilePlaceholder,
  value,
  onChange,
  inputRef,
}: EntitySearchBoxProps) {
  const [draft, setDraft] = useState(value);
  const [composing, setComposing] = useState(false);

  const handleCompositionStart = (event: ReactCompositionEvent<HTMLInputElement>) => {
    setComposing(true);
    setDraft(event.currentTarget.value);
  };

  const handleCompositionEnd = (event: ReactCompositionEvent<HTMLInputElement>) => {
    setComposing(false);
    const committed = event.currentTarget.value;
    setDraft(committed);
    if (committed !== value) onChange(committed);
  };

  return (
    <div className="ec-search">
      <label className="ec-sr" htmlFor={id}>
        {label}
      </label>
      <Icon name="search" className="ic ec-search-ic" />
      <input
        ref={inputRef}
        id={id}
        type="search"
        value={composing ? draft : value}
        placeholder={placeholder}
        data-mobile-placeholder={mobilePlaceholder}
        autoComplete="off"
        onCompositionStart={handleCompositionStart}
        onCompositionEnd={handleCompositionEnd}
        onChange={(event) => {
          const nativeEvent = event.nativeEvent as InputEvent | undefined;
          if (composing || nativeEvent?.isComposing) {
            setComposing(true);
            setDraft(event.target.value);
            return;
          }
          onChange(event.target.value);
        }}
      />
      <kbd aria-hidden="true">/</kbd>
    </div>
  );
}

export function EntitySortGroup<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: readonly EntitySortOption<T>[];
  onChange: (value: T) => void;
}) {
  return (
    <div className="ec-sort-group" role="group" aria-label="排序方式">
      {options.map((opt) => (
        <button
          key={opt.value}
          type="button"
          className="ec-sort-btn"
          aria-label={opt.ariaLabel}
          title={opt.ariaLabel}
          aria-pressed={value === opt.value}
          onClick={() => onChange(opt.value)}
        >
          {opt.label}
        </button>
      ))}
    </div>
  );
}

export function EntityCopyFilterLink({
  shareSearch,
  disabled,
}: {
  shareSearch: string;
  disabled: boolean;
}) {
  return (
    <CopyPageLink
      label="复制筛选链接"
      copiedLabel="已复制筛选链接"
      fallbackMessage="无法自动复制，请选中链接手动复制。"
      fallbackInputLabel="筛选链接"
      className="ec-copy-filter"
      syncLabelWithVisibleText
      searchOverride={shareSearch}
      disabled={disabled}
      resetKey={shareSearch}
    />
  );
}

export function EntityActiveFilterBar({
  chips,
  invalidParams,
  showReset = true,
  onReset,
}: {
  chips: readonly EntityActiveChip[];
  invalidParams: readonly EntityInvalidParam[];
  showReset?: boolean;
  onReset: () => void;
}) {
  if (!chips.length && !invalidParams.length) return null;
  return (
    <div className="cat-active-bar ec-active-bar" data-cat-toolbar="active-bar" role="group" aria-label="当前生效条件">
      <span className="ec-active-lead">已选：</span>
      {chips.map((chip) => (
        <span key={chip.key} className="ec-chip">
          <span>{chip.label}</span>
          <button type="button" aria-label={chip.removeLabel} onClick={chip.onRemove}>
            <Icon name="x" />
          </button>
        </span>
      ))}
      {invalidParams.map((item) => (
        <span key={item.key} className="ec-chip is-invalid" data-testid="ec-invalid-chip">
          <span>{item.label}</span>
          <button type="button" aria-label={`移除${item.dimLabel}`} onClick={item.onRemove}>
            {`移除${item.dimLabel}`}
          </button>
        </span>
      ))}
      {showReset && (
        <button type="button" className="cat-reset-btn" onClick={onReset}>
          清空筛选
        </button>
      )}
    </div>
  );
}

export function EntityStateBox({
  kind,
  title,
  body,
  actionLabel,
  onAction,
  testId,
  className,
}: {
  kind: 'loading' | 'error' | 'invalid' | 'empty';
  title: string;
  body?: string;
  actionLabel?: string;
  onAction?: () => void;
  testId?: string;
  className?: string;
}) {
  const isAlert = kind === 'error' || kind === 'invalid';
  return (
    <div
      className={`ec-state-box${isAlert ? ' is-error' : ''}${className ? ` ${className}` : ''}`}
      role={isAlert ? 'alert' : 'status'}
      data-testid={testId}
    >
      <strong>{title}</strong>
      {body && <p>{body}</p>}
      {actionLabel && onAction && (
        <button type="button" className={kind === 'empty' ? 'ec-empty-reset' : 'ec-retry-btn'} onClick={onAction}>
          {actionLabel}
        </button>
      )}
    </div>
  );
}

interface EntityPreviewShellProps {
  id: string;
  titleId: string;
  titleText: string;
  open: boolean;
  isDesktop: boolean;
  scrollKey: string | number | null;
  panelRef: RefObject<HTMLElement>;
  closeRef: RefObject<HTMLButtonElement>;
  onClose: () => void;
  headContent: ReactNode;
  children: ReactNode;
}

export function EntityPreviewShell({
  id,
  titleId,
  titleText,
  open,
  isDesktop,
  scrollKey,
  panelRef,
  closeRef,
  onClose,
  headContent,
  children,
}: EntityPreviewShellProps) {
  const bodyRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (bodyRef.current) bodyRef.current.scrollTop = 0;
  }, [scrollKey, open]);

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLElement>) => {
    if (!isDesktop) trapFocusTab(event, panelRef.current, DRAWER_FOCUSABLE_SELECTOR);
  };

  if (isDesktop) {
    if (!open) return null;
    return (
      <aside ref={panelRef} id={id} className="ec-preview-aside ds-panel" aria-labelledby={titleId}>
        <div className="ec-preview-head">
          <div className="ec-preview-head-main">{headContent}</div>
          <button ref={closeRef} type="button" className="ec-preview-close" aria-label="关闭速览" onClick={onClose}>
            <Icon name="x" />
            <span>关闭</span>
          </button>
        </div>
        <div ref={bodyRef} className="ec-preview-body">
          {children}
        </div>
      </aside>
    );
  }

  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <div className="ec-drawer-portal" data-preview-drawer={id}>
      <div className="ec-drawer-scrim" aria-hidden="true" onClick={onClose} />
      <div
        ref={panelRef as RefObject<HTMLDivElement>}
        id={id}
        className="ec-preview-drawer ds-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-label={titleText}
        onKeyDown={handleKeyDown}
      >
        <div className="ec-preview-head">
          <div className="ec-preview-head-main">{headContent}</div>
          <button ref={closeRef} type="button" className="ec-preview-close" aria-label="关闭速览" onClick={onClose}>
            <Icon name="x" />
            <span>关闭</span>
          </button>
        </div>
        <div ref={bodyRef} className="ec-preview-body">
          {children}
        </div>
      </div>
    </div>,
    document.body,
  );
}
