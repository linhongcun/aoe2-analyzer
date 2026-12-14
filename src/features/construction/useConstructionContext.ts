import { useCallback, useEffect, useState } from 'react';
import { coreCache, loadCore, loadTrees, treesCache } from '../../data';
import type { ConstructionContext } from '../../domain/construction';
import { handleDynamicImportError } from '../../shared/utils/chunkRecoveryBrowser';

export function useConstructionContext() {
  const [context, setContext] = useState<ConstructionContext | null>(() =>
    coreCache && treesCache ? { core: coreCache, trees: treesCache } : null,
  );
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (context) return;
    let active = true;
    void Promise.all([loadCore(), loadTrees()]).then(
      ([core, trees]) => {
        if (active) {
          setError(false);
          setContext({ core, trees });
        }
      },
      (err: unknown) => {
        if (active) handleDynamicImportError(err, () => active && setError(true), { shouldProceed: () => active });
      },
    );
    return () => {
      active = false;
    };
  }, [context, attempt]);

  const retry = useCallback(() => {
    setError(false);
    setAttempt((n) => n + 1);
  }, []);

  return { context, error, retry };
}
