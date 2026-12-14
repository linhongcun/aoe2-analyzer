/** 单位详情吸顶章节条与右端唯一文明选择器（桌面横向滚动 + 移动端章节两列菜单与文明抽屉互斥）。 */
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { Civ, Unit } from '../../../domain/types';
import { CivPicker, type CivPickerCloseReason } from '../../../shared/ui/CivPicker';
import type { DetailChapterItem } from '../../../shared/ui/DetailChapterNav';
import { Icon } from '../../../shared/ui/Icon';
import { clearUnitCivGuide } from '../unitCivGuide';

const ACTIVE_TOLERANCE_PX = 0.5;
const TIE_TOLERANCE_PX = 1;
const FALLBACK_BAR_HEIGHT_PX = 52;
const FALLBACK_NAV_BOTTOM_PX = 112;
const SCROLL_KEYS = new Set(['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' ']);

function setCssVar(el: HTMLElement | null, name: string, value: string): void {
  if (!el?.style) return;
  if (el.style.getPropertyValue(name) !== value) el.style.setProperty(name, value);
}

export interface UnitChapterCivBarProps {
  readonly items: readonly DetailChapterItem[];
  readonly routeKey: string;
  readonly u: Unit;
  readonly owner: Unit;
  readonly selectedCivEn: string;
  readonly invalidCiv: Civ | null;
  readonly cannotTrain: boolean;
  readonly onChangeCiv: (en: string) => void;
  readonly onCloseCiv: (reason: CivPickerCloseReason) => void;
}

export function UnitChapterCivBar({
  items,
  routeKey,
  u,
  owner,
  selectedCivEn,
  invalidCiv,
  cannotTrain,
  onChangeCiv,
  onCloseCiv,
}: UnitChapterCivBarProps) {
  const navRef = useRef<HTMLElement>(null);
  const toggleBtnRef = useRef<HTMLButtonElement>(null);
  const preferredIdRef = useRef<string | null>(null);
  const scheduleRef = useRef<(() => void) | null>(null);
  const menuId = useId();
  const itemIdsKey = items.map((item) => item.id).join('\0');
  const itemIds = useMemo(() => (itemIdsKey ? itemIdsKey.split('\0') : []), [itemIdsKey]);
  const firstId = itemIds[0] ?? null;

  const [activeId, setActiveId] = useState<string | null>(firstId);
  const [menuState, setMenuState] = useState<{ routeKey: string; open: boolean }>({ routeKey, open: false });

  const resolvedActiveId = activeId && itemIds.includes(activeId) ? activeId : firstId;
  const activeItem = items.find((item) => item.id === resolvedActiveId) ?? items[0];
  const menuOpen = menuState.routeKey === routeKey && menuState.open;
  const setMenuOpen = useCallback(
    (next: boolean | ((prev: boolean) => boolean)) =>
      setMenuState((prev) => {
        const cur = prev.routeKey === routeKey && prev.open;
        return { routeKey, open: typeof next === 'function' ? next(cur) : next };
      }),
    [routeKey],
  );

  useEffect(() => clearUnitCivGuide, []);

  useEffect(() => {
    preferredIdRef.current = null;
  }, [routeKey]);

  // 监测全局顶栏与自身高度，同步写回 .ds-shell 的 --detail-nav-top 与 --detail-chapter-bar-h 并高亮当前章节
  useEffect(() => {
    const nav = navRef.current;
    if (!nav || typeof window === 'undefined') return;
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

    let frame = 0;
    const readLayoutAndActive = () => {
      frame = 0;
      syncLayoutVars();
      const boundary = (nav.getBoundingClientRect().bottom || FALLBACK_NAV_BOTTOM_PX) + 12;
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
    schedule();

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
    for (const id of itemIds) {
      const el = getById(id);
      if (el) observer?.observe(el);
    }

    return () => {
      scheduleRef.current = null;
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      window.removeEventListener('wheel', clearPreferred);
      window.removeEventListener('touchmove', clearPreferred);
      window.removeEventListener('keydown', onKeyScroll);
      observer?.disconnect();
      if (frame && typeof window.cancelAnimationFrame === 'function') window.cancelAnimationFrame(frame);
    };
  }, [firstId, itemIds, routeKey]);

  // 移动端章节菜单 Esc 收起回焦与点外关闭
  useEffect(() => {
    if (!menuOpen || typeof document === 'undefined') return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setMenuOpen(false);
        toggleBtnRef.current?.focus();
      }
    };
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node | null;
      if (target && navRef.current && !navRef.current.contains(target)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onPointerDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onPointerDown);
    };
  }, [menuOpen, setMenuOpen]);

  const handleSelectItem = (item: DetailChapterItem) => {
    preferredIdRef.current = item.id;
    setMenuOpen(false);
    if (item.kind === 'button') item.onClick();
    scheduleRef.current?.();
  };

  return (
    <nav ref={navRef} className={`detail-chapters ud-jump${menuOpen ? ' is-menu-open' : ''}`} aria-label="本页章节">
      <div className="ud-jump-inner">
        <div className="ud-jump-mobile-wrap">
          <button
            ref={toggleBtnRef}
            type="button"
            className="ud-jump-mobile-toggle"
            aria-expanded={menuOpen}
            aria-controls={menuId}
            data-t="unit-chapter-mobile-toggle"
            onClick={() => setMenuOpen((prev) => !prev)}
          >
            <Icon name="menu" />
            <span className="ds-ellipsis">章节 · {activeItem?.label ?? '属性'}</span>
            <Icon name={menuOpen ? 'chevron-up' : 'chevron-down'} />
          </button>
        </div>

        <div id={menuId} className={`ud-jump-scroll${menuOpen ? ' is-open' : ''}`} data-t="unit-chapter-list">
          {items.map((item) => {
            const current = resolvedActiveId === item.id ? 'location' : undefined;
            return (
              <button
                key={item.id}
                type="button"
                className="ud-jump-btn"
                aria-current={current}
                onClick={() => handleSelectItem(item)}
              >
                {item.label}
              </button>
            );
          })}
        </div>

        <div
          className="ud-jump-civ"
          onPointerDown={() => {
            if (menuOpen) setMenuOpen(false);
          }}
        >
          <label htmlFor="unitciv" className="ud-jump-civ-label">
            文明
          </label>
          <CivPicker
            id="unitciv"
            label="选择文明"
            value={invalidCiv ? invalidCiv.en : selectedCivEn}
            allowed={owner.civs}
            scope={{ kind: 'unit', name: u.zh }}
            none="不指定"
            invalid={cannotTrain}
            compactTrigger
            onChange={onChangeCiv}
            onClose={onCloseCiv}
          />
        </div>
      </div>
    </nav>
  );
}
