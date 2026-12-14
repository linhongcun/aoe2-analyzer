/** 自定义开局分享链接编解码：固定键序、缺省省略、单项容错与旧高级参数优雅降级（issue 2004）。 */
import type { CustomBuildOverrides, CustomMarketGoal, CustomPhaseSplits, FeudalTransitionGoal } from '../../../domain/customBuildPlanner';
import {
  cloneInitialSetupConfig,
  DEFAULT_INITIAL_SETUP_CONFIG,
  type InitialSetupConfig,
} from '../../../domain/sandboxStartConfig';
import type { HarassmentEvent } from '../../../domain/buildHarassmentTypes';
import { cloneHarassmentEvents, encodeHarassmentParam } from '../../../domain/buildHarassment';
import type { DistanceTier, MapHerdPresetId } from '../../../domain/mapModelTypes';
import { FISHING_SHIP_UNIT_ID, WATER_BUILDING_IDS } from '../../../domain/buildMapEnv';
import {
  isNomadTrialPublicEnabled,
  shouldAutoStripWaterGoals,
  type SandboxMapCapability,
  type SandboxMapOrigin,
} from '../../../domain/sandboxMapCapability';
import { appendExtraParams, hashRouteUrl, parseIntInRange, partitionExtraParams, pushUnique, setIfNotDefault, splitCsvTokens } from '../../../shared/utils/queryCodec';
import { decodePresetHarassmentParam } from '../harassmentPresets';
import { decodeCustomBuildHerd } from './customBuildHerdCodec';
import {
  cloneFeudalTransition, cloneMarketGoal, decodeFeudalTransitionParam, decodeMarketParam, DEFAULT_CUSTOM_MARKET,
  encodeFeudalTransitionParam, encodeMarketParam,
} from './customBuildCodecAdvanced';
import {
  hasPendingSandboxLegacyClean,
  SANDBOX_CUSTOM_TARGET_KEYS,
  SANDBOX_FUTURE_EXTENSION_KEYS,
  SANDBOX_LEGACY_AB_B_KEYS,
  SANDBOX_LEGACY_CLASSIC_KEYS,
} from '../sandboxLegacyKeys';
import { decodeHorizonParam, encodeHorizonParam } from './sandboxHorizonCodec';
import {
  cloneSandboxMapOrigin,
  encodeSandboxMapParams,
  resolveSandboxMapRequest,
  SANDBOX_MAP_QUERY_KEYS,
  type SandboxMapRequestError,
} from './sandboxMapCodec';
import {
  decodeStartQueryGroup,
  encodeStartQueryGroup,
  isSandboxStartParamKey,
  SANDBOX_START_KEYS,
  type OpeningDecodeError,
} from './sandboxStartCodec';

export type { OpeningDecodeError } from './sandboxStartCodec';
export type { SandboxMapRequestError } from './sandboxMapCodec';

type LoomTiming = 'none' | 'dark' | 'feudal';
export type CustomTargetAge = 2 | 3 | 4;
export interface MilestoneGoalRow { buildingId: number; count: number; }
export interface ProductionGoalRow { unitId: number; buildingId: number; count: number; }
export interface CustomBuildDraft {
  civ: string; mapId: string | null; tier: DistanceTier; herd: MapHerdPresetId; targetAge: CustomTargetAge;
  opening: InitialSetupConfig;
  mapOrigin?: SandboxMapOrigin | null;
  buildings: MilestoneGoalRow[]; ecoTechs: number[]; loom: LoomTiming; tcVillagers: number;
  militaryProduction: ProductionGoalRow[]; maintenance: boolean; deer: 0 | 1 | 2 | 3; dist: number;
  house: boolean; step: number | null; overrides: CustomBuildOverrides; market: CustomMarketGoal;
  feudalTransition: FeudalTransitionGoal | null; harassmentEvents: HarassmentEvent[]; horizonMin: number | null;
}

export interface CustomBuildCodecRules {
  isCiv(civ: string): boolean;
  normalizeBuilding(civ: string, buildingId: number): number;
  isMilestoneAllowed(civ: string, age: CustomTargetAge, buildingId: number): boolean;
  milestoneMax(buildingId: number, civ?: string, age?: CustomTargetAge): number;
  isTechAllowed(civ: string, age: CustomTargetAge, techId: number): boolean;
  isProductionAllowed(civ: string, age: CustomTargetAge, unitId: number, buildingId: number): boolean;
  productionMax(buildingId: number): number;
  isFeudalTransitionAllowed?(civ: string, unitId: number, buildingId: number): boolean;
}
export type CustomBuildRulesFor = (civ: string, age: CustomTargetAge) => CustomBuildCodecRules;

interface CustomBuildDecodeResult {
  draft: CustomBuildDraft; notices: string[]; unknown: [string, string][]; preservedFutureParams: [string, string][];
  hasPlanKeys: boolean; versionFallback: boolean; shouldCleanHerd: boolean;
  openingDecodeError: OpeningDecodeError | null;
  mapRequestError: SandboxMapRequestError | null;
  mapCapability: SandboxMapCapability;
}

const CUSTOM_BUILD_KEYS = ['v', 'age', 'bld', 'tech', 'loom', 'prod', 'ft', 'mkt', 'maint', 'deer', 'dist', 'house', 'step', 'ov', 'herd', 'ev', 'hz'] as const;
const FUTURE_EXTENSION_KEY_SET: ReadonlySet<string> = new Set(SANDBOX_FUTURE_EXTENSION_KEYS);
const RESERVED = new Set<string>([
  'mode',
  'civ',
  'map',
  'tier',
  ...CUSTOM_BUILD_KEYS,
  ...SANDBOX_MAP_QUERY_KEYS,
  ...SANDBOX_START_KEYS,
  ...SANDBOX_LEGACY_AB_B_KEYS,
  ...SANDBOX_LEGACY_CLASSIC_KEYS,
]);
const ECO_TECH_WHITELIST = new Set([202, 14, 55, 278, 213, 203, 13, 182, 279, 249, 221, 15, 12, 506]);
const ECO_TECH_PREREQS: Record<number, number[]> = { 203: [202], 221: [202, 203], 13: [14], 12: [14, 13], 182: [55], 279: [278], 249: [213] };
const LEGACY_OV_KEYS = new Set(['hb', 'sp', 'ps']);
const LEGACY_OV_NOTICE = '旧链接中的高级施工人数或阶段分民微调已下线，已改由引擎自动计算。';
const OV_FIELDS: readonly [string, keyof CustomBuildOverrides, number, number][] = [
  ['fv', 'feudalClickVils', 14, 40], ['fev', 'feudalAddedVils', 0, 15], ['cav', 'castleAddedVils', 0, 15],
  ['st', 'stoneStartVil', 4, 60], ['gd', 'goldStartVil', 4, 60],
];

export const DEFAULT_CUSTOM_BUILD_DRAFT: CustomBuildDraft = {
  civ: 'Generic', mapId: null, tier: 'typical', herd: 'sheep', targetAge: 3, opening: DEFAULT_INITIAL_SETUP_CONFIG,
  mapOrigin: null,
  buildings: [], ecoTechs: [202], loom: 'dark',
  tcVillagers: 1, militaryProduction: [], maintenance: true, deer: 0, dist: 4, house: true, step: null,
  overrides: {}, market: DEFAULT_CUSTOM_MARKET, feudalTransition: null, harassmentEvents: [], horizonMin: null,
};

function cloneOverrides(ov: CustomBuildOverrides): CustomBuildOverrides {
  const { phaseSplits, ...rest } = ov;
  const entries = phaseSplits ? Object.entries(phaseSplits) : [];
  if (entries.length === 0) return { ...rest };
  return {
    ...rest,
    phaseSplits: Object.fromEntries(entries.map(([p, s]) => [p, { ...(s ?? {}) }])) as CustomPhaseSplits,
  };
}

export const cloneCustomBuildDraft = (draft: CustomBuildDraft): CustomBuildDraft => ({
  ...draft,
  opening: cloneInitialSetupConfig(draft.opening),
  mapOrigin: cloneSandboxMapOrigin(draft.mapOrigin),
  buildings: draft.buildings.map((x) => ({ ...x })),
  ecoTechs: [...draft.ecoTechs],
  militaryProduction: draft.militaryProduction.map((x) => ({ ...x })),
  overrides: cloneOverrides(draft.overrides),
  market: cloneMarketGoal(draft.market),
  feudalTransition: cloneFeudalTransition(draft.feudalTransition),
  harassmentEvents: cloneHarassmentEvents(draft.harassmentEvents),
});

const sortedBuildings = (rows: Iterable<MilestoneGoalRow>) => [...rows].sort((a, b) => a.buildingId - b.buildingId);
const sameSet = (a: readonly number[], b: readonly number[]) => a.length === b.length && a.every((x, i) => x === b[i]);

function decodeOverrides(raw: string | null, notices: string[]): CustomBuildOverrides {
  if (!raw) return {};
  const out: CustomBuildOverrides = {};
  const rangeMap = new Map(OV_FIELDS.map(([k, f, lo, hi]) => [k, [f, lo, hi] as const]));
  for (const item of splitCsvTokens(raw)) {
    const sep = item.indexOf(':');
    const key = sep >= 0 ? item.slice(0, sep) : item;
    const value = sep >= 0 ? item.slice(sep + 1) : '';
    if (LEGACY_OV_KEYS.has(key)) {
      pushUnique(notices, LEGACY_OV_NOTICE);
      continue;
    }
    const range = rangeMap.get(key);
    const n = range ? parseIntInRange(value, range[1], range[2]) : null;
    if (!range || n === null) {
      pushUnique(notices, `微调项「${item}」无效或越界，已仅移除该子项。`);
      continue;
    }
    out[range[0]] = n as never;
  }
  return out;
}

export function decodeCustomBuildQuery(sp: URLSearchParams, rulesFor: CustomBuildRulesFor): CustomBuildDecodeResult {
  const notices: string[] = [];
  const { preservedFuture: preservedFutureParams, unknown: rawUnknown } = partitionExtraParams(sp, RESERVED, FUTURE_EXTENSION_KEY_SET);
  const unknown = rawUnknown.filter(([k]) => !isSandboxStartParamKey(k));
  const rawHasPlanKeys = hasPendingSandboxLegacyClean(sp)
    ? SANDBOX_CUSTOM_TARGET_KEYS.some((k) => sp.has(k))
    : sp.has('v') || SANDBOX_CUSTOM_TARGET_KEYS.some((k) => sp.has(k));

  const mapReq = resolveSandboxMapRequest(sp);
  const versionFallback = mapReq.versionFallback;
  if (versionFallback) pushUnique(notices, '分享链接版本高于或不同于当前支持的 v1，已按 v1 尽力解析。');

  let civ = sp.get('civ') || 'Generic';
  if (!rulesFor(civ, 3).isCiv(civ)) { notices.push(`未知文明「${civ}」，已回落为通用文明。`); civ = 'Generic'; }
  const rawAge = sp.get('age');
  let targetAge: CustomTargetAge = 3;
  if (rawAge !== null) {
    if (rawAge === '2' || rawAge === '3' || rawAge === '4') targetAge = Number(rawAge) as CustomTargetAge;
    else notices.push('当前版本支持封建、城堡与帝王时代，链接中的目标时代已回落为城堡时代。');
  }
  const rules = rulesFor(civ, targetAge);
  const mapId: string | null = mapReq.mapId;
  const tier: DistanceTier = mapReq.tier;
  const startDecoded = decodeStartQueryGroup(sp, mapReq.openingEffectiveMapId);
  const opening = startDecoded.opening;
  const openingDecodeError = mapReq.error === null ? startDecoded.error : null;
  const nomadBlockedByHold = (mapId === 'nomad' || opening.preset === 'nomad') && !isNomadTrialPublicEnabled();
  const hasPlanKeys =
    mapReq.error === null &&
    openingDecodeError === null &&
    !nomadBlockedByHold &&
    mapReq.capability.canSolveDirectly &&
    rawHasPlanKeys;
  const herdDecoded =
    mapReq.error === null && mapId !== 'nomad'
      ? decodeCustomBuildHerd(sp.get('herd'), mapId)
      : { herd: 'sheep' as const, notice: null, shouldCleanHerd: false };
  if (herdDecoded.notice) pushUnique(notices, herdDecoded.notice);
  const stripWater = shouldAutoStripWaterGoals(mapReq.capability);
  let removedWaterGoals = false;

  const buildings = new Map<number, number>();
  for (const token of splitCsvTokens(sp.get('bld'))) {
    const m = /^(\d+):(\d+)$/.exec(token);
    if (!m) { pushUnique(notices, `落地建筑「${token}」格式无效，已移除。`); continue; }
    const rawId = Number(m[1]), count = Number(m[2]), id = rules.normalizeBuilding(civ, rawId);
    if (stripWater && WATER_BUILDING_IDS.has(id)) { removedWaterGoals = true; continue; }
    if (!rules.isMilestoneAllowed(civ, targetAge, id)) { pushUnique(notices, `落地建筑 ${rawId} 在当前文明或目标时代不可用，已移除。`); continue; }
    if (count < 1) { pushUnique(notices, `落地建筑 ${rawId} 数量无效，已移除。`); continue; }
    const max = rules.milestoneMax(id, civ, targetAge), next = (buildings.get(id) ?? 0) + count;
    if (next > max) pushUnique(notices, `落地建筑 ${id} 超出单类上限，已按 ${max} 座截断。`);
    buildings.set(id, Math.min(max, next));
  }
  let buildingRows = sortedBuildings([...buildings.entries()].map(([buildingId, count]) => ({ buildingId, count })));
  if (buildingRows.reduce((s, x) => s + x.count, 0) > 6) {
    let left = 6;
    buildingRows = buildingRows.map((row) => { const count = Math.min(row.count, left); left -= count; return { ...row, count }; }).filter((r) => r.count > 0);
    pushUnique(notices, '落地建筑总数超过 6 座，已按建筑 ID 顺序保留前 6 座。');
  }

  let ecoTechs: number[] | null = null;
  if (sp.has('tech')) {
    ecoTechs = [];
    for (const token of splitCsvTokens(sp.get('tech'))) {
      const id = Number(token);
      if (!Number.isInteger(id) || !ECO_TECH_WHITELIST.has(id) || !rules.isTechAllowed(civ, targetAge, id)) {
        pushUnique(notices, `经济科技「${token}」在当前文明或目标时代不可用，已移除。`); continue;
      }
      if (!ecoTechs.includes(id)) ecoTechs.push(id);
    }
    for (const id of [...ecoTechs]) {
      for (const pre of ECO_TECH_PREREQS[id] ?? []) if (!ecoTechs.includes(pre) && rules.isTechAllowed(civ, targetAge, pre)) ecoTechs.push(pre);
    }
    ecoTechs.sort((a, b) => a - b);
  }

  const rawLoom = sp.get('loom');
  const loom: LoomTiming = rawLoom === '0' || rawLoom === 'none' ? 'none' : rawLoom === 'dark' || rawLoom === 'feudal' ? rawLoom : 'dark';
  if (rawLoom !== null && !['0', 'none', 'dark', 'feudal'].includes(rawLoom)) pushUnique(notices, '织布机时机无效，已回落为黑暗末期。');

  const tcCap = Math.min(3, 1 + (buildingRows.find((x) => x.buildingId === 109)?.count ?? 0));
  let tcVillagers: number | null = null;
  const military: ProductionGoalRow[] = [];
  const seenProd = new Set<string>();
  let removedProd = 0;
  const rawProd = sp.get('prod');
  if (rawProd !== null) {
    for (const token of splitCsvTokens(rawProd)) {
      const m = /^(\d+):(\d+):(\d+)$/.exec(token);
      if (!m) { removedProd += 1; continue; }
      const unitId = Number(m[1]), buildingId = rules.normalizeBuilding(civ, Number(m[2]));
      let count = Number(m[3]);
      if (unitId === 83 && buildingId === 109) {
        if (count > tcCap) { pushUnique(notices, `城镇中心产民数量超过当前额外城镇中心上限，已下夹为 ${tcCap}。`); count = tcCap; }
        tcVillagers = Math.max(0, Math.min(tcCap, count));
        continue;
      }
      if (stripWater && (WATER_BUILDING_IDS.has(buildingId) || unitId === FISHING_SHIP_UNIT_ID)) { removedWaterGoals = true; continue; }
      const key = `${unitId}@${buildingId}`;
      if (military.length >= 3 || seenProd.has(key) || !rules.isProductionAllowed(civ, targetAge, unitId, buildingId)) { removedProd += 1; continue; }
      const max = rules.productionMax(buildingId);
      if (count > max) { pushUnique(notices, `产兵建筑 ${buildingId} 单类上限为 ${max} 座，已自动下夹。`); count = max; }
      if (count >= 1) { seenProd.add(key); military.push({ unitId, buildingId, count }); }
      else removedProd += 1;
    }
    if (removedProd > 0) pushUnique(notices, '分享链接中不可训练、产地错配或超出 3 条的产兵项已自动移除。');
  }
  if (removedWaterGoals) pushUnique(notices, '当前地图不含可建船坞水体，已自动移除船坞/海军产兵目标。');
  if (tcVillagers === null && military.length === 0) {
    if (rawProd !== null && !removedWaterGoals) pushUnique(notices, '持续生产项全部无效，已回落为 1 座城镇中心训练村民。');
    tcVillagers = 1;
  }
  const finalTc = tcVillagers ?? 0;
  if (finalTc === 0 && military.length === 0) pushUnique(notices, '未添加额外产兵目标时至少保留 1 座城镇中心产民，已自动回落。');

  const rawMaint = sp.get('maint');
  if (rawMaint !== null && rawMaint !== '0' && rawMaint !== '1') pushUnique(notices, '维护开销开关无效，已回落为开启。');
  const readBounded = (key: string, lo: number, hi: number, fallback: number | null, msg: string) => {
    const raw = sp.get(key);
    if (raw === null) return fallback;
    const n = parseIntInRange(raw, lo, hi);
    if (n === null) { pushUnique(notices, msg); return fallback; }
    return n;
  };
  const deer = readBounded('deer', 0, 3, 0, '推鹿数量无效，已回落为 0 鹿。') as 0 | 1 | 2 | 3;
  const dist = readBounded('dist', 1, 10, 4, '走路距离越界，已回落为中 4 格。')!;
  const stepNum = readBounded('step', 1, 500, null, '展开步号无效，已忽略。');

  const feudalTransition = decodeFeudalTransitionParam(
    sp.get('ft'), targetAge,
    (u, b) => (rules.isFeudalTransitionAllowed ? rules.isFeudalTransitionAllowed(civ, u, b) : rules.isProductionAllowed(civ, 2, u, b)),
    notices,
  );
  const market = decodeMarketParam(sp.get('mkt'), notices);
  const evDecoded = decodePresetHarassmentParam(sp.get('ev'));
  for (const n of evDecoded.notices) pushUnique(notices, n);
  const hzDecoded = decodeHorizonParam(sp.get('hz'), targetAge);
  if (hzDecoded.notice) pushUnique(notices, hzDecoded.notice);

  return {
    draft: {
      civ, mapId, tier, herd: herdDecoded.herd, targetAge, opening, mapOrigin: mapReq.origin,
      buildings: buildingRows, ecoTechs: ecoTechs ?? [202], loom,
      tcVillagers: finalTc === 0 && military.length === 0 ? 1 : finalTc, militaryProduction: military,
      maintenance: rawMaint !== '0', deer, dist, house: sp.get('house') !== '0',
      step: stepNum === null ? null : stepNum - 1, overrides: decodeOverrides(sp.get('ov'), notices),
      market, feudalTransition, harassmentEvents: evDecoded.events, horizonMin: hzDecoded.horizonMin,
    },
    notices, unknown, preservedFutureParams, hasPlanKeys, versionFallback, shouldCleanHerd: herdDecoded.shouldCleanHerd,
    openingDecodeError, mapRequestError: mapReq.error, mapCapability: mapReq.capability,
  };
}

const encodeOverrides = (ov: CustomBuildOverrides): string => {
  const rows: string[] = [];
  for (const [key, field] of OV_FIELDS) if (ov[field] !== undefined) rows.push(`${key}:${ov[field]}`);
  return rows.join(',');
};

export function encodeCustomBuildQuery(
  draft: CustomBuildDraft,
  options: {
    generated?: boolean; unknown?: readonly (readonly [string, string])[];
    preservedFutureParams?: readonly (readonly [string, string])[]; includeMode?: boolean;
  } = {},
): string {
  const sp = new URLSearchParams();
  if (options.includeMode === true) sp.set('mode', 'custom');
  if (options.generated) sp.set('v', '1');
  setIfNotDefault(sp, 'civ', draft.civ, 'Generic');
  encodeSandboxMapParams(sp, {
    mapId: draft.mapId,
    tier: draft.tier,
    herd: draft.herd,
    origin: draft.mapOrigin,
    generated: options.generated,
  });
  encodeStartQueryGroup(sp, draft.opening);
  setIfNotDefault(sp, 'age', draft.targetAge, 3);
  const blds = sortedBuildings(draft.buildings).filter((x) => x.count > 0);
  if (blds.length) sp.set('bld', blds.map((x) => `${x.buildingId}:${x.count}`).join(','));
  const techs = [...draft.ecoTechs].sort((a, b) => a - b);
  if (!sameSet(techs, [202])) sp.set('tech', techs.join(','));
  if (draft.loom !== 'dark') sp.set('loom', draft.loom === 'none' ? '0' : draft.loom);
  const prod: ProductionGoalRow[] = [...(draft.tcVillagers > 0 ? [{ unitId: 83, buildingId: 109, count: draft.tcVillagers }] : []), ...draft.militaryProduction];
  if (!(prod.length === 1 && prod[0]?.unitId === 83 && prod[0].buildingId === 109 && prod[0].count === 1)) {
    sp.set('prod', prod.map((x) => `${x.unitId}:${x.buildingId}:${x.count}`).join(','));
  }
  setIfNotDefault(sp, 'ft', encodeFeudalTransitionParam(draft.feudalTransition, draft.targetAge));
  setIfNotDefault(sp, 'mkt', encodeMarketParam(draft.market));
  if (!draft.maintenance) sp.set('maint', '0');
  setIfNotDefault(sp, 'deer', draft.deer, 0);
  setIfNotDefault(sp, 'dist', draft.dist, 4);
  if (!draft.house) sp.set('house', '0');
  if (draft.step !== null) sp.set('step', String(draft.step + 1));
  setIfNotDefault(sp, 'ov', encodeOverrides(draft.overrides));
  setIfNotDefault(sp, 'ev', encodeHarassmentParam(draft.harassmentEvents));
  setIfNotDefault(sp, 'hz', encodeHorizonParam(draft.horizonMin));
  appendExtraParams(sp, options.preservedFutureParams, options.unknown, RESERVED, FUTURE_EXTENSION_KEY_SET);
  return sp.toString();
}

export function customBuildConfigKey(draft: CustomBuildDraft): string {
  const clean = cloneCustomBuildDraft(draft);
  clean.step = null;
  clean.overrides = {};
  clean.mapOrigin = null;
  return encodeCustomBuildQuery(clean, { generated: false, includeMode: false });
}

export const hasCustomOverrides = (ov: CustomBuildOverrides): boolean =>
  OV_FIELDS.some(([, f]) => ov[f] !== undefined);

/** 统计手动微调项数（供自由推演结果区 CustomBuildResult.tsx 消费）。 */
export function countDraftOverrides(ov: CustomBuildOverrides | undefined): number {
  if (!ov) return 0;
  const scalar = [ov.feudalClickVils, ov.feudalAddedVils, ov.castleAddedVils, ov.stoneStartVil, ov.goldStartVil, ov.heavyBuilders].filter(
    (v) => v !== undefined,
  ).length;
  return scalar + Object.keys(ov.phaseSplits ?? {}).length;
}

export const customBuildShareUrl = (query: string, baseURI: string): string => hashRouteUrl('/sandbox', query, baseURI);
