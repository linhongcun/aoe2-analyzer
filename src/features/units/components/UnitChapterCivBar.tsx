/** 单位详情吸顶章节条与右端唯一文明选择器（桌面横向滚动 + 移动端章节两列菜单与文明抽屉互斥）。 */
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { Civ, Unit } from '../../../domain/types';
import { CivPicker, type CivPickerCloseReason } from '../../../shared/ui/CivPicker';
import type { DetailChapterItem } from '../../../shared/ui/DetailChapterNav';
import { Icon } from '../../../shared/ui/Icon';
import { observeDetailChapterSpy } from '../../../shared/utils/entityPreviewShared';
import { clearUnitCivGuide } from '../unitCivGuide';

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
  items, routeKey, u, owner, selectedCivEn, invalidCiv, cannotTrain, onChangeCiv, onCloseCiv,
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
      setMenuState((prev) => ({ routeKey, open: typeof next === 'function' ? next(prev.routeKey === routeKey && prev.open) : next })),
    [routeKey],
  );

  useEffect(() => clearUnitCivGuide, []);
  useEffect(() => { preferredIdRef.current = null; }, [routeKey]);

  useEffect(() => {
    const nav = navRef.current;
    if (!nav || typeof window === 'undefined') return;
    const spy = observeDetailChapterSpy({
      nav,
      itemIds,
      firstId,
      fallbackBarHeight: 52,
      fallbackBottom: 112,
      getPreferredId: () => preferredIdRef.current,
      clearPreferredId: () => { preferredIdRef.current = null; },
      onActiveId: setActiveId,
    });
    scheduleRef.current = spy.schedule;
    return () => { scheduleRef.current = null; spy.disconnect(); };
  }, [firstId, itemIds, routeKey]);

  useEffect(() => {
    if (!menuOpen || typeof document === 'undefined') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); setMenuOpen(false); toggleBtnRef.current?.focus(); }
    };
    const onPointerDown = (e: MouseEvent) => {
      if (e.target instanceof Node && navRef.current && !navRef.current.contains(e.target)) setMenuOpen(false);
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onPointerDown);
    return () => { document.removeEventListener('keydown', onKeyDown); document.removeEventListener('mousedown', onPointerDown); };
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
          <button ref={toggleBtnRef} type="button" className="ud-jump-mobile-toggle" aria-expanded={menuOpen} aria-controls={menuId} data-t="unit-chapter-mobile-toggle" onClick={() => setMenuOpen((p) => !p)}>
            <Icon name="menu" />
            <span className="ds-ellipsis">章节 · {activeItem?.label ?? '属性'}</span>
            <Icon name={menuOpen ? 'chevron-up' : 'chevron-down'} />
          </button>
        </div>

        <div id={menuId} className={`ud-jump-scroll${menuOpen ? ' is-open' : ''}`} data-t="unit-chapter-list">
          {items.map((item) => (
            <button key={item.id} type="button" className="ud-jump-btn" aria-current={resolvedActiveId === item.id ? 'location' : undefined} onClick={() => handleSelectItem(item)}>
              {item.label}
            </button>
          ))}
        </div>

        <div className="ud-jump-civ" onPointerDown={() => { if (menuOpen) setMenuOpen(false); }}>
          <label htmlFor="unitciv" className="ud-jump-civ-label">文明</label>
          <CivPicker
            id="unitciv" label="选择文明" value={invalidCiv ? invalidCiv.en : selectedCivEn} allowed={owner.civs}
            scope={{ kind: 'unit', name: u.zh }} none="不指定" invalid={cannotTrain} compactTrigger
            onChange={onChangeCiv} onClose={onCloseCiv}
          />
        </div>
      </div>
    </nav>
  );
}
