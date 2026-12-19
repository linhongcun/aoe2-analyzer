export interface CompactJsonOptions {
  trailingNewline?: boolean;
}

export interface HybridJsonOptions {
  sortKeys?: boolean;
  maxWidth?: number;
  maxLeafKeys?: number;
  trailingNewline?: boolean;
}

export function formatCompactJson(value: unknown, options?: CompactJsonOptions): string;
export function formatHybridJson(value: unknown, options?: HybridJsonOptions): string;
