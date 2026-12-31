// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createElement, Fragment, useState } from 'react';
import { MemoryRouter, useNavigate } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CORE } from '../../src/data/core';
import { setNomadTrialPublicEnabledForTest } from '../../src/domain/sandboxMapCapability';
import {
  DEFAULT_INITIAL_SETUP_CONFIG,
  resolveOpeningState,
  type InitialSetupConfig,
} from '../../src/domain/sandboxStartConfig';
import { cloneCustomBuildDraft, DEFAULT_CUSTOM_BUILD_DRAFT, type CustomBuildDraft } from '../../src/features/builds/custom/customBuildCodec';
import * as plannerAdapter from '../../src/features/builds/custom/plannerAdapter';
import { SandboxStartEditor } from '../../src/features/builds/custom/SandboxStartEditor';
import { SandboxStartSwitchModal } from '../../src/features/builds/custom/SandboxStartSwitchModal';
import { useCustomBuildPlanner } from '../../src/features/builds/custom/useCustomBuildPlanner';
import * as mapModelsLoader from '../../src/data/mapModelsLoader';
import { getMapPhysicalModel } from '../../src/data/mapModels';
import {
  requiredForDraft,
  resolveInitialSandboxMapModelIdFromSearch,
  resolveRequiredSandboxMapModelId,
} from '../../src/features/builds/custom/sandboxMapModelRequirement';
import { useSandboxStartFlow } from '../../src/features/builds/custom/useSandboxStartFlow';
import { trees } from './helpers';

type FlowApi = ReturnType<typeof useSandboxStartFlow>;

afterEach(() => {
  cleanup();
});

function makeDraft(overrides: Partial<CustomBuildDraft> = {}): CustomBuildDraft {
  return {
    ...cloneCustomBuildDraft(DEFAULT_CUSTOM_BUILD_DRAFT),
    civ: 'Franks',
    ...overrides,
  };
}

function renderHarness(initialDraft: CustomBuildDraft) {
  let latestFlow!: FlowApi;
  let latestDraft!: CustomBuildDraft;
  let setExternalDraft!: (next: CustomBuildDraft) => void;
  let bumpExternalSync!: () => void;

  function Harness() {
    const [draft, setDraft] = useState<CustomBuildDraft>(initialDraft);
    const [externalSyncSeq, setExternalSyncSeq] = useState(0);
    latestDraft = draft;
    setExternalDraft = setDraft;
    bumpExternalSync = () => setExternalSyncSeq((v) => v + 1);

    const opening = resolveOpeningState({
      config: draft.opening,
      civ: draft.civ,
      effectiveMapId: draft.mapId,
      core: CORE,
    });
    const flow = useSandboxStartFlow({
      draft,
      opening,
      updateDraft: (fn) => setDraft((prev) => fn(prev)),
      clearOpeningDecodeError: () => {},
      externalSyncSeq,
    });
    latestFlow = flow;
    return createElement(
      MemoryRouter,
      { initialEntries: ['/sandbox'] },
      createElement(
        Fragment,
        null,
        createElement(SandboxStartEditor, {
          draft,
          opening,
          openingDecodeError: null,
          core: CORE,
          flow,
        }),
        createElement(SandboxStartSwitchModal, {
          pending: flow.pendingSwitch,
          onConfirm: flow.confirmSwitch,
          onCancel: flow.cancelSwitch,
        }),
      ),
    );
  }

  const view = render(createElement(Harness));

  const inputValue = (field: 'food' | 'wood' | 'gold' | 'stone' | 'villagers' | 'scouts') =>
    (screen.getByTestId(`cbo-start-input-${field}`) as HTMLInputElement).value;
  const fieldOverridden = (field: 'food' | 'wood' | 'gold' | 'stone' | 'villagers' | 'scouts') =>
    screen.getByTestId(`cbo-start-field-${field}`).getAttribute('data-overridden') ?? '';
  const hasTestId = (testId: string) => screen.queryByTestId(testId) !== null;

  return {
    get flow() {
      return latestFlow;
    },
    get draft() {
      return latestDraft;
    },
    setExternalDraft: (next: CustomBuildDraft, syncExternal = false) => {
      act(() => {
        setExternalDraft(next);
        if (syncExternal) bumpExternalSync();
      });
    },
    inputValue,
    fieldOverridden,
    hasTestId,
    unmount: () => view.unmount(),
  };
}

describe('useSandboxStartFlow & SandboxStartEditor 交互与回归守卫', () => {
  it('合法提交后清理 rawDraft：键入改回基线值再切文明时，输入框准确同步新文明基线', () => {
    const h = renderHarness(makeDraft({ civ: 'Franks' }));
    try {
      expect(h.inputValue('food')).toBe('200');
      expect(h.inputValue('villagers')).toBe('3');

      // 食物 200 -> 300 -> 空中间态 -> 200（回到法兰克基线）
      act(() => h.flow.handleNumericChange('food', '300'));
      expect(h.flow.rawDraft.food).toBeUndefined();
      expect(h.draft.opening.overrides.food).toBe(300);
      expect(h.inputValue('food')).toBe('300');
      expect(h.fieldOverridden('food')).toBe('true');

      act(() => h.flow.handleNumericChange('food', ''));
      expect(h.flow.rawDraft.food).toBe('');
      expect(h.flow.fieldErrors.food).toBeTruthy();
      expect(h.inputValue('food')).toBe('');

      act(() => h.flow.handleNumericChange('food', '200'));
      expect(h.flow.rawDraft.food).toBeUndefined();
      expect(h.flow.fieldErrors.food).toBeUndefined();
      expect(h.draft.opening.overrides.food).toBeUndefined();
      expect(h.inputValue('food')).toBe('200');
      expect(h.fieldOverridden('food')).toBe('false');

      // 村民 3 -> 5 -> 3（回到法兰克基线）
      act(() => h.flow.handleNumericChange('villagers', '5'));
      expect(h.inputValue('villagers')).toBe('5');
      expect(h.fieldOverridden('villagers')).toBe('true');
      act(() => h.flow.handleNumericChange('villagers', '3'));
      expect(h.flow.rawDraft.villagers).toBeUndefined();
      expect(h.draft.opening.overrides.villagers).toBeUndefined();
      expect(h.fieldOverridden('villagers')).toBe('false');

      // 切文明至中国（0 食 / 6 民）、玛雅（150 食 / 4 民）、格鲁吉亚（200 食 / 3 民）
      h.setExternalDraft({ ...h.draft, civ: 'Chinese' });
      expect(h.inputValue('food')).toBe('0');
      expect(h.inputValue('villagers')).toBe('6');
      expect(h.fieldOverridden('food')).toBe('false');
      expect(h.fieldOverridden('villagers')).toBe('false');

      h.setExternalDraft({ ...h.draft, civ: 'Mayans' });
      expect(h.inputValue('food')).toBe('150');
      expect(h.inputValue('villagers')).toBe('4');

      h.setExternalDraft({ ...h.draft, civ: 'Georgians' });
      expect(h.inputValue('food')).toBe('200');
      expect(h.inputValue('villagers')).toBe('3');
    } finally {
      h.unmount();
    }
  });

  it('保留 IME 组字与非法草稿，并在外部 URL 同步信号触发时清空残留草稿、报错与确认弹窗', () => {
    const h = renderHarness(makeDraft({ civ: 'Franks' }));
    try {
      // IME 组字中保留草稿且不提前报错
      act(() => h.flow.handleCompositionStart('wood'));
      act(() => h.flow.handleNumericChange('wood', '二'));
      expect(h.flow.rawDraft.wood).toBe('二');
      expect(h.flow.fieldErrors.wood).toBeUndefined();
      expect(h.inputValue('wood')).toBe('二');

      // 组字结束仍为非法文本 -> 保留草稿并标错
      act(() => h.flow.handleCompositionEnd('wood', '二'));
      expect(h.flow.rawDraft.wood).toBe('二');
      expect(h.flow.fieldErrors.wood).toBeTruthy();
      expect(h.flow.hasDraftErrors).toBe(true);

      // 打开游牧切换确认弹窗后，模拟浏览器后退/前进触发外部 URL 同步
      act(() => h.flow.handleSelectPreset('nomad', null));
      expect(h.flow.pendingSwitch).not.toBeNull();
      expect(screen.getByRole('dialog')).toBeTruthy();

      const targetDraft = makeDraft({
        civ: 'Franks',
        opening: { version: 1, preset: 'medium', overrides: {} },
      });
      h.setExternalDraft(targetDraft, true);

      expect(h.flow.rawDraft).toEqual({});
      expect(h.flow.fieldErrors).toEqual({});
      expect(h.flow.hasDraftErrors).toBe(false);
      expect(h.flow.pendingSwitch).toBeNull();
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(h.inputValue('wood')).toBe('500');
      expect(h.fieldOverridden('wood')).toBe('false');
    } finally {
      h.unmount();
    }
  });

  it('无城镇中心（游牧或通用无城）时不显示超人口自动补房提醒，有城镇中心超人口时正常显示', () => {
    const nomadOpening: InitialSetupConfig = { version: 1, preset: 'nomad', overrides: {} };
    const hNomadOpen = renderHarness(makeDraft({ civ: 'Franks', mapId: 'nomad', opening: nomadOpening }));
    try {
      expect(hNomadOpen.hasTestId('cbo-nomad-restricted')).toBe(false);
      expect(hNomadOpen.hasTestId('cbo-overpop-hint')).toBe(false);
    } finally {
      hNomadOpen.unmount();
    }

    setNomadTrialPublicEnabledForTest(false);
    try {
      const hNomadGated = renderHarness(makeDraft({ civ: 'Franks', mapId: 'nomad', opening: nomadOpening }));
      try {
        expect(hNomadGated.hasTestId('cbo-nomad-restricted')).toBe(true);
        expect(hNomadGated.hasTestId('cbo-overpop-hint')).toBe(false);
      } finally {
        hNomadGated.unmount();
      }
    } finally {
      setNomadTrialPublicEnabledForTest(null);
    }

    const zeroTcOpening: InitialSetupConfig = {
      version: 1,
      preset: 'zero',
      overrides: { townCenterCount: 0 },
    };
    const hZeroTc = renderHarness(makeDraft({ civ: 'Generic', opening: zeroTcOpening }));
    try {
      expect(hZeroTc.hasTestId('cbo-zero-tc-hint')).toBe(true);
      expect(hZeroTc.hasTestId('cbo-overpop-hint')).toBe(false);
    } finally {
      hZeroTc.unmount();
    }

    const overPopOpening: InitialSetupConfig = {
      ...DEFAULT_INITIAL_SETUP_CONFIG,
      overrides: { villagers: 10, scouts: 3 },
    };
    const hOverPop = renderHarness(makeDraft({ civ: 'Franks', opening: overPopOpening }));
    try {
      expect(hOverPop.hasTestId('cbo-overpop-hint')).toBe(true);
    } finally {
      hOverPop.unmount();
    }
  });

  it('确认弹窗：初焦关闭钮、Tab/Shift+Tab 焦点陷阱、Esc 取消保态回焦与卸载解锁', async () => {
    // jsdom 无布局引擎，getClientRects 默认空列表；局部 stub 以验证真实 focusTrap.ts 过滤逻辑。
    const rectStub = () => {
      const r = new DOMRect(0, 0, 80, 32);
      return { length: 1, item: () => r, 0: r, [Symbol.iterator]: function* () { yield r; } } as unknown as DOMRectList;
    };
    const rectsSpy = vi.spyOn(HTMLElement.prototype, 'getClientRects').mockImplementation(rectStub);
    const h = renderHarness(makeDraft({ civ: 'Franks' }));
    try {
      const trigger = screen.getByTestId('cbo-preset-nomad');
      fireEvent.click(trigger);

      const dialog = screen.getByRole('dialog');
      expect(dialog.getAttribute('aria-modal')).toBe('true');
      const closeBtn = screen.getByRole('button', { name: '关闭确认弹窗' });
      const cancelBtn = screen.getByTestId('cbo-start-switch-cancel');
      const confirmBtn = screen.getByTestId('cbo-start-switch-confirm');
      expect(document.activeElement).toBe(closeBtn);
      expect(document.body.style.overflow).toBe('hidden');

      fireEvent.keyDown(window, { key: 'Tab' });
      expect(document.activeElement).toBe(cancelBtn);
      fireEvent.keyDown(window, { key: 'Tab' });
      expect(document.activeElement).toBe(confirmBtn);
      fireEvent.keyDown(window, { key: 'Tab' });
      expect(document.activeElement).toBe(closeBtn);
      fireEvent.keyDown(window, { key: 'Tab', shiftKey: true });
      expect(document.activeElement).toBe(confirmBtn);
      fireEvent.keyDown(window, { key: 'Tab', shiftKey: true });
      expect(document.activeElement).toBe(cancelBtn);

      fireEvent.keyDown(window, { key: 'Escape' });
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(document.body.style.overflow).toBe('');
      expect([h.draft.civ, h.draft.opening.preset, h.inputValue('food')]).toEqual(['Franks', 'standard', '200']);
      await waitFor(() => expect(document.activeElement).toBe(trigger));

      // 弹窗打开态直接卸载：释放 body 滚动锁且卸载后 Escape 无异常
      fireEvent.click(trigger);
      expect(document.body.style.overflow).toBe('hidden');
      h.unmount();
      expect(document.body.style.overflow).toBe('');
      expect(() => fireEvent.keyDown(window, { key: 'Escape' })).not.toThrow();
    } finally {
      h.unmount();
      rectsSpy.mockRestore();
    }
  });
});

describe('useCustomBuildPlanner statusMessage 状态机（issue 2618）', () => {
  it('覆盖生成清蓝条、回执保活、报错清旧蓝条、历史跳转清蓝条与未重算 isDirty', async () => {
    await Promise.all(['arena', 'arabia', 'nomad'].map((id) => mapModelsLoader.loadMapModel(id, '1v1')));
    const rafQueue: FrameRequestCallback[] = [];
    const prevRaf = globalThis.requestAnimationFrame;
    const prevCancelRaf = globalThis.cancelAnimationFrame;
    globalThis.requestAnimationFrame = (cb) => {
      rafQueue.push(cb);
      return rafQueue.length;
    };
    globalThis.cancelAnimationFrame = () => {};

    const flushRaf = () => {
      let guard = 0;
      while (rafQueue.length > 0 && guard < 20) {
        const batch = rafQueue.splice(0);
        act(() => {
          for (const fn of batch) fn(0);
        });
        guard += 1;
      }
    };

    let planner!: ReturnType<typeof useCustomBuildPlanner>;
    let navFn!: ReturnType<typeof useNavigate>;
    function Harness() {
      planner = useCustomBuildPlanner(CORE, trees);
      navFn = useNavigate();
      return null;
    }

    let mountedView: ReturnType<typeof render> | null = null;
    try {
      mountedView = render(createElement(MemoryRouter, { initialEntries: ['/sandbox'] }, createElement(Harness)));

      // 1. 生成前设置提示，手动生成成功后清空旧蓝条
      act(() => {
        planner.updateDraft((d) => ({ ...d, mapId: 'arena', civ: 'Khmer' }), { autosolve: false, message: '已更新计算条件，请确认后生成。' });
      });
      expect(planner.statusMessage).toBe('已更新计算条件，请确认后生成。');
      act(() => planner.generate());
      flushRaf();
      expect(planner.bundle?.kind).toBe('plan');
      expect(planner.statusMessage).toBe('');

      // 2. 已有结果后改条件未重算：isDirty 为真且保留提示
      act(() => {
        planner.updateDraft((d) => ({ ...d, mapId: 'arabia' }), { autosolve: false, message: '已更新计算条件，请确认后生成。' });
      });
      expect(planner.isDirty).toBe(true);
      expect(planner.statusMessage).toBe('已更新计算条件，请确认后生成。');
      act(() => planner.generate());
      flushRaf();
      expect(planner.isDirty).toBe(false);
      expect(planner.statusMessage).toBe('');

      // 3. updateOverrides 带 notice 与 resetOverrides 正当回执在 autosolve 后保留
      act(() => planner.updateOverrides({ feudalClickVils: 22 }, '已按微调重算。'));
      flushRaf();
      expect(planner.statusMessage).toBe('已按微调重算。');
      act(() => planner.resetOverrides());
      flushRaf();
      expect(planner.statusMessage).toBe('已恢复引擎推荐值。');

      // 4. 游牧试算同样清空 stale 蓝条，但保留显式 notice
      act(() => {
        planner.updateDraft((d) => ({ ...d, mapId: 'nomad' }), { autosolve: false, message: '已更新计算条件，请确认后生成。' });
      });
      expect(planner.statusMessage).toBe('已更新计算条件，请确认后生成。');
      act(() => planner.generate());
      flushRaf();
      expect(planner.bundle?.kind).toBe('nomad_trial');
      expect(planner.statusMessage).toBe('');

      // 5. reconciled.notices 自动重算保留提示
      act(() => {
        planner.updateDraft((d) => ({ ...d, mapId: 'arena', civ: 'Cumans', targetAge: 3 }), { intent: 'resultTweak', autosolve: true });
      });
      flushRaf();
      act(() => {
        planner.updateDraft((d) => ({ ...d, civ: 'Franks', targetAge: 2, buildings: [{ buildingId: 109, count: 1 }] }), { intent: 'resultTweak', autosolve: true });
      });
      flushRaf();
      expect(planner.statusMessage).toBe('城镇中心在当前文明或目标时代不可用，已从落地建筑移除。');

      // 6. 求解抛错时清空旧 statusMessage（不与 solveError 并存）
      const spy = vi.spyOn(plannerAdapter, 'planDraft').mockImplementationOnce(() => {
        throw new Error('boom');
      });
      try {
        act(() => {
          planner.updateDraft((d) => ({ ...d, civ: 'Mayans' }), { intent: 'resultTweak', autosolve: true, message: '旧提示' });
        });
        flushRaf();
        expect(planner.solveError).not.toBeNull();
        expect(planner.statusMessage).toBe('');
      } finally {
        spy.mockRestore();
      }

      // 7. 外部 URL 跳转（非仅改 civ replace）清空 statusMessage
      act(() => {
        planner.updateDraft((d) => ({ ...d, civ: 'Khmer' }), { autosolve: false, message: '待清空蓝条' });
      });
      expect(planner.statusMessage).toBe('待清空蓝条');
      act(() => {
        navFn('/sandbox?v=1&civ=Britons&map=arena');
      });
      flushRaf();
      expect(planner.statusMessage).toBe('');
    } finally {
      mountedView?.unmount();
      globalThis.requestAnimationFrame = prevRaf;
      globalThis.cancelAnimationFrame = prevCancelRaf;
      mapModelsLoader.resetMapModelsLoaderForTest();
    }
  });
});

describe('沙盘异步地图切换门控与游牧 POP/失败重试契约（issue 2624）', () => {
  it('resolveRequiredSandboxMapModelId 必传 openingPreset（编译期阻断直传 CustomBuildDraft）', () => {
    const emptyNomad = makeDraft({ mapId: null, opening: { version: 1, preset: 'nomad', overrides: {} } });
    // @ts-expect-error 必传 openingPreset，禁止直接传入整份 CustomBuildDraft
    resolveRequiredSandboxMapModelId(emptyNomad);
    expect(requiredForDraft(emptyNomad)).toBe('nomad');
    expect(requiredForDraft(makeDraft({ mapId: null }))).toBeNull();
    expect(requiredForDraft(makeDraft({ mapId: 'arena' }))).toBe('arena');
    expect(resolveInitialSandboxMapModelIdFromSearch('?sv=1&sp=nomad&civ=Franks')).toBe('nomad');
    expect(resolveInitialSandboxMapModelIdFromSearch('?civ=Franks')).toBeNull();
    expect(resolveInitialSandboxMapModelIdFromSearch('')).toBeNull();
  });

  it('慢阿拉伯请求被点回通用/POP 取消且等待期改文明保留；无历史游牧断网点重试仅重放一次', async () => {
    mapModelsLoader.resetMapModelsLoaderForTest();
    let resolveArabia!: (m: ReturnType<typeof getMapPhysicalModel>) => void;
    let rejectNomad!: (e: Error) => void;
    const loadSpy = vi.spyOn(mapModelsLoader, 'loadMapModel').mockImplementation((mapId, size) => {
      if (mapId === 'arabia') return new Promise((res) => { resolveArabia = (m) => res(m!); });
      if (mapId === 'nomad') {
        const count = loadSpy.mock.calls.filter(([id]) => id === 'nomad').length;
        if (count === 1) return new Promise((_res, rej) => { rejectNomad = rej; });
        return Promise.resolve(getMapPhysicalModel('nomad', size)!);
      }
      return Promise.resolve(getMapPhysicalModel(mapId, size)!);
    });
    const prevRaf = globalThis.requestAnimationFrame;
    const prevCancelRaf = globalThis.cancelAnimationFrame;
    const rafQueue: FrameRequestCallback[] = [];
    globalThis.requestAnimationFrame = (cb) => { rafQueue.push(cb); return rafQueue.length; };
    globalThis.cancelAnimationFrame = () => {};
    const flushRaf = () => {
      let guard = 0;
      while (rafQueue.length && guard++ < 20) {
        const cb = rafQueue.shift()!;
        act(() => cb(0));
      }
    };
    let planner!: ReturnType<typeof useCustomBuildPlanner>;
    let navFn!: (to: string, opts?: { replace?: boolean }) => void;
    let mountedView: ReturnType<typeof render> | null = null;
    function Harness() {
      navFn = useNavigate();
      planner = useCustomBuildPlanner(CORE, trees);
      return null;
    }
    try {
      mountedView = render(createElement(MemoryRouter, { initialEntries: ['/sandbox'] }, createElement(Harness)));
      // 1. 慢阿拉伯 -> 等待期点回通用取消，晚到达不覆盖草稿
      act(() => {
        planner.updateDraft((d) => ({ ...d, mapId: 'arabia' }), { syncUrl: true });
      });
      expect(planner.isMapSwitching).toBe(true);
      act(() => { planner.cancelPendingMapSwitch(); });
      expect(planner.isMapSwitching).toBe(false);
      await act(async () => {
        resolveArabia(getMapPhysicalModel('arabia', '1v1')!);
        await Promise.resolve();
      });
      expect(planner.draft.mapId).toBeNull();

      // 2a. 慢阿拉伯等待期经 URL REPLACE 仅改文明为 Franks：先推进 rAF 再到达模型
      act(() => {
        planner.updateDraft((d) => ({ ...d, mapId: 'arabia' }), { syncUrl: true });
      });
      act(() => {
        navFn('/sandbox?civ=Franks', { replace: true });
      });
      flushRaf();
      await act(async () => {
        resolveArabia(getMapPhysicalModel('arabia', '1v1')!);
        await Promise.resolve();
      });
      expect([planner.draft.civ, planner.draft.mapId]).toEqual(['Franks', 'arabia']);

      // 2b. 同帧竞态反向时序：模型先于 rAF 到达，再推进 rAF（复刻 Playwright Clock 暂停帧反例）
      act(() => {
        planner.updateDraft((d) => ({ ...d, civ: 'Generic', mapId: null }), { syncUrl: true });
      });
      act(() => {
        navFn('/sandbox?mode=custom', { replace: true });
      });
      flushRaf();
      mapModelsLoader.resetMapModelsLoaderForTest();
      act(() => {
        planner.updateDraft((d) => ({ ...d, mapId: 'arabia' }), { syncUrl: true });
      });
      expect(planner.isMapSwitching).toBe(true);
      act(() => {
        navFn('/sandbox?mode=custom&civ=Franks', { replace: true });
      });
      // 不调用 flushRaf，先放行真实模型响应，再推进被延后的 rAF
      await act(async () => {
        resolveArabia(getMapPhysicalModel('arabia', '1v1')!);
        await Promise.resolve();
        await Promise.resolve();
      });
      expect([planner.draft.civ, planner.draft.mapId]).toEqual(['Franks', 'arabia']);
      flushRaf();
      expect([planner.draft.civ, planner.draft.mapId]).toEqual(['Franks', 'arabia']);
      expect(planner.shareQuery).toContain('civ=Franks');
      expect(planner.shareQuery).toContain('map=arabia');

      // 3. 无历史选游牧断网 -> 复用既有失败文案 -> 恢复后点一次原 retrySolve 仅提交一次且不自动求解
      act(() => {
        planner.updateDraft((d) => ({ ...d, mapId: 'nomad', opening: { version: 1, preset: 'nomad', overrides: {} } }), { autosolve: false });
      });
      await act(async () => {
        rejectNomad(new Error('offline'));
        await Promise.resolve();
        await Promise.resolve();
      });
      expect(planner.isMapSwitching).toBe(false);
      expect(planner.solveError).toBe('方案生成失败。已保留配置，请重试或返回修改。');
      await act(async () => {
        planner.retrySolve();
        await Promise.resolve();
      });
      expect(planner.solveError).toBeNull();
      expect(planner.draft.mapId).toBe('nomad');
      expect(planner.bundle).toBeNull();

      // 4. 页内 POP 到空图游牧 ?sv=1&sp=nomad&civ=Franks：五项齐验（civ/preset/mapId/URL无map=/preview）
      act(() => {
        navFn('/sandbox?sv=1&sp=nomad&civ=Franks');
      });
      flushRaf();
      await act(async () => { await Promise.resolve(); });
      expect([planner.draft.civ, planner.draft.opening.preset, planner.draft.mapId]).toEqual(['Franks', 'nomad', null]);
      expect(planner.shareQuery.includes('map=')).toBe(false);
      expect([planner.preview.mode, planner.preview.ok]).toEqual(['plan', true]);
    } finally {
      mountedView?.unmount();
      loadSpy.mockRestore();
      mapModelsLoader.resetMapModelsLoaderForTest();
      globalThis.requestAnimationFrame = prevRaf;
      globalThis.cancelAnimationFrame = prevCancelRaf;
    }
  });
});
