import { useRef, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type TouchEvent as ReactTouchEvent } from 'react';

type OutsideTouchBlock = {
  target: HTMLElement;
  x: number;
  y: number;
  pointerId?: number;
  touchId?: number;
};

export function useOutsideTouchClickGuard() {
  const blocked = useRef<OutsideTouchBlock | null>(null);
  const clear = () => {
    blocked.current = null;
  };
  const begin = (target: HTMLElement, x: number, y: number, ids: { pointerId?: number; touchId?: number }) => {
    clear();
    const rect = target.getBoundingClientRect();
    if (x < rect.left || x > rect.right || y < rect.top || y > rect.bottom) blocked.current = { target, x, y, ...ids };
  };
  const sameTouch = (target: HTMLElement, x: number, y: number) => {
    const current = blocked.current;
    return Boolean(current && current.target === target && Math.abs(current.x - x) <= 1 && Math.abs(current.y - y) <= 1);
  };
  const trustedBlockMouse = (event: ReactMouseEvent<HTMLElement>) =>
    Boolean(blocked.current && blocked.current.target === event.currentTarget && event.nativeEvent.isTrusted && event.detail !== 0);
  const trustedBlockClick = (event: ReactMouseEvent<HTMLElement>) => {
    if (!trustedBlockMouse(event)) return false;
    const current = blocked.current!;
    if (current.pointerId === undefined) return true;
    const native = event.nativeEvent as MouseEvent & { pointerType?: string };
    return native.pointerType === 'touch';
  };
  return {
    onPointerDownCapture: (event: ReactPointerEvent<HTMLElement>) => {
      if (event.pointerType !== 'touch') {
        clear();
        return;
      }
      begin(event.currentTarget, event.clientX, event.clientY, { pointerId: event.pointerId });
    },
    onTouchStartCapture: (event: ReactTouchEvent<HTMLElement>) => {
      const touch = event.changedTouches[0];
      if (!touch) return;
      if (sameTouch(event.currentTarget, touch.clientX, touch.clientY) && blocked.current) blocked.current.touchId = touch.identifier;
      else begin(event.currentTarget, touch.clientX, touch.clientY, { touchId: touch.identifier });
    },
    onPointerCancelCapture: (event: ReactPointerEvent<HTMLElement>) => {
      if (blocked.current?.pointerId === event.pointerId) clear();
    },
    onTouchCancelCapture: (event: ReactTouchEvent<HTMLElement>) => {
      const touch = event.changedTouches[0];
      if (touch && (blocked.current?.touchId === touch.identifier || sameTouch(event.currentTarget, touch.clientX, touch.clientY))) clear();
    },
    onMouseDownCapture: (event: ReactMouseEvent<HTMLElement>) => {
      if (trustedBlockMouse(event)) event.preventDefault();
    },
    onClickCapture: (event: ReactMouseEvent<HTMLElement>) => {
      if (!trustedBlockClick(event)) return;
      event.preventDefault();
      event.stopPropagation();
      clear();
    },
  };
}
