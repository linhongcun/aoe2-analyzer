/** 自定义开局分享链接编解码：固定键序、缺省省略、单项容错。 */
import type { CustomBuildOverrides, CustomMarketGoal, CustomPhase, CustomPhaseSplits, FeudalTransitionGoal } from '../../../domain/customBuildPlanner';
import { getMapPhysicalModel } from '../../../data/mapModels';
import type { HarassmentEvent } from '../../../domain/buildHarassmentTypes';
import { cloneHarassmentEvents, decodeHarassmentParam, encodeHarassmentParam, extractMapGoldRelocateDefaults } from '../../../domain/buildHarassment';
import type { Res } from '../../../domain/buildSim';
import type { DistanceTier, MapHerdPresetId } from '../../../domain/mapModelTypes';
import { FISHING_SHIP_UNIT_ID, mapHasWater, resolveBuildMapEnv, WATER_BUILDING_IDS } from '../../../domain/buildMapEnv';
import { decodeCustomBuildHerd, encodeCustomBuildHerd } from './customBuildHerdCodec';
import {
  cloneFeudalTransition,
  cloneMarketGoal,
  decodeFeudalTransitionParam,
  decodeMarketParam,
  DEFAULT_CUSTOM_MARKET,
  encodeFeudalTransitionParam,
  encodeMarketParam,
} from './customBuildCodecAdvanced';
import { SANDBOX_AB_B_KEYS, SANDBOX_FUTURE_EXTENSION_KEYS } from './sandboxAbTypes';
import { decodeHorizonParam, encodeHorizonParam } from './sandboxHorizonCodec';

type LoomTiming = 'none' | 'dark' | 'feudal';
export type CustomTargetAge = 2 | 3 | 4;
export interface MilestoneGoalRow {
  buildingId: number;
  count: number;
}
export interface ProductionGoalRow {
  unitId: number;
  buildingId: number;
  count: number;
}
export interface CustomBuildDraft {
  civ: string;
  mapId: string | null;
  tier: DistanceTier;
  herd: MapHerdPresetId;
  targetAge: CustomTargetAge;
  buildings: MilestoneGoalRow[];
  ecoTechs: number[];
  loom: LoomTiming;
  tcVillagers: number;
  militaryProduction: ProductionGoalRow[];
  maintenance: boolean;
  deer: 0 | 1 | 2 | 3;
  dist: number;
  house: boolean;
  step: number | null;
  overrides: CustomBuildOverrides;
  market: CustomMarketGoal;
  feudalTransition: FeudalTransitionGoal | null;
  harassmentEvents: HarassmentEvent[];
  horizonMin: number | null;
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
  draft: CustomBuildDraft;
  notices: string[];
  unknown: [string, string][];
  preservedFutureParams: [string, string][];
  hasPlanKeys: boolean;
  versionFallback: boolean;
  shouldCleanHerd: boolean;
}

const CUSTOM_BUILD_KEYS = ['v', 'age', 'bld', 'tech', 'loom', 'prod', 'ft', 'mkt', 'maint', 'deer', 'dist', 'house', 'step', 'ov', 'herd', 'ev', 'hz'] as const;
const AUTO_SOLVE_KEYS = new Set(['v', 'age', 'bld', 'tech', 'loom', 'prod', 'ft', 'mkt', 'maint', 'deer', 'ov', 'ev', 'hz']);
const FUTURE_EXTENSION_KEY_SET: ReadonlySet<string> = new Set(SANDBOX_FUTURE_EXTENSION_KEYS);
const RESERVED = new Set<string>(['mode', 'civ', 'bo', 'map', 'tier', ...CUSTOM_BUILD_KEYS, ...SANDBOX_AB_B_KEYS]);
const ECO_TECH_WHITELIST = new Set([202, 14, 55, 278, 213, 203, 13, 182, 279, 249, 221, 15, 12, 506]);
const ECO_TECH_PREREQS: Record<number, number[]> = { 203: [202], 221: [202, 203], 13: [14], 12: [14, 13], 182: [55], 279: [278], 249: [213] };
const PHASES: CustomPhase[] = ['dark', 'feudal', 'castle', 'imperial'];
const RES4: Res[] = ['food', 'wood', 'gold', 'stone'];

export const DEFAULT_CUSTOM_BUILD_DRAFT: CustomBuildDraft = {
  civ: 'Generic',
  mapId: null,
  tier: 'typical',
  herd: 'sheep',
  targetAge: 3,
  buildings: [],
  ecoTechs: [202],
  loom: 'dark',
  tcVillagers: 1,
  militaryProduction: [],
  maintenance: true,
  deer: 0,
  dist: 4,
  house: true,
  step: null,
  overrides: {},
  market: DEFAULT_CUSTOM_MARKET,
  feudalTransition: null,
  harassmentEvents: [],
  horizonMin: null,
};

const cloneOverrides = (ov: CustomBuildOverrides): CustomBuildOverrides => ({
  ...ov,
  phaseSplits: Object.fromEntries(Object.entries(ov.phaseSplits ?? {}).map(([phase, split]) => [phase, { ...(split ?? {}) }])) as CustomPhaseSplits,
});
export const cloneCustomBuildDraft = (draft: CustomBuildDraft): CustomBuildDraft => ({
  ...draft,
  buildings: draft.buildings.map((x) => ({ ...x })),
  ecoTechs: [...draft.ecoTechs],
  militaryProduction: draft.militaryProduction.map((x) => ({ ...x })),
  overrides: cloneOverrides(draft.overrides),
  market: cloneMarketGoal(draft.market),
  feudalTransition: cloneFeudalTransition(draft.feudalTransition),
  harassmentEvents: cloneHarassmentEvents(draft.harassmentEvents),
});

const intAt = (raw: string | null, min: number, max: number): number | null => {
  if (raw === null || !/^-?\d+$/.test(raw)) return null;
  const n = Number(raw);
  return Number.isInteger(n) && n >= min && n <= max ? n : null;
};
const tupleRows = (raw: string): string[] =>
  raw
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);
const uniqNotice = (list: string[], text: string) => {
  if (!list.includes(text)) list.push(text);
};
const sortedBuildings = (rows: Iterable<MilestoneGoalRow>) => [...rows].sort((a, b) => a.buildingId - b.buildingId);
const sameSet = (a: readonly number[], b: readonly number[]) => a.length === b.length && a.every((x, i) => x === b[i]);

function decodeOverrides(raw: string | null, notices: string[]): CustomBuildOverrides {
  if (!raw) return {};
  const out: CustomBuildOverrides = {};
  const splits: CustomPhaseSplits = {};
  const ranges: Record<string, [keyof CustomBuildOverrides, number, number]> = {
    fv: ['feudalClickVils', 14, 40],
    fev: ['feudalAddedVils', 0, 15],
    cav: ['castleAddedVils', 0, 15],
    st: ['stoneStartVil', 4, 60],
    gd: ['goldStartVil', 4, 60],
    hb: ['heavyBuilders', 1, 12],
  };
  for (const item of raw
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean)) {
    const sep = item.indexOf(':');
    const key = sep >= 0 ? item.slice(0, sep) : item;
    const value = sep >= 0 ? item.slice(sep + 1) : '';
    if (key === 'sp') {
      const match = /^(dark|feudal|castle|imperial)\.(\d+)-(\d+)-(\d+)-(\d+)$/.exec(value);
      if (!match) {
        uniqNotice(notices, `微调项「${item}」格式不完整，已仅移除该子项。`);
        continue;
      }
      const phase = match[1] as CustomPhase;
      const nums = match.slice(2).map(Number);
      if (nums.some((n) => n > 80) || nums.reduce((s, n) => s + n, 0) > 80) {
        uniqNotice(notices, `微调项「${item}」阶段分民越界，已仅移除该子项。`);
        continue;
      }
      splits[phase] = { food: nums[0]!, wood: nums[1]!, gold: nums[2]!, stone: nums[3]! };
      continue;
    }
    const range = ranges[key];
    const n = /^-?\d+$/.test(value) ? Number(value) : NaN;
    if (!range || !Number.isInteger(n) || n < range[1] || n > range[2]) {
      uniqNotice(notices, `微调项「${item}」无效或越界，已仅移除该子项。`);
      continue;
    }
    out[range[0]] = n as never;
  }
  if (Object.keys(splits).length) out.phaseSplits = splits;
  return out;
}

/** 解析 hash 查询；合法项尽量还原，损坏子项逐项剔除并返回中文提示。 */
export function decodeCustomBuildQuery(sp: URLSearchParams, rulesFor: CustomBuildRulesFor): CustomBuildDecodeResult {
  const notices: string[] = [];
  const unknown: [string, string][] = [];
  const preservedFutureParams: [string, string][] = [];
  for (const [key, value] of sp.entries()) {
    if (FUTURE_EXTENSION_KEY_SET.has(key)) preservedFutureParams.push([key, value]);
    else if (!RESERVED.has(key)) unknown.push([key, value]);
  }
  const hasPlanKeys = [...AUTO_SOLVE_KEYS].some((key) => sp.has(key));

  const rawVersion = sp.get('v');
  const versionFallback = rawVersion !== null && (!/^\d+$/.test(rawVersion) || Number(rawVersion) < 1 || Number(rawVersion) > 1);
  if (versionFallback) uniqNotice(notices, '分享链接版本高于或不同于当前支持的 v1，已按 v1 尽力解析。');

  let civ = sp.get('civ') || 'Generic';
  const probeRules = rulesFor(civ, 3);
  if (!probeRules.isCiv(civ)) {
    notices.push(`未知文明「${civ}」，已回落为通用文明。`);
    civ = 'Generic';
  }
  const rawAge = sp.get('age');
  let targetAge: CustomTargetAge = 3;
  if (rawAge !== null) {
    if (rawAge === '2' || rawAge === '3' || rawAge === '4') targetAge = Number(rawAge) as CustomTargetAge;
    else notices.push('当前版本支持封建、城堡与帝王时代，链接中的目标时代已回落为城堡时代。');
  }
  const rules = rulesFor(civ, targetAge);
  const mapEnv = resolveBuildMapEnv(sp.get('map'), sp.get('tier'));
  const mapId = mapEnv.mapId;
  const tier = mapEnv.tier;
  const herdDecoded = decodeCustomBuildHerd(sp.get('herd'), mapId);
  if (herdDecoded.notice) uniqNotice(notices, herdDecoded.notice);
  const hasWater = mapHasWater(mapId);
  let removedWaterGoals = false;

  const buildings = new Map<number, number>();
  const rawBuildings = sp.get('bld');
  if (rawBuildings !== null) {
    for (const token of tupleRows(rawBuildings)) {
      const match = /^(\d+):(\d+)$/.exec(token);
      if (!match) {
        uniqNotice(notices, `落地建筑「${token}」格式无效，已移除。`);
        continue;
      }
      const rawId = Number(match[1]);
      const count = Number(match[2]);
      const id = rules.normalizeBuilding(civ, rawId);
      if (!hasWater && WATER_BUILDING_IDS.has(id)) {
        removedWaterGoals = true;
        continue;
      }
      if (!rules.isMilestoneAllowed(civ, targetAge, id)) {
        uniqNotice(notices, `落地建筑 ${rawId} 在当前文明或目标时代不可用，已移除。`);
        continue;
      }
      const max = rules.milestoneMax(id, civ, targetAge);
      if (count < 1) {
        uniqNotice(notices, `落地建筑 ${rawId} 数量无效，已移除。`);
        continue;
      }
      const nextCount = (buildings.get(id) ?? 0) + count;
      if (nextCount > max) uniqNotice(notices, `落地建筑 ${id} 超出单类上限，已按 ${max} 座截断。`);
      buildings.set(id, Math.min(max, nextCount));
    }
  }
  let buildingRows = sortedBuildings([...buildings.entries()].map(([buildingId, count]) => ({ buildingId, count })));
  const totalBuildings = buildingRows.reduce((s, x) => s + x.count, 0);
  if (totalBuildings > 6) {
    let left = 6;
    buildingRows = buildingRows
      .map((row) => {
        const count = Math.min(row.count, left);
        left -= count;
        return { ...row, count };
      })
      .filter((row) => row.count > 0);
    uniqNotice(notices, '落地建筑总数超过 6 座，已按建筑 ID 顺序保留前 6 座。');
  }

  let ecoTechs: number[] | null = null;
  const rawTech = sp.get('tech');
  if (rawTech !== null) {
    ecoTechs = [];
    for (const token of tupleRows(rawTech)) {
      const id = Number(token);
      if (!Number.isInteger(id) || !ECO_TECH_WHITELIST.has(id) || !rules.isTechAllowed(civ, targetAge, id)) {
        uniqNotice(notices, `经济科技「${token}」在当前文明或目标时代不可用，已移除。`);
        continue;
      }
      if (!ecoTechs.includes(id)) ecoTechs.push(id);
    }
    for (const id of [...ecoTechs]) {
      for (const pre of ECO_TECH_PREREQS[id] ?? []) {
        if (!ecoTechs.includes(pre) && rules.isTechAllowed(civ, targetAge, pre)) ecoTechs.push(pre);
      }
    }
    ecoTechs.sort((a, b) => a - b);
  }

  const rawLoom = sp.get('loom');
  const loom: LoomTiming = rawLoom === '0' || rawLoom === 'none' ? 'none' : rawLoom === 'dark' || rawLoom === 'feudal' ? rawLoom : 'dark';
  if (rawLoom !== null && rawLoom !== '0' && rawLoom !== 'none' && rawLoom !== 'dark' && rawLoom !== 'feudal') {
    uniqNotice(notices, '织布机时机无效，已回落为黑暗末期。');
  }

  const extraTc = buildingRows.find((x) => x.buildingId === 109)?.count ?? 0;
  const tcCap = Math.min(3, 1 + extraTc);
  let tcVillagers: number | null = null;
  const military: ProductionGoalRow[] = [];
  const seenProduction = new Set<string>();
  let removedProduction = 0;
  const rawProd = sp.get('prod');
  if (rawProd !== null) {
    for (const token of tupleRows(rawProd)) {
      const match = /^(\d+):(\d+):(\d+)$/.exec(token);
      if (!match) {
        removedProduction += 1;
        continue;
      }
      const unitId = Number(match[1]);
      const rawBuilding = Number(match[2]);
      const buildingId = rules.normalizeBuilding(civ, rawBuilding);
      let count = Number(match[3]);
      if (unitId === 83 && buildingId === 109) {
        if (count > tcCap) {
          uniqNotice(notices, `城镇中心产民数量超过当前额外城镇中心上限，已下夹为 ${tcCap}。`);
          count = tcCap;
        }
        tcVillagers = Math.max(0, Math.min(tcCap, count));
        continue;
      }
      if (!hasWater && (WATER_BUILDING_IDS.has(buildingId) || unitId === FISHING_SHIP_UNIT_ID)) {
        removedWaterGoals = true;
        continue;
      }
      if (military.length >= 3) {
        removedProduction += 1;
        continue;
      }
      const key = `${unitId}@${buildingId}`;
      if (seenProduction.has(key) || !rules.isProductionAllowed(civ, targetAge, unitId, buildingId)) {
        removedProduction += 1;
        continue;
      }
      const max = rules.productionMax(buildingId);
      if (count > max) {
        uniqNotice(notices, `产兵建筑 ${buildingId} 单类上限为 ${max} 座，已自动下夹。`);
        count = max;
      }
      if (count >= 1) {
        seenProduction.add(key);
        military.push({ unitId, buildingId, count });
      } else {
        removedProduction += 1;
      }
    }
    if (removedProduction > 0) uniqNotice(notices, '分享链接中不可训练、产地错配或超出 3 条的产兵项已自动移除。');
  }
  if (removedWaterGoals) uniqNotice(notices, '当前地图不含可建船坞水体，已自动移除船坞/海军产兵目标。');
  if (tcVillagers === null && military.length === 0) {
    if (rawProd !== null && !removedWaterGoals) uniqNotice(notices, '持续生产项全部无效，已回落为 1 座城镇中心训练村民。');
    tcVillagers = 1;
  }
  const finalTc = tcVillagers ?? 0;
  if (finalTc === 0 && military.length === 0) {
    uniqNotice(notices, '未添加额外产兵目标时至少保留 1 座城镇中心产民，已自动回落。');
  }

  const rawMaint = sp.get('maint');
  const maintenance = rawMaint !== '0';
  if (rawMaint !== null && rawMaint !== '0' && rawMaint !== '1') uniqNotice(notices, '维护开销开关无效，已回落为开启。');
  const rawDeer = sp.get('deer');
  const deerNum = rawDeer === null ? 0 : intAt(rawDeer, 0, 3);
  const deer = (deerNum ?? 0) as 0 | 1 | 2 | 3;
  if (rawDeer !== null && deerNum === null) uniqNotice(notices, '推鹿数量无效，已回落为 0 鹿。');
  const rawDist = sp.get('dist');
  const distNum = intAt(rawDist, 1, 10);
  const dist = distNum ?? 4;
  if (rawDist !== null && distNum === null) uniqNotice(notices, '走路距离越界，已回落为中 4 格。');
  const house = sp.get('house') !== '0';
  const rawStep = sp.get('step');
  const stepNum = rawStep === null ? null : intAt(rawStep, 1, 500);
  if (rawStep !== null && stepNum === null) uniqNotice(notices, '展开步号无效，已忽略。');

  const feudalTransition = decodeFeudalTransitionParam(
    sp.get('ft'),
    targetAge,
    (u, b) => (rules.isFeudalTransitionAllowed ? rules.isFeudalTransitionAllowed(civ, u, b) : rules.isProductionAllowed(civ, 2, u, b)),
    notices,
  );
  const market = decodeMarketParam(sp.get('mkt'), notices);
  const mapModel = mapId ? getMapPhysicalModel(mapId) : null;
  const supportsThirdGold = extractMapGoldRelocateDefaults(mapModel, tier)?.thirdGoldToTcTiles != null;
  const evDecoded = decodeHarassmentParam(sp.get('ev'), { supportsThirdGold });
  for (const n of evDecoded.notices) uniqNotice(notices, n);
  const hzDecoded = decodeHorizonParam(sp.get('hz'), targetAge);
  if (hzDecoded.notice) uniqNotice(notices, hzDecoded.notice);

  return {
    draft: {
      civ,
      mapId,
      tier,
      herd: herdDecoded.herd,
      targetAge,
      buildings: buildingRows,
      ecoTechs: ecoTechs ?? [202],
      loom,
      tcVillagers: finalTc === 0 && military.length === 0 ? 1 : finalTc,
      militaryProduction: military,
      maintenance,
      deer,
      dist,
      house,
      step: stepNum === null ? null : stepNum - 1,
      overrides: decodeOverrides(sp.get('ov'), notices),
      market,
      feudalTransition,
      harassmentEvents: evDecoded.events,
      horizonMin: hzDecoded.horizonMin,
    },
    notices,
    unknown,
    preservedFutureParams,
    hasPlanKeys,
    versionFallback,
    shouldCleanHerd: herdDecoded.shouldCleanHerd,
  };
}

const encodeOverrides = (ov: CustomBuildOverrides): string => {
  const rows: string[] = [];
  const push = (key: string, value: number | undefined) => {
    if (value !== undefined) rows.push(`${key}:${value}`);
  };
  push('fv', ov.feudalClickVils);
  push('fev', ov.feudalAddedVils);
  push('cav', ov.castleAddedVils);
  push('st', ov.stoneStartVil);
  push('gd', ov.goldStartVil);
  push('hb', ov.heavyBuilders);
  for (const phase of PHASES) {
    const split = ov.phaseSplits?.[phase];
    if (!split) continue;
    if (RES4.every((res) => Number.isInteger(split[res]))) rows.push(`sp:${phase}.${split.food}-${split.wood}-${split.gold}-${split.stone}`);
  }
  return rows.join(',');
};

/** 生成固定键序查询串；generated 为 true 时显式写入 v=1，表示可自动重放的分享态。 */
export function encodeCustomBuildQuery(
  draft: CustomBuildDraft,
  options: {
    generated?: boolean;
    unknown?: readonly (readonly [string, string])[];
    preservedFutureParams?: readonly (readonly [string, string])[];
    includeMode?: boolean;
  } = {},
): string {
  const sp = new URLSearchParams();
  if (options.includeMode !== false) sp.set('mode', 'custom');
  if (options.generated) sp.set('v', '1');
  if (draft.civ !== 'Generic') sp.set('civ', draft.civ);
  if (draft.mapId !== null) {
    sp.set('map', draft.mapId);
    if (draft.tier !== 'typical') sp.set('tier', draft.tier);
    const herdVal = encodeCustomBuildHerd(draft);
    if (herdVal) sp.set('herd', herdVal);
  }
  if (draft.targetAge !== 3) sp.set('age', String(draft.targetAge));
  const buildings = sortedBuildings(draft.buildings).filter((x) => x.count > 0);
  if (buildings.length) sp.set('bld', buildings.map((x) => `${x.buildingId}:${x.count}`).join(','));
  const techs = [...draft.ecoTechs].sort((a, b) => a - b);
  if (!sameSet(techs, [202])) sp.set('tech', techs.join(','));
  if (draft.loom !== 'dark') sp.set('loom', draft.loom === 'none' ? '0' : draft.loom);
  const prod: ProductionGoalRow[] = [
    ...(draft.tcVillagers > 0 ? [{ unitId: 83, buildingId: 109, count: draft.tcVillagers }] : []),
    ...draft.militaryProduction,
  ];
  const defaultProd = prod.length === 1 && prod[0]?.unitId === 83 && prod[0].buildingId === 109 && prod[0].count === 1;
  if (!defaultProd) sp.set('prod', prod.map((x) => `${x.unitId}:${x.buildingId}:${x.count}`).join(','));
  const ftStr = encodeFeudalTransitionParam(draft.feudalTransition, draft.targetAge);
  if (ftStr) sp.set('ft', ftStr);
  const mktStr = encodeMarketParam(draft.market);
  if (mktStr) sp.set('mkt', mktStr);
  if (!draft.maintenance) sp.set('maint', '0');
  if (draft.deer !== 0) sp.set('deer', String(draft.deer));
  if (draft.dist !== 4) sp.set('dist', String(draft.dist));
  if (!draft.house) sp.set('house', '0');
  if (draft.step !== null) sp.set('step', String(draft.step + 1));
  const ov = encodeOverrides(draft.overrides);
  if (ov) sp.set('ov', ov);
  const evStr = encodeHarassmentParam(draft.harassmentEvents);
  if (evStr) sp.set('ev', evStr);
  const hzStr = encodeHorizonParam(draft.horizonMin);
  if (hzStr) sp.set('hz', hzStr);
  for (const [key, value] of options.preservedFutureParams ?? []) {
    if (FUTURE_EXTENSION_KEY_SET.has(key)) sp.append(key, value);
  }
  for (const [key, value] of options.unknown ?? []) {
    if (!RESERVED.has(key) && !FUTURE_EXTENSION_KEY_SET.has(key)) sp.append(key, value);
  }
  return sp.toString();
}

/** 表单目标部分的稳定键：忽略微调与展开步号，用于判断「目标已变更」。 */
export function customBuildConfigKey(draft: CustomBuildDraft): string {
  const clean = cloneCustomBuildDraft(draft);
  clean.step = null;
  clean.overrides = {};
  return encodeCustomBuildQuery(clean, { generated: false, includeMode: false });
}

export function hasCustomOverrides(ov: CustomBuildOverrides): boolean {
  return (
    ov.feudalClickVils !== undefined ||
    ov.feudalAddedVils !== undefined ||
    ov.castleAddedVils !== undefined ||
    ov.stoneStartVil !== undefined ||
    ov.goldStartVil !== undefined ||
    ov.heavyBuilders !== undefined ||
    Object.keys(ov.phaseSplits ?? {}).length > 0
  );
}

/** 当前方案完整分享地址。 */
export function customBuildShareUrl(query: string, baseURI: string): string {
  const url = new URL('./', baseURI);
  url.hash = `#/sandbox?${query}`;
  return url.href;
}
