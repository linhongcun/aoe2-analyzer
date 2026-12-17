/** 「复制为文字」事实装配 Hook：只组合已求解时间线、里程碑与页头同源事实，不改模拟结果。 */
import { useMemo } from 'react';
import { civByEn } from '../../../data';
import { BUILD_MAP_TIER_LABELS } from '../../../domain/buildMapEnv';
import { findTimelineSeriesSampleAt, type BuildTimeline } from '../../../domain/buildSim';
import type { TimelineSeriesTrace } from '../../../domain/buildSimTimelineSeries';
import type { MapPhysicalModel } from '../../../domain/mapModel';
import { isWithinEffectiveWindow } from '../../../domain/sandboxReadingModel';
import type { SandboxOrderedStepItem } from '../../../domain/sandboxTimelineContract';
import { summaryParts, type TimelineView } from '../timelineModel';
import type { CustomBuildDraft } from './customBuildCodec';
import { serializeOpeningPlan } from './serializeOpening';

export function useSandboxOpeningText({
  timeline,
  v,
  series,
  effectiveEndSec,
  clickAt,
  reachAt,
  draft,
  targetZh,
  openingTitle,
  isBfTrial,
  mapModel,
  firstCombatUnitAt,
  firstCombatUnitZh,
  hasMilitaryLine,
  lastCombatUnitAt,
  goalCiv,
  orderedSteps,
}: {
  readonly timeline: BuildTimeline | null;
  readonly v: TimelineView | null;
  readonly series: TimelineSeriesTrace | null | undefined;
  readonly effectiveEndSec: number;
  readonly clickAt: number | null;
  readonly reachAt: number | null;
  readonly draft: CustomBuildDraft;
  readonly targetZh: string;
  readonly openingTitle: string;
  readonly isBfTrial: boolean;
  readonly mapModel: MapPhysicalModel | null;
  readonly firstCombatUnitAt: number | null;
  readonly firstCombatUnitZh: string | null;
  readonly hasMilitaryLine: boolean;
  readonly lastCombatUnitAt: number | null;
  readonly goalCiv: string;
  readonly orderedSteps: readonly SandboxOrderedStepItem[];
}): string {
  return useMemo(() => {
    if (!timeline || !v || !series) return '';
    const endSample = findTimelineSeriesSampleAt(series.samples, effectiveEndSec);
    const top = v.top;
    const topLabel = top ? summaryParts(top, targetZh).reason : '';
    return serializeOpeningPlan({
      civZh: civByEn(draft.civ)?.zh ?? '通用文明',
      targetZh,
      openingTitle,
      mapLabel: isBfTrial ? '黑森林 1v1 单局样本试算 · 单局中位' : mapModel ? `${mapModel.name} · ${BUILD_MAP_TIER_LABELS[draft.tier]}` : '通用地图',
      clickAgeAtSec: clickAt !== null && isWithinEffectiveWindow(clickAt, effectiveEndSec) ? clickAt : null,
      reachAgeAtSec: reachAt !== null && isWithinEffectiveWindow(reachAt, effectiveEndSec) ? reachAt : null,
      firstUnitAtSec: hasMilitaryLine ? firstCombatUnitAt : null,
      firstUnitZh: firstCombatUnitZh,
      hasMilitaryLine,
      effectiveEndSec,
      endAllocation: endSample ? [endSample.villagers.food, endSample.villagers.wood, endSample.villagers.gold, endSample.villagers.stone] : [0, 0, 0, 0],
      endVillagers: endSample?.aliveVillagers ?? 0,
      endNonGatherers: endSample ? endSample.villagers.build + endSample.villagers.harassed + endSample.villagers.idle : 0,
      combatArmyDone: endSample?.combatArmyCount ?? 0,
      lastUnitAtSec: lastCombatUnitAt,
      bottleneck: top ? { label: topLabel, totalSec: top.total ?? null, stepNo: top.step + 1 } : null,
      isHunsNoHouse: Boolean(timeline.noHouses || goalCiv === 'Huns'),
      hasHorizonExtension: effectiveEndSec > series.landingEndSec + 0.05,
      patchBuild: __DATA_SOURCES__.patch.build,
      steps: orderedSteps,
    });
  }, [
    timeline,
    v,
    series,
    effectiveEndSec,
    clickAt,
    reachAt,
    draft,
    targetZh,
    openingTitle,
    isBfTrial,
    mapModel,
    firstCombatUnitAt,
    firstCombatUnitZh,
    hasMilitaryLine,
    lastCombatUnitAt,
    goalCiv,
    orderedSteps,
  ]);
}
