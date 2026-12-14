import ts from 'typescript';

export const RELIC_RETRY_CONSUMER = 'src/features/production/useRelicIncomeData.ts';
export const RELIC_RETRY_CONSUMERS = Object.freeze([RELIC_RETRY_CONSUMER, 'src/features/relicIncome/useRelicIncomeData.ts']);
export const RELIC_RETRY_LITERAL = '../../data/relicIncome';
const RELIC_RETRY_PATH_REGEX = '/\\/(?:assets\\/relicIncome-[^/]+\\.js|src\\/data\\/relicIncome\\.ts)$/';
const RELIC_ERROR_URL_REGEX = String.raw`/https?:\/\/\S+\/(?:assets\/relicIncome-[^/\s"'()]+\.js|src\/data\/relicIncome\.ts)(?:\?[^\s"'()]*)?/i`;

function walkAst(node: ts.Node, visit: (node: ts.Node) => void) {
  visit(node);
  ts.forEachChild(node, (child) => walkAst(child, visit));
}

const isId = (node: ts.Node | undefined, name: string) => Boolean(node && ts.isIdentifier(node) && node.text === name);
const isNull = (node: ts.Expression | undefined) => Boolean(node && node.kind === ts.SyntaxKind.NullKeyword);
const isStr = (node: ts.Node | undefined, value: string) => Boolean(node && ts.isStringLiteral(node) && node.text === value);
const isNum = (node: ts.Node | undefined, value: string) => Boolean(node && ts.isNumericLiteral(node) && node.text === value);
const isProp = (node: ts.Node | undefined, obj: string, prop: string) =>
  Boolean(node && ts.isPropertyAccessExpression(node) && node.name.text === prop && isId(node.expression, obj));

function isWinLoc(node: ts.Node | undefined, prop: string) {
  return Boolean(
    node &&
    ts.isPropertyAccessExpression(node) &&
    node.name.text === prop &&
    ts.isPropertyAccessExpression(node.expression) &&
    node.expression.name.text === 'location' &&
    isId(node.expression.expression, 'window'),
  );
}

function isOriginBin(node: ts.Node, obj: string, op: ts.SyntaxKind) {
  if (!ts.isBinaryExpression(node) || node.operatorToken.kind !== op) return false;
  return (isProp(node.left, obj, 'origin') && isWinLoc(node.right, 'origin')) || (isWinLoc(node.left, 'origin') && isProp(node.right, obj, 'origin'));
}

function isCall(node: ts.Node | undefined, name: string, argc: number): node is ts.CallExpression {
  return Boolean(node && ts.isCallExpression(node) && isId(node.expression, name) && node.arguments.length === argc);
}

function isMethodCall(node: ts.Node | undefined, obj: string, prop: string, argc: number): node is ts.CallExpression {
  return Boolean(node && ts.isCallExpression(node) && isProp(node.expression, obj, prop) && node.arguments.length === argc);
}

function isImportCall(node: ts.Node): node is ts.CallExpression {
  return ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword;
}

function findVarDecls(root: ts.Node, name: string) {
  const list: ts.VariableDeclaration[] = [];
  walkAst(root, (n) => {
    if (ts.isVariableDeclaration(n) && isId(n.name, name)) list.push(n);
  });
  return list;
}

function findSingleConstInit(root: ts.Node, name: string) {
  const list = findVarDecls(root, name);
  const decl = list.length === 1 ? list[0]! : undefined;
  if (!decl || !ts.isVariableDeclarationList(decl.parent) || (decl.parent.flags & ts.NodeFlags.Const) === 0 || !decl.initializer) return undefined;
  return decl;
}

function findSingleFn(source: ts.SourceFile, name: string) {
  const list: ts.FunctionDeclaration[] = [];
  walkAst(source, (n) => {
    if (ts.isFunctionDeclaration(n) && n.name?.text === name) list.push(n);
  });
  return list.length === 1 ? list[0]! : undefined;
}

function collectReturns(root: ts.Node) {
  const list: ts.Expression[] = [];
  walkAst(root, (n) => {
    if (ts.isReturnStatement(n) && n.expression) list.push(n.expression);
  });
  return list;
}

function nearestAncestor<T extends ts.Node>(node: ts.Node, guard: (n: ts.Node) => n is T): T | undefined {
  for (let cur = node.parent; cur; cur = cur.parent) if (guard(cur)) return cur;
  return undefined;
}

const isRetrySearchParams = (node: ts.Node) => Boolean(ts.isPropertyAccessExpression(node) && isProp(node.expression, 'retryUrl', 'searchParams'));

function isEmptyRetryPropStmt(stmt: ts.Statement, prop: 'search' | 'hash') {
  return Boolean(
    ts.isExpressionStatement(stmt) &&
    ts.isBinaryExpression(stmt.expression) &&
    stmt.expression.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
    isProp(stmt.expression.left, 'retryUrl', prop) &&
    isStr(stmt.expression.right, ''),
  );
}

function isRelicRetryParamStmt(stmt: ts.Statement, source: ts.SourceFile) {
  if (!ts.isExpressionStatement(stmt) || !ts.isCallExpression(stmt.expression)) return false;
  const call = stmt.expression;
  const callee = call.expression;
  if (!ts.isPropertyAccessExpression(callee) || callee.name.text !== 'set' || !isRetrySearchParams(callee)) return false;
  const [name, value] = call.arguments;
  return Boolean(
    call.arguments.length === 2 &&
    isStr(name, 'relic-retry') &&
    value &&
    ts.isTemplateExpression(value) &&
    value.getText(source) === '`${attempt}-${requestId}`',
  );
}

function hasExactRetryImportBlock(call: ts.CallExpression, source: ts.SourceFile) {
  const ret = nearestAncestor(call, ts.isReturnStatement);
  const block = nearestAncestor(call, ts.isBlock);
  const ifStmt = nearestAncestor(call, ts.isIfStatement);
  if (!ret || !block || !ifStmt || !isId(ifStmt.expression, 'sameRelicAsset') || ifStmt.thenStatement !== block) return false;
  const stmts = [...block.statements];
  return (
    stmts.length === 4 &&
    stmts[3] === ret &&
    isEmptyRetryPropStmt(stmts[0]!, 'search') &&
    isEmptyRetryPropStmt(stmts[1]!, 'hash') &&
    isRelicRetryParamStmt(stmts[2]!, source)
  );
}

function hasExactRetryUrlMutations(source: ts.SourceFile) {
  const paramCalls: ts.CallExpression[] = [];
  const propWrites: ts.BinaryExpression[] = [];
  let bufferMutated = false;
  walkAst(source, (node) => {
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && isRetrySearchParams(node.expression)) paramCalls.push(node);
    if (
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
      ts.isPropertyAccessExpression(node.left) &&
      isId(node.left.expression, 'retryUrl')
    )
      propWrites.push(node);
    if (ts.isIdentifier(node) && (node.text === 'setResourceTimingBufferSize' || node.text === 'clearResourceTimings')) bufferMutated = true;
  });
  const paramOk = paramCalls.length === 1 && ts.isPropertyAccessExpression(paramCalls[0]!.expression) && paramCalls[0]!.expression.name.text === 'set';
  const props = propWrites.map((w) => (ts.isPropertyAccessExpression(w.left) ? w.left.name.text : '')).sort();
  const writesOk = propWrites.length === 2 && props.join(',') === 'hash,search' && propWrites.every((w) => isStr(w.right, ''));
  return paramOk && writesOk && !bufferMutated;
}

function hasStaticRelicFallback(source: ts.SourceFile) {
  const loadModule = findSingleConstInit(source, 'loadModule');
  const init = loadModule?.initializer;
  if (!init || !ts.isArrowFunction(init) || !ts.isBlock(init.body)) return false;
  const last = init.body.statements[init.body.statements.length - 1];
  if (!last || !ts.isReturnStatement(last) || !last.expression || !isImportCall(last.expression)) return false;
  const [spec] = last.expression.arguments;
  return Boolean(spec && ts.isStringLiteralLike(spec) && spec.text === RELIC_RETRY_LITERAL);
}

function hasExactErrorExtractor(source: ts.SourceFile) {
  const body = findSingleFn(source, 'relicModuleUrlFromError')?.body;
  if (!body) return false;
  const match = findSingleConstInit(body, 'match');
  const parsed = findSingleConstInit(body, 'parsed');
  if (!match || !parsed) return false;
  const matchOk = Boolean(
    isMethodCall(match.initializer, 'message', 'match', 1) &&
    ts.isRegularExpressionLiteral(match.initializer.arguments[0]!) &&
    match.initializer.arguments[0]!.getText(source) === RELIC_ERROR_URL_REGEX,
  );
  const parsedInit = parsed.initializer;
  const parsedOk = Boolean(
    parsedInit &&
    ts.isNewExpression(parsedInit) &&
    isId(parsedInit.expression, 'URL') &&
    parsedInit.arguments?.length === 1 &&
    ts.isElementAccessExpression(parsedInit.arguments[0]!) &&
    isId(parsedInit.arguments[0]!.expression, 'match') &&
    isNum(parsedInit.arguments[0]!.argumentExpression, '0'),
  );
  if (!matchOk || !parsedOk) return false;
  const tries: ts.TryStatement[] = [];
  walkAst(body, (n) => {
    if (ts.isTryStatement(n)) tries.push(n);
  });
  if (tries.length !== 1) return false;
  const stmts = [...tries[0]!.tryBlock.statements];
  if (stmts.length !== 3) return false;
  const guard = stmts[1]!;
  const guardOk = Boolean(
    ts.isIfStatement(guard) &&
    ts.isReturnStatement(guard.thenStatement) &&
    isNull(guard.thenStatement.expression) &&
    ts.isBinaryExpression(guard.expression) &&
    guard.expression.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken &&
    isOriginBin(guard.expression.right, 'parsed', ts.SyntaxKind.ExclamationEqualsEqualsToken),
  );
  if (
    !ts.isVariableStatement(stmts[0]!) ||
    stmts[0]!.declarationList.declarations[0] !== parsed ||
    !guardOk ||
    !ts.isReturnStatement(stmts[2]!) ||
    !isProp(stmts[2]!.expression, 'parsed', 'href')
  )
    return false;
  const returns = collectReturns(body);
  return (
    returns.length >= 3 &&
    returns.some(isNull) &&
    returns.some((e) => isProp(e, 'parsed', 'href')) &&
    returns.every((e) => isNull(e) || isProp(e, 'parsed', 'href'))
  );
}

function hasExactEntriesExtractor(source: ts.SourceFile) {
  const body = findSingleFn(source, 'relicModuleUrlFromEntries')?.body;
  if (!body) return false;
  const loops: ts.ForStatement[] = [];
  walkAst(body, (n) => {
    if (ts.isForStatement(n)) loops.push(n);
  });
  if (loops.length !== 1) return false;
  const loop = loops[0]!;
  const initDecl =
    loop.initializer && ts.isVariableDeclarationList(loop.initializer) && loop.initializer.declarations.length === 1
      ? loop.initializer.declarations[0]!
      : undefined;
  const reverseLoop = Boolean(
    initDecl &&
    isId(initDecl.name, 'index') &&
    initDecl.initializer &&
    ts.isBinaryExpression(initDecl.initializer) &&
    initDecl.initializer.operatorToken.kind === ts.SyntaxKind.MinusToken &&
    isProp(initDecl.initializer.left, 'entries', 'length') &&
    isNum(initDecl.initializer.right, '1') &&
    loop.condition &&
    ts.isBinaryExpression(loop.condition) &&
    loop.condition.operatorToken.kind === ts.SyntaxKind.GreaterThanEqualsToken &&
    isId(loop.condition.left, 'index') &&
    isNum(loop.condition.right, '0') &&
    loop.incrementor &&
    ts.isBinaryExpression(loop.incrementor) &&
    loop.incrementor.operatorToken.kind === ts.SyntaxKind.MinusEqualsToken &&
    isId(loop.incrementor.left, 'index') &&
    isNum(loop.incrementor.right, '1'),
  );
  if (!reverseLoop) return false;
  const url = findSingleConstInit(loop.statement, 'url');
  const urlInit = url?.initializer;
  const arg = isCall(urlInit, 'relicModuleUrlFromError', 1) ? urlInit.arguments[0]! : undefined;
  const validArg = Boolean(
    arg &&
    ts.isBinaryExpression(arg) &&
    arg.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken &&
    isStr(arg.right, '') &&
    ts.isPropertyAccessExpression(arg.left) &&
    arg.left.name.text === 'name' &&
    ts.isElementAccessExpression(arg.left.expression) &&
    isId(arg.left.expression.expression, 'entries') &&
    isId(arg.left.expression.argumentExpression, 'index'),
  );
  if (!validArg) return false;
  const returns = collectReturns(body);
  return returns.length === 2 && returns.some(isNull) && returns.some((e) => isId(e, 'url')) && returns.every((e) => isNull(e) || isId(e, 'url'));
}

function hasExactPerformanceExtractor(source: ts.SourceFile) {
  const body = findSingleFn(source, 'relicModuleUrlFromPerformance')?.body;
  if (!body) return false;
  const isPerfReturn = (e: ts.Expression) =>
    Boolean(
      isCall(e, 'relicModuleUrlFromEntries', 1) &&
      isMethodCall(e.arguments[0], 'performance', 'getEntriesByType', 1) &&
      isStr(e.arguments[0]!.arguments[0], 'resource'),
    );
  const returns = collectReturns(body);
  return returns.length === 2 && returns.some(isNull) && returns.some(isPerfReturn) && returns.every((e) => isNull(e) || isPerfReturn(e));
}

function hasExactObserverExtractor(source: ts.SourceFile) {
  const fn = findSingleFn(source, 'observeRelicModuleUrl');
  const body = fn?.body;
  if (!fn || !body || fn.parameters.length !== 1 || !isId(fn.parameters[0]!.name, 'onUrl')) return false;
  const observerInit = findSingleConstInit(body, 'observer')?.initializer;
  if (!observerInit || !ts.isNewExpression(observerInit) || !isId(observerInit.expression, 'PerformanceObserver') || observerInit.arguments?.length !== 1)
    return false;
  const cb = observerInit.arguments[0]!;
  if (!ts.isArrowFunction(cb) || cb.parameters.length !== 1 || !isId(cb.parameters[0]!.name, 'list') || !ts.isBlock(cb.body)) return false;
  const urlInit = findSingleConstInit(cb.body, 'url')?.initializer;
  if (!isCall(urlInit, 'relicModuleUrlFromEntries', 1) || !isMethodCall(urlInit.arguments[0], 'list', 'getEntries', 0)) return false;

  const onUrlCalls: ts.CallExpression[] = [];
  const observeCalls: ts.CallExpression[] = [];
  const returnObjs: ts.ObjectLiteralExpression[] = [];
  walkAst(body, (n) => {
    if (ts.isCallExpression(n) && isId(n.expression, 'onUrl')) onUrlCalls.push(n);
    if (isMethodCall(n, 'observer', 'observe', 1)) observeCalls.push(n);
    if (ts.isReturnStatement(n) && n.expression && ts.isObjectLiteralExpression(n.expression)) returnObjs.push(n.expression);
  });
  if (onUrlCalls.length !== 1 || onUrlCalls[0]!.arguments.length !== 1 || !isId(onUrlCalls[0]!.arguments[0], 'url')) return false;
  if (observeCalls.length !== 1) return false;
  const opt = observeCalls[0]!.arguments[0]!;
  const optOk = Boolean(
    ts.isObjectLiteralExpression(opt) &&
    opt.properties.length === 1 &&
    ts.isPropertyAssignment(opt.properties[0]!) &&
    isId(opt.properties[0]!.name, 'type') &&
    isStr(opt.properties[0]!.initializer, 'resource'),
  );
  if (!optOk || returnObjs.length !== 1) return false;
  const takeProp = returnObjs[0]!.properties.find((p) => ts.isPropertyAssignment(p) && isId(p.name, 'takeUrl'));
  if (!takeProp || !ts.isPropertyAssignment(takeProp) || !ts.isArrowFunction(takeProp.initializer)) return false;
  const takeBody = ts.isParenthesizedExpression(takeProp.initializer.body) ? takeProp.initializer.body.expression : takeProp.initializer.body;
  return Boolean(
    ts.isConditionalExpression(takeBody) &&
    isCall(takeBody.whenTrue, 'relicModuleUrlFromEntries', 1) &&
    isMethodCall(takeBody.whenTrue.arguments[0], 'observer', 'takeRecords', 0) &&
    isNull(takeBody.whenFalse),
  );
}

function isObserverTakeUrl(node: ts.Expression | undefined) {
  return Boolean(
    node &&
    ts.isCallExpression(node) &&
    node.arguments.length === 0 &&
    ts.isPropertyAccessExpression(node.expression) &&
    node.expression.name.text === 'takeUrl' &&
    isProp(node.expression.expression, 'observerRef', 'current'),
  );
}

function hasExpectedModuleUrlSources(source: ts.SourceFile) {
  const session = findSingleConstInit(source, 'sessionRelicModuleUrl')?.initializer;
  const moduleRef = findSingleConstInit(source, 'moduleUrlRef')?.initializer;
  const observerRef = findSingleConstInit(source, 'observerRef')?.initializer;
  const pending = findSingleConstInit(source, 'observedPendingUrl')?.initializer;
  const loaded = findSingleConstInit(source, 'loadedModuleUrl')?.initializer;
  const failed = findSingleConstInit(source, 'failedModuleUrl')?.initializer;
  const sessionOk = Boolean(
    session &&
    ts.isObjectLiteralExpression(session) &&
    session.properties.length === 1 &&
    ts.isPropertyAssignment(session.properties[0]!) &&
    isId(session.properties[0]!.name, 'current') &&
    isNull(session.properties[0]!.initializer),
  );
  const refsOk = Boolean(
    isCall(moduleRef, 'useRef', 1) &&
    isProp(moduleRef.arguments[0], 'sessionRelicModuleUrl', 'current') &&
    isCall(observerRef, 'useRef', 1) &&
    isNull(observerRef.arguments[0]),
  );
  const pendingOk = Boolean(
    pending &&
    ts.isBinaryExpression(pending) &&
    pending.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken &&
    isObserverTakeUrl(pending.left) &&
    isProp(pending.right, 'sessionRelicModuleUrl', 'current'),
  );
  const loadedOk = Boolean(
    loaded &&
    ts.isConditionalExpression(loaded) &&
    isCall(loaded.whenTrue, 'relicModuleUrlFromError', 1) &&
    isProp(loaded.whenTrue.arguments[0], 'module', 'RELIC_INCOME_MODULE_URL') &&
    isNull(loaded.whenFalse),
  );
  const failedOk = Boolean(
    failed &&
    ts.isBinaryExpression(failed) &&
    failed.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken &&
    ts.isBinaryExpression(failed.left) &&
    failed.left.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken &&
    isObserverTakeUrl(failed.left.left) &&
    isCall(failed.left.right, 'relicModuleUrlFromPerformance', 0) &&
    isCall(failed.right, 'relicModuleUrlFromError', 1) &&
    isId(failed.right.arguments[0], 'error'),
  );
  if (!sessionOk || !refsOk || !pendingOk || !loadedOk || !failedOk) return false;

  const moduleWrites: ts.BinaryExpression[] = [];
  const sessionWrites: ts.BinaryExpression[] = [];
  const observerWrites: ts.BinaryExpression[] = [];
  walkAst(source, (n) => {
    if (!ts.isBinaryExpression(n) || n.operatorToken.kind !== ts.SyntaxKind.EqualsToken) return;
    if (isProp(n.left, 'moduleUrlRef', 'current')) moduleWrites.push(n);
    if (isProp(n.left, 'sessionRelicModuleUrl', 'current')) sessionWrites.push(n);
    if (isProp(n.left, 'observerRef', 'current')) observerWrites.push(n);
  });
  const rhsNames = ['observedUrl', 'observedPendingUrl', 'loadedModuleUrl', 'failedModuleUrl'] as const;
  const exactWrites = (writes: ts.BinaryExpression[]) =>
    writes.length === rhsNames.length && rhsNames.every((name) => writes.filter((w) => isId(w.right, name)).length === 1);
  const isObserverStart = (e: ts.Expression) =>
    Boolean(
      isCall(e, 'observeRelicModuleUrl', 1) &&
      ts.isArrowFunction(e.arguments[0]!) &&
      e.arguments[0]!.parameters.length === 1 &&
      isId(e.arguments[0]!.parameters[0]!.name, 'observedUrl'),
    );
  return (
    exactWrites(moduleWrites) &&
    exactWrites(sessionWrites) &&
    observerWrites.filter((w) => isObserverStart(w.right)).length === 1 &&
    observerWrites.every((w) => isNull(w.right) || isObserverStart(w.right))
  );
}

export function isAuditedRelicRetryImport(text: string, path: string) {
  if (!RELIC_RETRY_CONSUMERS.includes(path)) return false;
  const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
  const nonliteral: ts.CallExpression[] = [];
  walkAst(source, (n) => {
    if (isImportCall(n) && n.arguments[0] && !ts.isStringLiteralLike(n.arguments[0])) nonliteral.push(n);
  });
  if (nonliteral.length !== 1 || !hasStaticRelicFallback(source) || !isProp(nonliteral[0]!.arguments[0], 'retryUrl', 'href')) return false;

  const base = findSingleConstInit(source, 'base')?.initializer;
  const retryUrl = findSingleConstInit(source, 'retryUrl')?.initializer;
  const sameRelicAsset = findSingleConstInit(source, 'sameRelicAsset')?.initializer;
  const baseOk = Boolean(
    base && ts.isConditionalExpression(base) && isId(base.condition, 'manual') && isProp(base.whenTrue, 'moduleUrlRef', 'current') && isNull(base.whenFalse),
  );
  const retryUrlOk = Boolean(
    retryUrl &&
    ts.isNewExpression(retryUrl) &&
    isId(retryUrl.expression, 'URL') &&
    retryUrl.arguments?.length === 2 &&
    isId(retryUrl.arguments[0], 'base') &&
    isWinLoc(retryUrl.arguments[1], 'href'),
  );
  const guardOk = Boolean(
    sameRelicAsset &&
    ts.isBinaryExpression(sameRelicAsset) &&
    sameRelicAsset.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken &&
    isOriginBin(sameRelicAsset.left, 'retryUrl', ts.SyntaxKind.EqualsEqualsEqualsToken) &&
    ts.isCallExpression(sameRelicAsset.right) &&
    sameRelicAsset.right.arguments.length === 1 &&
    ts.isPropertyAccessExpression(sameRelicAsset.right.expression) &&
    sameRelicAsset.right.expression.name.text === 'test' &&
    ts.isRegularExpressionLiteral(sameRelicAsset.right.expression.expression) &&
    sameRelicAsset.right.expression.expression.getText(source) === RELIC_RETRY_PATH_REGEX &&
    isProp(sameRelicAsset.right.arguments[0], 'retryUrl', 'pathname'),
  );
  if (!baseOk || !retryUrlOk || !guardOk) return false;

  return (
    hasExactRetryImportBlock(nonliteral[0]!, source) &&
    hasExactRetryUrlMutations(source) &&
    hasExpectedModuleUrlSources(source) &&
    hasExactErrorExtractor(source) &&
    hasExactEntriesExtractor(source) &&
    hasExactPerformanceExtractor(source) &&
    hasExactObserverExtractor(source)
  );
}
