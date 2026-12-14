import { createElement, useState } from 'react';
import { StaticRouter } from 'react-router-dom/server';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import { setNomadTrialPublicEnabledForTest } from '../../src/domain/sandboxMapCapability';
import {
  DEFAULT_INITIAL_SETUP_CONFIG,
  resolveOpeningState,
  type InitialSetupConfig,
} from '../../src/domain/sandboxStartConfig';
import { cloneCustomBuildDraft, DEFAULT_CUSTOM_BUILD_DRAFT, type CustomBuildDraft } from '../../src/features/builds/custom/customBuildCodec';
import { SandboxStartEditor } from '../../src/features/builds/custom/SandboxStartEditor';
import { useSandboxStartFlow } from '../../src/features/builds/custom/useSandboxStartFlow';

type FlowApi = ReturnType<typeof useSandboxStartFlow>;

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
      StaticRouter,
      { location: '/sandbox' },
      createElement(SandboxStartEditor, {
        draft,
        opening,
        openingDecodeError: null,
        core: CORE,
        flow,
      }),
    );
  }

  let renderer!: ReactTestRenderer;
  act(() => {
    renderer = create(createElement(Harness));
  });

  const inputValue = (field: 'food' | 'wood' | 'gold' | 'stone' | 'villagers' | 'scouts') =>
    renderer.root.findByProps({ 'data-testid': `cbo-start-input-${field}` }).props.value as string;
  const fieldOverridden = (field: 'food' | 'wood' | 'gold' | 'stone' | 'villagers' | 'scouts') =>
    renderer.root.findByProps({ 'data-testid': `cbo-start-field-${field}` }).props['data-overridden'] as string;
  const hasTestId = (testId: string) => renderer.root.findAllByProps({ 'data-testid': testId }).length > 0;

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
    unmount: () => act(() => renderer.unmount()),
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

      const targetDraft = makeDraft({
        civ: 'Franks',
        opening: { version: 1, preset: 'medium', overrides: {} },
      });
      h.setExternalDraft(targetDraft, true);

      expect(h.flow.rawDraft).toEqual({});
      expect(h.flow.fieldErrors).toEqual({});
      expect(h.flow.hasDraftErrors).toBe(false);
      expect(h.flow.pendingSwitch).toBeNull();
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
});
