import { useEffect, useRef, type MouseEvent as ReactMouseEvent, type RefObject } from 'react';

type TouchStart = {
  x: number;
  y: number;
  rects: WeakMap<HTMLElement, DOMRect>;
};

const GUARDED_CONTROL_SELECTOR = '.duel-hit-point, .duel-hit-range, .duel-hit-list-item';

function snapshotRects(root: HTMLElement | null): WeakMap<HTMLElement, DOMRect> {
  const rects = new WeakMap<HTMLElement, DOMRect>();
  if (!root) return rects;
  for (const el of root.querySelectorAll<HTMLElement>(GUARDED_CONTROL_SELECTOR)) {
    rects.set(el, el.getBoundingClientRect());
  }
  return rects;
}

export function useOutsideTouchClickGuard(rootRef: RefObject<HTMLElement | null>) {
  const active = useRef<TouchStart | null>(null);
  const ended = useRef<TouchStart | null>(null);
  const clear = () => {
    active.current = null;
    ended.current = null;
  };
  const begin = (x: number, y: number) => {
    const prev = active.current;
    const reuseRects = prev && Math.abs(prev.x - x) < 0.5 && Math.abs(prev.y - y) < 0.5;
    active.current = { x, y, rects: reuseRects ? prev.rects : snapshotRects(rootRef.current) };
    ended.current = null;
  };
  const finish = () => {
    if (!active.current) return;
    ended.current = active.current;
    active.current = null;
  };
  const clearIfOutsideViewport = (x: number, y: number) => {
    if (active.current && (x < 0 || y < 0 || x > window.innerWidth || y > window.innerHeight)) clear();
  };
  const guardedControl = (target: EventTarget | null) => (target instanceof Element ? target.closest<HTMLElement>(GUARDED_CONTROL_SELECTOR) : null);
  const gestureFor = () => active.current ?? ended.current;
  const blockedControl = (event: ReactMouseEvent<HTMLElement>) => {
    if (!event.nativeEvent.isTrusted || event.detail === 0) return null;
    const target = guardedControl(event.target);
    const gesture = gestureFor();
    if (!target || !gesture) return null;
    const rect = gesture.rects.get(target) ?? target.getBoundingClientRect();
    return gesture.x < rect.left || gesture.x > rect.right || gesture.y < rect.top || gesture.y > rect.bottom ? target : null;
  };

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const onPointerDown = (event: PointerEvent) => {
      if (event.pointerType === 'touch') {
        if (!event.isPrimary) clear();
        else begin(event.clientX, event.clientY);
      } else {
        clear();
      }
    };
    const onPointerMove = (event: PointerEvent) => {
      if (event.pointerType !== 'touch') return;
      if (!event.isPrimary) clear();
      else clearIfOutsideViewport(event.clientX, event.clientY);
    };
    const onPointerUp = (event: PointerEvent) => {
      if (event.pointerType === 'touch') finish();
    };
    const onTouchStart = (event: TouchEvent) => {
      if (event.touches.length > 1) {
        clear();
        return;
      }
      const touch = event.changedTouches[0];
      if (touch) begin(touch.clientX, touch.clientY);
    };
    const onTouchMove = (event: TouchEvent) => {
      if (event.touches.length > 1) {
        clear();
        return;
      }
      const touch = event.changedTouches[0];
      if (touch) clearIfOutsideViewport(touch.clientX, touch.clientY);
    };
    const onTouchEnd = (event: TouchEvent) => {
      if (event.defaultPrevented || event.touches.length > 0) {
        clear();
        return;
      }
      finish();
    };
    const onCancel = () => clear();
    const opts: AddEventListenerOptions = { capture: true, passive: true };
    document.addEventListener('pointerdown', onPointerDown, opts);
    document.addEventListener('pointermove', onPointerMove, opts);
    document.addEventListener('pointerup', onPointerUp, opts);
    document.addEventListener('pointercancel', onCancel, opts);
    document.addEventListener('touchstart', onTouchStart, opts);
    document.addEventListener('touchmove', onTouchMove, opts);
    document.addEventListener('touchend', onTouchEnd, opts);
    document.addEventListener('touchcancel', onCancel, opts);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('pointermove', onPointerMove, true);
      document.removeEventListener('pointerup', onPointerUp, true);
      document.removeEventListener('pointercancel', onCancel, true);
      document.removeEventListener('touchstart', onTouchStart, true);
      document.removeEventListener('touchmove', onTouchMove, true);
      document.removeEventListener('touchend', onTouchEnd, true);
      document.removeEventListener('touchcancel', onCancel, true);
      clear();
    };
    // rootRef 是稳定引用，挂载期间只需绑定一次文档级捕获监听。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rootRef]);

  return {
    onMouseDownCapture: (event: ReactMouseEvent<HTMLElement>) => {
      if (blockedControl(event)) event.preventDefault();
    },
    onClickCapture: (event: ReactMouseEvent<HTMLElement>) => {
      const blocked = blockedControl(event);
      if (blocked) {
        event.preventDefault();
        event.stopPropagation();
      }
      if (!active.current && ended.current && event.nativeEvent.isTrusted && event.detail !== 0) ended.current = null;
    },
  };
}
