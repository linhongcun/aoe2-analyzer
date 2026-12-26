/**
 * 沙盘第 4 主 Tab「反事实对照」统一异步调度 Hook（issue 2620）。
 * 隔离键 ${resultGeneration}|${configKey}|${kind}；blocked/换代同步清三槽并在渲染期遮蔽防复活；
 * 仅在点击触发后按需 import 反事实求解模块，切 Tab 零求解、零预跑。
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ArenaBuyStoneCompareResult, HarassmentGoldCompareResult, WoodlineCounterfactualResult } from '../../../domain/sandboxCounterfactual';
import type { CounterfactualKind } from '../../../domain/sandboxCounterfactualMeta';

export type CounterfactualSlotStatus = 'idle' | 'loading' | 'done' | 'error';

export interface CounterfactualSlotState<T> {
  readonly cacheKey: string;
  readonly status: CounterfactualSlotStatus;
  readonly data: T | null;
}

export interface CounterfactualSlots {
  readonly woodline: CounterfactualSlotState<WoodlineCounterfactualResult>;
  readonly arena_castle: CounterfactualSlotState<ArenaBuyStoneCompareResult>;
  readonly harassment_gold: CounterfactualSlotState<HarassmentGoldCompareResult>;
}

export const counterfactualTitleId = (kind: CounterfactualKind): string => `sbx-cf-${kind}-title`;

const IDLE_SLOT = <T,>(): CounterfactualSlotState<T> => ({ cacheKey: '', status: 'idle', data: null });

const createEmptySlots = (): CounterfactualSlots => ({
  woodline: IDLE_SLOT<WoodlineCounterfactualResult>(),
  arena_castle: IDLE_SLOT<ArenaBuyStoneCompareResult>(),
  harassment_gold: IDLE_SLOT<HarassmentGoldCompareResult>(),
});

export interface UseCounterfactualTasksInput {
  readonly resultGeneration: number;
  readonly configKey: string;
  readonly blocked: boolean;
  readonly isCounterfactualTabActive: boolean;
  readonly onAnnounce?: (text: string) => void;
}

export function useCounterfactualTasks({
  resultGeneration,
  configKey,
  blocked,
  isCounterfactualTabActive,
  onAnnounce,
}: UseCounterfactualTasksInput) {
  const baseKey = `${resultGeneration}|${configKey}`;
  const guardToken = `${baseKey}|${blocked ? '1' : '0'}`;
  const slotKeyFor = useCallback((kind: CounterfactualKind) => `${baseKey}|${kind}`, [baseKey]);

  const [slots, setSlots] = useState<CounterfactualSlots>(createEmptySlots);
  const [prevGuardToken, setPrevGuardToken] = useState(guardToken);
  if (prevGuardToken !== guardToken) {
    setPrevGuardToken(guardToken);
    setSlots(createEmptySlots());
  }

  const reqIdRef = useRef<Record<CounterfactualKind, number>>({ woodline: 0, arena_castle: 0, harassment_gold: 0 });
  const rafRef = useRef<Record<CounterfactualKind, number | null>>({ woodline: null, arena_castle: null, harassment_gold: null });
  const isMountedRef = useRef(true);
  const activeBaseKeyRef = useRef(baseKey);
  const blockedRef = useRef(blocked);
  const isTabActiveRef = useRef(isCounterfactualTabActive);
  const onAnnounceRef = useRef(onAnnounce);

  useEffect(() => {
    isTabActiveRef.current = isCounterfactualTabActive;
  }, [isCounterfactualTabActive]);
  useEffect(() => {
    onAnnounceRef.current = onAnnounce;
  }, [onAnnounce]);
  useEffect(() => {
    blockedRef.current = blocked;
  }, [blocked]);

  useEffect(() => {
    const reqIds = reqIdRef.current;
    const rafs = rafRef.current;
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      for (const kind of ['woodline', 'arena_castle', 'harassment_gold'] as const) {
        reqIds[kind] += 1;
        const id = rafs[kind];
        if (id !== null) {
          cancelAnimationFrame(id);
          rafs[kind] = null;
        }
      }
    };
  }, []);

  // blocked 或代次/配置变化时同步递增全部 reqId、取消 pending rAF，防止修回输入后复活旧结果（issue 2620）。
  useEffect(() => {
    activeBaseKeyRef.current = baseKey;
    const reqIds = reqIdRef.current;
    const rafs = rafRef.current;
    for (const kind of ['woodline', 'arena_castle', 'harassment_gold'] as const) {
      reqIds[kind] += 1;
      const id = rafs[kind];
      if (id !== null) {
        cancelAnimationFrame(id);
        rafs[kind] = null;
      }
    }
  }, [baseKey, blocked]);

  const focusCardTitle = useCallback((kind: CounterfactualKind) => {
    requestAnimationFrame(() => {
      document.getElementById(counterfactualTitleId(kind))?.focus({ preventScroll: true });
    });
  }, []);

  const runTask = useCallback(
    <T,>(
      kind: CounterfactualKind,
      runner: () => Promise<T> | T,
      summarizeAnnounce: (data: T) => string,
    ) => {
      if (blockedRef.current) return;
      const expectedKey = `${activeBaseKeyRef.current}|${kind}`;
      let alreadyRunning = false;
      setSlots((prev) => {
        const cur = prev[kind];
        if (cur.cacheKey === expectedKey && cur.status === 'loading') {
          alreadyRunning = true;
          return prev;
        }
        return { ...prev, [kind]: { cacheKey: expectedKey, status: 'loading', data: null } };
      });
      if (alreadyRunning) return;

      const myReq = ++reqIdRef.current[kind];
      const prevRaf = rafRef.current[kind];
      if (prevRaf !== null) cancelAnimationFrame(prevRaf);
      focusCardTitle(kind);

      const isValid = () =>
        isMountedRef.current &&
        !blockedRef.current &&
        reqIdRef.current[kind] === myReq &&
        `${activeBaseKeyRef.current}|${kind}` === expectedKey;

      rafRef.current[kind] = requestAnimationFrame(() => {
        rafRef.current[kind] = requestAnimationFrame(() => {
          rafRef.current[kind] = null;
          if (!isValid()) return;
          void Promise.resolve()
            .then(() => runner())
            .then((out) => {
              if (!isValid()) return;
              setSlots((prev) => ({ ...prev, [kind]: { cacheKey: expectedKey, status: 'done', data: out } }));
              if (isTabActiveRef.current) onAnnounceRef.current?.(summarizeAnnounce(out));
            })
            .catch(() => {
              if (!isValid()) return;
              setSlots((prev) => ({ ...prev, [kind]: { cacheKey: expectedKey, status: 'error', data: null } }));
              if (isTabActiveRef.current) onAnnounceRef.current?.('本项核算失败，原方案已保留。');
            });
        });
      });
    },
    [focusCardTitle],
  );

  // 渲染期同步遮蔽：即便被动 effect 尚未执行，blocked 或键不匹配绝不露出旧结果。
  const readSlot = useCallback(
    <K extends CounterfactualKind>(kind: K): CounterfactualSlots[K] => {
      const expected = slotKeyFor(kind);
      const slot = slots[kind];
      if (blocked || slot.cacheKey !== expected) return IDLE_SLOT() as CounterfactualSlots[K];
      return slot;
    },
    [blocked, slots, slotKeyFor],
  );

  return {
    slots: {
      woodline: readSlot('woodline'),
      arena_castle: readSlot('arena_castle'),
      harassment_gold: readSlot('harassment_gold'),
    } as CounterfactualSlots,
    runTask,
  };
}
