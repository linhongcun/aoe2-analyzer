/**
 * 沙盘历史条目有界 LRU 快照仓（issue 2620）。
 * 按 (location.key, search) 隔离编辑态草稿、旧方案引用、按 configKey 匹配的阅读状态与冷载取消意图，
 * 与默认基准单槽缓存完全隔离。
 */
import type { SandboxPlaybackRate, SandboxReadingTab, SandboxStepFilter } from '../../../domain/sandboxTimelineContract';
import { cloneCustomBuildDraft, type CustomBuildDraft } from './customBuildCodec';

export type SandboxResolvedBundleRef =
  | null
  | {
      readonly kind: 'plan';
      readonly isDefaultPreview: boolean;
      readonly bundleDraft: CustomBuildDraft;
      readonly trialKind: 'bf_1v1' | null;
    }
  | { readonly kind: 'nomad_trial'; readonly bundleDraft: CustomBuildDraft };

export interface SandboxHistoryReadingState {
  readonly configKey: string;
  readonly currentTenth: number;
  readonly rate: SandboxPlaybackRate;
  readonly activeTab: SandboxReadingTab;
  readonly selectedStepIndex: number | null;
  readonly filter: SandboxStepFilter;
}

export interface SandboxHistoryEntrySnapshot {
  readonly key: string;
  readonly search: string;
  readonly draft: CustomBuildDraft;
  readonly editingPlan: boolean;
  readonly cancelledAutoPreview: boolean;
  readonly resolvedBundleRef: SandboxResolvedBundleRef;
  readonly reading: SandboxHistoryReadingState | null;
}

const MAX_HISTORY_ENTRIES = 24;
const historyMap = new Map<string, SandboxHistoryEntrySnapshot>();
const pendingCancelByKey = new Set<string>();
let pendingLegacyCancel = false;

function cloneBundleRef(ref: SandboxResolvedBundleRef): SandboxResolvedBundleRef {
  if (!ref) return null;
  return { ...ref, bundleDraft: cloneCustomBuildDraft(ref.bundleDraft) };
}

function touchEntry(key: string, entry: SandboxHistoryEntrySnapshot): void {
  if (historyMap.has(key)) historyMap.delete(key);
  historyMap.set(key, entry);
  while (historyMap.size > MAX_HISTORY_ENTRIES) {
    const oldest = historyMap.keys().next().value;
    if (oldest !== undefined) historyMap.delete(oldest);
    else break;
  }
}

export function readSandboxHistoryEntry(key: string, search: string): SandboxHistoryEntrySnapshot | null {
  const entry = historyMap.get(key);
  if (!entry || entry.search !== search) return null;
  return {
    ...entry,
    draft: cloneCustomBuildDraft(entry.draft),
    resolvedBundleRef: cloneBundleRef(entry.resolvedBundleRef),
    reading: entry.reading ? { ...entry.reading } : null,
  };
}

export function writeSandboxHistoryEntry(entry: SandboxHistoryEntrySnapshot): void {
  touchEntry(entry.key, {
    ...entry,
    draft: cloneCustomBuildDraft(entry.draft),
    resolvedBundleRef: cloneBundleRef(entry.resolvedBundleRef),
    reading: entry.reading ? { ...entry.reading } : null,
  });
}

export function migrateSandboxHistoryKey(fromKey: string, toKey: string, toSearch: string): void {
  if (fromKey === toKey) {
    const cur = historyMap.get(fromKey);
    if (cur) touchEntry(fromKey, { ...cur, search: toSearch });
    return;
  }
  const existing = historyMap.get(fromKey);
  if (existing) {
    historyMap.delete(fromKey);
    touchEntry(toKey, { ...existing, key: toKey, search: toSearch });
  }
  if (pendingCancelByKey.has(fromKey)) {
    pendingCancelByKey.delete(fromKey);
    pendingCancelByKey.add(toKey);
  }
}

export function markSandboxAutoPreviewCancelled(key: string, forPendingLegacyClean = false): void {
  pendingCancelByKey.add(key);
  if (forPendingLegacyClean) pendingLegacyCancel = true;
}

export function forwardPendingLegacyAutoPreviewCancel(toKey: string): void {
  if (!pendingLegacyCancel) return;
  pendingLegacyCancel = false;
  pendingCancelByKey.add(toKey);
}

export function isSandboxAutoPreviewCancelled(key: string): boolean {
  return pendingCancelByKey.has(key);
}

export function consumeSandboxAutoPreviewCancelled(key: string): boolean {
  const hit = pendingCancelByKey.has(key);
  if (hit) pendingCancelByKey.delete(key);
  return hit;
}

export function resetSandboxHistoryStoreForTest(): void {
  historyMap.clear();
  pendingCancelByKey.clear();
  pendingLegacyCancel = false;
}
