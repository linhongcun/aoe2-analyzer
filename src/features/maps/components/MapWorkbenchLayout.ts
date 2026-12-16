import type { ReactNode } from 'react';

export interface MapWorkbenchLayoutSlots {
  readonly spatial: ReactNode;
  readonly rest: ReactNode;
}

export type MapWorkbenchLayoutRenderer = (slots: MapWorkbenchLayoutSlots) => ReactNode;

export type MapSpatialRenderer = (topology: ReactNode, panel: ReactNode, variant: 'closed' | 'open' | 'forest' | 'nomad') => ReactNode;
