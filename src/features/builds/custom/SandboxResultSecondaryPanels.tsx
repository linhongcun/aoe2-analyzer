/** 沙盘结果次级面板区：延展快照、黑森林试算、矿量核对、进阶节点、微调、骚扰回执与地图策略。 */
import { lazy, Suspense, type ReactNode } from 'react';
import type { Core } from '../../../data';
import type { BlackForestChokeStatus } from '../../../domain/blackForestTrial';
import type { BuildMineDepletionReport } from '../../../domain/buildMineDepletion';
import type { BuildTimeline } from '../../../domain/buildSim';
import { clampStrategyAge, isSandboxFullPlanMapModel } from '../../../domain/buildMapEnv';
import type { MapPhysicalModel } from '../../../domain/mapModel';
import type { CustomBuildOverrides as Overrides, CustomBuildPlanResult } from '../../../domain/customBuildPlanner';
import type { SandboxTimeSnapshot } from '../../../domain/sandboxSnapshot';
import { BuildMineDepletionCard } from '../BuildMineDepletionCard';
import { HarassmentReceiptStrip } from '../HarassmentReceiptStrip';
import { BlackForestTrialPanel } from './BlackForestTrialPanel';
import type { CustomBuildDraft } from './customBuildCodec';
import { CustomBuildOverrides } from './CustomBuildOverrides';
import type { BaselineRecommendations, PlannerContext } from './plannerAdapter';
import { SAXONS_UNMODELED_NOTE_ZH, WU_UNMODELED_NOTE_ZH } from '../../../domain/buildSimNotes';
import { ResultAdvancedNodes } from './ResultAdvancedNodes';
import { SandboxArenaCastleCompare } from './SandboxArenaCastleCompare';
import { SandboxHorizonSnapCard } from './SandboxResultFooter';

const LazySandboxMapStrategySlot = lazy(() => import('../strategy/SandboxMapStrategySlot'));

export interface SandboxResultSecondaryPanelsProps {
  readonly draft: CustomBuildDraft;
  readonly result: CustomBuildPlanResult;
  readonly baseline: CustomBuildPlanResult;
  readonly recommendations: BaselineRecommendations;
  readonly timeline: BuildTimeline;
  readonly core: Core;
  readonly ctx: PlannerContext;
  readonly horizonEndSnap: SandboxTimeSnapshot | null;
  readonly mapModel: MapPhysicalModel | null;
  readonly blackForestChoke: BlackForestChokeStatus | null;
  readonly mineReport: BuildMineDepletionReport | null;
  readonly depletedSteps:
    | {
        readonly goldStep: number | null;
        readonly stoneStep: number | null;
        readonly isOpenMap: boolean;
        readonly enclosedKind: MapPhysicalModel['topology']['enclosedKind'];
      }
    | undefined;
  readonly civZh: string;
  readonly goalCiv: string;
  readonly startScouts: number;
  readonly isBfTrial: boolean;
  readonly blocked: boolean;
  readonly isDirty: boolean;
  readonly resultGeneration?: number;
  readonly configKey?: string;
  readonly suppressAlert: boolean;
  readonly shareDescribed: string | undefined;
  readonly renderSnapshotActions?: (ctx: { atSec: number; snapshot: SandboxTimeSnapshot }) => ReactNode;
  readonly onOpenDuelEndpoint: (el: HTMLElement | null) => void;
  readonly updateOverrides: (patch: Partial<Overrides>, message?: string) => void;
  readonly resetOverrides: () => void;
  readonly onAddGoldRelocate?: () => void;
  readonly onRevealHarassment?: () => void;
  readonly onEdit?: () => void;
  readonly onApplyGoldRelocateStrategy?: (strategy: 'build_camp' | 'walk_tc') => void;
  readonly onApplyArenaBuyStone?: () => void;
}

const PINNED_UNMODELED_NOTES: ReadonlySet<string> = new Set([
  '契丹使用牧场而非普通农田，当前规划器按通用农田近似处理。',
  SAXONS_UNMODELED_NOTE_ZH,
  WU_UNMODELED_NOTE_ZH,
]);

export function SandboxResultSecondaryPanels(props: SandboxResultSecondaryPanelsProps) {
  const {
    draft,
    result,
    baseline,
    recommendations,
    timeline,
    core,
    ctx,
    horizonEndSnap,
    mapModel,
    blackForestChoke,
    mineReport,
    civZh,
    goalCiv,
    startScouts,
    isBfTrial,
    blocked,
    isDirty,
    resultGeneration = 0,
    configKey = '',
    suppressAlert,
    shareDescribed,
    renderSnapshotActions,
    onOpenDuelEndpoint,
    updateOverrides,
    resetOverrides,
    onAddGoldRelocate,
    onRevealHarassment,
    onEdit,
    onApplyGoldRelocateStrategy,
    onApplyArenaBuyStone,
  } = props;
  const isFullPlanMap = isSandboxFullPlanMapModel(mapModel);
  const pinnedNotes = result.feasibilityNotes.filter((x) => PINNED_UNMODELED_NOTES.has(x));
  const extraNotes = result.feasibilityNotes.filter((x) => !PINNED_UNMODELED_NOTES.has(x)).slice(0, 3);
  const visibleNotes = [...new Set([...pinnedNotes, ...extraNotes])];

  return (
    <>
      {horizonEndSnap && timeline.macroTrace && (
        <SandboxHorizonSnapCard
          horizonEndSnap={horizonEndSnap}
          timeline={timeline}
          core={core}
          result={result}
          ctx={ctx}
          resultGeneration={resultGeneration}
          configKey={configKey}
          isBfTrial={isBfTrial}
          blocked={blocked}
          shareDescribed={shareDescribed}
          renderSnapshotActions={renderSnapshotActions}
          onOpenDuelEndpoint={onOpenDuelEndpoint}
        />
      )}

      {isBfTrial && mapModel && blackForestChoke && (
        <BlackForestTrialPanel model={mapModel} choke={blackForestChoke} deerCount={draft.deer} civZh={civZh} />
      )}
      {mineReport && <BuildMineDepletionCard report={mineReport} tier={draft.tier} allowExtrapolation />}
      <ResultAdvancedNodes result={result} timeline={timeline} core={core} />
      <SandboxArenaCastleCompare
        draft={draft}
        result={result}
        timeline={timeline}
        ctx={ctx}
        resultGeneration={resultGeneration}
        configKey={configKey}
        blocked={blocked}
        onApplyBuyStone={onApplyArenaBuyStone}
        onReturnConfig={onEdit}
      />
      {visibleNotes.length > 0 && (
        <ol className="cbo-turning ds-grid-sm" data-testid="cbo-feasibility-notes">
          {visibleNotes.map((x) => (
            <li key={x}>{x}</li>
          ))}
        </ol>
      )}
      <CustomBuildOverrides
        draft={draft}
        result={result}
        baseline={baseline}
        recommendations={recommendations}
        disabled={isDirty}
        updateOverrides={updateOverrides}
        resetOverrides={resetOverrides}
      />
      {timeline.harassmentReport && (
        <HarassmentReceiptStrip
          report={timeline.harassmentReport}
          replayedLockedBaseline={Boolean(result.replayedLockedBaseline)}
          ctx={ctx}
          result={result}
          timeline={timeline}
          resultGeneration={resultGeneration}
          configKey={configKey}
          blocked={blocked}
          onApplyGoldRelocateStrategy={onApplyGoldRelocateStrategy}
          onReturnConfig={onRevealHarassment}
        />
      )}
      {isFullPlanMap && mapModel && (
        <Suspense fallback={<div className="sbx-ms-skeleton" role="status" aria-label="正在加载地图策略摘要" />}>
          <LazySandboxMapStrategySlot
            model={mapModel}
            core={core}
            trees={ctx.trees}
            civ={goalCiv}
            tier={draft.tier}
            herd={draft.herd}
            planTargetAge={clampStrategyAge(draft.targetAge)}
            startingScoutCount={startScouts}
            suppressAlert={suppressAlert || result.status !== 'feasible'}
            hasInvalidHarassment={false}
            harassmentEvents={draft.harassmentEvents}
            onAddGoldRelocate={onAddGoldRelocate}
            onRevealHarassment={onRevealHarassment}
          />
        </Suspense>
      )}
    </>
  );
}
