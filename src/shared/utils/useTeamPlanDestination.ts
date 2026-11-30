import { useMemo } from 'react';
import { useLocation } from 'react-router-dom';
import { teamPlanEntryForRoster, type TeamDestination, type TeamSourcePage } from '../../domain/teamTransfer';
import { createEntryInstanceId } from './teamPlanEntryState';
import { readTeamPlanDraft } from './teamPlanDrafts';

export function useTeamPlanDestination(roster: readonly string[], source: TeamSourcePage | null): TeamDestination {
  const location = useLocation();
  const rosterKey = roster.join(',');
  return useMemo(
    () => teamPlanEntryForRoster(rosterKey ? rosterKey.split(',') : [], source, readTeamPlanDraft()?.search ?? null, createEntryInstanceId()),
    // location.key makes each fresh navigation re-read the session draft; ordinary editing only recomputes with the roster.
    [rosterKey, source, location.key],
  );
}
