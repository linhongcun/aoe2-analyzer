import assert from 'node:assert/strict';
import postcss from 'postcss';

/**
 * Default CI narrow smoke cases. One Chromium shard, not the full route/width/axe matrix.
 * Route cases must stay loadable with an empty console; query and calculation stay in the
 * same file so broken search or the Franks Paladin total fails the shard.
 */
export const GATE_NARROW_SMOKE = [
  { file: 'tests/e2e/smoke.spec.ts', title: 'route (home) renders without console errors', kind: 'route' },
  { file: 'tests/e2e/smoke.spec.ts', title: 'route #civs renders without console errors', kind: 'route' },
  { file: 'tests/e2e/smoke.spec.ts', title: 'route #/civ/Franks renders without console errors', kind: 'route' },
  { file: 'tests/e2e/smoke.spec.ts', title: 'route #unit/569 renders without console errors', kind: 'route' },
  { file: 'tests/e2e/smoke.spec.ts', title: 'Ctrl+K command palette searches across civs/units/techs', kind: 'query' },
  { file: 'tests/e2e/smoke.spec.ts', title: 'Franks Paladin full tech = 192 HP', kind: 'calculation' },
];

export const BUILD_IDENTITY_TITLE = 'fresh build identity matches the actual checked-out commit and package version';

export function narrowSmokeTitles() {
  return GATE_NARROW_SMOKE.map((entry) => entry.title);
}

/** Keep exactly the default smoke. A missing title fails planning; extra matrix cases are dropped. */
export function selectNarrowSmokeCases(cases) {
  assert.ok(Array.isArray(cases), 'Missing browser collection');
  const selected = [];
  for (const spec of GATE_NARROW_SMOKE) {
    const matches = cases.filter((entry) => entry?.file === spec.file && entry.titlePath?.at(-1) === spec.title);
    assert.equal(matches.length, 1, `Narrow smoke missing or duplicated: ${spec.title}`);
    selected.push(matches[0]);
  }
  return selected;
}

/** Gate builds prove footer identity only. The 23-route matrix stays on the manual full plan. */
export function selectBuildSmokeCases(cases, mode) {
  assert.ok(Array.isArray(cases), 'Missing build smoke collection');
  const identity = cases.filter((entry) => entry?.file === 'tests/e2e/ciBuild659.spec.ts' && entry.titlePath?.at(-1) === BUILD_IDENTITY_TITLE);
  assert.equal(identity.length, 1, 'Mandatory build identity smoke missing');
  if (mode === 'gate') return identity;
  const routes = cases.filter((entry) => entry?.file === 'tests/e2e/smoke.spec.ts' && String(entry.titlePath?.at(-1) ?? '').startsWith('route '));
  assert.equal(routes.length, 23, 'Mandatory build smoke must retain 23 cold routes and exact build identity');
  return [...routes, ...identity];
}

/** A local Duel stylesheet cannot escape its page root or introduce global at-rules. */
export function duelCssOnly(before, after) {
  const sources = [before, after].filter((source) => source !== null);
  if (!sources.length) return false;
  try {
    return sources.every((source) => {
      if (typeof source !== 'string') return false;
      const root = postcss.parse(source);
      let scoped = true,
        rules = 0;
      root.walkAtRules((rule) => {
        if (!['media', 'supports'].includes(rule.name)) scoped = false;
      });
      root.walkRules((rule) => {
        rules++;
        if (rule.selectors.some((selector) => !/^#duel(?=$|\s|[.:#>\[])/.test(selector) || /[+~]/.test(selector))) scoped = false;
      });
      root.walkDecls((declaration) => {
        if (declaration.parent.type !== 'rule') scoped = false;
      });
      return scoped && rules > 0;
    });
  } catch {
    return false;
  }
}
