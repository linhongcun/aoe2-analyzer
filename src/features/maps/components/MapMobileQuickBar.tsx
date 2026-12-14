/** 移动端 <=900px 筛选卡离屏后的吸顶快速搜索与筛选条（抽屉打开时自动隐藏，支持 IME 组词与焦点/光标交接）。 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ChangeEvent, type CompositionEvent, type RefObject } from 'react';
import { Icon } from '../../../shared/ui/Icon';
import { measureTopbarHeight } from '../../../shared/utils/entityCatalogDom';

const useBrowserLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

export interface MapMobileQuickBarProps {
  readonly enabled: boolean;
  readonly hiddenByDrawer: boolean;
  readonly toolbarSlotRef: RefObject<HTMLDivElement>;
  readonly primarySearchRef: RefObject<HTMLInputElement>;
  readonly query: string;
  readonly activeFilterCount: number;
  readonly filterOpen: boolean;
  readonly onQueryChange: (next: string) => void;
  readonly onOpenFilter: () => void;
  readonly onStickyFilterBtnNode: (node: HTMLButtonElement | null) => void;
}

export function MapMobileQuickBar({
  enabled,
  hiddenByDrawer,
  toolbarSlotRef,
  primarySearchRef,
  query,
  activeFilterCount,
  filterOpen,
  onQueryChange,
  onOpenFilter,
  onStickyFilterBtnNode,
}: MapMobileQuickBarProps) {
  const [offscreen, setOffscreen] = useState(false);
  const [composing, setComposing] = useState(false);
  const [draft, setDraft] = useState('');
  const [topPx, setTopPx] = useState(60);

  const offscreenRef = useRef(false);
  const composingRef = useRef(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const handoffCaretRef = useRef<{ start: number | null; end: number | null } | null>(null);
  const prevVisibleRef = useRef(false);

  const visible = enabled && !hiddenByDrawer && (offscreen || composing);
  const displayValue = composing ? draft : query;

  useBrowserLayoutEffect(() => {
    if (!enabled || typeof window === 'undefined') {
      offscreenRef.current = false;
      return;
    }
    const slot = toolbarSlotRef.current;
    if (!slot) return;

    const sync = () => {
      const headerH = measureTopbarHeight();
      setTopPx(headerH);
      const rect = slot.getBoundingClientRect();
      const next = rect.height > 0 && rect.bottom <= headerH;
      if (!next && offscreenRef.current && document.activeElement === inputRef.current) {
        handoffCaretRef.current = {
          start: inputRef.current?.selectionStart ?? null,
          end: inputRef.current?.selectionEnd ?? null,
        };
      }
      if (next !== offscreenRef.current) {
        offscreenRef.current = next;
        setOffscreen(next);
      }
    };

    const frame = window.requestAnimationFrame(sync);
    window.addEventListener('scroll', sync, { passive: true });
    window.addEventListener('resize', sync, { passive: true });
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener('scroll', sync);
      window.removeEventListener('resize', sync);
    };
  }, [enabled, toolbarSlotRef]);

  useBrowserLayoutEffect(() => {
    const wasVisible = prevVisibleRef.current;
    prevVisibleRef.current = visible;
    if (!wasVisible || visible) return;
    const caret = handoffCaretRef.current;
    handoffCaretRef.current = null;
    if (!caret) return;
    const primary = primarySearchRef.current;
    if (!primary) return;
    primary.focus({ preventScroll: true });
    if (caret.start !== null && caret.end !== null) {
      try {
        primary.setSelectionRange(caret.start, caret.end);
      } catch {
        // 忽略不支持光标选择的输入类型。
      }
    }
  }, [visible, primarySearchRef]);

  const handleCompositionStart = useCallback((event: CompositionEvent<HTMLInputElement>) => {
    composingRef.current = true;
    setComposing(true);
    setDraft(event.currentTarget.value);
  }, []);

  const handleCompositionEnd = useCallback(
    (event: CompositionEvent<HTMLInputElement>) => {
      composingRef.current = false;
      setComposing(false);
      const committed = event.currentTarget.value;
      setDraft('');
      onQueryChange(committed);
    },
    [onQueryChange],
  );

  const handleChange = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      const nativeEvent = event.nativeEvent as InputEvent | undefined;
      if (composingRef.current || nativeEvent?.isComposing) {
        composingRef.current = true;
        setComposing(true);
        setDraft(event.target.value);
        return;
      }
      onQueryChange(event.target.value);
    },
    [onQueryChange],
  );

  if (!visible) return null;

  const filterLabel = activeFilterCount > 0 ? `筛选（${activeFilterCount}）` : '筛选';

  return (
    <div className="map-mobile-bar" data-map-mobile-bar="true" role="region" aria-label="快速搜索地图" style={{ top: `${topPx}px` }}>
      <div className="map-mobile-bar-search">
        <Icon name="search" className="ic map-mobile-bar-ic" />
        <input
          ref={inputRef}
          type="search"
          autoComplete="off"
          aria-label="快速搜索地图"
          placeholder="快速搜索地图"
          value={displayValue}
          onChange={handleChange}
          onCompositionStart={handleCompositionStart}
          onCompositionEnd={handleCompositionEnd}
        />
      </div>
      <button
        ref={onStickyFilterBtnNode}
        type="button"
        className={`map-mobile-filter-btn${activeFilterCount > 0 || filterOpen ? ' is-on' : ''}`}
        aria-expanded={filterOpen}
        aria-controls="map-filter-drawer"
        onClick={onOpenFilter}
      >
        <Icon name="filter" className="ic" />
        <span>{filterLabel}</span>
      </button>
    </div>
  );
}
