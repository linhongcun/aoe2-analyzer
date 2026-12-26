import { readFileSync, readdirSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { isAuditedRelicRetryImport, RELIC_RETRY_CONSUMER, RELIC_RETRY_CONSUMERS, RELIC_RETRY_LITERAL } from './headingScope364RelicAudit';
// @ts-expect-error CI policy is a native Node module without a declaration.
import { duelCssOnly } from '../../scripts/ci-scope.mjs';

const stylesheet = 'src/features/duel/duel-headings.css';
const localCss = readFileSync(stylesheet, 'utf8');

const DYNAMIC_IMPORT_RE = /\bimport(?:\s|\/\*[\s\S]*?\*\/)*\(/;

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

describe('Duel presentation consumer closure, relic retry AST & local CSS scope', () => {
  it('the audited direct consumer sets cannot silently grow outside that plan', () => {
    const expected = {
      'src/shared/ui/sim/SimPanel.tsx': [
        'src/features/buildings/components/BuildingSimulator.tsx',
        'src/features/duel/components/DuelSelection.tsx',
        'src/features/units/components/CounterCombatBasis.tsx',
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
    for (const consumer of RELIC_RETRY_CONSUMERS) expect(moduleReferences(readFileSync(consumer, 'utf8'), consumer)).toContain(RELIC_RETRY_LITERAL);
    for (const consumer of ['src/shared/ui/sim/SimPanel.tsx', 'src/shared/ui/RealCost.tsx', 'src/features/production/useOtherRelicConsumer.ts'])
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
      [
        'statement order variant: cache-buster erased by later search reset',
        relicSource.replace(
          "            retryUrl.search = '';\n            retryUrl.hash = '';\n            retryUrl.searchParams.set('relic-retry', `${attempt}-${requestId}`);",
          "            retryUrl.searchParams.set('relic-retry', `${attempt}-${requestId}`);\n            retryUrl.search = '';\n            retryUrl.hash = '';",
        ),
      ],
      [
        'statement order variant: cache-buster set before hash reset',
        relicSource.replace(
          "            retryUrl.search = '';\n            retryUrl.hash = '';\n            retryUrl.searchParams.set('relic-retry', `${attempt}-${requestId}`);",
          "            retryUrl.search = '';\n            retryUrl.searchParams.set('relic-retry', `${attempt}-${requestId}`);\n            retryUrl.hash = '';",
        ),
      ],
      [
        'statement order variant: entries scan direction changed to forward',
        relicSource.replace('for (let index = entries.length - 1; index >= 0; index -= 1)', 'for (let index = 0; index < entries.length; index += 1)'),
      ],
      ['unknown module-url source', relicSource.replace('moduleUrlRef.current = failedModuleUrl;', 'moduleUrlRef.current = errorUrl;')],
      [
        'reassigned relic guard remains rejected',
        relicSource
          .replace('const sameRelicAsset =', 'let sameRelicAsset =')
          .replace('          if (sameRelicAsset) {', '          sameRelicAsset = true;\n          if (sameRelicAsset) {'),
      ],
      [
        'reassigned failed module URL remains rejected',
        relicSource
          .replace('const failedModuleUrl =', 'let failedModuleUrl =')
          .replace(
            '        if (failedModuleUrl && !moduleUrlRef.current) {',
            '        failedModuleUrl = `${window.location.origin}/assets/relicIncome-forged.js`;\n        if (failedModuleUrl && !moduleUrlRef.current) {',
          ),
      ],
      [
        'guard and failed URL reassignment combination remains rejected',
        relicSource
          .replace('const sameRelicAsset =', 'let sameRelicAsset =')
          .replace('          if (sameRelicAsset) {', '          sameRelicAsset = true;\n          if (sameRelicAsset) {')
          .replace('const failedModuleUrl =', 'let failedModuleUrl =')
          .replace(
            '        if (failedModuleUrl && !moduleUrlRef.current) {',
            "        failedModuleUrl = 'https://attacker.invalid/pwn.js';\n        if (failedModuleUrl && !moduleUrlRef.current) {",
          ),
      ],
      ['replaced error URL extractor remains rejected', relicSource.replace('const match = message.match(', 'const match = [message]; void ')],
      [
        'removed error URL same-origin guard remains rejected',
        relicSource.replace("    if (typeof window !== 'undefined' && parsed.origin !== window.location.origin) return null;\n", ''),
      ],
      [
        'bypassed performance extractor remains rejected',
        relicSource.replace("const url = relicModuleUrlFromError(entries[index]?.name ?? '');", 'const url = entries[index]?.name ?? null;'),
      ],
      [
        'replaced performance entry source remains rejected',
        relicSource.replace("performance.getEntriesByType('resource')", "['https://attacker.invalid/assets/relicIncome-forged.js']"),
      ],
      [
        'global resource timing buffer resize remains rejected',
        relicSource.replace(
          "observer.observe({ type: 'resource' });",
          "performance.setResourceTimingBufferSize(1000);\n    observer.observe({ type: 'resource' });",
        ),
      ],
      [
        'global resource timing buffer clear remains rejected',
        relicSource.replace("observer.observe({ type: 'resource' });", "performance.clearResourceTimings();\n    observer.observe({ type: 'resource' });"),
      ],
      [
        'observer buffered option or alternate entry type remains rejected',
        relicSource.replace("observer.observe({ type: 'resource' });", "observer.observe({ type: 'resource', buffered: true });"),
      ],
      [
        'observer callback extractor bypass remains rejected',
        relicSource.replace('const url = relicModuleUrlFromEntries(list.getEntries());', 'const url = list.getEntries()[0]?.name ?? null;'),
      ],
      [
        'observer takeRecords extractor bypass remains rejected',
        relicSource.replace('relicModuleUrlFromEntries(observer.takeRecords())', 'observer.takeRecords()[0]?.name ?? null'),
      ],
      [
        'forged observer object assignment remains rejected',
        relicSource.replace(
          'observerRef.current = observeRelicModuleUrl((observedUrl) => {',
          "observerRef.current = { takeUrl: () => 'https://attacker.invalid/assets/relicIncome-forged.js', disconnect: () => {} }; void ((observedUrl: string) => {",
        ),
      ],
      [
        'forged session module URL write remains rejected',
        relicSource.replace(
          'sessionRelicModuleUrl.current = failedModuleUrl;',
          "sessionRelicModuleUrl.current = 'https://attacker.invalid/assets/relicIncome-forged.js';",
        ),
      ],
    ] as const;
    for (const [label, source] of cases) {
      expect(source, `${label} fixture must mutate the positive source`).not.toBe(relicSource);
      expect(() => moduleReferences(source, RELIC_RETRY_CONSUMER), label).toThrow(/consumer scope needs review/);
    }
  });

  it('local CSS requires actual range evidence and every selector stays below #duel', () => {
    expect(duelCssOnly(null, localCss)).toBe(true);
    expect(duelCssOnly(null, readFileSync('src/features/duel/duel-audit-links.css', 'utf8'))).toBe(true);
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
      expect(duelCssOnly(localCss, localCss + '\n' + addition), addition).toBe(false);
    }
    for (const [before, after] of [
      [null, null],
      ['', ''],
      [localCss, '{broken'],
    ] as const)
      expect(duelCssOnly(before, after)).toBe(false);
  });
});
