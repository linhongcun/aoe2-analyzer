#!/usr/bin/env node
/**
 * 分层边界检查：扫描 src/ 下每个文件的 import / export ... from / import()，按七条规则报告越层引用。
 * 用法：node scripts/check-layers.mjs [--strict] [--json]
 */
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { isDirectRun, toPosix, walkFiles } from './lib/fs-walk.mjs';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = join(ROOT, 'src');

export const RULES = {
  'feature-to-feature': 'features/X 不能 import features/Y',
  'shared-upward': 'shared/ 不能 import features/、app/',
  'domain-upward': 'domain/ 不能 import react、features/、app/、shared/ui',
  'core-json-direct': '核心数据 JSON 只能经 LOADERS 登记的文件读取',
  'raw-direct': 'src/data/raw/* 只能由 src/data/** import',
  'ui-data-json': '界面层只能经类型化入口读取 src/data/ 与 data/game/ 的 JSON',
  'core-static-transitive': '受保护入口与无 CORE 共享域模块不能静态传递依赖 src/data/core.ts',
};
export const CORE_MODULE = 'src/data/core.ts';
export const CORE_ISOLATED = Object.freeze([
  'src/main.tsx',
  'src/app/App.tsx',
  'src/domain/realCost.ts',
  'src/app/CivDetailPage.tsx',
  'src/features/civs/components/CivList.tsx',
  'src/features/siege/Siege.tsx',
  'src/features/tree/components/CivTechTree.tsx',
  'src/domain/duelUnmodeledEco.ts',
  'src/domain/simulator.ts',
  'src/domain/buildingSim.ts',
  'src/features/formations/FormationsPage.tsx',
]);
export const CORE_JSON = ['civs', 'units', 'techs', 'buildings', 'trees', 'eco', 'effects'].map((n) => `data/game/${n}.json`);
export const LOADERS = new Set([
  'src/data/index.ts',
  'src/data/raw/civs.ts',
  'src/data/raw/units.ts',
  'src/data/raw/techs.ts',
  'src/data/raw/buildings.ts',
  'src/data/raw/eco.ts',
  'src/domain/datEffects.ts',
]);

const EXT = ['.ts', '.tsx', '.js', '.jsx', '.json', '.css'];
const isFileCache = new Map();
function isExistingFile(p) {
  let hit = isFileCache.get(p);
  if (hit === undefined) {
    hit = existsSync(p) && statSync(p).isFile();
    isFileCache.set(p, hit);
  }
  return hit;
}
const resolveSpecCache = new Map();
function resolveSpec(fromAbs, spec) {
  if (!spec.startsWith('.') && !spec.startsWith('/')) return null;
  const dir = dirname(fromAbs);
  const cacheKey = `${dir}\0${spec}`;
  const cached = resolveSpecCache.get(cacheKey);
  if (cached !== undefined) return cached;
  const raw = spec.split('?')[0];
  const base = raw.startsWith('/') ? join(ROOT, raw) : resolve(dir, raw);
  const noJs = base.replace(/\.(js|jsx|mjs|cjs)$/, '');
  const candidates = [base, ...EXT.map((e) => base + e), ...EXT.map((e) => join(base, 'index' + e)), noJs + '.ts', noJs + '.tsx'];
  for (const c of candidates) {
    if (isExistingFile(c)) {
      const resolved = toPosix(relative(ROOT, c));
      resolveSpecCache.set(cacheKey, resolved);
      return resolved;
    }
  }
  throw new Error(`无法解析 ${spec}（${toPosix(relative(ROOT, fromAbs))}）`);
}

const DEEP_IMPORT_RE = /\brequire\b|import(?:\s|\/\*[\s\S]*?\*\/)*\(|import\s*\.\s*meta\b/;

/** Scan `{ ... }` named import/export specifiers and count total vs `type`-prefixed items. */
function scanNamedList(scanner) {
  let namedCount = 0;
  let namedTypeCount = 0;
  let expectItem = true;
  let tok = scanner.scan();
  while (tok !== ts.SyntaxKind.EndOfFileToken && tok !== ts.SyntaxKind.CloseBraceToken) {
    if (tok === ts.SyntaxKind.CommaToken) {
      expectItem = true;
      tok = scanner.scan();
      continue;
    }
    if (expectItem) {
      namedCount++;
      expectItem = false;
      if (tok === ts.SyntaxKind.TypeKeyword) {
        const afterType = scanner.scan();
        if (afterType !== ts.SyntaxKind.CommaToken && afterType !== ts.SyntaxKind.CloseBraceToken && afterType !== ts.SyntaxKind.AsKeyword) {
          namedTypeCount++;
        }
        tok = afterType;
        continue;
      }
    }
    tok = scanner.scan();
  }
  return { namedCount, namedTypeCount, tok: scanner.scan() };
}

/** Fast-path top-level import/export scanner using TypeScript's own lexer. */
function scanTopLevelImports(absFile, from, text) {
  const scanner = ts.createScanner(ts.ScriptTarget.Latest, true, ts.LanguageVariant.Standard, text);
  const edges = [];
  let depth = 0;
  const templateStack = [];
  let lineNum = 1;
  let lastLinePos = 0;
  const lineAt = (pos) => {
    for (let i = lastLinePos; i < pos; i++) if (text.charCodeAt(i) === 10) lineNum++;
    lastLinePos = pos;
    return lineNum;
  };
  let tok = scanner.scan();
  while (tok !== ts.SyntaxKind.EndOfFileToken) {
    if (tok === ts.SyntaxKind.TemplateHead) {
      templateStack.push(depth);
      depth++;
      tok = scanner.scan();
      continue;
    }
    if (tok === ts.SyntaxKind.OpenBraceToken) {
      depth++;
      tok = scanner.scan();
      continue;
    }
    if (tok === ts.SyntaxKind.CloseBraceToken) {
      if (templateStack.length > 0 && depth - 1 === templateStack[templateStack.length - 1]) {
        depth--;
        tok = scanner.reScanTemplateToken(false);
        if (tok === ts.SyntaxKind.TemplateMiddle) depth++;
        else templateStack.pop();
        tok = scanner.scan();
        continue;
      }
      if (depth > 0) depth--;
      tok = scanner.scan();
      continue;
    }
    if (depth === 0 && (tok === ts.SyntaxKind.ImportKeyword || tok === ts.SyntaxKind.ExportKeyword)) {
      const isImport = tok === ts.SyntaxKind.ImportKeyword;
      const stmtLine = lineAt(scanner.getTokenPos());
      tok = scanner.scan();
      if (isImport && tok === ts.SyntaxKind.StringLiteral) {
        const spec = scanner.getTokenValue();
        edges.push({ from, line: stmtLine, spec, to: resolveSpec(absFile, spec), typeOnly: false, dynamic: false });
        tok = scanner.scan();
        continue;
      }
      let clauseTypeOnly = false;
      let hasDefaultOrNamespace = false;
      if (tok === ts.SyntaxKind.TypeKeyword) {
        const nextTok = scanner.scan();
        if (isImport && nextTok === ts.SyntaxKind.FromKeyword) {
          hasDefaultOrNamespace = true;
          tok = nextTok;
        } else {
          clauseTypeOnly = true;
          tok = nextTok;
        }
      }
      if (!isImport && tok !== ts.SyntaxKind.OpenBraceToken && tok !== ts.SyntaxKind.AsteriskToken) continue;
      let namedCount = 0;
      let namedTypeCount = 0;
      let spec = null;
      while (tok !== ts.SyntaxKind.EndOfFileToken) {
        if (isImport && tok === ts.SyntaxKind.EqualsToken) {
          throw new Error(`${from}:${stmtLine} 用了 require() / import = require()，分层检查不支持，请改成 ESM import`);
        }
        if (tok === ts.SyntaxKind.OpenBraceToken) {
          const res = scanNamedList(scanner);
          namedCount += res.namedCount;
          namedTypeCount += res.namedTypeCount;
          tok = res.tok;
          if (!isImport) {
            if (tok === ts.SyntaxKind.FromKeyword) {
              tok = scanner.scan();
              if (tok === ts.SyntaxKind.StringLiteral) spec = scanner.getTokenValue();
              tok = scanner.scan();
            }
            break;
          }
          continue;
        }
        if (tok === ts.SyntaxKind.FromKeyword) {
          tok = scanner.scan();
          if (tok === ts.SyntaxKind.StringLiteral) spec = scanner.getTokenValue();
          tok = scanner.scan();
          break;
        }
        if (isImport && (tok === ts.SyntaxKind.AsteriskToken || tok === ts.SyntaxKind.Identifier)) hasDefaultOrNamespace = true;
        if (tok === ts.SyntaxKind.SemicolonToken) {
          tok = scanner.scan();
          break;
        }
        tok = scanner.scan();
      }
      if (spec !== null) {
        const allType = (!isImport || !hasDefaultOrNamespace) && namedCount > 0 && namedTypeCount === namedCount;
        edges.push({ from, line: stmtLine, spec, to: resolveSpec(absFile, spec), typeOnly: clauseTypeOnly || allType, dynamic: false });
      }
      continue;
    }
    tok = scanner.scan();
  }
  return edges;
}

const parsedFileCache = new Map();

export function parseImports(absFile, text) {
  const fromDisk = text === undefined;
  if (fromDisk) {
    const cached = parsedFileCache.get(absFile);
    if (cached) return cached;
    text = readFileSync(absFile, 'utf8');
  }
  const from = toPosix(relative(ROOT, absFile));
  if (!DEEP_IMPORT_RE.test(text)) {
    const edges = scanTopLevelImports(absFile, from, text);
    if (fromDisk) parsedFileCache.set(absFile, edges);
    return edges;
  }
  const sf = ts.createSourceFile(absFile, text, ts.ScriptTarget.Latest, false, absFile.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const edges = [];
  const line = (n) => sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1;
  const add = (node, spec, typeOnly, dynamic = false) => edges.push({ from, line: line(node), spec, to: resolveSpec(absFile, spec), typeOnly, dynamic });
  const visit = (node) => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      const c = node.importClause;
      const allType = !!c && !c.name && !!c.namedBindings && ts.isNamedImports(c.namedBindings) && c.namedBindings.elements.length > 0 && c.namedBindings.elements.every((e) => e.isTypeOnly);
      add(node, node.moduleSpecifier.text, !!c?.isTypeOnly || allType);
      return;
    }
    if (ts.isExportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
      const c = node.exportClause;
      const allType = !!c && ts.isNamedExports(c) && c.elements.length > 0 && c.elements.every((e) => e.isTypeOnly);
      add(node, node.moduleSpecifier.text, node.isTypeOnly || allType);
      return;
    }
    if (ts.isImportEqualsDeclaration(node) || (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'require')) {
      throw new Error(`${from}:${line(node)} 用了 require() / import = require()，分层检查不支持，请改成 ESM import`);
    }
    if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword && node.arguments[0] && ts.isStringLiteralLike(node.arguments[0])) {
      add(node, node.arguments[0].text, false, true);
    } else if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      node.expression.name.text === 'glob' &&
      node.expression.expression.getText(sf) === 'import.meta' &&
      isEager(node.arguments[1])
    ) {
      const a0 = node.arguments[0];
      const lit = (x) => !!x && (ts.isStringLiteral(x) || ts.isNoSubstitutionTemplateLiteral(x));
      let patterns;
      if (lit(a0)) patterns = [a0.text];
      else if (a0 && ts.isArrayLiteralExpression(a0) && a0.elements.length > 0 && a0.elements.every(lit)) patterns = a0.elements.map((x) => x.text);
      else throw new Error(`${from}:${line(node)} eager 的 import.meta.glob 第一个参数必须是字符串字面量或字符串字面量数组，分层检查无法核对`);
      const spec = patterns.join(',');
      for (const to of globEager(absFile, patterns)) edges.push({ from, line: line(node), spec, to, typeOnly: false, dynamic: false });
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  if (fromDisk) parsedFileCache.set(absFile, edges);
  return edges;
}

function isEager(arg) {
  return (
    !!arg &&
    ts.isObjectLiteralExpression(arg) &&
    arg.properties.some(
      (p) =>
        ts.isPropertyAssignment(p) &&
        (ts.isIdentifier(p.name) || ts.isStringLiteral(p.name)) &&
        p.name.text === 'eager' &&
        p.initializer.kind === ts.SyntaxKind.TrueKeyword,
    )
  );
}

function globToRegExp(absPattern) {
  const esc = (x) => x.replace(/[.+^$()|[\]\\]/g, '\\$&');
  let re = '';
  for (let i = 0; i < absPattern.length; i++) {
    const ch = absPattern[i];
    if (ch === '*' && absPattern[i + 1] === '*') {
      re += absPattern[i + 2] === '/' ? '(?:.*/)?' : '.*';
      i += absPattern[i + 2] === '/' ? 2 : 1;
    } else if (ch === '*') re += '[^/]*';
    else if (ch === '?') re += '[^/]';
    else if (ch === '{') {
      const close = absPattern.indexOf('}', i);
      if (close < 0) throw new Error(`分层检查不支持的 glob 写法 ${absPattern}`);
      re += '(?:' + absPattern.slice(i + 1, close).split(',').map((x) => esc(x).replace(/\*/g, '[^/]*')).join('|') + ')';
      i = close;
    } else re += esc(ch);
  }
  return new RegExp('^' + re + '$');
}

export function globEager(fromAbs, patterns) {
  const abs = (p) => toPosix(p.startsWith('/') ? join(ROOT, p) : resolve(dirname(fromAbs), p));
  const hits = new Set();
  for (const p of patterns.filter((x) => !x.startsWith('!'))) {
    const a = abs(p);
    if (!/[*?{]/.test(p)) {
      if (!existsSync(a) || !statSync(a).isFile()) throw new Error(`import.meta.glob 字面路径不存在 ${p}（${toPosix(relative(ROOT, fromAbs))}）`);
      hits.add(a);
      continue;
    }
    const base = a.slice(0, a.search(/[*?{]/)).replace(/[^/]*$/, '');
    const re = globToRegExp(a);
    for (const f of walkFiles(base)) if (re.test(toPosix(f))) hits.add(toPosix(f));
  }
  for (const p of patterns.filter((x) => x.startsWith('!'))) {
    const re = globToRegExp(abs(p.slice(1)));
    for (const f of [...hits]) if (re.test(f)) hits.delete(f);
  }
  return [...hits].map((f) => toPosix(relative(ROOT, f))).sort();
}

const featureOf = (f) => /^src\/features\/([^/]+)\//.exec(f)?.[1] ?? null;

export function classify(e) {
  const { from, to } = e;
  const fx = featureOf(from);
  if (fx && to) {
    const fy = featureOf(to);
    if (fy && fy !== fx) return 'feature-to-feature';
  }
  if (from.startsWith('src/shared/') && to && (to.startsWith('src/features/') || to.startsWith('src/app/'))) return 'shared-upward';
  if (from.startsWith('src/domain/')) {
    const react = to === null && /^react(-dom)?(\/|$)/.test(e.spec);
    const upward = to !== null && (to.startsWith('src/features/') || to.startsWith('src/app/') || to.startsWith('src/shared/ui/'));
    if (react || upward) return 'domain-upward';
  }
  if (to && CORE_JSON.includes(to) && !LOADERS.has(from)) return 'core-json-direct';
  if (to && to.startsWith('src/data/raw/') && !from.startsWith('src/data/')) return 'raw-direct';
  if (/^src\/(features|shared|app)\//.test(from) && to && /^(src\/data|data\/game)\/.*\.json$/.test(to)) return 'ui-data-json';
  return null;
}

export function sourceFiles(dir = SRC) {
  return walkFiles(dir, { filter: (_abs, name) => /\.(ts|tsx|mts|cts|js|jsx)$/.test(name) && !name.endsWith('.d.ts'), sort: true });
}

export function coreStaticViolations(edges, isolated = CORE_ISOLATED, target = CORE_MODULE) {
  const adj = new Map();
  for (const edge of edges) {
    if (edge.typeOnly || edge.dynamic || !edge.to) continue;
    let list = adj.get(edge.from);
    if (!list) adj.set(edge.from, (list = []));
    list.push(edge);
  }
  const out = [];
  for (const entry of isolated) {
    if (entry === target) continue;
    const seen = new Set([entry]);
    const queue = [{ file: entry, chain: [entry], firstEdge: null }];
    let hit = null;
    for (let head = 0; head < queue.length && !hit; head++) {
      const cur = queue[head];
      for (const edge of adj.get(cur.file) ?? []) {
        if (seen.has(edge.to)) continue;
        const chain = [...cur.chain, edge.to];
        const firstEdge = cur.firstEdge ?? edge;
        if (edge.to === target) {
          hit = { firstEdge, chain };
          break;
        }
        seen.add(edge.to);
        queue.push({ file: edge.to, chain, firstEdge });
      }
    }
    if (hit) {
      out.push({ from: entry, line: hit.firstEdge.line, spec: hit.firstEdge.spec, to: target, typeOnly: false, dynamic: false, rule: 'core-static-transitive', chain: hit.chain });
    }
  }
  return out;
}

export function layerViolations(files = sourceFiles(), { isolated = CORE_ISOLATED } = {}) {
  const out = [];
  const edges = [];
  const scanned = new Set();
  for (const file of files) {
    scanned.add(toPosix(relative(ROOT, file)));
    for (const e of parseImports(file)) {
      edges.push(e);
      const rule = classify(e);
      if (rule) out.push({ ...e, rule });
    }
  }
  if (!existsSync(join(ROOT, CORE_MODULE))) throw new Error(`核心模块不存在：${CORE_MODULE}`);
  for (const entry of isolated) {
    if (!scanned.has(entry) && !existsSync(join(ROOT, entry))) throw new Error(`CORE_ISOLATED 登记的文件不存在：${entry}`);
  }
  out.push(...coreStaticViolations(edges, isolated));
  return out;
}

function main(argv) {
  const strict = argv.includes('--strict');
  const all = layerViolations();
  if (argv.includes('--json')) {
    console.log(JSON.stringify(all, null, 2));
    return strict && all.length ? 1 : 0;
  }
  const gha = process.env.GITHUB_ACTIONS === 'true';
  console.log(`分层边界检查：${all.length} 处越层引用${strict ? '（strict：有违规即失败）' : '（只报告，不以非 0 退出；CI 用 --strict）'}`);
  for (const [rule, desc] of Object.entries(RULES)) {
    const hits = all.filter((v) => v.rule === rule);
    console.log(`\n${rule}（${desc}）：${hits.length} 处`);
    for (const v of hits) {
      const targetText = v.chain ? v.chain.slice(1).join(' -> ') : `${v.to ?? v.spec}${v.typeOnly ? '（type）' : ''}${v.dynamic ? '（动态）' : ''}`;
      console.log(`  ${v.from}:${v.line} -> ${targetText}`);
      if (gha) console.log(`::${strict ? 'error' : 'warning'} file=${v.from},line=${v.line},title=分层边界 ${rule}::${desc}：${v.chain ? v.chain.join(' -> ') : (v.to ?? v.spec)}`);
    }
  }
  return strict && all.length ? 1 : 0;
}

if (isDirectRun(import.meta.url)) process.exitCode = main(process.argv.slice(2));
