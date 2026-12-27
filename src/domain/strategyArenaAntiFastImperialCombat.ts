/**
 * 竞技场第 4 专题「反直帝」攻城双口径、爆破兵瞬爆、TC 箭雨与出站工具配置（issue 2662）。
 * 严禁导入 garrison/calculate、garrison_general.json 或 sim2d 执行引擎。
 */
import type { Core } from '../data';
import { militaryTechAge } from './availabilityAge';
import { BUILDING_EFFECTS, simulateBuilding } from './buildingSim';
import type { ConstructionConfig } from './construction';
import { mainAttackType } from './duelFighter';
import { calculateProduction } from './production';
import { computeRamGarrisonEffect } from './ramGarrison';
import { calculateSiege, siegeAttackerTechs, type SiegeConfig, type SiegeTargetAge } from './siege';
import { applyEffects, makeSimContext, simTechs, simulate, type SimContext } from './simulator';
import {
  ANTI_FI_REF_TIMELINES,
  type AntiFiBreachTool,
  type AntiFiRef,
  type AntiFiState,
} from './strategyArenaAntiFastImperialCodec';
import { techUsableInAge } from './strategyMatrixHelpers';
import type { Cost, Trees } from './types';
import { unitCost } from './unitCost';

/** DE 188329 确定性常量：城堡城镇中心驻 10 民三档恒满射 10 箭（单测直调 explainGeneralGarrison 锁定）。 */
export const CASTLE_TC_10VIL_ARROWS = 10;

/** DE 188329 实闭石城门 64 护甲（效果 292：封建 1650 HP / 城堡 2750 HP）。 */
export const GATE_64_ARMS: Readonly<Record<number, number>> = {
  3: 6, 4: 6, 11: 20, 13: 0, 21: 0, 22: 0, 31: 6,
};

/** DE 188329 城堡实变体城镇中心 141 护甲（效果 102：2400 HP，近甲 5 / 远甲 7）。 */
export const TC_141_ARMS: Readonly<Record<number, number>> = {
  3: 7, 4: 5, 11: 0, 21: 0, 31: 5,
};

/** 爆破兵 440 基础攻击类（DE 188329；女真提前攻城技师 377 效果 375 乘 1.40 至 700/1260/140）。 */
const PETARD_BASE_ATKS: Readonly<Record<number, number>> = { 4: 25, 11: 500, 22: 900, 26: 100 };
const WALL_117_ARMS: Readonly<Record<number, number>> = { 3: 10, 4: 8, 11: 16, 13: 0, 21: 0, 22: 0 };

export interface AntiFiDeltaInfo {
  readonly key: 'feudal' | 'castle' | 'imp';
  readonly label: string;
  readonly refSec: number;
  readonly deltaSec: number;
  readonly status: 'early' | 'tie' | 'late';
  readonly text: string;
}

export interface AntiFiVariantResult {
  readonly damage: number;
  readonly hits: number;
  readonly volleys: number;
  readonly gameSeconds: number;
}

export interface AntiFiSiegeRow {
  readonly targetId: 117 | 487 | 49 | 109;
  readonly label: string;
  readonly hp: number;
  readonly catalogSec: number | null;
  readonly catalogVolleys: number | null;
  readonly variantLabel: string | null;
  readonly variant: AntiFiVariantResult | null;
}

export interface AntiFiTcRainTier {
  readonly tier: 5 | 6 | 7;
  readonly label: string;
  readonly tcAtk: number;
  readonly tcRof: number;
  readonly arrows: number;
  readonly dmgPerArrow: number;
  readonly dps: number;
  readonly surviveSec: number;
}

export interface AntiFiHunsCompare {
  readonly wallSpeedup: number;
  readonly gate64Speedup: number;
  readonly workshopSpeedup: number;
  readonly tc141Speedup: number;
  readonly tarkanCostTotal: number;
  readonly knightCostTotal: number;
  readonly tarkanWallSec: number;
  readonly knightWallSec: number;
  readonly tarkanGate64Sec: number;
  readonly knightGate64Sec: number;
  readonly tarkanWorkshopSec: number;
  readonly knightWorkshopSec: number;
  readonly tarkanTc141Sec: number;
  readonly knightTc141Sec: number;
  readonly maraudersSec: number | null;
  readonly eliteMaraudersSec: number | null;
}

export interface AntiFiRaidLedger {
  readonly unitId: number;
  readonly unitZh: string;
  readonly count: number;
  readonly unitHp: number;
  readonly unitMa: number;
  readonly unitPa: number;
  readonly unitSpeed: number;
  readonly totalCost: Cost;
  readonly appliedTechIds: readonly number[];
  readonly appliedTechNames: readonly string[];
  readonly rows: readonly AntiFiSiegeRow[];
  readonly tcRain: readonly AntiFiTcRainTier[];
  readonly hunsCompare: AntiFiHunsCompare | null;
  readonly marchSec: number | null;
  readonly arrivalSec: number | null;
  readonly deltas: readonly AntiFiDeltaInfo[];
}

export interface AntiFiPetardTargetRow {
  readonly key: 'feudalWall' | 'castleWall' | 'gate64' | 'gate64Masonry' | 'gate64Byz';
  readonly label: string;
  readonly hp: number;
  readonly dmgPerPetard: number;
  readonly needed: number;
  readonly neededFood: number;
  readonly neededGold: number;
  readonly enough: boolean;
}

export interface AntiFiBreachLedger {
  readonly tool: AntiFiBreachTool;
  readonly effectiveAge: 2 | 3;
  readonly unitId: number;
  readonly unitZh: string;
  readonly count: number;
  readonly gar: number;
  readonly totalCost: Cost;
  readonly unitSpeed: number;
  readonly hasJurchenEarlySe: boolean;
  readonly jurchenSeWoodCost: number | null;
  readonly marchSec: number | null;
  readonly arrivalSec: number | null;
  readonly deltas: readonly AntiFiDeltaInfo[];
  readonly rows: readonly AntiFiSiegeRow[];
  readonly petardRows: readonly AntiFiPetardTargetRow[];
  readonly tcRain: readonly AntiFiTcRainTier[];
}

/** 格式化游戏绝对时刻为 M:SS 或 M:SS.d（整秒省 .0）。 */
export function formatAbsGameSec(sec: number): string {
  const tenths = Math.round(sec * 10);
  const totalWhole = Math.floor(tenths / 10);
  const frac = tenths % 10;
  const mins = Math.floor(totalWhole / 60);
  const rem = totalWhole % 60;
  const ss = String(rem).padStart(2, '0');
  return frac === 0 ? `${mins}:${ss}` : `${mins}:${ss}.${frac}`;
}

function fmtMinSec(absSec: number): string {
  const tenths = Math.round(absSec * 10);
  const totalWhole = Math.floor(tenths / 10);
  const frac = tenths % 10;
  const mins = Math.floor(totalWhole / 60);
  const rem = totalWhole % 60;
  const secStr = frac === 0 ? `${rem}` : `${rem}.${frac}`;
  return mins > 0 ? `${mins} 分 ${secStr} 秒` : `${secStr} 秒`;
}

/** 未取整相减并保留微小非零正负偏差（0 < |d| < 0.05 显式标 +0.1 / 不到 0.1 秒，严禁归零）。 */
export function computeAntiFiDelta(
  key: 'feudal' | 'castle' | 'imp',
  label: string,
  arrivalSec: number,
  refSec: number,
): AntiFiDeltaInfo {
  const deltaSec = arrivalSec - refSec;
  if (Math.abs(deltaSec) < 1e-6) {
    return { key, label, refSec, deltaSec: 0, status: 'tie', text: '与参考同时' };
  }
  const abs = Math.abs(deltaSec);
  if (deltaSec < 0) {
    const dur = abs < 0.05 ? '不到 0.1 秒' : fmtMinSec(abs);
    return { key, label, refSec, deltaSec, status: 'early', text: `领先参考 ${dur}` };
  }
  const dur = abs < 0.05 ? '0.1 秒以内' : fmtMinSec(abs);
  return { key, label, refSec, deltaSec, status: 'late', text: `晚于参考 +${dur}` };
}

export function buildRefDeltas(arrivalSec: number, refKey: AntiFiRef): readonly AntiFiDeltaInfo[] {
  const r = ANTI_FI_REF_TIMELINES[refKey];
  return [
    computeAntiFiDelta('feudal', '抵封', arrivalSec, r.feudalSec),
    computeAntiFiDelta('castle', '抵城', arrivalSec, r.castleSec),
    computeAntiFiDelta('imp', '抵帝', arrivalSec, r.impSec),
  ];
}

export function costTotalSum(cost: Cost): number {
  return (cost.Food ?? 0) + (cost.Wood ?? 0) + (cost.Gold ?? 0) + (cost.Stone ?? 0);
}

export function siegeAt(
  core: Core,
  trees: Trees,
  unitId: number,
  bldgId: number,
  count: number,
  civ: string,
  techs: readonly number[],
  age: SiegeTargetAge,
  gar = 0,
): { readonly seconds: number | null; readonly volleys: number | null } {
  const u = core.unitById[unitId];
  const b = core.buildingById[bldgId];
  if (!u || !b) return { seconds: null, volleys: null };
  const avail = siegeAttackerTechs(u, civ, { techs: core.techs, trees }, age).map((t) => t.id);
  const filtered = techs.filter((tid) => avail.includes(tid));
  const res = calculateSiege(u, b, count, civ, [], filtered, { techs: core.techs, trees }, age, age, '', gar);
  return res.verified ? { seconds: res.gameSeconds, volleys: res.hits } : { seconds: null, volleys: null };
}

function sumUnitCost(core: Core, unitId: number, civ: string, age: 2 | 3, count: number): Cost {
  const u = core.unitById[unitId];
  if (!u) return {};
  const single = unitCost(u, civ, age, []).cost;
  const out: Cost = {};
  for (const k of ['Food', 'Wood', 'Gold', 'Stone'] as const) {
    const v = single[k];
    if (v) out[k] = Math.round(v * count);
  }
  return out;
}

function filterRaidTechs(simCtx: SimContext, core: Core, trees: Trees, civ: string, unitId: number, bs: 0 | 1 | 2): number[] {
  const u = core.unitById[unitId];
  if (!u) return [];
  const all = new Set(simTechs(simCtx, u, civ).filter((t) => militaryTechAge(civ, t.t.id, t.t.age) <= 3).map((t) => t.t.id));
  const picked = new Set<number>();
  if (bs >= 1) {
    for (const tid of [67, 81, 211, 74, 199]) if (all.has(tid) && techUsableInAge(core, trees, civ, tid, 3)) picked.add(tid);
  }
  if (bs >= 2) {
    for (const tid of [68, 76, 82, 212, 200]) if (all.has(tid) && techUsableInAge(core, trees, civ, tid, 3)) picked.add(tid);
  }
  for (const tid of [435, 39, 215]) if (all.has(tid) && techUsableInAge(core, trees, civ, tid, 3)) picked.add(tid);
  return [...picked].sort((a, b) => a - b);
}

/** 计算实变体护甲下的齐射结果（近战入 cls 4，远程入 cls 3，冲车叠加 +10*gar 入 cls 11）。 */
const ATK_CLASS_BY_LABEL: Readonly<Record<string, number>> = {
  穿刺: 3,
  近战: 4,
  所有建筑: 11,
  建筑: 11,
  石质防御: 13,
  标准建筑: 21,
  '城墙/城门': 22,
  城墙与城门: 22,
  城堡: 26,
  特殊近战: 31,
};

export function computeVariantSiege(
  simCtx: SimContext,
  core: Core,
  unitId: number,
  civ: string,
  attackerAge: SiegeTargetAge,
  techIds: readonly number[],
  count: number,
  hp: number,
  bArms: Readonly<Record<number, number>>,
  gar = 0,
): AntiFiVariantResult | null {
  const u = core.unitById[unitId];
  if (!u || count < 1) return null;
  const stats = simulate(simCtx, u, civ, attackerAge, new Set(techIds), new Set());
  const atkMap: Record<number, number> = {};
  for (const [lbl, amt] of u.atks ?? []) {
    const cid = ATK_CLASS_BY_LABEL[lbl];
    if (cid !== undefined) atkMap[cid] = amt;
  }
  const mainCls = mainAttackType(u) === '穿刺' ? 3 : 4;
  atkMap[mainCls] = stats.atk;
  for (const [lbl, val] of Object.entries(stats.bonus)) {
    const cid = ATK_CLASS_BY_LABEL[lbl];
    if (cid !== undefined) atkMap[cid] = val;
  }
  // 必须先合并有效 stats.bonus，再叠加一次冲车驻步兵建筑攻击，避免被覆写（issue 2662 R1 P1-2）。
  if (gar > 0 && unitId === 1258) {
    atkMap[11] = (atkMap[11] ?? 0) + gar * 10;
  }
  let rawDmg = 0;
  for (const [k, arm] of Object.entries(bArms)) {
    const cid = Number(k);
    if (atkMap[cid] !== undefined) rawDmg += Math.max(0, atkMap[cid]! - arm);
  }
  const damage = Math.max(1, Math.round(rawDmg));
  const hits = Math.ceil(hp / damage);
  const volleys = Math.ceil(hits / count);
  const rof = stats.rof > 0 ? stats.rof : u.rof;
  return { damage, hits, volleys, gameSeconds: (volleys - 1) * rof };
}

/** 城镇中心 10 民三档箭攻实算：从空文明 109 基值出发，按 BUILDING_EFFECTS 各应用一次 199/200 atk（issue 2662）。 */
export function computeTcArrowTiers(simCtx: SimContext, core: Core): readonly { tier: 5 | 6 | 7; atk: number; rof: number }[] {
  const tc109 = core.buildingById[109]!;
  const defs: readonly (readonly [5 | 6 | 7, readonly number[]])[] = [
    [5, []],
    [6, [199]],
    [7, [199, 200]],
  ];
  return defs.map(([tier, tids]) => {
    const stats = simulateBuilding(simCtx, tc109, '', 3, new Set());
    for (const tid of tids) {
      const en = core.techById[tid]?.en;
      const rules = en ? BUILDING_EFFECTS[en] : undefined;
      if (!rules) continue;
      for (const [pred, fxList] of rules) {
        if (!pred(tc109)) continue;
        const atkFx = fxList.filter((e) => e.s === 'atk');
        if (atkFx.length > 0) applyEffects(stats, atkFx);
      }
    }
    return { tier, atk: stats.atk, rof: stats.rof > 0 ? stats.rof : 2 };
  });
}

export function computeTcRainForUnit(
  simCtx: SimContext,
  core: Core,
  unitHp: number,
  unitPa: number,
): readonly AntiFiTcRainTier[] {
  const labels: Readonly<Record<5 | 6 | 7, string>> = { 5: '无箭羽', 6: '箭羽', 7: '锥子箭' };
  return computeTcArrowTiers(simCtx, core).map(({ tier, atk, rof }) => {
    const dmgPerArrow = Math.max(1, atk - unitPa);
    const dps = (dmgPerArrow * CASTLE_TC_10VIL_ARROWS) / rof;
    return { tier, label: labels[tier], tcAtk: atk, tcRof: rof, arrows: CASTLE_TC_10VIL_ARROWS, dmgPerArrow, dps, surviveSec: unitHp / dps };
  });
}

export function computeRaidLedger(
  core: Core,
  trees: Trees,
  state: AntiFiState,
  civ: string,
  selectedTiles: number | null,
): AntiFiRaidLedger {
  const simCtx = makeSimContext(core.techs, trees);
  const u = core.unitById[state.ru]!;
  const techIds = filterRaidTechs(simCtx, core, trees, civ, state.ru, state.bs);
  const stats = simulate(simCtx, u, civ, 3, new Set(techIds), new Set());
  const totalCost = sumUnitCost(core, state.ru, civ, 3, state.rn);

  const wallCat = siegeAt(core, trees, state.ru, 117, state.rn, civ, techIds, 3);
  const gateCat = siegeAt(core, trees, state.ru, 487, state.rn, civ, techIds, 3);
  const wsCat = siegeAt(core, trees, state.ru, 49, state.rn, civ, techIds, 3);
  const tcCat = siegeAt(core, trees, state.ru, 109, state.rn, civ, techIds, 3);
  const gate64Var = computeVariantSiege(simCtx, core, state.ru, civ, 3, techIds, state.rn, 2750, GATE_64_ARMS);
  const tc141Var = computeVariantSiege(simCtx, core, state.ru, civ, 3, techIds, state.rn, 2400, TC_141_ARMS);

  const rows: AntiFiSiegeRow[] = [
    { targetId: 117, label: '城堡石墙', hp: 1800, catalogSec: wallCat.seconds, catalogVolleys: wallCat.volleys, variantLabel: null, variant: null },
    { targetId: 487, label: '城门 · 目录', hp: 2750, catalogSec: gateCat.seconds, catalogVolleys: gateCat.volleys, variantLabel: '实闭门 · 护甲 6/6', variant: gate64Var },
    { targetId: 49, label: '攻城武器厂', hp: 1500, catalogSec: wsCat.seconds, catalogVolleys: wsCat.volleys, variantLabel: null, variant: null },
    { targetId: 109, label: '城镇中心 · 目录', hp: 2400, catalogSec: tcCat.seconds, catalogVolleys: tcCat.volleys, variantLabel: '城堡变体 · 近甲 5 / 远甲 7', variant: tc141Var },
  ];

  const tcRain = computeTcRainForUnit(simCtx, core, stats.hp, stats.pa);
  const marchSec = selectedTiles !== null && stats.spd > 0 ? selectedTiles / stats.spd : null;
  const arrivalSec = marchSec !== null ? state.ct * 60 + marchSec : null;
  const deltas = arrivalSec !== null ? buildRefDeltas(arrivalSec, state.ref) : [];

  let hunsCompare: AntiFiHunsCompare | null = null;
  if (civ === 'Huns' && state.ru === 755) {
    const kTechs = filterRaidTechs(simCtx, core, trees, 'Huns', 38, state.bs);
    const tWall = wallCat.seconds ?? 0;
    const kWall = siegeAt(core, trees, 38, 117, state.rn, 'Huns', kTechs, 3).seconds ?? 0;
    const tWs = wsCat.seconds ?? 0;
    const kWs = siegeAt(core, trees, 38, 49, state.rn, 'Huns', kTechs, 3).seconds ?? 0;
    const tG64 = gate64Var?.gameSeconds ?? 0;
    const kG64 = computeVariantSiege(simCtx, core, 38, 'Huns', 3, kTechs, state.rn, 2750, GATE_64_ARMS)?.gameSeconds ?? 0;
    const tTc141 = tc141Var?.gameSeconds ?? 0;
    const kTc141 = computeVariantSiege(simCtx, core, 38, 'Huns', 3, kTechs, state.rn, 2400, TC_141_ARMS)?.gameSeconds ?? 0;
    const mRes = calculateProduction({ core, trees }, { civ: 'Huns', age: 3, techs: [483], walk: 3, farm: 0, rows: [{ unit: 886, building: 101, count: '1' }] });
    const meRes = calculateProduction({ core, trees }, { civ: 'Huns', age: 4, techs: [483], walk: 3, farm: 0, rows: [{ unit: 887, building: 101, count: '1' }] });
    hunsCompare = {
      wallSpeedup: tWall > 0 ? kWall / tWall : 0,
      gate64Speedup: tG64 > 0 ? kG64 / tG64 : 0,
      workshopSpeedup: tWs > 0 ? kWs / tWs : 0,
      tc141Speedup: tTc141 > 0 ? kTc141 / tTc141 : 0,
      tarkanCostTotal: costTotalSum(totalCost),
      knightCostTotal: costTotalSum(sumUnitCost(core, 38, 'Huns', 3, state.rn)),
      tarkanWallSec: tWall, knightWallSec: kWall,
      tarkanGate64Sec: tG64, knightGate64Sec: kG64,
      tarkanWorkshopSec: tWs, knightWorkshopSec: kWs,
      tarkanTc141Sec: tTc141, knightTc141Sec: kTc141,
      maraudersSec: mRes.lines[0]?.seconds ?? null,
      eliteMaraudersSec: meRes.lines[0]?.seconds ?? null,
    };
  }

  return {
    unitId: state.ru, unitZh: u.zh, count: state.rn,
    unitHp: stats.hp, unitMa: stats.ma, unitPa: stats.pa, unitSpeed: stats.spd,
    totalCost, appliedTechIds: techIds,
    appliedTechNames: techIds.map((id) => core.techById[id]?.zh ?? String(id)),
    rows, tcRain, hunsCompare, marchSec, arrivalSec, deltas,
  };
}

export function computePetardDamage(arms: Readonly<Record<number, number>>, hasJurchenSe: boolean): number {
  const mul = hasJurchenSe ? 1.4 : 1;
  let dmg = 0;
  for (const [k, base] of Object.entries(PETARD_BASE_ATKS)) {
    const cid = Number(k);
    if (arms[cid] === undefined) continue;
    const effAtk = cid === 4 ? base : Math.round(base * mul);
    dmg += Math.max(0, effAtk - arms[cid]!);
  }
  return Math.max(1, dmg);
}

export function computeBreachLedger(
  core: Core,
  trees: Trees,
  state: AntiFiState,
  civ: string,
  selectedTiles: number | null,
): AntiFiBreachLedger {
  const simCtx = makeSimContext(core.techs, trees);
  const effectiveAge: 2 | 3 = (state.btool === 'ram' && civ === 'Cumans' && state.bage === 2) || (state.btool === 'archer' && civ === 'Saracens') ? 2 : 3;
  const unitId = state.btool === 'ram' ? 1258 : state.btool === 'elephant' ? 1744 : state.btool === 'archer' ? 4 : 440;
  const u = core.unitById[unitId]!;
  const hasJurchenEarlySe = civ === 'Jurchens' && effectiveAge === 3 && techUsableInAge(core, trees, civ, 377, 3);
  const jurchenSeWoodCost = hasJurchenEarlySe ? Math.round((core.techById[377]?.cost?.Wood ?? 600) * 0.25) : null;
  const techIds = hasJurchenEarlySe && (state.btool === 'ram' || state.btool === 'petard') ? [377] : [];
  const gar = state.btool === 'ram' ? state.bg : 0;
  const totalCost = sumUnitCost(core, unitId, civ, effectiveAge, state.bn);
  const stats = simulate(simCtx, u, civ, effectiveAge, new Set(techIds), new Set());
  const ramGar = state.btool === 'ram'
    ? computeRamGarrisonEffect({ ramId: 1258, infantryCount: gar, baseAllBuildingAttack: 125, baseSpeed: stats.spd })
    : null;
  const unitSpeed = ramGar ? ramGar.effectiveSpeed : stats.spd;
  const marchSec = selectedTiles !== null && unitSpeed > 0 ? selectedTiles / unitSpeed : null;
  const arrivalSec = marchSec !== null ? state.bt * 60 + marchSec : null;
  const deltas = arrivalSec !== null ? buildRefDeltas(arrivalSec, state.ref) : [];

  if (state.btool === 'petard') {
    const pCost = unitCost(u, civ, 3, []).cost;
    const f1 = Math.round(pCost.Food ?? 65);
    const g1 = Math.round(pCost.Gold ?? 20);
    const specs: readonly { key: AntiFiPetardTargetRow['key']; label: string; hp: number; arms: Readonly<Record<number, number>> }[] = [
      { key: 'feudalWall', label: '封建石墙', hp: 1080, arms: WALL_117_ARMS },
      { key: 'castleWall', label: '城堡石墙', hp: 1800, arms: WALL_117_ARMS },
      { key: 'gate64', label: '实闭城门（无科技）', hp: 2750, arms: GATE_64_ARMS },
      { key: 'gate64Masonry', label: '实闭城门（石工术）', hp: 3025, arms: GATE_64_ARMS },
      { key: 'gate64Byz', label: '实闭城门（拜占庭）', hp: 3575, arms: GATE_64_ARMS },
    ];
    const petardRows: AntiFiPetardTargetRow[] = specs.map((sp) => {
      const dmgPerPetard = computePetardDamage(sp.arms, hasJurchenEarlySe);
      const needed = Math.ceil(sp.hp / dmgPerPetard);
      return { key: sp.key, label: sp.label, hp: sp.hp, dmgPerPetard, needed, neededFood: needed * f1, neededGold: needed * g1, enough: state.bn >= needed };
    });
    return {
      tool: state.btool, effectiveAge, unitId, unitZh: u.zh, count: state.bn, gar: 0,
      totalCost, unitSpeed, hasJurchenEarlySe, jurchenSeWoodCost, marchSec, arrivalSec, deltas,
      rows: [], petardRows, tcRain: [],
    };
  }

  const wallHp = effectiveAge === 2 ? 1080 : 1800;
  const gateHp = effectiveAge === 2 ? 1650 : 2750;
  const wallCat = siegeAt(core, trees, unitId, 117, state.bn, civ, techIds, effectiveAge, gar);
  const gateCat = siegeAt(core, trees, unitId, 487, state.bn, civ, techIds, effectiveAge, gar);
  const wsCat = siegeAt(core, trees, unitId, 49, state.bn, civ, techIds, effectiveAge, gar);
  const tcCat = siegeAt(core, trees, unitId, 109, state.bn, civ, techIds, effectiveAge, gar);
  const gate64Var = computeVariantSiege(simCtx, core, unitId, civ, effectiveAge, techIds, state.bn, gateHp, GATE_64_ARMS, gar);
  const tc141Var = effectiveAge === 3 ? computeVariantSiege(simCtx, core, unitId, civ, 3, techIds, state.bn, 2400, TC_141_ARMS, gar) : null;

  const rows: AntiFiSiegeRow[] = [
    { targetId: 117, label: effectiveAge === 2 ? '封建石墙' : '城堡石墙', hp: wallHp, catalogSec: wallCat.seconds, catalogVolleys: wallCat.volleys, variantLabel: null, variant: null },
    { targetId: 487, label: '城门 · 目录', hp: gateHp, catalogSec: gateCat.seconds, catalogVolleys: gateCat.volleys, variantLabel: '实闭门 · 护甲 6/6', variant: gate64Var },
    ...(effectiveAge === 3 ? [
      { targetId: 49 as const, label: '攻城武器厂', hp: 1500, catalogSec: wsCat.seconds, catalogVolleys: wsCat.volleys, variantLabel: null, variant: null },
      { targetId: 109 as const, label: '城镇中心 · 目录', hp: 2400, catalogSec: tcCat.seconds, catalogVolleys: tcCat.volleys, variantLabel: '城堡变体 · 近甲 5 / 远甲 7', variant: tc141Var },
    ] : []),
  ];
  const tcRain = effectiveAge === 3 ? computeTcRainForUnit(simCtx, core, stats.hp, stats.pa) : [];
  return {
    tool: state.btool, effectiveAge, unitId, unitZh: u.zh, count: state.bn, gar,
    totalCost, unitSpeed, hasJurchenEarlySe, jurchenSeWoodCost, marchSec, arrivalSec, deltas,
    rows, petardRows: [], tcRain,
  };
}

/** 构造施工深链配置（萨拉森封建步弓分支改用城堡攻城厂 49 + age=3，避免不可建造告警）。 */
export function buildAntiFiConstructionConfig(
  state: AntiFiState,
  civ: string,
): { readonly config: ConstructionConfig; readonly label: string; readonly note: string } {
  if (state.plan === 'trush') {
    const bid = civ === 'Sicilians' ? 1665 : 79;
    return {
      config: { buildingId: bid, civ, age: 2, techs: [], builders: String(state.tb), baseline: '1', hasTownCenter: true, task: '', walk: '3', farm: '0' },
      label: civ === 'Sicilians' ? `多人施工（城楼 · ${state.tb} 人）` : `多人施工（箭塔 · ${state.tb} 人）`,
      note: '施工只带入场后的条件，不含跑图。',
    };
  }
  if (state.plan === 'breach' && state.btool === 'ram' && civ === 'Cumans' && state.bage === 2) {
    return {
      config: { buildingId: 49, civ, age: 2, techs: [], builders: '4', baseline: '1', hasTownCenter: true, task: '', walk: '3', farm: '0' },
      label: '多人施工（封建攻城厂 · 4 人示例）',
      note: '库曼封建攻城厂 4 人参考示例，不含跑图。',
    };
  }
  return {
    config: { buildingId: 49, civ, age: 3, techs: [], builders: '4', baseline: '1', hasTownCenter: true, task: '', walk: '3', farm: '0' },
    label: '多人施工（城堡攻城厂 · 4 人示例）',
    note: '城堡攻城厂 4 人参考示例，不含跑图。',
  };
}

/** 构造攻城复算配置（爆破兵态返回 null，整页禁链 #/siege；省略 dciv 维持通用基准）。 */
export function buildAntiFiSiegeConfig(
  state: AntiFiState,
  civ: string,
  core: Core,
  trees: Trees,
): { readonly config: SiegeConfig | null; readonly note: string; readonly disabledReason?: string } {
  if (state.plan === 'breach' && state.btool === 'petard') {
    return { config: null, note: '爆破兵为一次性消耗单位。', disabledReason: '爆破兵会在攻击后消耗。攻城工具暂不计算自爆单位，不能带入复算。' };
  }
  if (state.plan === 'trush') {
    return { config: { unit: 1258, n: 1, bldg: 117, civ: 'Cumans', armor: [], techs: [], bage: 2, aage: 2 }, note: '固定样例：库曼封建 1 台空冲车拆石墙（不含跑图与守方加成）。' };
  }
  const simCtx = makeSimContext(core.techs, trees);
  if (state.plan === 'raid') {
    const u = core.unitById[state.ru]!;
    const rawTechs = filterRaidTechs(simCtx, core, trees, civ, state.ru, state.bs);
    const avail = siegeAttackerTechs(u, civ, { techs: core.techs, trees }, 3).map((t) => t.id);
    return {
      config: { unit: state.ru, n: state.rn, bldg: 117, civ, armor: [], techs: rawTechs.filter((id) => avail.includes(id)), bage: 3, aage: 3 },
      note: '通用城堡石墙基准，首击 0 秒起算，不含行军与守方加成。',
    };
  }
  const effAge: 2 | 3 = (state.btool === 'ram' && civ === 'Cumans' && state.bage === 2) || (state.btool === 'archer' && civ === 'Saracens') ? 2 : 3;
  const uid = state.btool === 'ram' ? 1258 : state.btool === 'elephant' ? 1744 : 4;
  const u = core.unitById[uid]!;
  const seTech = civ === 'Jurchens' && effAge === 3 && techUsableInAge(core, trees, civ, 377, 3) ? [377] : [];
  const avail = siegeAttackerTechs(u, civ, { techs: core.techs, trees }, effAge).map((t) => t.id);
  const gar = state.btool === 'ram' && state.bg > 0 ? state.bg : undefined;
  return {
    config: { unit: uid, n: state.bn, bldg: 117, civ, armor: [], techs: seTech.filter((id) => avail.includes(id)), bage: effAge, aage: effAge, ...(gar !== undefined ? { gar } : {}) },
    note: '通用石墙基准，首击 0 秒起算，不含行军与守方加成。',
  };
}
