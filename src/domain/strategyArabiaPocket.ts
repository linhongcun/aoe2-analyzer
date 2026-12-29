/**
 * 阿拉伯中路斥候与骑兵支援纯领域计算引擎（issue 2674）。
 * 严禁修改 production.ts / realCost.ts，严禁导入 React、features、sim2d 或 mapModels JSON。
 */
import type { Core } from '../data';
import { ECO } from '../data/eco';
import { discountedCost } from './costDiscount';
import { evaluateFarmFoodForKnown } from './foodAmountFacts';
import { readKhitanPastureSpec } from './khitanPasture';
import type { MapMatchSize, MapPhysicalModel, TileRange } from './mapModelTypes';
import { calculateTravelTime, createMapAnalysisContext } from './mapTravelCore';
import { calculateProduction, freeProductionTechs, type ProductionConfig, type ProductionResult } from './production';
import { productionBuildings, productionTechs } from './productionCatalog';
import { gatherModel } from './realCost';
import { quoteSimTechPrice } from './simResearchCost';
import { makeSimContext, simulate } from './simulator';
import {
  buildStrategyMapsLink,
  buildStrategyProductionMultiLink,
  buildStrategySandboxHref,
  type StrategyLinkResult,
} from './strategyDeepLinks';
import {
  findSpatialRouteMetric,
  readKnownWalkableMetric,
  techUsableInAge,
  toWalkableOnlyDistance,
  unitUsableInAge,
} from './strategyMatrixHelpers';
import { buildStrategyHref, type StrategyAge } from './strategyRoute';
import type { Cost, Trees } from './types';
import { unitCost } from './unitCost';
import {
  autoFreePocketMilitaryTechs,
  effectivePocketMilitaryTechs,
  getPocketBuildingId,
  getPocketUnitOptions,
  isBarracksPocketCiv,
  normalizePocketAge,
  POCKET_BARRACKS_ID,
  POCKET_BATTLE_ELEPHANT_ID,
  POCKET_CAVALIER_ID,
  POCKET_CHAMPI_RUNNER_ID,
  POCKET_CHAMPI_SCOUT_ID,
  POCKET_CHAMPI_WARRIOR_ID,
  POCKET_EAGLE_WARRIOR_ID,
  POCKET_FARM_ID,
  POCKET_LIGHT_CAV_ID,
  POCKET_SCOUT_ID,
  POCKET_SHRIVAMSHA_ID,
  POCKET_SOUTH_AMERICAN_CIVS,
  POCKET_TC_ID,
  POCKET_TECH_BLOODLINES,
  POCKET_TECH_CHAIN_BARDING,
  POCKET_TECH_HUSBANDRY,
  POCKET_TECH_SQUIRES,
  POCKET_VILLAGER_ID,
  type ArabiaPocketState,
  type PocketAge,
  type PocketPercentile,
} from './strategyArabiaPocketCodec';
import type {
  ArabiaPocketComputation,
  PocketFixedDivisionRow,
  PocketMapMetrics,
  PocketOneTimeItem,
  PocketReseedInfo,
  PocketRouteEval,
  PocketUnitAlert,
} from './strategyArabiaPocketTypes';

export * from './strategyArabiaPocketCodec';
export * from './strategyArabiaPocketTypes';

export const POCKET_WALK_SPEED = 0.96;

const UPGRADE_TECH_BY_UNIT: Readonly<Record<number, number>> = {
  [POCKET_CHAMPI_RUNNER_ID]: 1402,
  [POCKET_CHAMPI_WARRIOR_ID]: 1351,
  [POCKET_EAGLE_WARRIOR_ID]: 384,
  [POCKET_CAVALIER_ID]: 209,
  [POCKET_LIGHT_CAV_ID]: 254,
};

const pickTier = (r: TileRange, pt: PocketPercentile): number =>
  pt === 'p10' ? r.min : pt === 'p90' ? r.max : r.typical;

const round3 = (v: number): number => Math.round(v * 1000) / 1000;

function addCostInto(target: Cost, src: Cost | null | undefined): void {
  if (!src) return;
  for (const k of ['Food', 'Wood', 'Gold', 'Stone'] as const) {
    const v = src[k] ?? 0;
    if (v > 0) target[k] = round3((target[k] ?? 0) + v);
  }
}

export function quoteUnitUpgradeCost(
  core: Core,
  civ: string,
  unitId: number,
): { readonly techId: number | null; readonly cost: Cost; readonly timeSec: number; readonly discounted: boolean } | null {
  const up = core.unitById[unitId]?.up;
  if (!up) return null;
  const [baseCost, timeSec] = up;
  const techId = UPGRADE_TECH_BY_UNIT[unitId] ?? null;
  const out: Cost = {};
  for (const k of ['Food', 'Wood', 'Gold', 'Stone'] as const) {
    const v = baseCost[k];
    if (typeof v === 'number' && v > 0) out[k] = v;
  }
  let discounted = false;
  if (techId !== null) {
    const rows = ECO.civEco[civ] ?? [];
    for (const row of rows) {
      for (const eff of row.effects ?? []) {
        if (eff.kind !== 'techCost' || eff.tech !== techId) continue;
        const rawRes: unknown = eff.res;
        const targets: readonly ('Food' | 'Wood' | 'Gold' | 'Stone')[] =
          rawRes === -1
            ? ['Food', 'Wood', 'Gold', 'Stone']
            : rawRes === 'Food' || rawRes === 'Wood' || rawRes === 'Gold' || rawRes === 'Stone'
              ? [rawRes]
              : [];
        for (const res of targets) {
          const cur = out[res];
          if (cur === undefined) continue;
          if (eff.op === 'mul' && typeof eff.v === 'number') {
            out[res] = round3(cur * eff.v);
            discounted = true;
          } else if (eff.op === 'set' && typeof eff.v === 'number') {
            out[res] = eff.v;
            discounted = true;
          } else if (eff.op === 'add' && typeof eff.v === 'number') {
            out[res] = Math.max(0, round3(cur + eff.v));
            discounted = true;
          }
        }
      }
    }
  }
  return { techId, cost: out, timeSec, discounted };
}

function evalRoute(
  core: Core,
  trees: Trees,
  civ: string,
  pAge: PocketAge,
  unitId: number,
  spd: number,
  model: MapPhysicalModel | null,
  routeId: string,
  roleTitle: string,
  endpoints: string,
  pt: PocketPercentile,
): PocketRouteEval {
  const raw = findSpatialRouteMetric(model, routeId);
  const walkable = readKnownWalkableMetric(raw);
  const range = walkable?.range ?? null;
  const tiles = range ? pickTier(range, pt) : null;
  const walkOnly = toWalkableOnlyDistance(raw);
  let travelSec: number | null = null;
  if (walkOnly && spd > 0) {
    const tr = calculateTravelTime(createMapAnalysisContext(core, trees), {
      mode: 'one_way',
      outbound: {
        unitId,
        civ,
        age: pAge,
        techIds: [],
        distance: walkOnly,
        effectiveSpeedOverride: spd,
      },
    });
    if (tr.gameSeconds) {
      travelSec = pt === 'p10' ? tr.gameSeconds.min : pt === 'p90' ? tr.gameSeconds.max : tr.gameSeconds.typical;
    }
  }
  const walkSec = tiles !== null ? tiles / POCKET_WALK_SPEED : null;
  const savedSec = walkSec !== null && travelSec !== null ? walkSec - travelSec : null;
  return { routeId, roleTitle, endpoints, range, tiles, travelSec, walkSec, savedSec };
}

function fmtSimpleRes(cost: Cost): string {
  const parts: string[] = [];
  if ((cost.Food ?? 0) > 0) parts.push(`${cost.Food} 食`);
  if ((cost.Wood ?? 0) > 0) parts.push(`${cost.Wood} 木`);
  if ((cost.Gold ?? 0) > 0) parts.push(`${cost.Gold} 金`);
  if ((cost.Stone ?? 0) > 0) parts.push(`${cost.Stone} 石`);
  return parts.join('、') || '免费';
}

function computePocketAlerts(
  core: Core,
  trees: Trees,
  civ: string,
  pAge: PocketAge,
  size: MapMatchSize,
  unitId: number,
  primary: PocketRouteEval,
  pt: PocketPercentile,
  model: MapPhysicalModel | null,
): PocketUnitAlert[] {
  const alerts: PocketUnitAlert[] = [];
  const simCtx = makeSimContext(core.techs, trees);
  if (isBarracksPocketCiv(civ)) {
    const scoutBase = core.unitById[POCKET_SCOUT_ID]!;
    const scoutSpd = simulate(simCtx, scoutBase, 'Chinese', 2, new Set(), new Set()).spd;
    const isSolo = size === '1v1';
    if (primary.tiles !== null && primary.travelSec !== null) {
      const scoutSec = primary.tiles / scoutSpd;
      const diff = primary.travelSec - scoutSec;
      const pct = scoutSec > 0 ? (diff / scoutSec) * 100 : 0;
      const routeWord = isSolo ? '直攻' : '驰援';
      const tail = isSolo ? '' : '团战可优先走边路，或升城后突击。';
      if (diff > 0.05) {
        alerts.push({
          tone: 'danger',
          text: `无马厩，改由兵营训练。这条${routeWord}路线比普通斥候慢 ${diff.toFixed(2)} 秒（+${pct.toFixed(1)}%）。${tail}`,
        });
      }
    } else {
      alerts.push({ tone: 'danger', text: `无马厩，改由兵营训练。${isSolo ? '' : '团战可优先走边路，或升城后突击。'}` });
    }
    if (pAge === 2 && POCKET_SOUTH_AMERICAN_CIVS.has(civ)) {
      const upQ = quoteUnitUpgradeCost(core, civ, POCKET_CHAMPI_RUNNER_ID);
      const costText = upQ ? fmtSimpleRes(upQ.cost) : '90 食、60 金';
      const secText = upQ ? upQ.timeSec : 40;
      const unupUnit = core.unitById[POCKET_CHAMPI_SCOUT_ID]!;
      const unupSim = simulate(simCtx, unupUnit, civ, 1, new Set(), new Set());
      const unupSec = primary.tiles !== null ? primary.tiles / unupSim.spd : null;
      const unupSlow = unupSec !== null && primary.tiles !== null ? unupSec - primary.tiles / scoutSpd : null;
      const tail = unupSec !== null && unupSlow !== null
        ? `同路需 ${unupSec.toFixed(2)} 秒，比普通斥候慢 ${unupSlow.toFixed(2)} 秒。`
        : '缺少可通行距离。';
      alerts.push({
        tone: 'danger',
        text: `蔷琵步兵须在兵营手动升级，花 ${costText}，用时 ${secText} 秒。未升级仍是蔷琵斥候，训练 ${unupUnit.tt} 秒，移速 ${unupSim.spd.toFixed(2)} 格/秒，${tail}`,
      });
    }
    if (pAge === 3 && civ === 'Mapuche' && !techUsableInAge(core, trees, civ, POCKET_TECH_SQUIRES, 3)) {
      alerts.push({ tone: 'warn', text: '缺护卫，升到城堡后仍没有护卫加速。' });
    }
    return alerts;
  }

  if (civ === 'Cumans') {
    alerts.push({ tone: 'info', text: '移速加成已计入，无需研究畜牧。城堡 +10.25%。' });
  } else if (civ === 'Franks') {
    alerts.push({
      tone: 'info',
      text: pAge === 2 ? '缺血统，骑兵生命值自动增加 20%。马轭免费生效。' : '缺血统，骑兵生命值自动增加 20%。马轭和重犁免费生效。',
    });
  } else if (civ === 'Khitans') {
    alerts.push({
      tone: 'info',
      text: pAge === 2 ? '斥候训练提速 15%，不加速城堡草原枪兵。' : '草原枪兵不享受斥候的训练提速。',
    });
  } else if (civ === 'Shu' && pAge === 3) {
    alerts.push({ tone: 'warn', text: '缺血统和铸铁，近战输出受限。' });
  } else if (civ === 'Gurjaras' && pAge === 3) {
    alerts.push({
      tone: 'info',
      text: unitId === POCKET_SHRIVAMSHA_ID
        ? '护盾可挡 5 枚投射物，20 秒回满。反骑可切换骆驼兵。'
        : '骆驼兵擅长反骑，无躲箭护盾；可切回施里瓦姆沙骑手查看机动与护盾。',
    });
  } else if (civ === 'Hindustanis' && pAge === 3) {
    alerts.push({ tone: 'warn', text: '骆驼兵擅长反骑，远甲较低，注意弩手。' });
  } else if ((civ === 'Bengalis' || civ === 'Dravidians') && pAge === 3) {
    alerts.push({
      tone: 'info',
      text: unitId === POCKET_BATTLE_ELEPHANT_ID
        ? '象兵支援较慢，可切换轻型骑兵查看用时。'
        : '当前为轻型骑兵机动对照；可切回象兵查看重甲推进面板。',
    });
  } else if (pAge === 3 && unitId === 38) {
    const missBl = !techUsableInAge(core, trees, civ, POCKET_TECH_BLOODLINES, 3);
    const missChain = !techUsableInAge(core, trees, civ, POCKET_TECH_CHAIN_BARDING, 3);
    const missHusb = !techUsableInAge(core, trees, civ, POCKET_TECH_HUSBANDRY, 3);
    if (civ === 'Malay' && missBl && missChain) {
      alerts.push({ tone: 'warn', text: '缺血统和骑兵锁甲，生命和护甲较低。' });
    } else if (civ === 'Vikings' && missBl && missHusb) {
      alerts.push({ tone: 'warn', text: '缺血统和畜牧，生命和移速较低。' });
    } else if (civ === 'Teutons' && missHusb) {
      alerts.push({ tone: 'warn', text: '缺畜牧，支援慢于有畜牧的骑士。' });
    } else if (missBl && civ !== 'Burgundians') {
      alerts.push({ tone: 'warn', text: '缺血统，骑士生命值较低。' });
    }
  }
  void pt;
  void model;
  return alerts;
}

export function resolvePocketEcoTechs(
  core: Core,
  trees: Trees,
  civ: string,
  pAge: PocketAge,
): { readonly ecoTechs: number[]; readonly freeEcoTechs: number[] } {
  const prodCtx = { core, trees };
  const availProd = new Set(productionTechs(prodCtx, { civ, age: pAge }).map((t) => t.id));
  const targetPool = pAge === 2 ? [202] : [202, 203, 55, 14, 13];
  const filtered = targetPool.filter(
    (id) => availProd.has(id) && techUsableInAge(core, trees, civ, id, pAge) && !(civ === 'Khitans' && (id === 14 || id === 13)),
  );
  const freeEco = [...freeProductionTechs(prodCtx, { civ, age: pAge })].filter((id) =>
    availProd.has(id) && techUsableInAge(core, trees, civ, id, pAge) && !(civ === 'Khitans' && (id === 14 || id === 13)),
  );
  const merged = [...new Set([...filtered, ...freeEco])].sort((a, b) => a - b);
  return { ecoTechs: merged, freeEcoTechs: [...new Set(freeEco)].sort((a, b) => a - b) };
}

function buildFixedDivisionRows(core: Core, trees: Trees): PocketFixedDivisionRow[] {
  const prodCtx = { core, trees };
  const spendOf = (p: ProductionResult, key: 'Food' | 'Wood' | 'Gold') => p.resources.find((r) => r.key === key)?.spend ?? 0;
  const defs: readonly { readonly key: string; readonly label: string; readonly rows: ProductionConfig['rows'] }[] = [
    { key: 'scout', label: '1 厩斥候', rows: [{ unit: 448, building: 101, count: '1' }, { unit: 83, building: 109, count: '1' }] },
    { key: 'archer', label: '2 靶场步弓', rows: [{ unit: 4, building: 87, count: '2' }, { unit: 83, building: 109, count: '1' }] },
    { key: 'maa-skirm', label: '武士与掷矛', rows: [{ unit: 75, building: 12, count: '1' }, { unit: 7, building: 87, count: '1' }, { unit: 83, building: 109, count: '1' }] },
    { key: 'spear-skirm', label: '长矛与掷矛', rows: [{ unit: 93, building: 12, count: '1' }, { unit: 7, building: 87, count: '1' }, { unit: 83, building: 109, count: '1' }] },
  ];
  return defs.map((d) => {
    const res = calculateProduction(prodCtx, { civ: 'Chinese', age: 2, walk: 3, farm: 1, techs: [202], rows: d.rows });
    const f = spendOf(res, 'Food');
    return {
      key: d.key,
      label: d.label,
      totalVillagers: res.total,
      foodSpend: f,
      woodSpend: spendOf(res, 'Wood'),
      goldSpend: spendOf(res, 'Gold'),
      reseedBase175: (f * 60) / 175,
      reseedYoke250: (f * 60) / 250,
    };
  });
}

export function computeArabiaPocket(
  state: ArabiaPocketState,
  civ: string,
  age: StrategyAge,
  size: MapMatchSize,
  model: MapPhysicalModel | null,
  core: Core,
  trees: Trees,
): ArabiaPocketComputation {
  const pAge = normalizePocketAge(age);
  const unitOptions = getPocketUnitOptions(core, trees, civ, pAge);
  const unitId = unitOptions.includes(state.unitId) ? state.unitId : unitOptions[0]!;
  const buildingId = getPocketBuildingId(civ);
  const buildingZh = core.buildingById[buildingId]?.zh ?? (buildingId === POCKET_BARRACKS_ID ? '兵营' : '马厩');
  const unit = core.unitById[unitId]!;

  const autoFreeTechs = autoFreePocketMilitaryTechs(core, trees, civ, pAge);
  const effectiveTechs = effectivePocketMilitaryTechs(core, trees, civ, pAge, state.paidTechs);
  const simCtx = makeSimContext(core.techs, trees);
  const sim = simulate(simCtx, unit, civ, pAge, new Set(effectiveTechs), new Set());

  const { ecoTechs, freeEcoTechs } = resolvePocketEcoTechs(core, trees, civ, pAge);
  const prodCtx = { core, trees };
  const milCfg: ProductionConfig = {
    civ,
    age: pAge,
    walk: 3,
    farm: 1,
    techs: ecoTechs,
    rows: [{ unit: unitId, building: buildingId, count: String(state.buildings) }],
  };
  const tcCfg: ProductionConfig = {
    ...milCfg,
    rows: [...milCfg.rows, { unit: POCKET_VILLAGER_ID, building: POCKET_TC_ID, count: '1' }],
  };
  const prodMilitaryOnly = calculateProduction(prodCtx, milCfg);
  const prodWithTc = calculateProduction(prodCtx, tcCfg);
  const milLine = prodMilitaryOnly.lines.find((l) => l.unit.id === unitId);
  const trainTimeSec = milLine?.seconds ?? unit.tt;
  const cost = milLine?.cost ?? unitCost(unit, civ, pAge, []).cost;

  const isTeamPocket = size === '3v3' || size === '4v4';
  const primaryRoute = isTeamPocket
    ? evalRoute(core, trees, civ, pAge, unitId, sim.spd, model, 'pocket_to_ally_same_flank_tc', '驰援同侧己边', '中路到同侧己边', state.pt)
    : size === '2v2'
      ? evalRoute(core, trees, civ, pAge, unitId, sim.spd, model, 'flank_to_ally_flank_tc', '协防队友', '本方边家到己方另一边', state.pt)
      : evalRoute(core, trees, civ, pAge, unitId, sim.spd, model, 'solo_to_enemy_tc', '单人直攻', '己方到敌方', state.pt);
  const secondaryRoute = isTeamPocket
    ? evalRoute(core, trees, civ, pAge, unitId, sim.spd, model, 'pocket_to_same_enemy_flank_tc', '合击同侧敌边', '中路到同侧敌边', state.pt)
    : size === '2v2'
      ? evalRoute(core, trees, civ, pAge, unitId, sim.spd, model, 'flank_to_direct_enemy_tc', '直攻敌边', '本方边家到直面敌边', state.pt)
      : null;

  const enemyPocketWalk = isTeamPocket
    ? readKnownWalkableMetric(findSpatialRouteMetric(model, 'pocket_to_direct_enemy_pocket_tc'))?.range ?? null
    : null;
  const openArc = model?.opennessProfile?.maxContiguousOpenArcDeg;
  const blocked = model?.opennessProfile?.blockedSectorRatio;
  const hunt = model?.opennessProfile?.huntBranchSplit;
  const soloRange = size === '1v1' ? primaryRoute.range : null;
  const plainScoutSpd = simulate(simCtx, core.unitById[POCKET_SCOUT_ID]!, 'Chinese', 2, new Set(), new Set()).spd;
  const card3ScoutSavedSec = soloRange ? soloRange.typical / POCKET_WALK_SPEED - soloRange.typical / plainScoutSpd : null;

  const mapMetrics: PocketMapMetrics = {
    openArcP50: openArc?.p50 ?? null,
    openArcP10: openArc?.p10 ?? null,
    openArcP90: openArc?.p90 ?? null,
    blockedRatioP50: blocked?.p50 ?? null,
    midfieldElevP50: model?.elevationProfile?.midfieldMaxElevationRange?.p50 ?? null,
    deerRatio: hunt?.deerRatio?.ratio ?? null,
    chickenRatio: hunt?.chickenRatio?.ratio ?? null,
    card2Label: isTeamPocket ? '中路至同侧己边' : size === '2v2' ? '边家至己方另一边' : '己方至敌方',
    card2Range: primaryRoute.range,
    card3Label: isTeamPocket ? '中路至同侧敌边' : size === '2v2' ? '边家至直面敌边' : '斥候比步速省时',
    card3Range: secondaryRoute?.range ?? null,
    card3ScoutSavedSec,
    primaryRoute,
    secondaryRoute,
    enemyPocketTiles: enemyPocketWalk ? pickTier(enemyPocketWalk, state.pt) : null,
    enemyPocketP50: enemyPocketWalk ? enemyPocketWalk.typical : null,
  };

  const alerts = computePocketAlerts(core, trees, civ, pAge, size, unitId, primaryRoute, state.pt, model);
  const totalFoodSpend = prodWithTc.resources.find((r) => r.key === 'Food')?.spend ?? 0;
  const woodRatePerMin = gatherModel(pAge, civ, { techIds: new Set(ecoTechs) }).rate.wood * 60;

  let reseed: PocketReseedInfo;
  if (civ === 'Khitans') {
    const spec = readKhitanPastureSpec(ECO);
    const cap = spec ? spec.ageFood[pAge - 1] ?? null : null;
    if (!spec || cap === null || cap <= 0) {
      reseed = { status: 'unknown', isPasture: true, woodCost: null, foodPerPatch: null, woodPerFood: null, woodPerMin: null, lumberjacks: null, woodRatePerMin, pendingReason: '缺少牧场数据。' };
    } else {
      const k = spec.woodCost / cap;
      const wMin = totalFoodSpend * k;
      reseed = {
        status: 'khitan',
        isPasture: true,
        woodCost: spec.woodCost,
        foodPerPatch: cap,
        woodPerFood: k,
        woodPerMin: wMin,
        lumberjacks: woodRatePerMin > 0 ? wMin / woodRatePerMin : null,
        woodRatePerMin,
        pendingReason: null,
      };
    }
  } else {
    const farmTechSet = new Set(ecoTechs.filter((id) => id === 14 || id === 13 || id === 12));
    const farm = core.buildingById[POCKET_FARM_ID];
    const farmWood = farm ? (discountedCost(farm, civ, pAge).cost.Wood ?? farm.cost.Wood ?? 60) : 60;
    const ff = evaluateFarmFoodForKnown(prodCtx, civ, farmTechSet);
    if (ff.status === 'pending') {
      reseed = { status: 'pending', isPasture: false, woodCost: farmWood, foodPerPatch: null, woodPerFood: null, woodPerMin: null, lumberjacks: null, woodRatePerMin, pendingReason: ff.pendingReason ?? '农田实收待核' };
    } else if (ff.value === null || ff.value <= 0) {
      reseed = { status: 'unknown', isPasture: false, woodCost: farmWood, foodPerPatch: null, woodPerFood: null, woodPerMin: null, lumberjacks: null, woodRatePerMin, pendingReason: ff.pendingReason ?? '缺少农田数据' };
    } else {
      const k = farmWood / ff.value;
      const wMin = totalFoodSpend * k;
      reseed = {
        status: 'ok',
        isPasture: false,
        woodCost: farmWood,
        foodPerPatch: ff.value,
        woodPerFood: k,
        woodPerMin: wMin,
        lumberjacks: woodRatePerMin > 0 ? wMin / woodRatePerMin : null,
        woodRatePerMin,
        pendingReason: null,
      };
    }
  }

  const autoFreeSet = new Set(autoFreeTechs);
  const oneTimeItems: PocketOneTimeItem[] = [];
  const oneTimeTotal: Cost = {};
  const upQ = quoteUnitUpgradeCost(core, civ, unitId);
  if (upQ) {
    const depNote = unitId === POCKET_CHAMPI_WARRIOR_ID
      ? '依赖前置蔷琵步兵升级'
      : unitId === POCKET_CHAMPI_RUNNER_ID
        ? '封建须手动研究，未升为蔷琵斥候'
        : upQ.discounted ? '文明折扣已计' : undefined;
    oneTimeItems.push({
      key: `upg-${unitId}`,
      zh: `升级：${unit.zh}`,
      cost: upQ.cost,
      timeSec: upQ.timeSec,
      kind: 'upgrade',
      note: depNote,
    });
    addCostInto(oneTimeTotal, upQ.cost);
  }
  for (const tid of state.paidTechs) {
    if (autoFreeSet.has(tid)) continue;
    const t = core.techById[tid];
    if (!t || !techUsableInAge(core, trees, civ, tid, pAge)) continue;
    const q = quoteSimTechPrice(t, civ, pAge);
    if (q.free) continue;
    oneTimeItems.push({
      key: `tech-${tid}`,
      zh: t.zh,
      cost: q.cost,
      timeSec: null,
      kind: 'tech',
      note: q.discounted ? '折扣已计' : q.reason || undefined,
    });
    addCostInto(oneTimeTotal, q.cost);
  }
  const polesNote = civ === 'Poles' && pAge === 3 ? '另可研究贵族特权 · 500 食 300 金 · 45 秒，当前未计折扣。' : null;

  // 三参地图链（不传 explicitRoute，只带 map 和 size）
  const mapsLink: StrategyLinkResult = {
    ...buildStrategyMapsLink('arabia', size, 'pocket-cavalry'),
    note: `查看 ${size} 的地形与路线。`,
  };
  const flankLink: StrategyLinkResult = {
    href: buildStrategyHref({ map: 'arabia', topic: 'flank-archer', size, civ, age: pAge }),
    note: '保留规模、己方文明和时代。',
  };

  // 双行生产防线：主力行与村民行必须同时合法才允许出链
  const milUsable = unitUsableInAge(core, trees, civ, unitId, pAge)
    && productionBuildings(prodCtx, milCfg, unit).includes(buildingId);
  const vil = core.unitById[POCKET_VILLAGER_ID];
  const vilUsable = Boolean(vil && unitUsableInAge(core, trees, civ, POCKET_VILLAGER_ID, pAge)
    && productionBuildings(prodCtx, tcCfg, vil).includes(POCKET_TC_ID));
  const prodDisabledReason = '无法完整带入主力和村民，请检查文明与时代。';
  const prodLink: StrategyLinkResult = milUsable && vilUsable
    ? buildStrategyProductionMultiLink(
      core,
      trees,
      civ,
      pAge,
      [
        { unit: unitId, building: buildingId, count: state.buildings },
        { unit: POCKET_VILLAGER_ID, building: POCKET_TC_ID, count: 1 },
      ],
      ecoTechs,
      {
        note: `带入 ${state.buildings} 座${buildingZh}与 1 座城镇中心不断造村民，不含补种木耗。`,
        disabledReason: prodDisabledReason,
      },
    )
    : { href: null, disabledReason: prodDisabledReason };

  const sandboxLink = buildStrategySandboxHref({
    mapId: 'arabia',
    civ,
    size,
    noteOverride: '仅按阿拉伯 1v1 标准开局推演，不代表团战中路支援节奏。',
  });

  return {
    age: pAge,
    civ,
    size,
    effectiveTechs,
    autoFreeTechs,
    panel: {
      unitId,
      zh: unit.zh,
      buildingId,
      buildingZh,
      hp: sim.hp,
      atk: sim.atk,
      ma: sim.ma,
      pa: sim.pa,
      rof: sim.rof,
      spd: sim.spd,
      trainTimeSec,
      cost,
      unitOptions,
      alerts,
    },
    mapMetrics,
    ledger: {
      ecoTechs,
      freeEcoTechs,
      prodMilitaryOnly,
      prodWithTc,
      reseed,
      oneTimeItems,
      oneTimeTotal,
      polesNote,
      fixedDivisionRows: buildFixedDivisionRows(core, trees),
    },
    links: {
      maps: mapsLink,
      flank: flankLink,
      production: prodLink,
      sandbox: sandboxLink,
    },
  };
}
