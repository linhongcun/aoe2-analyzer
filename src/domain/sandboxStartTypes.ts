/**
 * 沙盘五种开局条件与七项可调初态的冻结契约类型、常量与游牧扩展注册表。
 * 纯领域模块：零 React、零 features/、零运行时数据依赖。
 */
import type { EcoData, Res, Stock } from './buildSim';

export const START_CONFIG_SCHEMA_VERSION = 1 as const;

export type StartConditionPresetId = 'standard' | 'medium' | 'high' | 'zero' | 'nomad';

export type StartOverrideField = 'townCenterCount' | 'scouts' | 'villagers' | 'food' | 'wood' | 'gold' | 'stone';

export const START_OVERRIDE_FIELDS: readonly StartOverrideField[] = [
  'townCenterCount',
  'scouts',
  'villagers',
  'food',
  'wood',
  'gold',
  'stone',
] as const;

export const START_FIELD_BOUNDS = {
  townCenterCount: { min: 0, max: 1, step: 1 },
  scouts: { min: 0, max: 3, step: 1 },
  villagers: { min: 1, max: 10, step: 1 },
  food: { min: 0, max: 3000, step: 100 },
  wood: { min: 0, max: 3000, step: 100 },
  gold: { min: 0, max: 3000, step: 100 },
  stone: { min: 0, max: 3000, step: 100 },
} as const;

/** 严格非负整数校验正则（拒绝前导零如 "00"、空白、符号、小数、科学计数法），表单与 URL 编解码共用。 */
export const STRICT_NON_NEG_INT_RE = /^(?:0|[1-9]\d*)$/;

export interface CustomStartOverrides {
  readonly townCenterCount?: 0 | 1;
  readonly scouts?: number;
  readonly villagers?: number;
  readonly food?: number;
  readonly wood?: number;
  readonly gold?: number;
  readonly stone?: number;
}

export interface InitialSetupConfig {
  readonly version: typeof START_CONFIG_SCHEMA_VERSION;
  readonly preset: StartConditionPresetId;
  readonly overrides: CustomStartOverrides;
}

export const DEFAULT_INITIAL_SETUP_CONFIG: InitialSetupConfig = Object.freeze({
  version: START_CONFIG_SCHEMA_VERSION,
  preset: 'standard',
  overrides: Object.freeze({}),
});

export interface StartPresetMeta {
  readonly id: StartConditionPresetId;
  readonly labelZh: string;
  readonly sourceBadgeZh: string;
  readonly icon: 'flag' | 'package' | 'building-2' | 'flask-conical' | 'map';
  readonly baseTownCenterCount: 0 | 1;
  readonly baseScouts: number;
  readonly baseVillagers: number;
  readonly baseStock: Readonly<Stock>;
  readonly stockDeltaFromStandard: Readonly<Stock> | null;
  readonly sourceNoteZh: string;
}

export const STANDARD_BASE_STOCK: Readonly<Stock> = Object.freeze({ food: 200, wood: 200, gold: 100, stone: 200 });

export const START_PRESET_METAS: readonly StartPresetMeta[] = Object.freeze([
  Object.freeze({
    id: 'standard',
    labelZh: '标准开局',
    sourceBadgeZh: '本站标准',
    icon: 'flag',
    baseTownCenterCount: 1,
    baseScouts: 1,
    baseVillagers: 3,
    baseStock: STANDARD_BASE_STOCK,
    stockDeltaFromStandard: Object.freeze({ food: 0, wood: 0, gold: 0, stone: 0 }),
    sourceNoteZh: '按当前文明计算，手改值就是实际持有量。',
  }),
  Object.freeze({
    id: 'medium',
    labelZh: '中等资源',
    sourceBadgeZh: '资料参考，可调整',
    icon: 'package',
    baseTownCenterCount: 1,
    baseScouts: 1,
    baseVillagers: 3,
    baseStock: Object.freeze({ food: 500, wood: 500, gold: 300, stone: 400 }),
    stockDeltaFromStandard: Object.freeze({ food: 300, wood: 300, gold: 200, stone: 200 }),
    sourceNoteZh: '随机地图设置资料，未核对同版客户端。',
  }),
  Object.freeze({
    id: 'high',
    labelZh: '高资源',
    sourceBadgeZh: '资料参考，可调整',
    icon: 'building-2',
    baseTownCenterCount: 1,
    baseScouts: 1,
    baseVillagers: 3,
    baseStock: Object.freeze({ food: 1000, wood: 1000, gold: 700, stone: 800 }),
    stockDeltaFromStandard: Object.freeze({ food: 800, wood: 800, gold: 600, stone: 600 }),
    sourceNoteZh: '随机地图设置资料，未核对同版客户端。',
  }),
  Object.freeze({
    id: 'zero',
    labelZh: '无初始资源',
    sourceBadgeZh: '本站试算',
    icon: 'flask-conical',
    baseTownCenterCount: 1,
    baseScouts: 1,
    baseVillagers: 3,
    baseStock: Object.freeze({ food: 0, wood: 0, gold: 0, stone: 0 }),
    stockDeltaFromStandard: null,
    sourceNoteZh: '覆盖文明开场的四项赠减，后续奖励照常。',
  }),
  Object.freeze({
    id: 'nomad',
    labelZh: '游牧开局',
    sourceBadgeZh: '条件试算',
    icon: 'map',
    baseTownCenterCount: 0,
    baseScouts: 0,
    baseVillagers: 3,
    baseStock: STANDARD_BASE_STOCK,
    stockDeltaFromStandard: null,
    sourceNoteZh: '标准游牧的首城补给按建造费计算。',
  }),
]);

export const START_PRESET_META_BY_ID: Readonly<Record<StartConditionPresetId, StartPresetMeta>> = Object.freeze(
  Object.fromEntries(START_PRESET_METAS.map((m) => [m.id, m])) as Record<StartConditionPresetId, StartPresetMeta>,
);

export interface DeferredFirstTcEffects {
  readonly bonusVillagers: readonly { readonly tech: number; readonly count: number }[];
  readonly resourceGrant: Readonly<Stock>;
  readonly bonusBuildings: readonly number[];
  readonly deferredTechIds: readonly number[];
}

export type NomadTrialFailureCodeKind =
  | 'release_gated'
  | 'missing_walk_path'
  | 'unverified_supply'
  | 'unverified_civ_rule';

export type OpeningPlayability =
  | { readonly kind: 'playable'; readonly mode: 'standard_full' | 'generic_zero_tc_full' | 'nomad_first_vil_trial' }
  | {
      readonly kind: 'restricted_nomad';
      readonly reasonZh: string;
      readonly canViewMap: boolean;
      readonly canRecoverGenericStandard: boolean;
    }
  | {
      readonly kind: 'map_conflict';
      readonly conflictKind: 'map_requires_tc' | 'nomad_requires_3v_0s_0tc';
      readonly mapId: string;
      readonly mapNameZh: string;
      readonly reasonZh: string;
      readonly canConvertToGenericKeepingOverrides: boolean;
    }
  | {
      readonly kind: 'missing_evidence';
      readonly missingItemsZh: readonly string[];
      readonly canManualStockFill: boolean;
      readonly failureCode?: Exclude<NomadTrialFailureCodeKind, 'release_gated'>;
      readonly headlineZh?: string;
      readonly canViewFranksExample?: boolean;
    };

export interface ResolvedOpeningState {
  readonly config: InitialSetupConfig;
  readonly civ: string;
  readonly effectiveMapId: string | null;
  readonly isCustomized: boolean;
  readonly overriddenFields: readonly StartOverrideField[];
  readonly displayTitleZh: string;
  readonly presetBaseStock: Readonly<Stock>;
  readonly civBaseline: {
    readonly townCenterCount: 0 | 1;
    readonly scouts: number;
    readonly villagers: number;
    readonly stock: Readonly<Stock>;
  };
  readonly townCenterCount: 0 | 1;
  readonly villagers: number;
  readonly scouts: number;
  readonly scoutUnitId: number | null;
  readonly startingBuildings: readonly number[];
  readonly stock: Readonly<Stock>;
  readonly popUsed: number;
  readonly popCap: number;
  readonly overPop: boolean;
  readonly noHouses: boolean;
  readonly tcPopulationPerTc: number;
  readonly firstTcEffectiveCost: Readonly<Stock>;
  readonly firstTcBaseBuildTimeSec: number;
  readonly nomadSupplyIncluded: Readonly<Stock>;
  readonly deferredOnFirstTc: DeferredFirstTcEffects;
  readonly nonMineStartingDelta: { readonly gold: number; readonly stone: number };
  readonly playability: OpeningPlayability;
}

export interface ZeroTcCampStep {
  readonly buildingId: number;
  readonly cost: Readonly<Stock>;
  readonly unlocks: readonly ('food' | 'wood' | 'stone')[];
  readonly gatherTaskAfterBuilt: 'wood' | 'stone' | 'berries' | 'hunt';
}

export type ZeroTcFeasibilityCheck =
  | {
      readonly kind: 'build_tc_immediately';
      readonly tcCost: Readonly<Stock>;
      readonly buildersCount: number;
    }
  | {
      readonly kind: 'build_dropoff_then_tc';
      readonly tcCost: Readonly<Stock>;
      readonly campSequence: readonly ZeroTcCampStep[];
    }
  | {
      readonly kind: 'no_legal_action';
      readonly deficits: readonly { readonly res: Res; readonly need: number; readonly have: number; readonly shortfall: number }[];
      readonly reasonZh: string;
      readonly canAdjustFood: boolean;
      readonly canAdjustWood: boolean;
      readonly canAdjustStone: boolean;
    };

export interface NoLegalActionDiagnosis {
  readonly kind: 'zero_tc_unaffordable';
  readonly requiredTcCost: Readonly<Stock>;
  readonly deficits: readonly { readonly res: Res; readonly need: number; readonly have: number; readonly shortfall: number }[];
  readonly reasonZh: string;
  readonly canAdjustFood: boolean;
  readonly canAdjustWood: boolean;
  readonly canAdjustStone: boolean;
}

export interface NomadTrialResolution {
  readonly supported: true;
  readonly walkToTcMaxTiles: number;
  readonly supplyVerified: boolean;
  readonly supplyBasisZh: string;
  readonly arrivalEvents: readonly {
    readonly atSec: number;
    readonly villagerIndex: number;
    readonly walkTiles: number;
  }[];
}

export type NomadTrialResult =
  | NomadTrialResolution
  | {
      readonly supported: false;
      readonly reasonZh: string;
      readonly canManualStockFill: boolean;
      readonly failureCode?: NomadTrialFailureCodeKind;
      readonly headlineZh?: string;
      readonly missingRuleZh?: string;
    };

export interface NomadModelProvider {
  readonly version: 1;
  resolveNomadTrial(input: {
    readonly civ: string;
    readonly opening: ResolvedOpeningState;
    readonly tier: 'min' | 'typical' | 'max';
    readonly eco: EcoData;
  }): NomadTrialResult;
}

let registeredNomadProvider: NomadModelProvider | null = null;
export function getNomadModelProvider(): NomadModelProvider | null {
  return registeredNomadProvider;
}
export function registerNomadModelProvider(provider: NomadModelProvider | null): void {
  registeredNomadProvider = provider;
}

export function cloneInitialSetupConfig(cfg: InitialSetupConfig): InitialSetupConfig {
  return { version: START_CONFIG_SCHEMA_VERSION, preset: cfg.preset, overrides: { ...cfg.overrides } };
}

export function listOverriddenFields(overrides: CustomStartOverrides): StartOverrideField[] {
  return START_OVERRIDE_FIELDS.filter((f) => overrides[f] !== undefined);
}

export function isInitialSetupCustomized(cfg: InitialSetupConfig): boolean {
  return listOverriddenFields(cfg.overrides).length > 0;
}

export function isDefaultStandardOpening(cfg: InitialSetupConfig): boolean {
  return cfg.preset === 'standard' && !isInitialSetupCustomized(cfg);
}
