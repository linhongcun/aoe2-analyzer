/**
 * 桌面弹层 @floating-ui/dom 动态引擎（Issue 2721）：
 * 仅由 useFixedPopover 在视口 >= 900px 打开弹层时按需 import()，
 * 避免增大 civ-picker 与 #/sandbox 等路由初始静态闭包；移动端永不加载。
 * 上下方向与首帧共用 resolveFixedPopoverSide，禁止仅因面板内容高矮变化自动翻侧。
 */
import { autoUpdate, computePosition, offset, shift, size, type Middleware } from '@floating-ui/dom';
import { resolveFixedPopoverSide, type FixedPopoverOptions, type PopoverLayout } from './useFixedPopover';

const HEADER_SAFE_TOP = 64;
const EDGE_GAP = 16;
const TRIGGER_GAP = 6;
const DESKTOP_MIN_W = 240;
const DESKTOP_MAX_W = 448;
const DESKTOP_MAX_H = 440;
const MIN_COMFORTABLE_H = 240;
const VIEWPORT_PADDING = {
  top: HEADER_SAFE_TOP,
  right: EDGE_GAP,
  bottom: EDGE_GAP,
  left: EDGE_GAP,
} as const;

interface FloatingPopoverMetrics {
  vw: number;
  vh: number;
  refTop: number;
  refWidth: number;
  availAbove: number;
  availableHeight: number;
}

function widthFor(refWidth: number, vw: number, options?: FixedPopoverOptions): number {
  const minWidth = options?.minWidth ?? DESKTOP_MIN_W;
  const maxWidth = options?.maxWidth ?? DESKTOP_MAX_W;
  const availW = Math.max(160, vw - EDGE_GAP * 2);
  return options?.matchTriggerWidth
    ? Math.min(availW, Math.max(minWidth, Math.min(maxWidth, refWidth)))
    : Math.min(maxWidth, Math.max(minWidth, availW));
}

function metricsSizeMiddleware(): Middleware {
  return {
    name: 'size',
    async fn(state) {
      let availableHeight = state.rects.floating.height;
      await size({
        padding: VIEWPORT_PADDING,
        apply(args) {
          // 不直接写 floating.style，避免覆盖 EntityOptionPicker 等调用方的模态/侧开样式
          availableHeight = args.availableHeight;
        },
      }).fn(state);
      const vh = window.innerHeight;
      const vw = window.innerWidth;
      const refTop = state.rects.reference.y;
      const data: FloatingPopoverMetrics = {
        vw,
        vh,
        refTop,
        refWidth: state.rects.reference.width,
        availAbove: Math.max(0, refTop - HEADER_SAFE_TOP - TRIGGER_GAP),
        availableHeight,
      };
      return { data };
    },
  };
}

function toPopoverLayout(
  x: number,
  y: number,
  placement: string,
  metrics: FloatingPopoverMetrics,
  options?: FixedPopoverOptions,
): PopoverLayout {
  const maxHeightLimit = options?.maxHeight ?? DESKTOP_MAX_H;
  const minComfort = options?.minComfortableHeight ?? MIN_COMFORTABLE_H;
  const width = widthFor(metrics.refWidth, metrics.vw, options);
  const left = Math.max(EDGE_GAP, Math.min(Math.round(x), metrics.vw - EDGE_GAP - width));
  if (placement.startsWith('top') && metrics.availAbove >= minComfort) {
    const bottom = Math.max(EDGE_GAP, Math.round(metrics.vh - metrics.refTop + TRIGGER_GAP));
    const maxHeight = Math.min(maxHeightLimit, Math.max(0, Math.min(metrics.vh - bottom - HEADER_SAFE_TOP, Math.floor(metrics.availableHeight))));
    return {
      mobile: false,
      offscreen: false,
      placement: 'top',
      style: { position: 'fixed', left, bottom, top: 'auto', width, maxHeight },
    };
  }
  const top = Math.max(HEADER_SAFE_TOP, Math.round(y));
  const availBelow = Math.max(0, metrics.vh - top - EDGE_GAP);
  if (availBelow >= minComfort) {
    return {
      mobile: false,
      offscreen: false,
      placement: 'bottom',
      style: { position: 'fixed', left, top, bottom: 'auto', width, maxHeight: Math.min(maxHeightLimit, availBelow) },
    };
  }
  const safeTop = Math.min(HEADER_SAFE_TOP, Math.max(0, metrics.vh - EDGE_GAP));
  return {
    mobile: false,
    offscreen: false,
    placement: 'bottom',
    style: { position: 'fixed', left, top: safeTop, bottom: 'auto', width, maxHeight: Math.min(maxHeightLimit, Math.max(0, metrics.vh - safeTop - EDGE_GAP)) },
  };
}

export function attachFloatingPopover(
  trigger: HTMLElement,
  panel: HTMLElement,
  options: FixedPopoverOptions | undefined,
  callbacks: {
    isActive: () => boolean;
    onMobile: () => void;
    onOffscreen: () => void;
    onLayout: (layout: PopoverLayout) => void;
  },
): () => void {
  const middleware: Middleware[] = [
    offset(TRIGGER_GAP),
    shift({ padding: EDGE_GAP }),
    metricsSizeMiddleware(),
  ];
  let gen = 0;
  const stop = autoUpdate(trigger, panel, () => {
    if (!callbacks.isActive()) return;
    if (window.innerWidth < 900) {
      callbacks.onMobile();
      return;
    }
    const rect = trigger.getBoundingClientRect();
    if (rect.top > window.innerHeight || rect.bottom < 0) {
      callbacks.onOffscreen();
      return;
    }
    const side = resolveFixedPopoverSide(rect, window.innerHeight, options);
    const myGen = ++gen;
    void computePosition(trigger, panel, {
      strategy: 'fixed',
      placement: side === 'top' ? 'top-start' : 'bottom-start',
      middleware,
    }).then((res) => {
      if (!callbacks.isActive() || myGen !== gen || window.innerWidth < 900) return;
      const metrics = res.middlewareData.size as FloatingPopoverMetrics | undefined;
      if (metrics) callbacks.onLayout(toPopoverLayout(res.x, res.y, res.placement, metrics, options));
    });
  });
  return () => {
    gen += 1;
    stop();
  };
}
