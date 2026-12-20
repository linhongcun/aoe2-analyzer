import { afterEach, describe, expect, it, vi } from 'vitest';
import { prepareCatalogClearSearchFocus, resolveCatalogClearScrollTarget } from '../../src/shared/utils/entityCatalogDom';

interface HarnessOptions {
  readonly headerBottom?: number;
  readonly initialScrollY?: number;
  readonly inputTop?: number;
  readonly expectedRing?: number;
  readonly outlineWidth?: string;
  readonly outlineOffset?: string;
  readonly connected?: boolean;
  readonly focusSucceeds?: boolean;
  readonly sticky?: boolean;
}

function installHarness(options: HarnessOptions = {}) {
  const headerBottom = options.headerBottom ?? 60;
  const initialScrollY = options.initialScrollY ?? 200;
  let inputTop = options.inputTop ?? 80;
  const scrollCalls: { top: number; behavior?: string }[] = [];
  const focusCalls: { preventScroll?: boolean }[] = [];
  const documentState: { activeElement: unknown } = { activeElement: null };
  const parent = { parentElement: null } as { parentElement: unknown };
  const input = {
    isConnected: options.connected ?? true,
    parentElement: options.sticky ? parent : null,
    focus: (focusOptions?: { preventScroll?: boolean }) => {
      focusCalls.push(focusOptions ?? {});
      if (options.focusSucceeds ?? true) documentState.activeElement = input;
    },
    getBoundingClientRect: () => ({ top: inputTop, bottom: inputTop + 44, left: 16, right: 320, width: 304, height: 44 }),
  };
  const header = {
    getBoundingClientRect: () => ({ top: 0, bottom: headerBottom, height: headerBottom }),
  };
  const fakeDocument = {
    activeElement: null as unknown,
    documentElement: { scrollHeight: 5000 },
    querySelector: (selector: string) => (selector === 'header.topbar' ? header : null),
  };
  Object.defineProperty(fakeDocument, 'activeElement', {
    get: () => documentState.activeElement,
    set: (value) => {
      documentState.activeElement = value;
    },
  });
  const fakeWindow = {
    innerHeight: 900,
    scrollY: initialScrollY,
    getComputedStyle: (el: unknown) =>
      el === input
        ? {
            outlineWidth: options.outlineWidth ?? '3px',
            outlineOffset: options.outlineOffset ?? '2px',
            position: 'static',
          }
        : { position: options.sticky && el === parent ? 'sticky' : 'static' },
    scrollTo: (arg: { top: number; behavior?: string }) => {
      scrollCalls.push(arg);
      fakeWindow.scrollY = arg.top;
    },
  };
  vi.stubGlobal('window', fakeWindow);
  vi.stubGlobal('document', fakeDocument);
  return {
    input: input as unknown as HTMLInputElement,
    fakeWindow,
    focusCalls,
    scrollCalls,
    setInputTop: (top: number) => {
      inputTop = top;
    },
  };
}

afterEach(() => vi.unstubAllGlobals());

describe('目录全清回焦滚动目标计算', () => {
  const base = {
    headerBottom: 60,
    focusRingOutset: 5,
    initialScrollY: 200,
    currentScrollY: 200,
    sticky: false,
  };

  it('外缘刚好贴齐页眉下沿或保留 1–7 px 空隙时保持原滚位', () => {
    expect(resolveCatalogClearScrollTarget({ ...base, inputTop: 65 })).toBe(200);
    for (const gap of [1, 4, 7]) {
      expect(resolveCatalogClearScrollTarget({ ...base, inputTop: 65 + gap })).toBe(200);
    }
  });

  it('仅焦点环被挡 1 px 时向上取整最小补滚，分数坐标同样向上取整并夹到 0', () => {
    expect(resolveCatalogClearScrollTarget({ ...base, initialScrollY: 112, currentScrollY: 112, inputTop: 64 })).toBe(103);
    expect(resolveCatalogClearScrollTarget({ ...base, headerBottom: 64, inputTop: 65.2 })).toBe(188);
    expect(resolveCatalogClearScrollTarget({ ...base, initialScrollY: 5, currentScrollY: 5, inputTop: 30 })).toBe(0);
  });

  it('地图按实际 4 px 完整环判遮挡，命中遮挡后仍预留 5 px 环空间', () => {
    const mapBase = { ...base, focusRingOutset: 4 };
    expect(resolveCatalogClearScrollTarget({ ...mapBase, inputTop: 64 })).toBe(200);
    expect(resolveCatalogClearScrollTarget({ ...mapBase, inputTop: 63 })).toBe(190);
  });

  it('普通文档流按操作前滚位还原重排后的框顶，吸顶卡按实际矩形判定', () => {
    expect(resolveCatalogClearScrollTarget({ ...base, initialScrollY: 99, currentScrollY: 40, inputTop: 274 })).toBe(99);
    expect(resolveCatalogClearScrollTarget({ ...base, initialScrollY: 99, currentScrollY: 40, inputTop: 88, sticky: true })).toBe(99);
  });
});

describe('目录全清显式回焦校正', () => {
  it('焦点环过渡首帧只读到 3 px 时仍按完整 5 px 外扩校正，且一次性即时定位', () => {
    const harness = installHarness({ initialScrollY: 112, inputTop: 64, outlineWidth: '3px', outlineOffset: '0px' });
    const refocus = prepareCatalogClearSearchFocus(harness.input, { focusRingOutset: 5 });
    refocus();
    expect(harness.focusCalls).toEqual([{ preventScroll: true }]);
    expect(harness.scrollCalls).toEqual([{ top: 103, behavior: 'instant' }]);
  });

  it('未遮挡且滚位未偏离时不滚动', () => {
    const harness = installHarness({ inputTop: 80 });
    prepareCatalogClearSearchFocus(harness.input, { focusRingOutset: 5 })();
    expect(harness.scrollCalls).toEqual([]);
  });

  it('桌面空卡重排导致滚位偏离时在同一回焦内恢复操作前滚位', () => {
    const harness = installHarness({ initialScrollY: 99, inputTop: 274 });
    const refocus = prepareCatalogClearSearchFocus(harness.input, { focusRingOutset: 5 });
    harness.fakeWindow.scrollY = 40;
    refocus();
    expect(harness.scrollCalls).toEqual([{ top: 99, behavior: 'instant' }]);
  });

  it('吸顶文明卡不按文档流补偿误判遮挡，只恢复操作前滚位', () => {
    const harness = installHarness({ initialScrollY: 99, inputTop: 88, sticky: true, headerBottom: 64 });
    const refocus = prepareCatalogClearSearchFocus(harness.input, { focusRingOutset: 5 });
    harness.fakeWindow.scrollY = 40;
    refocus();
    expect(harness.scrollCalls).toEqual([{ top: 99, behavior: 'instant' }]);
  });

  it('准备时即捕获 ref 当前输入框引用', () => {
    const harness = installHarness({ inputTop: 80 });
    const ref: { current: HTMLInputElement | null } = { current: harness.input };
    const refocus = prepareCatalogClearSearchFocus(ref, { focusRingOutset: 5 });
    ref.current = null;
    refocus();
    expect(harness.focusCalls).toEqual([{ preventScroll: true }]);
    expect(harness.scrollCalls).toEqual([]);
  });

  it('引用已失效或焦点未落到主搜索框时放弃定位', () => {
    for (const options of [{ connected: false }, { focusSucceeds: false }] as const) {
      const harness = installHarness({ inputTop: 20, ...options });
      prepareCatalogClearSearchFocus(harness.input, { focusRingOutset: 5 })();
      expect(harness.focusCalls).toEqual([{ preventScroll: true }]);
      expect(harness.scrollCalls).toEqual([]);
    }
  });
});
