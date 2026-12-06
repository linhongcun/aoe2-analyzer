import { useCallback, useEffect, useState } from 'react';
import {
  loadEntityTimeline,
  loadTimelineVersions,
  resolveTimelineTarget,
  type TimelineEntityKind,
  type TimelineRecord,
  type TimelineVersionsMeta,
} from '../../data/entityTimelines';

export interface EntityTimelineState {
  readonly kind: TimelineEntityKind;
  readonly entityKey: string | undefined;
  readonly status: 'loading' | 'error' | 'ready';
  readonly record: TimelineRecord | null;
  readonly isSharedPage: boolean;
  readonly versions?: TimelineVersionsMeta | null;
  readonly retry: () => void;
}

interface TimelineResult {
  readonly kind: TimelineEntityKind;
  readonly key: string;
  readonly attempt: number;
  readonly record: TimelineRecord | null;
  readonly isSharedPage: boolean;
  readonly error: boolean;
}

interface RetryRequest {
  readonly kind: TimelineEntityKind;
  readonly key: string;
  readonly seq: number;
}

/** 按实体类型直接拉取对应更新日志分片；切换实体不串页，卸载后不回写状态。 */
export function useEntityTimeline(kind: TimelineEntityKind, entityKey: string | undefined): EntityTimelineState {
  const [retryReq, setRetryReq] = useState<RetryRequest | null>(null);
  const [result, setResult] = useState<TimelineResult | null>(null);
  const [versions, setVersions] = useState<TimelineVersionsMeta | null>(null);
  const attempt = retryReq && retryReq.kind === kind && retryReq.key === entityKey ? retryReq.seq : 0;

  useEffect(() => {
    if (!entityKey) return;
    let active = true;
    loadEntityTimeline(kind, attempt > 0).then(
      (shard) => {
        if (!active) return;
        const target = resolveTimelineTarget(kind, shard, entityKey);
        setResult({
          kind,
          key: entityKey,
          attempt,
          record: target?.record ?? null,
          isSharedPage: target?.isSharedPage ?? false,
          error: false,
        });
      },
      () => {
        if (!active) return;
        setResult({
          kind,
          key: entityKey,
          attempt,
          record: null,
          isSharedPage: false,
          error: true,
        });
      },
    );
    void loadTimelineVersions().then((meta) => {
      if (active) setVersions(meta);
    });
    return () => {
      active = false;
    };
  }, [kind, entityKey, attempt]);

  const retry = useCallback(() => {
    if (!entityKey) return;
    setRetryReq((prev) => ({
      kind,
      key: entityKey,
      seq: prev && prev.kind === kind && prev.key === entityKey ? prev.seq + 1 : 1,
    }));
  }, [kind, entityKey]);

  if (!entityKey) {
    return { kind, entityKey, status: 'ready', record: null, isSharedPage: false, versions: null, retry };
  }
  const matched = result !== null && result.kind === kind && result.key === entityKey && result.attempt === attempt;
  if (!matched) {
    return { kind, entityKey, status: 'loading', record: null, isSharedPage: false, versions, retry };
  }
  if (result.error) {
    return { kind, entityKey, status: 'error', record: null, isSharedPage: false, versions, retry };
  }
  return {
    kind,
    entityKey,
    status: 'ready',
    record: result.record,
    isSharedPage: result.isSharedPage,
    versions,
    retry,
  };
}
