/**
 * 共享实体定制选择器（issue 2625）：复用零改动 PickerShell 与 useFixedPopover，
 * 支持图标/徽标/分组/拼音检索、循环键盘与 IME 守卫、900px 统一断点、桌面侧开与模态底栏动态避让。
 */
import {
  useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState,
  type CSSProperties, type KeyboardEvent, type ReactNode, type RefObject,
} from 'react';
import {
  buildAccessibleOptionText, buildTriggerAccessibleLabel, edgeEnabledIndex, groupEntityOptions,
  matchesEntityOption, resolveInitialActiveIndex, wrapEnabledIndex,
  type EntityOptionBadge, type EntityOptionItem,
} from './entityOptionPickerModel';
import { PICKER_FOCUSABLE_SELECTOR, visibleFocusables } from './focusTrap';
import { Icon, type IconName } from './Icon';
import {
  handlePickerKeyDown, PickerEmptyState, PickerFoot, PickerPortalDialog,
  PickerSearchHead, usePickerDismiss, useResetOnDisable, useScrollActiveOption,
} from './PickerShell';
import { useFixedPopover, type FixedPopoverOptions } from './useFixedPopover';
import './EntityOptionPicker.css';

export type { EntityBadgeTone, EntityOptionBadge, EntityOptionGroup, EntityOptionItem } from './entityOptionPickerModel';
export type EntityPopoverPreset = 'building' | 'site' | 'route' | 'tech-grid';

export interface EntityOptionFallback {
  readonly label: string; readonly icon?: ReactNode; readonly badges?: readonly EntityOptionBadge[];
  readonly statusText?: string; readonly invalid?: boolean;
}
export interface EntityOptionClearAction { readonly label: string; readonly onClear: () => void; }
export interface EntityOptionPickerProps {
  readonly id?: string; readonly testId?: string; readonly label: string; readonly dialogTitle?: string;
  readonly value: string; readonly options: readonly EntityOptionItem[]; readonly onChange: (value: string) => void;
  readonly placeholder?: string; readonly placeholderIcon?: IconName; readonly fallback?: EntityOptionFallback;
  readonly searchable?: boolean; readonly searchPlaceholder?: string; readonly searchAriaLabel?: string;
  readonly emptySearchText?: string; readonly emptyOptionsText?: string; readonly clearAction?: EntityOptionClearAction;
  readonly popoverPreset?: EntityPopoverPreset; readonly preferSideDesktop?: boolean; readonly inModal?: boolean;
  readonly modalFooterRef?: RefObject<HTMLElement>; readonly modalFooterSelector?: '.fm-modal-actions' | '.mix-steady-foot';
  readonly widthMode?: 'full' | 'auto'; readonly disabled?: boolean; readonly invalid?: boolean;
  readonly describedBy?: string; readonly className?: string; readonly triggerClassName?: string; readonly onFocus?: () => void;
}
export interface EntityReadonlyFieldProps {
  readonly id?: string; readonly testId?: string; readonly label: string;
  readonly valueText: string; readonly icon?: ReactNode; readonly className?: string;
}

const useIsomorphicLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;

const PRESET_OPTIONS: Readonly<Record<EntityPopoverPreset, FixedPopoverOptions>> = {
  building: { minWidth: 320, maxWidth: 356, maxHeight: 440 },
  site: { minWidth: 264, maxWidth: 350, matchTriggerWidth: true, maxHeight: 380 },
  route: { minWidth: 320, maxWidth: 424, matchTriggerWidth: true, maxHeight: 420 },
  'tech-grid': { minWidth: 480, maxWidth: 516, maxHeight: 460 },
};

const MOBILE_MAX_W = 900;
const EDGE_GAP = 16;
const SIDE_GAP = 8;
const HEADER_SAFE_TOP = 64;

function renderBadges(badges?: readonly EntityOptionBadge[]) {
  if (!badges?.length) return null;
  return badges.map((b, i) => (
    <span key={`${b.tone}-${b.text}-${i}`} className={`eop-badge is-${b.tone} nw`}>
      {b.text}
    </span>
  ));
}

function findRowFocusable(rowEl: Element | null): HTMLElement | null {
  if (!rowEl) return null;
  return rowEl.querySelector<HTMLElement>('button:not(:disabled), input:not(:disabled), select:not(:disabled), [tabindex="0"]');
}

function computeDesktopModalLayout(
  rect: DOMRect,
  vw: number,
  vh: number,
  clientH: number,
  footTop: number,
  preset: FixedPopoverOptions,
  preferSideDesktop: boolean,
): { placement: 'bottom' | 'top'; style: CSSProperties } {
  const minW = preset.minWidth ?? 264;
  const maxW = preset.maxWidth ?? 350;
  const maxHLimit = preset.maxHeight ?? 420;
  const triggerGap = 6;
  const safeBottom = Math.min(footTop, vh) - 6;

  if (preferSideDesktop) {
    const sideW = Math.min(maxW, Math.max(minW, rect.width));
    const sideLeft = rect.right + SIDE_GAP;
    if (vw - sideLeft - EDGE_GAP >= sideW) {
      const sideMaxH = Math.min(maxHLimit, Math.max(0, safeBottom - HEADER_SAFE_TOP));
      const sideTop = Math.max(HEADER_SAFE_TOP, Math.min(rect.top, safeBottom - Math.min(240, sideMaxH)));
      return {
        placement: 'bottom',
        style: { position: 'fixed', left: sideLeft, top: sideTop, bottom: 'auto', width: sideW, maxHeight: Math.min(maxHLimit, Math.max(0, safeBottom - sideTop)) },
      };
    }
  }

  const availW = Math.max(160, vw - EDGE_GAP * 2);
  const width = preset.matchTriggerWidth
    ? Math.min(availW, Math.max(minW, Math.min(maxW, rect.width)))
    : Math.min(maxW, Math.max(minW, availW));
  const left = Math.max(EDGE_GAP, Math.min(rect.left, vw - EDGE_GAP - width));
  const topBelow = Math.max(HEADER_SAFE_TOP, rect.bottom + triggerGap);
  const rawBelow = Math.max(0, safeBottom - topBelow);
  const endAbove = Math.min(rect.top - triggerGap, safeBottom);
  const availAbove = Math.max(0, endAbove - HEADER_SAFE_TOP);

  if (rawBelow < Math.min(320, maxHLimit) && availAbove > rawBelow) {
    const bottom = Math.max(0, Math.ceil(clientH - endAbove));
    return {
      placement: 'top',
      style: { position: 'fixed', left, bottom, top: 'auto', width, maxHeight: Math.min(maxHLimit, availAbove) },
    };
  }
  return {
    placement: 'bottom',
    style: { position: 'fixed', left, top: topBelow, bottom: 'auto', width, maxHeight: Math.min(maxHLimit, rawBelow) },
  };
}

export function EntityReadonlyField({ id, testId, label, valueText, icon, className }: EntityReadonlyFieldProps) {
  return (
    <span
      id={id}
      data-testid={testId}
      className={`eop-readonly${className ? ` ${className}` : ''}`}
      role="note"
      aria-label={`${label}：${valueText}（固定地点）`}
    >
      {icon}
      <span className="eop-readonly-text">{valueText}</span>
    </span>
  );
}

export function EntityOptionPicker({
  id, testId, label, dialogTitle, value, options, onChange,
  placeholder = '请选择', placeholderIcon = 'castle', fallback, searchable = false,
  searchPlaceholder = '搜索名称、英文或拼音', searchAriaLabel, emptySearchText = '没有匹配的选项',
  emptyOptionsText = '暂无可用选项', clearAction, popoverPreset = 'building', preferSideDesktop = false,
  inModal = false, modalFooterRef, modalFooterSelector, widthMode = 'full', disabled = false,
  invalid = false, describedBy, className, triggerClassName, onFocus,
}: EntityOptionPickerProps) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [act, setAct] = useState(0);
  const [viewportWidth, setViewportWidth] = useState(() => (typeof window !== 'undefined' ? window.innerWidth : 1280));
  const [sheetMetrics, setSheetMetrics] = useState<{ style: CSSProperties; tight: boolean } | null>(null);
  const [desktopLayout, setDesktopLayout] = useState<{ placement: 'bottom' | 'top'; style: CSSProperties } | null>(null);

  useResetOnDisable(disabled, open, () => {
    setOpen(false);
    setQ('');
  });

  const btnRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const composingRef = useRef(false);

  const rawId = useId();
  const listId = `${rawId}-list`;
  const dialogId = `${rawId}-dialog`;
  const resolvedTitle = dialogTitle ?? `选择${label}`;
  const resolvedSearchLabel = searchAriaLabel ?? `搜索${label}`;
  const isOpen = open && !disabled;

  const selected = useMemo(() => options.find((opt) => opt.value === value), [options, value]);
  const filtered = useMemo(
    () => (searchable && q.trim() ? options.filter((opt) => matchesEntityOption(opt, q)) : options),
    [options, q, searchable],
  );
  const groups = useMemo(() => groupEntityOptions(filtered), [filtered]);
  const activeIdx = useMemo(() => {
    if (filtered.length === 0) return -1;
    if (act >= 0 && act < filtered.length && !filtered[act]?.disabled) return act;
    return -1;
  }, [act, filtered]);

  const presetOpts = PRESET_OPTIONS[popoverPreset];
  const close = useCallback((restoreFocus = true) => {
    setOpen(false);
    setQ('');
    composingRef.current = false;
    if (restoreFocus && btnRef.current?.isConnected && !btnRef.current.disabled) {
      btnRef.current.focus();
    }
  }, []);
  const closeOffscreen = useCallback(() => close(false), [close]);
  const popover = useFixedPopover(isOpen, btnRef, panelRef, closeOffscreen, presetOpts);
  const isMobileSheet = popover.mobile || viewportWidth <= MOBILE_MAX_W;

  useEffect(() => {
    if (!isOpen) return;
    const syncVw = () => setViewportWidth(window.innerWidth);
    syncVw();
    window.addEventListener('resize', syncVw);
    window.addEventListener('orientationchange', syncVw);
    return () => {
      window.removeEventListener('resize', syncVw);
      window.removeEventListener('orientationchange', syncVw);
    };
  }, [isOpen]);

  // 零改动接线 PickerPortalDialog / PickerSearchHead：动态绑定 dialog id 与搜索框 aria-label
  useIsomorphicLayoutEffect(() => {
    if (!isOpen) return;
    if (panelRef.current) panelRef.current.id = dialogId;
    if (searchable && inputRef.current) {
      inputRef.current.setAttribute('aria-label', resolvedSearchLabel);
    }
  }, [isOpen, dialogId, searchable, resolvedSearchLabel]);

  // 桌面与移动模态内统一按底栏上沿（.fm-modal-actions / .mix-steady-foot）避让并监听视口与尺寸变化
  useIsomorphicLayoutEffect(() => {
    if (!isOpen || (!inModal && (isMobileSheet || !preferSideDesktop))) {
      setSheetMetrics(null);
      setDesktopLayout(null);
      return;
    }
    const resolveFooter = (): HTMLElement | null => {
      if (modalFooterRef?.current) return modalFooterRef.current;
      if (modalFooterSelector) {
        return btnRef.current?.closest('[role="dialog"]')?.querySelector<HTMLElement>(modalFooterSelector) ?? null;
      }
      return null;
    };
    const sync = () => {
      const footerEl = resolveFooter();
      if (!isMobileSheet) {
        setSheetMetrics(null);
        if (!btnRef.current) return;
        const rect = btnRef.current.getBoundingClientRect();
        const footTop = footerEl ? footerEl.getBoundingClientRect().top : window.innerHeight - EDGE_GAP;
        setDesktopLayout(
          computeDesktopModalLayout(rect, window.innerWidth, window.innerHeight, document.documentElement.clientHeight, footTop, presetOpts, preferSideDesktop),
        );
        return;
      }
      setDesktopLayout(null);
      if (!inModal || !footerEl) {
        setSheetMetrics(null);
        return;
      }
      const vvTop = window.visualViewport?.offsetTop ?? 0;
      const vvH = window.visualViewport?.height ?? window.innerHeight;
      const footTop = footerEl.getBoundingClientRect().top;
      const endY = Math.min(footTop, vvTop + vvH) - 6;
      const bottomOffset = Math.max(0, Math.ceil(document.documentElement.clientHeight - endY));
      const room = Math.max(0, Math.floor(endY - Math.max(48, vvTop + 16)));
      const maxH = Math.min(Math.floor(vvH * 0.78), room);
      setSheetMetrics({
        tight: room < 160,
        style: {
          position: 'fixed', left: 0, right: 0, top: 'auto', bottom: bottomOffset,
          maxHeight: maxH, height: 'auto', ...(bottomOffset > 0 ? { paddingBottom: 0 } : {}),
        },
      });
    };
    const onScroll = (event: Event) => {
      if (event.target instanceof Node && panelRef.current?.contains(event.target)) return;
      sync();
    };
    sync();
    const vv = window.visualViewport;
    window.addEventListener('resize', sync);
    window.addEventListener('orientationchange', sync);
    window.addEventListener('scroll', onScroll, true);
    vv?.addEventListener('resize', sync);
    vv?.addEventListener('scroll', sync);
    const footerEl = resolveFooter();
    const ro = typeof ResizeObserver !== 'undefined' && footerEl ? new ResizeObserver(sync) : null;
    if (ro && footerEl) ro.observe(footerEl);
    return () => {
      window.removeEventListener('resize', sync);
      window.removeEventListener('orientationchange', sync);
      window.removeEventListener('scroll', onScroll, true);
      vv?.removeEventListener('resize', sync);
      vv?.removeEventListener('scroll', sync);
      ro?.disconnect();
    };
  }, [isOpen, isMobileSheet, inModal, preferSideDesktop, presetOpts, modalFooterRef, modalFooterSelector]);

  const focusInitial = useCallback(() => {
    if (searchable && inputRef.current) inputRef.current.focus();
    else if (listRef.current && !listRef.current.hidden) listRef.current.focus();
    else visibleFocusables(panelRef.current, PICKER_FOCUSABLE_SELECTOR)[0]?.focus();
  }, [searchable]);

  usePickerDismiss(isOpen, panelRef, btnRef, close, { onFocusOpen: focusInitial });
  useScrollActiveOption(isOpen, listRef, activeIdx, filtered.length);

  const openMenu = () => {
    if (disabled) return;
    setQ('');
    setAct(resolveInitialActiveIndex(options, value));
    setOpen(true);
  };

  const restoreFocusAfterCommit = (rowEl: Element | null) => {
    requestAnimationFrame(() => {
      if (btnRef.current?.isConnected && !btnRef.current.disabled) {
        btnRef.current.focus();
        return;
      }
      findRowFocusable(rowEl)?.focus();
    });
  };

  const pickOption = (opt: EntityOptionItem) => {
    if (opt.disabled) return;
    const rowEl = btnRef.current?.closest('article, .production-row, .fm-steady-row, .fm-prod-row') ?? btnRef.current?.parentElement ?? null;
    setOpen(false);
    setQ('');
    composingRef.current = false;
    onChange(opt.value);
    restoreFocusAfterCommit(rowEl);
  };

  const handleClear = () => {
    if (!clearAction) return;
    const rowEl = btnRef.current?.closest('article, .production-row, .fm-steady-row, .fm-prod-row') ?? btnRef.current?.parentElement ?? null;
    setOpen(false);
    setQ('');
    composingRef.current = false;
    clearAction.onClear();
    restoreFocusAfterCommit(rowEl);
  };

  const resetSearch = (focusInput = false) => {
    setQ('');
    setAct(resolveInitialActiveIndex(options, value));
    if (listRef.current) listRef.current.scrollTop = 0;
    if (focusInput) inputRef.current?.focus();
  };

  const onPanelKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (composingRef.current || e.nativeEvent.isComposing || e.keyCode === 229) return;
    // handlePickerKeyDown 仅对 Escape 停冒泡；这里阻断 Tab 防止外层弹窗重复接管焦点
    if (e.key === 'Tab') e.stopPropagation();
    handlePickerKeyDown(e, {
      panel: panelRef.current,
      focusSelector: PICKER_FOCUSABLE_SELECTOR,
      onEscape: () => close(true),
      canNavigate: (ev) => (searchable ? ev.target === inputRef.current : ev.target === listRef.current),
      allowSpace: !searchable,
      onArrow: (step) => {
        const next = wrapEnabledIndex(filtered, activeIdx, step);
        if (next >= 0) setAct(next);
      },
      onEdge: (start) => {
        const next = edgeEnabledIndex(filtered, start);
        if (next >= 0) setAct(next);
      },
      onEnter: () => {
        if (activeIdx < 0) return;
        const opt = filtered[activeIdx];
        if (opt && !opt.disabled) pickOption(opt);
      },
    });
  };

  const displayBadges = selected?.badges ?? fallback?.badges;
  const displayIcon = selected ? (selected.triggerIcon ?? selected.icon) : fallback?.icon;
  const displayText = selected ? selected.label : fallback ? fallback.label : placeholder;
  const isPlaceholder = !selected && !fallback;
  const isInvalid = invalid || Boolean(fallback?.invalid);
  const triggerAriaLabel = buildTriggerAccessibleLabel(label, [
    selected?.ariaLabel ?? displayText,
    ...(displayBadges?.map((b) => b.text) ?? []),
    fallback?.statusText,
  ]);

  const panelStyle: CSSProperties | undefined = isMobileSheet
    ? (inModal ? sheetMetrics?.style : undefined)
    : (desktopLayout?.style ?? popover.style);
  const panelPlacement = isMobileSheet ? 'sheet' : (desktopLayout?.placement ?? popover.placement);
  const isTight = Boolean(isMobileSheet && inModal && sheetMetrics?.tight);
  const isGrid2 = popoverPreset === 'tech-grid';
  const activeId = activeIdx >= 0 ? `${listId}-${activeIdx}` : undefined;
  const shownCount = filtered.length;
  const totalCount = options.length;

  return (
    <span className={`civpick uop-pick eop-pick${widthMode === 'auto' ? ' is-auto' : ''}${className ? ` ${className}` : ''}`}>
      <button
        ref={btnRef}
        id={id}
        data-testid={testId}
        type="button"
        className={`cp-trigger eop-trigger${isPlaceholder ? ' is-placeholder' : ''}${triggerClassName ? ` ${triggerClassName}` : ''}`}
        disabled={disabled}
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        aria-controls={isOpen ? dialogId : undefined}
        aria-label={triggerAriaLabel}
        aria-invalid={isInvalid || undefined}
        aria-describedby={describedBy}
        data-value={value}
        onFocus={onFocus}
        onClick={() => (isOpen ? close(true) : openMenu())}
        onKeyDown={(e) => {
          if (!isOpen && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
            e.preventDefault();
            openMenu();
          }
        }}
      >
        {displayIcon ? (
          <span className="eop-trigger-ico">{displayIcon}</span>
        ) : (
          <span className="eop-placeholder-ico" aria-hidden="true">
            <Icon name={placeholderIcon} />
          </span>
        )}
        <span className="eop-trigger-body">
          <span className="eop-trigger-zh">{displayText}</span>
          {renderBadges(displayBadges)}
        </span>
        <Icon name="chevron-down" className={`ic eop-chevron${isOpen ? ' is-open' : ''}`} />
      </button>

      <PickerPortalDialog
        isOpen={isOpen}
        label={resolvedTitle}
        panelRef={panelRef}
        panelClassName={`cp-panel eop-panel is-${popoverPreset}${inModal ? ' is-in-modal' : ''}${isTight ? ' is-tight' : ''}`}
        maskClassName={`cp-mask eop-mask${inModal ? ' is-in-modal' : ''}`}
        placement={panelPlacement}
        style={panelStyle}
        sheetPrefix="up"
        onClose={() => close(true)}
        onKeyDown={onPanelKeyDown}
      >
        <div className="eop-bar">
          <span className="eop-grip" aria-hidden="true" />
          <div className="eop-bar-row">
            <span className="eop-title">{resolvedTitle}</span>
            <span className="eop-count num nw" role="status" aria-live="polite">{`${shownCount} / ${totalCount} 项`}</span>
            <button type="button" className="eop-close" aria-label="关闭" onClick={() => close(true)}>
              <Icon name="x" />
            </button>
          </div>
        </div>

        {searchable && (
          <div
            className="eop-search-wrap"
            onCompositionStart={() => { composingRef.current = true; }}
            onCompositionEnd={() => { composingRef.current = false; }}
          >
            <PickerSearchHead
              className="cp-head up-head eop-head"
              inputRef={inputRef}
              value={q}
              onChange={(nextQ) => {
                setQ(nextQ);
                const nextFiltered = nextQ.trim() ? options.filter((opt) => matchesEntityOption(opt, nextQ)) : options;
                setAct(resolveInitialActiveIndex(nextFiltered, value));
                if (listRef.current) listRef.current.scrollTop = 0;
              }}
              onClear={() => resetSearch(true)}
              onClose={() => close(true)}
              placeholder={searchPlaceholder}
              listId={listId}
              activeDescendant={activeId}
              closeClassName="eop-sr-hidden"
            />
          </div>
        )}

        <div
          ref={listRef}
          id={listId}
          className={`cp-list eop-list${isGrid2 ? ' is-grid-2' : ''}`}
          role="listbox"
          tabIndex={searchable ? undefined : 0}
          aria-label={label}
          aria-activedescendant={searchable ? undefined : activeId}
          hidden={filtered.length === 0}
        >
          {groups.map((group) => {
            const gLabelId = group.label ? `${listId}-${group.key}` : undefined;
            const rows = group.items.map(({ option: opt, flatIndex }) => {
              const sel = opt.value === value;
              const isAct = flatIndex === activeIdx;
              const optClass = `cp-opt eop-opt${isAct ? ' act' : ''}${sel ? ' sel' : ''}${opt.disabled ? ' dis' : ''}`;
              return (
                <div
                  key={`${opt.value}-${flatIndex}`}
                  id={`${listId}-${flatIndex}`}
                  role="option"
                  aria-selected={sel}
                  aria-disabled={opt.disabled ? 'true' : undefined}
                  aria-label={buildAccessibleOptionText(opt)}
                  data-idx={flatIndex}
                  data-option-value={opt.value}
                  {...opt.dataAttrs}
                  className={optClass}
                  onMouseMove={() => {
                    if (!opt.disabled && activeIdx !== flatIndex) setAct(flatIndex);
                  }}
                  onClick={() => pickOption(opt)}
                >
                  {opt.icon && <span className="eop-opt-ico">{opt.icon}</span>}
                  <span className="eop-opt-body">
                    <span className="eop-opt-line">
                      <span className="eop-opt-zh">{opt.label}</span>
                      {renderBadges(opt.badges)}
                    </span>
                    {opt.meta && <span className="eop-opt-meta">{opt.meta}</span>}
                  </span>
                  {sel && <Icon name="check" className="ic eop-check" />}
                </div>
              );
            });
            if (!group.label) return rows;
            return (
              <div key={group.key} role="group" aria-labelledby={gLabelId} className="eop-group">
                <div id={gLabelId} role="presentation" className="eop-group-head">{group.label}</div>
                <div className={isGrid2 ? 'eop-group-grid' : 'eop-group-items'}>{rows}</div>
              </div>
            );
          })}
        </div>

        {filtered.length === 0 && (
          <PickerEmptyState
            className="cp-empty up-empty eop-empty"
            message={options.length === 0 ? emptyOptionsText : emptySearchText}
            resetLabel={options.length > 0 && searchable && q ? '清空搜索' : undefined}
            onReset={() => resetSearch(true)}
          />
        )}

        {clearAction && selected && (
          <div className="eop-clear-row">
            <button type="button" className="eop-clear-btn" onClick={handleClear}>
              <Icon name="rotate-ccw" className="ic" />
              <span>{clearAction.label}</span>
            </button>
          </div>
        )}

        <PickerFoot
          className="up-foot eop-foot"
          shown={shownCount}
          total={totalCount}
          keys={searchable ? '方向键循环 · Enter 选择 · Esc 关闭' : '方向键循环 · Enter/空格选择 · Esc 关闭'}
        />
      </PickerPortalDialog>
    </span>
  );
}
