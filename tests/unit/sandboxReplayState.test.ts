import { createElement } from 'react';
import { MemoryRouter, useNavigate } from 'react-router-dom';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import { CORE } from '../../src/data/core';
import * as mapModelsLoader from '../../src/data/mapModelsLoader';
import { evaluateArenaBuyStoneOutcome } from '../../src/domain/sandboxCounterfactual';
import { evaluateCounterfactualApplicability } from '../../src/domain/sandboxCounterfactualMeta';
import {
  buildCleanedSandboxSearchParams,
  isStrictEmptySandboxSearch,
  willCleanToStrictEmptySandboxSearch,
} from '../../src/features/builds/sandboxLegacyKeys';
import { clearDefaultPreviewCacheForTest, readDefaultPreviewCache } from '../../src/features/builds/custom/sandboxDefaultPreviewCache';
import { resetSandboxHistoryStoreForTest } from '../../src/features/builds/custom/sandboxHistoryStore';
import * as plannerAdapter from '../../src/features/builds/custom/plannerAdapter';
import { computeSandboxReplayState, useCustomBuildPlanner } from '../../src/features/builds/custom/useCustomBuildPlanner';
import { trees } from './helpers';

function setupRaf() {
  const rafQueue: FrameRequestCallback[] = [];
  const prevRaf = globalThis.requestAnimationFrame;
  const prevCancelRaf = globalThis.cancelAnimationFrame;
  const prevDoc = globalThis.document;
  globalThis.requestAnimationFrame = (cb) => {
    rafQueue.push(cb);
    return rafQueue.length;
  };
  globalThis.cancelAnimationFrame = () => {};
  globalThis.document = { getElementById: () => null, querySelector: () => null } as unknown as Document;

  const flushRaf = () => {
    let guard = 0;
    while (rafQueue.length > 0 && guard < 30) {
      const batch = rafQueue.splice(0);
      act(() => {
        for (const fn of batch) fn(0);
      });
      guard += 1;
    }
  };
  const restore = () => {
    globalThis.requestAnimationFrame = prevRaf;
    globalThis.cancelAnimationFrame = prevCancelRaf;
    globalThis.document = prevDoc;
  };
  return { flushRaf, restore };
}

describe('沙盘恢复就绪状态协议', () => {
  it('求解错误优先于求解中与旧结果，初始重放等待保持 solving', () => {
    expect(computeSandboxReplayState({ hasError: true, isSolving: true, pendingInitialReplay: false, hasBundle: true })).toBe('error');
    expect(computeSandboxReplayState({ hasError: false, isSolving: false, pendingInitialReplay: true, hasBundle: false })).toBe('solving');
  });

  it('求解异常显式暴露 error，且优先于旧结果 ready', () => {
    expect(computeSandboxReplayState({ hasError: true, isSolving: false, pendingInitialReplay: false, hasBundle: false })).toBe('error');
    expect(computeSandboxReplayState({ hasError: true, isSolving: false, pendingInitialReplay: false, hasBundle: true })).toBe('error');
  });

  it('正常空闲与结果就绪保持原契约', () => {
    expect(computeSandboxReplayState({ hasError: false, isSolving: false, pendingInitialReplay: false, hasBundle: false })).toBe('idle');
    expect(computeSandboxReplayState({ hasError: false, isSolving: false, pendingInitialReplay: false, hasBundle: true })).toBe('ready');
  });
});

describe('退役清洗与严格空参判定（issue 2620）', () => {
  it('保留孤立 v=1 退役例外与 v=2/重复 v 错链，拒绝 ?mode=custom 判空', () => {
    expect(buildCleanedSandboxSearchParams(new URLSearchParams('mode=ab&v=1&b_civ=Mayans')).toString()).toBe('');
    expect(buildCleanedSandboxSearchParams(new URLSearchParams('mode=ab&v=1&bo=drush-fc&b_civ=Mayans')).toString()).toBe('');
    expect(buildCleanedSandboxSearchParams(new URLSearchParams('v=2&bo=scouts-18')).toString()).toBe('v=2');
    expect(buildCleanedSandboxSearchParams(new URLSearchParams('v=1&v=2&bo=scouts-18')).toString()).toBe('v=1&v=2');
    expect(buildCleanedSandboxSearchParams(new URLSearchParams('mode=custom')).toString()).toBe('mode=custom');

    expect(isStrictEmptySandboxSearch(new URLSearchParams(''))).toBe(true);
    expect(isStrictEmptySandboxSearch(new URLSearchParams('mode=custom'))).toBe(false);
    expect(isStrictEmptySandboxSearch(new URLSearchParams('v=2'))).toBe(false);
    expect(isStrictEmptySandboxSearch(new URLSearchParams('step=5'))).toBe(false);
    expect(willCleanToStrictEmptySandboxSearch(new URLSearchParams('bo=scouts-18'))).toBe(true);
    expect(willCleanToStrictEmptySandboxSearch(new URLSearchParams('v=2&bo=scouts-18'))).toBe(false);
    expect(willCleanToStrictEmptySandboxSearch(new URLSearchParams('mode=custom'))).toBe(false);
  });
});

describe('默认预演微调、暖缓存复用基线、setStep 干净地址与表单零隐式求解（issue 2620）', () => {
  it('冷算与暖缓存微调 25->26 底层 planDraft 均仅执行 1 次、清旧 step、复位回 25 且不污染默认缓存', async () => {
    await mapModelsLoader.loadMapModel('arena', '1v1');
    clearDefaultPreviewCacheForTest();
    resetSandboxHistoryStoreForTest();
    const raf = setupRaf();
    const spy = vi.spyOn(plannerAdapter, 'planDraft');

    let planner!: ReturnType<typeof useCustomBuildPlanner>;
    let navFn!: ReturnType<typeof useNavigate>;
    function Harness() {
      planner = useCustomBuildPlanner(CORE, trees);
      navFn = useNavigate();
      return null;
    }

    let root1!: ReactTestRenderer;
    let root2!: ReactTestRenderer;
    let root3!: ReactTestRenderer;
    try {
      // 1. 冷进：planDraft 恰好 1 次，默认标识为 true，shareQuery 为 v=1
      act(() => {
        root1 = create(createElement(MemoryRouter, { initialEntries: ['/sandbox'] }, createElement(Harness)));
      });
      raf.flushRaf();
      expect(spy).toHaveBeenCalledTimes(1);
      expect(planner.bundle?.kind).toBe('plan');
      if (planner.bundle?.kind === 'plan') {
        expect(planner.bundle.isDefaultPreview).toBe(true);
        expect(planner.bundle.recommendations.feudalClickVils).toBe(25);
        expect(planner.bundle.result.milestones?.targetAgeReachedAt).toBeCloseTo(1071.5, 1);
      }
      expect(planner.shareQuery).toBe('v=1');

      // 2. 默认态 setStep(4) 仅更新内存与 shareQuery，不触发求解、不污染干净地址
      act(() => planner.setStep(4));
      raf.flushRaf();
      expect(spy).toHaveBeenCalledTimes(1);
      expect(planner.shareQuery).toBe('v=1&step=5');

      // 3. 选步后直接主动微调 25->26：清除旧 step，退出默认态，18:20.7，底层 planDraft 仅增 1 次
      act(() => planner.updateOverrides({ feudalClickVils: 26 }, '已按微调重算。'));
      raf.flushRaf();
      expect(spy).toHaveBeenCalledTimes(2);
      expect(planner.shareQuery).toBe('v=1&ov=fv%3A26');
      if (planner.bundle?.kind === 'plan') {
        expect(planner.bundle.isDefaultPreview).toBe(false);
        expect(planner.bundle.result.milestones?.targetAgeReachedAt).toBeCloseTo(1100.7, 1);
      }

      // 4. 复位回推荐值 25：命中 baselineCache，0 次追加求解，且无滞留 step
      act(() => planner.resetOverrides());
      raf.flushRaf();
      expect(spy).toHaveBeenCalledTimes(2);
      expect(planner.shareQuery).toBe('v=1');
      // 默认单槽缓存未被微调/复位污染
      expect(readDefaultPreviewCache()?.draft.overrides).toEqual({});
      expect(readDefaultPreviewCache()?.draft.step).toBeNull();
      act(() => root1.unmount());

      // 5. 暖缓存再裸进：0 次 planDraft；随后首次 25->26 底层 planDraft 仅执行 1 次（R3 P2-1）
      spy.mockClear();
      act(() => {
        root2 = create(createElement(MemoryRouter, { initialEntries: ['/sandbox'] }, createElement(Harness)));
      });
      raf.flushRaf();
      expect(spy).toHaveBeenCalledTimes(0);
      expect(planner.bundle?.kind === 'plan' && planner.bundle.isDefaultPreview).toBe(true);

      act(() => planner.setStep(4));
      expect(planner.shareQuery).toBe('v=1&step=5');
      act(() => planner.updateOverrides({ feudalClickVils: 26 }));
      raf.flushRaf();
      expect(spy).toHaveBeenCalledTimes(1);
      expect(planner.shareQuery).toBe('v=1&ov=fv%3A26');
      act(() => planner.resetOverrides());
      raf.flushRaf();
      expect(spy).toHaveBeenCalledTimes(1);
      expect(planner.shareQuery).toBe('v=1');

      // 6. 表单编辑态（formEdit）7 类变更：0 次隐式求解
      spy.mockClear();
      const prevGen = planner.bundle?.kind === 'plan' ? planner.bundle.resultGeneration : 0;
      act(() => {
        planner.setEditingPlanRefValue(true);
        planner.updateDraft((d) => ({ ...d, mapId: 'arena' }), { intent: 'formEdit', autosolve: true });
        planner.updateDraft((d) => ({ ...d, herd: 'cow' }), { intent: 'formEdit', autosolve: true });
        planner.updateDraft((d) => ({ ...d, dist: 7 }), { intent: 'formEdit', autosolve: true });
        planner.updateDraft((d) => ({ ...d, house: false }), { intent: 'formEdit', autosolve: true });
        planner.updateDraft((d) => ({ ...d, horizonMin: 25 }), { intent: 'formEdit', autosolve: true });
        planner.updateDraft((d) => ({ ...d, harassmentEvents: [{ type: 'gold_relocate', atSec: 720, campStrategy: 'build_camp' }] }), { intent: 'formEdit', autosolve: true });
        navFn('/sandbox?v=1&civ=Franks', { replace: true });
      });
      raf.flushRaf();
      expect(spy).toHaveBeenCalledTimes(0);
      expect(planner.isDirty).toBe(true);
      expect(planner.bundle?.kind === 'plan' ? planner.bundle.resultGeneration : 0).toBe(prevGen);
      act(() => root2.unmount());

      // 7. 外部深链显式 step 必须保留（R3 P2-2）
      act(() => {
        root3 = create(createElement(MemoryRouter, { initialEntries: ['/sandbox?v=1&civ=Franks&step=5'] }, createElement(Harness)));
      });
      raf.flushRaf();
      expect(planner.bundle?.draft.step).toBe(4);
      expect(planner.shareQuery).toContain('step=5');
      act(() => root3.unmount());
    } finally {
      spy.mockRestore();
      raf.restore();
      mapModelsLoader.resetMapModelsLoaderForTest();
      clearDefaultPreviewCacheForTest();
      resetSandboxHistoryStoreForTest();
    }
  });

  it('evaluateCounterfactualApplicability 0ms 计数与 evaluateArenaBuyStoneOutcome 透出双侧终点', () => {
    const app0 = evaluateCounterfactualApplicability({
      mapId: null,
      buildings: [],
      marketStrategy: 'none',
      timeline: null,
      hasOrder: false,
      hasSimOptions: false,
      isFeasible: true,
    });
    expect(app0.applicableCount).toBe(0);

    const outcome = evaluateArenaBuyStoneOutcome({
      noneTimeline: null,
      buy2Result: { status: 'infeasible', timeline: null },
      targetCastleCount: 1,
    });
    expect(outcome.noneEndSec).toBeNull();
    expect(outcome.buy2EndSec).toBeNull();
    expect(outcome.verdict).toBe('infeasible');
  });
});
