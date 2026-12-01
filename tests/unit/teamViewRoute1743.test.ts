import { expect, it } from 'vitest';
import { readTeamViewSearch, rememberTeamViewSearch } from '../../src/shared/utils/teamViewState';
import { resolveTeamRoute, stripTeamViewSearch, teamViewHref } from '../../src/shared/utils/teamViewRoute';

it('routes canonical team subviews and strips only the route parameter', () => {
  expect(resolveTeamRoute('/team-fit', '?view=bonuses&tv=1&players=Franks%2CBritons')).toEqual({
    kind: 'view',
    view: 'bonuses',
    domainSearch: '?tv=1&players=Franks%2CBritons',
    legacy: false,
  });
  expect(resolveTeamRoute('/team-fit', '')).toMatchObject({ kind: 'view', view: 'fit', domainSearch: '', legacy: false });
  expect(resolveTeamRoute('/team-fit', '?view=fit&v=1&mates=&candidate=Franks')).toMatchObject({
    kind: 'view',
    view: 'fit',
    domainSearch: '?v=1&mates=&candidate=Franks',
  });
  expect(stripTeamViewSearch('?view=plan&version=1&plan=abc')).toBe('?version=1&plan=abc');
  expect(teamViewHref('plan', '?version=1&plan=abc')).toBe('/team-fit?view=plan&version=1&plan=abc');
  expect(teamViewHref('fit', 'v=1&candidate=Franks')).toBe('/team-fit?v=1&candidate=Franks');
});

it.each([
  ['/team-bonuses', 'bonuses', '?view=bonuses&tv=1&players=Franks'],
  ['/team-plan/', 'plan', '?version=1&plan=abc'],
] as const)('keeps legacy route %s compatible and preserves its domain query', (path, view, search) => {
  const result = resolveTeamRoute(path, search);
  expect(result).toEqual({ kind: 'view', view, domainSearch: search.includes('view=') ? '?tv=1&players=Franks' : search, legacy: true });
  if (result.kind === 'view') expect(teamViewHref(result.view, result.domainSearch)).toContain('/team-fit?view=' + view);
});

it.each([
  ['/team-fit', '?view=', '/team-fit'],
  ['/team-fit', '?view=other&version=1', '/team-fit?version=1'],
  ['/team-fit', '?view=plan&view=plan&version=1', '/team-fit?version=1'],
  ['/team-plan', '?view=bonuses&version=1', '/team-fit?view=plan&version=1'],
  ['/team-bonuses', '?view=plan&tv=1', '/team-fit?view=bonuses&tv=1'],
] as const)('rejects invalid or conflicting route parameters for %s', (path, search, clearHref) => {
  const result = resolveTeamRoute(path, search);
  expect(result).toMatchObject({ kind: 'error', clearHref: expect.any(String) });
  if (result.kind === 'error') expect(result.clearHref).toBe(clearHref);
});

it('stores valid view queries independently, including an empty fit query', () => {
  rememberTeamViewSearch('fit', '');
  rememberTeamViewSearch('bonuses', 'tv=1&age=4');
  rememberTeamViewSearch('plan', 'version=1&plan=abc');
  expect(readTeamViewSearch('fit')).toBe('');
  expect(readTeamViewSearch('bonuses')).toBe('tv=1&age=4');
  expect(readTeamViewSearch('plan')).toBe('version=1&plan=abc');
});
