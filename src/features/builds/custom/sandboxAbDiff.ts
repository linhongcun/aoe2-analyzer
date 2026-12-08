/**
 * 沙盘方案对比轻量差异检测、文明连带自动适配摘要与重置辅助（issue 1953 / issue 2005）。
 * 零 React 依赖，纯函数可独立单测。
 */
import { civByEn } from '../../../data';
import { encodeHarassmentParam } from '../../../domain/buildHarassment';
import type { CustomBuildOverrides, CustomMarketGoal, FeudalTransitionGoal } from '../../../domain/customBuildPlanner';
import { freeProductionTechs } from '../../../domain/production';
import { cloneCustomBuildDraft, type CustomBuildDraft, type MilestoneGoalRow, type ProductionGoalRow } from './customBuildCodec';
import { ECO_TECH_IDS, normalizeCatalogBuilding, reconcileDraftForCivAge, type CustomPlannerDataContext } from './customBuildCatalog';
import { supportsMapHerdChoice } from './customBuildHerdCodec';
import { cloneSandboxSide } from './sandboxAbPresets';
import type { SandboxAbState, SandboxCascadeAdjustment, SandboxSideConfig, SandboxSideDiffSummary } from './sandboxAbTypes';

const ECO_TECH_SET = new Set<number>(ECO_TECH_IDS);
const OVERRIDE_SCALAR_KEYS = ['feudalClickVils', 'feudalAddedVils', 'castleAddedVils', 'stoneStartVil', 'goldStartVil'] as const;

const civZh = (en: string) => (en === 'Generic' ? '通用文明' : (civByEn(en)?.zh ?? en));
const buildingZh = (ctx: CustomPlannerDataContext, id: number) => ctx.core.buildingById[id]?.zh ?? `建筑 ${id}`;
const unitZh = (ctx: CustomPlannerDataContext, id: number) => ctx.core.unitById[id]?.zh ?? `单位 ${id}`;
const techZh = (ctx: CustomPlannerDataContext, id: number) => ctx.core.techById[id]?.zh ?? `科技 ${id}`;

const sameNumArr = (a: readonly number[], b: readonly number[]) => {
  const sa = [...a].sort((x, y) => x - y);
  const sb = [...b].sort((x, y) => x - y);
  return sa.length === sb.length && sa.every((v, i) => v === sb[i]);
};

const sameBuildings = (a: readonly MilestoneGoalRow[], b: readonly MilestoneGoalRow[]) => {
  const sa = [...a].sort((x, y) => x.buildingId - y.buildingId);
  const sb = [...b].sort((x, y) => x.buildingId - y.buildingId);
  return sa.length === sb.length && sa.every((v, i) => v.buildingId === sb[i]!.buildingId && v.count === sb[i]!.count);
};

const sameMilitary = (a: readonly ProductionGoalRow[], b: readonly ProductionGoalRow[]) =>
  a.length === b.length && a.every((v, i) => v.unitId === b[i]!.unitId && v.buildingId === b[i]!.buildingId && v.count === b[i]!.count);

const sameFt = (a: FeudalTransitionGoal | null, b: FeudalTransitionGoal | null) => {
  if (!a && !b) return true;
  if (!a || !b) return false;
  return a.unitId === b.unitId && a.buildingId === b.buildingId && a.buildingCount === b.buildingCount && a.count === b.count;
};

const sameMarket = (a: CustomMarketGoal, b: CustomMarketGoal) => JSON.stringify(a) === JSON.stringify(b);

const sameScalarOverrides = (a: CustomBuildOverrides, b: CustomBuildOverrides) => OVERRIDE_SCALAR_KEYS.every((k) => a[k] === b[k]);

function safeFreeEcoTechs(ctx: CustomPlannerDataContext, civ: string, age: CustomBuildDraft['targetAge']): Set<number> {
  if (civ === 'Generic') return new Set();
  let raw: Set<number>;
  try {
    raw = freeProductionTechs(ctx, { civ, age });
  } catch {
    raw = new Set();
  }
  const out = new Set<number>();
  for (const id of raw) {
    if (ECO_TECH_SET.has(id)) out.add(id);
  }
  if (civ === 'Muisca' && age >= 4) out.add(15);
  return out;
}

function buildCivCascade(
  ctx: CustomPlannerDataContext,
  origA: CustomBuildDraft,
  recA: CustomBuildDraft,
  recNotices: readonly string[],
  targetCiv: string,
): SandboxCascadeAdjustment[] {
  const cascade: SandboxCascadeAdjustment[] = [];
  const bCivZh = civZh(targetCiv);
  const normalizedPairs = new Set<string>();
  const addNormalized = (origId: number, normId: number) => {
    const key = `${origId}:${normId}`;
    if (normalizedPairs.has(key)) return;
    normalizedPairs.add(key);
    cascade.push({
      kind: 'normalized_building',
      textZh: `「${buildingZh(ctx, origId)}」已按${bCivZh}规范化为「${buildingZh(ctx, normId)}」`,
      affectsTarget: false,
    });
  };

  const recBuildingIds = new Set(recA.buildings.map((r) => r.buildingId));
  for (const row of origA.buildings) {
    const normId = normalizeCatalogBuilding(targetCiv, row.buildingId);
    if (normId !== row.buildingId && recBuildingIds.has(normId)) {
      addNormalized(row.buildingId, normId);
    } else if (!recBuildingIds.has(normId)) {
      cascade.push({
        kind: 'removed_building',
        textZh: `「${buildingZh(ctx, row.buildingId)}」在${bCivZh}不可用，已自动移除`,
        affectsTarget: true,
      });
    }
  }

  for (const row of origA.militaryProduction) {
    const normBld = normalizeCatalogBuilding(targetCiv, row.buildingId);
    const matched = recA.militaryProduction.some((r) => r.unitId === row.unitId && r.buildingId === normBld);
    if (matched) {
      if (normBld !== row.buildingId) addNormalized(row.buildingId, normBld);
    } else {
      cascade.push({
        kind: 'removed_unit',
        textZh: `「${unitZh(ctx, row.unitId)}」在${bCivZh}不可训练，已自动移除`,
        affectsTarget: true,
      });
    }
  }

  if (origA.feudalTransition && !recA.feudalTransition) {
    cascade.push({
      kind: 'removed_unit',
      textZh: `封建过渡兵种「${unitZh(ctx, origA.feudalTransition.unitId)}」在${bCivZh}不可训练，已自动关闭`,
      affectsTarget: true,
    });
  }

  const recTechSet = new Set(recA.ecoTechs);
  for (const techId of origA.ecoTechs) {
    if (!recTechSet.has(techId)) {
      cascade.push({
        kind: 'removed_tech',
        textZh: `「${techZh(ctx, techId)}」在${bCivZh}不可用，已自动移除`,
        affectsTarget: false,
      });
    }
  }

  const freeA = safeFreeEcoTechs(ctx, origA.civ, origA.targetAge);
  const freeB = safeFreeEcoTechs(ctx, targetCiv, origA.targetAge);
  for (const id of [...freeB].sort((x, y) => x - y)) {
    if (!freeA.has(id)) {
      cascade.push({ kind: 'free_tech_diff', textZh: `${bCivZh}免费获得「${techZh(ctx, id)}」`, affectsTarget: false });
    }
  }
  for (const id of [...freeA].sort((x, y) => x - y)) {
    if (!freeB.has(id)) {
      cascade.push({ kind: 'free_tech_diff', textZh: `${bCivZh}不再免费获得「${techZh(ctx, id)}」`, affectsTarget: false });
    }
  }

  if ((origA.civ === 'Huns') !== (targetCiv === 'Huns')) {
    cascade.push({ kind: 'reconcile_notice', textZh: '匈奴无需建造房屋（自动造房已由文明特性豁免）', affectsTarget: false });
  }

  for (const notice of recNotices) {
    const alreadyCovered =
      notice.includes('已从落地建筑移除') ||
      notice.includes('已从持续产兵中移除') ||
      notice.includes('已从过程经济科技移除') ||
      notice.includes('已自动关闭封建过渡');
    if (!alreadyCovered && !cascade.some((c) => c.textZh === notice)) {
      cascade.push({ kind: 'reconcile_notice', textZh: notice, affectsTarget: false });
    }
  }
  return cascade;
}

export function summarizeSandboxSideDiff(
  ctx: CustomPlannerDataContext,
  sideA: SandboxSideConfig,
  sideB: SandboxSideConfig,
): SandboxSideDiffSummary {
  const cascade: SandboxCascadeAdjustment[] = [];
  let hasDiff = false;

  if (sideA.kind !== sideB.kind) {
    hasDiff = true;
  } else if (sideA.kind === 'preset' && sideB.kind === 'preset') {
    const skipHunsHouse = sideA.civ === 'Huns' || sideB.civ === 'Huns';
    if (sideA.civ !== sideB.civ && (sideA.civ === 'Huns') !== (sideB.civ === 'Huns')) {
      cascade.push({ kind: 'reconcile_notice', textZh: '匈奴无需建造房屋（自动造房已由文明特性豁免）', affectsTarget: false });
    }
    hasDiff =
      sideA.boId !== sideB.boId ||
      sideA.civ !== sideB.civ ||
      sideA.mapId !== sideB.mapId ||
      (sideA.mapId !== null && sideA.tier !== sideB.tier) ||
      sideA.dist !== sideB.dist ||
      (!skipHunsHouse && sideA.house !== sideB.house) ||
      encodeHarassmentParam(sideA.harassmentEvents) !== encodeHarassmentParam(sideB.harassmentEvents);
  } else if (sideA.kind === 'custom' && sideB.kind === 'custom') {
    const a = sideA.draft;
    const b = sideB.draft;
    let base = a;
    if (a.civ !== b.civ) {
      hasDiff = true;
      const rec = reconcileDraftForCivAge(ctx, { ...cloneCustomBuildDraft(a), civ: b.civ });
      base = rec.draft;
      cascade.push(...buildCivCascade(ctx, a, rec.draft, rec.notices, b.civ));
    }
    const skipHunsHouse = a.civ === 'Huns' || b.civ === 'Huns';
    const mapDiffers = base.mapId !== b.mapId || (base.mapId !== null && base.tier !== b.tier);
    const herdDiffers = !mapDiffers && supportsMapHerdChoice(base.mapId) && supportsMapHerdChoice(b.mapId) && base.herd !== b.herd;
    hasDiff =
      hasDiff ||
      mapDiffers ||
      herdDiffers ||
      base.deer !== b.deer ||
      base.dist !== b.dist ||
      (!skipHunsHouse && base.house !== b.house) ||
      base.targetAge !== b.targetAge ||
      base.loom !== b.loom ||
      !sameNumArr(base.ecoTechs, b.ecoTechs) ||
      !sameBuildings(base.buildings, b.buildings) ||
      base.tcVillagers !== b.tcVillagers ||
      !sameMilitary(base.militaryProduction, b.militaryProduction) ||
      !sameFt(base.feudalTransition, b.feudalTransition) ||
      !sameMarket(base.market, b.market) ||
      base.maintenance !== b.maintenance ||
      !sameScalarOverrides(base.overrides, b.overrides) ||
      base.horizonMin !== b.horizonMin ||
      encodeHarassmentParam(a.harassmentEvents) !== encodeHarassmentParam(b.harassmentEvents);
  }

  const targetChanged = cascade.some((c) => c.affectsTarget);
  let cascadeSummaryZh: string | null = null;
  if (cascade.length === 1) {
    cascadeSummaryZh = `文明差异自动适配：${cascade[0]!.textZh}。`;
  } else if (cascade.length >= 2) {
    const first = cascade.find((c) => c.affectsTarget) ?? cascade[0]!;
    cascadeSummaryZh = `文明差异自动适配：${first.textZh}（等共 ${cascade.length} 项）。`;
  }

  return { hasDiff, cascade, targetChanged, cascadeSummaryZh };
}

export function resetVariantToBaseline(state: SandboxAbState): SandboxAbState {
  return {
    ...state,
    sideB: cloneSandboxSide(state.sideA),
  };
}
