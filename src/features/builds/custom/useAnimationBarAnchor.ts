/**
 * 沙盘动画卡底栏自身操作时的视口锚定。
 * 只补偿底栏控件引起的上方内容高度变化，绝不响应经济曲线或页面其他区域的交互。
 */
import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';

const ANCHOR_EPS_PX = 0.5;
const AUTO_SCROLL_SUPPRESS_MS = 350;

export function useAnimationBarAnchor(currentTenth: number, selectedStepIndex: number | null) {
  const barRef = useRef<HTMLDivElement | null>(null);
  const anchorTopRef = useRef<number | null>(null);
  const draggingRef = useRef(false);
  const playbackHoldingRef = useRef(false);
  const captureExpireRafRef = useRef<number | null>(null);
  const suppressUserScrollUntilRef = useRef(0);

  const cancelCaptureExpiry = useCallback(() => {
    if (captureExpireRafRef.current !== null) {
      cancelAnimationFrame(captureExpireRafRef.current);
      captureExpireRafRef.current = null;
    }
  }, []);

  const releaseAnchor = useCallback(() => {
    cancelCaptureExpiry();
    anchorTopRef.current = null;
    draggingRef.current = false;
    playbackHoldingRef.current = false;
  }, [cancelCaptureExpiry]);

  const readVisibleTop = useCallback(() => {
    const el = barRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    if (rect.bottom < 0 || rect.top > window.innerHeight) return null;
    return rect.top;
  }, []);

  const scheduleSingleCaptureExpiry = useCallback(() => {
    cancelCaptureExpiry();
    captureExpireRafRef.current = requestAnimationFrame(() => {
      captureExpireRafRef.current = null;
      if (!draggingRef.current && !playbackHoldingRef.current) anchorTopRef.current = null;
    });
  }, [cancelCaptureExpiry]);

  const captureAnchor = useCallback(() => {
    if (draggingRef.current) return;
    anchorTopRef.current = readVisibleTop();
    scheduleSingleCaptureExpiry();
  }, [readVisibleTop, scheduleSingleCaptureExpiry]);

  const beginDragAnchor = useCallback(() => {
    cancelCaptureExpiry();
    draggingRef.current = true;
    anchorTopRef.current = readVisibleTop();
  }, [cancelCaptureExpiry, readVisibleTop]);

  const endDragAnchor = useCallback(() => {
    draggingRef.current = false;
    if (!playbackHoldingRef.current && anchorTopRef.current !== null) scheduleSingleCaptureExpiry();
  }, [scheduleSingleCaptureExpiry]);

  const beginPlaybackAnchor = useCallback(() => {
    cancelCaptureExpiry();
    playbackHoldingRef.current = true;
    anchorTopRef.current ??= readVisibleTop();
  }, [cancelCaptureExpiry, readVisibleTop]);

  const endPlaybackAnchor = useCallback(() => {
    playbackHoldingRef.current = false;
    if (!draggingRef.current && anchorTopRef.current !== null) scheduleSingleCaptureExpiry();
  }, [scheduleSingleCaptureExpiry]);

  useLayoutEffect(() => {
    const baseTop = anchorTopRef.current;
    if (baseTop === null) return;
    const nextTop = readVisibleTop();
    if (nextTop === null) {
      releaseAnchor();
      return;
    }
    const delta = nextTop - baseTop;
    if (Math.abs(delta) >= ANCHOR_EPS_PX) {
      suppressUserScrollUntilRef.current = performance.now() + AUTO_SCROLL_SUPPRESS_MS;
      window.scrollBy({ top: delta, left: 0, behavior: 'auto' });
    }
  }, [currentTenth, selectedStepIndex, readVisibleTop, releaseAnchor]);

  useEffect(() => {
    const releaseForUserScroll = () => {
      if (performance.now() < suppressUserScrollUntilRef.current) return;
      releaseAnchor();
    };
    const releaseForDirectGesture = () => releaseAnchor();
    const releaseForOutsideTouch = (e: TouchEvent) => {
      if (barRef.current && e.target instanceof Node && barRef.current.contains(e.target)) return;
      releaseAnchor();
    };
    window.addEventListener('scroll', releaseForUserScroll, { passive: true });
    window.addEventListener('wheel', releaseForDirectGesture, { passive: true });
    window.addEventListener('touchmove', releaseForOutsideTouch, { passive: true });
    window.addEventListener('resize', releaseForDirectGesture);
    return () => {
      window.removeEventListener('scroll', releaseForUserScroll);
      window.removeEventListener('wheel', releaseForDirectGesture);
      window.removeEventListener('touchmove', releaseForOutsideTouch);
      window.removeEventListener('resize', releaseForDirectGesture);
    };
  }, [releaseAnchor]);

  useEffect(() => () => cancelCaptureExpiry(), [cancelCaptureExpiry]);

  return { barRef, captureAnchor, beginDragAnchor, endDragAnchor, beginPlaybackAnchor, endPlaybackAnchor, releaseAnchor };
}
