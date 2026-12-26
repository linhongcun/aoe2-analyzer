/**
 * 懒加载 civFormations 路线解析 Hook（issue 2645 R2 P1-2 / P2-1）。
 * 在 React 边界按需动态 import('../../domain/civFormations')，具备请求序号防过期覆盖、
 * 失败降级（routes = null）与手动重试能力，保证主包与 StrategyPage 零静态依赖 civFormations。
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { StrategyAge } from '../../domain/strategyRoute';

export type LazyFormationsStatus = 'idle' | 'loading' | 'ready' | 'error';

export interface LazyFormationRouteRef {
  readonly id: string;
}

export interface LazyCivFormationsResult {
  readonly status: LazyFormationsStatus;
  readonly routes: readonly LazyFormationRouteRef[] | null;
  readonly retry: () => void;
}

export type CivFormationsAgeLoader = (civ: string, age: 2 | 3 | 4) => Promise<readonly LazyFormationRouteRef[]>;

export interface LazyFormationsSnapshot {
  readonly key: string;
  readonly status: LazyFormationsStatus;
  readonly routes: readonly LazyFormationRouteRef[] | null;
}

/** 纯状态协调器：供 React Hook 与 Node 单测共同验证防过期覆盖、失败降级与重试。 */
export function createLazyCivFormationsController(
  loader: CivFormationsAgeLoader,
  onChange: (snap: LazyFormationsSnapshot) => void,
) {
  let reqSeq = 0;
  let active = true;

  return {
    request(civ: string, age: StrategyAge, retrySeq: number): void {
      if (age < 2) {
        reqSeq += 1;
        onChange({ key: '', status: 'idle', routes: null });
        return;
      }
      const seq = ++reqSeq;
      const key = `${civ}:${age}#${retrySeq}`;
      onChange({ key, status: 'loading', routes: null });
      void loader(civ, age as 2 | 3 | 4)
        .then((list) => {
          if (!active || reqSeq !== seq) return;
          onChange({ key, status: 'ready', routes: list });
        })
        .catch(() => {
          if (!active || reqSeq !== seq) return;
          onChange({ key, status: 'error', routes: null });
        });
    },
    dispose(): void {
      active = false;
    },
  };
}

const defaultLoader: CivFormationsAgeLoader = (civ, age) =>
  import('../../domain/civFormations').then((m) => m.formationRoutesForAge(civ, age).map((r) => ({ id: r.id })));

export function useLazyCivFormations(
  enabled: boolean,
  civ: string,
  age: StrategyAge,
  loader: CivFormationsAgeLoader = defaultLoader,
): LazyCivFormationsResult {
  const [retrySeq, setRetrySeq] = useState(0);
  const reqKey = enabled && age >= 2 ? `${civ}:${age}#${retrySeq}` : '';
  const [state, setState] = useState<LazyFormationsSnapshot>({ key: '', status: 'idle', routes: null });
  const loaderRef = useRef(loader);
  useEffect(() => { loaderRef.current = loader; }, [loader]);

  useEffect(() => {
    if (!enabled || age < 2) return;
    const ctrl = createLazyCivFormationsController((c, a) => loaderRef.current(c, a), (snap) => setState(snap));
    ctrl.request(civ, age, retrySeq);
    return () => ctrl.dispose();
  }, [enabled, civ, age, retrySeq]);

  const retry = useCallback(() => {
    setRetrySeq((n) => n + 1);
  }, []);

  if (!reqKey) return { status: 'idle', routes: null, retry };
  if (state.key !== reqKey) return { status: 'loading', routes: null, retry };
  return { status: state.status, routes: state.routes, retry };
}
