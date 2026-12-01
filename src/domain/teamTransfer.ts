import type { TeamBonusConfig } from './teamBonuses';
import { encodeTeamBonuses } from './teamBonuses';
import type { TeamFitConfig } from './teamFitQuery';
import { encodeTeamFit } from './teamFitQuery';
import { decodeTeamPlan, defaultTeamPlan, emptyPlayerPhase, encodeTeamPlan, type PlayerId, type TeamPlan } from './teamPlan';

export type TeamSourcePage = 'team-fit' | 'team-bonuses';
export interface TeamDestination {
  to: string;
  state?: unknown;
}
export interface TeamSectionDestinations {
  fit: TeamDestination;
  bonuses: TeamDestination;
  plan: TeamDestination;
}
export type TeamPlanEntryState =
  | { v: 1; kind: 'create' | 'same' | 'return'; source: TeamSourcePage | null; roster: string[]; entryInstanceId: string }
  | { v: 1; kind: 'pending'; source: TeamSourcePage; roster: string[]; entryInstanceId: string };

export function rosterFromTeamFit(config: TeamFitConfig): string[] {
  return [config.candidate, ...config.mates].filter(Boolean).slice(0, 4);
}

export function teamFitHrefFromRoster(roster: string[]): string {
  if (!roster.length) return '/team-fit';
  return '/team-fit?' + encodeTeamFit({ candidate: roster[0]!, mates: roster.slice(1, 4) });
}

export function teamBonusesHrefFromRoster(roster: string[], age = 4): string {
  if (!roster.length) return '/team-fit?view=bonuses';
  const config: TeamBonusConfig = { players: roster.slice(0, 4), age, target: 'all', unit: null, researched: [] };
  return '/team-fit?view=bonuses&' + encodeTeamBonuses(config);
}

export function teamPlanForRoster(roster: string[]): TeamPlan | null {
  if (roster.length < 2 || roster.length > 4) return null;
  const plan = defaultTeamPlan();
  const players = roster.map((civ, index) => ({
    ...plan.players[0]!,
    id: ('p' + (index + 1)) as PlayerId,
    name: 'P' + (index + 1),
    civ,
  }));
  return { ...plan, players, phases: plan.phases.map((phase) => ({ ...phase, players: players.map((player) => emptyPlayerPhase(player.id)) })) };
}

export function sameRoster(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((value, index) => value === right[index]);
}

function validDraft(draftSearch: string | null): { search: string; plan: TeamPlan } | null {
  if (!draftSearch || draftSearch.startsWith('?')) return null;
  const decoded = decodeTeamPlan('?' + draftSearch);
  return decoded.plan ? { search: draftSearch, plan: decoded.plan } : null;
}

export function teamPlanEntryForRoster(roster: string[], source: TeamSourcePage | null, draftSearch: string | null, entryInstanceId: string): TeamDestination {
  const draft = validDraft(draftSearch);
  const state = (kind: TeamPlanEntryState['kind'], entryRoster: string[]): TeamPlanEntryState =>
    kind === 'pending'
      ? { v: 1, kind, source: source ?? 'team-fit', roster: entryRoster, entryInstanceId }
      : { v: 1, kind, source, roster: entryRoster, entryInstanceId };
  if (roster.length < 2) {
    return draft ? { to: '/team-fit?view=plan&' + draft.search, state: { teamPlanEntry: state('return', roster) } } : { to: '/team-fit?view=plan' };
  }
  const limited = roster.slice(0, 4);
  if (!draft) {
    const plan = teamPlanForRoster(limited);
    return plan ? { to: '/team-fit?view=plan&' + encodeTeamPlan(plan), state: { teamPlanEntry: state('create', limited) } } : { to: '/team-fit?view=plan' };
  }
  const current = draft.plan.players.map((player) => player.civ);
  if (sameRoster(current, limited)) return { to: '/team-fit?view=plan&' + draft.search, state: { teamPlanEntry: state('same', limited) } };
  if (!source) return { to: '/team-fit?view=plan&' + draft.search };
  return { to: '/team-fit?view=plan&' + draft.search, state: { teamPlanEntry: state('pending', limited) } };
}

/** Deep structural equality is sufficient for detecting whether a plan still is exactly the blank default. */
function deepEqual(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true;
  if (Array.isArray(left) || Array.isArray(right)) {
    return Array.isArray(left) && Array.isArray(right) && left.length === right.length && left.every((value, index) => deepEqual(value, right[index]));
  }
  if (left && right && typeof left === 'object' && typeof right === 'object') {
    const a = Object.keys(left as Record<string, unknown>);
    const b = Object.keys(right as Record<string, unknown>);
    return (
      a.length === b.length &&
      a.every(
        (key) =>
          Object.hasOwn(right as Record<string, unknown>, key) && deepEqual((left as Record<string, unknown>)[key], (right as Record<string, unknown>)[key]),
      )
    );
  }
  return false;
}

export function isExactlyDefaultTeamPlan(plan: TeamPlan): boolean {
  return deepEqual(plan, defaultTeamPlan());
}

export function isSubstantiveTeamPlan(plan: TeamPlan): boolean {
  return !isExactlyDefaultTeamPlan(plan);
}
