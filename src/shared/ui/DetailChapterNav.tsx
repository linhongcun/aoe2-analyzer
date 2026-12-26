/* issue 2567：五类详情页共享吸顶章节导航组件（支持纯横轨与右侧 CivPicker 双模式，统一 scroll-spy、渐隐与锁定）。 */
import { useCallback, useEffect, useId, useMemo, useRef, useState, type MouseEventHandler, type ReactNode } from 'react';
import { Link, type To } from 'react-router-dom';
import {
  measureChapterFade,
  observeDetailChapterSpy,
  scrollChapterItemIntoView,
  type DetailChapterFadeState,
  type DetailChapterSpyController,
} from '../utils/entityPreviewShared';
import { Icon } from './Icon';
import { useMediaQuery } from '../utils/useMediaQuery';
import './detailChapterNav.css';

export type DetailChapterItem =
  | {
      readonly kind: 'link';
      readonly id: string;
      readonly label: string;
      readonly labelContent?: ReactNode;
      readonly className?: string;
      readonly to: To;
      readonly state?: unknown;
      readonly onClick?: MouseEventHandler<HTMLAnchorElement>;
    }
  | {
      readonly kind: 'button';
      readonly id: string;
      readonly label: string;
      readonly labelContent?: ReactNode;
      readonly className?: string;
      readonly onClick: () => void;
    };

interface DetailChapterNavProps {
  readonly items: readonly DetailChapterItem[];
  readonly className: string;
  readonly ariaLabel?: string;
  readonly routeKey: string;
  readonly hash?: string;
  readonly heightCssVar?: string;
  readonly clearBelowId?: string;
  readonly excludeIds?: readonly string[];
  readonly lockOnClick?: boolean;
  readonly lockTargetEl?: (id: string) => HTMLElement | null;
  readonly observeSelectors?: readonly string[];
  readonly itemClassName?: string;
}

const FALLBACK_BAR_HEIGHT_PX = 57;
const FALLBACK_NAV_BOTTOM_PX = 121;

function useChapterNavSpy(opts: {
  readonly items: readonly DetailChapterItem[];
  readonly routeKey: string;
  readonly hash?: string;
  readonly heightCssVar?: string;
  readonly clearBelowId?: string;
  readonly excludeIds?: readonly string[];
  readonly observeSelectors?: readonly string[];
  readonly menuOpen?: boolean;
}) {
  const { items, routeKey, hash = '', heightCssVar, clearBelowId, excludeIds, observeSelectors, menuOpen = false } = opts;
  const navRef = useRef<HTMLElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const preferredIdRef = useRef<string | null>(null);
  const spyRef = useRef<DetailChapterSpyController | null>(null);
  const excludedRef = useRef<ReadonlySet<string>>(new Set(excludeIds));
  const excludeIdsKey = excludeIds?.join('\0') ?? '';
  const observeSelKey = observeSelectors?.join('\0') ?? '';
  const stableObserveSels = useMemo(() => (observeSelKey ? observeSelKey.split('\0') : undefined), [observeSelKey]);

  const itemIdsKey = items.map((item) => item.id).join('\0');
  const itemIds = useMemo(() => (itemIdsKey ? itemIdsKey.split('\0') : []), [itemIdsKey]);
  const firstId = itemIds[0] ?? null;
  const lastId = itemIds[itemIds.length - 1] ?? null;
  const [activeId, setActiveId] = useState<string | null>(firstId);
  const [fade, setFade] = useState<DetailChapterFadeState>({ left: false, right: false });
  const resolvedActiveId = activeId === null ? null : itemIds.includes(activeId) ? activeId : firstId;

  useEffect(() => {
    preferredIdRef.current = null;
    spyRef.current?.clearLock();
    const track = trackRef.current;
    if (!track) return;
    if (typeof track.scrollTo === 'function') track.scrollTo({ left: 0, behavior: 'auto' });
    else track.scrollLeft = 0;
    setFade(measureChapterFade(track));
  }, [routeKey]);

  useEffect(() => {
    const nav = navRef.current;
    if (!nav || typeof window === 'undefined') return;
    const spy = observeDetailChapterSpy({
      nav,
      track: trackRef.current,
      itemIds,
      firstId,
      fallbackBarHeight: FALLBACK_BAR_HEIGHT_PX,
      fallbackBottom: FALLBACK_NAV_BOTTOM_PX,
      heightCssVar,
      clearBelowId,
      hash,
      observeSelectors: stableObserveSels,
      getExcludedIds: () => excludedRef.current,
      getPreferredId: () => preferredIdRef.current,
      clearPreferredId: () => { preferredIdRef.current = null; },
      onFade: (next) => setFade((prev) => (prev.left === next.left && prev.right === next.right ? prev : next)),
      onActiveId: setActiveId,
    });
    spyRef.current = spy;
    return () => { spyRef.current = null; spy.disconnect(); };
  }, [clearBelowId, firstId, hash, heightCssVar, itemIds, routeKey, stableObserveSels]);

  useEffect(() => {
    excludedRef.current = new Set(excludeIdsKey ? excludeIdsKey.split('\0') : []);
    spyRef.current?.schedule();
  }, [excludeIdsKey]);

  useEffect(() => {
    const track = trackRef.current;
    if (menuOpen || !track || !resolvedActiveId || typeof window === 'undefined' || typeof window.requestAnimationFrame !== 'function') return;
    const frame = window.requestAnimationFrame(() => {
      const activeEl = track.querySelector<HTMLElement>('[aria-current="location"]');
      if (!activeEl) return;
      scrollChapterItemIntoView(track, activeEl, resolvedActiveId === firstId, resolvedActiveId === lastId);
      spyRef.current?.syncFade();
    });
    return () => {
      if (typeof window.cancelAnimationFrame === 'function') window.cancelAnimationFrame(frame);
    };
  }, [firstId, itemIdsKey, lastId, menuOpen, resolvedActiveId, routeKey]);

  useEffect(() => {
    if (typeof document === 'undefined' || !('fonts' in document) || !document.fonts?.ready) return;
    let active = true;
    void document.fonts.ready.then(() => {
      if (!active) return;
      spyRef.current?.schedule();
      const track = trackRef.current;
      if (menuOpen || !track || !resolvedActiveId) return;
      const activeEl = track.querySelector<HTMLElement>('[aria-current="location"]');
      if (activeEl) {
        scrollChapterItemIntoView(track, activeEl, resolvedActiveId === firstId, resolvedActiveId === lastId);
        spyRef.current?.syncFade();
      }
    });
    return () => { active = false; };
  }, [firstId, lastId, menuOpen, resolvedActiveId]);

  return { navRef, trackRef, preferredIdRef, spyRef, resolvedActiveId, fade };
}

export function DetailChapterNav({
  items, className, ariaLabel = '本页章节', routeKey, hash = '', heightCssVar, clearBelowId,
  excludeIds, lockOnClick = false, lockTargetEl, observeSelectors, itemClassName,
}: DetailChapterNavProps) {
  const { navRef, trackRef, preferredIdRef, spyRef, resolvedActiveId, fade } = useChapterNavSpy({
    items, routeKey, hash, heightCssVar, clearBelowId, excludeIds, observeSelectors,
  });

  const handleActivate = (id: string) => {
    preferredIdRef.current = id;
    if (lockOnClick) {
      spyRef.current?.lockTarget(id, lockTargetEl ? () => lockTargetEl(id) : undefined);
    } else {
      spyRef.current?.schedule();
    }
  };

  const navClassName = ['detail-chapters', className].filter(Boolean).join(' ');
  const trackClassName = ['dc-track', fade.left ? 'has-left-fade' : '', fade.right ? 'has-right-fade' : ''].filter(Boolean).join(' ');

  return (
    <nav ref={navRef} className={navClassName} aria-label={ariaLabel}>
      <div ref={trackRef} className={trackClassName}>
        {items.map((item) => {
          const current = resolvedActiveId === item.id ? 'location' : undefined;
          const btnClass = [itemClassName, item.className].filter(Boolean).join(' ') || undefined;
          const content = item.labelContent ?? item.label;
          if (item.kind === 'link') {
            return (
              <Link
                key={item.id}
                to={item.to}
                state={item.state}
                className={btnClass}
                onClick={(event) => {
                  handleActivate(item.id);
                  item.onClick?.(event);
                }}
                aria-current={current}
              >
                {content}
              </Link>
            );
          }
          return (
            <button
              key={item.id}
              type="button"
              className={btnClass}
              onClick={() => {
                handleActivate(item.id);
                item.onClick();
              }}
              aria-current={current}
            >
              {content}
            </button>
          );
        })}
      </div>
    </nav>
  );
}

export interface DetailChapterCivBarProps {
  readonly items: readonly DetailChapterItem[];
  readonly routeKey: string;
  readonly className: string;
  readonly itemClassName: string;
  readonly civLabelId: string;
  readonly trackTestId: string;
  readonly civTestId?: string;
  readonly toggleTestId?: string;
  readonly lockItemIds?: readonly string[];
  readonly children: ReactNode;
}

export function DetailChapterCivBar({
  items, routeKey, className, itemClassName, civLabelId, trackTestId, civTestId, toggleTestId, lockItemIds, children,
}: DetailChapterCivBarProps) {
  const isMobile = useMediaQuery('(max-width: 900px)', false);
  const toggleBtnRef = useRef<HTMLButtonElement>(null);
  const menuWrapRef = useRef<HTMLDivElement>(null);
  const openViaKeyboardRef = useRef(false);
  const menuId = useId();
  const [menuState, setMenuState] = useState<{ routeKey: string; open: boolean }>({ routeKey, open: false });
  const menuOpen = isMobile && menuState.routeKey === routeKey && menuState.open;

  const setMenuOpen = useCallback(
    (next: boolean | ((prev: boolean) => boolean)) =>
      setMenuState((prev) => ({ routeKey, open: typeof next === 'function' ? next(prev.routeKey === routeKey && prev.open) : next })),
    [routeKey],
  );

  const { navRef, trackRef, preferredIdRef, spyRef, resolvedActiveId, fade } = useChapterNavSpy({
    items, routeKey, menuOpen,
  });

  const activeItem = items.find((item) => item.id === resolvedActiveId) ?? items[0];

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(max-width: 900px)');
    const onChange = () => {
      if (!mq.matches) setMenuState((prev) => (prev.open ? { routeKey: prev.routeKey, open: false } : prev));
    };
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);

  useEffect(() => {
    if (!menuOpen || typeof document === 'undefined') return;
    const syncMaxHeight = () => {
      const nav = navRef.current;
      const track = trackRef.current;
      if (!nav || !track) return;
      const bottom = nav.getBoundingClientRect().bottom;
      const avail = Math.max(56, Math.floor(window.innerHeight - bottom - 16));
      track.style.maxHeight = `${avail}px`;
    };
    syncMaxHeight();

    if (openViaKeyboardRef.current) {
      openViaKeyboardRef.current = false;
      window.requestAnimationFrame(() => {
        const cur = trackRef.current?.querySelector<HTMLElement>('[aria-current="location"]') ?? trackRef.current?.querySelector<HTMLElement>('button, a');
        cur?.scrollIntoView({ block: 'nearest' });
        cur?.focus({ preventScroll: true });
      });
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setMenuOpen(false);
        toggleBtnRef.current?.focus({ preventScroll: true });
      }
    };
    const onPointerDown = (e: MouseEvent) => {
      if (e.target instanceof Node && navRef.current && !navRef.current.contains(e.target)) setMenuOpen(false);
    };
    const onFocusIn = (e: FocusEvent) => {
      if (e.target instanceof Node && menuWrapRef.current && !menuWrapRef.current.contains(e.target)) setMenuOpen(false);
    };

    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('focusin', onFocusIn);
    window.addEventListener('resize', syncMaxHeight);
    window.addEventListener('scroll', syncMaxHeight, { passive: true });
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('focusin', onFocusIn);
      window.removeEventListener('resize', syncMaxHeight);
      window.removeEventListener('scroll', syncMaxHeight);
      if (trackRef.current) trackRef.current.style.maxHeight = '';
    };
  }, [menuOpen, navRef, setMenuOpen, trackRef]);

  const handleSelectItem = (item: DetailChapterItem) => {
    const wasMenuOpen = menuOpen;
    preferredIdRef.current = item.id;
    setMenuOpen(false);
    if (lockItemIds?.includes(item.id)) spyRef.current?.lockTarget(item.id);
    if (item.kind === 'button') item.onClick();
    if (!lockItemIds?.includes(item.id)) spyRef.current?.schedule();
    if (wasMenuOpen && typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
      window.requestAnimationFrame(() => {
        const active = document.activeElement;
        if (!active || active === document.body || trackRef.current?.contains(active)) {
          toggleBtnRef.current?.focus({ preventScroll: true });
        }
      });
    }
  };

  const navClassName = ['detail-chapters', 'dc-has-civ', className, menuOpen ? 'is-menu-open' : ''].filter(Boolean).join(' ');
  const trackClassName = ['dc-track', fade.left ? 'has-left-fade' : '', fade.right ? 'has-right-fade' : '', menuOpen ? 'is-open' : ''].filter(Boolean).join(' ');

  return (
    <nav ref={navRef} className={navClassName} aria-label="本页章节">
      <div className="dc-inner">
        <div ref={menuWrapRef} className="dc-menu-wrap">
          <div className="dc-mobile-wrap">
            <button
              ref={toggleBtnRef}
              type="button"
              className="dc-mobile-toggle"
              aria-expanded={menuOpen}
              aria-controls={menuId}
              aria-current={isMobile && !menuOpen ? 'location' : undefined}
              data-t={toggleTestId}
              onClick={(e) => {
                openViaKeyboardRef.current = !menuOpen && e.detail === 0;
                setMenuOpen((p) => !p);
              }}
            >
              <Icon name="menu" />
              <span className="ds-ellipsis">章节 · {activeItem?.label ?? items[0]?.label ?? '属性'}</span>
              <Icon name={menuOpen ? 'chevron-up' : 'chevron-down'} />
            </button>
          </div>
          <div id={menuId} ref={trackRef} className={trackClassName} data-t={trackTestId}>
            {items.map((item) => (
              <button
                key={item.id}
                type="button"
                className={itemClassName}
                aria-current={(!isMobile || menuOpen) && resolvedActiveId === item.id ? 'location' : undefined}
                onClick={() => handleSelectItem(item)}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        <div className="dc-civ" data-t={civTestId} onPointerDown={() => { if (menuOpen) setMenuOpen(false); }}>
          <label htmlFor={civLabelId} className="dc-civ-label">文明</label>
          {children}
        </div>
      </div>
    </nav>
  );
}
