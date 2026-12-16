import { createElement } from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { calcDockJumpNeeded, calcDockSafeBottom } from '../../src/shared/ui/calcDockGeometry';
import { useCalcDockVisibility } from '../../src/shared/ui/useCalcDockVisibility';

vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);

const rect = (top: number, bottom: number) => ({ top, bottom });

describe('calcDockGeometry 吸底安全线', () => {
  it('恰好 8 px 留白收起，亚像素不足 8 px 仍保留跳转', () => {
    const base = { titleRect: rect(600, 700), viewportHeight: 844, fixedBarTop: 783 };
    expect(calcDockSafeBottom(844, 783)).toBe(775);
    expect(calcDockJumpNeeded({ ...base, criticalRect: rect(710, 775) })).toBe(false);
    expect(calcDockJumpNeeded({ ...base, criticalRect: rect(710, 775.01) })).toBe(true);
    expect(calcDockJumpNeeded({ ...base, criticalRect: rect(710, 774.99) })).toBe(false);
  });

  it('标题或关键读数任一底边越过安全线即保留，均压线才收起', () => {
    const input = { titleRect: rect(740, 776), criticalRect: rect(730, 760), viewportHeight: 844, fixedBarTop: 783 };
    expect(calcDockJumpNeeded(input)).toBe(true);
    expect(calcDockJumpNeeded({ ...input, titleRect: rect(740, 775) })).toBe(false);
    expect(calcDockJumpNeeded({ ...input, titleRect: rect(740, 774.99) })).toBe(false);
    expect(calcDockJumpNeeded({ ...input, titleRect: rect(740, 774), criticalRect: rect(730, 775.01) })).toBe(true);
  });

  it('已向下滚过标题时页脚不误复现，临界 -8 px 按已滚过处理', () => {
    const input = { criticalRect: rect(780, 900), viewportHeight: 844, fixedBarTop: 783 };
    expect(calcDockJumpNeeded({ ...input, titleRect: rect(-8, 16) })).toBe(false);
    expect(calcDockJumpNeeded({ ...input, titleRect: rect(-8.01, 16) })).toBe(false);
    expect(calcDockJumpNeeded({ ...input, titleRect: rect(-7.99, 16) })).toBe(true);
  });

  it('无有效固定栏时使用视口底减 8 px', () => {
    const base = { titleRect: rect(700, 800), viewportHeight: 844, fixedBarTop: null };
    expect(calcDockSafeBottom(844, null)).toBe(836);
    expect(calcDockJumpNeeded({ ...base, criticalRect: rect(800, 836) })).toBe(false);
    expect(calcDockJumpNeeded({ ...base, criticalRect: rect(800, 836.01) })).toBe(true);
  });

  it('目标缺失不跳转；关键读数尚未挂载时不提前判为可读', () => {
    expect(calcDockJumpNeeded({ titleRect: null, criticalRect: null, viewportHeight: 844, fixedBarTop: 783 })).toBe(false);
    expect(calcDockJumpNeeded({ titleRect: rect(600, 700), criticalRect: null, criticalPending: true, viewportHeight: 844, fixedBarTop: 783 })).toBe(true);
  });
});

class FakeElement {
  isConnected = true;
  child: FakeElement | null;
  private current: { top: number; bottom: number };

  constructor(top: number, bottom: number, child: FakeElement | null = null) {
    this.current = { top, bottom };
    this.child = child;
  }

  setRect(top: number, bottom: number) {
    this.current = { top, bottom };
  }

  getBoundingClientRect() {
    return { ...this.current, height: this.current.bottom - this.current.top, width: 100 };
  }

  querySelector() {
    return this.child;
  }
}

class FakeMutationObserver {
  static instances: FakeMutationObserver[] = [];
  readonly callback: MutationCallback;
  observed: unknown[] = [];
  disconnectCount = 0;

  constructor(callback: MutationCallback) {
    this.callback = callback;
    FakeMutationObserver.instances.push(this);
  }

  observe(target: unknown) {
    this.observed.push(target);
  }

  disconnect() {
    this.disconnectCount++;
  }

  trigger() {
    this.callback([], this as unknown as MutationObserver);
  }
}

class FakeResizeObserver {
  static instances: FakeResizeObserver[] = [];
  readonly callback: ResizeObserverCallback;
  observed: unknown[] = [];
  disconnectCount = 0;
  unobserved: unknown[] = [];

  constructor(callback: ResizeObserverCallback) {
    this.callback = callback;
    FakeResizeObserver.instances.push(this);
  }

  observe(target: unknown) {
    this.observed.push(target);
  }

  unobserve(target: unknown) {
    this.unobserved.push(target);
  }

  disconnect() {
    this.disconnectCount++;
  }

  trigger() {
    this.callback([], this as unknown as ResizeObserver);
  }
}

function installFakeViewport() {
  const listeners = new Map<string, Set<() => void>>();
  const rafQueue = new Map<number, FrameRequestCallback>();
  let nextRaf = 1;
  const windowListeners = {
    addEventListener(type: string, listener: () => void) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(listener);
    },
    removeEventListener(type: string, listener: () => void) {
      listeners.get(type)?.delete(listener);
    },
  };
  vi.stubGlobal('window', { innerHeight: 844, ...windowListeners });
  vi.stubGlobal('document', { body: { isConnected: true } });
  vi.stubGlobal('MutationObserver', FakeMutationObserver);
  vi.stubGlobal('ResizeObserver', FakeResizeObserver);
  vi.stubGlobal('getComputedStyle', () => ({ position: 'fixed' }));
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    const id = nextRaf++;
    rafQueue.set(id, callback);
    return id;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => {
    rafQueue.delete(id);
  });
  return {
    emit(type: string) {
      for (const listener of listeners.get(type) ?? []) listener();
    },
    listenerCount(type: string) {
      return listeners.get(type)?.size ?? 0;
    },
    flushRaf() {
      const callbacks = [...rafQueue.values()];
      rafQueue.clear();
      for (const callback of callbacks) callback(0);
    },
    reset() {
      FakeMutationObserver.instances = [];
      FakeResizeObserver.instances = [];
      listeners.clear();
      rafQueue.clear();
    },
  };
}

let viewport: ReturnType<typeof installFakeViewport>;

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  viewport = installFakeViewport();
});

afterEach(() => {
  viewport.reset();
  vi.unstubAllGlobals();
});

type HookProps = {
  targetEl: HTMLElement | null;
  bottomBar: HTMLElement | null;
  criticalSelector?: string;
  scopeEl?: HTMLElement | null;
};

async function mountVisibility(props: HookProps) {
  let latest: boolean | null = null;
  const Probe = (next: HookProps) => {
    latest = useCalcDockVisibility(next);
    return null;
  };
  let renderer!: ReactTestRenderer;
  await act(async () => {
    renderer = create(createElement(Probe, props));
  });
  return {
    latest: () => latest,
    async update(next: HookProps) {
      await act(async () => {
        renderer.update(createElement(Probe, next));
      });
    },
    async flush() {
      await act(async () => {
        viewport.flushRaf();
      });
    },
    async unmount() {
      await act(async () => {
        renderer.unmount();
      });
    },
  };
}

describe('useCalcDockVisibility 观察生命周期', () => {
  it('滚动事件按帧合并重测，目标替换时清理旧观察并重建', async () => {
    const critical = new FakeElement(700, 800);
    const firstTarget = new FakeElement(600, 700, critical) as unknown as HTMLElement;
    const scope = new FakeElement(500, 900, critical) as unknown as HTMLElement;
    const bar = new FakeElement(783, 844) as unknown as HTMLElement;
    const view = await mountVisibility({ targetEl: firstTarget, bottomBar: bar, criticalSelector: '.critical', scopeEl: scope });
    expect(view.latest()).toBe(true);
    expect(FakeMutationObserver.instances).toHaveLength(1);
    expect(FakeResizeObserver.instances).toHaveLength(1);

    (critical as unknown as { setRect: (top: number, bottom: number) => void }).setRect(690, 775);
    viewport.emit('scroll');
    viewport.emit('scroll');
    await view.flush();
    expect(view.latest()).toBe(false);

    const replacementCritical = new FakeElement(700, 800);
    const replacementTarget = new FakeElement(600, 700, replacementCritical) as unknown as HTMLElement;
    const replacementScope = new FakeElement(500, 900, replacementCritical) as unknown as HTMLElement;
    await view.update({ targetEl: replacementTarget, bottomBar: bar, criticalSelector: '.critical', scopeEl: replacementScope });
    expect(view.latest()).toBe(true);
    expect(FakeMutationObserver.instances).toHaveLength(2);
    expect(FakeResizeObserver.instances).toHaveLength(2);
    expect(FakeMutationObserver.instances[0]!.disconnectCount).toBe(1);
    expect(FakeResizeObserver.instances[0]!.disconnectCount).toBe(1);

    await view.unmount();
    expect(FakeMutationObserver.instances[1]!.disconnectCount).toBe(1);
    expect(FakeResizeObserver.instances[1]!.disconnectCount).toBe(1);
    expect(viewport.listenerCount('scroll')).toBe(0);
    expect(viewport.listenerCount('resize')).toBe(0);
  });
});
