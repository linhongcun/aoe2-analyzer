/** 竞技场专题二「隔墙前置拍堡与破墙攻防账」纯领域引擎（issue 2644，零 relicIncome / mapModel 静态边）。 */
import type { Core } from '../data';
import { availableUnitAge, hasLitTreeNode, militaryTechAge, treeNodeEarliestAge } from './availabilityAge';
import { constructionTechs, type ConstructionTask } from './construction';
import { calculateBreachLedger, evaluateRangeCoverage } from './mapAnalysisCombat';
import type { BreachLedgerResult, ForwardDropLedgerResult, RangeCoverageResult } from './mapAnalysisTypes';
import { dedupeDefenderCaveats, type DedupedDefenderCaveat } from './mapDefenderCaveats';
import { calculateForwardDropLedger } from './mapForwardDrop';
import type { DistanceMetric, DistanceTier, MapEnemyGoldPosition, MapMatchSize, MapPhysicalModel } from './mapModelTypes';
import { createMapAnalysisContext } from './mapTravelCore';
import { productionTechAge } from './productionTechAge';
import type { StrategyAge, StrategyInvalidField } from './strategyRoute';
import type { Trees } from './types';

export type CastleDropFrom = 'tc' | 'gate';
export type CastleDropTaskParam = 'wood' | 'farm' | 'gold' | 'stone' | 'none';

export interface ArenaCastleDropState {
  readonly from: CastleDropFrom; readonly tier: DistanceTier; readonly builders: number;
  readonly task: CastleDropTaskParam; readonly wk: number; readonly fm: number; readonly sb: number;
  readonly ct: readonly number[]; readonly gp: MapEnemyGoldPosition; readonly rt: readonly number[];
  readonly su: number; readonly sn: number;
}

export const CASTLE_OWN_QUERY_KEYS = ['from', 'tier', 'b', 'task', 'wk', 'fm', 'sb', 'ct', 'gp', 'rt', 'su', 'sn'] as const;
const CASTLE_OWN_KEY_SET: ReadonlySet<string> = new Set(CASTLE_OWN_QUERY_KEYS);
export const CASTLE_SIEGE_UNIT_OPTIONS = [1258, 422, 548, 1746, 1744, 440, 280, 1904] as const;

export function defaultRangeTechsForCiv(core: Core, trees: Trees, civ: string, age: StrategyAge): number[] {
  const fletching = core.techById[199];
  if (fletching && fletching.civs.includes(civ) && hasLitTreeNode(trees, civ, 't', 199) && militaryTechAge(civ, 199, fletching.age) <= age) {
    return [199];
  }
  return [];
}

export function createDefaultArenaCastleDropState(core?: Core, trees?: Trees, civ = 'Spanish', age: StrategyAge = 3): ArenaCastleDropState {
  return {
    from: 'tc', tier: 'typical', builders: 8, task: 'wood', wk: 3, fm: 0, sb: 0,
    ct: [], gp: 'forward', rt: core && trees ? defaultRangeTechsForCiv(core, trees, civ, age) : [199], su: 1258, sn: 1,
  };
}

export const taskParamToConstructionTask = (task: CastleDropTaskParam): ConstructionTask => (task === 'none' ? '' : task);
const parseIntInRange = (raw: string, min: number, max: number): number | null => {
  if (!/^\d+$/.test(raw)) return null;
  const n = Number(raw);
  return Number.isSafeInteger(n) && n >= min && n <= max ? n : null;
};
const parseTileStep = (raw: string): number | null => {
  if (!/^(?:0|[1-9]\d?)(?:\.\d{1,3})?$/.test(raw)) return null;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 && n <= 10 ? n : null;
};
const parseNonNeg = (raw: string): number | null => {
  if (!/^\d+(?:\.\d+)?$/.test(raw)) return null;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 && n <= 100 ? n : null;
};
const parseTechCsv = (raw: string): number[] | null => {
  if (raw === 'none') return [];
  const out: number[] = [];
  for (const part of raw.split(',')) {
    const id = parseIntInRange(part, 1, 100_000);
    if (id === null) return null;
    out.push(id);
  }
  return [...new Set(out)].sort((a, b) => a - b);
};

export function availableCastleDropTechsForCiv(
  core: Core, trees: Trees, civ: string, age: StrategyAge, task: CastleDropTaskParam = 'wood',
): readonly { id: number; zh: string }[] {
  const cCtx = { core, trees };
  const probe = constructionTechs(cCtx, {
    buildingId: 82, civ, age, techs: [], builders: '8', baseline: '1', hasTownCenter: true,
    task: taskParamToConstructionTask(task === 'none' ? 'wood' : task), walk: '3', farm: '0',
  });
  const ids = new Set<number>(probe.map((t) => t.id));
  for (const id of [54, 213, 249]) {
    const t = core.techById[id];
    if (t && t.civs.includes(civ) && hasLitTreeNode(trees, civ, 't', id) && productionTechAge(t, civ) <= age) {
      ids.add(id);
    }
  }
  return [...ids].sort((a, b) => a - b).flatMap((id) => {
    const t = core.techById[id];
    return t ? [{ id, zh: t.zh }] : [];
  });
}

function isSiegeUnitTrainable(core: Core, trees: Trees, civ: string, unitId: number, age: StrategyAge): boolean {
  const u = core.unitById[unitId];
  if (!u || !u.civs.includes(civ) || !hasLitTreeNode(trees, civ, 'u', unitId)) return false;
  return availableUnitAge(civ, unitId, u.age, treeNodeEarliestAge(trees, civ, 'u', unitId)) <= age;
}

/** 递归展开并校验采集/施工/移速科技前置链（如手推车 249 补独轮推车 213，issue 2644 R2 P1-3）。 */
export function expandCastleDropTechPrereqs(
  core: Core,
  trees: Trees,
  civ: string,
  age: StrategyAge,
  ids: readonly number[],
  allowedSet?: ReadonlySet<number>,
): { readonly expanded: number[]; readonly invalidIds: number[] } {
  const allowed = allowedSet ?? new Set([
    ...availableCastleDropTechsForCiv(core, trees, civ, age, 'wood').map((t) => t.id),
    ...availableCastleDropTechsForCiv(core, trees, civ, age, 'farm').map((t) => t.id),
    ...availableCastleDropTechsForCiv(core, trees, civ, age, 'gold').map((t) => t.id),
    ...availableCastleDropTechsForCiv(core, trees, civ, age, 'stone').map((t) => t.id),
  ]);
  const out = new Set<number>();
  const invalid = new Set<number>();
  const visit = (id: number) => {
    if (out.has(id) || invalid.has(id)) return;
    const t = core.techById[id];
    if (!t || !t.civs.includes(civ) || !hasLitTreeNode(trees, civ, 't', id) || productionTechAge(t, civ) > age || !allowed.has(id)) {
      invalid.add(id);
      return;
    }
    if (t.pre !== null && t.pre !== undefined) {
      visit(t.pre);
      if (invalid.has(t.pre)) {
        invalid.add(id);
        return;
      }
    }
    out.add(id);
  };
  for (const id of ids) visit(id);
  return { expanded: [...out].sort((a, b) => a - b), invalidIds: [...invalid].sort((a, b) => a - b) };
}

/** 原子切换文明或时代时清理拍堡失效科技与攻城单位（issue 2644）。 */
export function sanitizeArenaCastleDropForCivOrAge(
  prev: ArenaCastleDropState,
  prevCiv: string,
  nextCiv: string,
  nextAge: StrategyAge,
  core: Core,
  trees: Trees,
): { readonly state: ArenaCastleDropState; readonly removedLabels: readonly string[] } {
  const removed: string[] = [];
  const validRange = new Set(availableRangeTechsForCiv(core, trees, nextCiv, nextAge).map((t) => t.id));
  const rt = prev.rt.filter((id) => validRange.has(id));
  if (!(prevCiv !== nextCiv && prev.rt.length === 0) && rt.length !== prev.rt.length) {
    removed.push('射程科技');
  }
  const finalRt = prevCiv !== nextCiv && prev.rt.length > 0 && rt.length === 0
    ? defaultRangeTechsForCiv(core, trees, nextCiv, nextAge)
    : rt;
  const validCt = new Set(availableCastleDropTechsForCiv(core, trees, nextCiv, nextAge, prev.task).map((t) => t.id));
  const ct = prev.ct.filter((id) => validCt.has(id));
  if (ct.length !== prev.ct.length) removed.push('采集与移速科技');
  let su = prev.su;
  if (!isSiegeUnitTrainable(core, trees, nextCiv, su, nextAge)) {
    const first = availableSiegeUnitsForCiv(core, trees, nextCiv, nextAge)[0];
    if (first) {
      su = first.id;
      removed.push('攻城单位');
    }
  }
  return { state: { ...prev, rt: finalRt, ct, su }, removedLabels: removed };
}

export function parseArenaCastleDropQuery(
  sp: URLSearchParams, core: Core, trees: Trees, civ: string, age: StrategyAge,
): { state: ArenaCastleDropState; invalidFields: StrategyInvalidField[]; droppedNotices: string[] } {
  const def = createDefaultArenaCastleDropState(core, trees, civ, age);
  const invalid: StrategyInvalidField[] = [];
  const readOne = (k: string, label: string): string | null => {
    const vals = sp.getAll(k);
    if (vals.length === 0) return null;
    if (vals.length > 1) { invalid.push({ param: k, label, reason: `参数 ${k} 重复。` }); return null; }
    const v = vals[0] ?? '';
    if (!v.trim()) { invalid.push({ param: k, label, reason: `参数 ${k} 不能为空。` }); return null; }
    return v;
  };
  for (const k of new Set(sp.keys())) {
    if (['map', 'topic', 'size', 'civ', 'opp', 'age'].includes(k)) continue;
    if (!CASTLE_OWN_KEY_SET.has(k)) invalid.push({ param: k, label: k, reason: `拍堡专题不支持参数 ${k}。` });
  }
  let from = def.from;
  const rawFrom = readOne('from', '村民出发点');
  if (rawFrom !== null) {
    if (rawFrom === 'tc' || rawFrom === 'gate') from = rawFrom;
    else invalid.push({ param: 'from', label: '村民出发点', reason: `无效出发点 ${rawFrom}。` });
  }
  let tier = def.tier;
  const rawTier = readOne('tier', '距离分位');
  if (rawTier !== null) {
    if (rawTier === 'min' || rawTier === 'typical' || rawTier === 'max') tier = rawTier;
    else invalid.push({ param: 'tier', label: '距离分位', reason: `无效分位 ${rawTier}。` });
  }
  let builders = def.builders;
  const rawB = readOne('b', '施工村民');
  if (rawB !== null) {
    const n = parseIntInRange(rawB, 1, 200);
    if (n !== null) builders = n;
    else invalid.push({ param: 'b', fieldId: 'cd-builders', label: '施工村民', reason: '施工人数须为 1 至 200 的整数。' });
  }
  let task = def.task;
  const rawTask = readOne('task', '原采集任务');
  if (rawTask !== null) {
    if (rawTask === 'wood' || rawTask === 'farm' || rawTask === 'gold' || rawTask === 'stone' || rawTask === 'none') task = rawTask;
    else invalid.push({ param: 'task', fieldId: 'cd-task', label: '原采集任务', reason: `无效采集任务 ${rawTask}（请使用 wood/farm/gold/stone/none）。` });
  }
  let wk = def.wk;
  const rawWk = readOne('wk', '木金石步距');
  if (rawWk !== null) {
    const n = parseTileStep(rawWk);
    if (n !== null) wk = n;
    else invalid.push({ param: 'wk', fieldId: 'cd-walk', label: '木金石步距', reason: '步距须为 0–10 格且最多 3 位小数。' });
  }
  let fm = def.fm;
  const rawFm = readOne('fm', '农田步距');
  if (rawFm !== null) {
    const n = parseTileStep(rawFm);
    if (n !== null) fm = n;
    else invalid.push({ param: 'fm', fieldId: 'cd-farm', label: '农田步距', reason: '农田步距须为 0–10 格且最多 3 位小数。' });
  }
  let sb = def.sb;
  const rawSb = readOne('sb', '墙外退距');
  if (rawSb !== null) {
    const n = parseNonNeg(rawSb);
    if (n !== null) sb = n;
    else invalid.push({ param: 'sb', fieldId: 'cd-setback', label: '墙外退距', reason: '格数不能小于 0。' });
  }
  let ct: number[] = [];
  const rawCt = readOne('ct', '采集与移速科技');
  if (rawCt !== null) {
    const parsed = parseTechCsv(rawCt);
    if (parsed === null) invalid.push({ param: 'ct', label: '采集与移速科技', reason: `无效科技列表 ${rawCt}。` });
    else {
      const { expanded, invalidIds } = expandCastleDropTechPrereqs(core, trees, civ, age, parsed);
      if (invalidIds.length > 0) {
        invalid.push({ param: 'ct', label: '采集与移速科技', reason: `当前文明或时代不可用科技或其前置：${invalidIds.join('、')}。` });
      }
      ct = expanded;
    }
  }
  let gp: MapEnemyGoldPosition = def.gp;
  const rawGp = readOne('gp', '敌方主金位置');
  if (rawGp !== null) {
    if (rawGp === 'front') gp = 'forward';
    else if (rawGp === 'unknown' || rawGp === 'forward' || rawGp === 'back') gp = rawGp;
    else invalid.push({ param: 'gp', label: '敌方主金位置', reason: `无效主金位置 ${rawGp}。` });
  }
  let rt: number[] = [...def.rt];
  const rawRt = readOne('rt', '射程科技');
  if (rawRt !== null) {
    const parsed = parseTechCsv(rawRt);
    if (parsed === null) invalid.push({ param: 'rt', label: '射程科技', reason: `无效射程科技 ${rawRt}。` });
    else {
      const allowedRt = new Set(availableRangeTechsForCiv(core, trees, civ, age).map((t) => t.id));
      const badRt = parsed.filter((id) => !allowedRt.has(id));
      if (badRt.length > 0) invalid.push({ param: 'rt', label: '射程科技', reason: `当前文明或时代不可用射程科技：${badRt.join('、')}。` });
      else if (parsed.includes(200) && !parsed.includes(199)) {
        invalid.push({ param: 'rt', label: '射程科技', reason: '锥子箭须先研究前置科技箭羽。' });
      }
      rt = parsed.filter((id) => allowedRt.has(id));
    }
  }
  let su = def.su;
  const rawSu = readOne('su', '攻城单位');
  if (rawSu !== null) {
    const id = parseIntInRange(rawSu, 1, 100_000);
    if (id !== null && core.unitById[id]) {
      if (!isSiegeUnitTrainable(core, trees, civ, id, age)) {
        invalid.push({ param: 'su', fieldId: 'cd-siege-unit', label: '攻城单位', reason: `当前文明或时代无法训练 ${core.unitById[id]!.zh}。` });
      } else {
        su = id;
      }
    } else invalid.push({ param: 'su', fieldId: 'cd-siege-unit', label: '攻城单位', reason: `无效攻城单位 ${rawSu}。` });
  }
  let sn = def.sn;
  const rawSn = readOne('sn', '攻城数量');
  if (rawSn !== null) {
    const n = parseIntInRange(rawSn, 1, 40);
    if (n !== null) sn = n;
    else invalid.push({ param: 'sn', fieldId: 'cd-siege-qty', label: '攻城数量', reason: '请输入 1–40 的整数。' });
  }
  return { state: { from, tier, builders, task, wk, fm, sb, ct, gp: gp === 'forward' ? 'forward' : gp, rt, su, sn }, invalidFields: invalid, droppedNotices: [] };
}

export function encodeArenaCastleDropQuery(
  state: ArenaCastleDropState, core: Core, trees: Trees, civ: string, age: StrategyAge,
): Record<string, string | undefined> {
  const defRt = defaultRangeTechsForCiv(core, trees, civ, age).sort((a, b) => a - b).join(',');
  const normRt = [...new Set(state.rt)].sort((a, b) => a - b).join(',');
  const gpParam = state.gp === 'forward' ? undefined : state.gp;
  const effCt = state.ct.length ? expandCastleDropTechPrereqs(core, trees, civ, age, state.ct).expanded : [];
  return {
    from: state.from !== 'tc' ? state.from : undefined,
    tier: state.tier !== 'typical' ? state.tier : undefined,
    b: state.builders !== 8 ? String(state.builders) : undefined,
    task: state.task !== 'wood' ? state.task : undefined,
    wk: state.wk !== 3 ? String(state.wk) : undefined,
    fm: state.fm !== 0 ? String(state.fm) : undefined,
    sb: state.sb !== 0 ? String(state.sb) : undefined,
    ct: effCt.length ? effCt.join(',') : undefined,
    gp: gpParam,
    rt: normRt === '' ? 'none' : normRt !== defRt ? normRt : undefined,
    su: state.su !== 1258 ? String(state.su) : undefined,
    sn: state.sn !== 1 ? String(state.sn) : undefined,
  };
}

function walkableMetric(raw: DistanceMetric): DistanceMetric {
  if (raw.status !== 'known') return raw;
  if (raw.walkableCompanion?.range) {
    return { ...raw, range: raw.walkableCompanion.range, measurementBasis: 'walkable_path_bfs' };
  }
  return raw;
}

export interface ArenaCastleDropLedger {
  readonly forwardDrop: ForwardDropLedgerResult;
  readonly travelTierSeconds: number | null;
  readonly totalTierSeconds: number | null;
  readonly stoneSharePct: number | null;
  readonly rangeCoverage: RangeCoverageResult;
  readonly goldExposure: { readonly forwardCount: number; readonly totalSpawns: number; readonly forwardRatioPct: number; readonly within10Count: number; readonly within10Total: number } | null;
  readonly breachWall: BreachLedgerResult;
  readonly breachGate: BreachLedgerResult;
  readonly workshopTravelUnknown: boolean;
  readonly defenderCaveats: readonly DedupedDefenderCaveat[];
  readonly travelMetricUsed: DistanceMetric | null;
}

export function computeArenaCastleDropLedger(
  state: ArenaCastleDropState, _size: MapMatchSize, civ: string, opp: string, age: StrategyAge,
  model: MapPhysicalModel | null, core: Core, trees: Trees,
): ArenaCastleDropLedger {
  const analysisCtx = createMapAnalysisContext(core, trees);
  const unknownDist: DistanceMetric = {
    status: 'unknown', range: null, unit: 'tiles', reason: '地图物理数据尚未加载。',
    provenance: { kind: 'unknown', version: 'DE Update 188329', sourceRef: 'pending', unit: 'tiles', conditions: '', summary: '地图物理数据缺失。' },
  };
  const travelRaw = model ? (state.from === 'tc' ? model.distances.ownTcToEnemyWallTiles : model.distances.ownGateToEnemyGateTiles) : unknownDist;
  const travelMetric = model ? walkableMetric(travelRaw) : unknownDist;
  const forwardDrop = calculateForwardDropLedger(analysisCtx, {
    civ, age, buildingId: 82, builders: state.builders, travelDistance: travelMetric,
    hasTownCenter: true, techIds: state.ct, originalTask: taskParamToConstructionTask(state.task),
    gatherWalkTiles: state.wk, gatherFarmTiles: state.fm, baselineBuilders: 1,
  });
  const travelTierSeconds = forwardDrop.travelSeconds ? forwardDrop.travelSeconds[state.tier] : null;
  const totalTierSeconds = forwardDrop.totalSeconds ? forwardDrop.totalSeconds[state.tier] : null;
  const insideStoneTotal = model ? model.zones.inside.stone.clusters.reduce((s, c) => s + c.tiles * model.zones.inside.stone.perTileAmount, 0) : 1750;
  const stoneUsed = forwardDrop.effectiveBuildingCost?.Stone ?? 0;
  const stoneSharePct = insideStoneTotal > 0 && stoneUsed > 0 ? (stoneUsed / insideStoneTotal) * 100 : null;

  // 压金覆盖仅传 mainGoldToWallTiles（未含墙厚），仅加一次墙厚 1 + 外退 sb。
  const targetGoldMetric: DistanceMetric = state.gp === 'forward' && model
    ? model.distances.mainGoldToWallTiles
    : {
        status: 'unknown', range: null, unit: 'tiles',
        reason: state.gp === 'back' ? '后置主金缺少可用的对敌墙距离，无法判定覆盖。切回前置主金可查看参考。' : '主金位置未知，暂无法判定覆盖。',
        provenance: { kind: 'unknown', version: 'DE Update 188329', sourceRef: 'gold_pos', unit: 'tiles', conditions: '', summary: '主金方位未前置。' },
      };
  const rangeCoverage = evaluateRangeCoverage(analysisCtx, {
    buildingId: 82, civ, age, techIds: state.rt, targetDistanceInsideWall: targetGoldMetric,
    wallThicknessTiles: 1, wallExternalSetbackTiles: state.sb,
  });

  const goldExposure = model?.goldExposureStats && model.enclosureProfile
    ? {
        forwardCount: model.goldExposureStats.sectorCounts.forward,
        totalSpawns: model.goldExposureStats.totalSpawns,
        forwardRatioPct: (model.goldExposureStats.sectorRatios.forward ?? 0) * 100,
        within10Count: model.enclosureProfile.frontGoldWithin10Ratio.count,
        within10Total: model.enclosureProfile.frontGoldWithin10Ratio.total,
      }
    : null;

  const workshopDist = model ? model.distances.forwardWorkshopToEnemyWallTiles : unknownDist;
  const workshopTravelUnknown = workshopDist.status === 'unknown';
  const breachWall = calculateBreachLedger(analysisCtx, {
    attackerCiv: civ, attackerAge: age, defenderCiv: opp, defenderAge: age,
    targetBuildingId: 117, unitId: state.su, count: state.sn, travelDistance: workshopDist, attackerTechIds: state.ct,
  });
  const breachGate = calculateBreachLedger(analysisCtx, {
    attackerCiv: civ, attackerAge: age, defenderCiv: opp, defenderAge: age,
    targetBuildingId: 487, unitId: state.su, count: state.sn, travelDistance: workshopDist, attackerTechIds: state.ct,
  });
  return {
    forwardDrop, travelTierSeconds, totalTierSeconds, stoneSharePct, rangeCoverage, goldExposure,
    breachWall, breachGate, workshopTravelUnknown,
    defenderCaveats: dedupeDefenderCaveats([breachWall, breachGate], core.buildingById),
    travelMetricUsed: model ? travelMetric : null,
  };
}

export function availableSiegeUnitsForCiv(core: Core, trees: Trees, civ: string, age: StrategyAge): readonly { id: number; zh: string; supported: boolean }[] {
  return CASTLE_SIEGE_UNIT_OPTIONS.flatMap((id) => {
    const u = core.unitById[id];
    if (!u || !u.civs.includes(civ) || !hasLitTreeNode(trees, civ, 'u', id)) return [];
    if (availableUnitAge(civ, id, u.age, treeNodeEarliestAge(trees, civ, 'u', id)) > age) return [];
    return [{ id, zh: u.zh, supported: id !== 440 && id !== 280 && id !== 1904 }];
  });
}

export function availableRangeTechsForCiv(core: Core, trees: Trees, civ: string, age: StrategyAge): readonly { id: number; zh: string }[] {
  return [199, 200].flatMap((id) => {
    const t = core.techById[id];
    if (!t || !t.civs.includes(civ) || !hasLitTreeNode(trees, civ, 't', id) || militaryTechAge(civ, id, t.age) > age) return [];
    return [{ id, zh: t.zh }];
  });
}
