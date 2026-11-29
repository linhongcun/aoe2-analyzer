/** 科技树就地预览的纯状态机；DOM 事件、计时器和 rAF 均由 hook 执行。 */
import type { TreePreviewTriggerKind } from '../../../domain/treePreview';

export type TreePreviewInput = 'mouse' | 'keyboard' | 'touch';

export interface TreePreviewMachineSession {
  key: string;
  triggerKind: TreePreviewTriggerKind;
  input: TreePreviewInput;
  hoverActive: boolean;
  focusActive: boolean;
  cardActive: boolean;
}

export interface TreePreviewSuppression {
  key: string;
  hoverActive: boolean;
  focusActive: boolean;
}

export type TreePreviewMachineState =
  | { name: 'closed'; suppression: TreePreviewSuppression | null }
  | {
      name: 'intent';
      direction: 'open' | 'close';
      immediate: boolean;
      session: TreePreviewMachineSession;
      suppression: TreePreviewSuppression | null;
    }
  | { name: 'open'; session: TreePreviewMachineSession; suppression: TreePreviewSuppression | null };

export type TreePreviewMachineEvent =
  | { type: 'hover-enter'; key: string; triggerKind: TreePreviewTriggerKind }
  | { type: 'hover-leave'; key: string }
  | { type: 'focus'; key: string; triggerKind: TreePreviewTriggerKind }
  | { type: 'blur'; key: string }
  | { type: 'touch'; key: string; triggerKind: TreePreviewTriggerKind }
  | { type: 'card-enter' }
  | { type: 'card-leave' }
  | { type: 'open-elapsed'; key: string }
  | { type: 'close-elapsed'; key: string }
  | { type: 'escape' }
  | { type: 'close'; reason?: 'explicit' | 'offscreen' | 'reset' }
  | { type: 'reset' };

export type TreePreviewMachineEffect =
  | { type: 'schedule-open'; key: string; delay: number }
  | { type: 'cancel-open'; key: string }
  | { type: 'schedule-close'; key: string }
  | { type: 'cancel-close'; key: string }
  | { type: 'escape-close'; key: string; input: TreePreviewInput }
  | { type: 'closed'; key: string; reason: 'elapsed' | 'escape' | 'explicit' | 'offscreen' | 'reset' | 'cancelled' };

export interface TreePreviewTransition {
  state: TreePreviewMachineState;
  effects: TreePreviewMachineEffect[];
}

export const TREE_PREVIEW_OPEN_DELAY_MS = 350;
export const TREE_PREVIEW_CLOSE_DELAY_MS = 350;

export function initialTreePreviewMachine(): TreePreviewMachineState {
  return { name: 'closed', suppression: null };
}

const closed = (suppression: TreePreviewSuppression | null): TreePreviewMachineState => ({ name: 'closed', suppression });
const sameState = (state: TreePreviewMachineState): TreePreviewTransition => ({ state, effects: [] });
const inactive = (session: TreePreviewMachineSession) => !session.hoverActive && !session.focusActive && !session.cardActive;
const visibleSession = (state: TreePreviewMachineState): TreePreviewMachineSession | null => {
  if (state.name === 'open') return state.session;
  if (state.name === 'intent' && state.direction === 'close') return state.session;
  return null;
};

function newSession(key: string, triggerKind: TreePreviewTriggerKind, input: TreePreviewInput, active: 'hover' | 'focus' | 'touch'): TreePreviewMachineSession {
  return {
    key,
    triggerKind,
    input,
    hoverActive: active === 'hover',
    focusActive: active === 'focus',
    cardActive: false,
  };
}

function markSuppression(suppression: TreePreviewSuppression | null, key: string, channel: 'hover' | 'focus', active: boolean): TreePreviewSuppression | null {
  if (!suppression || suppression.key !== key) return suppression;
  const next = {
    ...suppression,
    hoverActive: channel === 'hover' ? active : suppression.hoverActive,
    focusActive: channel === 'focus' ? active : suppression.focusActive,
  };
  return next.hoverActive || next.focusActive ? next : null;
}

function escapeSuppression(session: TreePreviewMachineSession): TreePreviewSuppression | null {
  const next = { key: session.key, hoverActive: session.hoverActive, focusActive: session.focusActive };
  return next.hoverActive || next.focusActive ? next : null;
}

function closeCurrent(state: TreePreviewMachineState, reason: 'escape' | 'explicit' | 'offscreen' | 'reset' | 'cancelled'): TreePreviewTransition {
  const session = state.name === 'closed' ? null : state.session;
  if (!session) return sameState(state);
  const suppression = reason === 'escape' ? (escapeSuppression(session) ?? state.suppression) : state.suppression;
  const effects: TreePreviewMachineEffect[] = [];
  if (state.name === 'intent' && state.direction === 'open') effects.push({ type: 'cancel-open', key: session.key });
  if (state.name === 'intent' && state.direction === 'close') effects.push({ type: 'cancel-close', key: session.key });
  if (reason === 'escape') effects.push({ type: 'escape-close', key: session.key, input: session.input });
  effects.push({ type: 'closed', key: session.key, reason });
  return { state: closed(suppression), effects };
}

function replaceOrActivate(
  state: TreePreviewMachineState,
  key: string,
  triggerKind: TreePreviewTriggerKind,
  input: TreePreviewInput,
  active: 'hover' | 'focus' | 'touch',
): TreePreviewTransition {
  const session = newSession(key, triggerKind, input, active);
  const hadOpenShell = state.name === 'open' || (state.name === 'intent' && state.direction === 'close');
  const hadOpenIntent = state.name === 'intent' && state.direction === 'open';
  const effects: TreePreviewMachineEffect[] = [];
  if (state.name !== 'closed') {
    if (hadOpenIntent) effects.push({ type: 'cancel-open', key: state.session.key });
    if (state.name === 'intent' && state.direction === 'close') effects.push({ type: 'cancel-close', key: state.session.key });
  }
  if (input === 'touch' || hadOpenShell) return { state: { name: 'open', session, suppression: state.suppression }, effects };
  const delay = input === 'keyboard' ? 0 : TREE_PREVIEW_OPEN_DELAY_MS;
  effects.push({ type: 'schedule-open', key, delay });
  return { state: { name: 'intent', direction: 'open', immediate: delay === 0, session, suppression: state.suppression }, effects };
}

function activationBlocked(state: TreePreviewMachineState, key: string): boolean {
  return state.suppression?.key === key;
}

/** 状态迁移。suppress 绑定 trigger key；只有 hover 与 focus 两个持续来源都真正结束，清除后才允许同一触发器重新打开。 */
export function transitionTreePreview(state: TreePreviewMachineState, event: TreePreviewMachineEvent): TreePreviewTransition {
  if (event.type === 'reset') return closeCurrent(state, 'reset');
  if (event.type === 'close') return closeCurrent(state, event.reason ?? 'explicit');
  if (event.type === 'escape') {
    if (state.name === 'closed') return sameState(state);
    return closeCurrent(state, 'escape');
  }

  if (event.type === 'open-elapsed') {
    if (state.name !== 'intent' || state.direction !== 'open' || state.session.key !== event.key) return sameState(state);
    if (state.session.input !== 'touch' && inactive(state.session)) {
      return { state: closed(state.suppression), effects: [{ type: 'closed', key: event.key, reason: 'cancelled' }] };
    }
    return { state: { name: 'open', session: state.session, suppression: state.suppression }, effects: [] };
  }

  if (event.type === 'close-elapsed') {
    if (state.name !== 'intent' || state.direction !== 'close' || state.session.key !== event.key) return sameState(state);
    return { state: closed(state.suppression), effects: [{ type: 'closed', key: event.key, reason: 'elapsed' }] };
  }

  if (event.type === 'card-enter') {
    const session = visibleSession(state);
    if (!session) return sameState(state);
    const nextSession = { ...session, cardActive: true };
    if (state.name === 'intent' && state.direction === 'close') {
      return { state: { name: 'open', session: nextSession, suppression: state.suppression }, effects: [{ type: 'cancel-close', key: session.key }] };
    }
    if (state.name === 'open') return { state: { ...state, session: nextSession }, effects: [] };
    return sameState(state);
  }

  if (event.type === 'card-leave') {
    const session = visibleSession(state);
    if (!session) return sameState(state);
    const nextSession = { ...session, cardActive: false };
    if (session.input === 'touch' || !inactive(nextSession)) {
      if (state.name === 'open') return { state: { ...state, session: nextSession }, effects: [] };
      if (state.name === 'intent' && state.direction === 'close') return { state: { ...state, session: nextSession }, effects: [] };
      return sameState(state);
    }
    if (state.name === 'open') {
      return {
        state: { name: 'intent', direction: 'close', immediate: false, session: nextSession, suppression: state.suppression },
        effects: [{ type: 'schedule-close', key: session.key }],
      };
    }
    return sameState(state);
  }

  if (event.type === 'hover-enter' || event.type === 'focus' || event.type === 'touch') {
    const channel = event.type === 'hover-enter' ? 'hover' : event.type === 'focus' ? 'focus' : null;
    const suppression = channel ? markSuppression(state.suppression, event.key, channel, true) : state.suppression;
    const base = state.name === 'closed' ? closed(suppression) : ({ ...state, suppression } as TreePreviewMachineState);
    if (activationBlocked(base, event.key)) return { state: base, effects: [] };

    const input: TreePreviewInput = event.type === 'hover-enter' ? 'mouse' : event.type === 'focus' ? 'keyboard' : 'touch';
    const active = event.type === 'hover-enter' ? 'hover' : event.type === 'focus' ? 'focus' : 'touch';
    const current = base.name === 'closed' ? null : base.session;
    if (!current || current.key !== event.key) return replaceOrActivate(base, event.key, event.triggerKind, input, active);

    const nextSession = {
      ...current,
      hoverActive: active === 'hover' ? true : current.hoverActive,
      focusActive: active === 'focus' ? true : current.focusActive,
    };
    if (input === 'touch') return { state: { name: 'open', session: { ...nextSession, input: 'touch' }, suppression: base.suppression }, effects: [] };
    if (base.name === 'intent' && base.direction === 'close') {
      return { state: { name: 'open', session: nextSession, suppression: base.suppression }, effects: [{ type: 'cancel-close', key: current.key }] };
    }
    if (base.name === 'intent' && base.direction === 'open') {
      if (active === 'focus' && !base.immediate) {
        return {
          state: { ...base, immediate: true, session: nextSession },
          effects: [
            { type: 'cancel-open', key: current.key },
            { type: 'schedule-open', key: current.key, delay: 0 },
          ],
        };
      }
      return { state: { ...base, session: nextSession }, effects: [] };
    }
    if (base.name === 'open') return { state: { ...base, session: nextSession }, effects: [] };
    return sameState(base);
  }

  const channel = event.type === 'hover-leave' ? 'hover' : 'focus';
  const suppression = markSuppression(state.suppression, event.key, channel, false);
  const base = state.name === 'closed' ? closed(suppression) : ({ ...state, suppression } as TreePreviewMachineState);
  const current = base.name === 'closed' ? null : base.session;
  if (!current || current.key !== event.key) return { state: base, effects: [] };
  const nextSession = {
    ...current,
    hoverActive: channel === 'hover' ? false : current.hoverActive,
    focusActive: channel === 'focus' ? false : current.focusActive,
  };
  if (current.input === 'touch') {
    if (base.name === 'open') return { state: { ...base, session: nextSession }, effects: [] };
    if (base.name === 'intent') return { state: { ...base, session: nextSession }, effects: [] };
    return { state: base, effects: [] };
  }
  if (base.name === 'intent' && base.direction === 'open') {
    if (inactive(nextSession)) {
      return {
        state: closed(base.suppression),
        effects: [
          { type: 'cancel-open', key: current.key },
          { type: 'closed', key: current.key, reason: 'cancelled' },
        ],
      };
    }
    return { state: { ...base, session: nextSession }, effects: [] };
  }
  if (base.name === 'open' && inactive(nextSession)) {
    return {
      state: { name: 'intent', direction: 'close', immediate: false, session: nextSession, suppression: base.suppression },
      effects: [{ type: 'schedule-close', key: current.key }],
    };
  }
  if (base.name === 'open') return { state: { ...base, session: nextSession }, effects: [] };
  if (base.name === 'intent' && base.direction === 'close') return { state: { ...base, session: nextSession }, effects: [] };
  return { state: base, effects: [] };
}

export function treePreviewVisibleSession(state: TreePreviewMachineState): TreePreviewMachineSession | null {
  return visibleSession(state);
}
