/** 沙盘结果次级面板区：延展快照、黑森林试算、矿量核对、进阶节点、微调、纯骚扰回执与地图战略直达轻链。 */
import { type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { civByEn, type Core } from '../../../data';
import type { BlackForestChokeStatus } from '../../../domain/blackForestTrial';
import type { BuildMineDepletionReport } from '../../../domain/buildMineDepletion';
import type { BuildTimeline } from '../../../domain/buildSim';
import { isSandboxFullPlanMapModel } from '../../../domain/buildMapEnv';
import { SAXONS_UNMODELED_NOTE_ZH, WU_UNMODELED_NOTE_ZH } from '../../../domain/buildSimNotes';
import type { CustomBuildOverrides as Overrides, CustomBuildPlanResult } from '../../../domain/customBuildPlanner';
import type { MapPhysicalModel } from '../../../domain/mapModel';
import type { SandboxTimeSnapshot } from '../../../domain/sandboxSnapshot';
import { BuildMineDepletionCard } from '../BuildMineDepletionCard';
import { HarassmentReceiptStrip } from '../HarassmentReceiptStrip';
import { BlackForestTrialPanelSlot } from './BlackForestTrialPanelSlot';
import type { CustomBuildDraft } from './customBuildCodec';
import { CustomBuildOverrides } from './CustomBuildOverrides';
import type { BaselineRecommendations } from './plannerAdapter';
import { ResultAdvancedNodes } from './ResultAdvancedNodes';
import { SandboxHorizonSnapCard } from './SandboxResultFooter';
import { Icon } from '../../../shared/ui/Icon';

function buildSandboxStrategyHref(
  map: 'arabia' | 'arena',
  topic: 'feudal-pressure' | 'relics',
  civ: string | null | undefined,
): string {
  const base = `/strategy?map=${map}&topic=${topic}`;
  return civ && civ !== 'Generic' && civByEn(civ) ? `${base}&civ=${encodeURIComponent(civ)}` : base;
}

/** 沙盘阿拉伯直达战略页单方白名单链接（严禁静态导入 strategyRoute.ts，仅携带合法具名 civ）。 */
export function buildSandboxArabiaStrategyHref(civ: string | null | undefined): string {
  return buildSandboxStrategyHref('arabia', 'feudal-pressure', civ);
}

/** 沙盘竞技场直达战略页单方白名单链接（严禁静态导入 strategyRoute.ts，仅携带合法具名 civ）。 */
export function buildSandboxArenaStrategyHref(civ: string | null | undefined): string {
  return buildSandboxStrategyHref('arena', 'relics', civ);
}

export interface SandboxResultSecondaryPanelsProps {
  readonly draft: CustomBuildDraft;
  readonly result: CustomBuildPlanResult;
  readonly baseline: CustomBuildPlanResult;
  readonly recommendations: BaselineRecommendations;
  readonly timeline: BuildTimeline;
  readonly core: Core;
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
  readonly isBfTrial: boolean;
  readonly blocked: boolean;
  readonly isDirty: boolean;
  readonly resultGeneration?: number;
  readonly configKey?: string;
  readonly shareDescribed: string | undefined;
  readonly renderSnapshotActions?: (ctx: { atSec: number; snapshot: SandboxTimeSnapshot }) => ReactNode;
  readonly onOpenDuelEndpoint: (el: HTMLElement | null) => void;
  readonly updateOverrides: (patch: Partial<Overrides>, message?: string) => void;
  readonly resetOverrides: () => void;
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
    horizonEndSnap,
    mapModel,
    blackForestChoke,
    mineReport,
    civZh,
    goalCiv,
    isBfTrial,
    blocked,
    isDirty,
    shareDescribed,
    renderSnapshotActions,
    onOpenDuelEndpoint,
    updateOverrides,
    resetOverrides,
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
      {isFullPlanMap && mapModel && mapModel.mapId === 'arabia' && (
        <div className="sbx-origin-bar">
          <span>快攻转金、高地、步弓骑兵</span>
          <Link className="bo-map-model-link nw" to={buildSandboxArabiaStrategyHref(goalCiv)} data-testid="sandbox-arabia-strategy-link">
            <span>前往阿拉伯战略</span>
            <Icon name="arrow-right" />
          </Link>
        </div>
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
