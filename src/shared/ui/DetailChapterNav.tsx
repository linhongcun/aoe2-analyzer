/* issue 1639：四类百科详情页共享单行横向粘性下划线章节导航组件。 */
import { useEffect, useMemo, useRef, useState, type MouseEventHandler } from 'react';
import { Link, type To } from 'react-router-dom';
import './detailChapterNav.css';

export type DetailChapterItem =
  | {
      readonly kind: 'link';
      readonly id: string;
      readonly label: string;
      readonly to: To;
      readonly state?: unknown;
      readonly onClick?: MouseEventHandler<HTMLAnchorElement>;
    }
  | {
      readonly kind: 'button';
      readonly id: string;
      readonly label: string;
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
}

interface FadeState {
  readonly left: boolean;
  readonly right: boolean;
}

const ACTIVE_BOUNDARY_TOLERANCE_PX = 0.5;
const TIE_TOLERANCE_PX = 1;
const OVERFLOW_TOLERANCE_PX = 2;
const FADE_SAFE_PAD_PX = 40;
const FALLBACK_BAR_HEIGHT_PX = 45;
const FALLBACK_NAV_BOTTOM_PX = 109;
const SCROLL_KEYS = new Set(['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' ']);

function measureFade(nav: HTMLElement): FadeState {
  if (nav.scrollWidth <= nav.clientWidth + OVERFLOW_TOLERANCE_PX) return { left: false, right: false };
  return {
    left: nav.scrollLeft > OVERFLOW_TOLERANCE_PX,
    right: nav.scrollLeft + nav.clientWidth < nav.scrollWidth - OVERFLOW_TOLERANCE_PX,
  };
}

function applyFadeClasses(nav: HTMLElement, next: FadeState): void {
  nav.classList?.toggle('has-left-fade', next.left);
  nav.classList?.toggle('has-right-fade', next.right);
}

function setCssVar(el: HTMLElement | null, name: string, value: string): void {
  if (!el?.style) return;
  if (el.style.getPropertyValue(name) !== value) el.style.setProperty(name, value);
}

export function DetailChapterNav({ items, className, ariaLabel = '本页章节', routeKey, hash = '', heightCssVar, clearBelowId }: DetailChapterNavProps) {
  const navRef = useRef<HTMLElement>(null);
  const preferredIdRef = useRef<string | null>(null);
  const scheduleRef = useRef<(() => void) | null>(null);
  const itemIdsKey = items.map((item) => item.id).join('\0');
  const itemIds = useMemo(() => (itemIdsKey ? itemIdsKey.split('\0') : []), [itemIdsKey]);
  const firstId = itemIds[0] ?? null;
  const lastId = itemIds[itemIds.length - 1] ?? null;
  const [activeId, setActiveId] = useState<string | null>(firstId);
  const [fade, setFade] = useState<FadeState>({ left: false, right: false });

  const resolvedActiveId = activeId === null ? null : itemIds.includes(activeId) ? activeId : firstId;

  useEffect(() => {
    preferredIdRef.current = null;
    const nav = navRef.current;
    if (!nav) return;
    if (typeof nav.scrollTo === 'function') nav.scrollTo({ left: 0, behavior: 'auto' });
    else nav.scrollLeft = 0;
    applyFadeClasses(nav, measureFade(nav));
  }, [routeKey]);

  useEffect(() => {
    const nav = navRef.current;
    if (!nav || typeof window === 'undefined') return;
    const root = nav.parentElement;

    const queryTopbar = (): HTMLElement | null =>
      typeof document !== 'undefined' && typeof document.querySelector === 'function' ? document.querySelector<HTMLElement>('header.topbar') : null;

    const getById = (id: string): HTMLElement | null =>
      typeof document !== 'undefined' && typeof document.getElementById === 'function' ? document.getElementById(id) : null;

    const syncLayoutVars = () => {
      const topbarEl = queryTopbar();
      const topbarHeight = topbarEl ? topbarEl.getBoundingClientRect().height : 0;
      if (topbarHeight > 0) setCssVar(root, '--detail-nav-top', `${topbarHeight}px`);
      const barHeight = nav.getBoundingClientRect().height || FALLBACK_BAR_HEIGHT_PX;
      const barHeightValue = `${barHeight}px`;
      setCssVar(root, '--detail-chapter-bar-h', barHeightValue);
      if (heightCssVar) setCssVar(root, heightCssVar, barHeightValue);
    };

    const syncFade = () => {
      const next = measureFade(nav);
      applyFadeClasses(nav, next);
      setFade((prev) => (prev.left === next.left && prev.right === next.right ? prev : next));
    };

    let frame = 0;

    const readLayoutAndActive = () => {
      frame = 0;
      syncLayoutVars();
      syncFade();

      const boundary = (nav.getBoundingClientRect().bottom || FALLBACK_NAV_BOTTOM_PX) + 12;

      if (clearBelowId) {
        const clearEl = getById(clearBelowId);
        if (clearEl && clearEl.getBoundingClientRect().top <= boundary + ACTIVE_BOUNDARY_TOLERANCE_PX) {
          setActiveId(null);
          return;
        }
      }

      const mountedIds = itemIds.filter((id) => getById(id) !== null);
      if (!mountedIds.length) {
        setActiveId(firstId);
        return;
      }

      const docHeight = typeof document !== 'undefined' ? (document.documentElement?.scrollHeight ?? 0) : 0;
      const winHeight = window.innerHeight ?? 0;
      const winScrollY = window.scrollY ?? 0;

      let current = mountedIds[0] ?? firstId;
      if (docHeight > 0 && winHeight + winScrollY >= docHeight - 2 && winScrollY > 0) {
        current = mountedIds[mountedIds.length - 1] ?? current;
      } else {
        let nearest = -Infinity;
        for (const id of mountedIds) {
          const el = getById(id);
          if (!el) continue;
          const top = el.getBoundingClientRect().top;
          const tied = Math.abs(top - nearest) <= TIE_TOLERANCE_PX;
          const isPreferred = hash === '#' + id || preferredIdRef.current === id;
          if (top <= boundary + ACTIVE_BOUNDARY_TOLERANCE_PX && (top > nearest + TIE_TOLERANCE_PX || (tied && isPreferred))) {
            current = id;
            nearest = top;
          }
        }
      }
      setActiveId(current);
    };

    const schedule = () => {
      if (typeof window.requestAnimationFrame !== 'function') return;
      if (!frame) frame = window.requestAnimationFrame(readLayoutAndActive);
    };
    scheduleRef.current = schedule;

    const clearPreferred = () => {
      preferredIdRef.current = null;
    };
    const onKeyScroll = (event: KeyboardEvent) => {
      if (SCROLL_KEYS.has(event.key)) preferredIdRef.current = null;
    };

    syncLayoutVars();
    applyFadeClasses(nav, measureFade(nav));
    schedule();

    nav.addEventListener('scroll', syncFade, { passive: true });
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    window.addEventListener('wheel', clearPreferred, { passive: true });
    window.addEventListener('touchmove', clearPreferred, { passive: true });
    window.addEventListener('keydown', onKeyScroll);

    const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(schedule);
    const topbar = queryTopbar();
    if (topbar) observer?.observe(topbar);
    if (root) observer?.observe(root);
    observer?.observe(nav);
    for (const id of itemIds) {
      const element = getById(id);
      if (element) observer?.observe(element);
    }
    if (clearBelowId) {
      const clearEl = getById(clearBelowId);
      if (clearEl) observer?.observe(clearEl);
    }

    return () => {
      scheduleRef.current = null;
      nav.removeEventListener('scroll', syncFade);
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      window.removeEventListener('wheel', clearPreferred);
      window.removeEventListener('touchmove', clearPreferred);
      window.removeEventListener('keydown', onKeyScroll);
      observer?.disconnect();
      if (frame && typeof window.cancelAnimationFrame === 'function') window.cancelAnimationFrame(frame);
    };
  }, [clearBelowId, firstId, hash, heightCssVar, itemIds, routeKey]);

  useEffect(() => {
    const nav = navRef.current;
    if (!nav || !resolvedActiveId || typeof window === 'undefined' || typeof window.requestAnimationFrame !== 'function') return;
    const frame = window.requestAnimationFrame(() => {
      if (nav.scrollWidth <= nav.clientWidth + OVERFLOW_TOLERANCE_PX) return;
      const activeEl = nav.querySelector<HTMLElement>('[aria-current="location"]');
      if (!activeEl) return;
      const maxLeft = Math.max(0, nav.scrollWidth - nav.clientWidth);
      const safePad = Math.min(FADE_SAFE_PAD_PX, Math.max(0, (nav.clientWidth - activeEl.offsetWidth) / 2));
      const padLeft = resolvedActiveId === firstId ? 0 : safePad;
      const padRight = resolvedActiveId === lastId ? 0 : safePad;
      const itemLeft = activeEl.offsetLeft;
      const itemRight = itemLeft + activeEl.offsetWidth;
      let targetLeft: number | null = null;
      if (resolvedActiveId === lastId) {
        targetLeft = maxLeft;
      } else if (itemLeft < nav.scrollLeft + padLeft) {
        targetLeft = Math.max(0, itemLeft - padLeft);
      } else if (itemRight > nav.scrollLeft + nav.clientWidth - padRight) {
        targetLeft = Math.min(maxLeft, itemRight + padRight - nav.clientWidth);
      }
      if (targetLeft !== null && Math.abs(targetLeft - nav.scrollLeft) > 0.5) {
        if (typeof nav.scrollTo === 'function') nav.scrollTo({ left: targetLeft, behavior: 'auto' });
        else nav.scrollLeft = targetLeft;
      }
      const next = measureFade(nav);
      applyFadeClasses(nav, next);
      setFade((prev) => (prev.left === next.left && prev.right === next.right ? prev : next));
    });
    return () => {
      if (typeof window.cancelAnimationFrame === 'function') window.cancelAnimationFrame(frame);
    };
  }, [firstId, itemIdsKey, lastId, resolvedActiveId, routeKey]);

  const navClassName = ['detail-chapters', className, fade.left ? 'has-left-fade' : '', fade.right ? 'has-right-fade' : ''].filter(Boolean).join(' ');

  return (
    <nav ref={navRef} className={navClassName} aria-label={ariaLabel}>
      {items.map((item) => {
        const current = resolvedActiveId === item.id ? 'location' : undefined;
        if (item.kind === 'link') {
          return (
            <Link
              key={item.id}
              to={item.to}
              state={item.state}
              onClick={(event) => {
                preferredIdRef.current = item.id;
                item.onClick?.(event);
                scheduleRef.current?.();
              }}
              aria-current={current}
            >
              {item.label}
            </Link>
          );
        }
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => {
              preferredIdRef.current = item.id;
              item.onClick();
              scheduleRef.current?.();
            }}
            aria-current={current}
          >
            {item.label}
          </button>
        );
      })}
    </nav>
  );
}
