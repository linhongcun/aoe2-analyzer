import { createContext, useContext, useEffect, useLayoutEffect, useState, type CSSProperties, type KeyboardEvent, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { trapFocusTab } from './focusTrap';
import { Icon } from './Icon';

export interface PickerPortalHost {
  readonly container: HTMLElement | null;
  readonly registerNestedOpen: () => () => void;
}

/** 供模态弹窗宿主（如 Radix Dialog）接管嵌套选择器门户挂载点与顶层 Escape 协调，避免散落 DOM 类名补丁。 */
export const PickerPortalHostContext = createContext<PickerPortalHost | null>(null);

const useIsomorphicLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;

export function useResetOnDisable(disabled: boolean | undefined, open: boolean, onDisable: () => void) {
  const [prev, setPrev] = useState(disabled);
  if (prev !== disabled) {
    setPrev(disabled);
    if (disabled && open) onDisable();
  }
}

export interface ListboxKeyConfig {
  panel: HTMLElement | null;
  focusSelector: string;
  onEscape: () => void;
  canNavigate?: (e: KeyboardEvent<HTMLElement>) => boolean;
  onArrow: (step: 1 | -1) => void;
  onEdge: (start: boolean) => void;
  onEnter: () => void;
  allowSpace?: boolean;
  preventHomeEnd?: boolean;
}

export function handlePickerKeyDown(e: KeyboardEvent<HTMLElement>, cfg: ListboxKeyConfig) {
  if (e.key === 'Escape') {
    e.preventDefault();
    e.stopPropagation();
    cfg.onEscape();
    return;
  }
  if (trapFocusTab(e, cfg.panel, cfg.focusSelector)) return;
  if (cfg.canNavigate && !cfg.canNavigate(e)) return;
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    cfg.onArrow(e.key === 'ArrowDown' ? 1 : -1);
  } else if (e.key === 'Home' || e.key === 'End') {
    if (cfg.preventHomeEnd !== false) e.preventDefault();
    cfg.onEdge(e.key === 'Home');
  } else if (e.key === 'Enter' || (cfg.allowSpace && e.key === ' ')) {
    e.preventDefault();
    cfg.onEnter();
  }
}

export function PickerEmptyState({
  className = 'cp-empty up-empty',
  message,
  hint,
  resetLabel,
  onReset,
}: {
  className?: string;
  message: string;
  hint?: string;
  resetLabel?: string;
  onReset?: () => void;
}) {
  return (
    <div className={className} role="status">
      <Icon name="search" className="ic up-empty-ic" />
      <p>{message}</p>
      {hint && <p className="up-empty-hint">{hint}</p>}
      {resetLabel && onReset && (
        <button type="button" className="up-empty-reset" onClick={onReset}>
          <Icon name="rotate-ccw" />
          {resetLabel}
        </button>
      )}
    </div>
  );
}

export function PickerFoot({ className = 'up-foot', shown, total, keys = '方向键移动 · Enter 选择 · Esc 关闭' }: { className?: string; shown?: number; total?: number; keys?: string }) {
  return (
    <div className={className}>
      {shown !== undefined && total !== undefined && (
        <span className="up-foot-count">
          已显示 <span className="num nw">{`${shown} / ${total}`}</span> 项
        </span>
      )}
      <span className="up-foot-keys">{keys}</span>
    </div>
  );
}

export interface PickerDismissOptions {
  maskRef?: RefObject<HTMLElement>;
  onFocusOpen?: () => void;
  focusDelay?: boolean;
  preventEscDefault?: boolean;
}

/** Shared click-outside + document-level Escape + initial focus lifecycle for all Picker popovers. */
export function usePickerDismiss(
  isOpen: boolean,
  panelRef: RefObject<HTMLElement>,
  btnRef: RefObject<HTMLElement>,
  onClose: (restoreFocus: boolean, reason?: 'outside' | 'cancel') => void,
  options?: PickerDismissOptions,
) {
  const { maskRef, onFocusOpen, focusDelay = true, preventEscDefault = true } = options ?? {};
  useEffect(() => {
    if (!isOpen) return;
    const timer = onFocusOpen ? (focusDelay ? setTimeout(onFocusOpen, 0) : (onFocusOpen(), undefined)) : undefined;
    const onDoc = (event: MouseEvent) => {
      const target = event.target as Node | null;
      if (target && !panelRef.current?.contains(target) && !btnRef.current?.contains(target) && !maskRef?.current?.contains(target)) {
        onClose(false, 'outside');
      }
    };
    const onEsc = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape' && !panelRef.current?.contains(document.activeElement)) {
        if (preventEscDefault) event.preventDefault();
        onClose(true, 'cancel');
      }
    };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onEsc);
    return () => {
      if (timer !== undefined) clearTimeout(timer);
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onEsc);
    };
  }, [isOpen, panelRef, btnRef, maskRef, onClose, onFocusOpen, focusDelay, preventEscDefault]);
}

/** Scroll active `[data-idx]` option cleanly into view within its scroll container. */
export function useScrollActiveOption(
  isOpen: boolean,
  listRef: RefObject<HTMLElement>,
  activeIdx: number,
  depCount: number,
) {
  useEffect(() => {
    if (!isOpen || activeIdx < 0 || depCount <= 0) return;
    const listEl = listRef.current;
    const item = listEl?.querySelector<HTMLElement>(`[data-idx="${activeIdx}"]`);
    if (!listEl || !item) return;
    const listRect = listEl.getBoundingClientRect();
    const itemRect = item.getBoundingClientRect();
    if (itemRect.top < listRect.top) listEl.scrollTop -= listRect.top - itemRect.top;
    else if (itemRect.bottom > listRect.bottom) listEl.scrollTop += itemRect.bottom - listRect.bottom;
  }, [activeIdx, isOpen, listRef, depCount]);
}

export interface PickerPortalDialogProps {
  isOpen: boolean;
  label: string;
  panelRef: RefObject<HTMLDivElement>;
  panelClassName: string;
  maskClassName: string;
  showMask?: boolean;
  placement?: string;
  style?: CSSProperties;
  sheetPrefix: 'up' | 'agep';
  onClose: () => void;
  onKeyDown: (e: KeyboardEvent<HTMLDivElement>) => void;
  children: ReactNode;
}

export function PickerPortalDialog({
  isOpen,
  label,
  panelRef,
  panelClassName,
  maskClassName,
  showMask = true,
  placement,
  style,
  sheetPrefix,
  onClose,
  onKeyDown,
  children,
}: PickerPortalDialogProps) {
  const portalHost = useContext(PickerPortalHostContext);
  useIsomorphicLayoutEffect(() => {
    if (!isOpen || !portalHost) return;
    return portalHost.registerNestedOpen();
  }, [isOpen, portalHost]);

  if (!isOpen || typeof document === 'undefined') return null;
  const p = sheetPrefix;
  return createPortal(
    <>
      {showMask && (
        <div
          className={maskClassName}
          onMouseDown={(event) => {
            event.preventDefault();
            onClose();
          }}
        />
      )}
      <div
        ref={panelRef}
        className={panelClassName}
        data-placement={placement}
        style={style}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        onKeyDown={onKeyDown}
      >
        <div className={`${p}-sheet-bar`}>
          <span className={`${p}-grip`} aria-hidden="true" />
          <div className={`${p}-sheet-head`}>
            <span className={`${p}-sheet-title`}>{`选择 ${label}`}</span>
            <button type="button" className={`${p}-sheet-close`} aria-label="关闭" onClick={onClose}>
              <Icon name="x" />
            </button>
          </div>
        </div>
        {children}
      </div>
    </>,
    portalHost?.container ?? document.body,
  );
}

export interface PickerSearchHeadProps {
  className: string;
  inputRef: RefObject<HTMLInputElement>;
  value: string;
  onChange: (value: string) => void;
  onClear?: () => void;
  onClose: () => void;
  placeholder: string;
  listId: string;
  activeDescendant?: string;
  closeClassName?: string;
}

export function PickerSearchHead({
  className,
  inputRef,
  value,
  onChange,
  onClear,
  onClose,
  placeholder,
  listId,
  activeDescendant,
  closeClassName = 'cp-x up-desktop-close',
}: PickerSearchHeadProps) {
  return (
    <div className={className}>
      <Icon name="search" />
      <input
        ref={inputRef}
        className="cp-q"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        role="combobox"
        aria-expanded="true"
        aria-controls={listId}
        aria-activedescendant={activeDescendant}
      />
      {value && onClear && (
        <button type="button" className="up-clear" aria-label="清空搜索" onClick={onClear}>
          <Icon name="x" />
        </button>
      )}
      <button type="button" className={closeClassName} aria-label="关闭" onClick={onClose}>
        <Icon name="x" />
      </button>
    </div>
  );
}
