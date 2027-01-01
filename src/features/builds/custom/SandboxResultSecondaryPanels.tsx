/** 沙盘结果次级面板区：延展快照、黑森林试算、矿量核对、进阶节点、微调、纯骚扰回执与地图策略（issue 2620）。 */
import { lazy, Suspense, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { civByEn, type Core } from '../../../data';
import type { BlackForestChokeStatus } from '../../../domain/blackForestTrial';
import type { BuildMineDepletionReport } from '../../../domain/buildMineDepletion';
import type { BuildTimeline } from '../../../domain/buildSim';
import { clampStrategyAge, isSandboxFullPlanMapModel } from '../../../domain/buildMapEnv';
import { SAXONS_UNMODELED_NOTE_ZH, WU_UNMODELED_NOTE_ZH } from '../../../domain/buildSimNotes';
import type { CustomBuildOverrides as Overrides, CustomBuildPlanResult } from '../../../domain/customBuildPlanner';
import type { MapPhysicalModel } from '../../../domain/mapModel';
import type { SandboxTimeSnapshot } from '../../../domain/sandboxSnapshot';
import { BuildMineDepletionCard } from '../BuildMineDepletionCard';
import { HarassmentReceiptStrip } from '../HarassmentReceiptStrip';
import { BlackForestTrialPanelSlot } from './BlackForestTrialPanelSlot';
import type { CustomBuildDraft } from './customBuildCodec';
import { CustomBuildOverrides } from './CustomBuildOverrides';
import type { BaselineRecommendations, PlannerContext } from './plannerAdapter';
import { ResultAdvancedNodes } from './ResultAdvancedNodes';
import { SandboxHorizonSnapCard } from './SandboxResultFooter';
import { Icon } from '../../../shared/ui/Icon';

const LazySandboxMapStrategySlot = lazy(() => import('../strategy/SandboxMapStrategySlot'));

/** 沙盘竞技场直达战略页单方白名单链接（严禁静态导入 strategyRoute.ts，仅携带合法具名 civ）。 */
export function buildSandboxArenaStrategyHref(civ: string | null | undefined): string {
  return civ && civ !== 'Generic' && civByEn(civ)
    ? `/strategy?map=arena&topic=relics&civ=${encodeURIComponent(civ)}`
    : '/strategy?map=arena&topic=relics';
}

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
  readonly onJumpToWoodlineCf?: () => void;
  readonly onJumpToHarassCf?: () => void;
}

const PINNED_UNMODELED_NOTES: ReadonlySet<string> = new Set([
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
    suppressAlert,
    shareDescribed,
    renderSnapshotActions,
    onOpenDuelEndpoint,
    updateOverrides,
    resetOverrides,
    onAddGoldRelocate,
    onRevealHarassment,
    onJumpToWoodlineCf,
    onJumpToHarassCf,
  } = props;
  const isFullPlanMap = isSandboxFullPlanMapModel(mapModel);
  const pinnedNotes = result.feasibilityNotes.filter((x) => PINNED_UNMODELED_NOTES.has(x));
  const extraNotes = result.feasibilityNotes
    .filter((x) => !PINNED_UNMODELED_NOTES.has(x) && !(goalCiv === 'Khitans' && x.startsWith('契丹牧场 · ')))
    .slice(0, 3);
  const visibleNotes = [...new Set([...pinnedNotes, ...extraNotes])];

  return (
    <>
      {horizonEndSnap && timeline.macroTrace && (
        <SandboxHorizonSnapCard
          horizonEndSnap={horizonEndSnap}
          timeline={timeline}
          core={core}
          isBfTrial={isBfTrial}
          blocked={blocked}
          shareDescribed={shareDescribed}
          renderSnapshotActions={renderSnapshotActions}
          onOpenDuelEndpoint={onOpenDuelEndpoint}
          onJumpToWoodlineCf={onJumpToWoodlineCf}
        />
      )}

      {isBfTrial && mapModel && blackForestChoke && (
        <BlackForestTrialPanelSlot model={mapModel} choke={blackForestChoke} deerCount={draft.deer} civZh={civZh} tier={draft.tier} />
      )}
      {mineReport && <BuildMineDepletionCard report={mineReport} tier={draft.tier} allowExtrapolation />}
      <ResultAdvancedNodes result={result} timeline={timeline} core={core} />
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
          onJumpToHarassCf={onJumpToHarassCf}
        />
      )}
      {isFullPlanMap && mapModel && mapModel.topology.enclosedKind === 'open' && (
        <Suspense fallback={<div className="sbx-ms-skeleton" role="status" aria-label="正在加载地图策略摘要" />}>
          <LazySandboxMapStrategySlot
            model={mapModel}
            core={core}
            trees={ctx.trees}
            civ={goalCiv}
            tier={draft.tier}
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
      {isFullPlanMap && mapModel && mapModel.mapId === 'arena' && (
        <div className="sbx-origin-bar">
          <span>圣物争夺、拍堡、直帝</span>
          <Link className="bo-map-model-link nw" to={buildSandboxArenaStrategyHref(goalCiv)} data-testid="sandbox-arena-strategy-link">
            <span>前往竞技场战略</span>
            <Icon name="arrow-right" />
          </Link>
        </div>
      )}
    </>
  );
}
