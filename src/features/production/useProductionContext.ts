import { useEffect, useState } from 'react';
import { coreCache, loadCore, loadTrees, treesCache } from '../../data';
import type { ProductionContext } from '../../domain/production';
import { handleDynamicImportError } from '../../shared/utils/chunkRecoveryBrowser';

export function useProductionContext() {
  const [context, setContext] = useState<ProductionContext | null>(() => (coreCache && treesCache ? { core: coreCache, trees: treesCache } : null));
  const [error, setError] = useState(false);
  useEffect(() => {
    if (context) return;
    let active = true;
    void Promise.all([loadCore(), loadTrees()]).then(
      ([core, trees]) => {
        if (active) setContext({ core, trees });
      },
      (err: unknown) => {
        if (active) handleDynamicImportError(err, () => active && setError(true), { shouldProceed: () => active });
      },
    );
    return () => {
      active = false;
    };
  }, [context]);
  return { context, error };
}
