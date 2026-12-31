export interface SchemaTypeEntry {
  readonly schema: string;
  readonly out: string;
}

export interface GeneratedSchemaType {
  schema: string;
  out: string;
  content: string;
}

export const PILOT_SCHEMAS: readonly [SchemaTypeEntry, SchemaTypeEntry];

export function normalizeDraft2020Schema(node: unknown): unknown;

export function generateSchemaTypes(options?: { root?: string; entries?: readonly SchemaTypeEntry[]; write?: boolean }): Promise<GeneratedSchemaType[]>;

export function checkSchemaTypes(options?: { root?: string; entries?: readonly SchemaTypeEntry[] }): Promise<{ ok: boolean; drifted: string[] }>;
