#!/usr/bin/env node
// 禁止 src 中直接写颜色值（#hex、rgb()、hsl()）；原始颜色只允许出现在 tokens.css。
import { readFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { reportErrors, walkRelFiles } from './lib/fs-walk.mjs';

const ROOT = fileURLToPath(new URL('../src', import.meta.url));
const ALLOWED = new Set(['shared/styles/tokens.css']);
const EXTS = new Set(['.ts', '.tsx', '.js', '.jsx', '.css', '.html', '.svg', '.json']);
const PATTERNS = [
  /#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{4}|[0-9a-fA-F]{3})(?![0-9a-zA-Z_-])/,
  /\b(?:rgb|rgba|hsl|hsla)\(/i,
];

const hits = [];
for (const rel of walkRelFiles(ROOT, ROOT, (p) => EXTS.has(extname(p)) && !ALLOWED.has(p))) {
  readFileSync(join(ROOT, rel), 'utf8')
    .split('\n')
    .forEach((line, i) => {
      if (PATTERNS.some((re) => re.test(line))) hits.push(`src/${rel}:${i + 1}: ${line.trim()}`);
    });
}

process.exit(
  reportErrors(hits, {
    failHeader: '颜色检查失败：以下位置直接写了颜色值，请改用 src/shared/styles/tokens.css 中的令牌：',
    okMessage: '颜色检查通过：src 中只有 tokens.css 含原始颜色值。',
    prefix: '',
  }),
);
