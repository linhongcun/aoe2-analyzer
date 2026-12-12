import { readFileSync, readdirSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
// @ts-expect-error CI policy is a native Node module without a declaration.
import { duelCssOnly, planChanges } from '../../scripts/ci-scope.mjs';

const change = (path: string, before: string | null = '', after: string | null = '') => ({ path, before, after });
const stylesheet = 'src/features/duel/duel-headings.css';
const localCss = readFileSync(stylesheet, 'utf8');

const DYNAMIC_IMPORT_RE = /\bimport(?:\s|\/\*[\s\S]*?\*\/)*\(/;

const RELIC_RETRY_CONSUMER = 'src/features/production/useRelicIncomeData.ts';
const RELIC_RETRY_LITERAL = '../../data/relicIncome';
const RELIC_RETRY_PATH_REGEX = '/\\/(?:assets\\/relicIncome-[^/]+\\.js|src\\/data\\/relicIncome\\.ts)$/';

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

function findVariableDeclarations(source: ts.SourceFile, name: string) {
  const declarations: ts.VariableDeclaration[] = [];
  walkAst(source, (node) => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.name.text === name) declarations.push(node);
  });
  return declarations;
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

function hasExpectedModuleUrlSources(source: ts.SourceFile) {
  const moduleUrlRef = findVariableDeclarations(source, 'moduleUrlRef');
  const failedModuleUrl = findVariableDeclarations(source, 'failedModuleUrl');
  if (moduleUrlRef.length !== 1 || failedModuleUrl.length !== 1) return false;
  const moduleUrlInitializer = moduleUrlRef[0]!.initializer;
  const failedInitializer = failedModuleUrl[0]!.initializer;
  const validDeclarations = Boolean(
    moduleUrlInitializer &&
    ts.isCallExpression(moduleUrlInitializer) &&
    isIdentifier(moduleUrlInitializer.expression, 'useRef') &&
    moduleUrlInitializer.arguments.length === 1 &&
    moduleUrlInitializer.arguments[0]!.kind === ts.SyntaxKind.NullKeyword &&
    failedInitializer &&
    ts.isCallExpression(failedInitializer) &&
    isIdentifier(failedInitializer.expression, 'relicModuleUrlFromError') &&
    failedInitializer.arguments.length === 1 &&
    isIdentifier(failedInitializer.arguments[0], 'error'),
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

function isAuditedRelicRetryImport(text: string, path: string) {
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
  if (!base[0]!.initializer || !isBaseInitializer(base[0]!.initializer)) return false;
  if (!retryUrl[0]!.initializer || !isRetryUrlConstruction(retryUrl[0]!.initializer)) return false;
  if (!sameRelicAsset[0]!.initializer || !isRelicAssetGuard(sameRelicAsset[0]!.initializer, source)) return false;

  return (
    hasExactRetryImportBlock(call!, source) &&
    hasSingleRetrySearchParamMutation(source) &&
    hasExactRetryUrlPropertyWrites(source) &&
    hasExpectedModuleUrlSources(source)
  );
}

function moduleReferences(text: string, path: string) {
  if (!DYNAMIC_IMPORT_RE.test(text)) {
    const info = ts.preProcessFile(text, true, true);
    return [...new Set(info.importedFiles.map((f) => f.fileName))];
  }
  const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
  const references = new Set<string>();
  const visit = (node: ts.Node) => {
    const specifier =
      ts.isImportDeclaration(node) || ts.isExportDeclaration(node)
        ? node.moduleSpecifier
        : ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword
          ? node.arguments[0]
          : ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)
            ? node.argument.literal
            : undefined;
    if (specifier) {
      if (!ts.isStringLiteralLike(specifier)) {
        if (!isAuditedRelicRetryImport(text, path)) throw new Error(`Nonliteral import in ${path}: consumer scope needs review`);
      } else {
        references.add(specifier.text);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return [...references];
}

describe('#364 bounded Duel presentation plan', () => {
  it('Duel includes its real calculation, URL, golden and heading regressions', () => {
    const plan = planChanges([change('src/features/duel/components/Duel.tsx')]);
    expect(plan).toMatchObject({ scope: 'targeted', features: ['duel'], full: false, data: false });
    for (const name of ['duel', 'duelParams281', 'costDiscount24', 'realCost88', 'simulator', 'buildingSim', 'prereq', 'headingScope364'])
      expect(plan.unit).toContain(`tests/unit/${name}.test.ts`);
    for (const name of [
      'duelHeading364',
      'listHeadH1296',
      'v0280-duel-url',
      'v0290-322-golden',
      'damage105',
      'age106',
      'replay104',
      'upgrades205',
      'varangian350',
      'pkDiscount24',
      'v070-88',
      'pkUnavail124',
      'v080-124',
      'breakEven25',
      'breakEven.stale',
      'breakEven.colors',
      'breakEven.gaps',
      'smoke',
      'overflow64',
      'refactor288',
    ])
      expect(plan.e2e).toContain(`tests/e2e/${name}.spec.ts`);
  });

  it.each(['src/shared/ui/sim/SimPanel.tsx', 'src/shared/ui/RealCost.tsx'])('%s covers all audited presentation consumers and their defaults', (path) => {
    const plan = planChanges([change(path), change('src/features/duel/components/Duel.tsx')]);
    expect(plan).toMatchObject({ features: ['buildings', 'duel', 'units'], full: false, data: false });
    for (const name of ['duelHeading364', 'v070-88', 'garrison218', 'garrison224', 'unitCards6', 'sidebar44'])
      expect(plan.e2e).toContain(`tests/e2e/${name}.spec.ts`);
    expect(plan.unit).toEqual([...new Set(plan.unit)].sort());
    expect(plan.e2e).toEqual([...new Set(plan.e2e)].sort());
  });

  it('the audited direct consumer sets cannot silently grow outside that plan', () => {
    const expected = {
      'src/shared/ui/sim/SimPanel.tsx': [
        'src/features/buildings/components/BuildingSimulator.tsx',
        'src/features/duel/components/DuelSelection.tsx',
        'src/features/units/components/CounterCombatBasis.tsx',
        'src/shared/ui/sim/Simulator.tsx',
      ],
      'src/shared/ui/RealCost.tsx': ['src/features/duel/components/DuelSelection.tsx', 'src/features/units/components/unitDetailParts.tsx'],
    };
    const consumers = Object.fromEntries(Object.keys(expected).map((path) => [path, new Set<string>()]));
    const config = ts.readConfigFile('tsconfig.json', ts.sys.readFile);
    const options = ts.parseJsonConfigFileContent(config.config, ts.sys, '.').options;
    const resolutionCache = ts.createModuleResolutionCache(process.cwd(), (s) => s, options);
    for (const entry of readdirSync('src', { recursive: true, encoding: 'utf8' })) {
      if (!/\.(?:tsx?|mts|mjs)$/.test(entry)) continue;
      const path = `src/${entry}`;
      for (const specifier of moduleReferences(readFileSync(path, 'utf8'), path)) {
        const module = ts.resolveModuleName(specifier, resolve(path), options, ts.sys, resolutionCache).resolvedModule;
        if (module) {
          const target = relative(process.cwd(), module.resolvedFileName).replaceAll('\\', '/');
          consumers[target]?.add(path);
        }
      }
    }
    for (const [path, paths] of Object.entries(expected)) expect([...consumers[path]!].sort(), path).toEqual(paths);
  });

  it('consumer evidence includes static, re-export, dynamic quote/template and type imports; unresolved dynamic evidence fails', () => {
    expect(
      moduleReferences(
        "import Panel from './panel'; export { Basis } from './basis'; const a=import('./quoted'); const b=import(`./template`); type T=import('./typed').T;",
        'fixture.tsx',
      ),
    ).toEqual(['./panel', './basis', './quoted', './template', './typed']);
    expect(() => moduleReferences('const panel = import(target);', 'fixture.tsx')).toThrow(/consumer scope needs review/);
  });

  it('the single relic cache-busting retry import is admitted only with its fixed source, guard and exact query contract', () => {
    const relicSource = readFileSync(RELIC_RETRY_CONSUMER, 'utf8');
    expect(moduleReferences(relicSource, RELIC_RETRY_CONSUMER)).toContain(RELIC_RETRY_LITERAL);
    for (const consumer of ['src/shared/ui/sim/SimPanel.tsx', 'src/shared/ui/RealCost.tsx'])
      expect(() => moduleReferences(relicSource, consumer), consumer).toThrow(/consumer scope needs review/);

    const cases = [
      ['extra unknown nonliteral import', `${relicSource}\nconst auditExtraProbe = import(extraUrl);\n`],
      ['arbitrary nonliteral URL target', relicSource.replace('retryUrl.href) as Promise', 'otherUrl.href) as Promise')],
      ['missing fixed literal fallback', relicSource.replace("return import('../../data/relicIncome');", "return import('../../data/notRelicIncome');")],
      [
        'dead literal fallback does not count',
        `${relicSource.replace("return import('../../data/relicIncome');", "return import('../../data/notRelicIncome');")}\nconst auditDeadFallback = () => import('../../data/relicIncome');\n`,
      ],
      ['weakened relic path guard', relicSource.replace('assets\\/relicIncome-[^/]+\\.js', 'assets\\/.+\\.js')],
      ['missing query reset', relicSource.replace("            retryUrl.search = '';\n", '')],
      [
        'extra query parameter',
        relicSource.replace(
          "            retryUrl.searchParams.set('relic-retry'",
          "            retryUrl.searchParams.set('audit-extra', '1');\n            retryUrl.searchParams.set('relic-retry'",
        ),
      ],
      ['unknown module-url source', relicSource.replace('moduleUrlRef.current = failedModuleUrl', 'moduleUrlRef.current = errorUrl')],
    ] as const;
    for (const [label, source] of cases) {
      expect(source, `${label} fixture must mutate the positive source`).not.toBe(relicSource);
      expect(() => moduleReferences(source, RELIC_RETRY_CONSUMER), label).toThrow(/consumer scope needs review/);
    }
  });

  it('local CSS requires actual range evidence and every selector stays below #duel', () => {
    expect(duelCssOnly(null, localCss)).toBe(true);
    expect(planChanges([change(stylesheet, null, localCss)])).toMatchObject({ features: ['duel'], full: false, data: false });
    expect(duelCssOnly(localCss, '@media (width < 600px) { #duel .duel-side-title { margin: 0 } }')).toBe(true);
    for (const addition of [
      'body { display: none }',
      '#duelish { display:none }',
      '#duel + main { display:none }',
      '#duel ~ * { display:none }',
      '#duel .title, main h1 { display:none }',
      '@import "global.css";',
      '@font-face { font-family: global; src:url(font.woff2) }',
      '@property --global { syntax:"<color>"; initial-value:red; inherits:true }',
      '#duel { .outside { display:none } }',
      'color:red;',
    ]) {
      expect(planChanges([change(stylesheet, localCss, localCss + '\n' + addition)]), addition).toMatchObject({ full: true, data: false });
    }
    for (const [before, after] of [
      [null, null],
      ['', ''],
      [localCss, '{broken'],
    ] as const)
      expect(planChanges([change(stylesheet, before, after)])).toMatchObject({ full: true, data: false });
    expect(planChanges([change('src/features/duel/other.css', null, 'body { display:none }')])).toMatchObject({ full: true, data: false });
    // Vite natively treats pcss/postcss as CSS; alternate suffixes must not bypass the guard.
    for (const extension of ['pcss', 'postcss', 'less', 'sass', 'scss', 'styl', 'stylus', 'sss', 'CSS']) {
      for (const source of ['body { display:none }', '#duel .title { margin:0 }'])
        expect(planChanges([change(`src/features/duel/global.${extension}`, null, source)]), extension).toMatchObject({ full: true, data: false });
    }
  });

  it('core calculations, global CSS, unknown shared files, dependencies and data keep conservative checks', () => {
    for (const path of [
      'src/domain/duel.ts',
      'src/domain/duelParams.ts',
      'src/domain/duelState.ts',
      'src/domain/simulator.ts',
      'src/domain/buildSim.ts',
      'src/domain/realCost.ts',
      'src/shared/ui/sim/SimPanelExtra.tsx',
      'src/shared/ui/RealCostOther.tsx',
      'src/shared/ui/sim/useSimState.ts',
      'src/shared/ui/CivPicker.tsx',
      'src/shared/styles/base.css',
      'src/shared/styles/editorial.css',
      'src/shared/styles/layout.css',
      'src/shared/styles/tokens.css',
      'src/app/pageRegistry.ts',
      'src/features/newUnmapped/View.tsx',
      'vite.config.ts',
    ])
      expect(planChanges([change(path, '', 'body {display:none}')]), path).toMatchObject({ full: true, data: false });
    for (const path of ['data/game/units.json', 'public/img/unit.png', 'scripts/build_data.py'])
      expect(planChanges([change(path)]), path).toMatchObject({ full: true, data: true });
    expect(planChanges([change('package.json', '{"version":"0.40.1"}', '{"version":"0.40.2","scripts":{"build":"other"}}')])).toMatchObject({
      full: true,
      data: true,
    });
    expect(planChanges([change(stylesheet, null, localCss), change('src/domain/duel.ts')])).toMatchObject({
      features: ['all', 'duel'],
      full: true,
      data: false,
    });
    for (const path of ['', '../src/shared/ui/RealCost.tsx', 'src//shared/ui/RealCost.tsx', 'src\\shared\\ui\\RealCost.tsx'])
      expect(planChanges([change(path)])).toMatchObject({ full: true, data: true });
  });
});
