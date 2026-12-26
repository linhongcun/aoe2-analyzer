import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { quoteFrontlineSpend } from '../../domain/frontlineBuildings';
import { calculateProduction, encodeProduction, type ProductionConfig, type ProductionContext } from '../../domain/production';
import type { ProductionEditAction } from '../../domain/productionSupplyCodec';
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

export interface ProductionFieldJumpTarget { id: string; label: string; inSupply?: boolean; }

let rowKeySeq = 0;
const nextRowKey = () => `prod-row-${++rowKeySeq}`;
const makeFreshRowKeys = (count: number) => Array.from({ length: count }, nextRowKey);

function focusElementSafely(el: HTMLElement | null) {
  if (!el) return;
  const reduced = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  el.scrollIntoView({ block: 'center', behavior: reduced ? 'auto' : 'smooth' });
  el.focus({ preventScroll: true });
}

function resolveControlElement(index: number, control: ProductionControlKind): HTMLElement | null {
  if (control === 'add') return document.getElementById('production-add-row');
  if (control === 'unit' || control === 'building') return document.getElementById(`production-${control}-${index}`);
  const input = document.getElementById(`production-count-${index}`);
  if (control === 'count-input') return input;
  const buttons = input?.closest('.qty-stepper')?.querySelectorAll<HTMLButtonElement>('.qty-stepper-btn');
  const btn = control === 'count-dec' ? buttons?.[0] : buttons?.[1];
  return btn && !btn.disabled ? btn : input;
}

export function useProductionStepHistory({
  ctx, config, locationSearch, locationKey, navigationType, linkErrors, relicData, relicBlocked, encodeSearch, onRestoreUndo, onExpandSupply,
}: {
  ctx: ProductionContext;
  config: ProductionConfig;
  locationSearch: string;
  locationKey: string;
  navigationType: string;
  linkErrors: readonly string[];
  relicData: RelicIncomeData | null;
  relicBlocked: boolean;
  encodeSearch?: (nextConfig: ProductionConfig, action: ProductionEditAction) => string;
  onRestoreUndo: (prevConfig: ProductionConfig, prevSearch: string) => void;
  onExpandSupply: () => void;
}) {
  const [rowKeysState, setRowKeysState] = useState(() => ({ search: locationSearch, keys: makeFreshRowKeys(config.rows.length) }));
  const [lastStep, setLastStep] = useState<ProductionStepRecord | null>(null);
  const [typingSearch, setTypingSearch] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState('');

  const lastAnnouncementRef = useRef('');
  const lastEditTargetRef = useRef<ProductionFocusTarget | null>(null);
  const controlledSearchRef = useRef<string | null>(null);
  const pendingManualRef = useRef<PendingManualEdit | null>(null);
  const prevNavRef = useRef({ key: locationKey, search: locationSearch });
  const latestRef = useRef({ config, search: locationSearch, linkErrors, relicData, relicBlocked });

  useEffect(() => { latestRef.current = { config, search: locationSearch, linkErrors, relicData, relicBlocked }; });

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
      setRowKeysState({ search: locationSearch, keys: makeFreshRowKeys(latestRef.current.config.rows.length) });
    }
  }, [locationKey, locationSearch, navigationType]);

  const emitAnnouncement = useCallback((text: string) => {
    if (!text || lastAnnouncementRef.current === text) return;
    lastAnnouncementRef.current = text;
    setAnnouncement(text);
  }, []);

  const effectiveRowKeys = useMemo(
    () => (rowKeysState.keys.length === config.rows.length ? rowKeysState.keys : config.rows.map((_, i) => `prod-fallback-${i}`)),
    [rowKeysState.keys, config.rows],
  );
  const markControlledSearch = useCallback((search: string) => { controlledSearchRef.current = search; }, []);

  const clearHistory = useCallback((nextSearch?: string, nextRowCount?: number) => {
    pendingManualRef.current = null;
    setTypingSearch(null);
    setLastStep(null);
    if (nextRowCount !== undefined) setRowKeysState({ search: nextSearch ?? latestRef.current.search, keys: makeFreshRowKeys(nextRowCount) });
  }, []);

  const recordFocusTarget = useCallback((rowIndex: number, control: ProductionControlKind, keysSnapshot?: string[]) => {
    const keys = keysSnapshot ?? effectiveRowKeys;
    lastEditTargetRef.current = { rowKey: keys[rowIndex] ?? null, rowIndex, control };
  }, [effectiveRowKeys]);

  const recordStepIfValid = useCallback((record: ProductionStepRecord, prevConfig: ProductionConfig, nextConfig: ProductionConfig) => {
    const { linkErrors: le, relicBlocked: rb, relicData: rd } = latestRef.current;
    const valid = (c: ProductionConfig) => {
      if (le.length > 0 || rb) return false;
      const fq = quoteFrontlineSpend(ctx, c);
      return calculateProduction(ctx, c, { relicData: rd, ...(fq ? { frontline: fq } : {}) }).errors.length === 0;
    };
    if (valid(prevConfig) && valid(nextConfig)) {
      setLastStep(record);
      const diff = computeProductionStepDiff(ctx, record, nextConfig, rd, rb);
      if (diff) emitAnnouncement(diff.announcement);
    } else {
      setLastStep(null);
    }
  }, [ctx, emitAnnouncement]);

  const encodeRowSearch = useCallback(
    (nextConfig: ProductionConfig) => (encodeSearch ? encodeSearch(nextConfig, { kind: 'rows-edit' }) : '?' + encodeProduction(nextConfig)),
    [encodeSearch],
  );

  const commitRowStep = useCallback((args: {
    kind: ProductionStepKind; rowIndex: number; prevConfig: ProductionConfig; nextConfig: ProductionConfig;
    nextRowKeys: string[]; focusAfterUndo: ProductionFocusTarget; nextEditTarget: ProductionFocusTarget;
  }) => {
    const { kind, rowIndex, prevConfig, nextConfig, nextRowKeys, focusAfterUndo, nextEditTarget } = args;
    const nextSearch = encodeRowSearch(nextConfig);
    markControlledSearch(nextSearch);
    pendingManualRef.current = null;
    setTypingSearch(null);
    setRowKeysState({ search: nextSearch, keys: nextRowKeys });
    lastEditTargetRef.current = nextEditTarget;
    recordStepIfValid({
      kind, rowIndex, rowKey: nextRowKeys[rowIndex] ?? effectiveRowKeys[rowIndex] ?? null,
      prevSearch: latestRef.current.search, prevConfig: cloneProductionConfig(prevConfig), prevRowKeys: [...effectiveRowKeys],
      afterSearch: nextSearch, afterConfig: cloneProductionConfig(nextConfig), focusAfterUndo,
    }, prevConfig, nextConfig);
  }, [effectiveRowKeys, encodeRowSearch, markControlledSearch, recordStepIfValid]);

  const startOrContinueManualCount = useCallback((rowIndex: number, nextConfig: ProductionConfig) => {
    const nextSearch = encodeRowSearch(nextConfig);
    markControlledSearch(nextSearch);
    const rowKey = effectiveRowKeys[rowIndex] ?? `prod-row-${rowIndex}`;
    lastEditTargetRef.current = { rowKey, rowIndex, control: 'count-input' };
    if (!pendingManualRef.current || pendingManualRef.current.rowIndex !== rowIndex) {
      pendingManualRef.current = {
        rowIndex, rowKey, prevSearch: latestRef.current.search,
        prevConfig: cloneProductionConfig(latestRef.current.config), prevRowKeys: [...effectiveRowKeys],
        prevCount: latestRef.current.config.rows[rowIndex]?.count ?? '',
      };
    }
    setTypingSearch(nextSearch);
  }, [effectiveRowKeys, encodeRowSearch, markControlledSearch]);

  const commitManualCount = useCallback((rowIndex: number) => {
    const pending = pendingManualRef.current;
    if (!pending || pending.rowIndex !== rowIndex) return;
    pendingManualRef.current = null;
    setTypingSearch(null);
    const current = latestRef.current.config;
    if ((current.rows[rowIndex]?.count ?? '') === pending.prevCount) return;
    recordStepIfValid({
      kind: 'count', rowIndex, rowKey: pending.rowKey, prevSearch: pending.prevSearch, prevConfig: pending.prevConfig,
      prevRowKeys: pending.prevRowKeys, afterSearch: latestRef.current.search, afterConfig: cloneProductionConfig(current),
      focusAfterUndo: { rowKey: pending.rowKey, rowIndex, control: 'count-input' },
    }, pending.prevConfig, current);
  }, [recordStepIfValid]);

  const nextKeyForAdd = useCallback(() => [...effectiveRowKeys, nextRowKey()], [effectiveRowKeys]);
  const keysAfterDelete = useCallback((index: number) => effectiveRowKeys.filter((_, i) => i !== index), [effectiveRowKeys]);

  const stepDiff = useMemo(
    () => (typingSearch !== null || linkErrors.length > 0 ? null : computeProductionStepDiff(ctx, lastStep, config, relicData, relicBlocked)),
    [ctx, lastStep, config, relicData, relicBlocked, typingSearch, linkErrors.length],
  );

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
    const targetIndex = record.focusAfterUndo.rowKey !== null ? Math.max(0, record.prevRowKeys.indexOf(record.focusAfterUndo.rowKey)) : record.focusAfterUndo.rowIndex;
    requestAnimationFrame(() => focusElementSafely(resolveControlElement(targetIndex, record.focusAfterUndo.control) ?? document.getElementById('production-add-row')));
  }, [emitAnnouncement, lastStep, markControlledSearch, onRestoreUndo]);

  const focusFieldTarget = useCallback((target: ProductionFieldJumpTarget) => {
    if (target.inSupply) onExpandSupply();
    requestAnimationFrame(() => requestAnimationFrame(() => focusElementSafely(document.getElementById(target.id))));
  }, [onExpandSupply]);

  const focusReturnEdit = useCallback((errorTargets: readonly ProductionFieldJumpTarget[]) => {
    if (errorTargets.length > 0) { focusFieldTarget(errorTargets[0]!); return; }
    if (config.rows.length === 0) { focusElementSafely(document.getElementById('production-add-row')); return; }
    const saved = lastEditTargetRef.current;
    let targetIdx = 0;
    let control: ProductionControlKind = 'count-input';
    if (saved) {
      const byKey = saved.rowKey ? effectiveRowKeys.indexOf(saved.rowKey) : -1;
      if (byKey >= 0) { targetIdx = byKey; control = saved.control; }
      else { targetIdx = Math.min(Math.max(0, saved.rowIndex), config.rows.length - 1); control = 'unit'; }
    }
    focusElementSafely(resolveControlElement(targetIdx, control) ?? document.getElementById('production-count-0') ?? document.getElementById('production-add-row'));
  }, [config.rows.length, effectiveRowKeys, focusFieldTarget]);

  return {
    rowKeys: effectiveRowKeys, stepDiff, announcement, emitAnnouncement, markControlledSearch, clearHistory,
    recordFocusTarget, commitRowStep, startOrContinueManualCount, commitManualCount, nextKeyForAdd, keysAfterDelete,
    undo, focusFieldTarget, focusReturnEdit,
  };
}
