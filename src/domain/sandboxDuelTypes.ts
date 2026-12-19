/** 沙盘时间节点导出至单位 PK（#/duel）的纯领域类型契约（零 React / CORE / ECO）。 */
import type { Core } from '../data';
import type { MixedDuelInput } from './mixedDuelParams';
import type { SandboxTimeSnapshot } from './sandboxSnapshot';
import type { Tech, Trees, Unit } from './types';

export type SandboxDuelAge = 1 | 2 | 3 | 4;

export interface BenchmarkOpponentPreset {
  readonly id: string; readonly age: SandboxDuelAge; readonly labelZh: string; readonly civ: string;
  readonly unitId: number; readonly qty: number; readonly standardTechIds: readonly number[];
}
export interface CivSnapshotSupportResult {
  readonly supported: boolean; readonly missingUnitIds: readonly number[]; readonly missingUnitNames: readonly string[]; readonly reasonZh?: string;
}
export interface FrontlineRowSortable { readonly unit: Unit; readonly totalEffectiveCost: number; }
export type UnitIneligibilityCode = 'eco_or_villager' | 'unknown_unit' | 'excluded_unit' | 'non_attacking_caster' | 'self_destruct' | 'no_repeatable_attack' | 'civ_unavailable' | 'age_unavailable';
export type UnitCombatEligibility = { readonly eligible: true } | { readonly eligible: false; readonly code: UnitIneligibilityCode; readonly reasonZh: string };
export interface OmittedUnitDisclosure { readonly unitId: number; readonly unitZh: string; readonly count: number; readonly code: UnitIneligibilityCode | 'over_row_limit'; readonly reasonZh: string; }
export interface OmittedTechDisclosure { readonly techId: number; readonly techZh: string; readonly kind: 'omitted_unit_only' | 'above_age' | 'missing_prereq'; readonly reasonZh: string; }
export interface InTrainingDisclosure { readonly unitId: number; readonly unitZh: string; readonly count: number; }
export interface ScaledRowInput { readonly unitId: number; readonly qty: number; }
export interface ScaledRowOutput { readonly unitId: number; readonly rawQty: number; readonly qty: number; }
export interface ScaleRowsResult { readonly scaled: boolean; readonly rawTotal: number; readonly finalTotal: number; readonly cap: number; readonly rows: readonly ScaledRowOutput[]; }
export interface ExportCombatRow { readonly unitId: number; readonly unit: Unit; readonly rawCount: number; readonly qty: number; readonly unitEffectiveCost: number; readonly totalEffectiveCost: number; readonly ranged: boolean; }
export interface ExportEligibleCandidate { readonly unitId: number; readonly unit: Unit; readonly rawCount: number; readonly unitEffectiveCost: number; readonly totalEffectiveCost: number; readonly selected: boolean; }

export interface StartingScoutStatus {
  readonly unitId: number | null; readonly unitZh: string | null; readonly count: number;
  readonly available: boolean; readonly included: boolean; readonly mergedIntoExisting: boolean;
  readonly unavailableKind?: 'zero_starting_scout' | 'generic_civ' | 'dark_age_locked'; readonly disabledReasonZh?: string;
}
export interface StartingScoutControlView {
  readonly disabled: boolean; readonly count: number; readonly countLabelZh: string | null;
  readonly detailZh: string | null; readonly noteZh: string | null; readonly tone: 'ready' | 'partial' | 'disabled';
}
export type SandboxDuelBlockerCode = 'needs_civ' | 'empty_army' | 'invalid_selection' | 'invalid_qty' | 'invalid_opponent';
export interface SandboxDuelBlocker { readonly code: SandboxDuelBlockerCode; readonly side: 'a' | 'b'; readonly messageZh: string; readonly firstCombatUnitAt?: number | null; }

export interface SandboxDuelSidePlan {
  readonly side: 'a' | 'b'; readonly source: 'snapshot' | 'opponent'; readonly rawCiv: string; readonly civ: string; readonly civZh: string;
  readonly isGeneric: boolean; readonly resolvedFromGeneric: boolean; readonly age: SandboxDuelAge; readonly atSec: number | null;
  readonly eligibleCandidates: readonly ExportEligibleCandidate[]; readonly rows: readonly ExportCombatRow[];
  readonly rawSelectedTotal: number; readonly finalTotal: number; readonly overCap: boolean; readonly capMode: 'scale' | 'manual';
  readonly scaled: boolean; readonly qtyErrors: Readonly<Record<number, string>>; readonly totalQtyError: string | null;
  readonly techIds: readonly number[]; readonly techs: readonly Tech[]; readonly omittedUnits: readonly OmittedUnitDisclosure[];
  readonly omittedTechs: readonly OmittedTechDisclosure[]; readonly inTraining: readonly InTrainingDisclosure[];
  readonly startingScout: StartingScoutStatus; readonly firstCombatUnitAt: number | null;
  readonly requiredUnitIdsForCivCheck: readonly number[]; readonly blockers: readonly SandboxDuelBlocker[];
}
export interface SandboxDuelSideOptions {
  readonly originalCiv?: string; readonly civOverride?: string; readonly includeStartingScout?: boolean;
  readonly selectedUnitIds?: readonly number[]; readonly rowOrder?: readonly number[]; readonly capMode?: 'scale' | 'manual';
  readonly manualQtyByUnitId?: Readonly<Record<number, number | string>>; readonly firstCombatUnitAt?: number | null;
}
export interface SandboxDuelOpponentConfig {
  readonly civ: string; readonly age: SandboxDuelAge; readonly unitId: number; readonly qty: number | string;
  readonly withStandardTechs: boolean; readonly explicitTechIds?: readonly number[];
}
export interface SandboxDuelExportInput {
  readonly mode: 'ab' | 'single'; readonly core: Pick<Core, 'units' | 'unitById' | 'techs' | 'techById' | 'buildingById'>;
  readonly trees: Trees; readonly dataVersion: string; readonly snapshotA: SandboxTimeSnapshot; readonly optionsA?: SandboxDuelSideOptions;
  readonly snapshotB?: SandboxTimeSnapshot; readonly optionsB?: SandboxDuelSideOptions; readonly opponentB?: SandboxDuelOpponentConfig;
}
export type SandboxDuelExportStatus = 'ready' | SandboxDuelBlockerCode;
export interface SandboxDuelExportResult {
  readonly status: SandboxDuelExportStatus; readonly ready: boolean; readonly protocol: 'n' | 'mix' | null;
  readonly routePath: string | null; readonly searchParams: URLSearchParams | null; readonly mixedInput: MixedDuelInput | null;
  readonly sideA: SandboxDuelSidePlan; readonly sideB: SandboxDuelSidePlan; readonly blockers: readonly SandboxDuelBlocker[]; readonly hasOmissions: boolean;
}
export interface TimelineKeyNode { readonly id: string; readonly atSec: number; readonly labelZh: string; readonly kind: 'first_unit' | 'upgrade' | 'combat_tech' | 'macro_window' | 'last_unit' | 'horizon'; }
