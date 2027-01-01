import ts from 'typescript';

export const RELIC_RETRY_CONSUMER = 'src/shared/hooks/useRelicIncomeData.ts';
export const RELIC_RETRY_CONSUMERS = Object.freeze([RELIC_RETRY_CONSUMER]);
export const RELIC_RETRY_LITERAL = '../../data/relicIncome';
export const RETRYABLE_MODULE_CONSUMER = 'src/features/builds/custom/useRetryableModule.ts';
const RELIC_RETRY_PATH_REGEX = '/\\/(?:assets\\/relicIncome-[^/]+\\.js|src\\/data\\/relicIncome\\.ts)$/';
const RELIC_ERROR_URL_REGEX = String.raw`/https?:\/\/\S+\/(?:assets\/relicIncome-[^/\s"'()]+\.js|src\/data\/relicIncome\.ts)(?:\?[^\s"'()]*)?/i`;
const RETRYABLE_JS_URL_REGEX = String.raw`/https?:\/\/[^\s"'()<>]+\/(?:assets\/[^/\s"'()<>]+\.js|src\/[^\s"'()<>?]+\.tsx?)(?:\?[^\s"'()<>#]*)?/i`;
const RETRYABLE_PATH_PREFIX_REGEX = '/^\\/(?:assets\\/|src\\/)/';
const SK = ts.SyntaxKind;

function walkAst(node: ts.Node, visit: (node: ts.Node) => void) {
  visit(node);
  ts.forEachChild(node, (child) => walkAst(child, visit));
}

function collectAst<T extends ts.Node>(root: ts.Node, pred: (n: ts.Node) => n is T): T[] {
  const out: T[] = [];
  walkAst(root, (n) => { if (pred(n)) out.push(n); });
  return out;
}

const isId = (n: ts.Node | undefined, name: string) => Boolean(n && ts.isIdentifier(n) && n.text === name);
const isNull = (n: ts.Expression | undefined) => Boolean(n && n.kind === SK.NullKeyword);
const isStr = (n: ts.Node | undefined, v: string) => Boolean(n && ts.isStringLiteral(n) && n.text === v);
const isNum = (n: ts.Node | undefined, v: string) => Boolean(n && ts.isNumericLiteral(n) && n.text === v);
const isProp = (n: ts.Node | undefined, obj: string, prop: string) =>
  Boolean(n && ts.isPropertyAccessExpression(n) && n.name.text === prop && isId(n.expression, obj));
const isBin = (n: ts.Node | undefined, op: ts.SyntaxKind): n is ts.BinaryExpression =>
  Boolean(n && ts.isBinaryExpression(n) && n.operatorToken.kind === op);
const isCall = (n: ts.Node | undefined, name: string, argc: number): n is ts.CallExpression =>
  Boolean(n && ts.isCallExpression(n) && isId(n.expression, name) && n.arguments.length === argc);
const isMethodCall = (n: ts.Node | undefined, obj: string, prop: string, argc: number): n is ts.CallExpression =>
  Boolean(n && ts.isCallExpression(n) && isProp(n.expression, obj, prop) && n.arguments.length === argc);
const isNew = (n: ts.Node | undefined, name: string, argc: number): n is ts.NewExpression =>
  Boolean(n && ts.isNewExpression(n) && isId(n.expression, name) && n.arguments?.length === argc);
const isImportCall = (n: ts.Node): n is ts.CallExpression => ts.isCallExpression(n) && n.expression.kind === SK.ImportKeyword;
const isWinLoc = (n: ts.Node | undefined, prop: string) =>
  Boolean(n && ts.isPropertyAccessExpression(n) && n.name.text === prop && isProp(n.expression, 'window', 'location'));
const isOriginBin = (n: ts.Node, obj: string, op: ts.SyntaxKind) =>
  isBin(n, op) && ((isProp(n.left, obj, 'origin') && isWinLoc(n.right, 'origin')) || (isWinLoc(n.left, 'origin') && isProp(n.right, obj, 'origin')));
const isSinglePropObj = (n: ts.Node | undefined, key: string, checkVal: (e: ts.Expression) => boolean) =>
  Boolean(n && ts.isObjectLiteralExpression(n) && n.properties.length === 1 && ts.isPropertyAssignment(n.properties[0]!) && isId(n.properties[0]!.name, key) && checkVal(n.properties[0]!.initializer));
const isRetrySearchParams = (n: ts.Node) => Boolean(ts.isPropertyAccessExpression(n) && isProp(n.expression, 'retryUrl', 'searchParams'));
const isObserverTakeUrl = (n: ts.Expression | undefined) =>
  Boolean(n && ts.isCallExpression(n) && n.arguments.length === 0 && ts.isPropertyAccessExpression(n.expression) && n.expression.name.text === 'takeUrl' && isProp(n.expression.expression, 'observerRef', 'current'));

function findSingleConstInit(root: ts.Node, name: string) {
  const list = collectAst(root, (n): n is ts.VariableDeclaration => ts.isVariableDeclaration(n) && isId(n.name, name));
  const decl = list.length === 1 ? list[0]! : undefined;
  return decl && ts.isVariableDeclarationList(decl.parent) && (decl.parent.flags & ts.NodeFlags.Const) !== 0 && decl.initializer ? decl : undefined;
}

function findSingleFn(source: ts.SourceFile, name: string) {
  const list = collectAst(source, (n): n is ts.FunctionDeclaration => ts.isFunctionDeclaration(n) && n.name?.text === name);
  return list.length === 1 ? list[0]! : undefined;
}

const collectReturns = (root: ts.Node) => collectAst(root, ts.isReturnStatement).map((r) => r.expression).filter((e): e is ts.Expression => Boolean(e));

function nearestAncestor<T extends ts.Node>(node: ts.Node, guard: (n: ts.Node) => n is T): T | undefined {
  for (let cur = node.parent; cur; cur = cur.parent) if (guard(cur)) return cur;
  return undefined;
}

const isEmptyRetryPropStmt = (stmt: ts.Statement, prop: 'search' | 'hash') =>
  Boolean(ts.isExpressionStatement(stmt) && isBin(stmt.expression, SK.EqualsToken) && isProp(stmt.expression.left, 'retryUrl', prop) && isStr(stmt.expression.right, ''));

function isRelicRetryParamStmt(stmt: ts.Statement, source: ts.SourceFile) {
  if (!ts.isExpressionStatement(stmt) || !ts.isCallExpression(stmt.expression)) return false;
  const { expression: callee, arguments: args } = stmt.expression;
  const [name, value] = args;
  return Boolean(
    ts.isPropertyAccessExpression(callee) && callee.name.text === 'set' && isRetrySearchParams(callee) &&
    args.length === 2 && isStr(name, 'relic-retry') && value && ts.isTemplateExpression(value) && value.getText(source) === '`${attempt}-${requestId}`',
  );
}

function hasExactRetryImportBlock(call: ts.CallExpression, source: ts.SourceFile) {
  const [ret, block, ifStmt] = [nearestAncestor(call, ts.isReturnStatement), nearestAncestor(call, ts.isBlock), nearestAncestor(call, ts.isIfStatement)];
  if (!ret || !block || !ifStmt || !isId(ifStmt.expression, 'sameRelicAsset') || ifStmt.thenStatement !== block) return false;
  const stmts = [...block.statements];
  return stmts.length === 4 && stmts[3] === ret && isEmptyRetryPropStmt(stmts[0]!, 'search') && isEmptyRetryPropStmt(stmts[1]!, 'hash') && isRelicRetryParamStmt(stmts[2]!, source);
}

function hasExactRetryUrlMutations(source: ts.SourceFile) {
  const paramCalls = collectAst(source, (n): n is ts.CallExpression => ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression) && isRetrySearchParams(n.expression));
  const propWrites = collectAst(source, (n): n is ts.BinaryExpression => isBin(n, SK.EqualsToken) && ts.isPropertyAccessExpression(n.left) && isId(n.left.expression, 'retryUrl'));
  const bufferMutated = collectAst(source, (n): n is ts.Identifier => ts.isIdentifier(n) && (n.text === 'setResourceTimingBufferSize' || n.text === 'clearResourceTimings')).length > 0;
  const props = propWrites.map((w) => (ts.isPropertyAccessExpression(w.left) ? w.left.name.text : '')).sort();
  return (
    paramCalls.length === 1 && ts.isPropertyAccessExpression(paramCalls[0]!.expression) && paramCalls[0]!.expression.name.text === 'set' &&
    propWrites.length === 2 && props.join(',') === 'hash,search' && propWrites.every((w) => isStr(w.right, '')) && !bufferMutated
  );
}

function hasStaticRelicFallback(source: ts.SourceFile) {
  const init = findSingleConstInit(source, 'loadModule')?.initializer;
  if (!init || !ts.isArrowFunction(init) || !ts.isBlock(init.body)) return false;
  const last = init.body.statements.at(-1);
  if (!last || !ts.isReturnStatement(last) || !last.expression || !isImportCall(last.expression)) return false;
  const [spec] = last.expression.arguments;
  return Boolean(spec && ts.isStringLiteralLike(spec) && spec.text === RELIC_RETRY_LITERAL);
}

function hasExactErrorExtractor(source: ts.SourceFile) {
  const body = findSingleFn(source, 'relicModuleUrlFromError')?.body;
  if (!body) return false;
  const [match, parsed] = [findSingleConstInit(body, 'match'), findSingleConstInit(body, 'parsed')];
  if (!match || !parsed) return false;
  const matchOk = Boolean(
    isMethodCall(match.initializer, 'message', 'match', 1) &&
    ts.isRegularExpressionLiteral(match.initializer.arguments[0]!) && match.initializer.arguments[0]!.getText(source) === RELIC_ERROR_URL_REGEX,
  );
  const parsedOk = Boolean(
    isNew(parsed.initializer, 'URL', 1) &&
    ts.isElementAccessExpression(parsed.initializer.arguments![0]!) &&
    isId(parsed.initializer.arguments![0]!.expression, 'match') && isNum(parsed.initializer.arguments![0]!.argumentExpression, '0'),
  );
  const tries = collectAst(body, ts.isTryStatement);
  if (!matchOk || !parsedOk || tries.length !== 1) return false;
  const stmts = [...tries[0]!.tryBlock.statements];
  if (stmts.length !== 3) return false;
  const guard = stmts[1]!;
  const guardOk = Boolean(
    ts.isIfStatement(guard) && ts.isReturnStatement(guard.thenStatement) && isNull(guard.thenStatement.expression) &&
    isBin(guard.expression, SK.AmpersandAmpersandToken) && isOriginBin(guard.expression.right, 'parsed', SK.ExclamationEqualsEqualsToken),
  );
  if (!ts.isVariableStatement(stmts[0]!) || stmts[0]!.declarationList.declarations[0] !== parsed || !guardOk || !ts.isReturnStatement(stmts[2]!) || !isProp(stmts[2]!.expression, 'parsed', 'href')) {
    return false;
  }
  const returns = collectReturns(body);
  return returns.length >= 3 && returns.some(isNull) && returns.some((e) => isProp(e, 'parsed', 'href')) && returns.every((e) => isNull(e) || isProp(e, 'parsed', 'href'));
}

function hasExactEntriesExtractor(source: ts.SourceFile) {
  const body = findSingleFn(source, 'relicModuleUrlFromEntries')?.body;
  if (!body) return false;
  const loops = collectAst(body, ts.isForStatement);
  if (loops.length !== 1) return false;
  const loop = loops[0]!;
  const initDecl = loop.initializer && ts.isVariableDeclarationList(loop.initializer) && loop.initializer.declarations.length === 1 ? loop.initializer.declarations[0]! : undefined;
  const reverseLoop = Boolean(
    initDecl && isId(initDecl.name, 'index') &&
    isBin(initDecl.initializer, SK.MinusToken) && isProp(initDecl.initializer.left, 'entries', 'length') && isNum(initDecl.initializer.right, '1') &&
    isBin(loop.condition, SK.GreaterThanEqualsToken) && isId(loop.condition.left, 'index') && isNum(loop.condition.right, '0') &&
    isBin(loop.incrementor, SK.MinusEqualsToken) && isId(loop.incrementor.left, 'index') && isNum(loop.incrementor.right, '1'),
  );
  const urlInit = findSingleConstInit(loop.statement, 'url')?.initializer;
  const arg = isCall(urlInit, 'relicModuleUrlFromError', 1) ? urlInit.arguments[0]! : undefined;
  const validArg = Boolean(
    isBin(arg, SK.QuestionQuestionToken) && isStr(arg.right, '') &&
    ts.isPropertyAccessExpression(arg.left) && arg.left.name.text === 'name' &&
    ts.isElementAccessExpression(arg.left.expression) && isId(arg.left.expression.expression, 'entries') && isId(arg.left.expression.argumentExpression, 'index'),
  );
  const returns = collectReturns(body);
  return reverseLoop && validArg && returns.length === 2 && returns.some(isNull) && returns.some((e) => isId(e, 'url')) && returns.every((e) => isNull(e) || isId(e, 'url'));
}

function hasExactPerformanceExtractor(source: ts.SourceFile) {
  const body = findSingleFn(source, 'relicModuleUrlFromPerformance')?.body;
  if (!body) return false;
  const isPerfReturn = (e: ts.Expression) =>
    Boolean(isCall(e, 'relicModuleUrlFromEntries', 1) && isMethodCall(e.arguments[0], 'performance', 'getEntriesByType', 1) && isStr(e.arguments[0]!.arguments[0], 'resource'));
  const returns = collectReturns(body);
  return returns.length === 2 && returns.some(isNull) && returns.some(isPerfReturn) && returns.every((e) => isNull(e) || isPerfReturn(e));
}

function hasExactObserverExtractor(source: ts.SourceFile) {
  const fn = findSingleFn(source, 'observeRelicModuleUrl');
  const body = fn?.body;
  if (!fn || !body || fn.parameters.length !== 1 || !isId(fn.parameters[0]!.name, 'onUrl')) return false;
  const observerInit = findSingleConstInit(body, 'observer')?.initializer;
  if (!isNew(observerInit, 'PerformanceObserver', 1)) return false;
  const cb = observerInit.arguments![0]!;
  if (!ts.isArrowFunction(cb) || cb.parameters.length !== 1 || !isId(cb.parameters[0]!.name, 'list') || !ts.isBlock(cb.body)) return false;
  const urlInit = findSingleConstInit(cb.body, 'url')?.initializer;
  if (!isCall(urlInit, 'relicModuleUrlFromEntries', 1) || !isMethodCall(urlInit.arguments[0], 'list', 'getEntries', 0)) return false;

  const onUrlCalls = collectAst(body, (n): n is ts.CallExpression => ts.isCallExpression(n) && isId(n.expression, 'onUrl'));
  const observeCalls = collectAst(body, (n): n is ts.CallExpression => isMethodCall(n, 'observer', 'observe', 1));
  const returnObjs = collectReturns(body).filter(ts.isObjectLiteralExpression);
  if (onUrlCalls.length !== 1 || onUrlCalls[0]!.arguments.length !== 1 || !isId(onUrlCalls[0]!.arguments[0], 'url')) return false;
  if (observeCalls.length !== 1 || !isSinglePropObj(observeCalls[0]!.arguments[0], 'type', (e) => isStr(e, 'resource')) || returnObjs.length !== 1) return false;
  const takeProp = returnObjs[0]!.properties.find((p) => ts.isPropertyAssignment(p) && isId(p.name, 'takeUrl'));
  if (!takeProp || !ts.isPropertyAssignment(takeProp) || !ts.isArrowFunction(takeProp.initializer)) return false;
  const takeBody = ts.isParenthesizedExpression(takeProp.initializer.body) ? takeProp.initializer.body.expression : takeProp.initializer.body;
  return Boolean(
    ts.isConditionalExpression(takeBody) && isCall(takeBody.whenTrue, 'relicModuleUrlFromEntries', 1) &&
    isMethodCall(takeBody.whenTrue.arguments[0], 'observer', 'takeRecords', 0) && isNull(takeBody.whenFalse),
  );
}

function hasExpectedModuleUrlSources(source: ts.SourceFile) {
  const initOf = (name: string) => findSingleConstInit(source, name)?.initializer;
  const [session, moduleRef, observerRef, pending, loaded, failed] = [
    initOf('sessionRelicModuleUrl'), initOf('moduleUrlRef'), initOf('observerRef'),
    initOf('observedPendingUrl'), initOf('loadedModuleUrl'), initOf('failedModuleUrl'),
  ];
  const ok =
    isSinglePropObj(session, 'current', isNull) &&
    isCall(moduleRef, 'useRef', 1) && isProp(moduleRef.arguments[0], 'sessionRelicModuleUrl', 'current') &&
    isCall(observerRef, 'useRef', 1) && isNull(observerRef.arguments[0]) &&
    isBin(pending, SK.QuestionQuestionToken) && isObserverTakeUrl(pending.left) && isProp(pending.right, 'sessionRelicModuleUrl', 'current') &&
    Boolean(loaded && ts.isConditionalExpression(loaded) && isCall(loaded.whenTrue, 'relicModuleUrlFromError', 1) && isProp(loaded.whenTrue.arguments[0], 'module', 'RELIC_INCOME_MODULE_URL') && isNull(loaded.whenFalse)) &&
    isBin(failed, SK.QuestionQuestionToken) && isBin(failed.left, SK.QuestionQuestionToken) &&
    isObserverTakeUrl(failed.left.left) && isCall(failed.left.right, 'relicModuleUrlFromPerformance', 0) &&
    isCall(failed.right, 'relicModuleUrlFromError', 1) && isId(failed.right.arguments[0], 'error');
  if (!ok) return false;

  const writesTo = (obj: string) => collectAst(source, (n): n is ts.BinaryExpression => isBin(n, SK.EqualsToken) && isProp(n.left, obj, 'current'));
  const rhsNames = ['observedUrl', 'observedPendingUrl', 'loadedModuleUrl', 'failedModuleUrl'] as const;
  const exactWrites = (writes: ts.BinaryExpression[]) =>
    writes.length === rhsNames.length && rhsNames.every((name) => writes.filter((w) => isId(w.right, name)).length === 1);
  const isObserverStart = (e: ts.Expression) =>
    Boolean(isCall(e, 'observeRelicModuleUrl', 1) && ts.isArrowFunction(e.arguments[0]!) && e.arguments[0]!.parameters.length === 1 && isId(e.arguments[0]!.parameters[0]!.name, 'observedUrl'));
  const observerWrites = writesTo('observerRef');
  return (
    exactWrites(writesTo('moduleUrlRef')) && exactWrites(writesTo('sessionRelicModuleUrl')) &&
    observerWrites.filter((w) => isObserverStart(w.right)).length === 1 && observerWrites.every((w) => isNull(w.right) || isObserverStart(w.right))
  );
}

export function isAuditedRelicRetryImport(text: string, path: string) {
  if (!RELIC_RETRY_CONSUMERS.includes(path)) return false;
  const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
  const nonliteral = collectAst(source, (n): n is ts.CallExpression => isImportCall(n) && Boolean(n.arguments[0] && !ts.isStringLiteralLike(n.arguments[0])));
  if (nonliteral.length !== 1 || !hasStaticRelicFallback(source) || !isProp(nonliteral[0]!.arguments[0], 'retryUrl', 'href')) return false;

  const [base, retryUrl, sameRelicAsset] = [
    findSingleConstInit(source, 'base')?.initializer,
    findSingleConstInit(source, 'retryUrl')?.initializer,
    findSingleConstInit(source, 'sameRelicAsset')?.initializer,
  ];
  const baseOk = Boolean(base && ts.isConditionalExpression(base) && isId(base.condition, 'manual') && isProp(base.whenTrue, 'moduleUrlRef', 'current') && isNull(base.whenFalse));
  const retryUrlOk = Boolean(isNew(retryUrl, 'URL', 2) && isId(retryUrl.arguments![0], 'base') && isWinLoc(retryUrl.arguments![1], 'href'));
  const guardOk = Boolean(
    isBin(sameRelicAsset, SK.AmpersandAmpersandToken) && isOriginBin(sameRelicAsset.left, 'retryUrl', SK.EqualsEqualsEqualsToken) &&
    ts.isCallExpression(sameRelicAsset.right) && sameRelicAsset.right.arguments.length === 1 &&
    ts.isPropertyAccessExpression(sameRelicAsset.right.expression) && sameRelicAsset.right.expression.name.text === 'test' &&
    ts.isRegularExpressionLiteral(sameRelicAsset.right.expression.expression) && sameRelicAsset.right.expression.expression.getText(source) === RELIC_RETRY_PATH_REGEX &&
    isProp(sameRelicAsset.right.arguments[0], 'retryUrl', 'pathname'),
  );
  return (
    baseOk && retryUrlOk && guardOk &&
    hasExactRetryImportBlock(nonliteral[0]!, source) && hasExactRetryUrlMutations(source) && hasExpectedModuleUrlSources(source) &&
    hasExactErrorExtractor(source) && hasExactEntriesExtractor(source) && hasExactPerformanceExtractor(source) && hasExactObserverExtractor(source)
  );
}

const isNot = (n: ts.Node | undefined, pred: (inner: ts.Node) => boolean) =>
  Boolean(n && ts.isPrefixUnaryExpression(n) && n.operator === SK.ExclamationToken && pred(n.operand));

const isRequiredParam = (p: ts.ParameterDeclaration | undefined, name: string) =>
  Boolean(p && isId(p.name, name) && !p.questionToken && !p.initializer);

const isChainProp = (n: ts.Node | undefined, parts: readonly string[]): boolean => {
  if (parts.length === 1) return isId(n, parts[0]!);
  if (!n || !ts.isPropertyAccessExpression(n)) return false;
  return n.name.text === parts[parts.length - 1] && isChainProp(n.expression, parts.slice(0, -1));
};

const isRegexTestCall = (n: ts.Node | undefined, source: ts.SourceFile, regexText: string, argName: string) =>
  Boolean(
    n && ts.isCallExpression(n) && n.arguments.length === 1 && isId(n.arguments[0], argName) &&
    ts.isPropertyAccessExpression(n.expression) && n.expression.name.text === 'test' &&
    ts.isRegularExpressionLiteral(n.expression.expression) && n.expression.expression.getText(source) === regexText,
  );

const isReturnNullIf = (stmt: ts.Statement | undefined, checkCond: (cond: ts.Expression) => boolean) =>
  Boolean(stmt && ts.isIfStatement(stmt) && !stmt.elseStatement && checkCond(stmt.expression) &&
    ((ts.isReturnStatement(stmt.thenStatement) && isNull(stmt.thenStatement.expression)) ||
      (ts.isBlock(stmt.thenStatement) && stmt.thenStatement.statements.length === 1 &&
        ts.isReturnStatement(stmt.thenStatement.statements[0]!) && isNull(stmt.thenStatement.statements[0]!.expression))));

const isReturnLoaderFallback = (stmt: ts.Statement | undefined) => {
  const ret = stmt && ts.isReturnStatement(stmt) ? stmt : stmt && ts.isBlock(stmt) && stmt.statements.length === 1 && ts.isReturnStatement(stmt.statements[0]!) ? stmt.statements[0]! : undefined;
  return Boolean(ret?.expression && ts.isCallExpression(ret.expression) && ret.expression.arguments.length === 0 && isProp(ret.expression.expression, 'loaderRef', 'current'));
};

const isGlobalOrStickyOr = (e: ts.Expression, obj: string) =>
  isBin(e, SK.BarBarToken) && isProp(e.left, obj, 'global') && isProp(e.right, obj, 'sticky');

function flattenAnd(expr: ts.Expression): ts.Expression[] {
  return isBin(expr, SK.AmpersandAmpersandToken) ? [...flattenAnd(expr.left), ...flattenAnd(expr.right)] : [expr];
}

function flattenOr(expr: ts.Expression): ts.Expression[] {
  return isBin(expr, SK.BarBarToken) ? [...flattenOr(expr.left), ...flattenOr(expr.right)] : [expr];
}

function hasExactAppRelativeFn(source: ts.SourceFile) {
  const fn = findSingleFn(source, 'appRelativePathname');
  const body = fn?.body;
  if (!fn || !body || fn.parameters.length !== 1 || !isRequiredParam(fn.parameters[0], 'pathname')) return false;
  const tries = collectAst(body, ts.isTryStatement);
  if (tries.length !== 1 || !tries[0]!.catchClause || tries[0]!.tryBlock.statements.length !== 5) return false;
  const stmts = [...tries[0]!.tryBlock.statements];
  const baseHrefInit = findSingleConstInit(stmts[0]!, 'baseHref')?.initializer;
  const baseUrlInit = findSingleConstInit(stmts[1]!, 'baseUrl')?.initializer;
  const baseUrlOk = Boolean(isNew(baseUrlInit, 'URL', 2) && isStr(baseUrlInit.arguments![0], '.') && isId(baseUrlInit.arguments![1], 'baseHref'));
  const baseHrefOk = Boolean(
    baseHrefInit && ts.isConditionalExpression(baseHrefInit) &&
    isProp(baseHrefInit.whenTrue, 'document', 'baseURI') && isWinLoc(baseHrefInit.whenFalse, 'href') &&
    baseHrefInit.getText(source).includes("typeof document !== 'undefined'"),
  );
  const originGuardOk = isReturnNullIf(stmts[2], (c) => isOriginBin(c, 'baseUrl', SK.ExclamationEqualsEqualsToken));
  const prefixGuardOk = isReturnNullIf(stmts[3], (c) =>
    Boolean(ts.isPrefixUnaryExpression(c) && c.operator === SK.ExclamationToken && isMethodCall(c.operand, 'pathname', 'startsWith', 1) && isProp(c.operand.arguments[0], 'baseUrl', 'pathname')),
  );
  const retStmt = stmts[4]!;
  if (!ts.isReturnStatement(retStmt) || !retStmt.expression) return false;
  const retOk = retStmt.expression.getText(source) === '`/${pathname.slice(baseUrl.pathname.length)}`';
  const returns = collectReturns(body);
  return baseHrefOk && baseUrlOk && originGuardOk && prefixGuardOk && retOk && returns.every((e) => isNull(e) || e === retStmt.expression);
}

function hasExactResolveChunkFn(source: ts.SourceFile) {
  const fn = findSingleFn(source, 'resolveSameOriginChunkUrl');
  const body = fn?.body;
  if (!fn || !body || fn.parameters.length !== 2 || !isRequiredParam(fn.parameters[0], 'candidate') || !isRequiredParam(fn.parameters[1], 'chunkPattern')) return false;
  const entryGuard = isReturnNullIf(body.statements[0], (c) => {
    const disjuncts = flattenOr(c);
    return (
      disjuncts.length === 3 &&
      disjuncts[0]!.getText(source) === "typeof window === 'undefined'" &&
      isProp(disjuncts[1], 'chunkPattern', 'global') &&
      isProp(disjuncts[2], 'chunkPattern', 'sticky')
    );
  });
  const tries = collectAst(body, ts.isTryStatement);
  if (!entryGuard || tries.length !== 1 || !tries[0]!.catchClause || tries[0]!.tryBlock.statements.length !== 6) return false;
  const stmts = [...tries[0]!.tryBlock.statements];
  const parsedInit = findSingleConstInit(stmts[0]!, 'parsed')?.initializer;
  const appPathInit = findSingleConstInit(stmts[2]!, 'appPath')?.initializer;
  const parsedOk = Boolean(isNew(parsedInit, 'URL', 1) && isId(parsedInit.arguments![0], 'candidate'));
  const originOk = isReturnNullIf(stmts[1], (c) => isOriginBin(c, 'parsed', SK.ExclamationEqualsEqualsToken));
  const appPathOk = Boolean(isCall(appPathInit, 'appRelativePathname', 1) && isProp(appPathInit.arguments[0], 'parsed', 'pathname'));
  const prefixOk = isReturnNullIf(stmts[3], (c) =>
    isBin(c, SK.BarBarToken) && isBin(c.left, SK.EqualsEqualsEqualsToken) && isId(c.left.left, 'appPath') && isNull(c.left.right) &&
    isNot(c.right, (inner) => isRegexTestCall(inner, source, RETRYABLE_PATH_PREFIX_REGEX, 'appPath')),
  );
  const patternOk = isReturnNullIf(stmts[4], (c) => isNot(c, (inner) => isMethodCall(inner, 'chunkPattern', 'test', 1) && isId(inner.arguments[0], 'appPath')));
  const retOk = Boolean(ts.isReturnStatement(stmts[5]!) && isProp(stmts[5]!.expression, 'parsed', 'href'));
  return parsedOk && originOk && appPathOk && prefixOk && patternOk && retOk && collectReturns(body).every((e) => isNull(e) || isProp(e, 'parsed', 'href'));
}

function hasExactExtractFailedFn(source: ts.SourceFile) {
  const fn = findSingleFn(source, 'extractFailedChunkUrl');
  const body = fn?.body;
  if (!fn || !body || fn.parameters.length !== 2 || !isRequiredParam(fn.parameters[0], 'error') || !isRequiredParam(fn.parameters[1], 'chunkPattern')) return false;
  const entryGuard = isReturnNullIf(body.statements[0], (c) => isGlobalOrStickyOr(c, 'chunkPattern'));
  const matchInit = findSingleConstInit(body, 'match')?.initializer;
  const matchOk = Boolean(matchInit && ts.isConditionalExpression(matchInit) && isMethodCall(matchInit.whenTrue, 'JS_URL_RE', 'exec', 1) && isId(matchInit.whenTrue.arguments[0], 'message'));
  const loops = collectAst(body, ts.isForStatement);
  if (!entryGuard || !matchOk || loops.length !== 1) return false;
  const loop = loops[0]!;
  const initDecl = loop.initializer && ts.isVariableDeclarationList(loop.initializer) && loop.initializer.declarations.length === 1 ? loop.initializer.declarations[0]! : undefined;
  const reverseOk = Boolean(
    initDecl && isId(initDecl.name, 'i') && isBin(initDecl.initializer, SK.MinusToken) &&
    isProp(initDecl.initializer.left, 'entries', 'length') && isNum(initDecl.initializer.right, '1') &&
    isBin(loop.condition, SK.GreaterThanEqualsToken) && isId(loop.condition.left, 'i') && isNum(loop.condition.right, '0') &&
    isBin(loop.incrementor, SK.MinusEqualsToken) && isId(loop.incrementor.left, 'i') && isNum(loop.incrementor.right, '1'),
  );
  const perfEntriesOk = Boolean(isMethodCall(findSingleConstInit(body, 'entries')?.initializer, 'performance', 'getEntriesByType', 1) &&
    isStr((findSingleConstInit(body, 'entries')?.initializer as ts.CallExpression | undefined)?.arguments[0], 'resource'));
  const calls = collectAst(body, (n): n is ts.CallExpression => isCall(n, 'resolveSameOriginChunkUrl', 2));
  const returns = collectReturns(body);
  return reverseOk && perfEntriesOk && calls.length === 2 && calls.every((c) => isId(c.arguments[1], 'chunkPattern')) &&
    returns.every((e) => isNull(e) || isId(e, 'resolved'));
}

function hasExactWithRetryQueryFn(source: ts.SourceFile) {
  const fn = findSingleFn(source, 'withRetryQuery');
  const body = fn?.body;
  if (!fn || !body || fn.parameters.length !== 2 || !isRequiredParam(fn.parameters[0], 'rawUrl') || !isRequiredParam(fn.parameters[1], 'attempt')) return false;
  const stmts = [...body.statements];
  if (stmts.length !== 5) return false;
  const retryInit = findSingleConstInit(stmts[0]!, 'retryUrl')?.initializer;
  const newOk = Boolean(isNew(retryInit, 'URL', 1) && isId(retryInit.arguments![0], 'rawUrl'));
  const setStmt = stmts[3]!;
  const setOk = Boolean(
    ts.isExpressionStatement(setStmt) && ts.isCallExpression(setStmt.expression) && setStmt.expression.arguments.length === 2 &&
    ts.isPropertyAccessExpression(setStmt.expression.expression) && setStmt.expression.expression.name.text === 'set' &&
    isRetrySearchParams(setStmt.expression.expression) && isStr(setStmt.expression.arguments[0], 'retry') &&
    isCall(setStmt.expression.arguments[1], 'String', 1) && isId((setStmt.expression.arguments[1] as ts.CallExpression).arguments[0], 'attempt'),
  );
  return newOk && isEmptyRetryPropStmt(stmts[1]!, 'search') && isEmptyRetryPropStmt(stmts[2]!, 'hash') && setOk &&
    ts.isReturnStatement(stmts[4]!) && isId(stmts[4]!.expression, 'retryUrl');
}

function hasExactHookContract(source: ts.SourceFile, nonliteralCall: ts.CallExpression) {
  const hookFn = findSingleFn(source, 'useRetryableModule');
  const paramType = hookFn?.parameters[0]?.type;
  const patternProp = paramType && ts.isTypeLiteralNode(paramType)
    ? paramType.members.find((m): m is ts.PropertySignature => ts.isPropertySignature(m) && isId(m.name, 'chunkPattern'))
    : undefined;
  const paramOk = Boolean(patternProp && !patternProp.questionToken && patternProp.type && ts.isTypeReferenceNode(patternProp.type) && isId(patternProp.type.typeName, 'RegExp'));
  const jsUrlInit = findSingleConstInit(source, 'JS_URL_RE')?.initializer;
  const regexOk = Boolean(jsUrlInit && ts.isRegularExpressionLiteral(jsUrlInit) && jsUrlInit.getText(source) === RETRYABLE_JS_URL_REGEX);
  const loadInit = findSingleConstInit(source, 'loadModule')?.initializer;
  if (!paramOk || !regexOk || !loadInit || !ts.isArrowFunction(loadInit) || !ts.isBlock(loadInit.body) || loadInit.body.statements.length !== 2) return false;
  const [entryGuard, tryStmt] = loadInit.body.statements;
  const entryOk = Boolean(entryGuard && ts.isIfStatement(entryGuard) && !entryGuard.elseStatement && isReturnLoaderFallback(entryGuard.thenStatement) &&
    entryGuard.expression.getText(source) === "!targetUrl || typeof window === 'undefined'");
  if (!entryOk || !tryStmt || !ts.isTryStatement(tryStmt) || !tryStmt.catchClause || !isReturnLoaderFallback(tryStmt.catchClause.block.statements[0]) || tryStmt.catchClause.block.statements.length !== 1) return false;
  const stmts = [...tryStmt.tryBlock.statements];
  if (stmts.length !== 6) return false;
  const retryInit = findSingleConstInit(stmts[0]!, 'retryUrl')?.initializer;
  const appPathInit = findSingleConstInit(stmts[1]!, 'appPath')?.initializer;
  const patternInit = findSingleConstInit(stmts[2]!, 'pattern')?.initializer;
  const guardInit = findSingleConstInit(stmts[3]!, 'sameChunkAsset')?.initializer;
  const conjuncts = guardInit ? flattenAnd(guardInit) : [];
  const guardOk = Boolean(
    conjuncts.length === 6 &&
    isOriginBin(conjuncts[0]!, 'retryUrl', SK.EqualsEqualsEqualsToken) &&
    isBin(conjuncts[1], SK.ExclamationEqualsEqualsToken) && isId(conjuncts[1]!.left, 'appPath') && isNull(conjuncts[1]!.right) &&
    isRegexTestCall(conjuncts[2], source, RETRYABLE_PATH_PREFIX_REGEX, 'appPath') &&
    isNot(conjuncts[3], (inner) => isProp(inner, 'pattern', 'global')) &&
    isNot(conjuncts[4], (inner) => isProp(inner, 'pattern', 'sticky')) &&
    isMethodCall(conjuncts[5], 'pattern', 'test', 1) && isId(conjuncts[5]!.arguments[0], 'appPath'),
  );
  const ifOk = Boolean(ts.isIfStatement(stmts[4]!) && !stmts[4]!.elseStatement && isNot(stmts[4]!.expression, (inner) => isId(inner, 'sameChunkAsset')) && isReturnLoaderFallback(stmts[4]!.thenStatement));
  const retExpr = ts.isReturnStatement(stmts[5]!) ? stmts[5]!.expression : undefined;
  const unwrapped = retExpr && ts.isAsExpression(retExpr) ? retExpr.expression : retExpr;
  const failedWrites = collectAst(source, (n): n is ts.BinaryExpression => isBin(n, SK.EqualsToken) && isChainProp(n.left, ['failedUrlRef', 'current']));
  const capturedInit = findSingleConstInit(source, 'captured')?.initializer;
  const failedWritesOk =
    failedWrites.length === 2 &&
    failedWrites.filter((w) => isNull(w.right)).length === 1 &&
    failedWrites.filter((w) => isId(w.right, 'captured')).length === 1 &&
    Boolean(isCall(capturedInit, 'extractFailedChunkUrl', 2) && isId(capturedInit.arguments[0], 'error') && isProp(capturedInit.arguments[1], 'patternRef', 'current'));
  return Boolean(
    isCall(retryInit, 'withRetryQuery', 2) && isId(retryInit.arguments[0], 'targetUrl') && isId(retryInit.arguments[1], 'attempt') &&
    isCall(appPathInit, 'appRelativePathname', 1) && isProp(appPathInit.arguments[0], 'retryUrl', 'pathname') &&
    isProp(patternInit, 'patternRef', 'current') && guardOk && ifOk && unwrapped === nonliteralCall && failedWritesOk,
  );
}

export function isAuditedRetryableModuleImport(text: string, path: string) {
  if (path !== RETRYABLE_MODULE_CONSUMER) return false;
  const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
  const nonliteral = collectAst(source, (n): n is ts.CallExpression => isImportCall(n) && Boolean(n.arguments[0] && !ts.isStringLiteralLike(n.arguments[0])));
  if (nonliteral.length !== 1 || !isProp(nonliteral[0]!.arguments[0], 'retryUrl', 'href')) return false;
  return (
    hasExactRetryUrlMutations(source) && hasExactAppRelativeFn(source) && hasExactResolveChunkFn(source) &&
    hasExactExtractFailedFn(source) && hasExactWithRetryQueryFn(source) && hasExactHookContract(source, nonliteral[0]!)
  );
}
