#!/usr/bin/env node
/**
 * #281 分层边界检查。用 TypeScript 语法树读 src/ 下每个文件的 import / export ... from / import()，
 * 按 #281 验收标准的四条规则和 #1029 的 raw-direct 报告越层引用：
 *   feature-to-feature  features/X 不能 import features/Y（需要共享的挪到 shared/ 或 domain/）
 *   shared-upward       shared/ 不能 import features/、app/
 *   domain-upward       domain/ 不能 import react、features/、app/、shared/ui
 *   core-json-direct    data/game/{civs,units,techs,buildings,trees,eco,effects}.json 只能由 LOADERS 里逐个登记的
 *                       7 个文件直接 import；src 下其他任何文件（含 shared/、app/、data/ 其他文件）都不行
 *   raw-direct             src/data/raw/* 只能由 src/data/** 内的文件 import；其他层同步读 src/data/core 的 CORE 或 src/data 的 civs
 *   ui-data-json           features/、shared/、app/ 不直接 import src/data/ 或 data/game/ 下的 JSON
 *   core-static-transitive 受保护入口与无 CORE 共享域模块不能经非 typeOnly、非 dynamic 的静态边传递可达 src/data/core.ts（Issue 1614）
 * 前六条规则 `import type` 和动态 import() 也算：分层依赖与是否打包无关；core-static-transitive 只计静态运行时边，放行 import type 与动态 import()。
 *
 * 用法：
 *   node scripts/check-layers.mjs            只报告，总以 0 退出（本地排查用）
 *   node scripts/check-layers.mjs --strict   有违规时以 1 退出（CI 用这个：npm run lint:layers -- --strict）
 *   node scripts/check-layers.mjs --json     输出 JSON（供测试和 PR 报告使用）
 * 在 GitHub Actions 里会额外输出注解（--strict 下为 ::error，否则 ::warning），违规会显示在 PR 的 Files changed 里。
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = join(ROOT, 'src');
const posix = (p) => p.split(sep).join('/');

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
/**
 * 受保护入口与无 CORE 共享域模块（Issue 1614）：
 * 禁止经非 typeOnly、非 dynamic 的静态导入边传递可达 src/data/core.ts；
 * 合法的 import type 与动态 import('./core')（loadCore()）照常放行。
 */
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
/**
 * 核心数据 JSON 的读取入口白名单（逐个列名，不用通配）。src 下除这 7 个文件外，任何文件
 * （domain、features、shared、app、data 层其他文件）直接 import 核心 JSON 都报 core-json-direct。
 * 新增入口要在这里登记、同步更新 AGENTS.md 与 docs/ARCHITECTURE.md，并在 PR 里说明理由。
 */
export const LOADERS = new Set([
  'src/data/index.ts', // trees 动态 import 拆包（civs 经 raw/civs；units/techs/buildings 经 ./core）
  'src/data/raw/civs.ts', // src/data/raw/：原样转出，只给 src/data/** 内部用（raw-direct）
  'src/data/raw/units.ts',
  'src/data/raw/techs.ts',
  'src/data/raw/buildings.ts',
  'src/data/raw/eco.ts',
  'src/domain/datEffects.ts', // 特例：effects.json 的类型与转换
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
      const resolved = posix(relative(ROOT, c));
      resolveSpecCache.set(cacheKey, resolved);
      return resolved;
    }
  }
  throw new Error(`无法解析 ${spec}（${posix(relative(ROOT, fromAbs))}）`);
}

const DEEP_IMPORT_RE = /\brequire\b|import(?:\s|\/\*[\s\S]*?\*\/)*\(|import\s*\.\s*meta\b/;

/**
 * Fast-path top-level import/export scanner using TypeScript's own lexer (ts.createScanner).
 * Only used when the file has no dynamic import(), require(), or import.meta — avoiding full
 * AST construction of function bodies and JSX while remaining immune to comments/strings.
 */
function scanTopLevelImports(absFile, from, text) {
  const scanner = ts.createScanner(ts.ScriptTarget.Latest, true, ts.LanguageVariant.Standard, text);
  const edges = [];
  let depth = 0;
  const templateStack = [];
  let lineNum = 1;
  let lastLinePos = 0;
  const lineAt = (pos) => {
    for (let i = lastLinePos; i < pos; i++) {
      if (text.charCodeAt(i) === 10) lineNum++;
    }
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
        if (tok === ts.SyntaxKind.TemplateMiddle) {
          depth++;
        } else {
          templateStack.pop();
        }
        tok = scanner.scan();
        continue;
      }
      if (depth > 0) depth--;
      tok = scanner.scan();
      continue;
    }
    if (depth === 0 && tok === ts.SyntaxKind.ImportKeyword) {
      const startPos = scanner.getTokenPos();
      const stmtLine = lineAt(startPos);
      tok = scanner.scan();
      if (tok === ts.SyntaxKind.StringLiteral) {
        const spec = scanner.getTokenValue();
        edges.push({ from, line: stmtLine, spec, to: resolveSpec(absFile, spec), typeOnly: false, dynamic: false });
        tok = scanner.scan();
        continue;
      }
      let clauseTypeOnly = false;
      let hasDefaultOrNamespace = false;
      let inNamed = false;
      let namedCount = 0;
      let namedTypeCount = 0;
      let expectNamedItem = false;
      if (tok === ts.SyntaxKind.TypeKeyword) {
        const nextTok = scanner.scan();
        if (nextTok === ts.SyntaxKind.FromKeyword) {
          // `import type from '...'` (default import named `type`)
          hasDefaultOrNamespace = true;
          tok = nextTok;
        } else {
          clauseTypeOnly = true;
          tok = nextTok;
        }
      }
      let spec = null;
      while (tok !== ts.SyntaxKind.EndOfFileToken) {
        if (tok === ts.SyntaxKind.EqualsToken && !inNamed) {
          throw new Error(`${from}:${stmtLine} 用了 require() / import = require()，分层检查不支持，请改成 ESM import`);
        }
        if (tok === ts.SyntaxKind.OpenBraceToken) {
          inNamed = true;
          expectNamedItem = true;
          tok = scanner.scan();
          continue;
        }
        if (tok === ts.SyntaxKind.CloseBraceToken && inNamed) {
          inNamed = false;
          expectNamedItem = false;
          tok = scanner.scan();
          continue;
        }
        if (inNamed) {
          if (tok === ts.SyntaxKind.CommaToken) {
            expectNamedItem = true;
            tok = scanner.scan();
            continue;
          }
          if (expectNamedItem) {
            namedCount++;
            expectNamedItem = false;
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
          continue;
        }
        if (tok === ts.SyntaxKind.FromKeyword) {
          tok = scanner.scan();
          if (tok === ts.SyntaxKind.StringLiteral) spec = scanner.getTokenValue();
          tok = scanner.scan();
          break;
        }
        if (tok === ts.SyntaxKind.AsteriskToken || tok === ts.SyntaxKind.Identifier) {
          hasDefaultOrNamespace = true;
        }
        if (tok === ts.SyntaxKind.SemicolonToken) {
          tok = scanner.scan();
          break;
        }
        tok = scanner.scan();
      }
      if (spec !== null) {
        const allType = !hasDefaultOrNamespace && namedCount > 0 && namedTypeCount === namedCount;
        edges.push({ from, line: stmtLine, spec, to: resolveSpec(absFile, spec), typeOnly: clauseTypeOnly || allType, dynamic: false });
      }
      continue;
    }
    if (depth === 0 && tok === ts.SyntaxKind.ExportKeyword) {
      const startPos = scanner.getTokenPos();
      const stmtLine = lineAt(startPos);
      tok = scanner.scan();
      let clauseTypeOnly = false;
      if (tok === ts.SyntaxKind.TypeKeyword) {
        clauseTypeOnly = true;
        tok = scanner.scan();
      }
      if (tok !== ts.SyntaxKind.OpenBraceToken && tok !== ts.SyntaxKind.AsteriskToken) {
        continue;
      }
      let inNamed = false;
      let namedCount = 0;
      let namedTypeCount = 0;
      let expectNamedItem = false;
      let spec = null;
      if (tok === ts.SyntaxKind.OpenBraceToken) {
        inNamed = true;
        expectNamedItem = true;
        tok = scanner.scan();
      } else {
        tok = scanner.scan();
      }
      while (tok !== ts.SyntaxKind.EndOfFileToken) {
        if (inNamed) {
          if (tok === ts.SyntaxKind.CloseBraceToken) {
            inNamed = false;
            expectNamedItem = false;
            tok = scanner.scan();
            if (tok === ts.SyntaxKind.FromKeyword) {
              tok = scanner.scan();
              if (tok === ts.SyntaxKind.StringLiteral) spec = scanner.getTokenValue();
              tok = scanner.scan();
            }
            break;
          }
          if (tok === ts.SyntaxKind.CommaToken) {
            expectNamedItem = true;
            tok = scanner.scan();
            continue;
          }
          if (expectNamedItem) {
            namedCount++;
            expectNamedItem = false;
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
          continue;
        }
        if (tok === ts.SyntaxKind.FromKeyword) {
          tok = scanner.scan();
          if (tok === ts.SyntaxKind.StringLiteral) spec = scanner.getTokenValue();
          tok = scanner.scan();
          break;
        }
        if (tok === ts.SyntaxKind.SemicolonToken) {
          tok = scanner.scan();
          break;
        }
        tok = scanner.scan();
      }
      if (spec !== null) {
        const allType = namedCount > 0 && namedTypeCount === namedCount;
        edges.push({ from, line: stmtLine, spec, to: resolveSpec(absFile, spec), typeOnly: clauseTypeOnly || allType, dynamic: false });
      }
      continue;
    }
    tok = scanner.scan();
  }
  return edges;
}

const parsedFileCache = new Map();

/** 解析一个文件的 import 边 */
export function parseImports(absFile, text) {
  const fromDisk = text === undefined;
  if (fromDisk) {
    const cached = parsedFileCache.get(absFile);
    if (cached) return cached;
    text = readFileSync(absFile, 'utf8');
  }
  const from = posix(relative(ROOT, absFile));
  if (!DEEP_IMPORT_RE.test(text)) {
    const edges = scanTopLevelImports(absFile, from, text);
    if (fromDisk) parsedFileCache.set(absFile, edges);
    return edges;
  }
  const sf = ts.createSourceFile(absFile, text, ts.ScriptTarget.Latest, false, absFile.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const edges = [];
  const line = (n) => sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1;
  const add = (node, spec, typeOnly, dynamic = false) => edges.push({ from, line: line(node), spec, to: resolveSpec(absFile, spec), typeOnly, dynamic });
  const checkStatement = (node) => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      const c = node.importClause;
      const allType =
        !!c &&
        !c.name &&
        !!c.namedBindings &&
        ts.isNamedImports(c.namedBindings) &&
        c.namedBindings.elements.length > 0 &&
        c.namedBindings.elements.every((e) => e.isTypeOnly);
      add(node, node.moduleSpecifier.text, !!c?.isTypeOnly || allType);
      return true;
    }
    if (ts.isExportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
      const c = node.exportClause;
      const allType = !!c && ts.isNamedExports(c) && c.elements.length > 0 && c.elements.every((e) => e.isTypeOnly);
      add(node, node.moduleSpecifier.text, node.isTypeOnly || allType);
      return true;
    }
    if (ts.isImportEqualsDeclaration(node)) {
      throw new Error(`${from}:${line(node)} 用了 require() / import = require()，分层检查不支持，请改成 ESM import`);
    }
    return false;
  };
  const visit = (node) => {
    if (checkStatement(node)) return;
    if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments[0] &&
      ts.isStringLiteralLike(node.arguments[0])
    ) {
      add(node, node.arguments[0].text, false, true);
    } else if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'require') {
      // require() / import x = require() 绕过 ESM 依赖图，扫描器无法按分层规则核对，直接报错要求改成 import。
      throw new Error(`${from}:${line(node)} 用了 require() / import = require()，分层检查不支持，请改成 ESM import`);
    } else if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      node.expression.name.text === 'glob' &&
      node.expression.expression.getText(sf) === 'import.meta' &&
      isEager(node.arguments[1])
    ) {
      // eager 的 import.meta.glob 等同于对每个匹配文件的静态 import。
      // 第一个参数可以是字符串或字符串数组；只要有一项不是字面量就报错，不静默跳过。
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

/** import.meta.glob 的第二个参数是否写了 eager: true（按语法树判断） */
function isEager(arg) {
  if (!arg || !ts.isObjectLiteralExpression(arg)) return false;
  return arg.properties.some(
    (p) =>
      ts.isPropertyAssignment(p) &&
      (ts.isIdentifier(p.name) || ts.isStringLiteral(p.name)) &&
      p.name.text === 'eager' &&
      p.initializer.kind === ts.SyntaxKind.TrueKeyword,
  );
}

/** glob → 正则：支持 * ** ? {a,b}；其余字符按字面匹配 */
function globToRegExp(absPattern) {
  const esc = (x) => x.replace(/[.+^$()|[\]\\]/g, '\\$&');
  let re = '';
  for (let i = 0; i < absPattern.length; i++) {
    const ch = absPattern[i];
    if (ch === '*' && absPattern[i + 1] === '*') {
      // '**/' 匹配零层或多层目录
      if (absPattern[i + 2] === '/') {
        re += '(?:.*/)?';
        i += 2;
      } else {
        re += '.*';
        i += 1;
      }
    } else if (ch === '*') re += '[^/]*';
    else if (ch === '?') re += '[^/]';
    else if (ch === '{') {
      const close = absPattern.indexOf('}', i);
      if (close < 0) throw new Error(`分层检查不支持的 glob 写法 ${absPattern}`);
      re +=
        '(?:' +
        absPattern
          .slice(i + 1, close)
          .split(',')
          .map((x) => esc(x).replace(/\*/g, '[^/]*'))
          .join('|') +
        ')';
      i = close;
    } else re += esc(ch);
  }
  return new RegExp('^' + re + '$');
}

function walkFiles(dir, out = []) {
  if (!existsSync(dir) || !statSync(dir).isDirectory()) return out;
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === '.git') continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walkFiles(p, out);
    else out.push(p);
  }
  return out;
}

/**
 * eager 的 import.meta.glob 匹配到的仓库内文件（相对仓库根，已排序）。
 * 逐项处理：字面路径、* ** ? {a,b}、'!' 开头的排除项；'/' 开头从仓库根算。字面路径不存在时报错。
 */
export function globEager(fromAbs, patterns) {
  const abs = (p) => posix(p.startsWith('/') ? join(ROOT, p) : resolve(dirname(fromAbs), p));
  const hits = new Set();
  for (const p of patterns.filter((x) => !x.startsWith('!'))) {
    const a = abs(p);
    if (!/[*?{]/.test(p)) {
      if (!existsSync(a) || !statSync(a).isFile()) throw new Error(`import.meta.glob 字面路径不存在 ${p}（${posix(relative(ROOT, fromAbs))}）`);
      hits.add(a);
      continue;
    }
    const base = a.slice(0, a.search(/[*?{]/)).replace(/[^/]*$/, '');
    const re = globToRegExp(a);
    for (const f of walkFiles(base)) if (re.test(posix(f))) hits.add(posix(f));
  }
  for (const p of patterns.filter((x) => x.startsWith('!'))) {
    const re = globToRegExp(abs(p.slice(1)));
    for (const f of [...hits]) if (re.test(f)) hits.delete(f);
  }
  return [...hits].map((f) => posix(relative(ROOT, f))).sort();
}

const featureOf = (f) => /^src\/features\/([^/]+)\//.exec(f)?.[1] ?? null;

/** 一条 import 边违反了哪条规则；不违反返回 null */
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
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...sourceFiles(p));
    else if (/\.(ts|tsx|mts|cts|js|jsx)$/.test(name) && !name.endsWith('.d.ts')) out.push(p);
  }
  return out.sort();
}

/**
 * 检查受保护入口与无 CORE 共享域模块是否经非 typeOnly、非 dynamic 的静态导入边传递可达目标模块（默认 src/data/core.ts）。
 * 命中时用 BFS 返回最短静态导入链，便于排障定位首个引入边与完整路径。
 */
export function coreStaticViolations(edges, isolated = CORE_ISOLATED, target = CORE_MODULE) {
  const adj = new Map();
  for (const edge of edges) {
    if (edge.typeOnly || edge.dynamic || !edge.to) continue;
    let list = adj.get(edge.from);
    if (!list) {
      list = [];
      adj.set(edge.from, list);
    }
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
      out.push({
        from: entry,
        line: hit.firstEdge.line,
        spec: hit.firstEdge.spec,
        to: target,
        typeOnly: false,
        dynamic: false,
        rule: 'core-static-transitive',
        chain: hit.chain,
      });
    }
  }
  return out;
}

export function layerViolations(files = sourceFiles(), { isolated = CORE_ISOLATED } = {}) {
  const out = [];
  const edges = [];
  const scanned = new Set();
  for (const file of files) {
    scanned.add(posix(relative(ROOT, file)));
    for (const e of parseImports(file)) {
      edges.push(e);
      const rule = classify(e);
      if (rule) out.push({ ...e, rule });
    }
  }
  if (!existsSync(join(ROOT, CORE_MODULE))) {
    throw new Error(`核心模块不存在：${CORE_MODULE}`);
  }
  for (const entry of isolated) {
    if (!scanned.has(entry) && !existsSync(join(ROOT, entry))) {
      throw new Error(`CORE_ISOLATED 登记的文件不存在：${entry}`);
    }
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
  console.log(`分层边界检查（#281）：${all.length} 处越层引用${strict ? '（strict：有违规即失败）' : '（只报告，不以非 0 退出；CI 用 --strict）'}`);
  for (const [rule, desc] of Object.entries(RULES)) {
    const hits = all.filter((v) => v.rule === rule);
    console.log(`\n${rule}（${desc}）：${hits.length} 处`);
    for (const v of hits) {
      const targetText = v.chain ? v.chain.slice(1).join(' -> ') : `${v.to ?? v.spec}${v.typeOnly ? '（type）' : ''}${v.dynamic ? '（动态）' : ''}`;
      console.log(`  ${v.from}:${v.line} -> ${targetText}`);
      if (gha) {
        const ghaDetail = v.chain ? v.chain.join(' -> ') : (v.to ?? v.spec);
        console.log(`::${strict ? 'error' : 'warning'} file=${v.from},line=${v.line},title=分层边界 ${rule}::${desc}：${ghaDetail}`);
      }
    }
  }
  return strict && all.length ? 1 : 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));
