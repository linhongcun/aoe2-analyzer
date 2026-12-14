import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FocusEvent as ReactFocusEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import type { TreeEntityKind, TreePreviewModel, TreePreviewTriggerKind } from '../../../domain/treePreview';
import { computeTreePreviewLayout, isAnchorVisible, type TreePreviewLayout } from '../logic/previewLayout';
import {
  initialTreePreviewMachine,
  transitionTreePreview,
  treePreviewVisibleSession,
  type TreePreviewInput,
  type TreePreviewMachineEvent,
} from '../logic/previewMachine';

export const TREE_PREVIEW_CARD_ID = 'tree-node-preview';
const ESTIMATED_CARD_SIZE = { width: 320, height: 240 };
const TOUCH_DRAG_CANCEL_PX = 10;
const TOUCH_SCROLL_CANCEL_PX = 2;
const POINTER_FOCUS_SUPPRESS_MS = 700;

type PointerInput = 'mouse' | 'touch';

export interface TreePreviewTriggerMeta {
  key: string;
  triggerKind: TreePreviewTriggerKind;
  entityKind: TreeEntityKind;
  id: number;
  model: TreePreviewModel;
}

interface RuntimeTrigger extends TreePreviewTriggerMeta {
  anchor: HTMLAnchorElement;
}

interface TouchGesture {
  key: string;
  pointerId: number;
  startX: number;
  startY: number;
  scroller: HTMLElement | null;
  scrollLeft: number;
  moved: boolean;
  cancelled: boolean;
}

export interface TreePreviewActiveSession {
  key: string;
  triggerKind: TreePreviewTriggerKind;
  entityKind: TreeEntityKind;
  id: number;
  input: TreePreviewInput;
  model: TreePreviewModel;
  layout: TreePreviewLayout | null;
}

function pointerInput(pointerType: string): PointerInput {
  if (pointerType === 'touch') return 'touch';
  if (pointerType === 'pen' && coarsePointerDefault()) return 'touch';
  return 'mouse';
}

function coarsePointerDefault(): boolean {
  try {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
    return window.matchMedia('(hover: none)').matches || window.matchMedia('(pointer: coarse)').matches;
  } catch {
    return false;
  }
}

function sameLayout(a: TreePreviewLayout | null, b: TreePreviewLayout): boolean {
  return !!a && a.visible === b.visible && a.placement === b.placement && a.x === b.x && a.y === b.y && a.width === b.width && a.maxHeight === b.maxHeight;
}

function safeTopOffset(): number {
  if (typeof document === 'undefined') return 8;
  let bottom = 0;
  for (const selector of ['header.topbar', 'nav.civ-chapters']) {
    const rect = document.querySelector(selector)?.getBoundingClientRect();
    if (rect && Number.isFinite(rect.bottom)) bottom = Math.max(bottom, rect.bottom);
  }
  return Math.max(8, bottom);
}

/** 单实例科技树预览 hook。无 document 的 node/react-test-renderer 环境中只提供安全 no-op 绑定，不注册 DOM listener。 */
export function useTreeNodePreview({ contextKey }: { contextKey: string }) {
  const [machine, setMachine] = useState(initialTreePreviewMachine);
  const machineRef = useRef(machine);
  const runtimes = useRef(new Map<string, RuntimeTrigger>());
  const openTimer = useRef<{ key: string; id: number } | null>(null);
  const closeTimer = useRef<{ key: string; id: number } | null>(null);
  const frame = useRef<number | null>(null);
  const gesture = useRef<TouchGesture | null>(null);
  const lastPhysicalInput = useRef<{ input: PointerInput | 'keyboard'; time: number } | null>(null);
  const [lastPointerInput, setLastPointerInput] = useState<PointerInput | null>(null);
  const [coarseDefault, setCoarseDefault] = useState(coarsePointerDefault);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const cardSize = useRef(ESTIMATED_CARD_SIZE);
  const suppressedFocus = useRef<{ key: string; until: number } | null>(null);
  const [layout, setLayout] = useState<TreePreviewLayout | null>(null);
  const applyEventRef = useRef<((event: TreePreviewMachineEvent) => void) | null>(null);
  const [activeRuntime, setActiveRuntime] = useState<Omit<RuntimeTrigger, 'anchor'> | null>(null);

  const clearOpenTimer = useCallback(() => {
    const timer = openTimer.current;
    if (timer && typeof window !== 'undefined') window.clearTimeout(timer.id);
    openTimer.current = null;
  }, []);
  const clearCloseTimer = useCallback(() => {
    const timer = closeTimer.current;
    if (timer && typeof window !== 'undefined') window.clearTimeout(timer.id);
    closeTimer.current = null;
  }, []);

  const applyEvent = useCallback(
    (event: TreePreviewMachineEvent) => {
      const next = transitionTreePreview(machineRef.current, event);
      if (next.state !== machineRef.current) {
        machineRef.current = next.state;
        setMachine(next.state);
      }
      for (const effect of next.effects) {
        if (effect.type === 'schedule-open') {
          clearOpenTimer();
          if (typeof window === 'undefined') continue;
          const id = window.setTimeout(() => applyEventRef.current?.({ type: 'open-elapsed', key: effect.key }), effect.delay);
          openTimer.current = { key: effect.key, id };
        } else if (effect.type === 'cancel-open') {
          if (openTimer.current?.key === effect.key) clearOpenTimer();
        } else if (effect.type === 'schedule-close') {
          clearCloseTimer();
          if (typeof window === 'undefined') continue;
          const id = window.setTimeout(() => applyEventRef.current?.({ type: 'close-elapsed', key: effect.key }), 350);
          closeTimer.current = { key: effect.key, id };
        } else if (effect.type === 'cancel-close') {
          if (closeTimer.current?.key === effect.key) clearCloseTimer();
        } else if (effect.type === 'escape-close') {
          if (effect.input === 'touch' && typeof document !== 'undefined' && cardRef.current?.contains(document.activeElement)) {
            runtimes.current.get(effect.key)?.anchor.focus({ preventScroll: true });
          }
        } else if (effect.type === 'closed') {
          const current = treePreviewVisibleSession(machineRef.current);
          if (!current || current.key !== effect.key) runtimes.current.delete(effect.key);
        }
      }
      const visible = treePreviewVisibleSession(machineRef.current);
      const runtime = visible ? runtimes.current.get(visible.key) : undefined;
      setActiveRuntime(
        visible && runtime
          ? { key: runtime.key, triggerKind: runtime.triggerKind, entityKind: runtime.entityKind, id: runtime.id, model: runtime.model }
          : null,
      );
    },
    [clearCloseTimer, clearOpenTimer],
  );

  useEffect(() => {
    applyEventRef.current = applyEvent;
  }, [applyEvent]);

  const rememberRuntime = useCallback((meta: TreePreviewTriggerMeta, anchor: HTMLAnchorElement) => {
    runtimes.current.set(meta.key, { ...meta, anchor });
  }, []);

  const syncLayout = useCallback(() => {
    const session = treePreviewVisibleSession(machineRef.current);
    if (!session) {
      setLayout(null);
      return;
    }
    const runtime = runtimes.current.get(session.key);
    if (!runtime || !runtime.anchor.isConnected) {
      applyEvent({ type: 'close', reason: 'reset' });
      return;
    }
    if (typeof window === 'undefined' || typeof window.innerWidth !== 'number' || typeof window.innerHeight !== 'number') return;
    const trigger = runtime.anchor.getBoundingClientRect();
    const scrollerElement = runtime.anchor.closest('.tscroll');
    const scroller = scrollerElement instanceof HTMLElement ? scrollerElement.getBoundingClientRect() : null;
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    if (!isAnchorVisible(trigger, viewport, scroller)) {
      applyEvent({ type: 'close', reason: 'offscreen' });
      return;
    }
    if (session.input === 'touch') {
      setLayout(null);
      return;
    }
    const next = computeTreePreviewLayout({
      trigger,
      scroller,
      viewport,
      card: cardSize.current,
      safeTop: safeTopOffset(),
    });
    if (!next.visible) {
      applyEvent({ type: 'close', reason: 'offscreen' });
      return;
    }
    setLayout((current) => (sameLayout(current, next) ? current : next));
  }, [applyEvent]);

  const scheduleLayoutSync = useCallback(() => {
    if (!treePreviewVisibleSession(machineRef.current)) return;
    if (typeof window === 'undefined' || typeof window.requestAnimationFrame !== 'function') {
      syncLayout();
      return;
    }
    if (frame.current !== null) return;
    frame.current = window.requestAnimationFrame(() => {
      frame.current = null;
      syncLayout();
    });
  }, [syncLayout]);

  useLayoutEffect(() => {
    syncLayout();
  }, [machine, syncLayout]);

  useEffect(() => {
    applyEvent({ type: 'close', reason: 'reset' });
  }, [contextKey, applyEvent]);

  useEffect(() => {
    const session = treePreviewVisibleSession(machine);
    if (!session) return;
    const runtime = runtimes.current.get(session.key);
    if (!runtime || !runtime.anchor.isConnected) applyEvent({ type: 'close', reason: 'reset' });
  });

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const queries = [window.matchMedia('(hover: none)'), window.matchMedia('(pointer: coarse)')];
    const sync = () => setCoarseDefault(queries.some((query) => query.matches));
    sync();
    for (const query of queries) {
      if (typeof query.addEventListener === 'function') query.addEventListener('change', sync);
      else if (typeof query.addListener === 'function') query.addListener(sync);
    }
    return () => {
      for (const query of queries) {
        if (typeof query.removeEventListener === 'function') query.removeEventListener('change', sync);
        else if (typeof query.removeListener === 'function') query.removeListener(sync);
      }
    };
  }, []);

  useEffect(() => {
    if (typeof document === 'undefined' || typeof window === 'undefined') return;
    const pointerDown = (event: PointerEvent) => {
      suppressedFocus.current = null;
      const input = pointerInput(event.pointerType);
      lastPhysicalInput.current = { input, time: event.timeStamp };
      setLastPointerInput((current) => (current === input ? current : input));
    };
    const pointerMove = (event: PointerEvent) => {
      if (suppressedFocus.current && pointerInput(event.pointerType) === 'mouse') {
        suppressedFocus.current = null;
      }
      const current = gesture.current;
      if (!current || current.pointerId !== event.pointerId) return;
      if (Math.hypot(event.clientX - current.startX, event.clientY - current.startY) > TOUCH_DRAG_CANCEL_PX) current.moved = true;
    };
    const pointerCancel = (event: PointerEvent) => {
      const current = gesture.current;
      if (current && current.pointerId === event.pointerId) current.cancelled = true;
    };
    const keyDown = (event: KeyboardEvent) => {
      suppressedFocus.current = null;
      lastPhysicalInput.current = { input: 'keyboard', time: event.timeStamp };
      if (event.key !== 'Escape' || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      if (machineRef.current.name === 'closed') return;
      event.preventDefault();
      applyEvent({ type: 'escape' });
    };
    document.addEventListener('pointerdown', pointerDown, true);
    document.addEventListener('pointermove', pointerMove, true);
    document.addEventListener('pointercancel', pointerCancel, true);
    document.addEventListener('keydown', keyDown, true);
    return () => {
      document.removeEventListener('pointerdown', pointerDown, true);
      document.removeEventListener('pointermove', pointerMove, true);
      document.removeEventListener('pointercancel', pointerCancel, true);
      document.removeEventListener('keydown', keyDown, true);
    };
  }, [applyEvent]);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    const scroll = (event: Event) => {
      const target = event.target;
      if (typeof Node !== 'undefined' && target instanceof Node && cardRef.current?.contains(target)) return;
      scheduleLayoutSync();
    };
    const resize = () => scheduleLayoutSync();
    window.addEventListener('scroll', scroll, true);
    window.addEventListener('resize', resize);
    return () => {
      window.removeEventListener('scroll', scroll, true);
      window.removeEventListener('resize', resize);
    };
  }, [scheduleLayoutSync]);

  useEffect(
    () => () => {
      clearOpenTimer();
      clearCloseTimer();
      if (frame.current !== null && typeof window !== 'undefined' && typeof window.cancelAnimationFrame === 'function')
        window.cancelAnimationFrame(frame.current);
    },
    [clearCloseTimer, clearOpenTimer],
  );

  const bindTrigger = useCallback(
    (meta: TreePreviewTriggerMeta) => {
      const visible = treePreviewVisibleSession(machine);
      return {
        'data-preview-key': meta.key,
        'aria-describedby': visible?.key === meta.key ? TREE_PREVIEW_CARD_ID : undefined,
        onPointerEnter: (event: ReactPointerEvent<HTMLAnchorElement>) => {
          if (pointerInput(event.pointerType) !== 'mouse') return;
          const suppressed = suppressedFocus.current;
          if (suppressed && suppressed.key === meta.key && performance.now() <= suppressed.until) return;
          rememberRuntime(meta, event.currentTarget);
          applyEvent({ type: 'hover-enter', key: meta.key, triggerKind: meta.triggerKind });
        },
        onPointerLeave: (event: ReactPointerEvent<HTMLAnchorElement>) => {
          if (pointerInput(event.pointerType) !== 'mouse') return;
          applyEvent({ type: 'hover-leave', key: meta.key });
        },
        onPointerDown: (event: ReactPointerEvent<HTMLAnchorElement>) => {
          const input = pointerInput(event.pointerType);
          rememberRuntime(meta, event.currentTarget);
          if (input !== 'touch') {
            gesture.current = null;
            return;
          }
          const scroller = event.currentTarget.closest('.tscroll');
          gesture.current = {
            key: meta.key,
            pointerId: event.pointerId,
            startX: event.clientX,
            startY: event.clientY,
            scroller: scroller instanceof HTMLElement ? scroller : null,
            scrollLeft: scroller instanceof HTMLElement ? scroller.scrollLeft : 0,
            moved: false,
            cancelled: false,
          };
        },
        onPointerCancel: (event: ReactPointerEvent<HTMLAnchorElement>) => {
          if (gesture.current?.pointerId === event.pointerId) gesture.current.cancelled = true;
        },
        onFocus: (event: ReactFocusEvent<HTMLAnchorElement>) => {
          rememberRuntime(meta, event.currentTarget);
          const suppressed = suppressedFocus.current;
          if (suppressed && suppressed.key === meta.key && performance.now() <= suppressed.until) {
            suppressedFocus.current = null;
            return;
          }
          const physical = lastPhysicalInput.current;
          if (
            physical &&
            physical.input !== 'keyboard' &&
            Number.isFinite(event.timeStamp) &&
            Number.isFinite(physical.time) &&
            event.timeStamp - physical.time >= 0 &&
            event.timeStamp - physical.time < POINTER_FOCUS_SUPPRESS_MS
          ) {
            return;
          }
          applyEvent({ type: 'focus', key: meta.key, triggerKind: meta.triggerKind });
        },
        onBlur: (event: ReactFocusEvent<HTMLAnchorElement>) => {
          const next = event.relatedTarget;
          if (typeof Node !== 'undefined' && next instanceof Node && cardRef.current?.contains(next)) return;
          applyEvent({ type: 'blur', key: meta.key });
        },
      };
    },
    [applyEvent, machine, rememberRuntime],
  );

  const consumeClick = useCallback(
    (key: string, event: ReactMouseEvent<HTMLAnchorElement>): boolean => {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.detail === 0) return false;
      const current = gesture.current;
      if (!current || current.key !== key) return false;
      const scrolled = current.scroller ? Math.abs(current.scroller.scrollLeft - current.scrollLeft) > TOUCH_SCROLL_CANCEL_PX : false;
      if (current.cancelled || current.moved || scrolled) return true;
      const runtime = runtimes.current.get(key);
      if (!runtime) return false;
      applyEvent({ type: 'touch', key, triggerKind: runtime.triggerKind });
      return true;
    },
    [applyEvent],
  );

  const close = useCallback(() => {
    const session = treePreviewVisibleSession(machineRef.current);
    if (session?.input === 'touch' && typeof document !== 'undefined' && cardRef.current?.contains(document.activeElement)) {
      runtimes.current.get(session.key)?.anchor.focus({ preventScroll: true });
    }
    applyEvent({ type: 'close', reason: 'explicit' });
  }, [applyEvent]);

  const onMeasure = useCallback(
    (width: number, height: number) => {
      const next = { width, height };
      if (Math.abs(cardSize.current.width - width) < 1 && Math.abs(cardSize.current.height - height) < 1) return;
      cardSize.current = next;
      syncLayout();
    },
    [syncLayout],
  );

  const session = treePreviewVisibleSession(machine);
  const active: TreePreviewActiveSession | null =
    session && activeRuntime && activeRuntime.key === session.key
      ? {
          key: session.key,
          triggerKind: session.triggerKind,
          entityKind: activeRuntime.entityKind,
          id: activeRuntime.id,
          input: session.input,
          model: activeRuntime.model,
          layout,
        }
      : null;

  const suppressNextFocus = useCallback(
    (key: string) => {
      suppressedFocus.current = { key, until: (typeof performance !== 'undefined' ? performance.now() : Date.now()) + 2500 };
      applyEvent({ type: 'close', reason: 'reset' });
    },
    [applyEvent],
  );

  return {
    active,
    bindTrigger,
    consumeClick,
    close,
    suppressNextFocus,
    cardRef,
    onMeasure,
    onCardPointerEnter: () => applyEvent({ type: 'card-enter' }),
    onCardPointerLeave: () => applyEvent({ type: 'card-leave' }),
    touchPreferred: lastPointerInput ? lastPointerInput === 'touch' : coarseDefault,
  };
}
