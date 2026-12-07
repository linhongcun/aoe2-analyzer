/**
 * Consolidated CI scope planning, PR docs-only & title checks, changelog/release-notes logic,
 * artifact manifest verification, historical UI routing & release automation tests
 * (#134 / #274 / #450 / #456 / #463 / #513 / #514 / #558 / #584 / #636 / #659 / #1430 / #1528).
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-expect-error 纯 JS 脚本
import { changelogOrderErrors, insertVersionSection, unreleasedBody } from '../../scripts/changelog.mjs';
// @ts-expect-error 纯 JS 脚本
import { isDocsOnlyDiff } from '../../scripts/check-pr-docs-only.mjs';
// @ts-expect-error 纯 JS 脚本
import { isValidTitle } from '../../scripts/check-pr-title.mjs';
// @ts-expect-error 纯 JS 脚本
import { resolveTestFiles, testCommand, validatePlan } from '../../scripts/ci-run.mjs';
import {
  allowFullBrowser,
  applyBrowserPolicy,
  civCssOnly,
  classifyChanges,
  GATE_CORE_SMOKE_E2E,
  planChanges,
  PR_CORE_SMOKE_E2E,
  prCappedExcludes,
  PROFILES,
  releaseScope,
  unitLaunchesChromium,
  versionOnly,
  // @ts-expect-error 纯 JS 脚本
} from '../../scripts/ci-scope.mjs';
// @ts-expect-error 纯 JS 脚本
import { needsHistoricalServer } from '../../scripts/historical-ui.mjs';
// @ts-expect-error 纯 JS 脚本
import { releaseReference, validateSmokeBaselineRelease } from '../../scripts/prepare-release.mjs';
// @ts-expect-error 纯 JS 脚本
import { bumpVersion, formatShanghaiDate, highestBump, validateFragment } from '../../scripts/release-notes.mjs';
// @ts-expect-error 纯 JS 脚本
import { decideTagAction } from '../../scripts/release.mjs';
// @ts-expect-error 纯 JS 脚本
import { createArtifactManifest, verifyArtifactManifest } from '../../scripts/site-artifact.mjs';

const SHA_A = 'a'.repeat(40);
const SHA_B = 'b'.repeat(40);
const TREE = 'c'.repeat(40);
const REPO = 'linhongcun/aoe2-analyzer';

describe('CI scope planner, browser policy, PR docs-only & title validation (#513 / #514 / #636 / #659 / #1430)', () => {
  it('plans minimal/targeted/full scopes accurately across feature, shell, docs-only & release files', () => {
    expect([
      isValidTitle('chore(#1980): 精简单测套件'),
      isValidTitle('feat(maps): 支持多规模空间测距'),
      isValidTitle('bad title without prefix'),
    ]).toEqual([true, true, false]);

    const rawDiff = (path: string) => `:100644 100644 ${SHA_A} ${SHA_B} M\0${path}\0`;
    expect([
      isDocsOnlyDiff(rawDiff('docs/TESTING.md')),
      isDocsOnlyDiff(rawDiff('docs/TESTING.md') + rawDiff('src/app/routes.tsx')),
    ]).toEqual([true, false]);

    // Regional / unique building / insights / shell / CSS-only scope classification
    const civsPlan = planChanges([{ path: 'src/features/civs/components/CivDetail.tsx' }]);
    expect(civsPlan.features).toContain('civs');
    expect(civsPlan.unit).toEqual(expect.arrayContaining(PROFILES.civs.unit));

    const shellPlan = planChanges([{ path: 'src/app/Layout.tsx' }]);
    expect(shellPlan.scope).toBe('full');

    const docsPlan = planChanges([{ path: 'docs/ARCHITECTURE.md' }]);
    expect(docsPlan.scope).toBe('maintenance');

    const insightsPlan = planChanges([{ path: 'src/domain/insights.ts' }]);
    expect(insightsPlan.features).toEqual(expect.arrayContaining(['units', 'civs']));

    // PR browser capping & blacklist
    expect(PR_CORE_SMOKE_E2E).toEqual(GATE_CORE_SMOKE_E2E);
    expect(prCappedExcludes('tests/e2e/mobile361-359-366.spec.ts')).toBe(true);
    expect(prCappedExcludes('tests/e2e/smoke.spec.ts')).toBe(false);
    const prPolicy = applyBrowserPolicy(civsPlan, { GITHUB_EVENT_NAME: 'pull_request' });
    expect(prPolicy.e2e).toEqual(expect.arrayContaining(GATE_CORE_SMOKE_E2E));
    expect(applyBrowserPolicy(shellPlan, { GITHUB_EVENT_NAME: 'pull_request' }).browser).toBe('full');
    expect(allowFullBrowser({ GITHUB_EVENT_NAME: 'pull_request' })).toBe(true);
    expect(() => validatePlan(prPolicy)).not.toThrow();

    // ci-run command building & Chromium detection
    expect(testCommand({ ...prPolicy, unit: ['tests/unit/feedback.test.ts'] }, 'unit')).toEqual({
      command: 'npx',
      args: ['vitest', 'run', 'tests/unit/feedback.test.ts'],
    });
    expect(testCommand({ ...prPolicy, unit: [] }, 'unit')).toBeNull();
    expect(resolveTestFiles(['tests/unit/release*.test.ts'], 'unit').length).toBeGreaterThan(0);
    expect([unitLaunchesChromium(prPolicy), unitLaunchesChromium({ unit: ['tests/unit/releaseSmoke.test.ts'] })]).toEqual([false, true]);
    expect(needsHistoricalServer(['tests/e2e/smoke.spec.ts'])).toBe(false);
    expect(needsHistoricalServer(['tests/e2e/duelPreset372.spec.ts'])).toBe(true);

    // versionOnly & civCssOnly
    expect(versionOnly('package.json', '{"version":"0.1.0"}', '{"version":"0.1.1"}')).toBe(true);
    expect(versionOnly('package.json', '{"version":"0.1.0","name":"a"}', '{"version":"0.1.1","name":"b"}')).toBe(false);
    expect(civCssOnly('.cdl { color: red; }', '.cdl { color: blue; }')).toBe(true);
    expect(classifyChanges([{ path: 'docs/TESTING.md' }])).toBe('maintenance');
  });
});

describe('Changelog, pure release-notes validation, tag/release automation & artifact manifest (#134 / #274 / #558 / #1528)', () => {
  it('validates changelog ordering, in-memory release-note fragments, release decisions & artifact integrity', () => {
    const realChangelog = readFileSync('CHANGELOG.md', 'utf8');
    expect(changelogOrderErrors(realChangelog)).toEqual([]);
    const sampleMd = '# Changelog\n\n## 版本号规则\n\n- 语义化版本\n\n## [Unreleased]\n\n- 待发布项\n\n## [0.2.0] - 2026-11-02\n\n- B\n\n## [0.1.0] - 2026-11-01\n\n- A\n';
    expect(changelogOrderErrors(sampleMd)).toEqual([]);
    expect(unreleasedBody(sampleMd)).toContain('待发布项');
    const inserted = insertVersionSection(sampleMd, '0.3.0', '2026-11-03', '- C');
    expect(changelogOrderErrors(inserted)).toEqual([]);
    expect(inserted).toContain('## [0.3.0] - 2026-11-03');

    // Pure release-notes helpers (zero filesystem reads of release-notes/*.json)
    expect([bumpVersion('0.183.1', 'patch'), bumpVersion('0.183.1', 'minor'), bumpVersion('0.183.1', 'major')]).toEqual([
      '0.183.2', '0.184.0', '1.0.0',
    ]);
    expect(highestBump([{ bump: 'patch' }, { bump: 'minor' }])).toBe('minor');
    expect(formatShanghaiDate(new Date('2026-12-07T01:00:00Z'))).toBe('2026-12-07');
    expect(
      validateFragment('1980.json', {
        issue: 1980,
        bump: 'patch',
        summary: '精简并归并测试套件（#1980）',
      }).errors,
    ).toEqual([]);
    expect(validateFragment('bad_name.json', { issue: 0, bump: 'invalid', summary: '' }).errors.length).toBeGreaterThan(0);

    // Tag & release automation helpers
    expect(decideTagAction({ version: '0.183.2', localCommit: null, remoteCommit: null, mainHead: SHA_A }).action).toBe('create');
    expect(decideTagAction({ version: '0.183.2', localCommit: SHA_A, remoteCommit: SHA_A, mainHead: SHA_A }).action).toBe('skip');
    expect(releaseReference(SHA_A, SHA_A)).toBe(SHA_A);
    expect(
      validateSmokeBaselineRelease(
        {
          id: 123,
          tag_name: 'v0.183.1',
          target_commitish: SHA_A,
          draft: false,
          prerelease: false,
          published_at: '2026-12-06T00:00:00Z',
          url: `https://api.github.com/repos/${REPO}/releases/123`,
          html_url: `https://github.com/${REPO}/releases/tag/v0.183.1`,
        },
        REPO,
      ),
    ).toBeDefined();

    // Site artifact manifest roundtrip & tamper detection in temp dir
    const dir = mkdtempSync(join(tmpdir(), 'aoe2-art-'));
    try {
      writeFileSync(join(dir, 'index.html'), '<!doctype html><title>ok</title>');
      const plan = { scope: 'docs', features: [], unit: [], e2e: GATE_CORE_SMOKE_E2E, data: false, full: false };
      const manifest = createArtifactManifest({ directory: dir, commit: SHA_A, tree: TREE, version: 'v0.183.1', repository: REPO, runId: 42, plan });
      expect(verifyArtifactManifest({ directory: dir, commit: SHA_A, tree: TREE, version: 'v0.183.1', repository: REPO, runId: 42 })).toEqual(manifest);
      expect(releaseScope({ head: SHA_A, base: SHA_B, scope: 'maintenance' }, SHA_A, () => 'maintenance')).toBe('maintenance');
      expect(() => verifyArtifactManifest({ directory: dir, commit: SHA_B, tree: TREE, version: 'v0.183.1', repository: REPO, runId: 42 })).toThrow();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
