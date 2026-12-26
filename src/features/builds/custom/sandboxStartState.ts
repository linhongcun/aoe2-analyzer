/** 沙盘开局初态视图适配：转发领域唯一真源 resolveOpeningState 并生成来源展开与上下文标签。 */
import { ECO } from '../../../data/eco';
import { civByEn, type Core } from '../../../data';
import type { EcoData, Res, Stock } from '../../../domain/buildSim';
import { BUILD_MAP_TIER_LABELS, getSandboxEconomyMapModel } from '../../../domain/buildMapEnv';
import { formatBfTierLabelZh, resolveMapCalibrationLightSummary, resolveMapCalibrationSummary } from '../../../domain/mapCalibrationSummary';
import { NOMAD_TIER_LABELS } from '../../../domain/nomadTrialTypes';
import {
  DEFAULT_INITIAL_SETUP_CONFIG,
  resolveOpeningState,
  START_PRESET_META_BY_ID,
  type InitialSetupConfig,
  type ResolvedOpeningState,
  type StartOverrideField,
} from '../../../domain/sandboxStartConfig';
import type { Trees } from '../../../domain/types';
import type { CustomBuildDraft } from './customBuildCodec';

export interface SandboxStartState {
  villagers: number;
  villagerUnitId: number;
  scoutUnitId: number | null;
  scoutCount: number;
  townCenterBuildingId: number;
  townCenterCount: number;
  extraBuildings: { buildingId: number; count: number }[];
  stock: Stock;
  resolved: ResolvedOpeningState;
}

const RES_ORDER: readonly Res[] = ['food', 'wood', 'gold', 'stone'];
const RES_SHORT: Record<Res, string> = { food: '食', wood: '木', gold: '金', stone: '石' };

export const OVERRIDE_FIELD_LABEL_ZH: Readonly<Record<StartOverrideField, string>> = {
  townCenterCount: '城镇中心',
  scouts: '初始侦察',
  villagers: '村民',
  food: '食物',
  wood: '木材',
  gold: '黄金',
  stone: '石料',
};

export function sandboxContextLabel(draft: Pick<CustomBuildDraft, 'civ' | 'mapId' | 'tier'>): string {
  const civZh = civByEn(draft.civ)?.zh ?? '通用文明';
  if (draft.mapId === 'nomad') return `${civZh} · 标准游牧 1v1 · ${NOMAD_TIER_LABELS[draft.tier]}`;
  if (draft.mapId === 'black-forest') {
    const bfModel = getSandboxEconomyMapModel('black-forest');
    const cal = bfModel ? resolveMapCalibrationSummary(bfModel) : resolveMapCalibrationLightSummary('black-forest', '1v1');
    return `${civZh} · 黑森林 1v1 · ${formatBfTierLabelZh(draft.tier, Boolean(cal?.canUseMultiSeedTiers))}`;
  }
  const mapModel = getSandboxEconomyMapModel(draft.mapId);
  const mapLabel = mapModel ? `${mapModel.name} · ${BUILD_MAP_TIER_LABELS[draft.tier]}` : '通用地图';
  return `${civZh} · ${mapLabel}`;
}

/** 解析当前草稿的唯一有效开局初态，供编辑器、右侧摘要与结果标题共享。 */
export function resolveSandboxStartState(
  civ: string,
  mapId: string | null,
  core: Pick<Core, 'unitById' | 'buildingById'>,
  _trees?: Trees,
  openingConfig: InitialSetupConfig = DEFAULT_INITIAL_SETUP_CONFIG,
  tier: 'min' | 'typical' | 'max' = 'typical',
): SandboxStartState {
  const resolved = resolveOpeningState({
    config: openingConfig,
    civ,
    effectiveMapId: mapId,
    core,
    eco: ECO as unknown as EcoData,
    tier,
  });
  const extras = new Map<number, number>();
  for (const id of resolved.startingBuildings) extras.set(id, (extras.get(id) ?? 0) + 1);
  return {
    villagers: resolved.villagers,
    villagerUnitId: 83,
    scoutUnitId: resolved.scoutUnitId,
    scoutCount: resolved.scouts,
    townCenterBuildingId: 109,
    townCenterCount: resolved.townCenterCount,
    extraBuildings: [...extras.entries()].map(([buildingId, count]) => ({ buildingId, count })),
    stock: { ...resolved.stock },
    resolved,
  };
}

export function formatStockTuple(stock: Readonly<Stock>): string {
  return RES_ORDER.map((r) => Math.round(stock[r])).join(' / ');
}

export function formatNonZeroStockParts(stock: Readonly<Stock>): string {
  return RES_ORDER.filter((r) => stock[r] > 0)
    .map((r) => `${Math.round(stock[r])} ${RES_SHORT[r]}`)
    .join('、');
}

export interface OpeningSourceViewModel {
  readonly collapsedLineZh: string;
  readonly expandedLinesZh: readonly string[];
  readonly civMechanismNoteZh: string | null;
}

export function buildOpeningSourceViewModel(opening: ResolvedOpeningState): OpeningSourceViewModel {
  const meta = START_PRESET_META_BY_ID[opening.config.preset];
  const civZh = civByEn(opening.civ)?.zh ?? '通用文明';
  const preset = opening.config.preset;
  const isCustom = opening.isCustomized;

  let collapsedLineZh: string;
  if (preset === 'zero') {
    collapsedLineZh = isCustom ? '本档四项基数均为 0。手改项按输入值计算。' : '四项库存从 0 开始，地图食源、树木与矿藏不变。';
  } else if (preset === 'nomad') {
    collapsedLineZh = isCustom
      ? '手改项直接使用填入的库存，不再追加补给。'
      : '3 名散民，无斥候、无城。首城补给已计入，开工时才扣费。';
  } else if (isCustom) {
    collapsedLineZh = '按当前文明计算，手改值直接替换对应项。';
  } else {
    collapsedLineZh = '按当前文明计算，手改值就是实际持有量。';
  }

  const expandedLinesZh: string[] = [
    `食 / 木 / 金 / 石 · ${meta.labelZh}基数 ${formatStockTuple(opening.presetBaseStock)}。`,
    `${civZh} · 手改前 ${formatStockTuple(opening.civBaseline.stock)}。`,
  ];
  if (preset === 'medium' || preset === 'high') {
    expandedLinesZh.push('随机地图设置资料，未核对同版客户端。');
  } else if (preset === 'zero') {
    expandedLinesZh.push('覆盖文明开场的四项赠减，后续奖励照常。');
  } else if (preset === 'nomad') {
    const supplyStr = formatNonZeroStockParts(opening.firstTcEffectiveCost);
    expandedLinesZh.push(`标准游牧的首城补给按建造费计算。本例加 ${supplyStr}。`);
  }
  if (opening.overriddenFields.length > 0) {
    expandedLinesZh.push(`已手改${opening.overriddenFields.map((f) => OVERRIDE_FIELD_LABEL_ZH[f]).join('、')}。`);
  }

  let civMechanismNoteZh: string | null = null;
  if (opening.civ === 'Chinese') {
    civMechanismNoteZh =
      opening.townCenterCount === 0
        ? '中国开局少 200 食、50 木。首城建成后才赠民。'
        : '中国开局少 200 食、50 木。含赠送的 3 名村民。';
  } else if (opening.civ === 'Mayans') {
    civMechanismNoteZh =
      opening.townCenterCount === 0
        ? '玛雅开局少 50 食。首城建成后才赠 1 名村民。'
        : '玛雅开局少 50 食。含赠送的 1 名村民。';
  } else if (opening.civ === 'Huns') {
    civMechanismNoteZh = '匈奴开局少 100 木，无需建造房屋（人口上限 200）。';
  } else if (opening.civ === 'Georgians' && opening.townCenterCount === 0 && opening.deferredOnFirstTc.bonusBuildings.includes(1808)) {
    civMechanismNoteZh = '格鲁吉亚首城建成后才赠送 1 辆免费骡车。';
  } else if (
    opening.townCenterCount === 0 &&
    (opening.deferredOnFirstTc.resourceGrant.food > 0 ||
      opening.deferredOnFirstTc.resourceGrant.wood > 0 ||
      opening.deferredOnFirstTc.resourceGrant.gold > 0 ||
      opening.deferredOnFirstTc.resourceGrant.stone > 0)
  ) {
    civMechanismNoteZh = `${civZh}开局赠资（${formatNonZeroStockParts(opening.deferredOnFirstTc.resourceGrant)}）在首城建成后一次性到账。`;
  }

  return { collapsedLineZh, expandedLinesZh, civMechanismNoteZh };
}
