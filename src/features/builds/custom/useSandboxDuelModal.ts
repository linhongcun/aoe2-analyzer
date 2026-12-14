/**
 * 沙盘导出至单位 PK 弹层的开关、初始时刻与触发焦点回焦状态钩子（issue 1959）。
 */
import { useCallback, useState } from 'react';

export type SandboxDuelOpenSource = 'current' | 'endpoint';

export interface SandboxDuelModalState {
  readonly open: boolean;
  readonly initialSec?: number;
  readonly openSource: SandboxDuelOpenSource;
  readonly triggerEl: HTMLElement | null;
}

export function useSandboxDuelModal() {
  const [state, setState] = useState<SandboxDuelModalState>({ open: false, initialSec: undefined, openSource: 'current', triggerEl: null });

  const openAt = useCallback((el: HTMLElement | null, sec?: number, openSource: SandboxDuelOpenSource = 'current') => {
    setState({ open: true, initialSec: sec, openSource, triggerEl: el });
  }, []);

  const close = useCallback((restoreFocus: boolean) => {
    setState((prev) => {
      if (restoreFocus && prev.triggerEl && prev.triggerEl.isConnected) {
        const target = prev.triggerEl;
        requestAnimationFrame(() => target.focus({ preventScroll: true }));
      }
      return { open: false, initialSec: undefined, openSource: 'current', triggerEl: null };
    });
  }, []);

  return {
    open: state.open,
    openAt,
    close,
    modalProps: {
      open: state.open,
      initialSec: state.initialSec,
      openSource: state.openSource,
      triggerEl: state.triggerEl,
      onClose: close,
    },
  };
}
