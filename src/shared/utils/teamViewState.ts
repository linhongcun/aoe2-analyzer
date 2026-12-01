import { sessionSlot } from './sessionSlot';
import type { TeamView } from './teamViewRoute';

type TeamViewSearches = Partial<Record<TeamView, string>>;
const store = sessionSlot('aoe2-team-view-query-v1');

function readState(): TeamViewSearches {
  const raw = store.read();
  if (!raw) return {};
  try {
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    const record = value as Record<string, unknown>;
    if (record.v !== 1) return {};
    const searches: TeamViewSearches = {};
    for (const view of ['fit', 'bonuses', 'plan'] as const) {
      const query = record[view];
      if (typeof query === 'string' && query.length <= 12000 && !query.startsWith('?') && !query.startsWith('#')) searches[view] = query;
    }
    return searches;
  } catch {
    return {};
  }
}

export function readTeamViewSearch(view: TeamView): string | null {
  return readState()[view] ?? null;
}

export function rememberTeamViewSearch(view: TeamView, search: string): void {
  const query = search.startsWith('?') ? search.slice(1) : search;
  store.write(JSON.stringify({ v: 1, ...readState(), [view]: query }));
}
