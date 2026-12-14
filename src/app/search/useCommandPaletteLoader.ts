import { useCallback, useEffect, useRef, useState } from 'react';
import { handleDynamicImportError } from '../../shared/utils/chunkRecoveryBrowser';

export type CommandPaletteBodyComponent = typeof import('../../features/search/components/CommandPalette').default;

export type PaletteChunkState =
  | { status: 'idle'; Component: null }
  | { status: 'loading'; Component: null }
  | { status: 'ready'; Component: CommandPaletteBodyComponent }
  | { status: 'error'; Component: null };

type LoadReason = 'preload' | 'open' | 'retry';

let cachedModule: CommandPaletteBodyComponent | null = null;
let inflight: Promise<CommandPaletteBodyComponent> | null = null;

function importCommandPaletteBody(): Promise<CommandPaletteBodyComponent> {
  if (cachedModule) return Promise.resolve(cachedModule);
  if (inflight) return inflight;
  inflight = import('../../features/search/components/CommandPalette').then(
    (mod) => {
      cachedModule = mod.default;
      inflight = null;
      return mod.default;
    },
    (error: unknown) => {
      inflight = null;
      throw error;
    },
  );
  return inflight;
}

/** L1 搜索面板分包加载器：失败不清空成功缓存，重试会发起新的动态导入。 */
export function useCommandPaletteLoader(active: boolean) {
  const [state, setState] = useState<PaletteChunkState>(() =>
    cachedModule ? { status: 'ready', Component: cachedModule } : { status: 'idle', Component: null },
  );
  const mounted = useRef(false);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const start = useCallback(
    (reason: LoadReason) => {
      if (cachedModule) {
        setState({ status: 'ready', Component: cachedModule });
        return;
      }
      if (active || reason !== 'preload') setState({ status: 'loading', Component: null });
      void importCommandPaletteBody().then(
        (Component) => {
          if (mounted.current) setState({ status: 'ready', Component });
        },
        (error: unknown) => {
          if (reason === 'preload' && !active) {
            if (mounted.current) setState((current) => (current.status === 'ready' ? current : { status: 'idle', Component: null }));
            return;
          }
          handleDynamicImportError(
            error,
            () => {
              if (mounted.current) setState({ status: 'error', Component: null });
            },
            { manual: reason === 'retry', shouldProceed: () => mounted.current && active },
          );
        },
      );
    },
    [active],
  );

  useEffect(() => {
    if (!active) return;
    const frame = requestAnimationFrame(() => start('open'));
    return () => cancelAnimationFrame(frame);
  }, [active, start]);

  const preload = useCallback(() => start('preload'), [start]);
  const retry = useCallback(() => start('retry'), [start]);

  return { state, preload, retry };
}
