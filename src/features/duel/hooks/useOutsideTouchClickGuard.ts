import { useRef, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type TouchEvent as ReactTouchEvent } from 'react';

type TouchStart = {
  x: number;
  y: number;
};

const GUARDED_CONTROL_SELECTOR = '.duel-hit-point, .duel-hit-range, .duel-hit-list-item';

export function useOutsideTouchClickGuard() {
  const active = useRef<TouchStart | null>(null);
  const ended = useRef<TouchStart | null>(null);
  const clear = () => {
    active.current = null;
    ended.current = null;
  };
  const begin = (x: number, y: number) => {
    active.current = { x, y };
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
    const rect = target.getBoundingClientRect();
    return gesture.x < rect.left || gesture.x > rect.right || gesture.y < rect.top || gesture.y > rect.bottom ? target : null;
  };
  return {
    onPointerDownCapture: (event: ReactPointerEvent<HTMLElement>) => {
      if (event.pointerType === 'touch') begin(event.clientX, event.clientY);
      else clear();
    },
    onPointerMoveCapture: (event: ReactPointerEvent<HTMLElement>) => {
      if (event.pointerType !== 'touch') return;
      if (!event.isPrimary) clear();
      else clearIfOutsideViewport(event.clientX, event.clientY);
    },
    onTouchStartCapture: (event: ReactTouchEvent<HTMLElement>) => {
      if (event.touches.length > 1) {
        clear();
        return;
      }
      const touch = event.changedTouches[0];
      if (touch) begin(touch.clientX, touch.clientY);
    },
    onTouchMoveCapture: (event: ReactTouchEvent<HTMLElement>) => {
      if (event.touches.length > 1) {
        clear();
        return;
      }
      const touch = event.changedTouches[0];
      if (touch) clearIfOutsideViewport(touch.clientX, touch.clientY);
    },
    onPointerUpCapture: (event: ReactPointerEvent<HTMLElement>) => {
      if (event.pointerType === 'touch') finish();
    },
    onTouchEndCapture: (event: ReactTouchEvent<HTMLElement>) => {
      if (event.defaultPrevented || event.touches.length > 0) {
        clear();
        return;
      }
      finish();
    },
    onPointerCancelCapture: () => clear(),
    onTouchCancelCapture: () => clear(),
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
