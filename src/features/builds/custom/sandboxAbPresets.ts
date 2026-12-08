/**
 * 沙盘方案对比计算口径、快照解析与短标签消歧辅助（issue 1953 / issue 2005）。
 * 零 React 依赖，可独立单测；仅位于懒加载自定义分包内。
 */
import { civByEn } from '../../../data';
import { buildOrders } from '../../../data/buildOrders';
import { cloneHarassmentEvents, encodeHarassmentParam } from '../../../domain/buildHarassment';
import { BUILD_MAP_TIER_LABELS, getSandboxMapPhysicalModel } from '../../../domain/buildMapEnv';
import { AGE_SHORT_ZH } from '../../../domain/ratings';
import { summarizeActiveHarassmentPills } from '../harassmentPresets';
import { resolveCompareSlot, snapshotFromTemplate, type CompareSlotSnapshot } from './buildCompareSlots';
import { cloneCustomBuildDraft } from './customBuildCodec';
import type { CustomPlannerDataContext } from './customBuildCatalog';
import type { PlannerContext } from './plannerAdapter';
import type { SandboxCalcBasis, SandboxSideConfig } from './sandboxAbTypes';

const UNIT_SHORT_ALIAS: Readonly<Record<string, string>> = {
  斥候骑兵: '斥候',
  弓箭手: '弓手',
  精锐战车: '战车',
};

const civShortOf = (civ: string): string => (civ === 'Generic' ? '通用' : (civByEn(civ)?.zh ?? civ));

const mapShortOf = (mapId: string | null): string => {
  if (mapId === null) return '通用';
  if (mapId === 'arena') return '竞技场';
  if (mapId === 'arabia') return '阿拉伯';
  return getSandboxMapPhysicalModel(mapId)?.name ?? mapId;
};

function unitShortOf(ctx: CustomPlannerDataContext, unitId: number): string {
  const zh = ctx.core.unitById[unitId]?.zh;
  if (!zh) return '兵';
  return UNIT_SHORT_ALIAS[zh] ?? zh;
}

function baseShortLabel(ctx: CustomPlannerDataContext, side: SandboxSideConfig): string {
  if (side.kind === 'preset') {
    const boName = buildOrders.find((b) => b.id === side.boId)?.name.zh ?? side.boId;
    return `${civShortOf(side.civ)} · ${boName}`;
  }
  const civShort = civShortOf(side.draft.civ);
  const totalTc = 1 + (side.draft.buildings.find((b) => b.buildingId === 109)?.count ?? 0);
  const m0 = side.draft.militaryProduction[0];
  if (m0) {
    const suffix = side.draft.militaryProduction.length > 1 ? '等' : '';
    return `${civShort} · ${totalTc}TC ${m0.count}${unitShortOf(ctx, m0.unitId)}${suffix}`;
  }
  return `${civShort} · ${totalTc}TC 产民`;
}

export function calcBasisOfSide(side: SandboxSideConfig): SandboxCalcBasis {
  if (side.kind === 'preset') {
    return { kind: 'preset_steps', labelZh: '经典步骤实算' };
  }
  return { kind: 'custom_solved', labelZh: '自由推演求解' };
}

export function cloneSandboxSide(side: SandboxSideConfig): SandboxSideConfig {
  if (side.kind === 'preset') {
    const ev = cloneHarassmentEvents(side.harassmentEvents);
    return {
      kind: 'preset',
      boId: side.boId,
      civ: side.civ,
      mapId: side.mapId,
      tier: side.tier,
      dist: side.dist,
      house: side.house,
      ...(ev.length ? { harassmentEvents: ev } : {}),
    };
  }
  return {
    kind: 'custom',
    draft: cloneCustomBuildDraft(side.draft),
  };
}

export function snapshotFromSandboxSide(ctx: PlannerContext, side: SandboxSideConfig): CompareSlotSnapshot | null {
  if (side.kind === 'preset') {
    return snapshotFromTemplate(ctx, side.boId, side.civ, {
      mapId: side.mapId,
      tier: side.tier,
      dist: side.dist,
      house: side.house,
      harassmentEvents: side.harassmentEvents,
    });
  }
  return resolveCompareSlot({
    ctx,
    source: {
      kind: 'sandbox_custom',
      draft: side.draft,
    },
  });
}

/** 生成简洁可辨识的单侧短标签；当另一侧同名碰撞时按地图/档位、骚扰、推演时长、目标时代、市场策略逐级消歧。 */
export function formatSandboxSideShortLabel(
  ctx: CustomPlannerDataContext,
  side: SandboxSideConfig,
  otherSide?: SandboxSideConfig,
): string {
  const base = baseShortLabel(ctx, side);
  if (!otherSide || base !== baseShortLabel(ctx, otherSide)) return base;

  const mapSide = side.kind === 'preset' ? side.mapId : side.draft.mapId;
  const tierSide = side.kind === 'preset' ? side.tier : side.draft.tier;
  const mapOther = otherSide.kind === 'preset' ? otherSide.mapId : otherSide.draft.mapId;
  const tierOther = otherSide.kind === 'preset' ? otherSide.tier : otherSide.draft.tier;
  if (mapSide !== mapOther || (mapSide !== null && tierSide !== tierOther)) {
    const tag = mapSide === mapOther && mapSide !== null ? `${mapShortOf(mapSide)}·${BUILD_MAP_TIER_LABELS[tierSide]}` : mapShortOf(mapSide);
    return `${base} · ${tag}`;
  }

  const evSide = side.kind === 'preset' ? (side.harassmentEvents ?? []) : side.draft.harassmentEvents;
  const evOther = otherSide.kind === 'preset' ? (otherSide.harassmentEvents ?? []) : otherSide.draft.harassmentEvents;
  if (encodeHarassmentParam(evSide) !== encodeHarassmentParam(evOther)) {
    if ((evSide.length > 0) !== (evOther.length > 0)) {
      return `${base} · ${evSide.length > 0 ? '受骚扰' : '无骚扰'}`;
    }
    const pillTag = summarizeActiveHarassmentPills(evSide).join('+') || '受骚扰';
    return `${base} · ${pillTag}`;
  }

  if (side.kind === 'custom' && otherSide.kind === 'custom') {
    if (side.draft.horizonMin !== otherSide.draft.horizonMin) {
      return `${base} · ${side.draft.horizonMin !== null ? `至 ${side.draft.horizonMin}:00` : '常规'}`;
    }
    if (side.draft.targetAge !== otherSide.draft.targetAge) {
      return `${base} · ${AGE_SHORT_ZH[side.draft.targetAge]}时代`;
    }
    if (side.draft.market.strategy !== otherSide.draft.market.strategy) {
      return `${base} · ${side.draft.market.strategy === 'none' ? '无市场' : '用市场'}`;
    }
  }

  return base;
}

/** 生成手机 <=720px 折叠方案卡单行摘要（文明 · 地图档位 · 时长/TC 或经典名 · 骚扰）。 */
export function buildSideMobileSummary(side: SandboxSideConfig): string {
  const civShort = civShortOf(side.kind === 'preset' ? side.civ : side.draft.civ);
  const mapId = side.kind === 'preset' ? side.mapId : side.draft.mapId;
  const tier = side.kind === 'preset' ? side.tier : side.draft.tier;
  const mapTag = mapId === null ? '通用陆图' : `${mapShortOf(mapId)} 1v1 ${BUILD_MAP_TIER_LABELS[tier]}`;
  const ev = side.kind === 'preset' ? (side.harassmentEvents ?? []) : side.draft.harassmentEvents;
  const harassTag = ev.length > 0 ? summarizeActiveHarassmentPills(ev).join('+') || '受骚扰' : '';

  if (side.kind === 'preset') {
    const boName = buildOrders.find((b) => b.id === side.boId)?.name.zh ?? side.boId;
    return [civShort, mapTag, boName, harassTag].filter(Boolean).join(' · ');
  }

  const totalTc = 1 + (side.draft.buildings.find((b) => b.buildingId === 109)?.count ?? 0);
  const horizonTag = side.draft.horizonMin !== null ? `至 ${side.draft.horizonMin}:00` : `${AGE_SHORT_ZH[side.draft.targetAge]}常规`;
  return [civShort, mapTag, horizonTag, `${totalTc} TC`, harassTag].filter(Boolean).join(' · ');
}
