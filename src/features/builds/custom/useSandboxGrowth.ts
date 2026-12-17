/** 生长反馈状态：同代严格向前帧按实体保留 1150ms 静态/动效反馈，卸载、换代与倒退立即清理。 */
import { useEffect, useMemo, useRef, useState } from 'react';
import type { SandboxBaseStateAt } from '../../../domain/sandboxRollingLedger';
import {
  compareSandboxGrowthFrames,
  composeSandboxGrowthDiff,
  hasSandboxGrowthFeedback,
  mergeSandboxGrowthItems,
  pruneSandboxGrowthItems,
  type SandboxGrowthDiff,
  type SandboxGrowthFrame,
  type SandboxGrowthItem,
} from './sandboxGrowth';

const GROWTH_TTL_MS = 1150;

export function buildSandboxGrowthFrame(base: SandboxBaseStateAt, resultGeneration: number): SandboxGrowthFrame {
  return {
    resultGeneration,
    atTenth: Math.round(base.atSec * 10),
    villagers: base.villagers,
    aliveVillagers: base.aliveVillagers,
    buildings: base.buildings,
    units: base.units,
    recentEvents: base.recentKeyEvents.map((ev) => ({ seq: ev.seq, atSec: ev.atSec })),
  };
}

export function useSandboxGrowth(frame: SandboxGrowthFrame, opts?: { readonly suppressed?: boolean }): SandboxGrowthDiff {
  const [items, setItems] = useState<readonly SandboxGrowthItem[]>([]);
  const prevRef = useRef<SandboxGrowthFrame | null>(null);
  const suppressGrowth = opts?.suppressed === true;

  useEffect(() => {
    const prev = prevRef.current;
    const next = compareSandboxGrowthFrames(prev, frame);
    const mustClear = Boolean(prev && (prev.resultGeneration !== frame.resultGeneration || frame.atTenth <= prev.atTenth));
    prevRef.current = frame;
    if (suppressGrowth || mustClear) {
      setItems((current) => (current.length === 0 ? current : []));
    } else if (hasSandboxGrowthFeedback(next)) {
      const now = Date.now();
      setItems((current) => mergeSandboxGrowthItems(current, next, now, GROWTH_TTL_MS));
    }
  }, [frame, suppressGrowth]);

  useEffect(() => {
    if (items.length === 0) return;
    const nextExpiry = Math.min(...items.map((item) => item.expiresAtMs));
    const timer = window.setTimeout(
      () => {
        setItems((current) => {
          const pruned = pruneSandboxGrowthItems(current, Date.now());
          return pruned.length === current.length ? [...current] : pruned;
        });
      },
      Math.max(1, nextExpiry - Date.now() + 1),
    );
    return () => window.clearTimeout(timer);
  }, [items]);

  return useMemo(() => composeSandboxGrowthDiff(items), [items]);
}
