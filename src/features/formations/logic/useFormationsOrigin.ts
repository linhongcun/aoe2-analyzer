import { useCallback, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { civByEn, civs } from '../../../data';
import { catalogCivByRouteEn } from '../../../domain/civRoute';
import type {
  FormationActionQuery,
  FormationBatchQuery,
  FormationEnemyQuery,
  FormationQueueQuery,
  FormationsQueryState,
} from '../../../domain/formationRoute';
import { useLastRouteTransition } from '../../../shared/utils/navigationEntry';
import {
  DEFAULT_BATCH_SERIALIZED_KEY,
  serializeActionKey,
  serializeBatchKey,
  serializeEnemyKey,
  serializeQueueKey,
} from './formationQueryParams';

export type FormationAge = 2 | 3 | 4;

export interface FormationOriginBaseline {
  readonly sourceKind: 'civ-detail' | 'link';
  readonly civEn: string;
  readonly civZh: string;
  readonly initialAge: FormationAge;
  readonly explicitAge: boolean;
  readonly initialRouteId?: string;
  readonly initialRouteLabel: string;
  readonly initialPick: string;
  readonly initialEnemyKey: string;
  readonly initialActionKey: string;
  readonly initialBatchKey?: string;
  readonly initialQueueKey?: string;
  readonly initialSearch: string;
  readonly onlyCiv: boolean;
  readonly hasEnemyOrAction: boolean;
  readonly civDetailPath?: string;
  readonly civDetailHash?: string;
  readonly civDetailIdx?: number | null;
}

interface UseFormationsOriginOptions {
  readonly queryState: FormationsQueryState;
  readonly activeCivEn: string;
  readonly effectiveAge: FormationAge;
  readonly activeRouteId?: string;
  readonly activeRouteTitle?: string;
  readonly canonicalPick: string;
  readonly enemyQuery: FormationEnemyQuery;
  readonly actionQuery: FormationActionQuery;
  readonly batchQuery?: FormationBatchQuery;
  readonly queueQuery?: FormationQueueQuery;
  readonly ready: boolean;
  readonly onRestored: (message: string) => void;
}

function parseCivFromDetailPath(pathname: string | undefined): string | null {
  if (!pathname || !pathname.startsWith('/civ/')) return null;
  const raw = pathname.slice('/civ/'.length).split('/')[0] ?? '';
  if (!raw) return null;
  return catalogCivByRouteEn(civs, raw)?.en ?? null;
}

function currentHistoryIdx(): number | null {
  if (typeof window === 'undefined') return null;
  const idx = (window.history.state as { idx?: unknown } | null)?.idx;
  return typeof idx === 'number' ? idx : null;
}

export function computeOriginChanges(
  origin: FormationOriginBaseline,
  current: {
    readonly civEn: string;
    readonly age: FormationAge;
    readonly routeId?: string;
    readonly pick: string;
    readonly enemyQuery: FormationEnemyQuery;
    readonly actionQuery: FormationActionQuery;
    readonly batchQuery?: FormationBatchQuery;
    readonly queueQuery?: FormationQueueQuery;
    readonly currentSearch: string;
  },
): readonly string[] {
  if (current.currentSearch === origin.initialSearch) return [];
  const changes: string[] = [];
  if (current.civEn !== origin.civEn) changes.push('文明');
  if (current.age !== origin.initialAge) changes.push('时代');
  if (origin.initialRouteId && current.routeId && current.routeId !== origin.initialRouteId) {
    changes.push('路线');
  } else if (!origin.initialRouteId && current.routeId && current.routeId !== origin.initialRouteId && changes.length === 0) {
    const params = new URLSearchParams(current.currentSearch);
    if (params.has('route')) changes.push('路线');
  }
  if (current.pick !== origin.initialPick && current.civEn === origin.civEn && current.age === origin.initialAge) {
    changes.push('组合');
  }
  const curEnemyKey = serializeEnemyKey(current.enemyQuery);
  if (curEnemyKey !== origin.initialEnemyKey) changes.push('敌情');
  const curActionKey = serializeActionKey(current.actionQuery);
  if (curActionKey !== origin.initialActionKey) {
    const initParts = origin.initialActionKey.split('|');
    const curParts = curActionKey.split('|');
    if (curParts[0] !== initParts[0]) changes.push('黄金条件');
    if (curParts[1] !== initParts[1] || curParts[3] !== initParts[3]) changes.push('调整');
    if (curParts[2] !== initParts[2]) changes.push('续训');
    if (curParts[4] !== initParts[4]) changes.push('研究');
  }
  if (current.batchQuery) {
    const initBatchKey = origin.initialBatchKey ?? DEFAULT_BATCH_SERIALIZED_KEY;
    const curBatchKey = serializeBatchKey(current.batchQuery);
    if (curBatchKey !== initBatchKey) {
      const initParts = initBatchKey.replace(/^v:/, '').split('|');
      const curParts = curBatchKey.replace(/^v:/, '').split('|');
      if (curParts[0] !== initParts[0] || curParts[1] !== initParts[1]) changes.push('人数');
      if (curParts[2] !== initParts[2]) changes.push('用金档');
      if (curParts[4] !== initParts[4]) changes.push('小队锁定');
      if ((curParts[5] !== initParts[5] || curParts[6] !== initParts[6]) && !changes.includes('研究')) {
        changes.push('研究');
      }
    }
  }
  if (current.queueQuery) {
    const initQueueKey = origin.initialQueueKey ?? 'default';
    const curQueueKey = serializeQueueKey(current.queueQuery);
    if (curQueueKey !== initQueueKey) changes.push('生产建筑');
  }
  return changes;
}

export function useFormationsOrigin({
  queryState,
  activeCivEn,
  effectiveAge,
  activeRouteId,
  activeRouteTitle,
  canonicalPick,
  enemyQuery,
  actionQuery,
  batchQuery,
  queueQuery,
  ready,
  onRestored,
}: UseFormationsOriginOptions) {
  const location = useLocation();
  const navigate = useNavigate();
  const transition = useLastRouteTransition();
  const [startedWithoutValidCiv] = useState(() => queryState.kind !== 'civ');

  // Detect authentic entry from CivDetail on first mount
  const [entryCivDetail] = useState<{
    readonly civEn: string;
    readonly path: string;
    readonly hash: string;
    readonly idx: number | null;
  } | null>(() => {
    if (!transition || transition.navType !== 'PUSH') return null;
    const fromCiv = parseCivFromDetailPath(transition.from?.pathname);
    if (!fromCiv) return null;
    const curIdx = currentHistoryIdx();
    const fromIdx = typeof transition.from?.idx === 'number' ? transition.from.idx : null;
    if (curIdx !== null && fromIdx !== null && curIdx !== fromIdx + 1) return null;
    return {
      civEn: fromCiv,
      path: transition.from?.pathname ?? `/civ/${fromCiv}`,
      hash: transition.from?.hash || '#more',
      idx: fromIdx,
    };
  });

  const [captureState, setCaptureState] = useState<{ captured: boolean; origin: FormationOriginBaseline | null }>({
    captured: false,
    origin: null,
  });

  if (queryState.kind === 'empty' && captureState.origin !== null) {
    setCaptureState({ captured: true, origin: null });
  } else if (!captureState.captured) {
    if (queryState.kind === 'empty') {
      setCaptureState({ captured: true, origin: null });
    } else if (!startedWithoutValidCiv && queryState.kind === 'civ' && !queryState.needsCanonicalize && ready && activeCivEn) {
      const civZh = civByEn(activeCivEn)?.zh ?? activeCivEn;
      const fromDetail = entryCivDetail && entryCivDetail.civEn === activeCivEn;
      const explicitRoute = queryState.route.kind === 'explicit' ? queryState.route.routeId : undefined;
      const explicitAge = queryState.age.kind === 'explicit';
      const enemyKey = serializeEnemyKey(enemyQuery);
      const actionKey = serializeActionKey(actionQuery);
      const batchKey = batchQuery ? serializeBatchKey(batchQuery) : DEFAULT_BATCH_SERIALIZED_KEY;
      const queueKey = queueQuery ? serializeQueueKey(queueQuery) : 'default';
      const hasEnemyOrAction = enemyKey !== 'none' || actionKey !== '0||0||';
      const hasBatchOrQueue = batchKey !== DEFAULT_BATCH_SERIALIZED_KEY || queueKey !== 'default';
      const onlyCiv = !explicitRoute && !explicitAge && !canonicalPick && !hasEnemyOrAction && !hasBatchOrQueue;
      setCaptureState({
        captured: true,
        origin: {
          sourceKind: fromDetail ? 'civ-detail' : 'link',
          civEn: activeCivEn,
          civZh,
          initialAge: effectiveAge,
          explicitAge,
          initialRouteId: explicitRoute ?? activeRouteId,
          initialRouteLabel: activeRouteTitle ?? '首条正式路线',
          initialPick: canonicalPick,
          initialEnemyKey: enemyKey,
          initialActionKey: actionKey,
          initialBatchKey: batchKey,
          initialQueueKey: queueKey,
          initialSearch: location.search,
          onlyCiv,
          hasEnemyOrAction: hasEnemyOrAction || hasBatchOrQueue,
          ...(fromDetail
            ? {
                civDetailPath: entryCivDetail.path,
                civDetailHash: entryCivDetail.hash,
                civDetailIdx: entryCivDetail.idx,
              }
            : {}),
        },
      });
    }
  }

  const origin = captureState.origin;

  const changedLabels = useMemo(() => {
    if (!origin) return [] as readonly string[];
    return computeOriginChanges(origin, {
      civEn: activeCivEn,
      age: effectiveAge,
      routeId: activeRouteId,
      pick: canonicalPick,
      enemyQuery,
      actionQuery,
      batchQuery,
      queueQuery,
      currentSearch: location.search,
    });
  }, [actionQuery, activeCivEn, activeRouteId, batchQuery, canonicalPick, effectiveAge, enemyQuery, location.search, origin, queueQuery]);

  const canGoBackToCivDetail = (() => {
    if (!origin || origin.sourceKind !== 'civ-detail') return false;
    const curIdx = currentHistoryIdx();
    if (origin.civDetailIdx === null || origin.civDetailIdx === undefined || curIdx === null) return false;
    return curIdx === origin.civDetailIdx + 1;
  })();

  const handleBackToCivDetail = useCallback(() => {
    if (!origin || origin.sourceKind !== 'civ-detail') return;
    if (canGoBackToCivDetail) {
      navigate(-1);
      return;
    }
    navigate({ pathname: origin.civDetailPath ?? `/civ/${origin.civEn}`, hash: origin.civDetailHash ?? '#more' });
  }, [canGoBackToCivDetail, navigate, origin]);

  const handleRestoreOrigin = useCallback(() => {
    if (!origin) return;
    const crossAxis = activeCivEn !== origin.civEn || effectiveAge !== origin.initialAge;
    onRestored('已恢复带入条件。');
    navigate({ pathname: '/formations', search: origin.initialSearch }, { replace: !crossAxis });
  }, [activeCivEn, effectiveAge, navigate, onRestored, origin]);

  return {
    origin,
    changedLabels,
    canGoBackToCivDetail,
    handleBackToCivDetail,
    handleRestoreOrigin,
  };
}
