/**
 * 沙盘反事实 0ms 适用判定、林线摘要与轻量格式化纯函数（零 solver / simulateBuild / React / CORE 依赖，issue 2620）。
 */
import type { GoldRelocateReceipt } from './buildHarassmentTypes';
import type { BuildTimeline, WoodlineEndZoneSnapshot } from './buildSim';
import type { CampAssignmentTask } from './buildSimWoodline';
import type { CustomMarketGoal } from './customBuildPlanner/types';

const pad2 = (n: number) => String(Math.floor(n)).padStart(2, '0');

export function formatWholeClockMmSs(sec: number): string {
  const s = Math.max(0, Math.floor(sec + 1e-9));
  return `${pad2(Math.floor(s / 60))}:${pad2(s % 60)}`;
}

/** 按工种与 0 基区号格式化营地/林区名称，避免金木同号混称（issue 2587）。 */
export function formatCampZoneNameZh(zoneIndex: number | null | undefined, campTask: CampAssignmentTask | null | undefined): string {
  const hasZone = typeof zoneIndex === 'number' && Number.isFinite(zoneIndex) && zoneIndex >= 0;
  const num = hasZone ? Math.floor(zoneIndex) + 1 : null;
  if (campTask === 'wood') return num !== null ? `林区 ${num}` : '新增林区';
  if (campTask === 'gold') return num !== null ? `金区 ${num}` : '新增金区';
  if (campTask === 'stone') return num !== null ? `石区 ${num}` : '新增石区';
  if (campTask === 'berries') return num !== null ? `果区 ${num}` : '新增果区';
  return num !== null ? `资源区 ${num}` : '新增营地';
}

export function summarizeWoodlineChipText(zones: readonly WoodlineEndZoneSnapshot[] | undefined): string {
  if (zones === undefined) return '林线状态未知';
  if (zones.length === 0) return '无伐木林区';
  let maxExtra = 0;
  let anyResetOrPeak = false;
  for (const z of zones) {
    if (z.extraTiles > maxExtra) maxExtra = z.extraTiles;
    if (z.wasReset || z.peakExtraTiles > 0) anyResetOrPeak = true;
  }
  if (maxExtra > 0) return `林线最远退 ${Math.round(maxExtra * 10) / 10} 格`;
  if (anyResetOrPeak) return '林线已重置（当前 0 格）';
  return '林线未退格';
}

export type GoldRelocateCompareEntryKind =
  | 'short_circuit_unbuilt'
  | 'no_relocation'
  | 'primary_build_vs_tc'
  | 'secondary_build_vs_tc'
  | 'secondary_tc_vs_build';

/** 模块 B：次金回执 7 态分流（优先短路 unbuilt_insufficient_resources）。 */
export function classifyGoldRelocateCompareEntry(receipt: GoldRelocateReceipt): GoldRelocateCompareEntryKind {
  if (receipt.campStatus === 'unbuilt_insufficient_resources') return 'short_circuit_unbuilt';
  if (receipt.campStatus === 'unbuilt_no_miners' || receipt.campStatus === 'after_sim_end') return 'no_relocation';
  if (receipt.campStrategy === 'walk_tc' || receipt.campStatus === 'walk_tc') return 'secondary_tc_vs_build';
  return receipt.campWaitResourceSec >= 30 ? 'primary_build_vs_tc' : 'secondary_build_vs_tc';
}

/** 模块 C：竞技场拍堡「市场买石 2 手」唯一资格判定（不含营垒 1251 与产兵需求）。 */
export function isArenaCastleBuyStoneEligible(input: {
  readonly mapId: string | null;
  readonly buildings: readonly { readonly buildingId: number; readonly count: number }[];
  readonly marketStrategy: CustomMarketGoal['strategy'];
}): boolean {
  return (
    input.mapId === 'arena' &&
    input.marketStrategy === 'none' &&
    input.buildings.some((b) => b.buildingId === 82 && b.count >= 1)
  );
}

export type CounterfactualKind = 'woodline' | 'arena_castle' | 'harassment_gold';

export interface CounterfactualApplicability {
  readonly woodline: boolean;
  readonly arenaCastle: boolean;
  readonly harassmentGold: boolean;
  readonly woodlineKnownNonComputable: boolean;
  readonly harassmentKnownNonComputable: boolean;
  readonly goldRelocateReceipt: GoldRelocateReceipt | null;
  readonly applicableCount: number;
}

/** 零求解耗时计算三项反事实适用性与已知不可算标记（issue 2620）。 */
export function evaluateCounterfactualApplicability(input: {
  readonly mapId: string | null;
  readonly buildings: readonly { readonly buildingId: number; readonly count: number }[];
  readonly marketStrategy: CustomMarketGoal['strategy'];
  readonly timeline: BuildTimeline | null;
  readonly hasOrder: boolean;
  readonly hasSimOptions: boolean;
  readonly isFeasible: boolean;
}): CounterfactualApplicability {
  const mt = input.timeline?.macroTrace;
  const obs = input.timeline?.observationTrace;
  const woodline = Boolean(mt);
  const hasRefreshOrReloc = Boolean(mt && ((mt.woodlineRefreshes ?? 0) > 0 || (mt.muleRelocations ?? 0) > 0));
  const woodlineKnownNonComputable =
    woodline && (!obs || !input.hasOrder || !input.hasSimOptions || !hasRefreshOrReloc);

  const arenaCastle =
    input.isFeasible &&
    isArenaCastleBuyStoneEligible({
      mapId: input.mapId,
      buildings: input.buildings,
      marketStrategy: input.marketStrategy,
    });

  const goldRelocateReceipt =
    input.timeline?.harassmentReport?.receipts.find((r): r is GoldRelocateReceipt => r.type === 'gold_relocate') ?? null;
  const harassmentGold = goldRelocateReceipt !== null;
  const entry = goldRelocateReceipt ? classifyGoldRelocateCompareEntry(goldRelocateReceipt) : null;
  const harassmentKnownNonComputable = entry === 'short_circuit_unbuilt' || entry === 'no_relocation';

  const applicableCount = (woodline ? 1 : 0) + (arenaCastle ? 1 : 0) + (harassmentGold ? 1 : 0);
  return {
    woodline,
    arenaCastle,
    harassmentGold,
    woodlineKnownNonComputable,
    harassmentKnownNonComputable,
    goldRelocateReceipt,
    applicableCount,
  };
}
