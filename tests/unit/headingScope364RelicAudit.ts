import ts from 'typescript';

export const RELIC_RETRY_CONSUMER = 'src/shared/hooks/useRelicIncomeData.ts';
export const RELIC_RETRY_CONSUMERS = Object.freeze([RELIC_RETRY_CONSUMER]);
export const RELIC_RETRY_LITERAL = '../../data/relicIncome';
const RELIC_RETRY_PATH_REGEX = '/\\/(?:assets\\/relicIncome-[^/]+\\.js|src\\/data\\/relicIncome\\.ts)$/';
const RELIC_ERROR_URL_REGEX = String.raw`/https?:\/\/\S+\/(?:assets\/relicIncome-[^/\s"'()]+\.js|src\/data\/relicIncome\.ts)(?:\?[^\s"'()]*)?/i`;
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
