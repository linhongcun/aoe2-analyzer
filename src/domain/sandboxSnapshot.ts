/**
 * Rule 4 冻结契约统一出口：SandboxTimeSnapshot、timelineEndSec、extractSandboxSnapshotAt 与 compareSandboxMacroHorizon（issue 1955）。
 * 严禁任何 React、features/、app/、CORE、eco.ts 或 datEffects.ts 运行时导入（零静态环）。
 */
export {
  NON_COMBAT_ECO_UNIT_IDS,
  VILLAGER_FORM_UNIT_IDS,
  extractSandboxSnapshotAt,
  netEcoSurplusOf,
  symmetricRound,
  timelineEndSec,
  total4Stock,
  type ExtractSnapshotOptions,
  type SandboxArmySource,
  type SandboxSnapshotArmyRow,
  type SandboxSnapshotEconomy,
  type SandboxSnapshotInTrainingRow,
  type SandboxSnapshotLookup,
  type SandboxSnapshotVillagers,
  type SandboxTimeSnapshot,
} from './sandboxSnapshotCore';
export {
  compareSandboxMacroHorizon,
  type MacroCrossoverMetric,
  type MacroCrossoverStatus,
  type MacroHorizonChartPoint,
  type MacroHorizonComparison,
} from './sandboxMacroCompare';
