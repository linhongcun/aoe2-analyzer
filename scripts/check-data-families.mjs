#!/usr/bin/env node
/**
 * 数据族索引静态检查。
 * 校验「文件 → 生成器 → pin → 复现命令 → 测试 → 审计状态」完整且无未登记文件。
 * 用法：node scripts/check-data-families.mjs [--root <dir>]
 */
import { existsSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { DATA_CHECKS } from './ci-commands.mjs';
import { isDirectRun, readJson } from './lib/fs-walk.mjs';

const AUDIT_STATUS = new Set(['reproduced-by-check', 'audit-doc-check', 'manual-input']);
const readRel = (root, rel) => readJson(join(root, rel));
const exists = (root, rel) => existsSync(join(root, rel));

function metaFacts(meta = {}) {
  const dat = meta.sources?.find?.((entry) => entry.id === 'DAT');
  const source = typeof meta.source === 'string' ? meta.source : '';
  const sourceCommit = /@([0-9a-f]{7,40})\b/u.exec(source)?.[1];
  return {
    generatedBy: meta.generatedBy ?? meta.generated_by,
    patch: meta.patch ?? dat?.patch,
    commit: meta.commit ?? meta.datCommit ?? meta.dat?.commit ?? meta.datSource?.commit ?? dat?.commit ?? sourceCommit,
    sha256: meta.sha256 ?? meta.datSha256 ?? meta.dat?.sha256 ?? dat?.sha256,
  };
}

function checkEntry(root, entry, pins, ciCommands, errors) {
  const label = entry.file;
  if (typeof entry.file !== 'string' || !/^data\/(?:game|content)\//u.test(entry.file))
    errors.push(`${label}: file 必须是 data/game/ 或 data/content/ 下的路径`);
  else if (!exists(root, entry.file)) errors.push(`${label}: 文件不存在`);
  if (typeof entry.generator !== 'string' && entry.generator !== null) errors.push(`${label}: generator 必须是路径或 null`);
  if (typeof entry.generator === 'string' && !exists(root, entry.generator)) errors.push(`${label}: generator 不存在：${entry.generator}`);
  if (!['dat', 'manual', 'bounded'].includes(entry.pin)) errors.push(`${label}: pin 必须是 dat、manual 或 bounded`);
  if (!AUDIT_STATUS.has(entry.auditStatus)) errors.push(`${label}: auditStatus 未知：${entry.auditStatus}`);
  if (!Array.isArray(entry.tests) || entry.tests.length === 0) errors.push(`${label}: tests 不能为空`);
  else
    for (const test of entry.tests)
      if (typeof test !== 'string' || !/^tests\/.*(?:\.test\.ts|test_[^/]+\.py)$/u.test(test) || !exists(root, test))
        errors.push(`${label}: 测试不存在或不是测试文件：${test}`);
  if (!Array.isArray(entry.check)) errors.push(`${label}: check 必须是数组`);
  else {
    if (['dat', 'bounded'].includes(entry.pin) && entry.check.length === 0) errors.push(`${label}: 生成条目至少需要一条 check 命令`);
    for (const command of entry.check) {
      if (typeof command !== 'string' || !command.trim()) {
        errors.push(`${label}: check 命令为空`);
        continue;
      }
      if (!ciCommands.has(command)) errors.push(`${label}: check 命令未出现在 ci-commands.mjs：${command}`);
      for (const match of command.matchAll(/scripts\/[\w./-]+\.(?:py|ts|mjs)/gu))
        if (!exists(root, match[0])) errors.push(`${label}: check 引用不存在的脚本：${match[0]}`);
    }
  }
  if (entry.pin === 'bounded') {
    if (typeof entry.generator !== 'string' || entry.auditStatus !== 'reproduced-by-check')
      errors.push(`${label}: bounded 条目需要生成器和 reproduced-by-check 状态`);
    if (
      !Array.isArray(entry.inputs) ||
      !entry.inputs.length ||
      entry.inputs.some((file) => typeof file !== 'string' || !file.startsWith('data/sources/') || !exists(root, file))
    )
      errors.push(`${label}: bounded 输入证据缺失`);
    if (typeof entry.audit !== 'string' || !entry.audit.startsWith('data/reports/') || !exists(root, entry.audit)) errors.push(`${label}: bounded 审计缺失`);
    return;
  }
  if (entry.pin === 'manual') {
    if (entry.generator !== null) errors.push(`${label}: manual 条目的 generator 必须为 null`);
    if (entry.auditStatus !== 'manual-input') errors.push(`${label}: manual 条目的 auditStatus 必须是 manual-input`);
    if (exists(root, entry.file) && metaFacts(readRel(root, entry.file).meta).generatedBy) errors.push(`${label}: manual 条目不应带 meta 生成器`);
    return;
  }
  if (!exists(root, entry.file)) return;
  const facts = metaFacts(readRel(root, entry.file).meta);
  if (facts.generatedBy !== entry.generator) errors.push(`${label}: meta 生成器为 ${facts.generatedBy ?? '缺失'}，索引为 ${entry.generator}`);
  const patch = facts.patch == null ? '' : String(facts.patch);
  if (!new RegExp(`(^|\\D)${pins.patch.build}(\\D|$)`, 'u').test(patch)) errors.push(`${label}: meta.patch 未包含当前 build ${pins.patch.build}`);
  if (facts.commit && !(pins.sources.dat.commit.startsWith(facts.commit) || facts.commit.startsWith(pins.sources.dat.commit)))
    errors.push(`${label}: meta commit ${facts.commit} 与 data_sources.dat 不一致`);
  if (facts.sha256 && facts.sha256 !== pins.sources.dat.sha256) errors.push(`${label}: meta sha256 与 data_sources.dat 不一致`);
}

export function checkDataFamilies(root = process.cwd()) {
  const errors = [];
  const registry = readRel(root, 'data/sources/data-families.json');
  const pins = readRel(root, 'data/sources/data_sources.json');
  const ciCommands = new Set(DATA_CHECKS.map(([, command, args]) => [command, ...args].join(' ')));
  if (!Array.isArray(registry.families) || registry.families.length === 0) return { files: [], errors: ['families 不能为空'] };
  const seen = new Set();
  for (const entry of registry.families) {
    if (!entry || typeof entry !== 'object' || typeof entry.file !== 'string') {
      errors.push(`条目格式无效：${JSON.stringify(entry)}`);
      continue;
    }
    if (seen.has(entry.file)) errors.push(`${entry.file}: 重复登记`);
    seen.add(entry.file);
    checkEntry(root, entry, pins, ciCommands, errors);
  }
  if (!seen.has('data/game/garrison_hosts.json')) errors.push('缺少手工输入登记：data/game/garrison_hosts.json');
  for (const file of readdirSync(join(root, 'data/game')).filter((f) => f.endsWith('.json'))) {
    const rel = `data/game/${file}`;
    const data = readRel(root, rel);
    const generatedBy = data?.meta?.generatedBy ?? data?.meta?.generated_by;
    if (generatedBy && !seen.has(rel)) errors.push(`${rel}: 带生成器但未登记（${generatedBy}）`);
  }
  return { files: [...seen].sort(), errors };
}

export function main(args = process.argv.slice(2)) {
  let root = process.cwd();
  if (args.length) {
    if (args.length !== 2 || args[0] !== '--root' || !args[1]) throw new Error('Usage: check-data-families.mjs [--root directory]');
    root = resolve(args[1]);
  }
  const result = checkDataFamilies(root);
  for (const error of result.errors) console.error(`[error] ${error}`);
  console.log(`数据族索引：${result.files.length} 条，${result.errors.length} 个错误`);
  return result.errors.length ? 1 : 0;
}

if (isDirectRun(import.meta.url)) {
  try {
    process.exitCode = main();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
