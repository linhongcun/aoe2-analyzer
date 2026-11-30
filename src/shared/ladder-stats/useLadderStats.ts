import { useEffect, useState } from 'react';
import { queryLadderStats } from '../../data/ladderStats';
import type { StatsQuery, StatsResult } from '../../domain/ladderStats';

export function useLadderStats(query: StatsQuery | null) {
  const key = query?.requestedKey;
  const pin = query?.requestedVersion ?? null;
  const [state, setState] = useState<{ key: typeof key; pin: typeof pin; generation: number; attempt: number; result?: StatsResult }>({
    key,
    pin,
    generation: 0,
    attempt: 0,
  });
  const current = state.key === key && state.pin === pin ? state : { key, pin, generation: state.generation + 1, attempt: 0 };
  if (state !== current) setState(current);
  const { attempt, generation } = current;

  useEffect(() => {
    if (!key) return;
    return queryLadderStats.subscribe({ requestedKey: key, requestedVersion: pin }, attempt > 0, (result) => {
      setState((prev) => (prev.generation === generation && prev.attempt === attempt ? { ...prev, result } : prev));
    });
  }, [key, pin, attempt, generation]);

  const result = key
    ? (current.result ??
      (attempt > 0
        ? { requestedKey: key, requestedVersion: pin, status: 'loading' as const }
        : queryLadderStats.snapshot({ requestedKey: key, requestedVersion: pin })))
    : null;
  return { result, retry: () => setState({ key, pin, generation, attempt: attempt + 1 }) };
}
