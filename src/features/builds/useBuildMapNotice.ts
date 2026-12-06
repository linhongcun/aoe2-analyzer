import { useState } from 'react';
import type { ResolvedBuildMapEnv } from '../../domain/buildMapEnv';
import type { BuildMapNotice } from './BuildMapEnvBar';

/**
 * 管理 #/builds 地图环境条的状态提示锁存：
 * 1) 已知未建模地图（如 map=arabia）锁存，避免自动求解首帧写回 URL 抹除横幅；
 * 2) 坏 map 参数（如 map=invalid）与 buildsInvalidMapNotice 锁存，避免自定义自动求解首帧 writeUrl 丢失路由 state 后提示瞬闪。
 */
export function useBuildMapNotice(mapEnv: ResolvedBuildMapEnv, cleanedMapNotice: string | null) {
  const [latchedUnmodeledNotice, setLatchedUnmodeledNotice] = useState<BuildMapNotice | null>(() =>
    mapEnv.kind === 'unmodeled_known' && mapEnv.notice ? { text: mapEnv.notice, catalogMap: mapEnv.unmodeledCatalogMap } : null,
  );
  const [prevUnmodeledId, setPrevUnmodeledId] = useState<string | null>(() =>
    mapEnv.kind === 'unmodeled_known' ? (mapEnv.unmodeledCatalogMap?.id ?? null) : null,
  );
  const incomingInvalidNotice = mapEnv.kind === 'unknown' ? mapEnv.notice : cleanedMapNotice;
  const [latchedInvalidMapNotice, setLatchedInvalidMapNotice] = useState<string | null>(() => incomingInvalidNotice ?? null);

  const currentUnmodeledId = mapEnv.kind === 'unmodeled_known' ? (mapEnv.unmodeledCatalogMap?.id ?? null) : null;
  if (currentUnmodeledId && currentUnmodeledId !== prevUnmodeledId) {
    setPrevUnmodeledId(currentUnmodeledId);
    if (mapEnv.notice) setLatchedUnmodeledNotice({ text: mapEnv.notice, catalogMap: mapEnv.unmodeledCatalogMap });
  } else if (latchedUnmodeledNotice && (mapEnv.kind === 'modeled' || mapEnv.kind === 'unknown' || Boolean(cleanedMapNotice))) {
    setLatchedUnmodeledNotice(null);
    setPrevUnmodeledId(null);
  }

  if (incomingInvalidNotice && incomingInvalidNotice !== latchedInvalidMapNotice) {
    setLatchedInvalidMapNotice(incomingInvalidNotice);
  } else if (latchedInvalidMapNotice && (mapEnv.kind === 'modeled' || mapEnv.kind === 'unmodeled_known')) {
    setLatchedInvalidMapNotice(null);
  }

  const clearUnmodeledNotice = () => {
    setLatchedUnmodeledNotice(null);
    setPrevUnmodeledId(null);
  };

  const clearAllMapNotices = () => {
    setLatchedUnmodeledNotice(null);
    setPrevUnmodeledId(null);
    setLatchedInvalidMapNotice(null);
  };

  const mapStatusNotice: BuildMapNotice | null =
    mapEnv.kind === 'unmodeled_known' && mapEnv.notice
      ? { text: mapEnv.notice, catalogMap: mapEnv.unmodeledCatalogMap }
      : (latchedUnmodeledNotice ??
        (mapEnv.kind === 'unknown' && mapEnv.notice
          ? { text: mapEnv.notice }
          : cleanedMapNotice
            ? { text: cleanedMapNotice }
            : latchedInvalidMapNotice
              ? { text: latchedInvalidMapNotice }
              : null));

  return { mapStatusNotice, clearUnmodeledNotice, clearAllMapNotices };
}
