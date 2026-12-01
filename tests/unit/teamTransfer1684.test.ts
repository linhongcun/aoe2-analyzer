import { expect, it } from 'vitest';
import { decodeTeamBonuses } from '../../src/domain/teamBonuses';
import { decodeTeamFit } from '../../src/domain/teamFitQuery';
import { defaultTeamPlan, encodeTeamPlan } from '../../src/domain/teamPlan';
import { rosterFromTeamFit, teamFitHrefFromRoster, teamBonusesHrefFromRoster, teamPlanEntryForRoster, teamPlanForRoster } from '../../src/domain/teamTransfer';
import { readTeamPlanEntry } from '../../src/shared/utils/teamPlanEntryState';
import { markTeamPlanReset, readTeamPlanDraft, saveTeamPlanDraft } from '../../src/shared/utils/teamPlanDrafts';
import { resolveTeamRoute } from '../../src/shared/utils/teamViewRoute';
const roster = ['Britons', 'Franks', 'Britons'];
it('uses candidate first, retains duplicate teammates, and never exports a placeholder', () => {
  expect(rosterFromTeamFit({ candidate: '', mates: roster })).toEqual(roster);
  expect(decodeTeamFit(teamFitHrefFromRoster(roster).split('?')[1]!).config).toEqual({ candidate: 'Britons', mates: ['Franks', 'Britons'] });
  const bonusRoute = teamBonusesHrefFromRoster(roster, 3);
  const resolvedBonusRoute = resolveTeamRoute('/team-fit', bonusRoute.slice(bonusRoute.indexOf('?')));
  expect(resolvedBonusRoute.kind).toBe('view');
  expect(decodeTeamBonuses(resolvedBonusRoute.kind === 'view' ? resolvedBonusRoute.domainSearch : '').config).toEqual({
    players: roster,
    age: 3,
    target: 'all',
    unit: null,
    researched: [],
  });
  expect(teamFitHrefFromRoster([])).toBe('/team-fit');
  expect(teamBonusesHrefFromRoster([])).toBe('/team-fit?view=bonuses');
});
it('returns/create/matches/prompts on ordered roster with the original draft URL intact', () => {
  const draft = encodeTeamPlan({ ...teamPlanForRoster(roster)!, title: 'custom' });
  const entry = (r: string[], d: string | null) => teamPlanEntryForRoster(r, 'team-fit', d, 'stable');
  expect(entry([], null)).toEqual({ to: '/team-fit?view=plan' });
  for (const [r, kind] of [
    [[], 'return'],
    [['Franks'], 'return'],
    [roster, 'same'],
    [['Franks', 'Britons', 'Britons'], 'pending'],
  ] as const) {
    const dest = entry([...r], draft);
    expect(dest.to).toBe('/team-fit?view=plan&' + draft);
    expect(readTeamPlanEntry(dest.state)?.kind).toBe(kind);
  }
  expect(readTeamPlanEntry(entry(roster, 'broken').state)?.kind).toBe('create');
});
it('only an explicit reset can clear the substantive draft, and invalid decode does not consume reset', () => {
  const blank = defaultTeamPlan(),
    custom = { ...blank, title: '保留' };
  saveTeamPlanDraft(custom);
  saveTeamPlanDraft(blank);
  expect(readTeamPlanDraft()?.search).toBe(encodeTeamPlan(custom));
  markTeamPlanReset();
  saveTeamPlanDraft(null);
  expect(readTeamPlanDraft()).not.toBeNull();
  saveTeamPlanDraft(blank);
  expect(readTeamPlanDraft()).toBeNull();
  saveTeamPlanDraft(custom);
  saveTeamPlanDraft(blank);
  expect(readTeamPlanDraft()).not.toBeNull();
});
