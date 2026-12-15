export const SIM2D_SCENARIOS_PATH = 'data/sources/sim2d_validation_scenarios.json';
export const SIM2D_BASELINE_PATH = 'data/reports/sim2d-validation-baseline.json';
export const SIM2D_SCENARIOS_SCHEMA_ID = 'https://linhongcun.github.io/aoe2-analyzer/schema/sim2d-validation-scenarios.json';
export const SIM2D_BASELINE_SCHEMA_ID = 'https://linhongcun.github.io/aoe2-analyzer/schema/sim2d-validation-baseline.json';
export const SIM2D_VALIDATE_COMMAND = 'npm run sim2d:validate:check';
export const EPS_NUM = 1e-4;
export const REQUIRED_SCENARIO_IDS = ['A1', 'A2', 'B1', 'B2', 'B3', 'C1', 'C2', 'D1', 'D2', 'D3', 'D4', 'D5'] as const;
export const BINARY_EVIDENCE_RE = /\.(aoe2record|mp4|mov|avi|mkv|png|jpe?g|webp|gif)(?:$|[?#])/i;

export type ScenarioCategory = 'A' | 'B' | 'C' | 'D';
export type ScenarioRole = 'micro-probe' | 'battle-archetype';
export type PhaseSensitivity = 'normal' | 'high';
export type ClientObservationStatus = 'missing-client-sample' | 'condition-mismatch' | 'insufficient-replicates' | 'comparable';
export type ClientSourceKind = 'scenario-editor-recording' | 'ranked-replay-clip' | 'third-party-simulator' | 'map-only-replay' | 'other';
export type Winner = 'a' | 'b' | 'draw' | null;

export const OBSERVATION_STATUS_LABELS: Record<ClientObservationStatus, string> = {
  'missing-client-sample': '未核实 / 未标定',
  'condition-mismatch': '条件不匹配',
  'insufficient-replicates': '样本不足，不作标定结论',
  comparable: '可对照',
};

export interface StatRange {
  min: number;
  median: number;
  mean: number;
  max: number;
}

export interface ClientProvenance {
  observer: string;
  recordedAt: string;
  evidenceRef: string;
  noteZh?: string;
}

export interface ClientProtocolMatch {
  gameBuild: boolean;
  civAgeTechs: boolean;
  unitCounts: boolean;
  formationAndEnv: boolean;
  initialGap: boolean;
  commandAndMicro: boolean;
  noThirdPartyInterference: boolean;
}

export interface ClientMetrics {
  aWinRate: number;
  bWinRate: number;
  drawRate?: number;
  durationSec: StatRange;
  aAlive: StatRange;
  bAlive: StatRange;
  aHp: StatRange;
  bHp: StatRange;
  meleeContactSec?: StatRange | null;
  firstFireAtASec?: StatRange | null;
  firstFireAtBSec?: StatRange | null;
  firstRangedHitAtASec?: StatRange | null;
  firstRangedHitAtBSec?: StatRange | null;
  returnFireAtSec?: StatRange | null;
  openingVolleys?: StatRange | null;
  enemyEliminatedSec?: StatRange | null;
}

interface ObservationBase {
  status: ClientObservationStatus;
  reasonZh: string;
  gameBuild: number | null;
  sourceKind: ClientSourceKind | null;
  replicates: number;
  provenance: ClientProvenance | null;
  protocolMatch: ClientProtocolMatch | null;
  metrics: ClientMetrics | null;
}

export interface MissingClientObservation extends ObservationBase {
  status: 'missing-client-sample';
  unverifiedLabelZh: string;
  gameBuild: null;
  sourceKind: null;
  replicates: 0;
  provenance: null;
  protocolMatch: null;
  metrics: null;
}

export interface MismatchClientObservation extends ObservationBase {
  status: 'condition-mismatch';
  unverifiedLabelZh: string;
  mismatchReasons: string[];
}

export interface InsufficientClientObservation extends ObservationBase {
  status: 'insufficient-replicates';
  unverifiedLabelZh: string;
  gameBuild: 188329;
  sourceKind: 'scenario-editor-recording' | 'ranked-replay-clip';
  provenance: ClientProvenance;
  protocolMatch: ClientProtocolMatch;
}

export interface ComparableClientObservation extends ObservationBase {
  status: 'comparable';
  gameBuild: 188329;
  sourceKind: 'scenario-editor-recording' | 'ranked-replay-clip';
  provenance: ClientProvenance;
  protocolMatch: ClientProtocolMatch;
  metrics: ClientMetrics;
}

export type ClientObservation = MissingClientObservation | MismatchClientObservation | InsufficientClientObservation | ComparableClientObservation;

export interface ScenarioUnitRow {
  uid: number;
  qty: number;
}

export interface ScenarioGarrisonRow extends ScenarioUnitRow {
  entry?: 'enter' | 'created' | 'deposit';
}

export interface ScenarioBuildingSlot {
  bid: 79 | 234 | 235 | 82 | 109 | 236 | 1665 | 1251 | 1806;
  pos: 'front' | 'middle' | 'rear';
  garrison?: ScenarioGarrisonRow[];
}

export interface ScenarioSideConfig {
  civ: string;
  age: 1 | 2 | 3 | 4;
  techs: 'c' | number[];
  rows: ScenarioUnitRow[];
  buildings?: ScenarioBuildingSlot[];
  relics?: number;
}

export interface ScenarioConfig {
  mode: '1' | 'n' | 'mix';
  a: ScenarioSideConfig;
  b: ScenarioSideConfig;
  kite: { a: boolean; b: boolean };
  elevation: 'flat' | 'a' | 'b';
  terrainFormation: 'open' | 'staggered' | 'chokepoint';
  friendlyFireOnAllies: boolean;
  expectedSpecialMechs: string[];
  expectedStochastic: boolean;
}

export interface Sim2dValidationScenario {
  id: string;
  category: ScenarioCategory;
  categoryLabelZh: string;
  role: ScenarioRole;
  phaseSensitivity: PhaseSensitivity;
  titleZh: string;
  purposeZh: string;
  relatedIssues: number[];
  config: ScenarioConfig;
  referenceUrl: string;
  clientProtocol: {
    gameBuild: 188329;
    formation: 'line' | 'staggered' | 'chokepoint-4t';
    formationNoteZh: string;
    initialGapTiles: number;
    initialGapNoteZh: string;
    command: 'attack-move' | 'patrol';
    micro: 'none' | 'kite-a' | 'kite-b' | 'kite-both';
    timingZeroZh: string;
    recommendedCapture: 'scenario-editor-recording' | 'ranked-replay-clip';
    notesZh: string;
  };
  clientObservation: ClientObservation;
}

export interface Sim2dValidationScenariosFile {
  schemaVersion: 1;
  patchBuild: 188329;
  dataSourcePins: {
    datSha256: string;
    aoe2techtreeCommit: string;
    halfonCommit: string;
  };
  defaultSeed: 188329;
  batchRuns: 10;
  minReplicatesPolicy: { normal: 5; high: 10 };
  scenarios: Sim2dValidationScenario[];
}

export interface MetricDelta {
  model: number;
  clientMean: number;
  clientMedian: number;
  clientRange: [number, number];
  deltaFromMean: number;
  deltaFromMedian: number;
  withinClientRange: boolean;
}

export interface ComparisonDeltas {
  aWinRateDelta: number;
  bWinRateDelta: number;
  durationSec: MetricDelta;
  aAlive: MetricDelta;
  bAlive: MetricDelta;
  aHp: MetricDelta;
  bHp: MetricDelta;
  meleeContactSec: MetricDelta | null;
  firstFireAtASec: MetricDelta | null;
  firstFireAtBSec: MetricDelta | null;
  firstRangedHitAtASec: MetricDelta | null;
  firstRangedHitAtBSec: MetricDelta | null;
  returnFireAtSec: MetricDelta | null;
  openingVolleys: MetricDelta | null;
  enemyEliminatedSec: MetricDelta | null;
}

export interface OpeningWindowOutcome {
  side: 'a' | 'b';
  startAt: number;
  endAt: number;
  duration: number;
  endReason: 'return-fire' | 'melee-contact' | 'all-blind' | 'disengaged' | 'enemy-annihilated';
  volleys: number;
  volleyTimes: readonly number[];
  releaseCount: number;
  isMixedRof: boolean;
}

export interface RowOutcome {
  uid: number;
  name: string;
  initial: number;
  alive: number;
  lost: number;
  hp: number;
  lostCostTotal: number;
  damageDealt: number;
  friendlyFireDamage: number;
  friendlyFireKills: number;
  shotsFired: number;
  shotsHit: number;
  strayHits: number;
}

export interface BuildingOutcome {
  buildingIndex: number;
  bid: number;
  name: string;
  placement: 'front' | 'middle' | 'rear';
  alive: boolean;
  hp: number;
  maxHp: number;
  lostCostTotal: number;
  damageDealt: number;
  friendlyFireDamage: number;
  friendlyFireKills: number;
  shotsFired: number;
  shotsHit: number;
  strayHits: number;
  garrisonInitial: number;
  garrisonEjected: number;
  relicCount: number;
  destroyedAt: number | null;
}

export interface GarrisonOutcome {
  buildingIndex: number;
  bid: number;
  uid: number;
  name: string;
  initial: number;
  shelteredAlive: number;
  ejected: number;
  ejectedAlive: number;
  lost: number;
  alive: number;
  hp: number;
  lostCostTotal: number;
  damageDealt: number;
  friendlyFireDamage: number;
  friendlyFireKills: number;
  shotsFired: number;
  shotsHit: number;
  strayHits: number;
}

export interface SideOutcome {
  initial: number;
  alive: number;
  lost: number;
  hp: number;
  maxHpTotal: number;
  lostCostTotal: number;
  damageDealt: number;
  friendlyFireDamage: number;
  friendlyFireKills: number;
  rows: RowOutcome[];
  buildings?: BuildingOutcome[];
  garrison?: GarrisonOutcome[];
}

export interface ScenarioBaseline {
  id: string;
  category: ScenarioCategory;
  role: ScenarioRole;
  phaseSensitivity: PhaseSensitivity;
  titleZh: string;
  configDigest: string;
  initialGapTiles: number;
  activeSpecialMechs: string[];
  singleRun: {
    seed: number;
    status: 'win' | 'draw' | 'timeout' | 'disengaged';
    winner: Winner;
    duration: number;
    enemyEliminatedAt: number | null;
    enemyEliminatedSide: 'a' | 'b' | 'both' | null;
    stochasticRolls: number;
    deterministic: boolean;
    keyTimes: {
      firstFireAt: number | null;
      firstFireSide: 'a' | 'b' | 'both' | null;
      firstFireAtA: number | null;
      firstFireAtB: number | null;
      firstRangedHitAtA: number | null;
      firstRangedHitAtB: number | null;
      firstHitAtA: number | null;
      firstHitAtB: number | null;
      returnFireAt: number | null;
      returnFireSide: 'a' | 'b' | null;
      meleeContactAt: number | null;
      disengagedAt: number | null;
    };
    opening: OpeningWindowOutcome | null;
    a: SideOutcome;
    b: SideOutcome;
    specialTelemetry?: { a: Record<string, number>; b: Record<string, number> };
  };
  batch: {
    baseSeed: number;
    requestedRuns: number;
    runs: number;
    deterministic: boolean;
    aWins: number;
    bWins: number;
    draws: number;
    incomplete: number;
    aWinRate: number;
    bWinRate: number;
    duration: { mean: number; median: number; min: number; max: number };
    aAlive: { mean: number; min: number; max: number };
    bAlive: { mean: number; min: number; max: number };
    aHpMean: number;
    bHpMean: number;
    aLostTotalMean: number;
    bLostTotalMean: number;
    aBuildingsAliveMean?: number;
    bBuildingsAliveMean?: number;
    aGarrisonAliveMean?: number;
    bGarrisonAliveMean?: number;
  };
  analyticReference: {
    available: boolean;
    mode: 'one-v-one' | 'group' | 'mixed' | 'unsupported-buildings';
    winner: Winner;
    duration: number | null;
    aAlive: number | null;
    bAlive: number | null;
    aHp: number | null;
    bHp: number | null;
    disclaimerZh: string;
  };
  comparison: {
    observationStatus: ClientObservationStatus;
    statusLabelZh: string;
    reasonZh: string;
    deltas: ComparisonDeltas | null;
  };
}

export interface Sim2dValidationBaselineFile {
  meta: {
    schemaVersion: 1;
    patchBuild: 188329;
    datSha256: string;
    aoe2techtreeCommit: string;
    modelCommitSha: string;
    sim2dEngineVersion: string;
    defaultSeed: 188329;
    batchRuns: 10;
    generatedAt: string;
    reproduceCommand: string;
    scenarioCount: number;
    observationCounts: Record<ClientObservationStatus, number>;
    calibrated: boolean;
  };
  scenarios: ScenarioBaseline[];
}

export interface ValidationProblem {
  path: string;
  message: string;
}

export interface BaselineDrift {
  path: string;
  baseline: unknown;
  current: unknown;
}
