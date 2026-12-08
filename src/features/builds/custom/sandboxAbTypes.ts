/**
 * 沙盘方案对比纯类型与 URL 键常量（issue 1953 / issue 2005）。
 * 严禁任何非 import type 的运行期导入（100% CORE-free 与 ECO-free），保障冷载入口与 customBuildCodec 安全复用。
 */
import type { HarassmentEvent } from '../../../domain/buildHarassmentTypes';
import type { DistanceTier } from '../../../domain/mapModelTypes';
import type { CustomBuildDraft } from './customBuildCodec';

/** 三工作区模式（canonical URL mode 值为省略 | 'custom' | 'ab'） */
export type SandboxMode = 'classic' | 'custom' | 'ab';

/** 计算口径徽标模型（严禁混标） */
export type SandboxCalcBasis =
  | { readonly kind: 'preset_steps'; readonly labelZh: '经典步骤实算' }
  | { readonly kind: 'custom_solved'; readonly labelZh: '自由推演求解' };

/** 经典预置步骤轨单侧配置（8/8 社区开局全支持，零漂移复现 BuildTimelineView 秒数）。 */
export interface SandboxPresetSide {
  readonly kind: 'preset';
  readonly boId: string;
  readonly civ: string; // 'Generic' 或目录英文名
  readonly mapId: string | null;
  readonly tier: DistanceTier;
  readonly dist: number; // 1-10，默认 4
  readonly house: boolean; // 默认 true
  readonly harassmentEvents?: readonly HarassmentEvent[];
}

/** 自由推演求解轨单侧配置（完整复用 CustomBuildDraft）。 */
export interface SandboxCustomSide {
  readonly kind: 'custom';
  readonly draft: CustomBuildDraft;
}

export type SandboxSideConfig = SandboxPresetSide | SandboxCustomSide;

export interface SandboxCascadeAdjustment {
  readonly kind: 'removed_unit' | 'removed_building' | 'removed_tech' | 'normalized_building' | 'reconcile_notice' | 'free_tech_diff';
  readonly textZh: string;
  /** 核心产兵、封建过渡兵种或落地建筑被文明科技树自动移除时为 true */
  readonly affectsTarget: boolean;
}

export interface SandboxSideDiffSummary {
  readonly hasDiff: boolean;
  readonly cascade: readonly SandboxCascadeAdjustment[];
  readonly targetChanged: boolean;
  readonly cascadeSummaryZh: string | null;
}

export interface SandboxAbState {
  readonly sideA: SandboxSideConfig;
  readonly sideB: SandboxSideConfig;
  /** 解码保留并原样透传的未来扩展参数（tc/b_tc） */
  readonly preservedFutureParams: readonly (readonly [string, string])[];
  /** 非保留未知参数（如外部追踪参数） */
  readonly unknownParams: readonly (readonly [string, string])[];
}

/** 方案 B 增量 URL 键白名单（20 键，含 issue 1954 的 b_ev 与 issue 1955 的 b_hz），由冷载入口与编解码层共用。 */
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

/** 保留透传的未来扩展 URL 参数白名单（tc / b_tc 继续前向无损透传，issue 1955 已启用 hz / b_hz）。 */
export const SANDBOX_FUTURE_EXTENSION_KEYS = Object.freeze(['tc', 'b_tc'] as const);
