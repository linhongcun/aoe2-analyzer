import { civs } from '../../data';
import type { TeamPlanEntryState } from '../../domain/teamTransfer';
import { taskKindIsValid } from '../../domain/teamPlanImport';
import type { PlanAge, PlayerId, TaskKind } from '../../domain/teamPlan';
import { sessionSlot } from './sessionSlot';

export type TeamPlanNoticeState =
  | { v: 1; kind: 'kept' }
  | { v: 1; kind: 'imported'; removedPlayers: { id: PlayerId; civ: string }[]; affectedTasks: { age: PlanAge; kind: TaskKind }[] }
  | { v: 1; kind: 'reverted' }
  | { v: 1; kind: 'same-resolved' };

const record = (value: unknown): value is Record<string, unknown> => value != null && typeof value === 'object' && !Array.isArray(value);
const knownCivs = new Set(civs.map((civ) => civ.en));
const exactKeys = (value: Record<string, unknown>, keys: string[]) =>
  Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key));
const validId = (value: unknown): value is string => typeof value === 'string' && value.length > 0 && value.length <= 64;
const validRoster = (value: unknown, min: number, max: number): value is string[] =>
  Array.isArray(value) && value.length >= min && value.length <= max && value.every((civ) => typeof civ === 'string' && knownCivs.has(civ));
const validSource = (value: unknown, nullable: boolean) => value === 'team-fit' || value === 'team-bonuses' || (nullable && value === null);

export function readTeamPlanEntry(state: unknown): TeamPlanEntryState | null {
  if (!record(state) || !record(state.teamPlanEntry)) return null;
  const value = state.teamPlanEntry;
  if (value.v !== 1 || !validId(value.entryInstanceId)) return null;
  if (value.kind === 'pending') {
    if (!exactKeys(value, ['v', 'kind', 'source', 'roster', 'entryInstanceId'])) return null;
    if (!validSource(value.source, false) || !validRoster(value.roster, 2, 4)) return null;
  } else if (value.kind === 'create' || value.kind === 'same' || value.kind === 'return') {
    if (!exactKeys(value, ['v', 'kind', 'source', 'roster', 'entryInstanceId'])) return null;
    if (!validSource(value.source, true) || !validRoster(value.roster, 0, 4)) return null;
    if (value.kind === 'create' && value.roster.length < 2) return null;
    if (value.kind === 'create' && value.source === null) return null;
  } else return null;
  return value as TeamPlanEntryState;
}

const validPlayerId = (value: unknown): value is PlayerId => typeof value === 'string' && /^p[1-4]$/.test(value);
const validAge = (value: unknown): value is PlanAge => value === 2 || value === 3 || value === 4;

export function readTeamPlanNotice(state: unknown): TeamPlanNoticeState | null {
  if (!record(state) || !record(state.teamPlanNotice)) return null;
  const value = state.teamPlanNotice;
  if (value.v !== 1) return null;
  if (value.kind === 'kept' || value.kind === 'reverted' || value.kind === 'same-resolved')
    return exactKeys(value, ['v', 'kind']) ? { v: 1, kind: value.kind } : null;
  if (value.kind !== 'imported' || !exactKeys(value, ['v', 'kind', 'removedPlayers', 'affectedTasks'])) return null;
  if (
    !Array.isArray(value.removedPlayers) ||
    value.removedPlayers.length > 4 ||
    !value.removedPlayers.every(
      (row) =>
        record(row) && exactKeys(row, ['id', 'civ']) && validPlayerId(row.id) && typeof row.civ === 'string' && (row.civ === '' || knownCivs.has(row.civ)),
    ) ||
    !Array.isArray(value.affectedTasks) ||
    value.affectedTasks.length > 12 ||
    !value.affectedTasks.every((row) => record(row) && exactKeys(row, ['age', 'kind']) && validAge(row.age) && taskKindIsValid(row.kind))
  )
    return null;
  return value as TeamPlanNoticeState;
}

export function stripNoticeKeepEntry(state: unknown): unknown {
  if (!record(state)) return state;
  const next = { ...state };
  delete next.teamPlanNotice;
  const entry = readTeamPlanEntry(state);
  if (!entry || entry.kind !== 'pending') delete next.teamPlanEntry;
  else next.teamPlanEntry = entry;
  return next;
}

export function withoutTeamPlanEntryNotice(state: unknown): unknown {
  if (!record(state)) return state;
  const next = { ...state };
  delete next.teamPlanEntry;
  delete next.teamPlanNotice;
  return next;
}

export function createEntryInstanceId(): string {
  try {
    return crypto.randomUUID().slice(0, 64);
  } catch {
    return `e${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`.slice(0, 64);
  }
}

const consumedStore = sessionSlot('aoe2-team-plan-entry-consumed-v1');
function readKeys(): string[] {
  const raw = consumedStore.read();
  if (!raw) return [];
  try {
    const value: unknown = JSON.parse(raw);
    if (record(value) && value.v === 1 && Array.isArray(value.keys) && value.keys.every((key) => typeof key === 'string')) return value.keys.slice(-50);
  } catch {
    // reset below
  }
  writeKeys([]);
  return [];
}
function writeKeys(keys: string[]): void {
  const raw = JSON.stringify({ v: 1, keys: keys.slice(-50) });
  consumedStore.write(raw);
}
export function markTeamPlanEntryConsumed(key: string): void {
  if (!key) return;
  writeKeys([...readKeys().filter((item) => item !== key), key]);
}
export function isTeamPlanEntryConsumed(key: string): boolean {
  return readKeys().includes(key);
}
