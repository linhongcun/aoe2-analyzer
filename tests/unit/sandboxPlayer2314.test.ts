import { createElement } from 'react';
import { act, create } from 'react-test-renderer';
import { describe, expect, it } from 'vitest';
import { SandboxMiniPlayerBar } from '../../src/features/builds/custom/SandboxMiniPlayer';
import {
  resolveSandboxMiniPlayerEligibility,
  resolveSandboxMiniPlayerVisibility,
  sandboxMiniPlayIcon,
  sandboxMiniPlayLabel,
} from '../../src/features/builds/custom/sandboxMiniPlayerModel';
import { SandboxResultActions, sandboxExportBlocked, sandboxResultDuelDisabled } from '../../src/features/builds/custom/SandboxResultActions';

const visibleGeometry = {
  eligible: true,
  viewportWidth: 390,
  innerHeight: 844,
  playerBottom: 60,
  topbarBottom: 60,
  midGridTop: 700,
  panelBottom: 1000,
  overlayOpen: false,
  inputFocused: false,
};

describe('沙盘迷你回看条显隐模型', () => {
  it('只有宽度、几何门槛、异常互斥与焦点互斥全部通过才显示', () => {
    expect(resolveSandboxMiniPlayerVisibility(visibleGeometry)).toBe(true);
    expect(resolveSandboxMiniPlayerVisibility({ ...visibleGeometry, viewportWidth: 960 })).toBe(true);
    expect(resolveSandboxMiniPlayerVisibility({ ...visibleGeometry, viewportWidth: 961 })).toBe(false);
    expect(resolveSandboxMiniPlayerVisibility({ ...visibleGeometry, playerBottom: 60.01 })).toBe(false);
    expect(resolveSandboxMiniPlayerVisibility({ ...visibleGeometry, midGridTop: 784 })).toBe(false);
    expect(resolveSandboxMiniPlayerVisibility({ ...visibleGeometry, panelBottom: 844 })).toBe(false);
    expect(resolveSandboxMiniPlayerVisibility({ ...visibleGeometry, overlayOpen: true })).toBe(false);
    expect(resolveSandboxMiniPlayerVisibility({ ...visibleGeometry, inputFocused: true })).toBe(false);
    expect(resolveSandboxMiniPlayerVisibility({ ...visibleGeometry, eligible: false })).toBe(false);
  });

  it('调用方仅在无阻断、可行、有正终点且活动页签为动画时给迷你条 eligible', () => {
    const base = { blocked: false, isFeasible: true, effectiveEndTenth: 1000 };
    expect(resolveSandboxMiniPlayerEligibility({ ...base, activeTab: 'animation' })).toBe(true);
    expect(resolveSandboxMiniPlayerEligibility({ ...base, activeTab: 'steps' })).toBe(false);
    expect(resolveSandboxMiniPlayerEligibility({ ...base, activeTab: 'chart' })).toBe(false);
    expect(resolveSandboxMiniPlayerEligibility({ ...base, activeTab: 'animation', blocked: true })).toBe(false);
    expect(resolveSandboxMiniPlayerEligibility({ ...base, activeTab: 'animation', isFeasible: false })).toBe(false);
    expect(resolveSandboxMiniPlayerEligibility({ ...base, activeTab: 'animation', effectiveEndTenth: 0 })).toBe(false);
  });

  it('播放状态只派生标签与图标，不复制播放状态机', () => {
    expect(sandboxMiniPlayLabel('playing', 100, 200)).toBe('暂停');
    expect(sandboxMiniPlayLabel('paused', 100, 200)).toBe('播放');
    expect(sandboxMiniPlayLabel('ended', 200, 200)).toBe('重播');
    expect(sandboxMiniPlayLabel('paused', 200, 200)).toBe('重播');
    expect(sandboxMiniPlayIcon('播放')).toBe('play');
    expect(sandboxMiniPlayIcon('暂停')).toBe('pause');
    expect(sandboxMiniPlayIcon('重播')).toBe('rotate-ccw');
  });

  it('迷你条按钮直接调用共享传入的切步、播停与回顶回调', () => {
    const calls: string[] = [];
    const onStepPrev = () => calls.push('prev');
    const onStepNext = () => calls.push('next');
    const onTogglePlay = () => calls.push('play');
    const onReturnToPlayer = () => calls.push('return');
    let tree: ReturnType<typeof create>;
    act(() => {
      tree = create(
        createElement(SandboxMiniPlayerBar, {
          clock: '18:11.5',
          playLabel: '播放',
          canPlay: true,
          canStepPrev: true,
          canStepNext: true,
          onStepPrev,
          onStepNext,
          onTogglePlay,
          onReturnToPlayer,
        }),
      );
    });
    for (const [testId, expected] of [
      ['sbx-mini-prev', 'prev'],
      ['sbx-mini-next', 'next'],
      ['sbx-mini-play', 'play'],
      ['sbx-mini-return', 'return'],
    ] as const) {
      const button = tree!.root.findByProps({ 'data-testid': testId });
      act(() => button.props.onClick());
      expect(calls.at(-1)).toBe(expected);
    }
    expect(tree!.root.findByProps({ 'data-testid': 'sbx-mini-player' }).props['aria-label']).toBe('方案回看');
  });
});

describe('沙盘结果尾导出操作模型', () => {
  it('统一阻止脏结果、非法配置、求解失败、不可行与求解中导出', () => {
    const fresh = { isDirty: false, previewInvalid: false, solverError: false, resultStatus: 'feasible' as const, isSolving: false };
    expect(sandboxExportBlocked(fresh)).toBe(false);
    for (const patch of [{ isDirty: true }, { previewInvalid: true }, { solverError: true }, { resultStatus: 'infeasible' as const }, { isSolving: true }]) {
      expect(sandboxExportBlocked({ ...fresh, ...patch })).toBe(true);
    }
    expect(sandboxResultDuelDisabled(false, true)).toBe(false);
    expect(sandboxResultDuelDisabled(false, false)).toBe(true);
    expect(sandboxResultDuelDisabled(true, true)).toBe(true);
  });

  it('黑森林试算不渲染任何 PK 动作，普通方案保留尾部 PK 并套用原生禁用', () => {
    const baseProps = {
      blocked: false,
      hasTimeline: true,
      shareCopied: false,
      shareDescribed: undefined,
      shareStatus: '',
      shareStatusProps: {},
      shareManualLink: '',
      onEdit: () => undefined,
      onCopy: () => undefined,
      onOpenDuelCurrent: () => undefined,
    };
    let bfTree: ReturnType<typeof create>;
    act(() => {
      bfTree = create(createElement(SandboxResultActions, { ...baseProps, isBfTrial: true }));
    });
    expect(bfTree!.root.findAllByProps({ 'data-testid': 'sbx-tail-duel' })).toHaveLength(0);
    expect(JSON.stringify(bfTree!.toJSON())).toContain('复制试算链接');

    let normalTree: ReturnType<typeof create>;
    act(() => {
      normalTree = create(createElement(SandboxResultActions, { ...baseProps, isBfTrial: false, blocked: true }));
    });
    const duel = normalTree!.root.findByProps({ 'data-testid': 'sbx-tail-duel' });
    const copy = normalTree!.root.findByProps({ 'data-testid': 'sbx-tail-copy' });
    expect(duel).toBeTruthy();
    expect(copy.props.disabled).toBe(true);
  });
});
