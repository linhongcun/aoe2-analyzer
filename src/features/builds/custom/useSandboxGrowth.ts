/** 生长反馈状态：同代严格向前帧短暂保留 1150ms 静态/动效反馈，卸载与倒退立即清理。 */
import { useEffect, useMemo, useRef, useState } from 'react';
import type { SandboxBaseStateAt } from '../../../domain/sandboxRollingLedger';
import { compareSandboxGrowthFrames, emptySandboxGrowthDiff, hasSandboxGrowthFeedback, type SandboxGrowthDiff, type SandboxGrowthFrame } from './sandboxGrowth';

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
  const [diff, setDiff] = useState<SandboxGrowthDiff>(() => emptySandboxGrowthDiff());
  const prevRef = useRef<SandboxGrowthFrame | null>(null);
  const timerRef = useRef<number | null>(null);
  const empty = useMemo(() => emptySandboxGrowthDiff(), []);
  const suppressGrowth = opts?.suppressed === true;

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  useEffect(() => {
    const prev = prevRef.current;
    const next = compareSandboxGrowthFrames(prev, frame);
    const mustClear = Boolean(prev && (prev.resultGeneration !== frame.resultGeneration || frame.atTenth <= prev.atTenth));
    prevRef.current = frame;
    if (!suppressGrowth && hasSandboxGrowthFeedback(next)) {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      setDiff(next);
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        setDiff(empty);
      }, 1150);
    } else if (suppressGrowth || mustClear) {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      setDiff(empty);
    }
  }, [frame, empty, suppressGrowth]);

  return diff;
}
