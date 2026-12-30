// CSS 语法检查、原生折叠标题守卫、未定义 --color-* / --z-* 变量守卫与魔法 z-index 守卫；超过 800 物理行只告警，任一语法或守卫失败退出 1。
import { readFileSync } from 'node:fs';
import postcss from 'postcss';
import { countPhysicalLines, isDirectRun, walkFiles } from './lib/fs-walk.mjs';

const LEGACY_DIRECT_SUMMARY_SELECTORS = new Set([
  '.con-techs-details > summary',
  '.eco-techs-details > summary',
  '#builds.pane .sbx-reading-shell .sbx-horizon-details > summary',
  '#duel .mix-tech-issue-group > summary',
]);

function splitTopLevel(input, delimiter) {
  const out = [];
  let buf = '';
  let parenDepth = 0;
  let bracketDepth = 0;
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (ch === '\\' && i + 1 < input.length) {
      buf += ch + input[++i];
      continue;
    }
    if (ch === '(') parenDepth++;
    else if (ch === ')' && parenDepth > 0) parenDepth--;
    else if (ch === '[') bracketDepth++;
    else if (ch === ']' && bracketDepth > 0) bracketDepth--;
    if (ch === delimiter && parenDepth === 0 && bracketDepth === 0) {
      if (buf.trim()) out.push(buf.trim());
      buf = '';
      continue;
    }
    buf += ch;
  }
  if (buf.trim()) out.push(buf.trim());
  return out;
}

function findMatchingParen(str, openIndex) {
  let depth = 0;
  for (let i = openIndex; i < str.length; i++) {
    const ch = str[i];
    if (ch === '\\' && i + 1 < str.length) {
      i++;
      continue;
    }
    if (ch === '(') depth++;
    else if (ch === ')') {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function expandFunctionalPseudos(selector) {
  const re = /:(?:is|where)\(/gi;
  let match;
  while ((match = re.exec(selector)) !== null) {
    const openIdx = match.index + match[0].length - 1;
    const closeIdx = findMatchingParen(selector, openIdx);
    if (closeIdx === -1) break;
    const inner = selector.slice(openIdx + 1, closeIdx);
    const branches = splitTopLevel(inner, ',');
    if (branches.length === 0) break;
    const before = selector.slice(0, match.index);
    const after = selector.slice(closeIdx + 1);
    const expanded = [];
    for (const branch of branches) {
      for (const next of expandFunctionalPseudos(`${before}${branch}${after}`)) {
        expanded.push(next.replace(/\s+/g, ' ').trim());
      }
    }
    return expanded;
  }
  return [selector.replace(/\s+/g, ' ').trim()];
}

export function expandSelectorBranches(selector) {
  const out = [];
  for (const part of splitTopLevel(selector, ',')) {
    out.push(...expandFunctionalPseudos(part));
  }
  return out;
}

function splitLastCombinator(branch) {
  let parenDepth = 0;
  let bracketDepth = 0;
  let lastStart = -1;
  let lastEnd = -1;
  let lastComb = '';
  for (let i = 0; i < branch.length; i++) {
    const ch = branch[i];
    if (ch === '\\' && i + 1 < branch.length) {
      i++;
      continue;
    }
    if (ch === '(') parenDepth++;
    else if (ch === ')' && parenDepth > 0) parenDepth--;
    else if (ch === '[') bracketDepth++;
    else if (ch === ']' && bracketDepth > 0) bracketDepth--;
    if (parenDepth > 0 || bracketDepth > 0) continue;
    if (ch === '>' || ch === '+' || ch === '~') {
      let s = i;
      while (s > 0 && /\s/.test(branch[s - 1])) s--;
      let e = i + 1;
      while (e < branch.length && /\s/.test(branch[e])) e++;
      lastStart = s;
      lastEnd = e;
      lastComb = ch;
      i = e - 1;
    } else if (/\s/.test(ch)) {
      const s = i;
      let e = i;
      while (e < branch.length && /\s/.test(branch[e])) e++;
      if (e < branch.length && branch[e] !== '>' && branch[e] !== '+' && branch[e] !== '~') {
        lastStart = s;
        lastEnd = e;
        lastComb = ' ';
      }
      i = e - 1;
    }
  }
  if (lastStart === -1) return { ancestor: '', combinator: '', subject: branch };
  return {
    ancestor: branch.slice(0, lastStart).trim(),
    combinator: lastComb,
    subject: branch.slice(lastEnd).trim(),
  };
}

function stripAttrsAndPseudos(compound) {
  return compound
    .replace(/\[[^\]]*\]/g, '')
    .replace(/::[\w-]+/g, '')
    .replace(/:[\w-]+(?:\([^)]*\))?/g, '');
}

function targetsSummaryElement(subject) {
  if (/::(?:marker|-webkit-details-marker|before|after)\b/i.test(subject)) return false;
  const base = stripAttrsAndPseudos(subject).trim();
  return /^summary(?:[.#]|$)/i.test(base);
}

function extractClasses(selectorPart) {
  return [...selectorPart.matchAll(/\.([a-zA-Z_-][\w-]*)/g)].map((m) => m[1]);
}

function ruleHidesNativeMarker(rule) {
  const hits = [];
  rule.walkDecls((decl) => {
    const prop = decl.prop.toLowerCase();
    const val = decl.value.replace(/!important/gi, '').trim().toLowerCase();
    if (prop === 'display' && val !== 'list-item') {
      hits.push(`display:${val}`);
    } else if (prop === 'list-style' && /\bnone\b/.test(val)) {
      hits.push(`list-style:${val}`);
    } else if (prop === 'list-style-type' && val === 'none') {
      hits.push(`list-style-type:${val}`);
    }
  });
  return hits;
}

function collectIndicatorScopes(root) {
  const openClasses = new Set();
  const pseudoSummaryClasses = new Set();
  root.walkRules((rule) => {
    for (const branch of expandSelectorBranches(rule.selector)) {
      const classes = extractClasses(branch);
      if (classes.length === 0) continue;
      if (/\[open\]/i.test(branch)) {
        const hasCue =
          /(?:chev|caret|arrow|expand|collapse|toggle|marker)/i.test(branch) ||
          /(?:^|[\s>+~])(?:\.ic|svg)\b/i.test(branch);
        if (hasCue) {
          for (const cls of classes) openClasses.add(cls);
        }
      }
      if (/summary::(?:before|after)\b/i.test(branch) || /::(?:before|after)\b/i.test(branch)) {
        const hasShape = rule.nodes?.some(
          (n) => n.type === 'decl' && /^(?:content|border|background|width|height)$/i.test(n.prop),
        );
        if (hasShape && /\bsummary\b/i.test(branch)) {
          for (const cls of classes) pseudoSummaryClasses.add(cls);
        }
      }
    }
  });
  return { openClasses, pseudoSummaryClasses };
}

function hasScopedCue(classes, { openClasses, pseudoSummaryClasses }) {
  return classes.some((cls) => openClasses.has(cls) || pseudoSummaryClasses.has(cls));
}

function isDsDisclosureBranch(ancestor, combinator, subject) {
  if (combinator !== '>' || !targetsSummaryElement(subject)) return false;
  const { subject: parent } = splitLastCombinator(ancestor);
  return /(?:^|\.)ds-disclosure(?:$|[.#[:])/i.test(parent);
}

/** 检测宽泛或缺少显式开合指示约定的 summary 规则。 */
export function findUnsafeSummaryRules(cssText, from = '<inline>') {
  const root = postcss.parse(cssText, { from });
  const scopes = collectIndicatorScopes(root);
  const violations = [];
  root.walkRules((rule) => {
    const markerHits = ruleHidesNativeMarker(rule);
    if (markerHits.length === 0) return;
    for (const branch of expandSelectorBranches(rule.selector)) {
      const { ancestor, combinator, subject } = splitLastCombinator(branch);
      if (!targetsSummaryElement(subject)) continue;
      if (isDsDisclosureBranch(ancestor, combinator, subject)) continue;
      if (LEGACY_DIRECT_SUMMARY_SELECTORS.has(branch)) continue;

      const normalizedSubject = stripAttrsAndPseudos(subject).trim();
      const subjectClasses = extractClasses(normalizedSubject);
      const { subject: immediateParent } = splitLastCombinator(ancestor);
      const immediateParentClasses = extractClasses(immediateParent);
      const ancestorClasses = extractClasses(ancestor);

      // 宽泛后代选择器或裸 summary / 无类名 details > summary 一律拦截。
      if (combinator === ' ' || (combinator === '' && subjectClasses.length === 0)) {
        violations.push({
          file: from,
          line: rule.source?.start?.line ?? 1,
          selector: branch,
          decls: markerHits,
          reason: 'broad-summary-selector',
        });
        continue;
      }
      if (combinator === '>' && immediateParentClasses.length === 0 && ancestorClasses.length === 0) {
        violations.push({
          file: from,
          line: rule.source?.start?.line ?? 1,
          selector: branch,
          decls: markerHits,
          reason: 'unscoped-direct-summary',
        });
        continue;
      }

      // 直接子选择器或带类名 summary 需配套显式开合指示规则。
      const ownerClasses = [
        ...subjectClasses,
        ...immediateParentClasses,
        ...(immediateParentClasses.length === 0 ? ancestorClasses : []),
      ];
      if (!hasScopedCue(ownerClasses, scopes)) {
        violations.push({
          file: from,
          line: rule.source?.start?.line ?? 1,
          selector: branch,
          decls: markerHits,
          reason: 'missing-disclosure-cue',
        });
      }
    }
  });
  return violations;
}

function stripCssStrings(value) {
  let out = '';
  for (let i = 0; i < value.length; i++) {
    const ch = value[i];
    if (ch === '\\' && i + 1 < value.length) {
      out += value[i] + value[i + 1];
      i++;
      continue;
    }
    if (ch === '"' || ch === "'") {
      const quote = ch;
      out += ' ';
      i++;
      while (i < value.length) {
        if (value[i] === '\\' && i + 1 < value.length) {
          if (value[i + 1] === '\n') out += '\n';
          i += 2;
          continue;
        }
        if (value[i] === '\n') out += '\n';
        if (value[i] === quote) break;
        i++;
      }
      out += ' ';
      continue;
    }
    out += ch;
  }
  return out;
}

function extractVarRefsByPrefix(value, prefix) {
  const clean = stripCssStrings(value);
  const refs = [];
  const escaped = prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`\\bvar\\(\\s*(${escaped}[a-zA-Z0-9_-]+)`, 'g');
  let match;
  while ((match = re.exec(clean)) !== null) {
    const varStart = match.index + match[0].indexOf(match[1]);
    const lineOffset = clean.slice(0, varStart).split('\n').length - 1;
    refs.push({ variable: match[1], lineOffset });
  }
  return refs;
}

const ALLOWED_Z_KEYWORDS = new Set(['auto', 'inherit', 'initial', 'unset', 'revert', 'revert-layer']);
const LOCAL_Z_INT_RE = /^(?:-1|[0123])$/;
const Z_TOKEN_VAR_RE = /^var\(\s*--z-[a-zA-Z0-9_-]+\s*\)$/;
const Z_TOKEN_CALC_RE = /^calc\(\s*var\(\s*--z-[a-zA-Z0-9_-]+\s*\)\s*(?:[+-]\s*[0-3]\s*)?\)$/;

/** 判断单个 z-index 声明值是否符合 --z-* 令牌或局部堆叠（-1/0/1/2/3）规则。 */
export function isAllowedZIndexValue(rawValue) {
  const value = String(rawValue ?? '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/!important/gi, '')
    .trim();
  if (!value) return false;
  if (ALLOWED_Z_KEYWORDS.has(value.toLowerCase())) return true;
  if (LOCAL_Z_INT_RE.test(value)) return true;
  if (Z_TOKEN_VAR_RE.test(value)) return true;
  return Z_TOKEN_CALC_RE.test(value);
}

/** 扫描 CSS 中绕过 --z-* 令牌的全局裸数字 z-index 声明（放行关键字与 -1/0/1/2/3 局部堆叠）。 */
export function findMagicZIndex(cssText, from = '<inline>') {
  const root = postcss.parse(cssText, { from });
  const violations = [];
  root.walkDecls(/^z-index$/i, (decl) => {
    if (!isAllowedZIndexValue(decl.value)) {
      violations.push({
        file: from,
        line: decl.source?.start?.line ?? 1,
        value: decl.value.trim(),
      });
    }
  });
  return violations;
}

function findUndefinedVarsByPrefix(entries, prefix) {
  const defined = new Set();
  const parsed = entries.map((entry) => {
    const root = entry.root ?? postcss.parse(entry.text, { from: entry.file });
    root.walkDecls((decl) => {
      if (decl.prop.startsWith('--')) defined.add(decl.prop);
    });
    return { file: entry.file, root };
  });
  const violations = [];
  for (const { file, root } of parsed) {
    root.walkDecls((decl) => {
      const baseLine = decl.source?.start?.line ?? 1;
      for (const ref of extractVarRefsByPrefix(decl.value, prefix)) {
        if (!defined.has(ref.variable)) {
          violations.push({ file, line: baseLine + ref.lineOffset, variable: ref.variable });
        }
      }
    });
  }
  return violations;
}

/** 扫描一组已解析 CSS 文件中的未定义 --color-* 自定义属性引用（回退不掩盖未定义）。 */
export function findUndefinedColorVars(entries) {
  return findUndefinedVarsByPrefix(entries, '--color-');
}

/** 扫描一组已解析 CSS 文件中的未定义 --z-* 自定义属性引用（回退不掩盖未定义）。 */
export function findUndefinedZIndexVars(entries) {
  return findUndefinedVarsByPrefix(entries, '--z-');
}

export function checkCssDirectory(dir = 'src') {
  const files = walkFiles(dir, { filter: (p) => p.endsWith('.css') });
  let syntaxErrors = 0;
  const disclosureViolations = [];
  const zIndexViolations = [];
  const parsedEntries = [];
  for (const f of files) {
    const text = readFileSync(f, 'utf8');
    const lines = countPhysicalLines(text);
    if (lines > 800) console.warn(`${f}: ${lines} 行，超过 800 行，建议按职责拆分（只报告）。`);
    try {
      const root = postcss.parse(text, { from: f });
      parsedEntries.push({ file: f, root });
      disclosureViolations.push(...findUnsafeSummaryRules(text, f));
      zIndexViolations.push(...findMagicZIndex(text, f));
    } catch (e) {
      syntaxErrors++;
      console.error(`${f}:${e.line ?? '?'}:${e.column ?? '?'} ${e.reason ?? e.message}`);
    }
  }
  const undefinedColorVars = findUndefinedColorVars(parsedEntries);
  const undefinedZIndexVars = findUndefinedZIndexVars(parsedEntries);
  return { filesCount: files.length, syntaxErrors, disclosureViolations, undefinedColorVars, zIndexViolations, undefinedZIndexVars };
}

if (isDirectRun(import.meta.url)) {
  const { filesCount, syntaxErrors, disclosureViolations, undefinedColorVars, zIndexViolations, undefinedZIndexVars } = checkCssDirectory(
    process.argv[2] ?? 'src',
  );
  for (const v of disclosureViolations) {
    console.error(`${v.file}:${v.line} [${v.reason}] "${v.selector}" (${v.decls.join(', ')}) 缺少 .ds-disclosure 或显式开合指示约定`);
  }
  for (const v of undefinedColorVars) {
    console.error(`${v.file}:${v.line} 未定义的颜色变量 ${v.variable}`);
  }
  for (const v of zIndexViolations) {
    console.error(`${v.file}:${v.line} 禁止裸数字/非令牌 z-index: ${v.value}（请改用 src/shared/styles/tokens.css 中的 --z-* 令牌；仅允许关键字与 -1/0/1/2/3 局部堆叠）`);
  }
  for (const v of undefinedZIndexVars) {
    console.error(`${v.file}:${v.line} 未定义的层级变量 ${v.variable}`);
  }
  const totalBad = syntaxErrors + disclosureViolations.length + undefinedColorVars.length + zIndexViolations.length + undefinedZIndexVars.length;
  console.log(
    `CSS 检查：${filesCount} 个文件，${syntaxErrors} 个语法错误，${disclosureViolations.length} 个折叠提示违规，${undefinedColorVars.length} 个未定义颜色变量，${zIndexViolations.length} 个魔法 z-index 违规，${undefinedZIndexVars.length} 个未定义层级变量`,
  );
  process.exit(totalBad ? 1 : 0);
}
