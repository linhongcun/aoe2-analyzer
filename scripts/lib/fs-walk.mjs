import { existsSync, readFileSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

const DEFAULT_SKIP_DIRS = new Set(['node_modules', '.git']);

export const toPosix = (p) => p.split(sep).join('/');

export function readJson(filePath) {
  return JSON.parse(readFileSync(filePath, 'utf8'));
}

export function countPhysicalLines(text) {
  const sourceLines = text.split(/\r\n|\r|\n/u);
  return sourceLines.length - (sourceLines.at(-1) === '' ? 1 : 0);
}

/**
 * Recursively walk a directory and return matching absolute file paths.
 * Skips missing/non-directory roots and `node_modules` / `.git` by default.
 */
export function walkFiles(dir, { filter, skipDirs = DEFAULT_SKIP_DIRS, sort = false } = {}) {
  const out = [];
  const visit = (current) => {
    if (!existsSync(current)) return;
    const st = statSync(current);
    if (!st.isDirectory()) return;
    for (const name of readdirSync(current)) {
      if (skipDirs.has(name)) continue;
      const abs = join(current, name);
      const child = statSync(abs);
      if (child.isDirectory()) visit(abs);
      else if (child.isFile() && (!filter || filter(abs, name))) out.push(abs);
    }
  };
  visit(dir);
  return sort ? out.sort() : out;
}

/** Recursively walk `absDir` and return sorted POSIX paths relative to `rootDir`. */
export function walkRelFiles(absDir, rootDir, predicate) {
  const out = [];
  for (const abs of walkFiles(absDir)) {
    const rel = toPosix(relative(rootDir, abs));
    if (!predicate || predicate(rel, abs)) out.push(rel);
  }
  return out.sort();
}

/** Detect whether the current ESM module is invoked directly as a CLI entrypoint. */
export function isDirectRun(metaUrl, argv1 = process.argv[1]) {
  if (!argv1) return false;
  try {
    return metaUrl === pathToFileURL(realpathSync(resolve(argv1))).href;
  } catch {
    return metaUrl === pathToFileURL(resolve(argv1)).href;
  }
}

/** Parse optional `--root <dir>` or `--root=<dir>` CLI arguments. */
export function parseRootArg(argv, defaultRoot = process.cwd()) {
  let root = defaultRoot;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--root') {
      const value = argv[++i];
      if (!value) throw new Error('--root 需要目录参数');
      root = resolve(value);
    } else if (arg.startsWith('--root=')) {
      root = resolve(arg.slice('--root='.length));
    } else {
      throw new Error(`未知参数：${arg}`);
    }
  }
  return root;
}

/** Print formatted errors or success message and return exit code (0 or 1). */
export function reportErrors(errors, { failHeader, okMessage, prefix = '- ' }) {
  if (errors.length) {
    if (failHeader) console.error(failHeader);
    for (const err of errors) console.error(`${prefix}${err}`);
    return 1;
  }
  if (okMessage) console.log(okMessage);
  return 0;
}
