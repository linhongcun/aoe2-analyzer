/** 沙盘时间节点导出至单位 PK（#/duel）主引擎与双协议统一出口（零 React / features / CORE）。 */
import { fmtSide } from './duelState';
import { encodeMixedDuel, type MixedDuelInput } from './mixedDuelParams';
import { MIXED_RULE } from './mixedFight';
import { defaultOpponentForAge } from './sandboxDuelBenchmarks';
import { planOpponentSide, planSnapshotSide } from './sandboxDuelSidePlan';
import type { SandboxDuelExportInput, SandboxDuelExportResult, SandboxDuelSidePlan } from './sandboxDuelTypes';
import { makeSimContext } from './simulator';

export { effectiveTimelineEndSec, timelineEndSec } from './sandboxSnapshot';
export { civSupportsSnapshotUnits, computeStandardOpponentTechIds, defaultFrontlineRowOrder, defaultOpponentForAge, getBenchmarkOpponentsForAge, listOpponentCombatUnits } from './sandboxDuelBenchmarks';
export { formatSandboxClock, parseSandboxTimeInput } from './sandboxClock';
export { evaluateUnitCombatEligibility, findFirstCombatUnitTime, lastCombatBatchDoneAt } from './sandboxCombatEligibility';
export { describeStartingScoutControl, filterExplicitMilitaryTechs, reconcileSandboxDuelOverrides, scaleRowsToCap } from './sandboxDuelCore';
export { extractTimelineKeyNodes, findDefaultSnapshotSec } from './sandboxDuelTimeline';
export type * from './sandboxDuelTypes';

const sideHasOmissions = (s: SandboxDuelSidePlan) => s.omittedUnits.length > 0 || s.omittedTechs.length > 0 || s.inTraining.length > 0 || s.scaled;

export function buildSandboxDuelExport(input: SandboxDuelExportInput): SandboxDuelExportResult {
  const { mode, core, trees, dataVersion, snapshotA, optionsA, snapshotB, optionsB, opponentB } = input;
  const simCtx = makeSimContext(core.techs, trees);
  const sideA = planSnapshotSide({ side: 'a', snapshot: snapshotA, options: optionsA, core, trees, simCtx });
  const sideB = mode === 'ab' && snapshotB
    ? planSnapshotSide({ side: 'b', snapshot: snapshotB, options: optionsB, core, trees, simCtx })
    : planOpponentSide({ opponent: opponentB ?? defaultOpponentForAge(snapshotA.reachedAge, { core, trees, simCtx }), core, trees, simCtx });

  const blockers = [...sideA.blockers, ...sideB.blockers];
  const hasOmissions = sideHasOmissions(sideA) || sideHasOmissions(sideB);
  if (blockers.length > 0 || sideA.rows.length === 0 || sideB.rows.length === 0) {
    return { status: blockers[0]?.code ?? 'empty_army', ready: false, protocol: null, routePath: null, searchParams: null, mixedInput: null, sideA, sideB, blockers, hasOmissions };
  }
  if (sideA.rows.length === 1 && sideB.rows.length === 1) {
    const rowA = sideA.rows[0]!, rowB = sideB.rows[0]!;
    const searchParams = new URLSearchParams({
      m: 'n',
      a: fmtSide({ uid: rowA.unitId, civ: sideA.civ, age: sideA.age, ageSet: true, techs: [...sideA.techIds] }),
      b: fmtSide({ uid: rowB.unitId, civ: sideB.civ, age: sideB.age, ageSet: true, techs: [...sideB.techIds] }),
      na: String(rowA.qty), nb: String(rowB.qty),
    });
    return { status: 'ready', ready: true, protocol: 'n', routePath: `/duel?${searchParams.toString()}`, searchParams, mixedInput: null, sideA, sideB, blockers: [], hasOmissions };
  }
  const toSide = (s: SandboxDuelSidePlan) => ({ civ: s.civ, age: String(s.age), techs: s.techIds.map(String), rows: s.rows.map((r) => ({ uid: String(r.unitId), qty: String(r.qty) })) });
  const mixedInput: MixedDuelInput = { rule: MIXED_RULE, data: dataVersion, a: toSide(sideA), b: toSide(sideB) };
  const searchParams = encodeMixedDuel(mixedInput);
  return { status: 'ready', ready: true, protocol: 'mix', routePath: `/duel?${searchParams.toString()}`, searchParams, mixedInput, sideA, sideB, blockers: [], hasOmissions };
}
