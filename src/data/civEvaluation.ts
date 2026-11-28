/**
 * Issue 1563: On-demand lazy loader for data/game/civ_evaluation.json.
 * Uses ?url + fetch() + precompiled Ajv standalone validator so #/compare never
 * bundles trees/effects/eco/garrison_general or the evaluation JSON into JS chunks.
 */
import { useEffect, useState } from 'react';
import evalUrl from '../../data/game/civ_evaluation.json?url';
import validate from '../content/schema/compiled/civ-evaluation.mjs';
import type { CivEvaluationData } from '../domain/civEvaluationTypes';
import { readValidatedJson } from './validatedJson';

let pending: Promise<CivEvaluationData> | undefined;

/** Fetches and validates the precomputed land evaluation payload; failed requests are never cached. */
export function loadCivEvaluation(reload = false): Promise<CivEvaluationData> {
  if (reload) pending = undefined;
  if (pending) return pending;
  const request = fetch(evalUrl)
    .then(async (response) => {
      if (!response.ok) throw new Error('客观能力评估数据读取失败');
      return readValidatedJson(await response.json(), validate, '客观能力评估数据');
    })
    .catch((error: unknown) => {
      if (pending === request) pending = undefined;
      throw error;
    });
  pending = request;
  return pending;
}

export interface CivEvaluationState {
  data: CivEvaluationData | null;
  error: boolean;
  retry: () => void;
}

export function useCivEvaluation(initialData?: CivEvaluationData): CivEvaluationState {
  const [data, setData] = useState<CivEvaluationData | null>(initialData ?? null);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (initialData && attempt === 0) return;
    let active = true;
    loadCivEvaluation(attempt > 0).then(
      (loaded) => {
        if (active) {
          setData(loaded);
          setError(false);
        }
      },
      () => {
        if (active) setError(true);
      },
    );
    return () => {
      active = false;
    };
  }, [attempt, initialData]);

  return {
    data,
    error,
    retry: () => {
      setError(false);
      setData(null);
      setAttempt((value) => value + 1);
    },
  };
}
