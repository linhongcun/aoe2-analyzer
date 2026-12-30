/**
 * 阿拉伯半岛专题二「开放快攻转金」纯单方领域引擎（issue 2666，懒加载隔离）。
 * 出击行军与主金受压停采/转矿两账统一归属己方自身文明；严禁导入 React、features 或 mapModels JSON。
 */
import { civs, type Core } from '../data';
import type { MapMatchSize, MapPhysicalModel, TileRange } from './mapModelTypes';
import { calculateTravelTime, createMapAnalysisContext } from './mapTravelCore';
import { gatherModel } from './realCost';
import {
  findSpatialRouteMetric,
  parseStrictIntParam,
  readKnownWalkableMetric,
  rejectUnknownQueryParams,
  toWalkableOnlyDistance,
  unitUsableInAge,
} from './strategyMatrixHelpers';
import type { ResolvedEvidenceDetail } from './strategyEvidence';
import type { StrategyInvalidField } from './strategyRoute';
import type { Trees, Unit } from './types';

export type FeudalActionKind = 'relocate' | 'hide';
export const ARABIA_FEUDAL_OWN_QUERY_KEYS = ['raider', 'miners', 'act', 'hide', 'gm'] as const;
const ARABIA_FEUDAL_OWN_KEY_SET: ReadonlySet<string> = new Set(ARABIA_FEUDAL_OWN_QUERY_KEYS);
export const ARABIA_FEUDAL_CANDIDATE_RAIDERS = [448, 751, 2550, 4, 93, 75] as const; // 斥候、鹰斥、蔷琵、步弓、长矛、武士（退役民兵 74）
const ARABIA_FEUDAL_CANDIDATE_SET: ReadonlySet<number> = new Set(ARABIA_FEUDAL_CANDIDATE_RAIDERS);

export interface ArabiaFeudalState {
  readonly raiderId: number;
  readonly miners: number;
  readonly action: FeudalActionKind;
  readonly hideSeconds: number;
  readonly goldMining: boolean;
}

export interface ArabiaFeudalComputation {
  readonly raider: Unit | null;
  readonly raiderUsable: boolean;
  readonly raiderSpeed: number | null;
  readonly marchRouteLabel: string;
  readonly marchTiles: TileRange | null;
  readonly marchSeconds: TileRange | null;
  readonly marchMissingReason: string | null;
  readonly selfGoldRatePerSec: number;
  readonly selfGoldRatePerMin: number;
  readonly selfVillagerSpeed: number;
  readonly freeGoldMining: boolean;
  readonly freeWheelbarrow: boolean;
  readonly isCeltsInfantryFast: boolean;
  readonly hideLossGold: number;
  readonly relocTiles: TileRange | null;
  readonly relocSeconds: TileRange | null;
  readonly relocLossGold: number | null;
  readonly breakEvenSec: number | null;
  readonly relocMissingReason: string | null;
}

export interface ArabiaFeudalMatrixRow {
  readonly civEn: string;
  readonly civZh: string;
  readonly cols: readonly [string, string, string];
  readonly scoutUnitId: 448 | 751 | 2550;
  readonly scoutUnitZh: string;
  readonly hasMenAtArms: boolean;
  readonly marchP50Sec: number | null;
  readonly goldPerMin: number;
  readonly hide30LossGold: number;
  readonly relocLossGold: number | null;
  readonly vilSpeed: number;
  readonly relocSec: number | null;
  readonly hasFreeGoldMining: boolean;
  readonly hasFreeWheelbarrow: boolean;
}

export function createDefaultArabiaFeudalState(): ArabiaFeudalState {
  return { raiderId: 448, miners: 4, action: 'relocate', hideSeconds: 30, goldMining: false };
}

export function availableArabiaRaiders(core: Core, trees: Trees, civ: string): readonly Unit[] {
  return ARABIA_FEUDAL_CANDIDATE_RAIDERS
    .filter((id) => unitUsableInAge(core, trees, civ, id, 2))
    .map((id) => core.unitById[id]!)
    .filter(Boolean);
}

/** 省略 raider 时为无斥候文明（如 6 美洲国）自动选用鹰斥 751 / 蔷琵 2550 或首个合法封建快攻兵种。 */
export function defaultArabiaRaiderForCiv(core: Core | null, trees: Trees | null, civ: string): number {
  if (!core || !trees) return 448;
  for (const id of [448, 751, 2550]) {
    if (unitUsableInAge(core, trees, civ, id, 2)) return id;
  }
  return availableArabiaRaiders(core, trees, civ)[0]?.id ?? 448;
}

export function raiderTrainingBuildingId(raiderId: number): number {
  if (raiderId === 448) return 101;
  if (raiderId === 4) return 87;
  return 12;
}

export function parseArabiaFeudalQuery(
  sp: URLSearchParams,
  core: Core | null,
  trees: Trees | null,
  civ: string,
): { readonly state: ArabiaFeudalState; readonly invalidFields: readonly StrategyInvalidField[]; readonly droppedNotices: readonly string[] } {
  const invalid: StrategyInvalidField[] = [];
  rejectUnknownQueryParams(sp, ARABIA_FEUDAL_OWN_KEY_SET, invalid);
  const defaultRaider = defaultArabiaRaiderForCiv(core, trees, civ);
  const raiderId = parseStrictIntParam(sp, 'raider', '快攻兵种', 1, 9999, defaultRaider, invalid, 'st-feudal-raider');
  const miners = parseStrictIntParam(sp, 'miners', '受扰矿工', 1, 200, 4, invalid, 'st-feudal-miners');
  const hideSeconds = parseStrictIntParam(sp, 'hide', '躲避秒数', 0, 3600, 30, invalid, 'st-feudal-hide');

  let action: FeudalActionKind = 'relocate';
  const actVals = sp.getAll('act');
  if (actVals.length > 1) {
    invalid.push({ param: 'act', fieldId: 'st-feudal-act', label: '应对方式', reason: '应对方式重复出现，请只保留一个值。' });
  } else if (actVals.length === 1) {
    const v = (actVals[0] ?? '').trim();
    if (v === 'relocate' || v === 'hide') action = v;
    else invalid.push({ param: 'act', fieldId: 'st-feudal-act', label: '应对方式', reason: '应对方式超出可用范围，请重新选择。' });
  }

  let goldMining = false;
  const gmVals = sp.getAll('gm');
  if (gmVals.length > 1) {
    invalid.push({ param: 'gm', fieldId: 'st-feudal-gm', label: '采金术', reason: '采金术重复出现，请只保留一个值。' });
  } else if (gmVals.length === 1) {
    const v = (gmVals[0] ?? '').trim();
    if (v === '0' || v === '1') goldMining = v === '1';
    else invalid.push({ param: 'gm', fieldId: 'st-feudal-gm', label: '采金术', reason: '采金术超出可用范围，请重新选择。' });
  }

  if (core && trees && sp.has('raider') && !invalid.some((f) => f.param === 'raider')) {
    const u = core.unitById[raiderId];
    if (!u || !ARABIA_FEUDAL_CANDIDATE_SET.has(raiderId)) {
      invalid.push({ param: 'raider', fieldId: 'st-feudal-raider', label: '快攻兵种', reason: '快攻兵种超出可用范围，请重新选择。' });
    } else if (!unitUsableInAge(core, trees, civ, raiderId, 2)) {
      invalid.push({ param: 'raider', fieldId: 'st-feudal-raider', label: '快攻兵种', reason: `当前文明在封建时代无法训练「${u.zh}」。` });
    }
  }

  return { state: { raiderId, miners, action, hideSeconds, goldMining }, invalidFields: invalid, droppedNotices: [] };
}

export function encodeArabiaFeudalQuery(
  state: ArabiaFeudalState,
  defaultRaiderId = 448,
): Readonly<Record<string, string | undefined>> {
  return {
    raider: state.raiderId !== defaultRaiderId ? String(state.raiderId) : undefined,
    miners: state.miners !== 4 ? String(state.miners) : undefined,
    act: state.action !== 'relocate' ? state.action : undefined,
    hide: state.hideSeconds !== 30 ? String(state.hideSeconds) : undefined,
    gm: state.goldMining ? '1' : undefined,
  };
}

export function sanitizeArabiaFeudalForCiv(
  prev: ArabiaFeudalState,
  nextCiv: string,
  core: Core,
  trees: Trees,
): { readonly state: ArabiaFeudalState; readonly removedLabels: readonly string[] } {
  if (ARABIA_FEUDAL_CANDIDATE_SET.has(prev.raiderId) && unitUsableInAge(core, trees, nextCiv, prev.raiderId, 2)) {
    return { state: prev, removedLabels: [] };
  }
  const oldZh = core.unitById[prev.raiderId]?.zh ?? String(prev.raiderId);
  const nextId = defaultArabiaRaiderForCiv(core, trees, nextCiv);
  const newZh = core.unitById[nextId]?.zh ?? String(nextId);
  return { state: { ...prev, raiderId: nextId }, removedLabels: [`${oldZh}当前不可用，已改为${newZh}`] };
}

export function patchArabiaFeudalCiv(
  currentSp: URLSearchParams,
  nextCiv: string,
  prevCiv: string,
  core: Core,
  trees: Trees,
): { readonly nextSp: URLSearchParams; readonly removedLabels: readonly string[] } {
  const nextSp = new URLSearchParams(currentSp);
  nextSp.set('civ', nextCiv);
  const removedLabels: string[] = [];
  const rVals = currentSp.getAll('raider');
  if (rVals.length === 1 && /^\d+$/u.test((rVals[0] ?? '').trim())) {
    const prevR = Number((rVals[0] ?? '').trim());
    const wasValid = ARABIA_FEUDAL_CANDIDATE_SET.has(prevR) && unitUsableInAge(core, trees, prevCiv, prevR, 2);
    if (wasValid && !unitUsableInAge(core, trees, nextCiv, prevR, 2)) {
      const oldZh = core.unitById[prevR]?.zh ?? String(prevR);
      const nextR = defaultArabiaRaiderForCiv(core, trees, nextCiv);
      const newZh = core.unitById[nextR]?.zh ?? String(nextR);
      nextSp.delete('raider');
      removedLabels.push(`${oldZh}当前不可用，已改为${newZh}`);
    }
  }
  return { nextSp, removedLabels };
}

function buildSelfFeudalEcoTechs(civ: string, goldMining: boolean): { readonly ecoTechs: Set<number>; readonly vilTechIds: number[]; readonly freeGoldMining: boolean; readonly freeWheelbarrow: boolean } {
  const freeGoldMining = civ === 'Bohemians';
  const freeWheelbarrow = civ === 'Vikings';
  const ecoTechs = new Set<number>();
  if (freeGoldMining || goldMining) ecoTechs.add(55);
  if (freeWheelbarrow) ecoTechs.add(213);
  return { ecoTechs, vilTechIds: freeWheelbarrow ? [213] : [], freeGoldMining, freeWheelbarrow };
}

export function computeArabiaFeudal(
  state: ArabiaFeudalState,
  size: MapMatchSize,
  civ: string,
  model: MapPhysicalModel | null,
  core: Core,
  trees: Trees,
): ArabiaFeudalComputation {
  const ctx = createMapAnalysisContext(core, trees);
  const raider = core.unitById[state.raiderId] ?? null;
  const raiderUsable = Boolean(raider && ARABIA_FEUDAL_CANDIDATE_SET.has(raider.id) && unitUsableInAge(core, trees, civ, raider.id, 2));

  const marchMetricRaw = size === '1v1'
    ? model?.distances.ownTcToEnemyTcTiles
    : findSpatialRouteMetric(model, 'flank_to_direct_enemy_tc');
  const marchRouteLabel = size === '1v1' ? '己方城镇中心至敌方城镇中心' : '边家至直面敌方边家城镇中心';
  const marchWalk = readKnownWalkableMetric(marchMetricRaw);
  const marchDist = toWalkableOnlyDistance(marchMetricRaw);

  let raiderSpeed: number | null = null;
  let marchSeconds: TileRange | null = null;
  let marchMissingReason: string | null = null;
  if (!model) {
    marchMissingReason = '正在读取地图距离样本…';
  } else if (!raider || !raiderUsable) {
    marchMissingReason = '所选快攻兵种超出可用范围，暂不估算行军时间。';
  } else if (!marchDist || !marchWalk) {
    marchMissingReason = '缺少可通行距离，暂不估算行军时间。';
  } else {
    const travel = calculateTravelTime(ctx, {
      mode: 'one_way',
      outbound: { unitId: raider.id, civ, age: 2, distance: marchDist, techIds: [] },
    });
    raiderSpeed = travel.outbound.effectiveSpeed;
    marchSeconds = travel.status === 'known' ? travel.gameSeconds : null;
    if (!marchSeconds) marchMissingReason = travel.reason ?? '缺少可通行距离，暂不估算行军时间。';
  }

  const { ecoTechs, vilTechIds, freeGoldMining, freeWheelbarrow } = buildSelfFeudalEcoTechs(civ, state.goldMining);
  const selfGoldRatePerSec = gatherModel(2, civ, { techIds: ecoTechs, walkTiles: 3 }).rate.gold;
  const selfGoldRatePerMin = selfGoldRatePerSec * 60;
  const hideLossGold = state.miners * state.hideSeconds * selfGoldRatePerSec;

  const relocWalk = readKnownWalkableMetric(model?.distances.mainGoldToSecondaryGoldTiles);
  const relocDist = toWalkableOnlyDistance(model?.distances.mainGoldToSecondaryGoldTiles);
  let selfVillagerSpeed = freeWheelbarrow ? 0.88 : 0.8;
  let relocSeconds: TileRange | null = null;
  let relocLossGold: number | null = null;
  let relocMissingReason: string | null = null;
  if (!model) {
    relocMissingReason = '正在读取主金至次金距离…';
  } else if (!relocDist || !relocWalk) {
    relocMissingReason = '缺少转矿路线，暂不估算转矿损失。';
  } else {
    const relocTravel = calculateTravelTime(ctx, {
      mode: 'one_way',
      outbound: { unitId: 83, civ, age: 2, distance: relocDist, techIds: vilTechIds },
    });
    if (relocTravel.outbound.effectiveSpeed) selfVillagerSpeed = relocTravel.outbound.effectiveSpeed;
    if (relocTravel.status === 'known' && relocTravel.gameSeconds) {
      relocSeconds = relocTravel.gameSeconds;
      relocLossGold = state.miners * relocTravel.gameSeconds.typical * selfGoldRatePerSec;
    } else {
      relocMissingReason = '缺少转矿路线，暂不估算转矿损失。';
    }
  }

  return {
    raider, raiderUsable, raiderSpeed, marchRouteLabel,
    marchTiles: marchWalk?.range ?? null, marchSeconds, marchMissingReason,
    selfGoldRatePerSec, selfGoldRatePerMin, selfVillagerSpeed,
    freeGoldMining, freeWheelbarrow,
    isCeltsInfantryFast: civ === 'Celts',
    hideLossGold,
    relocTiles: relocWalk?.range ?? null, relocSeconds, relocLossGold,
    breakEvenSec: relocSeconds ? relocSeconds.typical : null,
    relocMissingReason,
  };
}

export function buildArabiaFeudalMatrix56(core: Core, trees: Trees, model: MapPhysicalModel | null): readonly ArabiaFeudalMatrixRow[] {
  const ctx = createMapAnalysisContext(core, trees);
  const marchDist = toWalkableOnlyDistance(model?.distances.ownTcToEnemyTcTiles);
  const relocDist = toWalkableOnlyDistance(model?.distances.mainGoldToSecondaryGoldTiles);

  return civs.map((c) => {
    const scoutId = unitUsableInAge(core, trees, c.en, 448, 2)
      ? 448
      : unitUsableInAge(core, trees, c.en, 751, 2)
        ? 751
        : 2550;
    const scoutUnitZh = core.unitById[scoutId]?.zh ?? '斥候骑兵';
    const hasMenAtArms = unitUsableInAge(core, trees, c.en, 75, 2);
    const marchP50Sec = marchDist
      ? calculateTravelTime(ctx, { mode: 'one_way', outbound: { unitId: scoutId, civ: c.en, age: 2, distance: marchDist, techIds: [] } }).gameSeconds?.typical ?? null
      : null;

    const { ecoTechs, vilTechIds, freeGoldMining, freeWheelbarrow } = buildSelfFeudalEcoTechs(c.en, false);
    const goldPerSec = gatherModel(2, c.en, { techIds: ecoTechs, walkTiles: 3 }).rate.gold;
    const goldPerMin = goldPerSec * 60;
    const hide30LossGold = 4 * 30 * goldPerSec;
    const relocTravel = relocDist
      ? calculateTravelTime(ctx, { mode: 'one_way', outbound: { unitId: 83, civ: c.en, age: 2, distance: relocDist, techIds: vilTechIds } })
      : null;
    const vilSpeed = relocTravel?.outbound.effectiveSpeed ?? (freeWheelbarrow ? 0.88 : 0.8);
    const relocSec = relocTravel?.status === 'known' ? relocTravel.gameSeconds?.typical ?? null : null;
    const relocLossGold = relocSec !== null ? 4 * relocSec * goldPerSec : null;

    const colA = `${scoutUnitZh} · 武士${hasMenAtArms ? '有' : '无'}${marchP50Sec !== null ? ` · ${marchP50Sec.toFixed(2)} 秒` : ''}`;
    const colB = `采金 ${goldPerMin.toFixed(2)} 金/分 · 躲 30 秒 ${hide30LossGold.toFixed(2)} 金${relocLossGold !== null ? ` · 转矿 ${relocLossGold.toFixed(2)} 金` : ''}`;
    const colC = `民速 ${vilSpeed.toFixed(2)} 格/秒${relocSec !== null ? ` · 转矿 ${relocSec.toFixed(2)} 秒` : ''}`;
    return {
      civEn: c.en, civZh: c.zh, cols: [colA, colB, colC],
      scoutUnitId: scoutId, scoutUnitZh, hasMenAtArms, marchP50Sec, goldPerMin, hide30LossGold, relocLossGold,
      vilSpeed, relocSec, hasFreeGoldMining: freeGoldMining, hasFreeWheelbarrow: freeWheelbarrow,
    };
  });
}

export function buildArabiaFeudalRowEvidence(row: ArabiaFeudalMatrixRow): ResolvedEvidenceDetail {
  const freeNote = row.hasFreeGoldMining ? '（含免费采金术）' : row.hasFreeWheelbarrow ? '（含免费独轮推车）' : '';
  return {
    id: `row:${row.civEn}`,
    subject: `${row.civZh}封建出击与自身主金`,
    condition: '封建时代零额外自研科技基线（免费经济科自动并入）',
    dataBasis: `侦察主力：${row.scoutUnitZh}，武士${row.hasMenAtArms ? '可训' : '不可训'}${row.marchP50Sec !== null ? `，单挑中位接敌 ${row.marchP50Sec.toFixed(2)} 秒` : ''}；采金 ${row.goldPerMin.toFixed(2)} 金/分${freeNote}，4 民躲 30 秒损 ${row.hide30LossGold.toFixed(2)} 金${row.relocLossGold !== null ? `，转次金损 ${row.relocLossGold.toFixed(2)} 金` : ''}；村民移速 ${row.vilSpeed.toFixed(2)} 格/秒${row.relocSec !== null ? `（单程 ${row.relocSec.toFixed(2)} 秒）` : ''}。`,
    version: 'DE Update 188329',
    sourceLabel: '游戏数据行军速度与采集模型',
    participates: 'calculated',
  };
}
