/** 建筑详情吸顶章节导航条与唯一文明选择器（直接作为 DetailShell.chapterNav 根节点挂载）。 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { CivPicker, type CivPickerCloseReason } from '../../../shared/ui/CivPicker';
import type { DetailChapterItem } from '../../../shared/ui/DetailChapterNav';

interface FadeState {
  readonly left: boolean;
  readonly right: boolean;
}

const ACTIVE_TOLERANCE_PX = 0.5;
const TIE_TOLERANCE_PX = 1;
const OVERFLOW_TOLERANCE_PX = 2;
const FADE_SAFE_PAD_PX = 36;
const FALLBACK_BAR_HEIGHT_PX = 56;
const FALLBACK_NAV_BOTTOM_PX = 120;
const SCROLL_KEYS = new Set(['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' ']);

function measureFade(track: HTMLElement): FadeState {
  if (track.scrollWidth <= track.clientWidth + OVERFLOW_TOLERANCE_PX) return { left: false, right: false };
  return {
    left: track.scrollLeft > OVERFLOW_TOLERANCE_PX,
    right: track.scrollLeft + track.clientWidth < track.scrollWidth - OVERFLOW_TOLERANCE_PX,
  };
}

function setCssVar(el: HTMLElement | null, name: string, value: string): void {
  if (!el?.style) return;
  if (el.style.getPropertyValue(name) !== value) el.style.setProperty(name, value);
}

export interface BuildingChapterCivBarProps {
  readonly items: readonly DetailChapterItem[];
  readonly routeKey: string;
  readonly clearBelowId?: string;
  readonly buildingId: number;
  readonly buildingZh: string;
  readonly allowedCivs: readonly string[];
  readonly civ: string | null;
  readonly invalidCiv: boolean;
  readonly onChangeCiv: (en: string) => void;
  readonly onCloseCiv: (reason: CivPickerCloseReason) => void;
}

export function BuildingChapterCivBar({
  items,
  routeKey,
  clearBelowId,
  buildingId,
  buildingZh,
  allowedCivs,
  civ,
  invalidCiv,
  onChangeCiv,
  onCloseCiv,
}: BuildingChapterCivBarProps) {
  const navRef = useRef<HTMLElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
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
    const track = trackRef.current;
    if (!track) return;
    if (typeof track.scrollTo === 'function') track.scrollTo({ left: 0, behavior: 'auto' });
    else track.scrollLeft = 0;
    setFade(measureFade(track));
  }, [routeKey]);

  useEffect(() => {
    const nav = navRef.current;
    const track = trackRef.current;
    if (!nav || !track || typeof window === 'undefined') return;
    const shell = nav.closest<HTMLElement>('.ds-shell') ?? nav.parentElement;

    const queryTopbar = (): HTMLElement | null =>
      typeof document !== 'undefined' && typeof document.querySelector === 'function' ? document.querySelector<HTMLElement>('header.topbar') : null;
    const getById = (id: string): HTMLElement | null =>
      typeof document !== 'undefined' && typeof document.getElementById === 'function' ? document.getElementById(id) : null;

    const syncLayoutVars = () => {
      const topbarEl = queryTopbar();
      const topbarHeight = topbarEl ? topbarEl.getBoundingClientRect().height : 0;
      if (topbarHeight > 0) setCssVar(shell, '--detail-nav-top', `${topbarHeight}px`);
      const barHeight = nav.getBoundingClientRect().height || FALLBACK_BAR_HEIGHT_PX;
      setCssVar(shell, '--detail-chapter-bar-h', `${barHeight}px`);
    };

    const syncFade = () => {
      const next = measureFade(track);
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
        if (clearEl && clearEl.getBoundingClientRect().top <= boundary + ACTIVE_TOLERANCE_PX) {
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
          const isPreferred = preferredIdRef.current === id;
          if (top <= boundary + ACTIVE_TOLERANCE_PX && (top > nearest + TIE_TOLERANCE_PX || (tied && isPreferred))) {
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
    syncFade();
    schedule();

    track.addEventListener('scroll', syncFade, { passive: true });
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    window.addEventListener('wheel', clearPreferred, { passive: true });
    window.addEventListener('touchmove', clearPreferred, { passive: true });
    window.addEventListener('keydown', onKeyScroll);

    const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(schedule);
    const topbar = queryTopbar();
    if (topbar) observer?.observe(topbar);
    if (shell) observer?.observe(shell);
    observer?.observe(nav);
    observer?.observe(track);
    for (const id of itemIds) {
      const el = getById(id);
      if (el) observer?.observe(el);
    }
    if (clearBelowId) {
      const clearEl = getById(clearBelowId);
      if (clearEl) observer?.observe(clearEl);
    }

    return () => {
      scheduleRef.current = null;
      track.removeEventListener('scroll', syncFade);
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      window.removeEventListener('wheel', clearPreferred);
      window.removeEventListener('touchmove', clearPreferred);
      window.removeEventListener('keydown', onKeyScroll);
      observer?.disconnect();
      if (frame && typeof window.cancelAnimationFrame === 'function') window.cancelAnimationFrame(frame);
    };
  }, [clearBelowId, firstId, itemIds, routeKey]);

  useEffect(() => {
    const track = trackRef.current;
    if (!track || !resolvedActiveId || typeof window === 'undefined' || typeof window.requestAnimationFrame !== 'function') return;
    const frame = window.requestAnimationFrame(() => {
      if (track.scrollWidth <= track.clientWidth + OVERFLOW_TOLERANCE_PX) return;
      const activeEl = track.querySelector<HTMLElement>('[aria-current="location"]');
      if (!activeEl) return;
      const maxLeft = Math.max(0, track.scrollWidth - track.clientWidth);
      const safePad = Math.min(FADE_SAFE_PAD_PX, Math.max(0, (track.clientWidth - activeEl.offsetWidth) / 2));
      const padLeft = resolvedActiveId === firstId ? 0 : safePad;
      const padRight = resolvedActiveId === lastId ? 0 : safePad;
      const itemLeft = activeEl.offsetLeft;
      const itemRight = itemLeft + activeEl.offsetWidth;
      let targetLeft: number | null = null;
      if (resolvedActiveId === lastId) targetLeft = maxLeft;
      else if (itemLeft < track.scrollLeft + padLeft) targetLeft = Math.max(0, itemLeft - padLeft);
      else if (itemRight > track.scrollLeft + track.clientWidth - padRight) targetLeft = Math.min(maxLeft, itemRight + padRight - track.clientWidth);
      if (targetLeft !== null && Math.abs(targetLeft - track.scrollLeft) > 0.5) {
        if (typeof track.scrollTo === 'function') track.scrollTo({ left: targetLeft, behavior: 'auto' });
        else track.scrollLeft = targetLeft;
      }
      setFade(measureFade(track));
    });
    return () => {
      if (typeof window.cancelAnimationFrame === 'function') window.cancelAnimationFrame(frame);
    };
  }, [firstId, itemIdsKey, lastId, resolvedActiveId, routeKey]);

  const trackClassName = ['bd-jump-track', fade.left ? 'has-left-fade' : '', fade.right ? 'has-right-fade' : ''].filter(Boolean).join(' ');

  return (
    <nav ref={navRef} className="detail-chapters bd-jump" aria-label="本页章节">
      <div ref={trackRef} className={trackClassName} data-t="building-chapter-track">
        {items.map((item) => {
          const current = resolvedActiveId === item.id ? 'location' : undefined;
          return (
            <button
              key={item.id}
              type="button"
              className="bd-jump-btn"
              aria-current={current}
              onClick={() => {
                preferredIdRef.current = item.id;
                if (item.kind === 'button') item.onClick();
                scheduleRef.current?.();
              }}
            >
              {item.label}
            </button>
          );
        })}
      </div>
      <div className="bd-jump-civ" data-t="building-chapter-civ">
        <label htmlFor="building-civ" className="bd-jump-civ-label">
          文明
        </label>
        <CivPicker
          key={buildingId}
          id="building-civ"
          label="选择文明"
          value={civ ?? ''}
          onChange={onChangeCiv}
          onClose={onCloseCiv}
          allowed={allowedCivs}
          scope={{ kind: 'building', name: buildingZh }}
          none="未指定文明"
          invalid={invalidCiv}
          compactTrigger
        />
      </div>
    </nav>
  );
}
