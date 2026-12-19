import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkSourcePresentation, validateSourcePresentation } from '../../scripts/check-source-presentation.mjs';
import { createSchemaCompiler, SCHEMA_ID_BASE } from '../../scripts/content-schema.mjs';
import { buildOrders } from '../../src/data/buildOrders';
import type { Source } from '../../src/domain/buildOrder';
import { publicBuildLicense, publicBuildPresentation, publicBuildSources } from '../../src/domain/sourcePresentation.mjs';

const rawBuild = (id = 'scouts-18') => structuredClone(buildOrders.find((b) => b.id === id)!);
const buildFile = (id: string) => `data/game/build-orders/${id}.json`;

describe('公开开局来源投影与防泄露校验', () => {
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
});
