import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  calculateProduction,
  encodeProduction,
  type ProductionConfig,
  type ProductionContext,
} from '../../domain/production';
import type { RelicIncomeData } from '../../domain/relicIncome';
import {
  cloneProductionConfig,
  computeProductionStepDiff,
  type ProductionControlKind,
  type ProductionFocusTarget,
  type ProductionStepKind,
  type ProductionStepRecord,
} from './productionStepDiff';

interface PendingManualEdit {
  rowIndex: number;
  rowKey: string;
  prevSearch: string;
  prevConfig: ProductionConfig;
  prevRowKeys: string[];
  prevCount: string;
}

export interface ProductionFieldJumpTarget {
  id: string;
  label: string;
  inSupply?: boolean;
}

let rowKeySeq = 0;

function nextRowKey(): string {
  rowKeySeq += 1;
  return `prod-row-${rowKeySeq}`;
}

function makeFreshRowKeys(count: number): string[] {
  return Array.from({ length: count }, () => nextRowKey());
}

function focusElementSafely(el: HTMLElement | null) {
  if (!el) return;
  const reduced = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  el.scrollIntoView({ block: 'center', behavior: reduced ? 'auto' : 'smooth' });
  el.focus({ preventScroll: true });
}

function resolveControlElement(index: number, control: ProductionControlKind): HTMLElement | null {
  if (control === 'add') return document.getElementById('production-add-row');
  if (control === 'unit') return document.getElementById(`production-unit-${index}`);
  if (control === 'building') return document.getElementById(`production-building-${index}`);
  const input = document.getElementById(`production-count-${index}`);
  if (control === 'count-input') return input;
  const stepper = input?.closest('.qty-stepper');
  const buttons = stepper?.querySelectorAll<HTMLButtonElement>('.qty-stepper-btn');
  const btn = control === 'count-dec' ? buttons?.[0] : buttons?.[1];
  if (btn && !btn.disabled) return btn;
  return input;
}

export function useProductionStepHistory({
  ctx,
  config,
  locationSearch,
  locationKey,
  navigationType,
  linkErrors,
  relicData,
  relicBlocked,
  onRestoreUndo,
  onExpandSupply,
}: {
  ctx: ProductionContext;
  config: ProductionConfig;
  locationSearch: string;
  locationKey: string;
  navigationType: string;
  linkErrors: readonly string[];
  relicData: RelicIncomeData | null;
  relicBlocked: boolean;
  onRestoreUndo: (prevConfig: ProductionConfig, prevSearch: string) => void;
  onExpandSupply: () => void;
}) {
  const [rowKeysState, setRowKeysState] = useState<{ search: string; keys: string[] }>(() => ({
    search: locationSearch,
    keys: makeFreshRowKeys(config.rows.length),
  }));
  const [lastStep, setLastStep] = useState<ProductionStepRecord | null>(null);
  const [typingSearch, setTypingSearch] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState('');

  const lastAnnouncementRef = useRef('');
  const lastEditTargetRef = useRef<ProductionFocusTarget | null>(null);
  const controlledSearchRef = useRef<string | null>(null);
  const pendingManualRef = useRef<PendingManualEdit | null>(null);
  const prevNavRef = useRef({ key: locationKey, search: locationSearch });
  const latestConfigRef = useRef(config);
  const latestSearchRef = useRef(locationSearch);
  const latestLinkErrorsRef = useRef(linkErrors);
  const latestRelicDataRef = useRef(relicData);
  const latestRelicBlockedRef = useRef(relicBlocked);

  useEffect(() => {
    latestConfigRef.current = config;
    latestSearchRef.current = locationSearch;
    latestLinkErrorsRef.current = linkErrors;
    latestRelicDataRef.current = relicData;
    latestRelicBlockedRef.current = relicBlocked;
  });

  useEffect(() => {
    if (prevNavRef.current.key === locationKey && prevNavRef.current.search === locationSearch) return;
    prevNavRef.current = { key: locationKey, search: locationSearch };
    const isControlled = navigationType === 'REPLACE' && controlledSearchRef.current === locationSearch;
    controlledSearchRef.current = null;
    if (!isControlled) {
      pendingManualRef.current = null;
      lastEditTargetRef.current = null;
      setTypingSearch(null);
      setLastStep(null);
      setRowKeysState({ search: locationSearch, keys: makeFreshRowKeys(latestConfigRef.current.rows.length) });
    }
  }, [locationKey, locationSearch, navigationType]);

  const emitAnnouncement = useCallback((text: string) => {
    if (!text || lastAnnouncementRef.current === text) return;
    lastAnnouncementRef.current = text;
    setAnnouncement(text);
  }, []);

  const effectiveRowKeys = useMemo(() => {
    if (rowKeysState.keys.length === config.rows.length) return rowKeysState.keys;
    return config.rows.map((_, i) => `prod-fallback-${i}`);
  }, [rowKeysState.keys, config.rows]);

  const markControlledSearch = useCallback((search: string) => {
    controlledSearchRef.current = search;
  }, []);

  const clearHistory = useCallback((nextSearch?: string, nextRowCount?: number) => {
    pendingManualRef.current = null;
    setTypingSearch(null);
    setLastStep(null);
    if (nextRowCount !== undefined) {
      setRowKeysState({ search: nextSearch ?? latestSearchRef.current, keys: makeFreshRowKeys(nextRowCount) });
    }
  }, []);

  const recordFocusTarget = useCallback(
    (rowIndex: number, control: ProductionControlKind, keysSnapshot?: string[]) => {
      const keys = keysSnapshot ?? effectiveRowKeys;
      lastEditTargetRef.current = {
        rowKey: keys[rowIndex] ?? null,
        rowIndex,
        control,
      };
    },
    [effectiveRowKeys],
  );

  const isConfigValidForStep = useCallback(
    (candidate: ProductionConfig) => {
      if (latestLinkErrorsRef.current.length > 0 || latestRelicBlockedRef.current) return false;
      const calc = calculateProduction(ctx, candidate, { relicData: latestRelicDataRef.current });
      return calc.errors.length === 0;
    },
    [ctx],
  );

  const commitRowStep = useCallback(
    ({
      kind,
      rowIndex,
      prevConfig,
      nextConfig,
      nextRowKeys,
      focusAfterUndo,
      nextEditTarget,
    }: {
      kind: ProductionStepKind;
      rowIndex: number;
      prevConfig: ProductionConfig;
      nextConfig: ProductionConfig;
      nextRowKeys: string[];
      focusAfterUndo: ProductionFocusTarget;
      nextEditTarget: ProductionFocusTarget;
    }) => {
      const nextSearch = '?' + encodeProduction(nextConfig);
      markControlledSearch(nextSearch);
      pendingManualRef.current = null;
      setTypingSearch(null);
      setRowKeysState({ search: nextSearch, keys: nextRowKeys });
      lastEditTargetRef.current = nextEditTarget;

      if (isConfigValidForStep(prevConfig) && isConfigValidForStep(nextConfig)) {
        const record: ProductionStepRecord = {
          kind,
          rowIndex,
          rowKey: nextRowKeys[rowIndex] ?? effectiveRowKeys[rowIndex] ?? null,
          prevSearch: latestSearchRef.current,
          prevConfig: cloneProductionConfig(prevConfig),
          prevRowKeys: [...effectiveRowKeys],
          afterSearch: nextSearch,
          afterConfig: cloneProductionConfig(nextConfig),
          focusAfterUndo,
        };
        setLastStep(record);
        const diff = computeProductionStepDiff(ctx, record, nextConfig, latestRelicDataRef.current, latestRelicBlockedRef.current);
        if (diff) emitAnnouncement(diff.announcement);
      } else {
        setLastStep(null);
      }
    },
    [ctx, effectiveRowKeys, emitAnnouncement, isConfigValidForStep, markControlledSearch],
  );

  const startOrContinueManualCount = useCallback(
    (rowIndex: number, nextConfig: ProductionConfig) => {
      const nextSearch = '?' + encodeProduction(nextConfig);
      markControlledSearch(nextSearch);
      const rowKey = effectiveRowKeys[rowIndex] ?? `prod-row-${rowIndex}`;
      lastEditTargetRef.current = { rowKey, rowIndex, control: 'count-input' };
      if (!pendingManualRef.current || pendingManualRef.current.rowIndex !== rowIndex) {
        pendingManualRef.current = {
          rowIndex,
          rowKey,
          prevSearch: latestSearchRef.current,
          prevConfig: cloneProductionConfig(latestConfigRef.current),
          prevRowKeys: [...effectiveRowKeys],
          prevCount: latestConfigRef.current.rows[rowIndex]?.count ?? '',
        };
      }
      setTypingSearch(nextSearch);
    },
    [effectiveRowKeys, markControlledSearch],
  );

  const commitManualCount = useCallback(
    (rowIndex: number) => {
      const pending = pendingManualRef.current;
      if (!pending || pending.rowIndex !== rowIndex) return;
      pendingManualRef.current = null;
      setTypingSearch(null);

      const current = latestConfigRef.current;
      const afterCount = current.rows[rowIndex]?.count ?? '';
      if (afterCount === pending.prevCount) return;

      if (isConfigValidForStep(pending.prevConfig) && isConfigValidForStep(current)) {
        const record: ProductionStepRecord = {
          kind: 'count',
          rowIndex,
          rowKey: pending.rowKey,
          prevSearch: pending.prevSearch,
          prevConfig: pending.prevConfig,
          prevRowKeys: pending.prevRowKeys,
          afterSearch: latestSearchRef.current,
          afterConfig: cloneProductionConfig(current),
          focusAfterUndo: { rowKey: pending.rowKey, rowIndex, control: 'count-input' },
        };
        setLastStep(record);
        const diff = computeProductionStepDiff(ctx, record, current, latestRelicDataRef.current, latestRelicBlockedRef.current);
        if (diff) emitAnnouncement(diff.announcement);
      } else {
        setLastStep(null);
      }
    },
    [ctx, emitAnnouncement, isConfigValidForStep],
  );

  const nextKeyForAdd = useCallback(() => [...effectiveRowKeys, nextRowKey()], [effectiveRowKeys]);

  const keysAfterDelete = useCallback(
    (index: number) => effectiveRowKeys.filter((_, i) => i !== index),
    [effectiveRowKeys],
  );

  const stepDiff = useMemo(() => {
    if (typingSearch !== null || linkErrors.length > 0) return null;
    return computeProductionStepDiff(ctx, lastStep, config, relicData, relicBlocked);
  }, [ctx, lastStep, config, relicData, relicBlocked, typingSearch, linkErrors.length]);

  const undo = useCallback(() => {
    if (!lastStep) return;
    const record = lastStep;
    markControlledSearch(record.prevSearch);
    pendingManualRef.current = null;
    setTypingSearch(null);
    setLastStep(null);
    setRowKeysState({ search: record.prevSearch, keys: record.prevRowKeys });
    lastEditTargetRef.current = record.focusAfterUndo;
    onRestoreUndo(record.prevConfig, record.prevSearch);
    emitAnnouncement('已撤销上一步。');

    const targetIndex =
      record.focusAfterUndo.rowKey !== null
        ? Math.max(0, record.prevRowKeys.indexOf(record.focusAfterUndo.rowKey))
        : record.focusAfterUndo.rowIndex;
    requestAnimationFrame(() => {
      const el = resolveControlElement(targetIndex, record.focusAfterUndo.control) ?? document.getElementById('production-add-row');
      focusElementSafely(el);
    });
  }, [emitAnnouncement, lastStep, markControlledSearch, onRestoreUndo]);

  const focusFieldTarget = useCallback(
    (target: ProductionFieldJumpTarget) => {
      if (target.inSupply) onExpandSupply();
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          focusElementSafely(document.getElementById(target.id));
        });
      });
    },
    [onExpandSupply],
  );

  const focusReturnEdit = useCallback(
    (errorTargets: readonly ProductionFieldJumpTarget[]) => {
      if (errorTargets.length > 0) {
        focusFieldTarget(errorTargets[0]!);
        return;
      }
      if (config.rows.length === 0) {
        focusElementSafely(document.getElementById('production-add-row'));
        return;
      }
      const saved = lastEditTargetRef.current;
      let targetIdx = 0;
      let control: ProductionControlKind = 'count-input';
      if (saved) {
        const byKey = saved.rowKey ? effectiveRowKeys.indexOf(saved.rowKey) : -1;
        if (byKey >= 0) {
          targetIdx = byKey;
          control = saved.control;
        } else {
          targetIdx = Math.min(Math.max(0, saved.rowIndex), config.rows.length - 1);
          control = 'unit';
        }
      }
      const el = resolveControlElement(targetIdx, control) ?? document.getElementById('production-count-0') ?? document.getElementById('production-add-row');
      focusElementSafely(el);
    },
    [config.rows.length, effectiveRowKeys, focusFieldTarget],
  );

  return {
    rowKeys: effectiveRowKeys,
    stepDiff,
    announcement,
    emitAnnouncement,
    markControlledSearch,
    clearHistory,
    recordFocusTarget,
    commitRowStep,
    startOrContinueManualCount,
    commitManualCount,
    nextKeyForAdd,
    keysAfterDelete,
    undo,
    focusFieldTarget,
    focusReturnEdit,
  };
}
