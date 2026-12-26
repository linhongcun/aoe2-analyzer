/**
 * 科技树节点与建筑头图片按需挂载、解码确认及视口窗管理（issue 2617）。
 *
 * 使用 ref 在赋予 src 之前设置 fetchpriority / decoding，避免 React 18 对 camelCase
 * fetchPriority 的开发期告警，并确保 Chromium 按真实优先级调度首屏请求。
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { Icon } from '../../../shared/ui/Icon';
import type { LBuilding } from '../logic/layout';
import {
  hasJumpArrived,
  isDirectTechTreeEntry,
  mergeActivatedBids,
  selectActivatedCols,
  STICKY_AGE_BAND_PX,
  type JumpTargetState,
} from '../logic/viewportWindow';

export type MediaPriority = 'high' | 'low';
export type MediaStatus = 'pending' | 'ready' | 'error';

const USER_TAKEOVER_EVENTS = ['wheel', 'touchstart', 'pointerdown'] as const;
const JUMP_SAFETY_MS = 1200;

function useDecodedImage(src: string | null, priority: MediaPriority): {
  imgRef: RefObject<HTMLImageElement>;
  status: MediaStatus;
} {
  const imgRef = useRef<HTMLImageElement>(null);
  const [state, setState] = useState<{ src: string | null; status: MediaStatus }>({ src: null, status: 'pending' });
  const status: MediaStatus = state.src === src ? state.status : 'pending';

  useLayoutEffect(() => {
    const el = imgRef.current;
    if (!el || !src) return;

    let cancelled = false;
    const mark = (next: MediaStatus) => {
      if (cancelled || el.getAttribute('src') !== src || !el.isConnected) return;
      setState((prev) => (prev.src === src && prev.status === next ? prev : { src, status: next }));
    };

    const verifyAndDecode = () => {
      if (cancelled || el.getAttribute('src') !== src || !el.isConnected) return;
      if (!el.complete || el.naturalWidth <= 0) {
        mark('error');
        return;
      }
      if (typeof el.decode === 'function') {
        el.decode().then(
          () => mark('ready'),
          () => mark('error'),
        );
      } else {
        mark('ready');
      }
    };

    const handleLoad = () => verifyAndDecode();
    const handleError = () => mark('error');

    el.addEventListener('load', handleLoad);
    el.addEventListener('error', handleError);

    el.setAttribute('fetchpriority', priority);
    el.decoding = 'async';
    if (el.getAttribute('src') !== src) {
      el.setAttribute('src', src);
    }
    if (el.complete) {
      verifyAndDecode();
    }

    return () => {
      cancelled = true;
      el.removeEventListener('load', handleLoad);
      el.removeEventListener('error', handleError);
    };
  }, [src, priority]);

  // 仅当优先级提升（low -> high）且图已存在时同步 DOM 属性。
  useLayoutEffect(() => {
    const el = imgRef.current;
    if (!el || !src) return;
    el.setAttribute('fetchpriority', priority);
  }, [src, priority]);

  return { imgRef, status };
}

export function TreeBuildingMedia({
  src,
  priority,
  onStatusChange,
}: {
  src: string | null;
  priority: MediaPriority;
  onStatusChange: (status: MediaStatus) => void;
}) {
  const { imgRef, status } = useDecodedImage(src, priority);
  useEffect(() => {
    onStatusChange(status);
  }, [onStatusChange, status]);

  return (
    <span className="tbld-media" aria-hidden="true">
      <Icon name="building-2" className="tbld-ph" />
      {src ? (
        <img ref={imgRef} className="tbld-img" alt="" width={40} height={40} decoding="async" draggable={false} />
      ) : null}
    </span>
  );
}

export function TreeCellMedia({
  src,
  priority,
  lines,
  unavailable,
  onStatusChange,
}: {
  src: string | null;
  priority: MediaPriority;
  lines: readonly string[];
  unavailable: boolean;
  onStatusChange: (status: MediaStatus) => void;
}) {
  const { imgRef, status } = useDecodedImage(src, priority);
  useEffect(() => {
    onStatusChange(status);
  }, [onStatusChange, status]);

  return (
    <>
      {src ? (
        <img ref={imgRef} className="tcell-img" alt="" width={40} height={40} decoding="async" draggable={false} aria-hidden="true" />
      ) : null}
      <span className="tcell-fallback" aria-hidden="true">
        <span className="tcell-short">
          {lines.map((line, idx) => (
            <span key={idx}>{line}</span>
          ))}
        </span>
        {unavailable ? (
          <>
            {' '}
            <span className="tcell-na-band">不可用</span>
          </>
        ) : null}
      </span>
    </>
  );
}

export interface ViewBounds {
  readonly left: number;
  readonly right: number;
}

export function useTreeMedia({
  buildings,
  cellCountByBid,
  frameRef,
  scrollerRef,
  search,
  hash,
}: {
  buildings: readonly LBuilding[];
  cellCountByBid: ReadonlyMap<number, number>;
  frameRef: RefObject<HTMLDivElement | null>;
  scrollerRef: RefObject<HTMLDivElement | null>;
  search: string;
  hash: string;
}) {
  const directEntry = isDirectTechTreeEntry(search, hash);
  const [activated, setActivated] = useState(directEntry);
  const [ageActivated, setAgeActivated] = useState(false);
  const [activeBids, setActiveBids] = useState<ReadonlySet<number>>(() => new Set());
  const [priorityByBid, setPriorityByBid] = useState<ReadonlyMap<number, MediaPriority>>(() => new Map());
  const [viewBounds, setViewBounds] = useState<ViewBounds | null>(null);

  const activatedRef = useRef(activated);
  const activeBidsRef = useRef(activeBids);
  const lastScrollLeftRef = useRef(0);
  const lastObservedWidthRef = useRef<number | null>(null);
  const jumpRef = useRef<JumpTargetState | null>(null);
  const jumpGenRef = useRef(0);
  const tierRafRef = useRef<number | null>(null);
  const boundsRafRef = useRef<number | null>(null);
  const jumpTimerRef = useRef<number | null>(null);
  const initialWindowDoneRef = useRef(false);

  useEffect(() => {
    activatedRef.current = activated;
  }, [activated]);
  useEffect(() => {
    activeBidsRef.current = activeBids;
  }, [activeBids]);

  const clearTierRaf = useCallback(() => {
    if (tierRafRef.current !== null) {
      cancelAnimationFrame(tierRafRef.current);
      tierRafRef.current = null;
    }
  }, []);
  const clearBoundsRaf = useCallback(() => {
    if (boundsRafRef.current !== null) {
      cancelAnimationFrame(boundsRafRef.current);
      boundsRafRef.current = null;
    }
  }, []);
  const clearJumpTimer = useCallback(() => {
    if (jumpTimerRef.current !== null) {
      window.clearTimeout(jumpTimerRef.current);
      jumpTimerRef.current = null;
    }
  }, []);

  const syncViewBounds = useCallback(() => {
    const scroller = scrollerRef.current;
    if (!scroller || scroller.clientWidth <= 0) return;
    const left = scroller.scrollLeft + STICKY_AGE_BAND_PX;
    const right = scroller.scrollLeft + scroller.clientWidth;
    setViewBounds((prev) => (prev && Math.abs(prev.left - left) < 1 && Math.abs(prev.right - right) < 1 ? prev : { left, right }));
  }, [scrollerRef]);

  const applyPriorityBatch = useCallback((highBids: readonly number[], lowBids: readonly number[]) => {
    if (highBids.length === 0 && lowBids.length === 0) return;
    setPriorityByBid((prev) => {
      let next: Map<number, MediaPriority> | null = null;
      for (const bid of highBids) {
        if (prev.get(bid) !== 'high') {
          if (!next) next = new Map(prev);
          next.set(bid, 'high');
        }
      }
      for (const bid of lowBids) {
        if (!prev.has(bid)) {
          if (!next) next = new Map(prev);
          next.set(bid, 'low');
        }
      }
      return next ?? prev;
    });
  }, []);

  const activateBidsNow = useCallback(
    (highBids: readonly number[], lowBids: readonly number[]) => {
      const combined = [...highBids, ...lowBids];
      if (combined.length === 0) return;
      setActiveBids((prev) => {
        const merged = mergeActivatedBids(prev, combined);
        activeBidsRef.current = merged;
        return merged;
      });
      applyPriorityBatch(highBids, lowBids);
    },
    [applyPriorityBatch],
  );

  const activateInitialWindow = useCallback(() => {
    const scroller = scrollerRef.current;
    if (!scroller || initialWindowDoneRef.current) return;
    initialWindowDoneRef.current = true;
    const clientWidth = scroller.clientWidth > 0 ? scroller.clientWidth : window.innerWidth;
    const scrollLeft = scroller.scrollLeft;
    lastScrollLeftRef.current = scrollLeft;
    syncViewBounds();
    const sel = selectActivatedCols({
      buildings,
      cellCountByBid,
      scrollLeft,
      clientWidth,
      alreadyActive: activeBidsRef.current,
      mode: 'initial',
      direction: 1,
    });
    // 第一梯队同步挂载首列（如兵营头 + 11 格），确保 HTTP/1.1 并发槽先服务首列。
    activateBidsNow(sel.primary, []);
    clearTierRaf();
    tierRafRef.current = requestAnimationFrame(() => {
      tierRafRef.current = null;
      setAgeActivated(true);
      activateBidsNow(sel.secondary, sel.buffer);
    });
  }, [activateBidsNow, buildings, cellCountByBid, clearTierRaf, scrollerRef, syncViewBounds]);

  const activateForScroll = useCallback(() => {
    const scroller = scrollerRef.current;
    if (!scroller || !activatedRef.current) return;
    const currentLeft = scroller.scrollLeft;
    const activeJump = jumpRef.current;
    if (activeJump) {
      if (hasJumpArrived(currentLeft, activeJump)) {
        jumpRef.current = null;
        clearJumpTimer();
      } else {
        // 平滑跳列途中不沿路激活中间列。
        return;
      }
    }
    const delta = currentLeft - lastScrollLeftRef.current;
    lastScrollLeftRef.current = currentLeft;
    const direction: -1 | 0 | 1 = delta > 0 ? 1 : delta < 0 ? -1 : 0;
    const sel = selectActivatedCols({
      buildings,
      cellCountByBid,
      scrollLeft: currentLeft,
      clientWidth: scroller.clientWidth,
      alreadyActive: activeBidsRef.current,
      mode: 'scroll',
      direction,
    });
    activateBidsNow([...sel.primary, ...sel.secondary], sel.buffer);
  }, [activateBidsNow, buildings, cellCountByBid, clearJumpTimer, scrollerRef]);

  const activate = useCallback(() => {
    if (!activatedRef.current) {
      activatedRef.current = true;
      setActivated(true);
    }
  }, []);

  // 直达链接（?tab=techtree / #techtree）变化时立刻激活，不等地址规范化。
  useLayoutEffect(() => {
    if (directEntry) activate();
  }, [activate, directEntry]);

  // 垂直可见门控：概览顶屏保持 0 树图，滚近上下 160px 或进入视野时一次性激活。
  useEffect(() => {
    if (activated) return;
    const frame = frameRef.current;
    if (!frame || typeof IntersectionObserver === 'undefined') {
      activate();
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          observer.disconnect();
          activate();
        }
      },
      { rootMargin: '160px 0px' },
    );
    observer.observe(frame);
    return () => observer.disconnect();
  }, [activate, activated, frameRef]);

  // 同步视口边界以隔离渐隐（始终运行，未激活时也确保完全入屏的短名不被渐隐冲淡）。
  useLayoutEffect(() => {
    syncViewBounds();
  }, [syncViewBounds]);

  // 激活后在 layout 阶段立即挂载首列。
  useLayoutEffect(() => {
    if (!activated) return;
    activateInitialWindow();
  }, [activated, activateInitialWindow]);

  // 监听滚动、尺寸变化与用户接管中断跳列。
  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;

    const scheduleBounds = () => {
      if (boundsRafRef.current !== null) return;
      boundsRafRef.current = requestAnimationFrame(() => {
        boundsRafRef.current = null;
        syncViewBounds();
      });
    };

    const onScroll = () => {
      scheduleBounds();
      activateForScroll();
    };
    const cancelJump = () => {
      if (!jumpRef.current) return;
      jumpRef.current = null;
      clearJumpTimer();
      activateForScroll();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') cancelJump();
    };

    scroller.addEventListener('scroll', onScroll, { passive: true });
    for (const evt of USER_TAKEOVER_EVENTS) scroller.addEventListener(evt, cancelJump, { passive: true });
    scroller.addEventListener('keydown', onKeyDown);

    const observer = new ResizeObserver(() => {
      const width = scroller.clientWidth;
      const left = scroller.scrollLeft;
      const prevWidth = lastObservedWidthRef.current;
      lastObservedWidthRef.current = width;
      syncViewBounds();
      // 首次尺寸通知或同宽同位移通知沿用首开预算，仅在真实滚动或宽度变化时补窗。
      if (prevWidth === null) return;
      if (Math.abs(width - prevWidth) < 1 && Math.abs(left - lastScrollLeftRef.current) < 1) return;
      if (activatedRef.current && !jumpRef.current) activateForScroll();
    });
    observer.observe(scroller);

    return () => {
      scroller.removeEventListener('scroll', onScroll);
      for (const evt of USER_TAKEOVER_EVENTS) scroller.removeEventListener(evt, cancelJump);
      scroller.removeEventListener('keydown', onKeyDown);
      observer.disconnect();
      clearBoundsRaf();
    };
  }, [activateForScroll, clearBoundsRaf, clearJumpTimer, scrollerRef, syncViewBounds]);

  useEffect(
    () => () => {
      jumpGenRef.current += 1;
      clearTierRaf();
      clearBoundsRaf();
      clearJumpTimer();
    },
    [clearBoundsRaf, clearJumpTimer, clearTierRaf],
  );

  const prepareJump = useCallback(
    (bid: number, destScrollLeft: number, isInstant: boolean) => {
      const scroller = scrollerRef.current;
      if (!scroller) return;
      if (!activatedRef.current) {
        activatedRef.current = true;
        setActivated(true);
      }
      initialWindowDoneRef.current = true;
      setAgeActivated(true);

      const token = ++jumpGenRef.current;
      clearTierRaf();
      clearJumpTimer();

      const sel = selectActivatedCols({
        buildings,
        cellCountByBid,
        scrollLeft: destScrollLeft,
        clientWidth: scroller.clientWidth,
        alreadyActive: activeBidsRef.current,
        mode: 'jump',
        primaryBid: bid,
      });

      // 目标列先挂（high），终点其余可见列与紧邻缓冲在下一帧按新增预算限量补充。
      activateBidsNow(sel.primary, []);
      tierRafRef.current = requestAnimationFrame(() => {
        tierRafRef.current = null;
        if (jumpGenRef.current !== token) return;
        activateBidsNow(sel.secondary, sel.buffer);
      });

      if (isInstant || Math.abs(scroller.scrollLeft - destScrollLeft) <= 2) {
        jumpRef.current = null;
        lastScrollLeftRef.current = destScrollLeft;
        return;
      }

      jumpRef.current = { bid, destScrollLeft, token };
      jumpTimerRef.current = window.setTimeout(() => {
        jumpTimerRef.current = null;
        if (jumpRef.current?.token !== token) return;
        jumpRef.current = null;
        syncViewBounds();
      }, JUMP_SAFETY_MS);
    },
    [activateBidsNow, buildings, cellCountByBid, clearJumpTimer, clearTierRaf, scrollerRef, syncViewBounds],
  );

  const isCellFullyVisible = useCallback(
    (x: number, width = 44): boolean => {
      if (!viewBounds) return false;
      return x >= viewBounds.left && x + width <= viewBounds.right;
    },
    [viewBounds],
  );

  return {
    ageActivated,
    activeBids,
    priorityFor: (bid: number): MediaPriority => priorityByBid.get(bid) ?? 'low',
    activate,
    prepareJump,
    isCellFullyVisible,
  };
}
