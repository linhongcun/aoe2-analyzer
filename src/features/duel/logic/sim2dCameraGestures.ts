/**
 * 战场镜头桌面与移动端手势绑定（零页面滚动劫持）。
 * - 桌面端：仅 Ctrl/⌘ + wheel 以指针为中心缩放，普通滚轮绝对不 preventDefault；放大态左键拖拽平移。
 * - 移动端：仅双指捏合缩放 + 双指平移，单指滑动绝对不 preventDefault。
 */
import { applyCameraPan, applyCameraPinch, applyCameraZoomAt, type Sim2dCameraRect } from '../../../domain/sim2d/camera';

export interface Sim2dCameraGestureOptions {
  readonly getRect: () => Sim2dCameraRect;
  readonly getOverview: () => Sim2dCameraRect;
  readonly onManualChange: (next: Sim2dCameraRect) => void;
}

interface TouchPair {
  dist: number;
  midX: number;
  midY: number;
}

function measureTouchPair(touches: TouchList): TouchPair | null {
  if (touches.length < 2) return null;
  const a = touches[0]!;
  const b = touches[1]!;
  return {
    dist: Math.max(1, Math.hypot(b.clientX - a.clientX, b.clientY - a.clientY)),
    midX: (a.clientX + b.clientX) * 0.5,
    midY: (a.clientY + b.clientY) * 0.5,
  };
}

export function attachSim2dCameraGestures(canvas: HTMLCanvasElement, options: Sim2dCameraGestureOptions): () => void {
  const { getRect, getOverview, onManualChange } = options;

  let dragging = false;
  let dragPointerId = -1;
  let lastClientX = 0;
  let lastClientY = 0;
  let lastPair: TouchPair | null = null;

  const onWheel = (ev: WheelEvent) => {
    if (!ev.ctrlKey && !ev.metaKey) return;
    ev.preventDefault();
    const bounds = canvas.getBoundingClientRect();
    if (bounds.width <= 0 || bounds.height <= 0) return;
    const normX = Math.max(0, Math.min(1, (ev.clientX - bounds.left) / bounds.width));
    const normY = Math.max(0, Math.min(1, (ev.clientY - bounds.top) / bounds.height));
    const factor = Math.max(0.5, Math.min(2.0, Math.exp(-ev.deltaY * 0.0025)));
    onManualChange(applyCameraZoomAt(getRect(), getOverview(), factor, normX, normY));
  };

  const onPointerDown = (ev: PointerEvent) => {
    if (ev.pointerType !== 'mouse' || ev.button !== 0) return;
    const rect = getRect();
    const ov = getOverview();
    if (rect.halfW >= ov.halfW - 1e-4) return;
    dragging = true;
    dragPointerId = ev.pointerId;
    lastClientX = ev.clientX;
    lastClientY = ev.clientY;
    try {
      canvas.setPointerCapture(ev.pointerId);
    } catch {
      // ignore synthetic pointer without capture support
    }
  };

  const onPointerMove = (ev: PointerEvent) => {
    if (!dragging || ev.pointerId !== dragPointerId) return;
    const bounds = canvas.getBoundingClientRect();
    if (bounds.width <= 0 || bounds.height <= 0) return;
    const dxPx = ev.clientX - lastClientX;
    const dyPx = ev.clientY - lastClientY;
    lastClientX = ev.clientX;
    lastClientY = ev.clientY;
    const rect = getRect();
    const worldDx = -(dxPx / bounds.width) * (rect.halfW * 2);
    const worldDy = -(dyPx / bounds.height) * (rect.halfH * 2);
    onManualChange(applyCameraPan(rect, getOverview(), worldDx, worldDy));
  };

  const endDrag = (ev: PointerEvent) => {
    if (dragging && ev.pointerId === dragPointerId) {
      dragging = false;
      dragPointerId = -1;
    }
  };

  const onTouchStart = (ev: TouchEvent) => {
    lastPair = measureTouchPair(ev.touches);
  };

  const onTouchMove = (ev: TouchEvent) => {
    const pair = measureTouchPair(ev.touches);
    if (!pair) {
      lastPair = null;
      return;
    }
    ev.preventDefault();
    if (!lastPair) {
      lastPair = pair;
      return;
    }
    const bounds = canvas.getBoundingClientRect();
    if (bounds.width <= 0 || bounds.height <= 0) {
      lastPair = pair;
      return;
    }
    const ov = getOverview();
    const cur = getRect();
    const prevNormX = Math.max(0, Math.min(1, (lastPair.midX - bounds.left) / bounds.width));
    const prevNormY = Math.max(0, Math.min(1, (lastPair.midY - bounds.top) / bounds.height));
    const nextNormX = Math.max(0, Math.min(1, (pair.midX - bounds.left) / bounds.width));
    const nextNormY = Math.max(0, Math.min(1, (pair.midY - bounds.top) / bounds.height));
    const zoomFactor = Math.max(0.5, Math.min(2.0, pair.dist / lastPair.dist));
    const next = applyCameraPinch(cur, ov, zoomFactor, prevNormX, prevNormY, nextNormX, nextNormY);
    lastPair = pair;
    onManualChange(next);
  };

  const onTouchEnd = (ev: TouchEvent) => {
    lastPair = measureTouchPair(ev.touches);
  };

  canvas.addEventListener('wheel', onWheel, { passive: false });
  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);
  canvas.addEventListener('touchstart', onTouchStart, { passive: true });
  canvas.addEventListener('touchmove', onTouchMove, { passive: false });
  canvas.addEventListener('touchend', onTouchEnd, { passive: true });
  canvas.addEventListener('touchcancel', onTouchEnd, { passive: true });

  return () => {
    canvas.removeEventListener('wheel', onWheel);
    canvas.removeEventListener('pointerdown', onPointerDown);
    canvas.removeEventListener('pointermove', onPointerMove);
    canvas.removeEventListener('pointerup', endDrag);
    canvas.removeEventListener('pointercancel', endDrag);
    canvas.removeEventListener('touchstart', onTouchStart);
    canvas.removeEventListener('touchmove', onTouchMove);
    canvas.removeEventListener('touchend', onTouchEnd);
    canvas.removeEventListener('touchcancel', onTouchEnd);
  };
}
