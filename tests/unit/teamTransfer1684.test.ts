import { expect, it } from 'vitest';
import { decodeTeamBonuses } from '../../src/domain/teamBonuses';
import { decodeTeamFit } from '../../src/domain/teamFitQuery';
import { rosterFromTeamFit, teamFitHrefFromRoster, teamBonusesHrefFromRoster } from '../../src/domain/teamTransfer';
const roster = ['Britons', 'Franks', 'Britons'];
it('uses candidate first, retains duplicate teammates, and never exports a placeholder', () => {
  expect(rosterFromTeamFit({ candidate: '', mates: roster })).toEqual(roster);
  expect(decodeTeamFit(teamFitHrefFromRoster(roster).split('?')[1]!).config).toEqual({ candidate: 'Britons', mates: ['Franks', 'Britons'] });
  expect(decodeTeamBonuses(teamBonusesHrefFromRoster(roster, 3).split('?')[1]!).config).toEqual({
    players: roster,
    age: 3,
    target: 'all',
    unit: null,
    researched: [],
  });
  expect(teamFitHrefFromRoster([])).toBe('/team-fit');
  expect(teamBonusesHrefFromRoster([])).toBe('/team-bonuses');
});
