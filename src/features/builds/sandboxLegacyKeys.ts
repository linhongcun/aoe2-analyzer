/**
 * 沙盘已退役 URL 参数白名单与冷载清洗判定（issue 2012 / issue 2014）。
 * 严禁任何运行期依赖（100% 零 CORE / ECO / src/data / src/domain / React），
 * 供冷载壳 BuildOrderList.tsx、customBuildCodec.ts 与 useCustomBuildPlanner.ts 共用。
 */

/** 已下线的方案对比（mode=ab）方案 B 增量 URL 键白名单（精确 18 键）。 */
export const SANDBOX_LEGACY_AB_B_KEYS = Object.freeze([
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

/** 已退役的经典开局旧参数白名单（精确 5 键；含旧经典方案 B 键 b_bo / b_kind）。 */
export const SANDBOX_LEGACY_CLASSIC_KEYS = Object.freeze(['bo', 'b_bo', 'b_kind', 'view', 'var'] as const);

/** 保留前向无损透传的未来扩展 URL 参数白名单（2 键）。 */
export const SANDBOX_FUTURE_EXTENSION_KEYS = Object.freeze(['tc', 'b_tc'] as const);

/** 自由推演有效方案目标键（12 键，不含孤立版本号 v 与步号 step，用于区分空草稿与可自动求解配置）。 */
export const SANDBOX_CUSTOM_TARGET_KEYS = Object.freeze([
  'age',
  'bld',
  'tech',
  'loom',
  'prod',
  'ft',
  'mkt',
  'maint',
  'deer',
  'ov',
  'ev',
  'hz',
] as const);

/** 判定当前 URL 是否携带待父壳 BuildOrderList 清洗的已退役模式/方案 B/经典键（?mode=custom 除外）。 */
export function hasPendingSandboxLegacyClean(sp: URLSearchParams): boolean {
  const mode = sp.get('mode');
  if (mode !== null && mode !== 'custom') return true;
  if (SANDBOX_LEGACY_AB_B_KEYS.some((k) => sp.has(k))) return true;
  if (SANDBOX_LEGACY_CLASSIC_KEYS.some((k) => sp.has(k))) return true;
  return false;
}
