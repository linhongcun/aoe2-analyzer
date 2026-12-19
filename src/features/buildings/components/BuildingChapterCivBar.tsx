/** 建筑详情吸顶章节导航条与唯一文明选择器（直接作为 DetailShell.chapterNav 根节点挂载）。 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { CivPicker, type CivPickerCloseReason } from '../../../shared/ui/CivPicker';
import type { DetailChapterItem } from '../../../shared/ui/DetailChapterNav';
import { observeDetailChapterSpy } from '../../../shared/utils/entityPreviewShared';

const measureFade = (track: HTMLElement) =>
  track.scrollWidth <= track.clientWidth + 2
    ? { left: false, right: false }
    : { left: track.scrollLeft > 2, right: track.scrollLeft + track.clientWidth < track.scrollWidth - 2 };

export interface BuildingChapterCivBarProps {
  readonly items: readonly DetailChapterItem[];
  readonly routeKey: string;
  readonly buildingId: number;
  readonly buildingZh: string;
  readonly allowedCivs: readonly string[];
  readonly civ: string | null;
  readonly invalidCiv: boolean;
  readonly emptyText?: string;
  readonly onChangeCiv: (en: string) => void;
  readonly onCloseCiv: (reason: CivPickerCloseReason) => void;
}

export function BuildingChapterCivBar({
  items, routeKey, buildingId, buildingZh, allowedCivs, civ, invalidCiv, emptyText, onChangeCiv, onCloseCiv,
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
  const [fade, setFade] = useState({ left: false, right: false });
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
    const nav = navRef.current, track = trackRef.current;
    if (!nav || !track || typeof window === 'undefined') return;
    const syncFade = () => {
      const next = measureFade(track);
      setFade((p) => (p.left === next.left && p.right === next.right ? p : next));
    };
    const spy = observeDetailChapterSpy({
      nav,
      itemIds,
      firstId,
      fallbackBarHeight: 56,
      fallbackBottom: 120,
      extraObserve: track,
      onSyncExtra: syncFade,
      getPreferredId: () => preferredIdRef.current,
      clearPreferredId: () => { preferredIdRef.current = null; },
      onActiveId: setActiveId,
    });
    scheduleRef.current = spy.schedule;
    track.addEventListener('scroll', syncFade, { passive: true });
    return () => {
      scheduleRef.current = null;
      track.removeEventListener('scroll', syncFade);
      spy.disconnect();
    };
  }, [firstId, itemIds, routeKey]);

  useEffect(() => {
    const track = trackRef.current;
    if (!track || !resolvedActiveId || typeof window === 'undefined' || typeof window.requestAnimationFrame !== 'function') return;
    const frame = window.requestAnimationFrame(() => {
      if (track.scrollWidth <= track.clientWidth + 2) return;
      const activeEl = track.querySelector<HTMLElement>('[aria-current="location"]');
      if (!activeEl) return;
      const maxLeft = Math.max(0, track.scrollWidth - track.clientWidth);
      const safePad = Math.min(36, Math.max(0, (track.clientWidth - activeEl.offsetWidth) / 2));
      const padLeft = resolvedActiveId === firstId ? 0 : safePad;
      const padRight = resolvedActiveId === lastId ? 0 : safePad;
      const itemLeft = activeEl.offsetLeft, itemRight = itemLeft + activeEl.offsetWidth;
      const targetLeft = resolvedActiveId === lastId ? maxLeft
        : itemLeft < track.scrollLeft + padLeft ? Math.max(0, itemLeft - padLeft)
        : itemRight > track.scrollLeft + track.clientWidth - padRight ? Math.min(maxLeft, itemRight + padRight - track.clientWidth) : null;
      if (targetLeft !== null && Math.abs(targetLeft - track.scrollLeft) > 0.5) {
        if (typeof track.scrollTo === 'function') track.scrollTo({ left: targetLeft, behavior: 'auto' });
        else track.scrollLeft = targetLeft;
      }
      setFade(measureFade(track));
    });
    return () => { if (typeof window.cancelAnimationFrame === 'function') window.cancelAnimationFrame(frame); };
  }, [firstId, itemIdsKey, lastId, resolvedActiveId, routeKey]);

  const trackClassName = ['bd-jump-track', fade.left ? 'has-left-fade' : '', fade.right ? 'has-right-fade' : ''].filter(Boolean).join(' ');

  return (
    <nav ref={navRef} className="detail-chapters bd-jump" aria-label="本页章节">
      <div ref={trackRef} className={trackClassName} data-t="building-chapter-track">
        {items.map((item) => (
          <button key={item.id} type="button" className="bd-jump-btn" aria-current={resolvedActiveId === item.id ? 'location' : undefined} onClick={() => { preferredIdRef.current = item.id; if (item.kind === 'button') item.onClick(); scheduleRef.current?.(); }}>
            {item.label}
          </button>
        ))}
      </div>
      <div className="bd-jump-civ" data-t="building-chapter-civ">
        <label htmlFor="building-civ" className="bd-jump-civ-label">文明</label>
        <CivPicker key={buildingId} id="building-civ" label="选择文明" value={civ ?? ''} onChange={onChangeCiv} onClose={onCloseCiv} allowed={allowedCivs} scope={{ kind: 'building', name: buildingZh }} none="未指定文明" emptyText={emptyText} invalid={invalidCiv} compactTrigger />
      </div>
    </nav>
  );
}
