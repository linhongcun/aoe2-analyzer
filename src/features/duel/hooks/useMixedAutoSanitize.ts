/** 混编模式外部链接自动清理副作用：清理不合法建筑/圣物/友伤/随机种子/环境，并在 bPending 时保持省略 mb。 */
import { useEffect, type MutableRefObject } from 'react';
import type { SetURLSearchParams } from 'react-router-dom';
import type { Core } from '../../../data';
import { encodeMixedDuel, type MixedDuelInput } from '../../../domain/mixedDuelParams';
import type { Trees } from '../../../domain/types';
import { sanitizeMixedDuelBuildings } from '../logic/mixedBuildingsSanitize';
import { stripIneligibleMixedRelics } from '../logic/mixedDuel';

export function useMixedAutoSanitize({
  pureEntry,
  protocolErrorCount,
  legacy,
  dataMismatch,
  bPending,
  raw,
  input,
  sanitizedPositions,
  replacedPositions,
  rawRelicsDirty,
  rawBuildingsDirty,
  rawTeamDirty,
  rawSeedDirty,
  rawFfDirty,
  rawEnvDirty,
  canCompute,
  mixedHasModeledSplash,
  core,
  trees,
  loadError,
  lastSelfWrittenRawRef,
  setParams,
}: {
  pureEntry: boolean;
  protocolErrorCount: number;
  legacy: boolean;
  dataMismatch: boolean;
  bPending: boolean;
  raw: string;
  input: MixedDuelInput;
  sanitizedPositions: readonly string[];
  replacedPositions: readonly string[];
  rawRelicsDirty: boolean;
  rawBuildingsDirty: boolean;
  rawTeamDirty: boolean;
  rawSeedDirty: boolean;
  rawFfDirty: boolean;
  rawEnvDirty: boolean;
  canCompute: boolean;
  mixedHasModeledSplash: boolean;
  core: Core | null;
  trees: Trees | null;
  loadError: boolean;
  lastSelfWrittenRawRef: MutableRefObject<string | null>;
  setParams: SetURLSearchParams;
}): void {
  useEffect(() => {
    if (pureEntry || protocolErrorCount || legacy || dataMismatch) return;
    const needsCore =
      rawRelicsDirty ||
      rawBuildingsDirty ||
      Boolean(input.a.relics) ||
      Boolean(input.b.relics) ||
      Boolean(input.a.buildings?.length) ||
      Boolean(input.b.buildings?.length) ||
      input.friendlyFire === false;
    if (needsCore && (!core || !trees) && !loadError) return;
    const isExternalLoad = raw !== lastSelfWrittenRawRef.current;
    const bldgClean = isExternalLoad && core && trees ? sanitizeMixedDuelBuildings({ core, trees }, input) : { input, changed: false };
    const baseInput = bldgClean.input;
    const nextA = core ? stripIneligibleMixedRelics(core, baseInput.a) : baseInput.a;
    const nextB = core ? stripIneligibleMixedRelics(core, baseInput.b) : baseInput.b;
    const stripFf = baseInput.friendlyFire === false && canCompute && !mixedHasModeledSplash;
    const nextFf = stripFf ? undefined : baseInput.friendlyFire;
    const buildingsCleaned = rawBuildingsDirty || bldgClean.changed;
    if (
      !sanitizedPositions.length &&
      !rawRelicsDirty &&
      !buildingsCleaned &&
      !rawSeedDirty &&
      !rawFfDirty &&
      !rawEnvDirty &&
      !stripFf &&
      nextA.relics === baseInput.a.relics &&
      nextB.relics === baseInput.b.relics &&
      !rawTeamDirty
    ) {
      return;
    }
    const encoded = encodeMixedDuel(
      {
        ...baseInput,
        a: nextA,
        b: nextB,
        ...(nextFf === false ? { friendlyFire: false as const } : { friendlyFire: undefined }),
      },
      { omitB: bPending },
    );
    lastSelfWrittenRawRef.current = encoded.toString();
    const stateObj: Record<string, unknown> = {};
    if (replacedPositions.length) stateObj.duelMixedUnitReplaced = replacedPositions;
    if (buildingsCleaned) stateObj.duelMixedBuildingsCleaned = true;
    setParams(encoded, { replace: true, ...(Object.keys(stateObj).length ? { state: stateObj } : {}) });
  }, [
    sanitizedPositions,
    input,
    raw,
    rawRelicsDirty,
    rawBuildingsDirty,
    rawTeamDirty,
    rawSeedDirty,
    rawFfDirty,
    rawEnvDirty,
    canCompute,
    mixedHasModeledSplash,
    core,
    trees,
    loadError,
    protocolErrorCount,
    legacy,
    dataMismatch,
    bPending,
    setParams,
    replacedPositions,
    pureEntry,
    lastSelfWrittenRawRef,
  ]);
}
