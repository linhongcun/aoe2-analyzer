/**
 * 沙盘方案阅读层对下游计时跟练暴露的受控只读/协作桥接工厂。
 * 严守边界：不包含任何计时跟练状态、时钟或确认逻辑，仅做只读订阅与受控动作转发。
 */
import type {
  SandboxBridgeInteractionEvent,
  SandboxOrderedStepItem,
  SandboxReadingBridge,
  SandboxReadingSnapshot,
  SandboxReadingTab,
} from '../../../domain/sandboxTimelineContract';

export interface SandboxReadingBridgeController {
  readonly getSnapshot: () => SandboxReadingSnapshot;
  readonly getOrderedSteps: () => readonly SandboxOrderedStepItem[];
  readonly pausePreview: (reason: 'external_practice') => void;
  readonly setActiveTab: (tab: SandboxReadingTab) => void;
  readonly revealStepRowWithoutSelecting: (stepIndex: number) => void;
}

export interface ManagedSandboxReadingBridge {
  readonly bridge: SandboxReadingBridge;
  readonly bindController: (next: SandboxReadingBridgeController) => void;
  readonly notifySnapshot: (snap: SandboxReadingSnapshot) => void;
  readonly emitInteraction: (ev: SandboxBridgeInteractionEvent) => void;
}

export function createSandboxReadingBridge(initialController: SandboxReadingBridgeController): ManagedSandboxReadingBridge {
  let controller = initialController;
  const snapListeners = new Set<(snap: SandboxReadingSnapshot) => void>();
  const interactionListeners = new Set<(ev: SandboxBridgeInteractionEvent) => void>();

  const bridge: SandboxReadingBridge = {
    getSnapshot: () => controller.getSnapshot(),
    getOrderedSteps: () => controller.getOrderedSteps(),
    subscribe: (listener) => {
      snapListeners.add(listener);
      return () => {
        snapListeners.delete(listener);
      };
    },
    pausePreview: (reason) => {
      controller.pausePreview(reason);
    },
    setActiveTab: (tab) => {
      controller.setActiveTab(tab);
    },
    revealStepRowWithoutSelecting: (stepIndex) => {
      controller.revealStepRowWithoutSelecting(stepIndex);
    },
    onInteractionEvent: (listener) => {
      interactionListeners.add(listener);
      return () => {
        interactionListeners.delete(listener);
      };
    },
  };

  return {
    bridge,
    bindController(next) {
      controller = next;
    },
    notifySnapshot(snap) {
      for (const listener of snapListeners) listener(snap);
    },
    emitInteraction(ev) {
      for (const listener of interactionListeners) listener(ev);
    },
  };
}
