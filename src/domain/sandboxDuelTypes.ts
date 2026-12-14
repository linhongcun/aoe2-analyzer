/**
 * 沙盘时间节点导出至单位 PK（#/duel）的纯领域类型契约（issue 1959）。
 * 零 React、零 features/、零静态 CORE/eco.ts 运行时依赖。
 */
import type { Core } from '../data';
import type { MixedDuelInput } from './mixedDuelParams';
import type { SandboxTimeSnapshot } from './sandboxSnapshot';
import type { Tech, Trees, Unit } from './types';

export type SandboxDuelAge = 1 | 2 | 3 | 4;

export interface BenchmarkOpponentPreset {
  readonly id: string;
  readonly age: SandboxDuelAge;
  readonly labelZh: string;
  readonly civ: string;
  readonly unitId: number;
  readonly qty: number;
  /** 开启「已附常规攻防」时的运行时动态显式科技 ID（绝不含 'c' / 'f'） */
  readonly standardTechIds: readonly number[];
}

export interface CivSnapshotSupportResult {
  readonly supported: boolean;
  readonly missingUnitIds: readonly number[];
  readonly missingUnitNames: readonly string[];
  /** 供 CivPicker.disabledNoteFor 展示：如「缺少：武士」；支持时为 undefined */
  readonly reasonZh?: string;
}

export interface FrontlineRowSortable {
  readonly unit: Unit;
  readonly totalEffectiveCost: number;
}

export type UnitIneligibilityCode =
  | 'eco_or_villager'
  | 'unknown_unit'
  | 'excluded_unit'
  | 'non_attacking_caster'
  | 'self_destruct'
  | 'no_repeatable_attack'
  | 'civ_unavailable'
  | 'age_unavailable';

export type UnitCombatEligibility = { readonly eligible: true } | { readonly eligible: false; readonly code: UnitIneligibilityCode; readonly reasonZh: string };

export interface OmittedUnitDisclosure {
  readonly unitId: number;
  readonly unitZh: string;
  readonly count: number;
  readonly code: UnitIneligibilityCode | 'over_row_limit';
  readonly reasonZh: string;
}

export interface OmittedTechDisclosure {
  readonly techId: number;
  readonly techZh: string;
  readonly kind: 'omitted_unit_only' | 'above_age' | 'missing_prereq';
  readonly reasonZh: string;
}

export interface InTrainingDisclosure {
  readonly unitId: number;
  readonly unitZh: string;
  readonly count: number;
}

export interface ScaledRowInput {
  readonly unitId: number;
  readonly qty: number;
}

export interface ScaledRowOutput {
  readonly unitId: number;
  readonly rawQty: number;
  readonly qty: number;
}

export interface ScaleRowsResult {
  readonly scaled: boolean;
  readonly rawTotal: number;
  readonly finalTotal: number;
  readonly cap: number;
  readonly rows: readonly ScaledRowOutput[];
}

export interface ExportCombatRow {
  readonly unitId: number;
  readonly unit: Unit;
  readonly rawCount: number;
  readonly qty: number;
  readonly unitEffectiveCost: number;
  readonly totalEffectiveCost: number;
  readonly ranged: boolean;
}

export interface ExportEligibleCandidate {
  readonly unitId: number;
  readonly unit: Unit;
  readonly rawCount: number;
  readonly unitEffectiveCost: number;
  readonly totalEffectiveCost: number;
  readonly selected: boolean;
}

export interface StartingScoutStatus {
  readonly unitId: number | null;
  readonly unitZh: string | null;
  /** 开局实际初始侦察数量（0..3；对手侧为 0） */
  readonly count: number;
  /** true 表示该侧在当前文明与快照时代下可合法纳入初始侦察单位 */
  readonly available: boolean;
  /** true 表示已开启且成功并入该侧部队 */
  readonly included: boolean;
  /** true 表示与既有同 ID 行合并数量（如 scouts-18 既有 448×1 合并为 448×2） */
  readonly mergedIntoExisting: boolean;
  /** 不可用原因分类；available === true 或对手侧（source === 'opponent'）为 undefined */
  readonly unavailableKind?: 'zero_starting_scout' | 'generic_civ' | 'dark_age_locked';
  /** 面向用户的完整中文说明；available === true 或对手侧为 undefined */
  readonly disabledReasonZh?: string;
}

export interface StartingScoutControlView {
  readonly disabled: boolean;
  /** 当前展示的初始侦察数（0 表示无侦察） */
  readonly count: number;
  /** 数量前缀标签（如「+1」「+2」）；为 0 时为 null 并隐去括号 */
  readonly countLabelZh: string | null;
  /** 括号内数量之后的侦察单位名称说明 */
  readonly detailZh: string | null;
  /** 顶栏下方提示文案（全禁用说明或单侧跳过披露）；均可用时为 null */
  readonly noteZh: string | null;
  readonly tone: 'ready' | 'partial' | 'disabled';
}

export type SandboxDuelBlockerCode = 'needs_civ' | 'empty_army' | 'invalid_selection' | 'invalid_qty' | 'invalid_opponent';

export interface SandboxDuelBlocker {
  readonly code: SandboxDuelBlockerCode;
  readonly side: 'a' | 'b';
  readonly messageZh: string;
  readonly firstCombatUnitAt?: number | null;
}

export interface SandboxDuelSidePlan {
  readonly side: 'a' | 'b';
  readonly source: 'snapshot' | 'opponent';
  readonly rawCiv: string;
  readonly civ: string;
  readonly civZh: string;
  readonly isGeneric: boolean;
  readonly resolvedFromGeneric: boolean;
  readonly age: SandboxDuelAge;
  readonly atSec: number | null;
  /** 快照中通过可战性预检的全部候选兵种（用于 >3 兵种勾选面板） */
  readonly eligibleCandidates: readonly ExportEligibleCandidate[];
  /** 最终送入 PK 的 1–3 行主力（已按受击顺序排序与缩放/手调） */
  readonly rows: readonly ExportCombatRow[];
  readonly rawSelectedTotal: number;
  readonly finalTotal: number;
  readonly overCap: boolean;
  readonly capMode: 'scale' | 'manual';
  readonly scaled: boolean;
  readonly qtyErrors: Readonly<Record<number, string>>;
  readonly totalQtyError: string | null;
  readonly techIds: readonly number[];
  readonly techs: readonly Tech[];
  readonly omittedUnits: readonly OmittedUnitDisclosure[];
  readonly omittedTechs: readonly OmittedTechDisclosure[];
  readonly inTraining: readonly InTrainingDisclosure[];
  readonly startingScout: StartingScoutStatus;
  readonly firstCombatUnitAt: number | null;
  /** 供 Generic CivPicker 过滤兼容文明的兵种 ID 清单 */
  readonly requiredUnitIdsForCivCheck: readonly number[];
  readonly blockers: readonly SandboxDuelBlocker[];
}

export interface SandboxDuelSideOptions {
  /** 快照未覆写前的原始文明（用于保留 UI「已从通用指定」徽标与继续切文明） */
  readonly originalCiv?: string;
  readonly civOverride?: string;
  readonly includeStartingScout?: boolean;
  readonly selectedUnitIds?: readonly number[];
  readonly rowOrder?: readonly number[];
  readonly capMode?: 'scale' | 'manual';
  readonly manualQtyByUnitId?: Readonly<Record<number, number | string>>;
  /** 可选：来自 findFirstCombatUnitTime 的精确可战首兵时刻；缺省回退 snapshot.firstCombatUnitAt */
  readonly firstCombatUnitAt?: number | null;
}

export interface SandboxDuelOpponentConfig {
  readonly civ: string;
  readonly age: SandboxDuelAge;
  readonly unitId: number;
  readonly qty: number | string;
  readonly withStandardTechs: boolean;
  readonly explicitTechIds?: readonly number[];
}

export interface SandboxDuelExportInput {
  readonly mode: 'ab' | 'single';
  readonly core: Pick<Core, 'units' | 'unitById' | 'techs' | 'techById' | 'buildingById'>;
  readonly trees: Trees;
  readonly dataVersion: string;
  readonly snapshotA: SandboxTimeSnapshot;
  readonly optionsA?: SandboxDuelSideOptions;
  readonly snapshotB?: SandboxTimeSnapshot;
  readonly optionsB?: SandboxDuelSideOptions;
  readonly opponentB?: SandboxDuelOpponentConfig;
}

export type SandboxDuelExportStatus = 'ready' | SandboxDuelBlockerCode;

export interface SandboxDuelExportResult {
  readonly status: SandboxDuelExportStatus;
  readonly ready: boolean;
  /** 就绪时：双方各 1 兵种为 'n'，任一方 2–3 兵种为 'mix'；阻塞时为 null */
  readonly protocol: 'n' | 'mix' | null;
  /** 就绪时形如 '/duel?m=n&...' 或 '/duel?m=mix&...'；阻塞时恒为 null */
  readonly routePath: string | null;
  readonly searchParams: URLSearchParams | null;
  readonly mixedInput: MixedDuelInput | null;
  readonly sideA: SandboxDuelSidePlan;
  readonly sideB: SandboxDuelSidePlan;
  readonly blockers: readonly SandboxDuelBlocker[];
  readonly hasOmissions: boolean;
}

export interface TimelineKeyNode {
  readonly id: string;
  readonly atSec: number;
  readonly labelZh: string;
  readonly kind: 'first_unit' | 'upgrade' | 'combat_tech' | 'macro_window' | 'last_unit' | 'horizon';
}
