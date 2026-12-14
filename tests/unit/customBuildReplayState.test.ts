import { describe, expect, it } from 'vitest';
import { computeSandboxReplayState } from '../../src/features/builds/custom/useCustomBuildPlanner';

describe('computeSandboxReplayState', () => {
  it('求解错误优先于求解中与既有结果，明确区别于常规完成态', () => {
    expect(computeSandboxReplayState({ hasError: true, isSolving: true, pendingInitialReplay: true, hasBundle: true })).toBe('error');
    expect(computeSandboxReplayState({ hasError: true, isSolving: false, pendingInitialReplay: false, hasBundle: false })).toBe('error');
  });

  it('保留首帧重放、求解中、完成与空闲的既有语义', () => {
    expect(computeSandboxReplayState({ hasError: false, isSolving: false, pendingInitialReplay: true, hasBundle: false })).toBe('solving');
    expect(computeSandboxReplayState({ hasError: false, isSolving: true, pendingInitialReplay: false, hasBundle: true })).toBe('solving');
    expect(computeSandboxReplayState({ hasError: false, isSolving: false, pendingInitialReplay: false, hasBundle: true })).toBe('ready');
    expect(computeSandboxReplayState({ hasError: false, isSolving: false, pendingInitialReplay: false, hasBundle: false })).toBe('idle');
  });
});
