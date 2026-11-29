import { describe, expect, it } from 'vitest';
import {
  initialTreePreviewMachine,
  transitionTreePreview,
  treePreviewVisibleSession,
  type TreePreviewMachineEvent,
  type TreePreviewMachineState,
} from '../../src/features/tree/logic/previewMachine';

function run(state: TreePreviewMachineState, ...events: TreePreviewMachineEvent[]) {
  const effects = [];
  for (const event of events) {
    const next = transitionTreePreview(state, event);
    state = next.state;
    effects.push(...next.effects);
  }
  return { state, effects };
}

describe('#1696 预览状态机', () => {
  it('鼠标 intent 未满 350ms 离开不打开', () => {
    let out = run(initialTreePreviewMachine(), { type: 'hover-enter', key: 'a', triggerKind: 'cell' });
    expect(out.state).toMatchObject({ name: 'intent', direction: 'open', immediate: false });
    expect(out.effects).toContainEqual({ type: 'schedule-open', key: 'a', delay: 350 });
    out = run(out.state, { type: 'hover-leave', key: 'a' }, { type: 'open-elapsed', key: 'a' });
    expect(out.state.name).toBe('closed');
  });

  it('open 后换相邻立即替换；离开 350ms 关闭，中途返回取消', () => {
    let out = run(
      initialTreePreviewMachine(),
      { type: 'hover-enter', key: 'a', triggerKind: 'cell' },
      { type: 'open-elapsed', key: 'a' },
      { type: 'hover-enter', key: 'b', triggerKind: 'cell' },
    );
    expect(out.state).toMatchObject({ name: 'open', session: { key: 'b', input: 'mouse' } });
    out = run(out.state, { type: 'hover-leave', key: 'b' });
    expect(out.state).toMatchObject({ name: 'intent', direction: 'close' });
    out = run(out.state, { type: 'hover-enter', key: 'b', triggerKind: 'cell' });
    expect(out.state).toMatchObject({ name: 'open', session: { key: 'b' } });
    expect(out.effects).toContainEqual({ type: 'cancel-close', key: 'b' });
    out = run(out.state, { type: 'hover-leave', key: 'b' }, { type: 'close-elapsed', key: 'b' });
    expect(out.state.name).toBe('closed');
  });

  it('指针可进入卡片阅读；卡片离开且无 hover/focus 才进入关闭意图', () => {
    let out = run(initialTreePreviewMachine(), { type: 'hover-enter', key: 'a', triggerKind: 'cell' }, { type: 'open-elapsed', key: 'a' });
    out = run(out.state, { type: 'hover-leave', key: 'a' });
    expect(out.state.name).toBe('intent');
    out = run(out.state, { type: 'card-enter' });
    expect(out.state.name).toBe('open');
    out = run(out.state, { type: 'card-leave' });
    expect(out.state).toMatchObject({ name: 'intent', direction: 'close' });
  });

  it('Esc suppress 绑定 trigger key：hover+focus 同时保持时另一种活跃源不得立即重开', () => {
    let out = run(
      initialTreePreviewMachine(),
      { type: 'hover-enter', key: 'a', triggerKind: 'cell' },
      { type: 'focus', key: 'a', triggerKind: 'cell' },
      { type: 'open-elapsed', key: 'a' },
    );
    expect(out.state).toMatchObject({ name: 'open', session: { input: 'mouse', hoverActive: true, focusActive: true } });
    out = run(out.state, { type: 'escape' });
    expect(out.state).toMatchObject({ name: 'closed', suppression: { key: 'a', hoverActive: true, focusActive: true } });
    out = run(out.state, { type: 'hover-enter', key: 'a', triggerKind: 'cell' }, { type: 'focus', key: 'a', triggerKind: 'cell' });
    expect(out.state.name).toBe('closed');

    out = run(out.state, { type: 'hover-leave', key: 'a' });
    expect(out.state).toMatchObject({ name: 'closed', suppression: { key: 'a', hoverActive: false, focusActive: true } });
    out = run(out.state, { type: 'hover-enter', key: 'a', triggerKind: 'cell' });
    expect(out.state.name).toBe('closed');
    out = run(out.state, { type: 'hover-leave', key: 'a' }, { type: 'blur', key: 'a' });
    expect(out.state).toMatchObject({ name: 'closed', suppression: null });
    out = run(out.state, { type: 'hover-enter', key: 'a', triggerKind: 'cell' });
    expect(out.state).toMatchObject({ name: 'intent', direction: 'open' });
  });

  it('Esc 后仅 blur 而 hover 仍保持也不重开；leave+blur 后重新 focus 可在下一帧打开', () => {
    let out = run(
      initialTreePreviewMachine(),
      { type: 'hover-enter', key: 'a', triggerKind: 'cell' },
      { type: 'focus', key: 'a', triggerKind: 'cell' },
      { type: 'open-elapsed', key: 'a' },
      { type: 'escape' },
      { type: 'blur', key: 'a' },
      { type: 'focus', key: 'a', triggerKind: 'cell' },
    );
    expect(out.state.name).toBe('closed');
    out = run(out.state, { type: 'blur', key: 'a' }, { type: 'hover-leave', key: 'a' }, { type: 'focus', key: 'a', triggerKind: 'cell' });
    expect(out.state).toMatchObject({ name: 'intent', direction: 'open', immediate: true });
    expect(out.effects).toContainEqual({ type: 'schedule-open', key: 'a', delay: 0 });
  });

  it('focus 不会改写鼠标 shell 的 input；Esc 本身也不参与 input 记录', () => {
    const out = run(
      initialTreePreviewMachine(),
      { type: 'hover-enter', key: 'a', triggerKind: 'cell' },
      { type: 'focus', key: 'a', triggerKind: 'cell' },
      { type: 'open-elapsed', key: 'a' },
    );
    expect(out.state).toMatchObject({ name: 'open', session: { input: 'mouse' } });
  });

  it('触屏立即打开且不靠 hover/focus 保持；显式关闭、上下文 reset 均关闭', () => {
    let out = run(initialTreePreviewMachine(), { type: 'touch', key: 'a', triggerKind: 'cell' });
    expect(out.state).toMatchObject({ name: 'open', session: { input: 'touch' } });
    out = run(out.state, { type: 'hover-leave', key: 'a' }, { type: 'blur', key: 'a' });
    expect(out.state.name).toBe('open');
    expect(treePreviewVisibleSession(out.state)?.key).toBe('a');
    out = run(out.state, { type: 'close', reason: 'explicit' });
    expect(out.state.name).toBe('closed');
    out = run(out.state, { type: 'touch', key: 'a', triggerKind: 'cell' }, { type: 'reset' });
    expect(out.state.name).toBe('closed');
  });
});
