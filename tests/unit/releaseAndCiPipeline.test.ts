/**
 * Consolidated CI narrow smoke, CI command registry, PR docs-only & title checks,
 * changelog/release-notes logic & release automation tests.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
// @ts-expect-error 纯 JS 脚本
import { changelogOrderErrors, insertVersionSection, unreleasedBody } from '../../scripts/changelog.mjs';
// @ts-expect-error 纯 JS 脚本
import { isDocsOnlyDiff } from '../../scripts/check-pr-docs-only.mjs';
// @ts-expect-error 纯 JS 脚本
import { isValidTitle } from '../../scripts/check-pr-title.mjs';
// @ts-expect-error 纯 JS 脚本
import { CHECK_GROUPS, SMOKE_CHECKS } from '../../scripts/ci-commands.mjs';
import {
  BUILD_IDENTITY_TITLE,
  GATE_NARROW_SMOKE,
  narrowSmokeTitles,
  selectBuildSmokeCases,
  selectNarrowSmokeCases,
  // @ts-expect-error 纯 JS 脚本
} from '../../scripts/ci-scope.mjs';
// @ts-expect-error 纯 JS 脚本
import { bumpVersion, formatShanghaiDate, highestBump, validateFragment } from '../../scripts/release-notes.mjs';
// @ts-expect-error 纯 JS 脚本
import { decidePrepareAction } from '../../scripts/release-workflow.mjs';
// @ts-expect-error 纯 JS 脚本
import { decideTagAction } from '../../scripts/release.mjs';

const SHA_A = 'a'.repeat(40);
const SHA_B = 'b'.repeat(40);

describe('CI narrow smoke, command groups, PR docs-only & title validation', () => {
  it('validates PR title, docs-only diff, narrow smoke selection & CI check groups', () => {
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

    // Active narrow smoke selection & command groups
    expect(narrowSmokeTitles()).toHaveLength(GATE_NARROW_SMOKE.length);
    const mockCases = [
      ...GATE_NARROW_SMOKE.map((spec: { file: string; title: string }, idx: number) => ({ id: `c${idx}`, file: spec.file, titlePath: [spec.title] })),
      { id: 'extra', file: 'tests/e2e/smoke.spec.ts', titlePath: ['extra non-gate test'] },
    ];
    expect(selectNarrowSmokeCases(mockCases).map((c: { id: string }) => c.id)).toEqual(
      GATE_NARROW_SMOKE.map((_: unknown, idx: number) => `c${idx}`),
    );
    const identityCase = { id: 'id', file: 'tests/e2e/ciBuild659.spec.ts', titlePath: [BUILD_IDENTITY_TITLE] };
    expect(selectBuildSmokeCases([identityCase], 'gate')).toEqual([identityCase]);
    expect(Object.keys(CHECK_GROUPS).sort()).toEqual(['data', 'main', 'smoke', 'static']);
    expect(SMOKE_CHECKS[0]![2].join(' ')).toContain(BUILD_IDENTITY_TITLE);
  });
});

describe('Changelog, pure release-notes validation & tag/release automation', () => {
  it('validates changelog ordering, in-memory release-note fragments & release workflow decisions', () => {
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

    // Tag & release-workflow automation helpers
    expect(decideTagAction({ version: '0.183.2', localCommit: null, remoteCommit: null, mainHead: SHA_A }).action).toBe('create');
    expect(decideTagAction({ version: '0.183.2', localCommit: SHA_A, remoteCommit: SHA_A, mainHead: SHA_A }).action).toBe('skip');
    expect(
      decidePrepareAction({ eventName: 'push', ref: 'refs/heads/main', headSha: SHA_A, remoteSha: SHA_B, pendingCount: 1 }).action,
    ).toBe('superseded');
    expect(
      decidePrepareAction({ eventName: 'push', ref: 'refs/heads/main', headSha: SHA_A, remoteSha: SHA_A, pendingCount: 0 }).action,
    ).toBe('direct');
  });
});
