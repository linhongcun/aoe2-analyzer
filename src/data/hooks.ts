import { useEffect, useState } from 'react';
import { coreCache, loadCore, loadTrees, treesCache, type Core } from './index';
import type { Trees } from '../domain/types';

interface ResourceState<T> {
  value: T | null;
  error: unknown;
}

function useAsyncResource<T>(cached: T | null, load: () => Promise<T>, blocking: boolean): T | null {
  const [state, setState] = useState<ResourceState<T>>(() => ({ value: cached, error: null }));
  useEffect(() => {
    if (state.value) return;
    let alive = true;
    load().then(
      (value) => {
        if (alive) setState({ value, error: null });
      },
      (error) => {
        if (alive) setState({ value: null, error });
      },
    );
    return () => {
      alive = false;
    };
  }, [load, state.value]);
  if (blocking && state.error) throw state.error;
  return state.value;
}

export function useCore(opts: { blocking?: boolean } = {}): Core | null {
  return useAsyncResource(coreCache, loadCore, opts.blocking === true);
}
export function useTrees(opts: { blocking?: boolean } = {}): Trees | null {
  return useAsyncResource(treesCache, loadTrees, opts.blocking === true);
}
