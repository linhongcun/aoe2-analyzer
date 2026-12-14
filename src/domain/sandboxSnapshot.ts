/**
 * Rule 4 冻结契约统一出口：SandboxTimeSnapshot、timelineEndSec 与 extractSandboxSnapshotAt（issue 1955 / issue 2014）。
 * 严禁任何 React、features/、app/、CORE、eco.ts 或 datEffects.ts 运行时导入（零静态环）。
 */
export {
  NON_COMBAT_ECO_UNIT_IDS,
  VILLAGER_FORM_UNIT_IDS,
  effectiveTimelineEndSec,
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
