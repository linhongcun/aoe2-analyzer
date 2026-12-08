/**
 * 经典时间线页（BuildTimelineView）外部骚扰状态与 URL ev 参数管理 hook（issue 1954 / issue 2004）。
 * 采用 3 选预设适配器 decodePresetHarassmentParam，渲染期派生锁存容错提示（零 useEffect setState，
 * 纯非法 ev= 静默清为 null 后不闪灭），并暴露 clearNotices 供恢复默认清锁。
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { HarassmentEvent, HarassmentMapGoldDefaults } from '../../domain/buildHarassmentTypes';
import { encodeHarassmentParam, extractMapGoldRelocateDefaults } from '../../domain/buildHarassment';
import { sandboxClassicAbPath } from '../../domain/buildRoute';
import type { DistanceTier, MapPhysicalModel } from '../../domain/mapModelTypes';
import { decodePresetHarassmentParam } from './harassmentPresets';

export interface TimelineHarassmentState {
  readonly events: readonly HarassmentEvent[];
  readonly notices: readonly string[];
  readonly mapGoldDefaults: HarassmentMapGoldDefaults | undefined;
  readonly hasInvalidDraft: boolean;
  readonly setHasInvalidDraft: (invalid: boolean) => void;
  readonly clearNotices: () => void;
  readonly updateEvents: (next: HarassmentEvent[]) => void;
  readonly compareBaselineAbPath: string;
}

export function useTimelineHarassment({
  sp,
  boId,
  civ,
  mapModel,
  tier,
  dist,
  house,
  setParam,
}: {
  sp: URLSearchParams;
  boId: string;
  civ: string;
  mapModel: MapPhysicalModel | null;
  tier: DistanceTier;
  dist: number;
  house: boolean;
  setParam: (key: string, value: string | null) => void;
}): TimelineHarassmentState {
  const mapGoldDefaults = useMemo(() => extractMapGoldRelocateDefaults(mapModel, tier), [mapModel, tier]);
  const rawEv = sp.get('ev');
  const normRawEv = rawEv ?? '';
  const decoded = useMemo(() => decodePresetHarassmentParam(rawEv), [rawEv]);

  const [latched, setLatched] = useState<{
    readonly boId: string;
    readonly cleanEv: string;
    readonly notices: readonly string[];
  } | null>(null);

  if (
    decoded.shouldCleanUrl &&
    (latched?.boId !== boId || latched.cleanEv !== decoded.cleanEncoded || latched.notices.join('|') !== decoded.notices.join('|'))
  ) {
    setLatched({ boId, cleanEv: decoded.cleanEncoded, notices: decoded.notices });
  } else if (latched && (latched.boId !== boId || (!decoded.shouldCleanUrl && normRawEv !== latched.cleanEv))) {
    setLatched(null);
  }

  useEffect(() => {
    if (!decoded.shouldCleanUrl) return;
    setParam('ev', decoded.cleanEncoded || null);
  }, [rawEv, decoded.shouldCleanUrl, decoded.cleanEncoded, setParam]);

  const setHasInvalidDraft = useCallback(() => undefined, []);
  const clearNotices = useCallback(() => setLatched(null), []);

  const updateEvents = useCallback(
    (next: HarassmentEvent[]) => {
      setLatched(null);
      const encoded = encodeHarassmentParam(next);
      setParam('ev', encoded || null);
    },
    [setParam],
  );

  const compareBaselineAbPath = useMemo(() => {
    const encoded = encodeHarassmentParam(decoded.events);
    return sandboxClassicAbPath({
      boId,
      civ: civ || undefined,
      mapId: mapModel?.mapId ?? null,
      tier,
      dist,
      house,
      ev: null,
      bEv: encoded || null,
    });
  }, [boId, civ, mapModel?.mapId, tier, dist, house, decoded.events]);

  const notices =
    decoded.notices.length > 0
      ? decoded.notices
      : latched && latched.boId === boId && normRawEv === latched.cleanEv
        ? latched.notices
        : [];

  return {
    events: decoded.events,
    notices,
    mapGoldDefaults,
    hasInvalidDraft: false,
    setHasInvalidDraft,
    clearNotices,
    updateEvents,
    compareBaselineAbPath,
  };
}
