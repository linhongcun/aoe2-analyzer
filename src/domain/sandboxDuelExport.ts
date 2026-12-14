/**
 * 沙盘时间节点导出至单位 PK（#/duel）主引擎与双协议统一出口（issue 1959）。
 * 100% 复用 #/duel 既有 m=n 与 m=mix 协议，零破坏接收端契约；零 React、零 features/、零静态 CORE 依赖。
 */
import { fmtSide } from './duelState';
import { encodeMixedDuel, type MixedDuelInput } from './mixedDuelParams';
import { MIXED_RULE } from './mixedFight';
import { defaultOpponentForAge } from './sandboxDuelBenchmarks';
import { planOpponentSide, planSnapshotSide } from './sandboxDuelSidePlan';
import type { SandboxDuelBlocker, SandboxDuelExportInput, SandboxDuelExportResult } from './sandboxDuelTypes';
import { makeSimContext } from './simulator';

export { effectiveTimelineEndSec, timelineEndSec } from './sandboxSnapshot';
export {
  civSupportsSnapshotUnits,
  computeStandardOpponentTechIds,
  defaultFrontlineRowOrder,
  defaultOpponentForAge,
  getBenchmarkOpponentsForAge,
  listOpponentCombatUnits,
} from './sandboxDuelBenchmarks';
export {
  describeStartingScoutControl,
  evaluateUnitCombatEligibility,
  filterExplicitMilitaryTechs,
  formatSandboxClock,
  parseSandboxTimeInput,
  reconcileSandboxDuelOverrides,
  scaleRowsToCap,
} from './sandboxDuelCore';
export { extractTimelineKeyNodes, findDefaultSnapshotSec, findFirstCombatUnitTime, lastCombatBatchDoneAt } from './sandboxDuelTimeline';
export type {
  BenchmarkOpponentPreset,
  CivSnapshotSupportResult,
  ExportCombatRow,
  ExportEligibleCandidate,
  FrontlineRowSortable,
  InTrainingDisclosure,
  OmittedTechDisclosure,
  OmittedUnitDisclosure,
  SandboxDuelAge,
  SandboxDuelBlocker,
  SandboxDuelBlockerCode,
  SandboxDuelExportInput,
  SandboxDuelExportResult,
  SandboxDuelExportStatus,
  SandboxDuelOpponentConfig,
  SandboxDuelSideOptions,
  SandboxDuelSidePlan,
  ScaledRowInput,
  ScaledRowOutput,
  ScaleRowsResult,
  StartingScoutControlView,
  StartingScoutStatus,
  TimelineKeyNode,
  UnitCombatEligibility,
  UnitIneligibilityCode,
} from './sandboxDuelTypes';

/** 沙盘时间节点导出至单位 PK（#/duel）统一纯领域主入口。 */
export function buildSandboxDuelExport(input: SandboxDuelExportInput): SandboxDuelExportResult {
  const { mode, core, trees, dataVersion, snapshotA, optionsA, snapshotB, optionsB, opponentB } = input;
  const simCtx = makeSimContext(core.techs, trees);

  const sideA = planSnapshotSide({ side: 'a', snapshot: snapshotA, options: optionsA, core, trees, simCtx });
  const sideB =
    mode === 'ab' && snapshotB
      ? planSnapshotSide({ side: 'b', snapshot: snapshotB, options: optionsB, core, trees, simCtx })
      : planOpponentSide({
          opponent: opponentB ?? defaultOpponentForAge(snapshotA.reachedAge, { core, trees, simCtx }),
          core,
          trees,
          simCtx,
        });

  const blockers: SandboxDuelBlocker[] = [...sideA.blockers, ...sideB.blockers];
  const hasOmissions =
    sideA.omittedUnits.length > 0 ||
    sideA.omittedTechs.length > 0 ||
    sideA.inTraining.length > 0 ||
    sideA.scaled ||
    sideB.omittedUnits.length > 0 ||
    sideB.omittedTechs.length > 0 ||
    sideB.inTraining.length > 0 ||
    sideB.scaled;

  if (blockers.length > 0 || sideA.rows.length === 0 || sideB.rows.length === 0) {
    const status = blockers[0]?.code ?? 'empty_army';
    return {
      status,
      ready: false,
      protocol: null,
      routePath: null,
      searchParams: null,
      mixedInput: null,
      sideA,
      sideB,
      blockers,
      hasOmissions,
    };
  }

  if (sideA.rows.length === 1 && sideB.rows.length === 1) {
    const rowA = sideA.rows[0]!;
    const rowB = sideB.rows[0]!;
    const searchParams = new URLSearchParams({
      m: 'n',
      a: fmtSide({ uid: rowA.unitId, civ: sideA.civ, age: sideA.age, ageSet: true, techs: [...sideA.techIds] }),
      b: fmtSide({ uid: rowB.unitId, civ: sideB.civ, age: sideB.age, ageSet: true, techs: [...sideB.techIds] }),
      na: String(rowA.qty),
      nb: String(rowB.qty),
    });
    return {
      status: 'ready',
      ready: true,
      protocol: 'n',
      routePath: `/duel?${searchParams.toString()}`,
      searchParams,
      mixedInput: null,
      sideA,
      sideB,
      blockers: [],
      hasOmissions,
    };
  }

  const mixedInput: MixedDuelInput = {
    rule: MIXED_RULE,
    data: dataVersion,
    a: {
      civ: sideA.civ,
      age: String(sideA.age),
      techs: sideA.techIds.map(String),
      rows: sideA.rows.map((r) => ({ uid: String(r.unitId), qty: String(r.qty) })),
    },
    b: {
      civ: sideB.civ,
      age: String(sideB.age),
      techs: sideB.techIds.map(String),
      rows: sideB.rows.map((r) => ({ uid: String(r.unitId), qty: String(r.qty) })),
    },
  };
  const searchParams = encodeMixedDuel(mixedInput);
  return {
    status: 'ready',
    ready: true,
    protocol: 'mix',
    routePath: `/duel?${searchParams.toString()}`,
    searchParams,
    mixedInput,
    sideA,
    sideB,
    blockers: [],
    hasOmissions,
  };
}
