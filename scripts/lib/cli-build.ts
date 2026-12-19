import { existsSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';

export function resolvePathBestEffort(p: string): string {
  let cur = resolve(p);
  const tail: string[] = [];
  while (!existsSync(cur)) {
    const parent = dirname(cur);
    if (parent === cur) return resolve(p);
    tail.unshift(basename(cur));
    cur = parent;
  }
  return join(realpathSync(cur), ...tail);
}

export function isInsideDir(filePath: string, dirPath: string): boolean {
  const rel = relative(dirPath, filePath);
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}

export function targetsProtectedOutput(candidate: string, defaultDest: string): boolean {
  const outPath = resolvePathBestEffort(candidate);
  const defaultPath = resolvePathBestEffort(defaultDest);
  const gameDir = resolvePathBestEffort(dirname(defaultDest));
  if (outPath === defaultPath || isInsideDir(outPath, gameDir)) return true;
  if (existsSync(outPath) && existsSync(defaultPath)) {
    const sa = statSync(outPath);
    const sb = statSync(defaultPath);
    if (sa.dev === sb.dev && sa.ino === sb.ino) return true;
  }
  return false;
}

export function parseCivListArg(next: string | undefined): string[] {
  if (!next || next.startsWith('-')) throw new Error('--civ requires a civilization name');
  const names = next
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (!names.length) throw new Error('--civ requires a civilization name');
  return names;
}

export function parseStandardBuildArgs(
  argv: readonly string[],
  defaultDest: string,
): { check: boolean; out: string; civList?: string[] } {
  let check = false;
  let out = defaultDest;
  const civs: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === '--check') check = true;
    else if (arg === '--out') {
      const next = argv[++i];
      if (!next || next.startsWith('-')) throw new Error('--out requires a file path');
      out = next;
    } else if (arg === '--civ') {
      civs.push(...parseCivListArg(argv[++i]));
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  if (civs.length && targetsProtectedOutput(out, defaultDest)) {
    throw new Error('--civ requires an explicit --out path outside data/game and distinct from the default snapshot');
  }
  return { check, out: resolve(out), ...(civs.length ? { civList: civs } : {}) };
}

export function writeOrCheckText(
  dest: string,
  text: string,
  opts: { check: boolean; label: string; reproduceCmd: string; okMessage?: string; wroteMessage?: string },
): void {
  if (opts.check) {
    if (!existsSync(dest)) throw new Error(`${opts.label} missing; run ${opts.reproduceCmd}`);
    if (readFileSync(dest, 'utf8') !== text) throw new Error(`${opts.label} drift; run ${opts.reproduceCmd}`);
    if (opts.okMessage) console.log(opts.okMessage);
  } else {
    writeFileSync(dest, text, 'utf8');
    if (opts.wroteMessage) console.log(opts.wroteMessage);
  }
}

export function writeFileAtomic(path: string, value: string, tmpPrefix = '.tmp'): void {
  const temporary = join(dirname(path), `${tmpPrefix}.${process.pid}.${Date.now()}`);
  try {
    writeFileSync(temporary, value, 'utf8');
    renameSync(temporary, path);
  } catch (error) {
    if (existsSync(temporary)) rmSync(temporary);
    throw error;
  }
}
