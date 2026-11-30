import { useLayoutEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { readProductionDrafts, syncProductionControlledArrival, type ProductionDrafts } from './productionDrafts';

/** Settle every production arrival, including supply/error pages, before another input can run. */
export function useProductionMigration() {
  const location = useLocation();
  const [migration, setMigration] = useState<ProductionDrafts['lastContextChange']>();
  const settled = useRef<typeof location>();
  useLayoutEffect(() => {
    if (settled.current === location) return;
    settled.current = location;
    syncProductionControlledArrival(location.search);
    setMigration(readProductionDrafts().lastContextChange);
  }, [location]);
  return migration;
}
