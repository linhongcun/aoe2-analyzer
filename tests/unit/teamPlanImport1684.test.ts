import { expect, it } from 'vitest';
import { defaultTeamPlan, emptyPlayerPhase, exampleTeamPlan, teamPlanShape } from '../../src/domain/teamPlan';
import { applyTeamPlanRosterImport, previewTeamPlanRosterImport } from '../../src/domain/teamPlanImport';
it('preserves agreements, identities and claims; only changed players lose their own phase records', () => {
  const plan = exampleTeamPlan(),
    before = structuredClone(plan);
  const roster = plan.players.map((p) => p.civ);
  roster[3] = roster[0]!;
  const merged = applyTeamPlanRosterImport(plan, roster)!;
  expect(plan).toEqual(before);
  expect(teamPlanShape(merged)).toBe(true);
  expect(merged).toMatchObject({ title: plan.title, map: plan.map, activeAge: plan.activeAge, example: null });
  expect(merged.players[3]).toEqual({ ...plan.players[3], civ: roster[3] });
  for (const [i, phase] of merged.phases.entries())
    expect(phase).toEqual({ ...plan.phases[i], players: [...plan.phases[i]!.players.slice(0, 3), emptyPlayerPhase(plan.players[3]!.id)] });
});
it('removes trailing players and just their ownership, not a shared task or note', () => {
  const plan = exampleTeamPlan();
  plan.phases[1]!.tasks = [{ kind: 'screen', owners: ['p2', 'p3'], intentionalGap: false, gapReason: '', note: '守木线' }];
  const preview = previewTeamPlanRosterImport(
    plan,
    plan.players.slice(0, 2).map((p) => p.civ),
  );
  expect(preview.removedPlayers.map((p) => p.id)).toEqual(['p3', 'p4']);
  expect(preview.merged!.phases[1]!.tasks).toEqual([{ ...plan.phases[1]!.tasks[0], owners: ['p2'] }]);
  expect(preview.affectedTasks).toContainEqual({ age: 3, kind: 'screen', removedOwners: ['p3'], note: '守木线' });
});
it('adds independent repeated slots, but never transfers a dangling claim to a new player', () => {
  const plan = defaultTeamPlan(),
    roster = ['Franks', 'Britons', 'Britons'];
  const added = applyTeamPlanRosterImport(plan, roster)!;
  expect(added.players.map((p) => p.id)).toEqual(['p1', 'p2', 'p3']);
  expect(added.phases[0]!.players[2]).toEqual(emptyPlayerPhase('p3'));
  plan.phases[1]!.tasks.push({ kind: 'screen', owners: ['p3'], intentionalGap: false, gapReason: '', note: '' });
  expect(previewTeamPlanRosterImport(plan, roster)).toMatchObject({ merged: null, blocked: [{ age: 3, kind: 'screen', owner: 'p3' }] });
  expect(applyTeamPlanRosterImport(plan, ['Franks', 'Missing'])).toBeNull();
});
