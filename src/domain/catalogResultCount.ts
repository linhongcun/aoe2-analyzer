export interface CatalogResultSecondary {
  readonly count: number;
  readonly unit: string;
}

export interface CatalogResultStatus {
  readonly kind: 'status';
  readonly label: string;
  readonly detail?: string;
}

export interface CatalogResultNumeric {
  readonly kind: 'count';
  readonly matched: number;
  readonly total: number;
  readonly unit: string;
  readonly filtered: boolean;
  readonly secondary?: CatalogResultSecondary;
}

export type CatalogResultState = CatalogResultStatus | CatalogResultNumeric;

export function isCatalogResultZero(state: CatalogResultState): boolean {
  if (state.kind !== 'count') return false;
  return state.filtered ? state.matched === 0 : state.total === 0;
}

export function formatCatalogResultText(state: CatalogResultState): string {
  if (state.kind === 'status') {
    return state.detail ? `${state.label} ${state.detail}` : state.label;
  }
  const extra = state.secondary ? ` · ${state.secondary.count} ${state.secondary.unit}` : '';
  if (!state.filtered) {
    return `共 ${state.total} ${state.unit}${extra}`;
  }
  return `${state.matched} / ${state.total} ${state.unit}${extra}`;
}
