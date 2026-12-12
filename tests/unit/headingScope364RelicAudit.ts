import ts from 'typescript';

export const RELIC_RETRY_CONSUMER = 'src/features/production/useRelicIncomeData.ts';
export const RELIC_RETRY_LITERAL = '../../data/relicIncome';
const RELIC_RETRY_PATH_REGEX = '/\\/(?:assets\\/relicIncome-[^/]+\\.js|src\\/data\\/relicIncome\\.ts)$/';
const RELIC_ERROR_URL_REGEX = String.raw`/https?:\/\/\S+\/(?:assets\/relicIncome-[^/\s"'()]+\.js|src\/data\/relicIncome\.ts)(?:\?[^\s"'()]*)?/i`;

function walkAst(node: ts.Node, visit: (node: ts.Node) => void) {
  visit(node);
  ts.forEachChild(node, (child) => walkAst(child, visit));
}

function isIdentifier(node: ts.Node | undefined, name: string) {
  return Boolean(node && ts.isIdentifier(node) && node.text === name);
}

function isPropertyAccess(node: ts.Node | undefined, objectName: string, propertyName: string) {
  return Boolean(node && ts.isPropertyAccessExpression(node) && node.name.text === propertyName && isIdentifier(node.expression, objectName));
}

function isWindowLocationProperty(node: ts.Node | undefined, propertyName: string) {
  return Boolean(
    node &&
    ts.isPropertyAccessExpression(node) &&
    node.name.text === propertyName &&
    ts.isPropertyAccessExpression(node.expression) &&
    node.expression.name.text === 'location' &&
    isIdentifier(node.expression.expression, 'window'),
  );
}

function findVariableDeclarations(root: ts.Node, name: string) {
  const declarations: ts.VariableDeclaration[] = [];
  walkAst(root, (node) => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.name.text === name) declarations.push(node);
  });
  return declarations;
}

function findFunctionDeclarations(source: ts.SourceFile, name: string) {
  const declarations: ts.FunctionDeclaration[] = [];
  walkAst(source, (node) => {
    if (ts.isFunctionDeclaration(node) && node.name?.text === name) declarations.push(node);
  });
  return declarations;
}

function isConstVariableDeclaration(declaration: ts.VariableDeclaration) {
  return Boolean(ts.isVariableDeclarationList(declaration.parent) && (declaration.parent.flags & ts.NodeFlags.Const) !== 0);
}

function isNullExpression(node: ts.Expression | undefined) {
  return Boolean(node && node.kind === ts.SyntaxKind.NullKeyword);
}

function isNamedCall(node: ts.Node | undefined, name: string, argumentCount: number): node is ts.CallExpression {
  return Boolean(node && ts.isCallExpression(node) && isIdentifier(node.expression, name) && node.arguments.length === argumentCount);
}

function isImportCall(node: ts.Node): node is ts.CallExpression {
  return ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword;
}

function collectImportCalls(source: ts.SourceFile) {
  const calls: ts.CallExpression[] = [];
  walkAst(source, (node) => {
    if (isImportCall(node)) calls.push(node);
  });
  return calls;
}

function isRetryUrlConstruction(node: ts.Expression) {
  return Boolean(
    ts.isNewExpression(node) &&
    isIdentifier(node.expression, 'URL') &&
    node.arguments?.length === 2 &&
    isIdentifier(node.arguments[0], 'base') &&
    isWindowLocationProperty(node.arguments[1], 'href'),
  );
}

function isBaseInitializer(node: ts.Expression) {
  return Boolean(
    ts.isConditionalExpression(node) &&
    isIdentifier(node.condition, 'manual') &&
    isPropertyAccess(node.whenTrue, 'moduleUrlRef', 'current') &&
    node.whenFalse.kind === ts.SyntaxKind.NullKeyword,
  );
}

function isSameOriginCheck(node: ts.Node) {
  if (!ts.isBinaryExpression(node) || node.operatorToken.kind !== ts.SyntaxKind.EqualsEqualsEqualsToken) return false;
  const forward = isPropertyAccess(node.left, 'retryUrl', 'origin') && isWindowLocationProperty(node.right, 'origin');
  const reverse = isWindowLocationProperty(node.left, 'origin') && isPropertyAccess(node.right, 'retryUrl', 'origin');
  return forward || reverse;
}

function isStrictRelicPathCheck(node: ts.Node, source: ts.SourceFile) {
  if (!ts.isCallExpression(node) || node.arguments.length !== 1) return false;
  const callee = node.expression;
  if (!ts.isPropertyAccessExpression(callee) || callee.name.text !== 'test') return false;
  const regex = callee.expression;
  if (!ts.isRegularExpressionLiteral(regex) || regex.getText(source) !== RELIC_RETRY_PATH_REGEX) return false;
  return isPropertyAccess(node.arguments[0], 'retryUrl', 'pathname');
}

function isRelicAssetGuard(node: ts.Expression, source: ts.SourceFile) {
  return Boolean(
    ts.isBinaryExpression(node) &&
    node.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken &&
    isSameOriginCheck(node.left) &&
    isStrictRelicPathCheck(node.right, source),
  );
}

function nearestAncestor(node: ts.Node, predicate: (node: ts.Node) => boolean) {
  let current = node.parent;
  while (current) {
    if (predicate(current)) return current;
    current = current.parent;
  }
  return undefined;
}

function isEmptyStringAssignment(statement: ts.Statement, propertyName: 'search' | 'hash') {
  if (!ts.isExpressionStatement(statement) || !ts.isBinaryExpression(statement.expression)) return false;
  const assignment = statement.expression;
  return Boolean(
    assignment.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
    isPropertyAccess(assignment.left, 'retryUrl', propertyName) &&
    ts.isStringLiteral(assignment.right) &&
    assignment.right.text === '',
  );
}

function isRetryUrlSearchParamsAccess(node: ts.Node) {
  return Boolean(ts.isPropertyAccessExpression(node) && isPropertyAccess(node.expression, 'retryUrl', 'searchParams'));
}

function isRelicRetryParamStatement(statement: ts.Statement, source: ts.SourceFile) {
  if (!ts.isExpressionStatement(statement) || !ts.isCallExpression(statement.expression)) return false;
  const call = statement.expression;
  const callee = call.expression;
  if (!ts.isPropertyAccessExpression(callee) || callee.name.text !== 'set' || !isRetryUrlSearchParamsAccess(callee)) return false;
  const [name, value] = call.arguments;
  return Boolean(
    call.arguments.length === 2 &&
    name &&
    ts.isStringLiteral(name) &&
    name.text === 'relic-retry' &&
    value &&
    ts.isTemplateExpression(value) &&
    value.getText(source) === '`${attempt}-${requestId}`',
  );
}

function hasExactRetryImportBlock(call: ts.CallExpression, source: ts.SourceFile) {
  const returnStatement = nearestAncestor(call, ts.isReturnStatement);
  const block = nearestAncestor(call, ts.isBlock);
  const ifStatement = nearestAncestor(call, ts.isIfStatement);
  if (!returnStatement || !block || !ifStatement || !ts.isReturnStatement(returnStatement) || !ts.isBlock(block) || !ts.isIfStatement(ifStatement))
    return false;
  if (!isIdentifier(ifStatement.expression, 'sameRelicAsset') || ifStatement.thenStatement !== block) return false;
  const statements = [...block.statements];
  if (statements.length !== 4 || statements[3] !== returnStatement) return false;
  const mutations = statements.slice(0, 3);
  return Boolean(
    mutations.some((statement) => isEmptyStringAssignment(statement, 'search')) &&
    mutations.some((statement) => isEmptyStringAssignment(statement, 'hash')) &&
    mutations.some((statement) => isRelicRetryParamStatement(statement, source)),
  );
}

function hasSingleRetrySearchParamMutation(source: ts.SourceFile) {
  const calls: ts.CallExpression[] = [];
  walkAst(source, (node) => {
    if (!ts.isCallExpression(node)) return;
    const callee = node.expression;
    if (ts.isPropertyAccessExpression(callee) && isRetryUrlSearchParamsAccess(callee)) calls.push(node);
  });
  const callee = calls[0]?.expression;
  return calls.length === 1 && Boolean(callee && ts.isPropertyAccessExpression(callee) && callee.name.text === 'set');
}

function hasExactRetryUrlPropertyWrites(source: ts.SourceFile) {
  const writes: ts.BinaryExpression[] = [];
  walkAst(source, (node) => {
    if (!ts.isBinaryExpression(node) || node.operatorToken.kind !== ts.SyntaxKind.EqualsToken) return;
    if (ts.isPropertyAccessExpression(node.left) && isIdentifier(node.left.expression, 'retryUrl')) writes.push(node);
  });
  const properties = writes.map((write) => (ts.isPropertyAccessExpression(write.left) ? write.left.name.text : '')).sort();
  return writes.length === 2 && properties.join(',') === 'hash,search' && writes.every((write) => ts.isStringLiteral(write.right) && write.right.text === '');
}

function hasStaticRelicFallback(source: ts.SourceFile) {
  const loadModule = findVariableDeclarations(source, 'loadModule');
  const initializer = loadModule.length === 1 ? loadModule[0]!.initializer : undefined;
  if (!initializer || !ts.isArrowFunction(initializer) || !ts.isBlock(initializer.body)) return false;
  const statements = [...initializer.body.statements];
  const fallback = statements[statements.length - 1];
  if (!fallback || !ts.isReturnStatement(fallback) || !fallback.expression || !isImportCall(fallback.expression)) return false;
  const [specifier] = fallback.expression.arguments;
  return Boolean(specifier && ts.isStringLiteralLike(specifier) && specifier.text === RELIC_RETRY_LITERAL);
}

function isMessageMatchInitializer(node: ts.Expression, source: ts.SourceFile) {
  if (!ts.isCallExpression(node) || node.arguments.length !== 1) return false;
  const callee = node.expression;
  if (!ts.isPropertyAccessExpression(callee) || callee.name.text !== 'match' || !isIdentifier(callee.expression, 'message')) return false;
  const [regex] = node.arguments;
  return Boolean(regex && ts.isRegularExpressionLiteral(regex) && regex.getText(source) === RELIC_ERROR_URL_REGEX);
}

function isMatchZeroUrlReturn(node: ts.Expression) {
  if (!ts.isPropertyAccessExpression(node) || node.name.text !== 'href' || !ts.isNewExpression(node.expression)) return false;
  const construction = node.expression;
  const [matched] = construction.arguments ?? [];
  return Boolean(
    isIdentifier(construction.expression, 'URL') &&
    construction.arguments?.length === 1 &&
    matched &&
    ts.isElementAccessExpression(matched) &&
    isIdentifier(matched.expression, 'match') &&
    ts.isNumericLiteral(matched.argumentExpression) &&
    matched.argumentExpression.text === '0',
  );
}

function collectReturnExpressions(root: ts.Node) {
  const expressions: ts.Expression[] = [];
  walkAst(root, (node) => {
    if (ts.isReturnStatement(node) && node.expression) expressions.push(node.expression);
  });
  return expressions;
}

function hasExactErrorExtractor(source: ts.SourceFile) {
  const declarations = findFunctionDeclarations(source, 'relicModuleUrlFromError');
  const body = declarations.length === 1 ? declarations[0]!.body : undefined;
  if (!body) return false;
  const matchDeclarations = findVariableDeclarations(body, 'match');
  const match = matchDeclarations.length === 1 ? matchDeclarations[0]! : undefined;
  if (!match || !isConstVariableDeclaration(match) || !match.initializer || !isMessageMatchInitializer(match.initializer, source)) return false;
  const returns = collectReturnExpressions(body);
  return (
    returns.length >= 2 &&
    returns.some(isNullExpression) &&
    returns.some(isMatchZeroUrlReturn) &&
    returns.every((expression) => isNullExpression(expression) || isMatchZeroUrlReturn(expression))
  );
}

function isEntriesInitializer(node: ts.Expression) {
  return Boolean(
    ts.isCallExpression(node) &&
    isPropertyAccess(node.expression, 'performance', 'getEntriesByType') &&
    node.arguments.length === 1 &&
    ts.isStringLiteral(node.arguments[0]!) &&
    node.arguments[0]!.text === 'resource',
  );
}

function isPerformanceEntryNameArgument(node: ts.Expression) {
  if (!ts.isBinaryExpression(node) || node.operatorToken.kind !== ts.SyntaxKind.QuestionQuestionToken) return false;
  const rightIsEmpty = ts.isStringLiteral(node.right) && node.right.text === '';
  const left = node.left;
  const leftIsEntryName = Boolean(
    ts.isPropertyAccessExpression(left) &&
    left.name.text === 'name' &&
    ts.isElementAccessExpression(left.expression) &&
    isIdentifier(left.expression.expression, 'entries') &&
    isIdentifier(left.expression.argumentExpression, 'index'),
  );
  return rightIsEmpty && leftIsEntryName;
}

function isPerformanceUrlInitializer(node: ts.Expression) {
  return Boolean(isNamedCall(node, 'relicModuleUrlFromError', 1) && ts.isCallExpression(node) && isPerformanceEntryNameArgument(node.arguments[0]!));
}

function hasExactPerformanceExtractor(source: ts.SourceFile) {
  const declarations = findFunctionDeclarations(source, 'relicModuleUrlFromPerformance');
  const body = declarations.length === 1 ? declarations[0]!.body : undefined;
  if (!body) return false;
  const entries = findVariableDeclarations(body, 'entries');
  const url = findVariableDeclarations(body, 'url');
  if (entries.length !== 1 || url.length !== 1) return false;
  if (!isConstVariableDeclaration(entries[0]!) || !isConstVariableDeclaration(url[0]!)) return false;
  if (!entries[0]!.initializer || !isEntriesInitializer(entries[0]!.initializer)) return false;
  if (!url[0]!.initializer || !isPerformanceUrlInitializer(url[0]!.initializer)) return false;
  const returns = collectReturnExpressions(body);
  return (
    returns.length >= 2 &&
    returns.some(isNullExpression) &&
    returns.some((expression) => isIdentifier(expression, 'url')) &&
    returns.every((expression) => isNullExpression(expression) || isIdentifier(expression, 'url'))
  );
}

function isFailedModuleUrlInitializer(node: ts.Expression) {
  if (!ts.isBinaryExpression(node) || node.operatorToken.kind !== ts.SyntaxKind.QuestionQuestionToken) return false;
  const right = node.right;
  return Boolean(
    isNamedCall(node.left, 'relicModuleUrlFromPerformance', 0) &&
    isNamedCall(right, 'relicModuleUrlFromError', 1) &&
    ts.isCallExpression(right) &&
    isIdentifier(right.arguments[0], 'error'),
  );
}

function hasExpectedModuleUrlSources(source: ts.SourceFile) {
  const moduleUrlRef = findVariableDeclarations(source, 'moduleUrlRef');
  const failedModuleUrl = findVariableDeclarations(source, 'failedModuleUrl');
  if (moduleUrlRef.length !== 1 || failedModuleUrl.length !== 1) return false;
  if (!isConstVariableDeclaration(moduleUrlRef[0]!) || !isConstVariableDeclaration(failedModuleUrl[0]!)) return false;
  const moduleUrlInitializer = moduleUrlRef[0]!.initializer;
  const failedInitializer = failedModuleUrl[0]!.initializer;
  const validDeclarations = Boolean(
    moduleUrlInitializer &&
    ts.isCallExpression(moduleUrlInitializer) &&
    isIdentifier(moduleUrlInitializer.expression, 'useRef') &&
    moduleUrlInitializer.arguments.length === 1 &&
    moduleUrlInitializer.arguments[0]!.kind === ts.SyntaxKind.NullKeyword &&
    failedInitializer &&
    isFailedModuleUrlInitializer(failedInitializer),
  );
  if (!validDeclarations) return false;
  const assignments: ts.BinaryExpression[] = [];
  walkAst(source, (node) => {
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken && isPropertyAccess(node.left, 'moduleUrlRef', 'current'))
      assignments.push(node);
  });
  return (
    assignments.length === 2 &&
    assignments.filter((assignment) => isPropertyAccess(assignment.right, 'module', 'RELIC_INCOME_MODULE_URL')).length === 1 &&
    assignments.filter((assignment) => isIdentifier(assignment.right, 'failedModuleUrl')).length === 1
  );
}

export function isAuditedRelicRetryImport(text: string, path: string) {
  if (path !== RELIC_RETRY_CONSUMER) return false;
  const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
  const importCalls = collectImportCalls(source);
  const nonliteral = importCalls.filter((call) => {
    const [specifier] = call.arguments;
    return specifier && !ts.isStringLiteralLike(specifier);
  });
  if (nonliteral.length !== 1 || !hasStaticRelicFallback(source)) return false;
  const [call] = nonliteral;
  const [target] = call!.arguments;
  if (!isPropertyAccess(target, 'retryUrl', 'href')) return false;

  const base = findVariableDeclarations(source, 'base');
  const retryUrl = findVariableDeclarations(source, 'retryUrl');
  const sameRelicAsset = findVariableDeclarations(source, 'sameRelicAsset');
  if (base.length !== 1 || retryUrl.length !== 1 || sameRelicAsset.length !== 1) return false;
  if (!isConstVariableDeclaration(base[0]!) || !isConstVariableDeclaration(retryUrl[0]!) || !isConstVariableDeclaration(sameRelicAsset[0]!)) return false;
  if (!base[0]!.initializer || !isBaseInitializer(base[0]!.initializer)) return false;
  if (!retryUrl[0]!.initializer || !isRetryUrlConstruction(retryUrl[0]!.initializer)) return false;
  if (!sameRelicAsset[0]!.initializer || !isRelicAssetGuard(sameRelicAsset[0]!.initializer, source)) return false;

  return (
    hasExactRetryImportBlock(call!, source) &&
    hasSingleRetrySearchParamMutation(source) &&
    hasExactRetryUrlPropertyWrites(source) &&
    hasExpectedModuleUrlSources(source) &&
    hasExactErrorExtractor(source) &&
    hasExactPerformanceExtractor(source)
  );
}
