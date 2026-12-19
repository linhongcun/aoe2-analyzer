#!/usr/bin/env node
/**
 * 文档与数据的边界：Markdown 只给人看，机器读 JSON。
 * 只读；`npm run lint` 调用。
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { isDirectRun, reportErrors } from './lib/fs-walk.mjs';

export const MARKDOWN_HOMES = Object.freeze(['docs/', 'role/', '.github/']);
export const ROOT_MARKDOWN = Object.freeze(['README.md', 'AGENTS.md', 'CONTRIBUTING.md', 'CHANGELOG.md']);
/** 任何代码都可以读的 Markdown。 */
export const READABLE = Object.freeze(['CHANGELOG.md']);
/** 可以读 Markdown 的代码文件，以及理由。 */
export const READERS = Object.freeze({
  'scripts/check-docs-boundary.mjs': '本检查',
  'scripts/effects_audit.ts': '--check 把重新排版的结果与 docs/reports/EFFECTS-AUDIT.md 整份比对',
  'scripts/patch_notes.py': '--check 把重新排版的结果与 docs/patch-notes/<补丁号>.md 比对',
  'tests/unit/dataIntegrityAndArchitecture.test.ts': '本检查的测试样例',
});

const CODE = /\.(?:ts|tsx|mts|mjs|cjs|js|py)$/;
const CODE_ROOTS = ['scripts/', 'tests/', 'src/'];
const IMAGE = /\.(?:png|jpe?g|webp|gif|svg|avif|ico)$/i;
const IMAGE_HOMES = ['public/img/', 'src/shared/assets/civ-backgrounds/', 'tests/e2e/__baselines__/'];
const IMAGE_FILES = ['public/favicon.svg'];
const READ_CALL = /\b(?:readFileSync|readFile|read_text|read_bytes|open|read|text|load)\s*\(|git\(\s*['"]show['"]/;
const LITERAL = /(['"`])((?:(?!\1)[^\\\n])*?\.md)\1/g;
const HOLDER = /(?:^|\s)([A-Za-z_$][\w$]*)\s*(?::\s*[\w.[\]<>| ]+)?=\s*['"`][^'"`]*\.md['"`]/;
const LOOP = /\bfor\s*\(?\s*(?:const|let|var)?\s*([A-Za-z_$][\w$]*)\s+(?:of|in)\s*[[(]\s*['"`]/;
const isUrl = (value) => /^[a-z]+:\/\//i.test(value) || value.includes('/blob/');
const escape = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const isCode = (path) => CODE.test(path) && (CODE_ROOTS.some((root) => path.startsWith(root)) || !path.includes('/'));

/** @param {readonly string[]} files @returns {string[]} */
export function misplaced(files) {
  const problems = [];
  for (const path of files) {
    if (IMAGE.test(path) && !IMAGE_FILES.includes(path) && !IMAGE_HOMES.some((home) => path.startsWith(home))) {
      problems.push(`${path}：仓库图片只允许放在 ${IMAGE_HOMES.join('、')}，或使用 ${IMAGE_FILES.join('、')}。Issue 图片请用 GitHub Issue 原生附件嵌入原 Issue 正文。`);
    } else if (path.startsWith('docs/design/')) {
      problems.push(`${path}：docs/design/ 已退役，体验设计原则与交接统一维护在 role/experience-design.md，Issue 图片请使用 GitHub Issue 原生附件。`);
    } else if (path.endsWith('.md') && !ROOT_MARKDOWN.includes(path) && !MARKDOWN_HOMES.some((home) => path.startsWith(home)))
      problems.push(`${path}：Markdown 只能放在 docs/（或 role/、.github/、根目录四份约定文件）`);
    else if (path.startsWith('data/') && !path.endsWith('.json')) problems.push(`${path}：data/ 只放 .json`);
  }
  return problems;
}

/** @param {string} path @param {string} source @returns {string[]} */
export function markdownReads(path, source) {
  if (path in READERS) return [];
  const lines = source.split('\n');
  const problems = [];
  const held = new Map();
  lines.forEach((line, index) => {
    const targets = [...line.matchAll(LITERAL)]
      .map((match) => match[2] ?? '')
      .filter((value) => !isUrl(value) && !READABLE.some((file) => value === file || (/[/:]$/.test(value.slice(0, -file.length)) && value.endsWith(file))));
    if (!targets.length) return;
    if (READ_CALL.test(line)) problems.push(`${path}:${index + 1} 读取 ${targets[0]}`);
    const holder = HOLDER.exec(line)?.[1] ?? LOOP.exec(line)?.[1];
    if (holder) held.set(holder, { target: targets[0], line: index + 1 });
  });
  for (const [holder, { target, line }] of held) {
    const use = new RegExp(`(?:${READ_CALL.source})[^\\n]*\\b${escape(holder)}\\b|\\b${escape(holder)}\\b[^\\n]*\\.read_(?:text|bytes)\\(`);
    const at = lines.findIndex((text, index) => index + 1 !== line && use.test(text));
    if (at >= 0) problems.push(`${path}:${at + 1} 读取 ${target}（经第 ${line} 行的 ${holder}）`);
  }
  return problems;
}

/** @param {{root?: string, files?: readonly string[], read?: (path: string) => string}} [options] @returns {string[]} */
export function checkDocsBoundary(options = {}) {
  const root = options.root ?? process.cwd();
  const files =
    options.files ??
    execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: root, encoding: 'utf8' }).split('\0').filter(Boolean);
  const read = options.read ?? ((path) => readFileSync(join(root, path), 'utf8'));
  const problems = misplaced(files);
  for (const path of files) {
    if (!isCode(path)) continue;
    let source;
    try {
      source = read(path);
    } catch {
      continue; // 已删除但尚未暂存
    }
    problems.push(...markdownReads(path, source));
  }
  return problems;
}

function main(argv = process.argv.slice(2)) {
  const root = argv[0] === '--root' && argv[1] ? resolve(argv[1]) : process.cwd();
  const problems = checkDocsBoundary({ root });
  return reportErrors(problems, {
    failHeader: `文档与数据边界检查失败（${problems.length} 项）。`,
    okMessage: '文档与数据边界：Markdown 位置与代码读取、data/ 文件类型、图片位置通过',
  });
}

if (isDirectRun(import.meta.url)) process.exitCode = main();
