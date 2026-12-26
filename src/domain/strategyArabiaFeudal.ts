/**
 * 阿拉伯半岛专题二「开放快攻转金」纯领域引擎（issue 2645，懒加载隔离）。
 * 严禁导入 React、features 或 mapModels JSON。
 */
import { civs, type Core } from '../data';
import type { MapMatchSize, MapPhysicalModel, TileRange } from './mapModelTypes';
import { calculateTravelTime, createMapAnalysisContext } from './mapTravelCore';
import { gatherModel } from './realCost';
import {
  findSpatialRouteMetric,
  parseStrictIntParam,
  readKnownWalkableMetric,
  toWalkableOnlyDistance,
  unitUsableInAge,
} from './strategyMatrixHelpers';
import type { StrategyInvalidField } from './strategyRoute';
import type { Trees, Unit } from './types';

export type FeudalActionKind = 'relocate' | 'hide';
export const ARABIA_FEUDAL_OWN_QUERY_KEYS = ['raider', 'miners', 'act', 'hide'] as const;
export const ARABIA_FEUDAL_CANDIDATE_RAIDERS = [448, 4, 93, 74] as const; // 斥候、步弓、长矛、民兵
const ARABIA_FEUDAL_CANDIDATE_SET: ReadonlySet<number> = new Set(ARABIA_FEUDAL_CANDIDATE_RAIDERS);

export interface ArabiaFeudalState {
  readonly raiderId: number;
  readonly miners: number;
  readonly action: FeudalActionKind;
  readonly hideSeconds: number;
}

export interface ArabiaFeudalComputation {
  readonly raider: Unit | null;
  readonly raiderUsable: boolean;
  readonly raiderSpeed: number | null;
  readonly marchRouteLabel: string;
  readonly marchTiles: TileRange | null;
  readonly marchSeconds: TileRange | null;
  readonly marchMissingReason: string | null;
  readonly oppGoldRatePerSec: number;
  readonly oppGoldRatePerMin: number;
  readonly oppVillagerSpeed: number;
  readonly hideLossGold: number;
  readonly relocTiles: TileRange | null;
  readonly relocSeconds: TileRange | null;
  readonly relocLossGold: number | null;
  readonly relocMissingReason: string | null;
}

export interface ArabiaFeudalMatrixRow {
  readonly civEn: string;
  readonly civZh: string;
  readonly cols: readonly [string, string, string];
  readonly hasScout: boolean;
  readonly goldPerMin: number;
  readonly hasSpearman: boolean;
}

export function createDefaultArabiaFeudalState(): ArabiaFeudalState {
  return { raiderId: 448, miners: 4, action: 'relocate', hideSeconds: 30 };
}

export function availableArabiaRaiders(core: Core, trees: Trees, civ: string): readonly Unit[] {
  return ARABIA_FEUDAL_CANDIDATE_RAIDERS
    .filter((id) => unitUsableInAge(core, trees, civ, id, 2))
    .map((id) => core.unitById[id]!)
    .filter(Boolean);
}

/** issue 2645 R2 P2-1: 省略 raider 时为无斥候文明（如 6 美洲文明）自动选用首个合法封建快攻兵种。 */
export function defaultArabiaRaiderForCiv(core: Core | null, trees: Trees | null, civ: string): number {
  if (!core || !trees) return 448;
  if (unitUsableInAge(core, trees, civ, 448, 2)) return 448;
  return availableArabiaRaiders(core, trees, civ)[0]?.id ?? 448;
}

export function parseArabiaFeudalQuery(
  sp: URLSearchParams,
  core: Core | null,
  trees: Trees | null,
  civ: string,
): { readonly state: ArabiaFeudalState; readonly invalidFields: readonly StrategyInvalidField[]; readonly droppedNotices: readonly string[] } {
  const invalid: StrategyInvalidField[] = [];
  const defaultRaider = defaultArabiaRaiderForCiv(core, trees, civ);
  const raiderId = parseStrictIntParam(sp, 'raider', '快攻兵种', 1, 9999, defaultRaider, invalid, 'st-feudal-raider');
  const miners = parseStrictIntParam(sp, 'miners', '受扰矿工', 1, 200, 4, invalid, 'st-feudal-miners');
  const hideSeconds = parseStrictIntParam(sp, 'hide', '躲避秒数', 0, 3600, 30, invalid, 'st-feudal-hide');

  let action: FeudalActionKind = 'relocate';
  const actVals = sp.getAll('act');
  if (actVals.length > 1) {
    invalid.push({ param: 'act', fieldId: 'st-feudal-act', label: '应对方式', reason: '参数 act 重复出现。' });
  } else if (actVals.length === 1) {
    const v = (actVals[0] ?? '').trim();
    if (v === 'relocate' || v === 'hide') action = v;
    else invalid.push({ param: 'act', fieldId: 'st-feudal-act', label: '应对方式', reason: `应对方式「${v}」无效，应为 relocate 或 hide。` });
  }

  if (core && trees && sp.has('raider') && !invalid.some((f) => f.param === 'raider')) {
    const u = core.unitById[raiderId];
    if (!u) invalid.push({ param: 'raider', fieldId: 'st-feudal-raider', label: '快攻兵种', reason: `单位 ${raiderId} 不存在。` });
    else if (!ARABIA_FEUDAL_CANDIDATE_SET.has(raiderId)) {
      invalid.push({ param: 'raider', fieldId: 'st-feudal-raider', label: '快攻兵种', reason: `「${u.zh}」不在封建快攻合法兵种范围（斥候骑兵、步弓手、长矛兵、民兵）。` });
    } else if (!unitUsableInAge(core, trees, civ, raiderId, 2)) {
      invalid.push({ param: 'raider', fieldId: 'st-feudal-raider', label: '快攻兵种', reason: `当前文明在封建时代无法训练「${u.zh}」。` });
    }
  }

  return { state: { raiderId, miners, action, hideSeconds }, invalidFields: invalid, droppedNotices: [] };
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
  };
}

export function sanitizeArabiaFeudalForCiv(
  prev: ArabiaFeudalState,
  nextCiv: string,
  core: Core,
  trees: Trees,
): { readonly state: ArabiaFeudalState; readonly removedLabels: readonly string[] } {
  if (unitUsableInAge(core, trees, nextCiv, prev.raiderId, 2)) return { state: prev, removedLabels: [] };
  const oldZh = core.unitById[prev.raiderId]?.zh ?? String(prev.raiderId);
  const avail = availableArabiaRaiders(core, trees, nextCiv);
  const nextId = avail[0]?.id ?? 93;
  return { state: { ...prev, raiderId: nextId }, removedLabels: [`快攻兵种${oldZh}`] };
}

export function computeArabiaFeudal(
  state: ArabiaFeudalState,
  size: MapMatchSize,
  civ: string,
  opp: string,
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
    marchMissingReason = raider
      ? (!ARABIA_FEUDAL_CANDIDATE_SET.has(raider.id)
          ? `「${raider.zh}」不在封建快攻合法兵种范围内。`
          : `当前文明在封建时代无法训练「${raider.zh}」。`)
      : '所选快攻兵种无效。';
  } else if (!marchDist || !marchWalk) {
    marchMissingReason = '样本不足，暂无法估算行军耗时。';
  } else {
    const travel = calculateTravelTime(ctx, {
      mode: 'one_way',
      outbound: { unitId: raider.id, civ, age: 2, distance: marchDist, techIds: [] },
    });
    raiderSpeed = travel.outbound.effectiveSpeed;
    marchSeconds = travel.status === 'known' ? travel.gameSeconds : null;
    if (!marchSeconds) marchMissingReason = travel.reason ?? '暂无法估算行军耗时。';
  }

  const oppGoldRatePerSec = gatherModel(2, opp, { techIds: new Set(), walkTiles: 3 }).rate.gold;
  const oppGoldRatePerMin = oppGoldRatePerSec * 60;
  const hideLossGold = state.miners * state.hideSeconds * oppGoldRatePerSec;

  const relocWalk = readKnownWalkableMetric(model?.distances.mainGoldToSecondaryGoldTiles);
  const relocDist = toWalkableOnlyDistance(model?.distances.mainGoldToSecondaryGoldTiles);
  let oppVillagerSpeed = 0.8;
  let relocSeconds: TileRange | null = null;
  let relocLossGold: number | null = null;
  let relocMissingReason: string | null = null;
  if (!model) {
    relocMissingReason = '正在读取主金至次金距离…';
  } else if (!relocDist || !relocWalk) {
    relocMissingReason = '样本不足，暂无法估算转矿损失。';
  } else {
    const relocTravel = calculateTravelTime(ctx, {
      mode: 'one_way',
      outbound: { unitId: 83, civ: opp, age: 2, distance: relocDist, techIds: [] },
    });
    if (relocTravel.outbound.effectiveSpeed) oppVillagerSpeed = relocTravel.outbound.effectiveSpeed;
    if (relocTravel.status === 'known' && relocTravel.gameSeconds) {
      relocSeconds = relocTravel.gameSeconds;
      relocLossGold = state.miners * relocTravel.gameSeconds.typical * oppGoldRatePerSec;
    } else {
      relocMissingReason = '样本不足，暂无法估算转矿损失。';
    }
  }

  return {
    raider, raiderUsable, raiderSpeed, marchRouteLabel,
    marchTiles: marchWalk?.range ?? null, marchSeconds, marchMissingReason,
    oppGoldRatePerSec, oppGoldRatePerMin, oppVillagerSpeed, hideLossGold,
    relocTiles: relocWalk?.range ?? null, relocSeconds, relocLossGold, relocMissingReason,
  };
}

export function buildArabiaFeudalMatrix56(core: Core, trees: Trees): readonly ArabiaFeudalMatrixRow[] {
  return civs.map((c) => {
    const hasScout = unitUsableInAge(core, trees, c.en, 448, 2);
    const hasSpearman = unitUsableInAge(core, trees, c.en, 93, 2);
    const goldPerMin = gatherModel(2, c.en, { techIds: new Set(), walkTiles: 3 }).rate.gold * 60;
    return {
      civEn: c.en,
      civZh: c.zh,
      cols: [
        hasScout ? '斥候骑兵 · 可训练' : '斥候骑兵 · 不可训练',
        `采金 ${goldPerMin.toFixed(2)} 金/分`,
        hasSpearman ? '长矛兵 · 可训练' : '长矛兵 · 不可训练',
      ],
      hasScout, goldPerMin, hasSpearman,
    };
  });
}
