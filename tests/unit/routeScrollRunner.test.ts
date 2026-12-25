import { afterEach, describe, expect, it, vi } from 'vitest';
import { recordLandedOrDefer, startResetTopSession, startRestoreHistorySession } from '../../src/app/navigation/routeScrollRunner';
import type { ShellSessionState } from '../../src/app/navigation/routeScrollStorage';
import { hasUnitRankTechParam } from '../../src/domain/unitRankQueryParam';
import { hasLiveEntityCatalogReturnState, setEntityCatalogReturnMemoryRaw } from '../../src/shared/utils/entityCatalogReturnCheck';

class StubElement {
  tagName = 'SECTION';
  textContent = '城堡';
  children: StubElement[] = [];
  classList = { contains: () => false };
  getClientRects() {
    return [{ width: 390, height: 600 }];
  }
  querySelectorAll() {
    return [];
  }
}

function makeReadyMain(): HTMLElement {
  const main = new StubElement();
  main.children = [new StubElement()];
  return main as unknown as HTMLElement;
}

describe('routeScrollRunner 与入口轻量检测', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('startResetTopSession 在已在顶与同步回顶两种快路径均上报落地记录', () => {
    vi.useFakeTimers();
    vi.stubGlobal('HTMLElement', StubElement);
    vi.stubGlobal('getComputedStyle', () => ({ visibility: 'visible' }));
    const scrollTo = vi.fn(({ top }: { top?: number }) => {
      win.scrollY = top ?? 0;
    });
    const win = { scrollY: 0, innerHeight: 900, scrollTo };
    vi.stubGlobal('window', win);
    vi.stubGlobal('document', { documentElement: { scrollHeight: 2000 }, body: {} });
    const main = makeReadyMain();

    const recorded: boolean[] = [];
    let registered: ShellSessionState | null = null;
    startResetTopSession({
      seq: 1,
      main,
      getMain: () => main,
      isCancelled: () => false,
      isClaimed: () => false,
      isActiveSession: (s) => registered === s,
      onSessionCreated: (s) => {
        registered = s;
      },
      clearActiveSession: (s) => {
        if (registered === s) registered = null;
      },
      onCompleted: (flag) => recorded.push(Boolean(flag)),
      onUnlockCapture: () => {},
    });
    expect(recorded).toEqual([true]);

    win.scrollY = 400;
    startResetTopSession({
      seq: 2,
      main,
      getMain: () => main,
      isCancelled: () => false,
      isClaimed: () => false,
      isActiveSession: (s) => registered === s,
      onSessionCreated: (s) => {
        registered = s;
      },
      clearActiveSession: (s) => {
        if (registered === s) registered = null;
      },
      onCompleted: (flag) => recorded.push(Boolean(flag)),
      onUnlockCapture: () => {},
    });
    expect(win.scrollY).toBe(0);
    expect(recorded).toEqual([true, true]);
  });

  it('startRestoreHistorySession 先注册会话再执行同步检查，已存 0/1px 立即完成且无迟到写入', () => {
    vi.useFakeTimers();
    vi.stubGlobal('HTMLElement', StubElement);
    vi.stubGlobal('getComputedStyle', () => ({ visibility: 'visible' }));
    const scrollTo = vi.fn(({ top }: { top?: number }) => {
      win.scrollY = top ?? 0;
    });
    const win = { scrollY: 650, innerHeight: 900, scrollTo };
    vi.stubGlobal('window', win);
    vi.stubGlobal('document', { documentElement: { scrollHeight: 2400 }, body: {} });
    const main = makeReadyMain();

    for (const savedY of [0, 1]) {
      scrollTo.mockClear();
      win.scrollY = 650;
      let active: ShellSessionState | null = null;
      let completed = 0;
      let unlocked = 0;
      let registerBeforeFinish = false;
      startRestoreHistorySession(savedY, {
        seq: 3,
        main,
        getMain: () => main,
        isCancelled: () => false,
        isClaimed: () => false,
        isActiveSession: (s) => active === s,
        onSessionCreated: (s) => {
          active = s;
          registerBeforeFinish = true;
        },
        clearActiveSession: (s) => {
          if (active === s) active = null;
        },
        onCompleted: () => {
          completed += 1;
        },
        onUnlockCapture: () => {
          unlocked += 1;
        },
      });
      expect(registerBeforeFinish).toBe(true);
      expect(completed).toBe(1);
      expect(unlocked).toBe(1);
      expect(active).toBeNull();
      expect(win.scrollY).toBe(savedY);
      expect(scrollTo).toHaveBeenCalledTimes(1);
      vi.advanceTimersByTime(4000);
      expect(scrollTo).toHaveBeenCalledTimes(1);
    }
  });

  it('轻量查询与目录返回检测 helper 与完整契约保持一致', () => {
    expect(hasUnitRankTechParam('?rankTech=211')).toBe(true);
    expect(hasUnitRankTechParam('?rank%54ech=211')).toBe(true);
    expect(hasUnitRankTechParam('?tab=history')).toBe(false);
    expect(hasUnitRankTechParam('')).toBe(false);

    setEntityCatalogReturnMemoryRaw(
      JSON.stringify([
        { version: 1, id: 'o-live', catalog: 'units', consumed: false },
        { version: 1, id: 'o-done', catalog: 'units', consumed: true },
      ]),
    );
    expect(hasLiveEntityCatalogReturnState({ entityCatalogReturn: { originId: 'o-live', catalog: 'units' } }, '/units')).toBe(true);
    expect(hasLiveEntityCatalogReturnState({ entityCatalogReturn: { originId: 'o-done', catalog: 'units' } }, '/units')).toBe(false);
    expect(hasLiveEntityCatalogReturnState({ entityCatalogReturn: { originId: 'o-live', catalog: 'techs' } }, '/units')).toBe(false);
    expect(hasLiveEntityCatalogReturnState({ entityCatalogReturn: { originId: 'o-live', catalog: 'units' } }, '/maps', '?map=arena')).toBe(false);
  });

  it('startResetTopSession 1500ms 超时仍在加载时不执行迟到 scrollTo，且 recordLandedOrDefer 仅在就绪后补记一次', () => {
    vi.useFakeTimers();
    vi.stubGlobal('HTMLElement', StubElement);
    vi.stubGlobal('getComputedStyle', () => ({ visibility: 'visible' }));
    const scrollTo = vi.fn(({ top }: { top?: number }) => {
      win.scrollY = top ?? 0;
    });
    const win = { scrollY: 0, innerHeight: 900, scrollTo };
    vi.stubGlobal('window', win);
    vi.stubGlobal('document', { documentElement: { scrollHeight: 2000 }, body: {} });
    const loadingMain = new StubElement() as unknown as HTMLElement;
    const readyMain = makeReadyMain();
    let currentMain: HTMLElement = loadingMain;
    let active: ShellSessionState | null = null;
    const completed: boolean[] = [];

    startResetTopSession({
      seq: 7,
      main: loadingMain,
      getMain: () => currentMain,
      isCancelled: () => false,
      isClaimed: () => false,
      isActiveSession: (s) => active === s,
      onSessionCreated: (s) => {
        active = s;
      },
      clearActiveSession: (s) => {
        if (active === s) active = null;
      },
      onCompleted: (flag) => completed.push(Boolean(flag)),
      onUnlockCapture: () => {},
    });

    vi.advanceTimersByTime(1500);
    expect(completed).toEqual([true]);
    expect(scrollTo).not.toHaveBeenCalled();

    let recorded = 0;
    let registeredCleanup: (() => void) | null = null;
    const origObserver = globalThis.MutationObserver;
    const observerRef: { cb: (() => void) | null } = { cb: null };
    class StubObserver {
      constructor(cb: () => void) {
        observerRef.cb = cb;
      }
      observe() {}
      disconnect() {
        observerRef.cb = null;
      }
    }
    vi.stubGlobal('MutationObserver', StubObserver);
    vi.stubGlobal('requestAnimationFrame', (cb: () => void) => setTimeout(cb, 0) as unknown as number);
    vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id));

    recordLandedOrDefer({
      getMain: () => currentMain,
      isValid: () => true,
      recordOnceIfMissing: () => {
        recorded += 1;
      },
      registerCleanup: (fn) => {
        registeredCleanup = fn;
      },
      clearCleanup: () => {
        registeredCleanup = null;
      },
    });
    expect(recorded).toBe(0);
    expect(registeredCleanup).not.toBeNull();

    currentMain = readyMain;
    observerRef.cb?.();
    vi.advanceTimersByTime(16);
    expect(recorded).toBe(1);
    expect(registeredCleanup).toBeNull();
    expect(scrollTo).not.toHaveBeenCalled();

    // 若 10s 未就绪则自动清理
    currentMain = loadingMain;
    let staleRecorded = 0;
    recordLandedOrDefer({
      getMain: () => currentMain,
      isValid: () => true,
      recordOnceIfMissing: () => {
        staleRecorded += 1;
      },
      registerCleanup: (fn) => {
        registeredCleanup = fn;
      },
      clearCleanup: () => {
        registeredCleanup = null;
      },
    });
    vi.advanceTimersByTime(10_000);
    currentMain = readyMain;
    observerRef.cb?.();
    vi.advanceTimersByTime(16);
    expect(staleRecorded).toBe(0);

    // 早期取消程序滚动后，只要仍属当前条目且尚无记录，正文就绪仍触发一次只读采样且零 scrollTo
    currentMain = loadingMain;
    let cancelledEarly = false;
    let earlyCancelSampled = 0;
    const earlyRecords: Array<{ entryId: string; scrollY: number }> = [];
    recordLandedOrDefer({
      getMain: () => currentMain,
      isValid: () => !cancelledEarly || true,
      recordOnceIfMissing: () => {
        if (!earlyRecords.some((r) => r.entryId === 'e-castle')) {
          earlyRecords.push({ entryId: 'e-castle', scrollY: win.scrollY });
          earlyCancelSampled += 1;
        }
      },
      registerCleanup: (fn) => {
        registeredCleanup = fn;
      },
      clearCleanup: () => {
        registeredCleanup = null;
      },
    });
    cancelledEarly = true;
    win.scrollY = 0;
    currentMain = readyMain;
    observerRef.cb?.();
    vi.advanceTimersByTime(16);
    expect(earlyCancelSampled).toBe(1);
    expect(earlyRecords).toEqual([{ entryId: 'e-castle', scrollY: 0 }]);
    expect(scrollTo).not.toHaveBeenCalled();
    if (origObserver) vi.stubGlobal('MutationObserver', origObserver);
  });
});
