import { describe, expect, it } from 'vitest';
import { computeSandboxReplayState } from '../../src/features/builds/custom/useCustomBuildPlanner';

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
