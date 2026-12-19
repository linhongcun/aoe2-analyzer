#!/usr/bin/env node
/**
 * 四套科技可用性的手写例外声明静态检查（只读源码 AST）。
 * 用法：node scripts/check-tech-availability.mjs
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { isDirectRun, reportErrors, toPosix, walkRelFiles } from './lib/fs-walk.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const IDS = ['civStatus', 'techAvailable', 'productionTechs', 'simTechs'];
const SCAN_FILES = [
  'src/domain/civStatus.ts',
  'src/domain/unitAvailability.ts',
  'src/domain/production.ts',
  'src/domain/productionTechAge.ts',
  'src/domain/simulator.ts',
  'src/domain/availabilityAge.ts',
];
const OWNER_SET = { civStatus: 'civStatus', techAvailable: 'techAvailable', productionTechAge: 'productionTechs', productionTechs: 'productionTechs', simTechs: 'simTechs' };
const WATCHED = Object.keys(OWNER_SET);
const DISPLAY_NAMES = new Set(['displayUnitAge', 'unitDisplayAge', 'projectUnitDisplayAges']);
const LIMIT_PHRASES = ['不能拦一切任意新代码', '全科技', '不比较四套', '新建文件', '字面量'];
const EXCEPTION_FIELDS = ['because', 'differs', 'role', 'site'];

const parseText = (name, text) => ts.createSourceFile(name, text, ts.ScriptTarget.Latest, true, name.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);

function unwrap(node) {
  let cur = node;
  while (cur && (ts.isAsExpression(cur) || ts.isSatisfiesExpression(cur) || ts.isParenthesizedExpression(cur) || ts.isNonNullExpression(cur))) cur = cur.expression;
  return cur;
}

const propName = (node) => (ts.isIdentifier(node) || ts.isStringLiteral(node) || ts.isNumericLiteral(node) ? node.text : null);
const tailName = (node) => {
  const v = unwrap(node);
  return !v ? null : ts.isIdentifier(v) ? v.text : ts.isPropertyAccessExpression(v) ? v.name.text : null;
};
const calleeName = (node) => tailName(node.expression);
const isNamedExpr = (node, name) => tailName(node) === name;
const isPlainId = (node) => {
  const v = unwrap(node);
  return !!v && ts.isIdentifier(v) && (v.text === 'id' || v.text.endsWith('Id'));
};

function visit(node, cb) {
  if (!node) return;
  cb(node);
  ts.forEachChild(node, (child) => visit(child, cb));
}

function civIn(node) {
  let civ = null;
  visit(node, (cur) => {
    if (civ || !ts.isBinaryExpression(cur) || cur.operatorToken.kind !== ts.SyntaxKind.EqualsEqualsEqualsToken) return;
    const str = [cur.left, cur.right].find((side) => ts.isStringLiteral(side) && /^[A-Z][A-Za-z]+$/.test(side.text));
    const other = str && (str === cur.left ? cur.right : cur.left);
    if (str && other && isNamedExpr(other, 'civ')) civ = str.text;
  });
  return civ;
}

function conditionParts(node) {
  const parts = new Set();
  const walk = (cur) => {
    const v = unwrap(cur);
    if (!v) return;
    if (ts.isBinaryExpression(v) && (v.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken || v.operatorToken.kind === ts.SyntaxKind.BarBarToken)) {
      walk(v.left);
      walk(v.right);
      return;
    }
    if (ts.isBinaryExpression(v) && v.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken) {
      const num = [v.left, v.right].find((side) => ts.isNumericLiteral(side));
      const other = num && (num === v.left ? v.right : v.left);
      if (num && other && isNamedExpr(other, 'id')) parts.add(`id===${num.text}`);
      return;
    }
    if (ts.isCallExpression(v)) {
      const name = calleeName(v);
      if (name) parts.add(name);
      return;
    }
    if (ts.isElementAccessExpression(v)) {
      const name = tailName(v.expression);
      if (name) parts.add(name);
      return;
    }
    ts.forEachChild(v, walk);
  };
  walk(node);
  return parts;
}

function ageFingerprint(node) {
  const v = unwrap(node);
  if (!v) return null;
  if (ts.isNumericLiteral(v)) {
    const n = Number(v.text);
    return Number.isInteger(n) && n >= 1 && n <= 4 ? `literal:${n}` : null;
  }
  if (ts.isBinaryExpression(v) && (v.operatorToken.kind === ts.SyntaxKind.MinusToken || v.operatorToken.kind === ts.SyntaxKind.PlusToken)) {
    const left = unwrap(v.left);
    if (ts.isPropertyAccessExpression(left) && left.name.text === 'age' && ts.isNumericLiteral(v.right))
      return v.operatorToken.kind === ts.SyntaxKind.MinusToken ? `age-${v.right.text}` : `age+${v.right.text}`;
    return null;
  }
  if (ts.isCallExpression(v) && (calleeName(v) === 'max' || calleeName(v) === 'min')) {
    const parts = v.arguments.map(ageFingerprint);
    if (parts.length && parts.every(Boolean)) return `${calleeName(v)}(${parts.join(',')})`;
  }
  return null;
}

const literalNumber = (fp) => (fp.startsWith('literal:') ? fp.slice('literal:'.length) : fp);

function unitIdCompare(node) {
  if (!ts.isBinaryExpression(node)) return null;
  const negated = node.operatorToken.kind === ts.SyntaxKind.ExclamationEqualsEqualsToken;
  if (node.operatorToken.kind !== ts.SyntaxKind.EqualsEqualsEqualsToken && !negated) return null;
  for (const side of [node.left, node.right]) {
    const other = side === node.left ? node.right : node.left;
    if (!isPlainId(other)) continue;
    if (ts.isIdentifier(side) && side.text === 'SPEARMAN_UNIT_ID') return { token: 'SPEARMAN_UNIT_ID', negated };
    if (ts.isNumericLiteral(side) && side.text === '93') return { token: '93', negated };
  }
  return null;
}

const unitIdToken = (node) => {
  const cmp = unitIdCompare(node);
  return cmp && !cmp.negated ? cmp.token : null;
};

function moduleFunctions(sf) {
  const map = new Map();
  for (const stmt of sf.statements) {
    if (ts.isFunctionDeclaration(stmt) && stmt.name) map.set(stmt.name.text, stmt);
    if (!ts.isVariableStatement(stmt)) continue;
    for (const decl of stmt.declarationList.declarations) {
      if (!ts.isIdentifier(decl.name) || !decl.initializer) continue;
      const init = unwrap(decl.initializer);
      if (init && (ts.isArrowFunction(init) || ts.isFunctionExpression(init))) map.set(decl.name.text, init);
    }
  }
  return map;
}

const makeSite = (kind, file, key, owner, extra = {}) => ({ kind, file, key, owner, usedBy: [], ...extra });
const civAge = (file, fnName, civ, fp, parts) =>
  makeSite('civ-age', file, `civ-age:${file}:${fnName}:${civ}:${fp}:${[...parts].sort().join('+') || 'plain'}`, fnName);

function ageReturns(node) {
  const out = [];
  const walk = (cur, top) => {
    if (cur !== top && ts.isIfStatement(cur)) return;
    if (ts.isReturnStatement(cur) && cur.expression) {
      const fp = ageFingerprint(cur.expression);
      if (fp) out.push(fp);
    }
    ts.forEachChild(cur, (child) => walk(child, top));
  };
  walk(node, node);
  return out;
}

const ageLiteral = (node) => {
  const fp = ageFingerprint(node);
  return fp?.startsWith('literal:') ? literalNumber(fp) : null;
};
const ageLiteralReturn = (node) =>
  !node ? null : ts.isBlock(node) ? (node.statements.length === 1 ? ageLiteralReturn(node.statements[0]) : null) : ts.isReturnStatement(node) ? ageLiteral(node.expression) : null;

function civAgePairFromStatements(statements) {
  const first = statements[0];
  if (!first) return null;
  if (ts.isReturnStatement(first)) return civAgePair(first.expression);
  if (!ts.isIfStatement(first)) return null;
  const civ = civIn(first.expression);
  const yes = ageLiteralReturn(first.thenStatement);
  const no = ageLiteralReturn(first.elseStatement) || ageLiteralReturn(statements[1]);
  return civ && yes && no ? { civ, yes, no } : null;
}

function civAgePair(node) {
  const v = unwrap(node);
  if (!v) return null;
  if (ts.isReturnStatement(v)) return civAgePair(v.expression);
  if (ts.isBlock(v)) return civAgePairFromStatements(v.statements);
  if (ts.isConditionalExpression(v)) {
    const [civ, yes, no] = [civIn(v.condition), ageLiteral(v.whenTrue), ageLiteral(v.whenFalse)];
    return civ && yes && no ? { civ, yes, no } : null;
  }
  if (ts.isIfStatement(v)) {
    const [civ, yes, no] = [civIn(v.expression), ageLiteralReturn(v.thenStatement), ageLiteralReturn(v.elseStatement)];
    return civ && yes && no ? { civ, yes, no } : null;
  }
  return null;
}

function displayFromExpression(expr) {
  const v = unwrap(expr);
  if (!v || !ts.isConditionalExpression(v)) return null;
  const token = unitIdToken(v.condition);
  const pair = token ? civAgePair(v.whenTrue) : null;
  return pair ? { token, pair } : null;
}

function collectDisplay(fn, file) {
  const sites = [];
  const add = (token, pair) => {
    if (token && pair) sites.push(makeSite('display-age', file, `display-age:${file}:displayUnitAge:${token}:${pair.civ}=${pair.yes}:other=${pair.no}`, 'displayUnitAge'));
  };
  const body = fn.body;
  if (!body) return sites;
  if (!ts.isBlock(body)) {
    const found = displayFromExpression(body);
    if (found) add(found.token, found.pair);
    return sites;
  }
  body.statements.forEach((stmt, index) => {
    if (ts.isReturnStatement(stmt)) {
      const found = displayFromExpression(stmt.expression);
      if (found) add(found.token, found.pair);
    }
    if (!ts.isIfStatement(stmt)) return;
    const cmp = unitIdCompare(stmt.expression);
    if (cmp) add(cmp.token, cmp.negated ? civAgePairFromStatements(body.statements.slice(index + 1)) : civAgePair(stmt.thenStatement));
  });
  const seen = new Set();
  return sites.filter((s) => (seen.has(s.key) ? false : seen.add(s.key)));
}

function collectFunctionSites(fn, file, fnName) {
  if (fnName === 'displayUnitAge') return collectDisplay(fn, file);
  const sites = [];
  visit(fn.body, (node) => {
    if (ts.isIfStatement(node)) {
      const civ = civIn(node.expression);
      if (civ) {
        const parts = conditionParts(node.expression);
        for (const fp of ageReturns(node.thenStatement)) sites.push(civAge(file, fnName, civ, fp, parts));
      }
    }
    if (!ts.isConditionalExpression(node)) return;
    const token = unitIdToken(node.condition);
    const thenFp = ageFingerprint(node.whenTrue);
    const elseFp = ageFingerprint(node.whenFalse);
    if (token && thenFp && elseFp) {
      sites.push(makeSite('unit-floor', file, `unit-floor:${file}:${fnName}:${token}:then=${literalNumber(thenFp)}:else=${literalNumber(elseFp)}`, fnName));
      return;
    }
    const inner = unwrap(node.whenTrue);
    if (token && inner && ts.isConditionalExpression(inner)) {
      const [civ, yes, no] = [civIn(inner.condition), ageFingerprint(inner.whenTrue), ageFingerprint(inner.whenFalse)];
      if (civ && yes && no) sites.push(makeSite('unit-civ', file, `unit-civ:${file}:${fnName}:${token}:${civ}=${literalNumber(yes)}:other=${literalNumber(no)}`, fnName));
    }
    const civ = civIn(node.condition);
    const fp = civ ? ageFingerprint(node.whenTrue) : null;
    if (civ && fp) sites.push(civAge(file, fnName, civ, fp, conditionParts(node.condition)));
  });
  return sites;
}

function ageMapEntries(node) {
  const obj = unwrap(node);
  if (!obj || !ts.isObjectLiteralExpression(obj) || obj.properties.length === 0) return null;
  const entries = [];
  for (const prop of obj.properties) {
    if (!ts.isPropertyAssignment(prop)) return null;
    const civ = propName(prop.name);
    if (!civ || !/^[A-Z][A-Za-z]+$/.test(civ)) return null;
    const inner = unwrap(prop.initializer);
    if (!inner || !ts.isObjectLiteralExpression(inner) || inner.properties.length === 0) return null;
    for (const row of inner.properties) {
      if (!ts.isPropertyAssignment(row)) return null;
      const id = propName(row.name);
      const ageNode = unwrap(row.initializer);
      if (!id || !/^\d+$/.test(id) || !ageNode || !ts.isNumericLiteral(ageNode)) return null;
      const age = Number(ageNode.text);
      if (!Number.isInteger(age) || age < 1 || age > 4) return null;
      entries.push({ civ, id, age });
    }
  }
  return entries;
}

function enclosingFunction(node, fns) {
  for (let cur = node; cur; cur = cur.parent) {
    for (const [name, fn] of fns) if (fn === cur) return name;
  }
  return null;
}

function collectAgeMaps(sf, file, fns) {
  const sites = [];
  visit(sf, (node) => {
    if (!ts.isVariableDeclaration(node) || !ts.isIdentifier(node.name) || !node.initializer) return;
    const entries = ageMapEntries(node.initializer);
    if (!entries) return;
    const enclosing = enclosingFunction(node, fns);
    for (const e of entries) {
      sites.push(makeSite('age-map', file, `age-map:${file}:${node.name.text}:${e.civ}:${e.id}=${e.age}`, node.name.text, { constName: node.name.text, enclosing }));
    }
  });
  return sites;
}

function bodyReferences(fn, name) {
  let found = false;
  visit(fn.body, (node) => {
    if (found || !ts.isIdentifier(node) || node.text !== name) return;
    if ((ts.isVariableDeclaration(node.parent) || ts.isFunctionDeclaration(node.parent)) && node.parent.name === node) return;
    found = true;
  });
  return found;
}

const fnReferencesTarget = (caller, targetFile, targetName, aliases) =>
  (caller.file === targetFile && bodyReferences(caller.fn, targetName)) ||
  aliases.some((a) => a.importer === caller.file && a.from === targetFile && a.exported === targetName && bodyReferences(caller.fn, a.local));

function applyUsedBy(sites, scannedFns, aliases) {
  const fnSets = new Map(scannedFns.map((fn) => [fn, new Set(OWNER_SET[fn.name] ? [OWNER_SET[fn.name]] : [])]));
  let changed = true;
  while (changed) {
    changed = false;
    for (const caller of scannedFns) {
      const callerSets = fnSets.get(caller);
      if (!callerSets?.size) continue;
      for (const callee of scannedFns) {
        if (callee === caller || !fnReferencesTarget(caller, callee.file, callee.name, aliases)) continue;
        const calleeSets = fnSets.get(callee);
        for (const set of callerSets) {
          if (!calleeSets.has(set)) {
            calleeSets.add(set);
            changed = true;
          }
        }
      }
    }
  }
  const fnByKey = new Map(scannedFns.map((fn) => [`${fn.file}:${fn.name}`, fn]));
  for (const site of sites) {
    const used = new Set();
    if (OWNER_SET[site.owner]) used.add(OWNER_SET[site.owner]);
    if (site.enclosing && OWNER_SET[site.enclosing]) used.add(OWNER_SET[site.enclosing]);
    for (const fn of [site.file && fnByKey.get(`${site.file}:${site.owner}`), site.file && site.enclosing && fnByKey.get(`${site.file}:${site.enclosing}`)]) {
      if (fn) for (const set of fnSets.get(fn) ?? []) used.add(set);
    }
    if (site.constName) {
      for (const fn of scannedFns) {
        const sets = fnSets.get(fn);
        if (sets?.size && fnReferencesTarget(fn, site.file, site.constName, aliases)) for (const set of sets) used.add(set);
      }
    }
    site.usedBy = IDS.filter((id) => used.has(id));
  }
}

function resolveImport(fromFile, spec, root, files) {
  if (!spec.startsWith('.')) return null;
  const rel = toPosix(relative(root, resolve(root, dirname(fromFile), spec)));
  for (const cand of [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`]) {
    if ((files?.has(cand) || existsSync(resolve(root, cand))) && /\.tsx?$/.test(cand)) return cand;
  }
  return null;
}

function valueImportSpecifiers(sf) {
  const out = [];
  for (const stmt of sf.statements) {
    if (!ts.isImportDeclaration(stmt) || stmt.importClause?.isTypeOnly || !ts.isStringLiteral(stmt.moduleSpecifier)) continue;
    const named = stmt.importClause?.namedBindings;
    if (!named || !ts.isNamedImports(named)) continue;
    for (const spec of named.elements) {
      if (!spec.isTypeOnly) out.push({ exported: spec.propertyName?.text ?? spec.name.text, local: spec.name.text, module: stmt.moduleSpecifier.text });
    }
  }
  return out;
}

function importBindings(sf, file, root, files) {
  const bindings = [];
  for (const item of valueImportSpecifiers(sf)) {
    const from = resolveImport(file, item.module, root, files);
    if (from?.startsWith('src/domain/')) bindings.push({ exported: item.exported, local: item.local, from, importer: file });
  }
  return bindings;
}

const loadText = (file, root, files) => (files?.has(file) ? files.get(file) : readFileSync(resolve(root, file), 'utf8'));

function findVariable(sf, name) {
  let found = null;
  visit(sf, (node) => {
    if (!found && ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.name.text === name) found = node;
  });
  return found;
}

function collectFromFiles(fileMap, root) {
  const errors = [];
  const sites = [];
  const scannedFns = [];
  const aliases = [];
  for (const file of SCAN_FILES) {
    if (!fileMap.has(file)) continue;
    const sf = parseText(file, fileMap.get(file));
    const fns = moduleFunctions(sf);
    for (const [name, fn] of fns) {
      scannedFns.push({ name, fn, file });
      sites.push(...collectFunctionSites(fn, file, name));
    }
    sites.push(...collectAgeMaps(sf, file, fns));
    aliases.push(...importBindings(sf, file, root, fileMap));
    errors.push(...callErrors(file, fns), ...nameErrors(sf, file));
    if (fns.has('displayUnitAge') && !sites.some((s) => s.kind === 'display-age' && s.owner === 'displayUnitAge' && s.key.includes(file))) {
      errors.push(`${file} 的 displayUnitAge 没有扫到嵌套三元或等价 if/return 展示例外。结构没对上或文明展示分支已删除；这不是四套判定语义错误。`);
    }
  }
  for (const alias of aliases) {
    if (!alias.from.startsWith('src/domain/') || SCAN_FILES.includes(alias.from)) continue;
    let text;
    try {
      text = loadText(alias.from, root, fileMap);
    } catch {
      errors.push(`无法读取 ${alias.importer} 引入的 ${alias.from}`);
      continue;
    }
    const entries = ageMapEntries(findVariable(parseText(alias.from, text), alias.exported)?.initializer);
    if (!entries) continue;
    for (const e of entries) {
      sites.push(makeSite('age-map', alias.from, `age-map:${alias.from}:${alias.exported}:${e.civ}:${e.id}=${e.age}`, alias.exported, { constName: alias.exported }));
    }
  }
  applyUsedBy(sites, scannedFns, aliases);
  const map = new Map();
  for (const site of sites) {
    const prev = map.get(site.key);
    if (!prev) map.set(site.key, { ...site, usedBy: [...site.usedBy] });
    else prev.usedBy = IDS.filter((id) => prev.usedBy.includes(id) || site.usedBy.includes(id));
  }
  return { sites: [...map.values()].sort((a, b) => a.key.localeCompare(b.key)), errors };
}

function callErrors(file, fns) {
  const errors = [];
  for (const name of WATCHED) {
    if (!fns.has(name)) continue;
    const banned = new Set([...WATCHED, 'isAvailable']);
    banned.delete(name);
    if (name === 'simTechs') banned.delete('civStatus');
    if (name === 'productionTechs') banned.delete('productionTechAge');
    const seen = new Set();
    const walk = (fnName) => {
      if (seen.has(fnName) || !fns.has(fnName)) return;
      seen.add(fnName);
      const locals = [];
      visit(fns.get(fnName).body, (node) => {
        if (!ts.isCallExpression(node)) return;
        const called = calleeName(node);
        if (!called) return;
        if (banned.has(called)) errors.push(`${file} 的 ${name} 调用了 ${called}。四套科技可用性不能互相替代。`);
        else if (fns.has(called)) locals.push(called);
      });
      for (const local of locals) walk(local);
    };
    walk(name);
  }
  return errors;
}

function nameErrors(sf, file) {
  const errors = [];
  visit(sf, (node) => {
    const named =
      (ts.isFunctionDeclaration(node) && node.name?.text === 'isAvailable') ||
      (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.name.text === 'isAvailable') ||
      (ts.isExportSpecifier(node) && (node.propertyName?.text ?? node.name.text) === 'isAvailable');
    if (named) errors.push(`${file} 出现了 isAvailable。不要把四套收成一个布尔。`);
  });
  return errors;
}

function stringOf(node) {
  const v = unwrap(node);
  if (!v) return null;
  if (ts.isStringLiteral(v) || ts.isNoSubstitutionTemplateLiteral(v)) return v.text;
  if (ts.isBinaryExpression(v) && v.operatorToken.kind === ts.SyntaxKind.PlusToken) {
    const [left, right] = [stringOf(v.left), stringOf(v.right)];
    return left !== null && right !== null ? left + right : null;
  }
  return null;
}

function stringsOf(node) {
  const v = unwrap(node);
  if (!v || !ts.isArrayLiteralExpression(v)) return null;
  const out = [];
  for (const el of v.elements) {
    const text = stringOf(el);
    if (text === null) return null;
    out.push(text);
  }
  return out;
}

function objectFields(node) {
  const v = unwrap(node);
  if (!v || !ts.isObjectLiteralExpression(v)) return null;
  const fields = new Map();
  for (const prop of v.properties) {
    if (!ts.isPropertyAssignment(prop)) return null;
    const key = propName(prop.name);
    if (!key) return null;
    fields.set(key, prop.initializer);
  }
  return fields;
}

const varInit = (sf, name) => unwrap(findVariable(sf, name)?.initializer);

function readContract(sf) {
  const errors = [];
  const limits = stringOf(varInit(sf, 'AVAILABILITY_CHECK_LIMITS'));
  if (!limits) errors.push('AVAILABILITY_CHECK_LIMITS 必须是字符串字面量。');
  else for (const phrase of LIMIT_PHRASES) if (!limits.includes(phrase)) errors.push(`检查边界说明缺少「${phrase}」。`);

  const questions = [];
  const questionObj = objectFields(varInit(sf, 'TECH_AVAILABILITY'));
  if (!questionObj) errors.push('TECH_AVAILABILITY 必须是对象字面量。');
  else {
    if ([...questionObj.keys()].join() !== IDS.join()) errors.push(`四套问题必须恰好是 ${IDS.join('、')}。`);
    for (const id of IDS) {
      const fields = objectFields(questionObj.get(id));
      if (!fields) {
        errors.push(`${id} 的问题定义无法读取。`);
        continue;
      }
      const [asks, definedIn, exportName, consumer] = ['asks', 'definedIn', 'exportName', 'consumer'].map((k) => stringOf(fields.get(k)));
      if (!asks || !definedIn || !exportName || !consumer) errors.push(`${id} 的 asks、definedIn、exportName、consumer 都必须是字符串字面量。`);
      if (exportName && exportName !== id) errors.push(`${id} 的 exportName 必须是它自己，不能指向另一套。`);
      questions.push({ id, asks, definedIn, exportName, consumer });
    }
    const asks = questions.map((item) => item.asks).filter(Boolean);
    if (new Set(asks).size !== asks.length || asks.length !== IDS.length) errors.push('四套问题的问法不能相同。');
  }

  const exceptions = [];
  const list = varInit(sf, 'AVAILABILITY_EXCEPTIONS');
  if (!list || !ts.isArrayLiteralExpression(list)) errors.push('AVAILABILITY_EXCEPTIONS 必须是数组字面量。');
  else {
    list.elements.forEach((el, index) => {
      const fields = objectFields(el);
      if (!fields) {
        errors.push(`第 ${index + 1} 条声明必须是对象字面量，不能调用函数生成。`);
        return;
      }
      const site = stringOf(fields.get('site'));
      if ([...fields.keys()].sort().join() !== EXCEPTION_FIELDS.join()) errors.push(`${site ?? `第 ${index + 1} 条`} 的字段必须是 site、role、differs、because。`);
      const [role, differs, because] = [stringOf(fields.get('role')), stringsOf(fields.get('differs')), stringOf(fields.get('because'))];
      if (!site || !role || !differs || because === null) {
        errors.push(`${site ?? `第 ${index + 1} 条`} 的 site、role、differs、because 都必须是字面量。引用另一张表不算登记。`);
        return;
      }
      exceptions.push({ site, role, differs, because });
    });
  }
  return { limits, questions, exceptions, errors };
}

export const contractErrors = (text) => readContract(parseText('src/domain/techAvailability.ts', text)).errors;

export function matchErrors(sites, declarations) {
  const errors = [];
  const bySite = new Map();
  for (const decl of declarations) {
    if (bySite.has(decl.site)) errors.push(`声明重复：${decl.site}`);
    bySite.set(decl.site, decl);
  }
  const keys = new Set(sites.map((s) => s.key));
  for (const site of sites) {
    const decl = bySite.get(site.key);
    if (!decl) {
      errors.push(`缺声明：${site.key}。只重复文明名不算登记。`);
      continue;
    }
    const role = site.kind === 'display-age' ? 'display-only' : site.usedBy.length || site.kind === 'civ-age' ? 'tech-age' : 'unit-age';
    if (decl.role !== role) errors.push(`${site.key} 的 role 必须是 ${role}，实际是 ${decl.role}。`);
    const used = new Set(site.usedBy);
    const want = IDS.filter((id) => !used.has(id));
    if (!want.length) errors.push(`${site.key} 已经落在全部四套里，不能再当成差异。`);
    else if (decl.differs.length !== want.length || !decl.differs.every((item, i) => item === want[i]))
      errors.push(`${site.key} 的 differs 必须是 ${want.join('、')}，实际是 ${decl.differs.join('、')}。`);
    if ([...decl.because].length < 12) errors.push(`${site.key} 的说明过短。`);
  }
  for (const decl of declarations) if (!keys.has(decl.site)) errors.push(`声明没有对应的手写例外：${decl.site}`);
  return errors;
}

function exportsName(sf, name) {
  let found = false;
  const hasExport = (node) => node.modifiers?.some((mod) => mod.kind === ts.SyntaxKind.ExportKeyword);
  visit(sf, (node) => {
    if (found) return;
    if (ts.isFunctionDeclaration(node) && node.name?.text === name && hasExport(node)) found = true;
    else if (ts.isVariableStatement(node) && hasExport(node) && node.declarationList.declarations.some((d) => ts.isIdentifier(d.name) && d.name.text === name)) found = true;
    else if (ts.isExportSpecifier(node) && (node.propertyName?.text ?? node.name.text) === name) found = true;
  });
  return found;
}

function questionErrors(root, questions, files) {
  const errors = [];
  for (const q of questions) {
    if (!q.definedIn || !q.consumer || !q.exportName) continue;
    let defined;
    try {
      defined = parseText(q.definedIn, loadText(q.definedIn, root, files));
    } catch {
      errors.push(`${q.id} 的定义文件无法读取：${q.definedIn}`);
      continue;
    }
    if (!exportsName(defined, q.exportName)) errors.push(`${q.definedIn} 没有导出 ${q.exportName}。`);
    let consumer;
    try {
      consumer = parseText(q.consumer, loadText(q.consumer, root, files));
    } catch {
      errors.push(`${q.id} 的消费者无法读取：${q.consumer}`);
      continue;
    }
    const spec = valueImportSpecifiers(consumer).find((item) => item.exported === q.exportName)?.module ?? null;
    if (!spec) {
      errors.push(`${q.consumer} 没有以值导入 ${q.exportName}。注释或字符串里出现名字不算。`);
      continue;
    }
    if (spec.startsWith('.')) {
      const resolved = resolveImport(q.consumer, spec, root, files);
      if (!resolved) errors.push(`${q.consumer} 导入 ${q.exportName} 的路径无法解析。`);
      else if (!exportsName(parseText(resolved, loadText(resolved, root, files)), q.exportName))
        errors.push(`${resolved} 没有把 ${q.exportName} 导出给 ${q.consumer}。`);
    }
  }
  return errors;
}

export const questionFileErrors = (questions, entries) => questionErrors(ROOT, questions, new Map(entries.map((e) => [e.name, e.text])));

export function displayForbiddenArea(file) {
  const path = toPosix(file);
  if (path === 'src/domain/production.ts' || path.startsWith('src/features/production/')) return '生产';
  if (path === 'src/domain/simulator.ts' || path === 'src/domain/damageBreakdown.ts' || path.startsWith('src/domain/duel') || path.startsWith('src/features/duel/')) return '战斗';
  if (['src/domain/costPolicy.ts', 'src/domain/costDiscount.ts', 'src/domain/unitCost.ts', 'src/domain/realCost.ts'].includes(path)) return '费用';
  return path.startsWith('src/domain/buildSim') ? '开局模拟' : null;
}

function displayErrorsIn(sf, file) {
  const area = displayForbiddenArea(file);
  if (!area) return [];
  return valueImportSpecifiers(sf)
    .filter((item) => DISPLAY_NAMES.has(item.exported))
    .map((item) => `${file} 将 ${item.exported} 用于${area}。displayUnitAge 只供展示。`);
}

export function auditSources(entries, declarations) {
  const files = new Map(entries.map((e) => [e.name, e.text]));
  const { sites, errors } = collectFromFiles(files, ROOT);
  for (const [name, text] of files) errors.push(...displayErrorsIn(parseText(name, text), name));
  errors.push(...matchErrors(sites, declarations));
  return { sites, errors };
}

export function checkRepo(root = ROOT) {
  const contractPath = 'src/domain/techAvailability.ts';
  const contract = parseText(contractPath, readFileSync(resolve(root, contractPath), 'utf8'));
  const { questions, exceptions, errors: readErrors } = readContract(contract);
  const files = new Map(SCAN_FILES.map((file) => [file, readFileSync(resolve(root, file), 'utf8')]));
  const { sites, errors: scanErrors } = collectFromFiles(files, root);
  const errors = [...readErrors, ...nameErrors(contract, contractPath), ...questionErrors(root, questions, files), ...scanErrors, ...matchErrors(sites, exceptions)];
  for (const file of walkRelFiles(resolve(root, 'src'), root, (rel) => /\.tsx?$/.test(rel) && !rel.endsWith('.d.ts'))) {
    errors.push(...displayErrorsIn(parseText(file, readFileSync(resolve(root, file), 'utf8')), file));
  }
  return { sites, exceptions, questions, errors };
}

function main() {
  const args = process.argv.slice(2);
  if (args.length) {
    console.error(`✗ 未知参数：${args.join(' ')}`);
    process.exit(2);
  }
  let result;
  try {
    result = checkRepo(ROOT);
  } catch (error) {
    console.error(`✗ 科技可用性检查失败：${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  }
  console.log('科技可用性边界');
  console.log(`  扫到的手写例外：${result.sites.length}`);
  console.log(`  已点名声明：${result.exceptions.length}`);
  process.exit(reportErrors(result.errors, { failHeader: '\n✗ 发现未点名或不可互换的漂移：', okMessage: '\n✓ 四套问题仍分开；手写例外都有字面量声明。', prefix: '  - ' }));
}

if (isDirectRun(import.meta.url)) main();
