/**
 * 外部骚扰纯领域工具、3 套实战预设、文明投放建筑映射、距离解析与确定性排序（issue 1954）。
 * 100% CORE-free、ECO-free、mapModels-free（地图与报价均由调用方显式传参），保障冷载分包与零循环守卫。
 * 校验与 URL 编解码位于同层 buildHarassmentCodec.ts 并由本文件统一 re-export。
 */
import type { SiteDistances } from './buildSimPhysics';
import type { Stock } from './buildSim';
import { resolveEffectiveForestTier, resolveMapCalibrationSummary } from './mapCalibrationSummary';
import { BUILD_MAP_TIER_LABELS } from './buildMapEnv';
import type { DistanceTier, MapPhysicalModel } from './mapModelTypes';
import {
  HARASSMENT_BOUNDS,
  type GoldRelocateEvent,
  type GoldRelocateTargetSite,
  type HarassmentEvent,
  type HarassmentMapGoldDefaults,
  type ResolvedGoldRelocateDistances,
} from './buildHarassmentTypes';

export {
  HARASSMENT_TASK_LABELS_ZH,
  cloneHarassmentEvents,
  decodeHarassmentAbOverride,
  decodeHarassmentParam,
  encodeHarassmentAbDiff,
  encodeHarassmentParam,
  eventToDraftRow,
  formatHarassmentClock,
  parseTimeInputSec,
  summarizeHarassmentEvent,
  summarizeHarassmentEvents,
  validateHarassmentEventDrafts,
  validateHarassmentEvents,
  type HarassmentDraftRowErrors,
  type HarassmentDraftValidationResult,
  type HarassmentEventDraftRow,
} from './buildHarassmentCodec';

const MULE_CART_CIVS = new Set(['Armenians', 'Georgians']);
const SETTLEMENT_CIVS = new Set(['Incas', 'Mapuche', 'Muisca', 'Tupi']);

export interface HarassmentPresetDef {
  readonly id: 'scout-wood-1030' | 'gold-relocate-camp-1200' | 'gold-relocate-tc-1200';
  readonly titleZh: string;
  readonly subZh: string;
  readonly event: HarassmentEvent;
}

export const HARASSMENT_PRESETS: readonly HarassmentPresetDef[] = Object.freeze([
  {
    id: 'scout-wood-1030',
    titleZh: '10:30 斥候冲林',
    subZh: '伐木 4 人 · 抵 TC 驻留 30 秒',
    event: { type: 'raid_shelter', atSec: 630, task: 'wood', count: 4, durationSec: 30 },
  },
  {
    id: 'gold-relocate-camp-1200',
    titleZh: '12:00 转次金补营',
    subZh: '默认补建投放建筑 · 持续至结束',
    event: { type: 'gold_relocate', atSec: 720, campStrategy: 'build_camp', targetSite: 'secondary' },
  },
  {
    id: 'gold-relocate-tc-1200',
    titleZh: '12:00 转次金回 TC',
    subZh: '省补营木料 · 长途回 TC 交仓',
    event: { type: 'gold_relocate', atSec: 720, campStrategy: 'walk_tc', targetSite: 'secondary' },
  },
]);

const round1 = (x: number) => Math.round(x * 10) / 10;
const clamp = (x: number, min: number, max: number) => Math.min(max, Math.max(min, x));
const fmtTileNum = (x: number) => {
  const r = round1(x);
  return Number.isInteger(r) ? String(r) : r.toFixed(1);
};

/** 同源 56 文明采矿投放建筑映射（584 采矿场 / 1808 骡车 / 2556 聚落），零 validateGoal 依赖。 */
export function normalizeMiningDropOffBuilding(civ: string): {
  readonly buildingId: number;
  readonly nameZh: string;
  readonly popBonus: number;
  readonly assumptionNoteZh: string | null;
} {
  if (MULE_CART_CIVS.has(civ)) {
    return {
      buildingId: 1808,
      nameZh: '骡车',
      popBonus: 0,
      assumptionNoteZh: '亚美尼亚/格鲁吉亚按新建付费骡车计，不含原主金骡车免费迁徙',
    };
  }
  if (SETTLEMENT_CIVS.has(civ)) {
    return {
      buildingId: 2556,
      nameZh: '聚落',
      popBonus: civ === 'Incas' ? 10 : 5,
      assumptionNoteZh: null,
    };
  }
  return {
    buildingId: 584,
    nameZh: '采矿场',
    popBonus: 0,
    assumptionNoteZh: null,
  };
}

/** 根据引擎同源实算报价组装次金补建投放建筑的中文展示摘要。 */
export function describeCivMiningCamp(
  civ: string,
  quote: { readonly buildingId: number; readonly cost: Stock; readonly buildTime: number; readonly builderMultiplier: number; readonly popBonus: number },
): { readonly nameZh: string; readonly costTextZh: string; readonly summaryZh: string; readonly noteZh: string | null } {
  const norm = normalizeMiningDropOffBuilding(civ);
  const costParts: string[] = [];
  const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));
  if (quote.cost.food > 0) costParts.push(`${fmt(quote.cost.food)} 食`);
  if (quote.cost.wood > 0) costParts.push(`${fmt(quote.cost.wood)} 木`);
  if (quote.cost.gold > 0) costParts.push(`${fmt(quote.cost.gold)} 金`);
  if (quote.cost.stone > 0) costParts.push(`${fmt(quote.cost.stone)} 石`);
  const costTextZh = costParts.length ? costParts.join(' ') : '0 木';
  const effSingleSec = quote.builderMultiplier > 1e-9 ? round1(quote.buildTime / quote.builderMultiplier) : quote.buildTime;
  const parts = [costTextZh, `单人 ${fmtTileNum(effSingleSec)} 秒`];
  if (quote.popBonus > 0) parts.push(`+${quote.popBonus} 人口`);
  let noteZh: string | null = norm.assumptionNoteZh;
  if (civ === 'Japanese' && quote.buildingId === 584) noteZh = '日本经济营地 -50% 木';
  else if (civ === 'Malians' && quote.buildingId === 584) noteZh = '马里建筑 -15% 木';
  else if (civ === 'Armenians' && quote.buildingId === 1808) noteZh = '亚美尼亚骡车 -25% 费；不含旧骡车免费迁徙';
  else if (civ === 'Muisca' && quote.buildingId === 2556) noteZh = '穆伊斯卡聚落木费折后实算';
  else if (civ === 'Spanish' && quote.builderMultiplier > 1.01) noteZh = '西班牙建造提速 +30%';
  else if (civ === 'Romans' && quote.builderMultiplier > 1.01) noteZh = '罗马村民工作效率 +5%';
  return {
    nameZh: norm.nameZh,
    costTextZh,
    summaryZh: `${norm.nameZh}（${parts.join(' · ')}）${noteZh ? ` · ${noteZh}` : ''}`,
    noteZh,
  };
}

const round2 = (x: number) => Math.round(x * 100) / 100;

/**
 * 从已建模地图物理模型提取次金/副金、转场下界与三金物理默认距（零 mapModels.json 运行期耦合，与 extractMapGoldRelocateDistances 同源对齐）。
 */
export function extractMapGoldRelocateDefaults(
  model: MapPhysicalModel | null | undefined,
  tier: DistanceTier = 'typical',
): HarassmentMapGoldDefaults | undefined {
  if (!model) return undefined;
  const isForestChoke = model.topology?.enclosedKind === 'forest_choke';
  const hasPresetWall = model.startingAssets?.initialPresetWall === true;
  const effectiveTier: DistanceTier = isForestChoke ? resolveEffectiveForestTier(model, tier) : tier;
  const bfTierZh = isForestChoke && resolveMapCalibrationSummary(model).canUseMultiSeedTiers ? BUILD_MAP_TIER_LABELS[effectiveTier] : '样本中位';
  const rawScript = model.rmsAnchor?.scriptFile || `${model.name} RMS`;
  const scriptBase = rawScript.split('/').pop() ?? rawScript;

  const insideGoldClusters = model.zones?.inside?.gold?.clusters ?? [];
  const outsideNearGoldClusters = model.zones?.outsideNear?.gold?.clusters ?? [];
  const secInside = insideGoldClusters.find((c) => c.id === 'secondary_gold');
  const secOutside = outsideNearGoldClusters.find((c) => c.id === 'secondary_gold');
  const secCluster = secInside ?? secOutside;

  let secondaryGoldToTcTiles: number | null = null;
  let sourceLabelZh = `${scriptBase} 副金脚本最小半径（非实走距）`;
  const secMeasured = model.distances?.secondaryGoldFromTcTiles;
  if (isForestChoke) {
    const walkable = secMeasured?.status === 'known' ? secMeasured.walkableCompanion?.range[effectiveTier] : undefined;
    if (typeof walkable !== 'number' || !Number.isFinite(walkable) || walkable < 0) return undefined;
    secondaryGoldToTcTiles = round2(walkable);
    sourceLabelZh = `黑森林 1v1 · ${bfTierZh}副金可走距离`;
  } else if (secMeasured?.status === 'known' && Number.isFinite(secMeasured.range[effectiveTier])) {
    secondaryGoldToTcTiles = round2(secMeasured.range[effectiveTier]);
    sourceLabelZh = `${model.name} ${model.matchSize} 录像实测直线下界`;
  } else {
    const secRadius = secCluster?.requestedRadiusFromPlayer?.[effectiveTier];
    if (typeof secRadius === 'number' && Number.isFinite(secRadius)) {
      secondaryGoldToTcTiles = round2(secRadius);
      sourceLabelZh = `${scriptBase} 副金脚本最小半径（非实走距）`;
    }
  }
  if (secondaryGoldToTcTiles === null) return undefined;

  const relocMeasured = model.distances?.mainGoldToSecondaryGoldTiles;
  let relocateWalkTiles: number | null = null;
  let relocateSourceLabelZh: string | null = null;
  if (isForestChoke) {
    const walkable = relocMeasured?.status === 'known' ? relocMeasured.walkableCompanion?.range[effectiveTier] : undefined;
    if (typeof walkable === 'number' && Number.isFinite(walkable) && walkable >= 0) {
      relocateWalkTiles = round2(walkable);
      relocateSourceLabelZh = `黑森林 1v1 · ${bfTierZh}主金至副金可走距离`;
    }
  } else if (relocMeasured?.status === 'known' && Number.isFinite(relocMeasured.range[effectiveTier])) {
    relocateWalkTiles = round2(relocMeasured.range[effectiveTier]);
    relocateSourceLabelZh = `${model.name} ${model.matchSize} 主金至备用金实测下界`;
  }

  const thirdCluster = outsideNearGoldClusters.find((c) => c.id === 'third_gold' || c.id === 'tertiary_gold');
  const thirdRaw = thirdCluster?.requestedRadiusFromPlayer?.[effectiveTier];
  const thirdRadius = typeof thirdRaw === 'number' && Number.isFinite(thirdRaw) ? round2(thirdRaw) : null;
  const thirdGoldIsOutsideWall = hasPresetWall && thirdRadius !== null;
  const thirdGoldTitle = thirdGoldIsOutsideWall ? '墙外三金' : isForestChoke ? '外圈三金' : '三金';
  const thirdSourceLabelZh = thirdRadius !== null ? `${scriptBase} ${thirdGoldTitle}脚本最小半径（非实走距）` : null;

  return {
    mapId: model.mapId,
    mapName: model.name,
    tier: effectiveTier,
    secondaryGoldToTcTiles,
    thirdGoldToTcTiles: thirdRadius,
    sourceLabelZh,
    relocateWalkTiles,
    relocateSourceLabelZh,
    thirdGoldIsOutsideWall,
    thirdSourceLabelZh,
    secondaryGoldOutsideInsideCap: !secInside && Boolean(secOutside),
  };
}

/** 解析主金转次金的双距离（次金回 TC 单程 + 主金至次金转场单程）与数据来源层级（PRD D5）。 */
export function resolveGoldRelocateDistances(
  event: GoldRelocateEvent,
  sd: Readonly<SiteDistances>,
  mapDefaults?: HarassmentMapGoldDefaults,
): ResolvedGoldRelocateDistances {
  const canUseThird = mapDefaults !== undefined && mapDefaults.thirdGoldToTcTiles !== null;
  const targetSite: GoldRelocateTargetSite = event.targetSite === 'third' && canUseThird ? 'third' : 'secondary';
  const isOutsideWallThirdGold = targetSite === 'third' && canUseThird && mapDefaults.thirdGoldIsOutsideWall !== false;
  const excludesInsideGoldCap =
    isOutsideWallThirdGold || (targetSite === 'third' && canUseThird) || (targetSite === 'secondary' && Boolean(mapDefaults?.secondaryGoldOutsideInsideCap));

  let secondaryGoldToTcTiles: number;
  let secondarySourceTier: ResolvedGoldRelocateDistances['secondarySourceTier'];
  let secondarySourceLabelZh: string;
  if (
    typeof event.secondaryGoldToTcTiles === 'number' &&
    Number.isFinite(event.secondaryGoldToTcTiles) &&
    event.secondaryGoldToTcTiles >= HARASSMENT_BOUNDS.tiles.min &&
    event.secondaryGoldToTcTiles <= HARASSMENT_BOUNDS.tiles.max
  ) {
    secondaryGoldToTcTiles = round1(clamp(event.secondaryGoldToTcTiles, HARASSMENT_BOUNDS.tiles.min, HARASSMENT_BOUNDS.tiles.max));
    secondarySourceTier = 'user_override';
    secondarySourceLabelZh = '用户显式覆写';
  } else if (targetSite === 'third' && mapDefaults?.thirdGoldToTcTiles != null) {
    secondaryGoldToTcTiles = mapDefaults.thirdGoldToTcTiles;
    secondarySourceTier = 'map_rms_radius';
    secondarySourceLabelZh = mapDefaults.thirdSourceLabelZh ?? mapDefaults.sourceLabelZh;
  } else if (mapDefaults) {
    secondaryGoldToTcTiles = mapDefaults.secondaryGoldToTcTiles;
    secondarySourceTier = 'map_rms_radius';
    secondarySourceLabelZh = mapDefaults.sourceLabelZh;
  } else {
    secondaryGoldToTcTiles = round1(clamp(sd.gold + 5, HARASSMENT_BOUNDS.tiles.min, HARASSMENT_BOUNDS.tiles.max));
    secondarySourceTier = 'generic_default';
    secondarySourceLabelZh = `默认情景输入（基准主金 ${fmtTileNum(sd.gold)} + 5 格，可覆写）`;
  }

  let relocateWalkTiles: number;
  let relocateSourceTier: ResolvedGoldRelocateDistances['relocateSourceTier'];
  let relocateSourceLabelZh: string;
  if (
    typeof event.relocateWalkTiles === 'number' &&
    Number.isFinite(event.relocateWalkTiles) &&
    event.relocateWalkTiles >= HARASSMENT_BOUNDS.tiles.min &&
    event.relocateWalkTiles <= HARASSMENT_BOUNDS.tiles.max
  ) {
    relocateWalkTiles = round1(clamp(event.relocateWalkTiles, HARASSMENT_BOUNDS.tiles.min, HARASSMENT_BOUNDS.tiles.max));
    relocateSourceTier = 'user_override';
    relocateSourceLabelZh = '用户显式覆写';
  } else if (targetSite === 'secondary' && mapDefaults?.relocateWalkTiles != null && Number.isFinite(mapDefaults.relocateWalkTiles)) {
    relocateWalkTiles = mapDefaults.relocateWalkTiles;
    relocateSourceTier = 'map_rms_radius';
    relocateSourceLabelZh = mapDefaults.relocateSourceLabelZh ?? mapDefaults.sourceLabelZh;
  } else {
    relocateWalkTiles = round1(clamp(Math.hypot(sd.gold, secondaryGoldToTcTiles), HARASSMENT_BOUNDS.tiles.min, HARASSMENT_BOUNDS.tiles.max));
    relocateSourceTier = 'orthogonal_formula';
    relocateSourceLabelZh = '正交几何公式估算（可覆写）';
  }

  return {
    targetSite,
    secondaryGoldToTcTiles,
    secondarySourceTier,
    secondarySourceLabelZh,
    relocateWalkTiles,
    relocateSourceTier,
    relocateSourceLabelZh,
    isOutsideWallThirdGold,
    excludesInsideGoldCap,
  };
}

/** 是否存在至少 1 条非零活跃外部骚扰事件（空数组或全 N=0 / T=0 返回 false，零分支恒等）。 */
export function hasActiveHarassmentEvents(events?: readonly HarassmentEvent[]): boolean {
  if (!events || events.length === 0) return false;
  for (let i = 0; i < events.length; i++) {
    const ev = events[i]!;
    if (ev.type === 'gold_relocate') return true;
    if (ev.type === 'raid_shelter' && ev.count > 0 && ev.durationSec > 0) return true;
  }
  return false;
}

export interface IndexedHarassmentEvent {
  readonly event: HarassmentEvent;
  readonly inputIndex: number;
}

/** D4 同刻稳定排序：atSec 升序 -> gold_relocate 先于 raid_shelter -> 输入序号升序。 */
export function sortHarassmentEventsDeterministic(events: readonly HarassmentEvent[]): IndexedHarassmentEvent[] {
  return events
    .map((event, inputIndex) => ({ event, inputIndex }))
    .sort((a, b) => {
      if (a.event.atSec !== b.event.atSec) return a.event.atSec - b.event.atSec;
      const typeOrderA = a.event.type === 'gold_relocate' ? 0 : 1;
      const typeOrderB = b.event.type === 'gold_relocate' ? 0 : 1;
      if (typeOrderA !== typeOrderB) return typeOrderA - typeOrderB;
      return a.inputIndex - b.inputIndex;
    });
}
