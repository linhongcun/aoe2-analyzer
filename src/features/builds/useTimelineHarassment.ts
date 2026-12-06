/**
 * 经典时间线页（BuildTimelineView）外部骚扰状态与 URL ev 参数管理 hook（issue 1954）。
 * 从 BuildTimelineView 抽离以守住 ESLint 单文件行数阈值（<= 520 行）。
 */
import { useCallback, useMemo, useState } from 'react';
import type { HarassmentEvent, HarassmentMapGoldDefaults } from '../../domain/buildHarassmentTypes';
import {
  decodeHarassmentParam,
  encodeHarassmentParam,
  extractMapGoldRelocateDefaults,
} from '../../domain/buildHarassment';
import { sandboxClassicAbPath } from '../../domain/buildRoute';
import type { DistanceTier, MapPhysicalModel } from '../../domain/mapModelTypes';

export interface TimelineHarassmentState {
  readonly events: readonly HarassmentEvent[];
  readonly notices: readonly string[];
  readonly mapGoldDefaults: HarassmentMapGoldDefaults | undefined;
  readonly hasInvalidDraft: boolean;
  readonly setHasInvalidDraft: (invalid: boolean) => void;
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
  const [hasInvalidDraft, setHasInvalidDraft] = useState(false);

  const mapGoldDefaults = useMemo(
    () => extractMapGoldRelocateDefaults(mapModel, tier),
    [mapModel, tier],
  );
  const supportsThirdGold = mapGoldDefaults?.thirdGoldToTcTiles != null;
  const rawEv = sp.get('ev');

  const decoded = useMemo(
    () => decodeHarassmentParam(rawEv, { supportsThirdGold }),
    [rawEv, supportsThirdGold],
  );

  const updateEvents = useCallback(
    (next: HarassmentEvent[]) => {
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

  return {
    events: decoded.events,
    notices: decoded.notices,
    mapGoldDefaults,
    hasInvalidDraft,
    setHasInvalidDraft,
    updateEvents,
    compareBaselineAbPath,
  };
}
