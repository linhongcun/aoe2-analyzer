#!/usr/bin/env node
/**
 * 机制注册表一致性静态检查（只读 AST）。
 * 用法：node scripts/check-registries.mjs [--root <dir>]
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import ts from 'typescript';
import { isDirectRun, parseRootArg, reportErrors } from './lib/fs-walk.mjs';

const FILES = {
  mechanisms: 'src/domain/buildSimMechanisms.ts',
  notes: 'src/domain/buildSimNotes.ts',
  coverage: 'src/domain/buildSimCoverage.ts',
  parity: 'scripts/build_mechanisms_parity.ts',
  bonusUsage: 'src/domain/bonusSimEval.ts',
  exclusions: 'src/domain/mechanismExclusions.ts',
};
const EXPECTED = { mechanisms: 23, notes: 18, simSupport: 14, parity: 13, bonusUsage: 12 };
const ALLOW = {
  notes: {
    Incas: '复用共享聚落机制，无专属附注',
    Muisca: '复用共享聚落机制，无专属附注',
    Tupi: '复用共享聚落机制，无专属附注',
    Portuguese: '通用行披露（FORAGER_WOOD_NOTE）留在 civSimNotes，不重复进 CIV_NOTES',
    Franks: '只有 freeResearchOnce，没有专属假设/附注',
  },
  simSupport: {
    Incas: '没有逐文明分支；复用共享聚落机制，由通用分类处理',
    Muisca: '没有逐文明分支；复用共享聚落机制，由通用分类处理',
    Tupi: '没有逐文明分支；复用共享聚落机制，由通用分类处理',
    Portuguese: '没有逐文明分支；由通用 classifyCivEffect 分类，无来源原因',
    Shu: '没有逐文明分支；只有 assumptions，由通用分类处理',
    Malians: '没有逐文明分支；只有 assumptions，由通用分类处理',
    Varangians: '没有逐文明分支；只有 assumptions，由通用分类处理',
    Tatars: '没有逐文明分支；atomicGather/assumptions 由通用分类处理',
    Franks: '没有逐文明分支；只有 freeResearchOnce，由通用分类处理',
  },
};

const parse = (root, rel) => {
  try {
    return ts.createSourceFile(rel, readFileSync(resolve(root, rel), 'utf8'), ts.ScriptTarget.Latest, true, rel.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  } catch (error) {
    throw new Error(`无法读取 ${rel}：${error.message}`);
  }
};

const visit = (node, fn) => {
  fn(node);
  ts.forEachChild(node, (child) => visit(child, fn));
};

const findNode = (sf, label, pred) => {
  let found = null;
  visit(sf, (node) => {
    if (!found && pred(node)) found = node;
  });
  if (!found) throw new Error(`找不到${label}`);
  return found;
};

const findVar = (sf, name) => findNode(sf, `变量 ${name}`, (n) => ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.name.text === name);
const propKey = (n) => (ts.isIdentifier(n) || ts.isStringLiteral(n) || ts.isNumericLiteral(n) ? n.text : null);

function objectEntries(sf, name, requireString = false) {
  const init = findVar(sf, name).initializer;
  if (!init || !ts.isObjectLiteralExpression(init)) throw new Error(`${name} 不是对象字面量`);
  const out = new Map();
  for (const prop of init.properties) {
    if (!ts.isPropertyAssignment(prop)) continue;
    const key = propKey(prop.name);
    if (key === null) continue;
    if (requireString && !ts.isStringLiteral(prop.initializer)) throw new Error(`${name}.${key} 的原因必须是字符串字面量`);
    out.set(key, requireString ? prop.initializer.text : prop.initializer);
  }
  return out;
}

function mapKeys(sf, name) {
  const init = findVar(sf, name).initializer;
  if (!init || !ts.isNewExpression(init) || init.expression.getText(sf) !== 'Map') throw new Error(`${name} 不是 new Map([...])`);
  const arg = init.arguments?.[0];
  if (!arg || !ts.isArrayLiteralExpression(arg)) throw new Error(`${name} 的 Map 参数不是数组`);
  const out = [];
  for (const entry of arg.elements) {
    if (ts.isArrayLiteralExpression(entry) && entry.elements[0] && ts.isStringLiteral(entry.elements[0])) out.push(entry.elements[0].text);
  }
  return [...new Set(out)];
}

function simSupportCivs(sf) {
  const fn = findNode(sf, '函数 simSupport', (n) => ts.isFunctionDeclaration(n) && n.name?.text === 'simSupport');
  const out = [];
  visit(fn.body, (node) => {
    if (
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken &&
      ts.isIdentifier(node.left) &&
      node.left.text === 'civ' &&
      ts.isStringLiteral(node.right)
    )
      out.push(node.right.text);
  });
  return [...new Set(out)];
}

function checkGap(label, mechanisms, actual, allow) {
  const errors = [];
  const missing = [...mechanisms].filter((v) => !actual.has(v));
  const allowed = new Set(Object.keys(allow));
  for (const civ of missing) if (!allowed.has(civ)) errors.push(`${label} 缺少未允许的登记：${civ}`);
  for (const civ of allowed) if (!missing.includes(civ)) errors.push(`${label} 的允许缺口已不存在：${civ}（请更新 ALLOW）`);
  for (const civ of [...actual].filter((v) => !mechanisms.has(v))) errors.push(`${label} 有不在 CIV_MECHANISMS 的登记：${civ}`);
  return errors;
}

export function checkRegistries(root = process.cwd()) {
  const mechanisms = [...objectEntries(parse(root, FILES.mechanisms), 'CIV_MECHANISMS').keys()];
  const notes = mapKeys(parse(root, FILES.notes), 'CIV_NOTES');
  const simSupport = simSupportCivs(parse(root, FILES.coverage));
  const parityFile = parse(root, FILES.parity);
  const bonusUsageFile = parse(root, FILES.bonusUsage);
  const exclusions = parse(root, FILES.exclusions);
  const parityExcluded = objectEntries(exclusions, 'PARITY_EXCLUDED', true);
  const bonusUsageExcluded = objectEntries(exclusions, 'BONUS_USAGE_EXCLUDED', true);
  const mechanismsSet = new Set(mechanisms);
  const actual = {
    mechanisms,
    notes,
    simSupport,
    parity: mechanisms.filter((civ) => !parityExcluded.has(civ)),
    bonusUsage: mechanisms.filter((civ) => !bonusUsageExcluded.has(civ)),
  };
  const errors = [];
  const initText = (sf, name) => findVar(sf, name).initializer?.getText(sf) ?? '';
  if (!initText(parityFile, 'special').includes('CIV_MECHANISM_KEYS.filter') || !initText(parityFile, 'special').includes('PARITY_EXCLUDED'))
    errors.push('parity special 必须由 CIV_MECHANISM_KEYS.filter + PARITY_EXCLUDED 派生');
  if (!initText(bonusUsageFile, 'BONUS_USAGE_CIVS').includes('CIV_MECHANISM_KEYS.filter') || !initText(bonusUsageFile, 'BONUS_USAGE_CIVS').includes('BONUS_USAGE_EXCLUDED'))
    errors.push('bonusUsage BONUS_USAGE_CIVS 必须由 CIV_MECHANISM_KEYS.filter + BONUS_USAGE_EXCLUDED 派生');
  if (!initText(bonusUsageFile, 'currentScope').includes('BONUS_USAGE_CIVS.includes')) errors.push('bonusUsage currentScope 必须使用 BONUS_USAGE_CIVS');
  for (const [key, expected] of Object.entries(EXPECTED)) {
    if (actual[key].length !== expected) errors.push(`${key} 数量为 ${actual[key].length}，期望 ${expected}`);
  }
  for (const [label, excluded] of [
    ['parity', parityExcluded],
    ['bonusUsage', bonusUsageExcluded],
  ]) {
    for (const [civ, reason] of excluded) {
      if (!mechanismsSet.has(civ)) errors.push(`${label} 排除项不在 CIV_MECHANISMS：${civ}`);
      if (!reason.trim()) errors.push(`${label} 排除项缺少原因：${civ}`);
    }
  }
  const allow = { ...ALLOW, parity: Object.fromEntries(parityExcluded), bonusUsage: Object.fromEntries(bonusUsageExcluded) };
  for (const [label, list, allowMap] of [
    ['CIV_NOTES', notes, ALLOW.notes],
    ['simSupport', simSupport, ALLOW.simSupport],
    ['parity', actual.parity, allow.parity],
    ['bonusUsage', actual.bonusUsage, allow.bonusUsage],
  ])
    errors.push(...checkGap(label, mechanismsSet, new Set(list), allowMap));
  return { actual, allow, errors };
}

function main() {
  let root;
  try {
    root = parseRootArg(process.argv.slice(2));
  } catch (error) {
    console.error(`✗ ${error.message}`);
    process.exit(2);
  }
  let result;
  try {
    result = checkRegistries(root);
  } catch (error) {
    console.error(`✗ 机制注册表检查失败：${error.message}`);
    process.exit(1);
  }
  const { actual, allow, errors } = result;
  console.log('机制注册表一致性检查');
  console.log(`  CIV_MECHANISMS: ${actual.mechanisms.length}`);
  for (const [label, key] of [
    ['CIV_NOTES', 'notes'],
    ['simSupport 显式分支', 'simSupport'],
    ['parity', 'parity'],
    ['bonusUsage', 'bonusUsage'],
  ])
    console.log(`  ${label}: ${actual[key].length}（允许缺口：${Object.keys(allow[key]).join('、')}）`);
  process.exit(reportErrors(errors, { failHeader: '\n✗ 发现登记漂移：', okMessage: '\n✓ 五组登记一致；允许缺口均有原因。', prefix: '  - ' }));
}

if (isDirectRun(import.meta.url)) main();
