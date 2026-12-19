import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkSourcePresentation, validateSourcePresentation } from '../../scripts/check-source-presentation.mjs';
// @ts-expect-error 纯 JS CI 策略脚本
import { planChanges, removesSourceBaseline, sourceSchemaOnly } from '../../scripts/ci-scope.mjs';
import { createSchemaCompiler, SCHEMA_ID_BASE } from '../../scripts/content-schema.mjs';
// @ts-expect-error 纯 JS 交付脚本
import { smokeFeatures } from '../../scripts/deployment-smoke.mjs';
import { buildOrders } from '../../src/data/buildOrders';
import type { Source } from '../../src/domain/buildOrder';
import { publicBuildLicense, publicBuildPresentation, publicBuildSources } from '../../src/domain/sourcePresentation.mjs';

const rawBuild = (id = 'scouts-18') => structuredClone(buildOrders.find((b) => b.id === id)!);
const buildFile = (id: string) => `data/game/build-orders/${id}.json`;
const change = (path: string, before: string | null = '', after: string | null = '') => ({ path, before, after });

describe('公开开局来源投影、防泄露校验与有界 CI 计划', () => {
  it('全部开局公开来源剥离 section/ref、严格 CLI 零告警零错误、错配/泄露阻断', () => {
    for (const order of buildOrders) {
      const before = JSON.stringify(order);
      const sources = publicBuildSources(order.sources);
      expect(sources).toHaveLength(order.sources.length);
      for (const s of sources) expect([Object.hasOwn(s, 'ref'), Object.hasOwn(s, 'section')]).toEqual([false, false]);
      expect(validateSourcePresentation(buildFile(order.id), order)).toEqual({ valid: true, problems: [] });
      const pres = publicBuildPresentation(order);
      expect(pres.license).toBe(order.id === 'hybrid-fish-18' ? order.license : order.license.replace('，提交 f09ed56', ''));
      expect(JSON.stringify(order)).toBe(before);
    }

    const compiler = createSchemaCompiler();
    const validate = compiler.getSchema(`${SCHEMA_ID_BASE}public-build-sources.json`)!;
    const base = { title: 'Fixture', url: 'https://example.com/build', author: 'Author', accessed: '2026-11-09' };
    expect(validate({ sources: [base], license: 'MIT' })).toBe(true);
    for (const extra of [{ section: '步骤 3' }, { ref: 'v1.2.3' }, { privateCsv: 'hidden.csv' }]) {
      expect(validate({ sources: [{ ...base, ...extra }], license: 'MIT' })).toBe(false);
    }

    const [proj] = publicBuildSources([{ ...base, section: 'src/x.yaml', ref: 'a/b@1234567', privateCsv: 'x.csv' } as Source]);
    expect([proj, Object.hasOwn(proj!, 'privateCsv')]).toEqual([base, false]);

    const strictCheck = spawnSync(process.execPath, ['scripts/check-content.mjs', '--strict'], { encoding: 'utf8' });
    expect(strictCheck.status, strictCheck.stdout + strictCheck.stderr).toBe(0);
    expect(strictCheck.stdout).toContain('0 条告警，0 个错误');

    for (const val of ['main 1234567 / DE185872', 'main abcdefa / DE185872', 'MAIN 1234567 / DE185872']) {
      for (const field of ['title', 'author'] as const) {
        const b = rawBuild('hybrid-fish-18');
        b.sources[0]![field] = val;
        expect(validateSourcePresentation(buildFile(b.id), b).valid).toBe(false);
      }
      for (const field of ['section', 'ref'] as const) {
        const b = rawBuild('hybrid-fish-18');
        b.sources[0]![field] = val;
        expect([validateSourcePresentation(buildFile(b.id), b).valid, Object.hasOwn(publicBuildPresentation(b).sources[0]!, field)]).toEqual([true, false]);
      }
    }

    for (const mutate of [
      (b: ReturnType<typeof rawBuild>) => { b.sources[0]!.section = 'src/content/build-orders/wrong-build.yaml'; },
      (b: ReturnType<typeof rawBuild>) => { b.sources[0]!.ref = 'another/repository@f09ed56'; },
      (b: ReturnType<typeof rawBuild>) => { b.sources[0]!.url += '?pin=f09ed56'; },
      (b: ReturnType<typeof rawBuild>) => { b.license = b.license.replace('提交 f09ed56', '提交 1234567'); },
      (b: ReturnType<typeof rawBuild>) => { b.sources[0]!.url = 'file:///cache/private.json'; },
    ]) {
      const b = rawBuild();
      mutate(b);
      expect([publicBuildLicense(b.license, b.sources), validateSourcePresentation(buildFile(b.id), b).valid]).toEqual([b.license, false]);
    }

    const root = mkdtempSync(join(tmpdir(), 'source-presentation-'));
    mkdirSync(join(root, 'data/game/build-orders'), { recursive: true });
    writeFileSync(join(root, buildFile('scouts-18')), JSON.stringify(rawBuild()));
    const run = () => spawnSync(process.execPath, [resolve('scripts/check-source-presentation.mjs'), '--root', root], { encoding: 'utf8' });
    try {
      expect(run().status).toBe(0);
      const bad = rawBuild('hybrid-fish-18');
      bad.sources[0]!.title = 'main 1234567 / DE185872';
      writeFileSync(join(root, buildFile('new-source')), JSON.stringify(bad));
      expect(checkSourcePresentation(root).problems.some((i) => i.file === buildFile('new-source') && i.path === '/public/sources/0/title')).toBe(true);
      expect(run().status).toBe(1);
      writeFileSync(join(root, buildFile('new-source')), '{broken');
      expect(checkSourcePresentation(root).problems.some((i) => i.code === 'syntax')).toBe(true);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('有界 CI 计划：来源投影覆盖、空 baseline 精确匹配、引用 Schema 边界与全量兜底', () => {
    expect(smokeFeatures(['all', 'builds'])).toEqual(['builds', 'simulator', 'units']);
    const plan = planChanges([change('src/domain/sourcePresentation.mjs')]);
    expect(plan).toMatchObject({ scope: 'targeted', features: ['builds'], data: false, full: false });
    expect(plan.unit).toContain('tests/unit/contentSchemasAndBoundary.test.ts');
    expect(plan.unit).toContain('tests/unit/buildOrders.test.ts');
    expect(plan.e2e).toContain('tests/e2e/sourcePresentation442.spec.ts');

    const emptyBaseline = 'export const LEGACY_SOURCE_BASELINE = Object.freeze([]);';
    const existingBaseline = 'export const LEGACY_SOURCE_BASELINE = Object.freeze([{ file: "old-source" }]);';
    expect(removesSourceBaseline(existingBaseline, emptyBaseline + '\n')).toBe(true);
    expect(planChanges([change('scripts/content-baseline.mjs', existingBaseline, emptyBaseline)])).toMatchObject({ scope: 'targeted', data: false });
    for (const after of [existingBaseline, emptyBaseline + '\nglobalThis.x=1;', 'export const LEGACY_SOURCE_BASELINE = Object.freeze([ ]);']) {
      expect(planChanges([change('scripts/content-baseline.mjs', existingBaseline, after)])).toMatchObject({ scope: 'full', data: false });
    }

    const buildPath = 'data/schemas/data-build-order.json';
    const before = readFileSync(buildPath, 'utf8');
    const source = JSON.parse(before);
    source.properties.sources.description = 'Public citation structure';
    expect([sourceSchemaOnly(buildPath, before, JSON.stringify(source)), sourceSchemaOnly(buildPath, before, '{invalid')]).toEqual([true, false]);
    expect(planChanges([change(buildPath, before, JSON.stringify(source))])).toMatchObject({ scope: 'targeted', full: false, data: false });
    const badReq = JSON.parse(before);
    badReq.required = [];
    expect(planChanges([change(buildPath, before, JSON.stringify(badReq))])).toMatchObject({ scope: 'full', full: true, data: true });

    for (const path of ['scripts/content-schema.mjs', 'src/content/schema/policy.mjs', 'src/domain/buildSim.ts']) {
      expect(planChanges([change(path)])).toMatchObject({ scope: 'full', full: true, data: false });
    }
    expect(planChanges([change('data/game/build-orders/scouts-18.json')])).toMatchObject({ scope: 'full', data: true });
  });
});
