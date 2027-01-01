/**
 * 零运行时静态 AST 护栏：拦截边界编解码/路由文件中未经自有键守卫的动态下标读取与 UPPER_CONST 动态 in。
 * 仅作用于 eslint.config.js 指定的边界文件集（scripts/ 被忽略、不入客户端打包）。
 */
const REVERSE_DICT_RE = /(?:CODE|TOKEN|STR|PARAM|KEY|NAME|SLUG|LABEL|MODE|KIND|TYPE|TASK|PRESET|RES)_TO_|^TO_/i;
const UPPER_CONST_RE = /^[A-Z][A-Z0-9_]*$/;
const UNTRUSTED_KEY_RE = /^raw(?:[A-Z_]|$)|^token$/;
const SAFE_TYPE_RE = /^(?:Readonly)?(?:Map|Set)$/;
const TERMINATING = new Set(['ReturnStatement', 'ThrowStatement', 'ContinueStatement', 'BreakStatement']);
const WRAPPERS = new Set(['TSAsExpression', 'TSNonNullExpression', 'TSSatisfiesExpression', 'ChainExpression', 'ParenthesizedExpression']);
const unwrap = (n) => { while (n && WRAPPERS.has(n.type)) n = n.expression; return n; };
const isLit = (n) => { const u = unwrap(n); return u?.type === 'Literal' || (u?.type === 'TemplateLiteral' && u.expressions.length === 0); };
const isSafeType = (t) => t?.type === 'TSTypeReference' && t.typeName?.type === 'Identifier' && SAFE_TYPE_RE.test(t.typeName.name);
const isStringRecordType = (t) => {
  if (!t || t.type !== 'TSTypeReference') return false;
  const name = t.typeName?.type === 'Identifier' ? t.typeName.name : '', args = t.typeArguments?.params ?? t.typeParameters?.params ?? [];
  return (name === 'Readonly' || name === 'Partial') ? args.length === 1 && isStringRecordType(args[0]) : name === 'Record' && args.length >= 1 && args[0]?.type === 'TSStringKeyword';
};
const isSafeInit = (raw) => {
  const n = unwrap(raw);
  return Boolean((n?.type === 'NewExpression' && (n.callee?.name === 'Map' || n.callee?.name === 'Set'))
    || (n?.type === 'CallExpression' && n.callee?.type === 'MemberExpression' && n.callee.object?.name === 'Object'
      && n.callee.property?.name === 'create' && unwrap(n.arguments[0])?.type === 'Literal' && unwrap(n.arguments[0])?.value === null));
};
const isPlainObjInit = (raw, text) => {
  const n = unwrap(raw);
  if (!n) return false;
  if (n.type === 'ObjectExpression') return true;
  if (n.type === 'CallExpression' && n.callee?.type === 'MemberExpression' && n.callee.object?.name === 'Object')
    return n.callee.property?.name === 'freeze' ? isPlainObjInit(n.arguments[0], text) : n.callee.property?.name === 'fromEntries';
  return n.type === 'CallExpression' && n.callee?.type === 'ArrowFunctionExpression' && n.arguments.length === 0 && !/\bnew\s+(?:Map|Set)\b|Object\.create\(\s*null/.test(text(n));
};
const isExternalDict = (raw) => {
  const n = unwrap(raw), obj = unwrap(n?.object), prop = n?.property?.name;
  return n?.type === 'MemberExpression' && !n.computed && Boolean((obj?.type === 'Identifier' && (obj.name === 'DAT' || obj.name === 'ARMY_RESEARCH' || ((obj.name === 'eco' || obj.name === 'ECO') && prop === 'civEco')))
    || (prop === 't' && (obj?.name === 'trees' || (obj?.type === 'MemberExpression' && obj.property?.name === 'trees'))));
};
const isUntrustedKey = (raw) => {
  const n = unwrap(raw);
  return Boolean(n && ((n.type === 'Identifier' && UNTRUSTED_KEY_RE.test(n.name))
    || (n.type === 'CallExpression' && n.callee?.type === 'MemberExpression' && n.callee.property?.name === 'get')
    || (n.type === 'MemberExpression' && n.computed && (unwrap(n.object)?.name === 'parts' || unwrap(n.object)?.name === 'm'))));
};
const isWriteTarget = (n) => {
  const p = n.parent;
  return Boolean(p && (((p.type === 'AssignmentExpression' || p.type === 'ForInStatement' || p.type === 'ForOfStatement') && p.left === n)
    || ((p.type === 'UpdateExpression' || (p.type === 'UnaryExpression' && p.operator === 'delete')) && p.argument === n)));
};
const alwaysExits = (st) => !st ? false : TERMINATING.has(st.type) ? true
  : st.type === 'BlockStatement' ? st.body.length > 0 && alwaysExits(st.body.at(-1))
  : st.type === 'IfStatement' && alwaysExits(st.consequent) && alwaysExits(st.alternate);
const isOwnCall = (n, code, o, k) => {
  if (n?.type !== 'CallExpression' || n.arguments?.length !== 2 || code(n.arguments[0]) !== o || code(n.arguments[1]) !== k) return false;
  const c = unwrap(n.callee);
  return (c?.type === 'Identifier' && c.name === 'own') || (c?.type === 'MemberExpression' && unwrap(c.object)?.name === 'Object' && c.property?.name === 'hasOwn')
    || (c?.type === 'MemberExpression' && c.property?.name === 'call' && code(c.object).endsWith('hasOwnProperty'));
};

export const noUnguardedCodecLookup = {
  meta: {
    type: 'problem', schema: [],
    messages: {
      unguardedLookup: '编解码/路由边界禁止未经 Object.hasOwn / own() / 集合校验守卫的动态下标读取「{{expr}}」。',
      unguardedIn: '编解码/路由边界禁止对普通对象常量使用动态 in 运算符「{{expr}}」，请改用 Object.hasOwn。',
    },
  },
  create(context) {
    const sc = context.sourceCode, text = (n) => (n ? sc.getText(n) : ''), code = (n) => (n ? sc.getText(unwrap(n)).replace(/\s+/g, '') : '');
    const recordIds = new Set(), upperObjs = new Set(), safeIds = new Set(), localSafe = new WeakMap(), flagsByScope = new WeakMap(), lookups = [], ins = [];
    const ownerFn = (n) => { for (let p = n.parent; p; p = p.parent) if (/Function/.test(p.type)) return p; return null; };
    const getFlags = (n) => { const m = new Map(); for (let p = n; p; p = p.parent) if (flagsByScope.has(p)) for (const [k, v] of flagsByScope.get(p)) if (!m.has(k)) m.set(k, v); return m; };
    const isSafeAt = (n, name) => { if (safeIds.has(name)) return true; for (let p = n; p; p = p.parent) if (localSafe.get(p)?.has(name)) return true; return false; };
    const isEqLit = (n, k, op) => n?.type === 'BinaryExpression' && n.operator === op && ((code(n.left) === k && isLit(n.right)) || (code(n.right) === k && isLit(n.left)));
    const isWhitelist = (raw, k, neg, flags, seen) => {
      const n = unwrap(raw);
      return Boolean(n && (n.type === 'Identifier' && flags.has(n.name) && !seen.has(n.name) ? isWhitelist(flags.get(n.name), k, neg, flags, new Set([...seen, n.name]))
        : n.type === 'UnaryExpression' && n.operator === '!' ? isWhitelist(n.argument, k, !neg, flags, seen)
        : isEqLit(n, k, neg ? '!==' : '===') || (n.type === 'LogicalExpression' && ((!neg && n.operator === '||') || (neg && n.operator === '&&')) && isWhitelist(n.left, k, neg, flags, seen) && isWhitelist(n.right, k, neg, flags, seen))));
    };
    const guards = (raw, o, k, neg, flags, seen = new Set()) => {
      const n = unwrap(raw);
      return Boolean(n && (n.type === 'Identifier' && flags.has(n.name) && !seen.has(n.name) ? guards(flags.get(n.name), o, k, neg, flags, new Set([...seen, n.name]))
        : n.type === 'UnaryExpression' && n.operator === '!' ? guards(n.argument, o, k, !neg, flags, seen)
        : n.type === 'LogicalExpression' ? (((!neg && n.operator === '&&') || (neg && n.operator === '||')) ? (guards(n.left, o, k, neg, flags, seen) || guards(n.right, o, k, neg, flags, seen)) : isWhitelist(n, k, neg, flags, seen))
        : (!neg && (isOwnCall(n, code, o, k) || (n.type === 'CallExpression' && n.callee?.type === 'MemberExpression' && (n.callee.property?.name === 'has' || n.callee.property?.name === 'includes') && n.arguments.length === 1 && code(n.arguments[0]) === k))) || isEqLit(n, k, neg ? '!==' : '===')));
    };
    const isGuarded = (node, o, k) => {
      const flags = getFlags(node);
      for (let cur = node, p = node.parent; p && !/Function|Program/.test(p.type); cur = p, p = p.parent) {
        if ((p.type === 'ConditionalExpression' || p.type === 'IfStatement') && (cur === p.consequent ? guards(p.test, o, k, false, flags) : cur === p.alternate && guards(p.test, o, k, true, flags))) return true;
        if (p.type === 'LogicalExpression' && cur === p.right && (p.operator === '&&' ? guards(p.left, o, k, false, flags) : p.operator === '||' && guards(p.left, o, k, true, flags))) return true;
        if (p.type === 'BlockStatement') for (let i = p.body.indexOf(cur) - 1; i >= 0; i--) { const st = p.body[i]; if (st.type === 'IfStatement' && ((alwaysExits(st.consequent) && guards(st.test, o, k, true, flags)) || (alwaysExits(st.alternate) && guards(st.test, o, k, false, flags)))) return true; }
      }
      return false;
    };
    return {
      VariableDeclarator(node) {
        if (node.id.type !== 'Identifier') return;
        const name = node.id.name, ann = node.id.typeAnnotation?.typeAnnotation, fn = ownerFn(node), decl = node.parent, scope = decl?.parent;
        const top = scope?.type === 'Program' || (scope?.type === 'ExportNamedDeclaration' && scope.parent?.type === 'Program');
        if (isSafeType(ann) || isSafeInit(node.init)) (top ? safeIds : (localSafe.get(scope ?? fn) ?? localSafe.set(scope ?? fn, new Set()).get(scope ?? fn))).add(name);
        else if (top && (isStringRecordType(ann) || (REVERSE_DICT_RE.test(name) && isPlainObjInit(node.init, text)))) recordIds.add(name);
        if (top && UPPER_CONST_RE.test(name) && isPlainObjInit(node.init, text)) upperObjs.add(name);
        if (fn && decl?.kind === 'const' && node.init && scope) (flagsByScope.get(scope) ?? flagsByScope.set(scope, new Map()).get(scope)).set(name, node.init);
      },
      BinaryExpression(node) { if (node.operator === 'in' && !isLit(node.left)) ins.push(node); },
      MemberExpression(node) { if (node.computed && !isLit(node.property) && !isWriteTarget(node)) lookups.push(node); },
      'Program:exit'() {
        for (const n of ins) { const r = unwrap(n.right); if (r?.type === 'Identifier' && upperObjs.has(r.name) && !safeIds.has(r.name)) context.report({ node: n, messageId: 'unguardedIn', data: { expr: text(n) } }); }
        for (const n of lookups) {
          const obj = unwrap(n.object), name = obj?.type === 'Identifier' ? obj.name : '';
          if (obj && !(name && isSafeAt(n, name)) && ((name && recordIds.has(name)) || isExternalDict(obj) || isUntrustedKey(n.property)) && !isGuarded(n, code(obj), code(n.property)))
            context.report({ node: n, messageId: 'unguardedLookup', data: { expr: text(n) } });
        }
      },
    };
  },
};
