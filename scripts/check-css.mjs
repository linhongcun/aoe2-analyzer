// CSS 语法检查；超过 800 物理行只告警，任一语法失败仍退出 1。
import { readFileSync } from 'node:fs';
import postcss from 'postcss';
import { countPhysicalLines, walkFiles } from './lib/fs-walk.mjs';

const files = walkFiles(process.argv[2] ?? 'src', { filter: (p) => p.endsWith('.css') });
let bad = 0;
for (const f of files) {
  const text = readFileSync(f, 'utf8');
  const lines = countPhysicalLines(text);
  if (lines > 800) console.warn(`${f}: ${lines} 行，超过 800 行，建议按职责拆分（只报告）。`);
  try {
    postcss.parse(text, { from: f });
  } catch (e) {
    bad++;
    console.error(`${f}:${e.line ?? '?'}:${e.column ?? '?'} ${e.reason ?? e.message}`);
  }
}
console.log(`CSS 语法检查：${files.length} 个文件，${bad} 个错误`);
process.exit(bad ? 1 : 0);
