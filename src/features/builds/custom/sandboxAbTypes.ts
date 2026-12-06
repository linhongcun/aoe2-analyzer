/**
 * 沙盘 A/B 控制变量对照纯类型与 URL 键常量（issue 1953 · Rule 4 冻结契约）。
 * 严禁任何非 import type 的运行期导入（100% CORE-free 与 ECO-free），保障冷载入口与 customBuildCodec 安全复用。
 */
import type { HarassmentEvent } from '../../../domain/buildHarassmentTypes';
import type { DistanceTier } from '../../../domain/mapModelTypes';
import type { CustomBuildDraft } from './customBuildCodec';

/** 步骤 02 三工作区模式（canonical URL mode 值为省略 | 'custom' | 'ab'） */
export type SandboxMode = 'classic' | 'custom' | 'ab';

export type SandboxSideKind = 'preset' | 'custom';

/** 计算口径徽标模型（严禁混标） */
export type SandboxCalcBasis =
  | { readonly kind: 'preset_steps'; readonly labelZh: '经典步骤实算' }
  | { readonly kind: 'custom_solved'; readonly labelZh: '自由推演 · 引擎求解' }
  | { readonly kind: 'custom_overrides'; readonly overrideCount: number; readonly labelZh: string };

/**
 * 经典预置步骤轨单侧配置（8/8 社区开局全支持，零漂移复现 BuildTimelineView 秒数）。
 * 下游扩展挂点（issue 1954 / issue 1955）：
 * - issue 1954 可追加可选字段 harassmentEvents?: readonly unknown[]（映射 URL ev / b_ev）
 * - issue 1955 可追加可选字段 horizonMinutes?: number | null（映射 hz / b_hz）与 tcPlan?: unknown（映射 tc / b_tc）
 */
export interface SandboxPresetSide {
  readonly kind: 'preset';
  readonly boId: string;
  readonly civ: string; // 'Generic' 或目录英文名
  readonly mapId: string | null;
  readonly tier: DistanceTier;
  readonly dist: number; // 1-10，默认 4
  readonly house: boolean; // 默认 true
  readonly harassmentEvents?: readonly HarassmentEvent[];
  readonly label?: string;
}

/** 自由推演求解轨单侧配置（完整复用 CustomBuildDraft，同样预留 issue 1954 / issue 1955 可选扩展挂点） */
export interface SandboxCustomSide {
  readonly kind: 'custom';
  readonly draft: CustomBuildDraft;
  readonly savedId?: string;
  readonly convertedFromBoId?: string;
  readonly conversionCaveats?: readonly string[];
  readonly label?: string;
}

export type SandboxSideConfig = SandboxPresetSide | SandboxCustomSide;

export type SandboxDiffKey =
  | 'kind'
  | 'boId'
  | 'civ'
  | 'mapEnv'
  | 'herd'
  | 'deer'
  | 'dist'
  | 'house'
  | 'targetAge'
  | 'loom'
  | 'ecoTechs'
  | 'buildings'
  | 'tcVillagers'
  | 'militaryProduction'
  | 'feudalTransition'
  | 'market'
  | 'maintenance'
  | 'overrides'
  | 'harassment'
  | 'horizon';

export type SandboxExperimentStatus = 'identical' | 'single' | 'multi';

export interface SandboxInputDiffItem {
  readonly key: SandboxDiffKey;
  readonly labelZh: string;
  readonly valueA: string;
  readonly valueB: string;
  readonly isLastChanged: boolean;
}

export interface SandboxCascadeAdjustment {
  readonly kind: 'removed_unit' | 'removed_building' | 'removed_tech' | 'normalized_building' | 'reconcile_notice' | 'free_tech_diff';
  readonly textZh: string;
  /** 核心产兵、封建过渡兵种或落地建筑被文明科技树自动移除时为 true */
  readonly affectsTarget: boolean;
}

export interface SandboxInputDiffResult {
  readonly status: SandboxExperimentStatus;
  readonly items: readonly SandboxInputDiffItem[];
  readonly count: number;
  readonly cascade: readonly SandboxCascadeAdjustment[];
  readonly targetChanged: boolean;
  readonly singleChangedItem: SandboxInputDiffItem | null;
  readonly keepableKey: SandboxDiffKey | null;
}

export interface SandboxAbState {
  readonly sideA: SandboxSideConfig;
  readonly sideB: SandboxSideConfig;
  readonly lastChangedKey: SandboxDiffKey | null;
  /** 一期解码保留并原样透传的未来扩展参数（ev/b_ev/tc/b_tc/hz/b_hz），一期零 UI */
  readonly preservedFutureParams: readonly (readonly [string, string])[];
  /** 非保留未知参数（如外部追踪参数） */
  readonly unknownParams: readonly (readonly [string, string])[];
}

export type SandboxPresetConversionResult =
  | {
      readonly ok: true;
      readonly draft: CustomBuildDraft;
      readonly boId: string;
      readonly caveats: readonly string[];
      readonly reconcileNotices: readonly string[];
    }
  | {
      readonly ok: false;
      readonly boId: string;
      readonly reason: 'unknown_bo' | 'water_dependent';
      readonly messageZh: string;
    };

export interface SandboxKeepOnlyResult {
  readonly state: SandboxAbState;
  readonly notices: readonly string[];
}

/** 对照组 B 增量 URL 键白名单（20 键，含 issue 1954 的 b_ev 与 issue 1955 的 b_hz），由冷载入口与编解码层共用。 */
export const SANDBOX_AB_B_KEYS = Object.freeze([
  'b_kind',
  'b_bo',
  'b_civ',
  'b_map',
  'b_tier',
  'b_herd',
  'b_age',
  'b_bld',
  'b_tech',
  'b_loom',
  'b_prod',
  'b_ft',
  'b_mkt',
  'b_maint',
  'b_deer',
  'b_dist',
  'b_house',
  'b_ov',
  'b_ev',
  'b_hz',
] as const);
export type SandboxAbBKey = (typeof SANDBOX_AB_B_KEYS)[number];

/** 保留透传的未来扩展 URL 参数白名单（tc / b_tc 继续前向无损透传，issue 1955 已启用 hz / b_hz）。 */
export const SANDBOX_FUTURE_EXTENSION_KEYS = Object.freeze(['tc', 'b_tc'] as const);
export type SandboxFutureExtensionKey = (typeof SANDBOX_FUTURE_EXTENSION_KEYS)[number];
