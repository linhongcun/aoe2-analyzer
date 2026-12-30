/** 战略地图物理样本按 (map, size) 异步加载与防陈旧竞态 Hook（issue 2681 自 StrategyPage 拆出以守 500 行线）。 */
import { useEffect, useRef, useState } from 'react';
import { getLoadedMapModel, loadMapModel } from '../../data/mapModelsLoader';
import type { MapMatchSize, MapPhysicalModel } from '../../domain/mapModelTypes';
import type { StrategyMapId, StrategyTopicSlug } from '../../domain/strategyRoute';
import { handleDynamicImportError } from '../../shared/utils/chunkRecoveryBrowser';
import type { StrategyLoadStatus } from './strategyWorkbenchContract';

export function useStrategyModelLoader(
  activeMap: StrategyMapId,
  activeTopic: StrategyTopicSlug,
  activeSize: MapMatchSize,
  topicGenRef: React.MutableRefObject<number>,
) {
  const modelKey = `${activeMap}:${activeSize}`;
  const syncHit = getLoadedMapModel(activeMap, activeSize);
  const [modelState, setModelState] = useState<{ key: string; model: MapPhysicalModel | null; error: boolean }>(() => ({
    key: modelKey, model: syncHit ?? null, error: false,
  }));
  const [modelRetrySeq, setModelRetrySeq] = useState(0);
  const reqSeqRef = useRef(0);
  const activeTupleRef = useRef({ map: activeMap, topic: activeTopic, size: activeSize });

  useEffect(() => {
    activeTupleRef.current = { map: activeMap, topic: activeTopic, size: activeSize };
    const seq = ++reqSeqRef.current;
    const myGen = topicGenRef.current;
    const expected = { map: activeMap, topic: activeTopic, size: activeSize };
    if (syncHit) return;
    let alive = true;
    loadMapModel(activeMap, activeSize)
      .then((loaded) => {
        const cur = activeTupleRef.current;
        if (!alive || reqSeqRef.current !== seq || topicGenRef.current !== myGen) return;
        if (cur.map !== expected.map || cur.topic !== expected.topic || cur.size !== expected.size) return;
        setModelState({ key: modelKey, model: loaded, error: false });
      })
      .catch((err: unknown) => {
        if (!alive || reqSeqRef.current !== seq || topicGenRef.current !== myGen) return;
        handleDynamicImportError(err, () => {
          if (alive && reqSeqRef.current === seq) setModelState({ key: modelKey, model: null, error: true });
        }, { manual: modelRetrySeq > 0, shouldProceed: () => alive && reqSeqRef.current === seq });
      });
    return () => { alive = false; };
  }, [activeMap, activeTopic, activeSize, modelKey, syncHit, modelRetrySeq, topicGenRef]);

  const model = (modelState.key === modelKey ? modelState.model : null) ?? syncHit ?? null;
  const modelError = modelState.key === modelKey && modelState.error && !model;
  const modelStatus: StrategyLoadStatus = modelError ? 'error' : model ? 'ready' : 'loading';
  return { model, modelError, modelStatus, retryModel: () => setModelRetrySeq((n) => n + 1) };
}
