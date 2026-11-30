import { expect, it } from 'vitest';
import {
  isTeamPlanEntryConsumed,
  markTeamPlanEntryConsumed,
  readTeamPlanEntry,
  readTeamPlanNotice,
  stripNoticeKeepEntry,
} from '../../src/shared/utils/teamPlanEntryState';
const pending = { v: 1, kind: 'pending', source: 'team-fit', roster: ['Franks', 'Franks'], entryInstanceId: 'stable' };
const imported = { v: 1, kind: 'imported', removedPlayers: [{ id: 'p3', civ: '' }], affectedTasks: [{ age: 3, kind: 'screen' }] };
it.each(['create', 'same', 'pending', 'return'])('validates %s and retains only pending on edit', (kind) => {
  const state = { teamPlanEntry: { ...pending, kind }, teamPlanNotice: imported, other: 'keep' };
  expect(readTeamPlanEntry(state)).toEqual(state.teamPlanEntry);
  expect(stripNoticeKeepEntry(state)).toEqual(kind === 'pending' ? { other: 'keep', teamPlanEntry: state.teamPlanEntry } : { other: 'keep' });
});
it.each([
  { v: 2 },
  { kind: 'unknown' },
  { source: null },
  { source: 'bad' },
  { roster: ['Unknown', 'Franks'] },
  { roster: ['', 'Franks'] },
  { roster: ['Franks'] },
  { roster: Array(5).fill('Britons') },
  { entryInstanceId: '' },
  { entryInstanceId: 'x'.repeat(65) },
  { extra: 1 },
])('rejects invalid pending %j', (patch) => {
  expect(readTeamPlanEntry({ teamPlanEntry: { ...pending, ...patch } })).toBeNull();
});
it('permits empty same/return and empty removed civ but rejects malformed imported facts', () => {
  for (const kind of ['same', 'return']) expect(readTeamPlanEntry({ teamPlanEntry: { ...pending, kind, roster: [], source: null } })).not.toBeNull();
  expect(readTeamPlanNotice({ teamPlanNotice: imported })).toEqual(imported);
  for (const patch of [
    { v: 0 },
    { removedPlayers: [{ id: 'p5', civ: '' }] },
    { removedPlayers: [{ id: 'p1', civ: 'Missing' }] },
    { affectedTasks: [{ age: 1, kind: 'screen' }] },
    { affectedTasks: [{ age: 2, kind: 'wrong' }] },
    { extra: 0 },
    { affectedTasks: Array(13).fill({ age: 2, kind: 'screen' }) },
  ])
    expect(readTeamPlanNotice({ teamPlanNotice: { ...imported, ...patch } })).toBeNull();
});
it('bounds best-effort consumed entry keys FIFO, independent of roster or search', () => {
  for (let i = 0; i <= 50; i++) markTeamPlanEntryConsumed(`key${i}`);
  expect(isTeamPlanEntryConsumed('key0')).toBe(false);
  expect(isTeamPlanEntryConsumed('key1')).toBe(true);
  expect(isTeamPlanEntryConsumed('key50')).toBe(true);
});
