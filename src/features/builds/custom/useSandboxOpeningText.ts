/** 「复制为文字」事实装配 Hook：只组合已求解时间线、里程碑与页头同源事实，不改模拟结果。 */
import { useMemo } from 'react';
import { civByEn } from '../../../data';
import { BUILD_MAP_TIER_LABELS } from '../../../domain/buildMapEnv';
import { formatBfTierLabelZh, formatMapSampleSourceZh, formatRevealBreakdownZh, resolveMapCalibrationSummary } from '../../../domain/mapCalibrationSummary';
import { findTimelineSeriesSampleAt, type BuildTimeline } from '../../../domain/buildSim';
import type { TimelineSeriesTrace } from '../../../domain/buildSimTimelineSeries';
import type { MapPhysicalModel } from '../../../domain/mapModel';
import { isWithinEffectiveWindow } from '../../../domain/sandboxReadingModel';
import type { SandboxOrderedStepItem } from '../../../domain/sandboxTimelineContract';
import { RES_ZH, summaryParts, type TimelineView } from '../timelineModel';
import type { CustomBuildDraft } from './customBuildCodec';
import { serializeOpeningPlan } from './serializeOpening';

export function useSandboxOpeningText({
  timeline,
  v,
  series,
  resultStatus,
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
  readonly resultStatus?: 'feasible' | 'infeasible' | 'no_legal_action' | 'invalid_goal';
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
    const topLabel = top
      ? top.type === 'resource_short'
        ? top.resource
          ? `等${RES_ZH[top.resource]}用时最多`
          : '等资源用时最多'
        : summaryParts(top, targetZh).reason
      : '';
    const bfCal = isBfTrial && mapModel ? resolveMapCalibrationSummary(mapModel) : null;
    const bfMapLabel = bfCal
      ? `黑森林 1v1 林道试算 · ${formatBfTierLabelZh(draft.tier, bfCal.canUseMultiSeedTiers)}\n${formatMapSampleSourceZh(bfCal)}\n${formatRevealBreakdownZh(bfCal)}`
      : '黑森林 1v1 林道试算';
    return serializeOpeningPlan({
      civZh: civByEn(draft.civ)?.zh ?? '通用文明',
      targetZh,
      openingTitle,
      resultStatus,
      mapLabel: isBfTrial ? bfMapLabel : mapModel ? `${mapModel.name} · ${BUILD_MAP_TIER_LABELS[draft.tier]}` : '通用地图',
      clickAgeAtSec: clickAt !== null && isWithinEffectiveWindow(clickAt, effectiveEndSec) ? clickAt : null,
      reachAgeAtSec: reachAt !== null && isWithinEffectiveWindow(reachAt, effectiveEndSec) ? reachAt : null,
      firstUnitAtSec: hasMilitaryLine ? firstCombatUnitAt : null,
      firstUnitZh: firstCombatUnitZh,
      hasMilitaryLine,
      effectiveEndSec,
      endAllocation: endSample ? [endSample.villagers.food, endSample.villagers.wood, endSample.villagers.gold, endSample.villagers.stone] : null,
      endVillagers: endSample ? endSample.aliveVillagers : null,
      endNonGatherers: endSample ? endSample.villagers.build + endSample.villagers.harassed + endSample.villagers.idle : 0,
      combatArmyDone: endSample?.combatArmyCount ?? 0,
      lastUnitAtSec: lastCombatUnitAt,
      bottleneck: top ? { label: topLabel, type: top.type, fromSec: top.from, totalSec: top.total ?? top.sec, stepNo: top.step + 1 } : null,
      isHunsNoHouse: Boolean(timeline.noHouses || goalCiv === 'Huns'),
      hasHorizonExtension: effectiveEndSec > series.landingEndSec + 0.05,
      patchBuild: __DATA_SOURCES__.patch.build,
      steps: orderedSteps,
    });
  }, [
    timeline,
    v,
    series,
    resultStatus,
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
