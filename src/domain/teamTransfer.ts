import type { TeamBonusConfig } from './teamBonuses';
import { encodeTeamBonuses } from './teamBonuses';
import type { TeamFitConfig } from './teamFitQuery';
import { encodeTeamFit } from './teamFitQuery';

export interface TeamDestination {
  to: string;
  state?: unknown;
}
export interface TeamSectionDestinations {
  fit: TeamDestination;
  bonuses: TeamDestination;
}

export function rosterFromTeamFit(config: TeamFitConfig): string[] {
  return [config.candidate, ...config.mates].filter(Boolean).slice(0, 4);
}

export function teamFitHrefFromRoster(roster: string[]): string {
  if (!roster.length) return '/team-fit';
  return '/team-fit?' + encodeTeamFit({ candidate: roster[0]!, mates: roster.slice(1, 4) });
}

export function teamBonusesHrefFromRoster(roster: string[], age = 4): string {
  if (!roster.length) return '/team-bonuses';
  const config: TeamBonusConfig = { players: roster.slice(0, 4), age, target: 'all', unit: null, researched: [] };
  return '/team-bonuses?' + encodeTeamBonuses(config);
}
