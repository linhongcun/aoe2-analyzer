/** 纯物理三分区资源账本摘要（零 ECO / 零 DAT / 零 construction / 零 buildSim，issue 2624）。 */
import { DEFAULT_MAP_HERD_PRESET_ID, resolveMapHerdPreset } from './mapHerdPresets';
import type {
  MapHerdPresetId,
  MapHerdPresetSummary,
  MapPhysicalModel,
  MapZoneMineralSpec,
  MapZoneResourceSummary,
  NaturalFoodAmountRef,
  NaturalFoodDecayRates,
  Provenance,
  TileRange,
  ZoneFoodItemSummary,
  ZoneMineralSummary,
} from './mapModelTypes';
import { FORAGE_BUSH_FOOD, NATURAL_ANIMAL_FOOD } from './naturalFoodConstants';
import { clamp } from './shared/formatNumbers';

export const DEFAULT_NATURAL_FOOD_DECAY: Readonly<NaturalFoodDecayRates> = { sheep: 0.1, boar: 0.12, berries: 0, deer: 0.12 };

function buildDecayProvenance(herd: MapHerdPresetId): Provenance {
  const herdWord = herd === 'cow' ? '牛' : '羊';
  return {
    kind: 'modeled_estimate',
    version: 'DE Update 188329',
    sourceRef: 'customBuildPlanner:DEFAULT_NATURAL_FOOD_DECAY',
    unit: 'ratio',
    conditions: `常规自然食物采集腐败参考比例（${herdWord} 10%、野猪 12%、浆果 0%、鹿 12%）`,
    summary: '采用与自定义开局规划器一致的默认腐败率估算可采净食物，实际损耗随微操变化。',
    assumptions: [`${herdWord}按 10% 腐败、野猪按 12% 腐败、鹿按 12% 腐败、浆果 0% 腐败估算。`],
  };
}

export const clampDecay = (v: number | undefined, fb: number) => (typeof v === 'number' && Number.isFinite(v) ? clamp(v, 0, 1) : fb);
export const mergeDecayRates = (decay?: Partial<NaturalFoodDecayRates>): NaturalFoodDecayRates => ({
  sheep: clampDecay(decay?.sheep, DEFAULT_NATURAL_FOOD_DECAY.sheep),
  boar: clampDecay(decay?.boar, DEFAULT_NATURAL_FOOD_DECAY.boar),
  berries: clampDecay(decay?.berries, DEFAULT_NATURAL_FOOD_DECAY.berries),
  deer: clampDecay(decay?.deer, DEFAULT_NATURAL_FOOD_DECAY.deer),
});
export const scaleTileRange = (r: TileRange, mul: number): TileRange => ({ min: r.min * mul, typical: r.typical * mul, max: r.max * mul });
export const sumTileRanges = (ranges: readonly TileRange[]): TileRange =>
  ranges.reduce((acc, r) => ({ min: acc.min + r.min, typical: acc.typical + r.typical, max: acc.max + r.max }), { min: 0, typical: 0, max: 0 });

export function summarizeMineralSpecPure(spec: MapZoneMineralSpec): ZoneMineralSummary {
  const clusters = spec.clusters.map((c) => ({ ...c, nominalAmount: c.tiles * spec.perTileAmount }));
  const totalTiles = clusters.reduce((sum, c) => sum + c.tiles, 0);
  return {
    gaiaEntityId: spec.gaiaEntityId,
    perTileAmount: spec.perTileAmount,
    totalTiles,
    nominalAmount: totalTiles * spec.perTileAmount,
    clusters,
    boundaryNote: spec.boundaryNote,
    perTileProvenance: spec.perTileProvenance,
    ...(spec.spilloverRatio ? { spilloverRatio: spec.spilloverRatio } : {}),
  };
}

export function resolveNaturalFoodUnitAmountPure(ref: NaturalFoodAmountRef): number {
  if (ref === 'eco.animals.sheep.food') return NATURAL_ANIMAL_FOOD.sheep;
  if (ref === 'eco.civSupply.gurjaraMill.livestock.cow.food') return NATURAL_ANIMAL_FOOD.cow;
  if (ref === 'eco.animals.boar.food') return NATURAL_ANIMAL_FOOD.boar;
  if (ref === 'eco.animals.deer.food') return NATURAL_ANIMAL_FOOD.deer;
  return FORAGE_BUSH_FOOD;
}

export function summarizeZoneResourcesPure(
  model: MapPhysicalModel,
  options?: { decay?: Partial<NaturalFoodDecayRates>; herd?: MapHerdPresetId },
  resolveAmount: (ref: NaturalFoodAmountRef) => number = resolveNaturalFoodUnitAmountPure,
): MapZoneResourceSummary {
  const decayRates = mergeDecayRates(options?.decay);
  const nf = model.zones.inside.naturalFood;
  const preset = resolveMapHerdPreset(model, options?.herd);
  const activeHerd: MapHerdPresetId = preset?.id ?? DEFAULT_MAP_HERD_PRESET_ID;
  const naturalFoodItems: ZoneFoodItemSummary[] = (['sheep', 'boar', 'berries', 'deer'] as const).map((kind) => {
    const base = nf[kind];
    const usePreset = kind === 'sheep' && preset;
    const count = usePreset ? preset.count : base.count;
    const unitFood = resolveAmount(usePreset ? preset.amountRef : base.amountRef);
    const decayRate = decayRates[kind];
    const grossFood = scaleTileRange(count, unitFood);
    return {
      kind,
      entityId: usePreset ? preset.gaiaUnitId : base.entityId,
      count,
      unitFood,
      decayRate,
      grossFood,
      estimatedGatherableFood: scaleTileRange(grossFood, 1 - decayRate),
      themeSubstitutable: base.themeSubstitutable,
      provenance: usePreset ? preset.provenance : base.provenance,
    };
  });
  const livestock = naturalFoodItems[0]!;
  const herdPreset: MapHerdPresetSummary | null = preset
    ? {
        id: preset.id,
        shortLabelZh: preset.shortLabelZh,
        unitZh: preset.unitZh,
        count: preset.count.typical,
        unitFood: livestock.unitFood,
        grossFood: livestock.grossFood.typical,
        netFoodTypical: livestock.estimatedGatherableFood.typical,
      }
    : null;
  return {
    mapId: model.mapId,
    civ: null,
    herd: activeHerd,
    herdPreset,
    decayRates,
    decayProvenance: buildDecayProvenance(activeHerd),
    inside: {
      naturalFoodItems,
      grossFood: sumTileRanges(naturalFoodItems.map((i) => i.grossFood)),
      estimatedGatherableFood: sumTileRanges(naturalFoodItems.map((i) => i.estimatedGatherableFood)),
      civAdjustedNetFood: null,
      gold: summarizeMineralSpecPure(model.zones.inside.gold),
      stone: summarizeMineralSpecPure(model.zones.inside.stone),
      wood: model.zones.inside.wood,
    },
    outsideNear: {
      gold: summarizeMineralSpecPure(model.zones.outsideNear.gold),
      stone: summarizeMineralSpecPure(model.zones.outsideNear.stone),
      hasOuterForest: model.zones.outsideNear.hasOuterForest,
    },
    center: model.zones.center,
  };
}
