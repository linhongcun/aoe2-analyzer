import { readFileSync, readdirSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import {
  isAuditedRelicRetryImport,
  isAuditedRetryableModuleImport,
  RELIC_RETRY_CONSUMER,
  RELIC_RETRY_CONSUMERS,
  RELIC_RETRY_LITERAL,
  RETRYABLE_MODULE_CONSUMER,
} from './headingScope364RelicAudit';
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
        if (!isAuditedRelicRetryImport(text, path) && !isAuditedRetryableModuleImport(text, path)) {
          throw new Error(`Nonliteral import in ${path}: consumer scope needs review`);
        }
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

  it('the retryable sandbox chunk import is admitted only with its 4+1 security guards and strict consumer regexes', () => {
    const retrySource = readFileSync(RETRYABLE_MODULE_CONSUMER, 'utf8');
    expect(() => moduleReferences(retrySource, RETRYABLE_MODULE_CONSUMER)).not.toThrow();
    for (const consumer of ['src/shared/ui/sim/SimPanel.tsx', 'src/shared/ui/RealCost.tsx', 'src/features/builds/custom/useOtherRetry.ts']) {
      expect(() => moduleReferences(retrySource, consumer), consumer).toThrow(/consumer scope needs review/);
    }

    const mutations = [
      ['extra nonliteral import', `${retrySource}\nconst probe = import(extraUrl);\n`],
      ['arbitrary nonliteral target', retrySource.replace('retryUrl.href) as Promise', 'otherUrl.href) as Promise')],
      ['optional chunkPattern in hook', retrySource.replace('readonly chunkPattern: RegExp;', 'readonly chunkPattern?: RegExp;')],
      ['optional chunkPattern in resolver', retrySource.replace('resolveSameOriginChunkUrl(candidate: string, chunkPattern: RegExp)', 'resolveSameOriginChunkUrl(candidate: string, chunkPattern?: RegExp)')],
      ['optional chunkPattern in extractor', retrySource.replace('extractFailedChunkUrl(error: unknown, chunkPattern: RegExp)', 'extractFailedChunkUrl(error: unknown, chunkPattern?: RegExp)')],
      ['weakened JS_URL_RE', retrySource.replace('(?:assets\\/[^/\\s"\'()<>]+\\.js|src\\/[^\\s"\'()<>?]+\\.tsx?)', '[^\\s"\'()<>]+\\.js')],
      ['global flag on JS_URL_RE', retrySource.replace(')?/i;', ')?/gi;')],
      ['two-arg URL in resolver', retrySource.replace('const parsed = new URL(candidate);', 'const parsed = new URL(candidate, window.location.href);')],
      ['two-arg URL in withRetryQuery', retrySource.replace('const retryUrl = new URL(rawUrl);', 'const retryUrl = new URL(rawUrl, window.location.href);')],
      ['removed resolver origin check', retrySource.replace('    if (parsed.origin !== window.location.origin) return null;\n', '')],
      ['removed base origin check', retrySource.replace('    if (baseUrl.origin !== window.location.origin) return null;\n', '')],
      ['removed base pathname prefix check', retrySource.replace('    if (!pathname.startsWith(baseUrl.pathname)) return null;\n', '')],
      ['bypassed appRelativePathname in resolver', retrySource.replace('const appPath = appRelativePathname(parsed.pathname);', 'const appPath = parsed.pathname;')],
      ['missing search reset', retrySource.replace("  retryUrl.search = '';\n", '')],
      ['missing hash reset', retrySource.replace("  retryUrl.hash = '';\n", '')],
      ['search reset after retry set', retrySource.replace("  retryUrl.search = '';\n  retryUrl.hash = '';\n  retryUrl.searchParams.set('retry', String(attempt));", "  retryUrl.searchParams.set('retry', String(attempt));\n  retryUrl.search = '';\n  retryUrl.hash = '';")],
      ['hash reset after retry set', retrySource.replace("  retryUrl.hash = '';\n  retryUrl.searchParams.set('retry', String(attempt));", "  retryUrl.searchParams.set('retry', String(attempt));\n  retryUrl.hash = '';")],
      ['extra retryUrl query param', retrySource.replace("  retryUrl.searchParams.set('retry', String(attempt));", "  retryUrl.searchParams.set('x', '1');\n  retryUrl.searchParams.set('retry', String(attempt));")],
      ['dropped call-site origin guard', retrySource.replace('          retryUrl.origin === window.location.origin &&\n', '')],
      ['dropped call-site null guard', retrySource.replace('          appPath !== null &&\n', '')],
      ['dropped call-site prefix guard', retrySource.replace('          /^\\/(?:assets\\/|src\\/)/.test(appPath) &&\n', '')],
      ['dropped call-site global guard', retrySource.replace('          !pattern.global &&\n', '')],
      ['dropped call-site sticky guard', retrySource.replace('          !pattern.sticky &&\n', '')],
      ['dropped call-site pattern test', retrySource.replace(' &&\n          pattern.test(appPath);', ';')],
      ['mutable sameChunkAsset reassigned', retrySource.replace('const sameChunkAsset =', 'let sameChunkAsset =').replace('        if (!sameChunkAsset)', '        sameChunkAsset = true;\n        if (!sameChunkAsset)')],
      ['forward entries loop', retrySource.replace('for (let i = entries.length - 1; i >= 0; i -= 1)', 'for (let i = 0; i < entries.length; i += 1)')],
      ['buffer size mutation', retrySource.replace("performance.getEntriesByType('resource')", "(performance.setResourceTimingBufferSize(999), performance.getEntriesByType('resource'))")],
      ['buffer clear mutation', retrySource.replace("performance.getEntriesByType('resource')", "(performance.clearResourceTimings(), performance.getEntriesByType('resource'))")],
      ['forged failedUrlRef write', retrySource.replace('if (captured) failedUrlRef.current = captured;', "failedUrlRef.current = 'https://evil.invalid/assets/a.js';")],
      ['catch missing loader fallback', retrySource.replace('      } catch {\n        return loaderRef.current();\n      }', '      } catch (err) {\n        return Promise.reject(err);\n      }')],
    ] as const;
    for (const [label, mutated] of mutations) {
      expect(mutated, `${label} fixture must mutate source`).not.toBe(retrySource);
      expect(() => moduleReferences(mutated, RETRYABLE_MODULE_CONSUMER), label).toThrow(/consumer scope needs review/);
    }

    const resultSource = readFileSync('src/features/builds/custom/CustomBuildResult.tsx', 'utf8');
    const resultAst = ts.createSourceFile('CustomBuildResult.tsx', resultSource, ts.ScriptTarget.Latest, true);
    const regexByName = new Map<string, RegExp>();
    const collect = (node: ts.Node) => {
      if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer && ts.isRegularExpressionLiteral(node.initializer)) {
        const lit = node.initializer.getText(resultAst);
        const end = lit.lastIndexOf('/');
        regexByName.set(node.name.text, new RegExp(lit.slice(1, end), lit.slice(end + 1)));
      }
      ts.forEachChild(node, collect);
    };
    collect(resultAst);

    for (const [name, prodOk, devOk, nestedBad, noSlashBad, slashHashBad] of [
      [
        'CF_CHUNK_RE',
        '/assets/SandboxCounterfactualTab-BeOuVJN8.js',
        '/src/features/builds/custom/SandboxCounterfactualTab.tsx',
        '/assets/sub/SandboxCounterfactualTab-BeOuVJN8.js',
        'assets/SandboxCounterfactualTab-BeOuVJN8.js',
        '/assets/SandboxCounterfactualTab-a/b.js',
      ],
      [
        'DUEL_MODAL_CHUNK_RE',
        '/assets/SandboxDuelExportModal-CMo2p0lH.js',
        '/src/features/builds/custom/SandboxDuelExportModal.tsx',
        '/assets/sub/SandboxDuelExportModal-CMo2p0lH.js',
        'assets/SandboxDuelExportModal-CMo2p0lH.js',
        '/assets/SandboxDuelExportModal-a/b.js',
      ],
    ] as const) {
      const re = regexByName.get(name);
      expect(re, name).toBeInstanceOf(RegExp);
      expect([re!.global, re!.sticky], `${name} flags`).toEqual([false, false]);
      expect(re!.test(prodOk), `${name} prod`).toBe(true);
      expect(re!.test(devOk), `${name} dev`).toBe(true);
      expect(re!.test(nestedBad), `${name} nested`).toBe(false);
      expect(re!.test(noSlashBad), `${name} noSlash`).toBe(false);
      expect(re!.test(slashHashBad), `${name} slashHash`).toBe(false);
      expect(re!.test('/assets/OtherChunk-12345678.js'), `${name} other`).toBe(false);
    }
    expect(resultSource).toContain('chunkPattern: CF_CHUNK_RE');
    expect(resultSource).toContain('chunkPattern: DUEL_MODAL_CHUNK_RE');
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
