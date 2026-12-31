#!/usr/bin/env node
/**
 * 试点 JSON Schema → TypeScript `.d.ts` 确定性生成与漂移校验脚本（Issue 2719）。
 * 仅用于开发期类型契约生成，不替代构建期 `ajv` 校验，也不引入任何运行时依赖。
 *
 * 用法：
 *   node scripts/gen-schema-types.mjs [--root <dir>]          # 生成并写入试点 .d.ts
 *   node scripts/gen-schema-types.mjs --check [--root <dir>]  # 校验现有 .d.ts 是否与 Schema 同步
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { compile } from 'json-schema-to-typescript';
import { isDirectRun, readJson, reportErrors } from './lib/fs-walk.mjs';

export const PILOT_SCHEMAS = Object.freeze([
  Object.freeze({
    schema: 'data/schemas/data-relic-income.json',
    out: 'src/data/generated/relicIncome.schema.d.ts',
  }),
  Object.freeze({
    schema: 'data/schemas/data-map-models.json',
    out: 'src/data/generated/mapModels.schema.d.ts',
  }),
]);

/**
 * json-schema-to-typescript@16.0.0 目标方言为 JSON Schema Draft-04/07：
 * 1) 将 Draft 2020-12 的 `prefixItems`（+ `items: false` / schema）转为 Draft-07 元组写法，避免静默退化为 `never[]`。
 * 2) 剔除 `allOf` 内仅含 `if`/`then`/`else` 的纯条件校验子句（工具无法表达条件约束，否则会把宿主对象复制为 `T & T`）。
 * 仅在内存中归一化，不修改源 Schema JSON。
 */
export function normalizeDraft2020Schema(node) {
  if (!node || typeof node !== 'object') return node;
  if (Array.isArray(node)) return node.map(normalizeDraft2020Schema);
  const hasPrefixItems = Array.isArray(node.prefixItems);
  const out = {};
  for (const [key, value] of Object.entries(node)) {
    if (key === 'prefixItems') continue;
    if (hasPrefixItems && key === 'items') continue;
    if (key === 'allOf' && Array.isArray(value)) {
      const kept = value.filter((entry) => {
        if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return true;
        const keys = Object.keys(entry);
        return !(keys.includes('if') && keys.every((entryKey) => entryKey === 'if' || entryKey === 'then' || entryKey === 'else'));
      });
      if (kept.length > 0) out[key] = kept.map(normalizeDraft2020Schema);
      continue;
    }
    out[key] = normalizeDraft2020Schema(value);
  }
  if (hasPrefixItems) {
    out.items = node.prefixItems.map(normalizeDraft2020Schema);
    if (node.items === false) out.additionalItems = false;
    else if (node.items && typeof node.items === 'object') out.additionalItems = normalizeDraft2020Schema(node.items);
  }
  return out;
}

function buildBanner(schemaRel) {
  return [
    '/**',
    ` * Auto-generated from ${schemaRel} by scripts/gen-schema-types.mjs.`,
    ' * Do not edit manually; run `npm run schema:types` to regenerate.',
    ' */',
  ].join('\n');
}

function loadPrettierStyle(root) {
  const rcPath = join(root, '.prettierrc.json');
  if (existsSync(rcPath)) return readJson(rcPath);
  return { singleQuote: true, printWidth: 160, semi: true, trailingComma: 'all' };
}

/** @returns {Promise<{schema: string, out: string, content: string}[]>} */
export async function generateSchemaTypes({ root = process.cwd(), entries = PILOT_SCHEMAS, write = false } = {}) {
  const rootDir = resolve(root);
  const style = loadPrettierStyle(rootDir);
  const results = [];
  for (const entry of entries) {
    const schemaAbs = join(rootDir, entry.schema);
    const outAbs = join(rootDir, entry.out);
    const rawSchema = readJson(schemaAbs);
    const normalized = normalizeDraft2020Schema(rawSchema);
    const content = await compile(normalized, entry.schema, {
      cwd: dirname(schemaAbs),
      bannerComment: buildBanner(entry.schema),
      style,
      additionalProperties: false,
      strictIndexSignatures: false,
      $refOptions: { resolve: { http: false } },
    });
    if (write) {
      mkdirSync(dirname(outAbs), { recursive: true });
      writeFileSync(outAbs, content, 'utf8');
    }
    results.push({ schema: entry.schema, out: entry.out, content });
  }
  return results;
}

/** @returns {Promise<{ok: boolean, drifted: string[]}>} */
export async function checkSchemaTypes({ root = process.cwd(), entries = PILOT_SCHEMAS } = {}) {
  const rootDir = resolve(root);
  const generated = await generateSchemaTypes({ root: rootDir, entries, write: false });
  const drifted = [];
  for (const item of generated) {
    const outAbs = join(rootDir, item.out);
    if (!existsSync(outAbs)) {
      drifted.push(`${item.out}（文件缺失，来源 ${item.schema}）`);
      continue;
    }
    const existing = readFileSync(outAbs, 'utf8');
    if (existing !== item.content) {
      drifted.push(`${item.out}（与 ${item.schema} 生成结果不一致）`);
    }
  }
  return { ok: drifted.length === 0, drifted };
}

function parseArgs(argv) {
  let root = process.cwd();
  let check = false;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--check') check = true;
    else if (arg === '--root') {
      const value = argv[++i];
      if (!value) throw new Error('--root 需要目录参数');
      root = resolve(value);
    } else if (arg.startsWith('--root=')) root = resolve(arg.slice('--root='.length));
    else throw new Error(`未知参数：${arg}`);
  }
  return { root, check };
}

async function main(argv = process.argv.slice(2)) {
  let opts;
  try {
    opts = parseArgs(argv);
  } catch (error) {
    console.error(`参数错误：${error.message}`);
    console.error('用法：node scripts/gen-schema-types.mjs [--check] [--root <dir>]');
    return 2;
  }
  try {
    if (opts.check) {
      const { drifted } = await checkSchemaTypes({ root: opts.root });
      return reportErrors(drifted, {
        failHeader: 'Schema TS 类型漂移检查失败，请运行 npm run schema:types 重新生成：',
        okMessage: `Schema TS 类型检查通过：${PILOT_SCHEMAS.length} 份试点文件与源 Schema 完全一致。`,
      });
    }
    const generated = await generateSchemaTypes({ root: opts.root, write: true });
    for (const item of generated) {
      console.log(`已生成 ${item.out} ← ${item.schema}（${item.content.split('\n').length - 1} 行）`);
    }
    return 0;
  } catch (error) {
    console.error(`Schema TS 类型生成失败：${error.message}`);
    return 1;
  }
}

if (isDirectRun(import.meta.url)) {
  process.exitCode = await main();
}
