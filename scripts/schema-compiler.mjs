import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import Ajv2020 from 'ajv/dist/2020.js';
import { publicFormats } from '../src/content/schema/policy.mjs';

export const SCHEMA_DIRECTORY = resolve(dirname(fileURLToPath(import.meta.url)), '../data/schemas');
export const SCHEMA_ID_BASE = 'https://linhongcun.github.io/aoe2-analyzer/schema/';

/** Synchronous build-time validators never coerce, remove, default or otherwise mutate data. */
export function createSchemaCompiler({ schemaFiles } = {}) {
  const ajv = new Ajv2020({
    strict: true,
    allowUnionTypes: true,
    inlineRefs: false,
    allErrors: true,
    coerceTypes: false,
    removeAdditional: false,
    useDefaults: false,
  });
  for (const [name, format] of Object.entries(publicFormats)) ajv.addFormat(name, format);
  const files =
    schemaFiles ??
    readdirSync(SCHEMA_DIRECTORY)
      .filter((file) => file.endsWith('.json'))
      .sort();
  for (const file of files) {
    const schema = JSON.parse(readFileSync(join(SCHEMA_DIRECTORY, file), 'utf8'));
    if (schema.$async) throw new Error(`Async JSON schema is not supported: ${file}`);
    ajv.addSchema(schema);
  }
  return ajv;
}
