/**
 * Issue 1563: Monk (strict neutral boundary) and Defense (general + single-civ unique buildings)
 * objective evaluation engine. Pure domain module: zero React/UI or core JSON direct imports.
 */
import { buildingAge } from './availabilityAge';
import { buildBuildingCivRank, type BuildingCivRankRow, type BuildingGarrisonArrowEntry } from './buildingCivRank';
import { buildingSimTechs, simulateBuilding } from './buildingSim';
import { MISSIONARY_ID, MONK_ID } from './conversion';
import { calculateGeneralGarrison, getFreeGarrisonTechs, getGarrisonTechs } from './garrisonGeneral';
import { GARRISON_TECH_DATA } from './garrisonTechs';
import { civStatus, simulate, type SimContext } from './simulator';
import type { Building } from './types';
import { buildUnitCivRank, type UnitCivRankResult } from './unitCivRank';
import {
  evalRankPercentile,
  evalRound1,
  type CivEvalContext,
  type DefenseAxisEvidence,
  type EvalAge,
  type EvalEvidenceLine,
  type MonkAxisEvidence,
} from './civEvaluationTypes';

export const WARRIOR_PRIEST_ID = 1811;
export const RELIGIOUS_UNIT_IDS: ReadonlySet<number> = new Set([MONK_ID, MISSIONARY_ID, WARRIOR_PRIEST_ID]);

/** 10 differentiated monastery techs (excludes Devotion 46 shared by all 56 civs). */
export const MONK_DIFF_TECH_IDS: readonly number[] = [231, 252, 316, 319, 439, 441, 45, 230, 233, 438];
const RELIGIOUS_UT_IDS = new Set([28, 492, 756, 1491, 21, 785, 834]);

/** 16 defense and projectile tech IDs for Defense completeness. */
export const DEF_TECH_IDS: readonly number[] = [50, 51, 54, 63, 64, 140, 194, 322, 380, 608, 379, 93, 47, 199, 200, 201];
/** Single-civ unique defensive buildings; Donjon uses single entry 1665 (aligns with Issue 1564 excluding 1786-1788). */
export const UNIQUE_DEF_BLDG_IDS: readonly number[] = [1251, 1665, 1806];

const MONK_BON_RE = /僧侣|圣物|修道院|传教士|祭司|招降|治疗/;
const DEF_BON_RE = /城堡|箭塔|炮塔|城墙|城镇中心|城楼|营垒|强化教堂|防御|建筑生命|射箭槽/;

export interface UniqueDefSimResult {
  hp: number;
  atk: number;
  rng: number;
  ma: number;
  pa: number;
  baseProj: number;
  maxProj: number;
}

function garrisonArrowsFor(ctx: CivEvalContext, b: Building, age: EvalAge): Record<string, BuildingGarrisonArrowEntry> {
  const bCtx = { core: ctx.core, trees: ctx.trees };
  const out: Record<string, BuildingGarrisonArrowEntry> = {};
  for (const civ of b.civs) {
    if (buildingAge(b, civ, ctx.trees) > age) continue;
    // Strictly filter to garrison-recognized techs via getGarrisonTechs / getFreeGarrisonTechs.
    const allTechs = getGarrisonTechs(bCtx, b, { civ, age, techs: [], rows: [] }).map((t) => t.id);
    const baseFree = new Set(getFreeGarrisonTechs(bCtx, b, { civ, age, techs: [], rows: [] }));
    const firstManual = allTechs.filter((id) => !baseFree.has(id));
    const nextFree = new Set(getFreeGarrisonTechs(bCtx, b, { civ, age, techs: firstManual, rows: [] }));
    const manualTechs = firstManual.filter((id) => !nextFree.has(id)).sort((a, c) => a - c);
    const res = calculateGeneralGarrison(bCtx, b, { civ, age, techs: manualTechs, rows: [] });
    if (res.errors.length === 0) {
      out[civ] = { baseProjectiles: res.baseProjectiles, maxProjectiles: res.maxProjectiles, garrisonTechIds: manualTechs };
    }
  }
  return out;
}

/** Simulates a single-civ unique defensive building (1665 Donjon / 1251 Krepost / 1806 Fortified Church). */
export function simulateUniqueDefBuilding(ctx: CivEvalContext, simCtx: SimContext, b: Building, civ: string, age: EvalAge): UniqueDefSimResult {
  const avail = buildingSimTechs(simCtx, b, civ).filter((x) => x.t.age <= age);
  const S = simulateBuilding(simCtx, b, civ, age, new Set(avail.map((x) => x.t.id)));
  const arrows = garrisonArrowsFor(ctx, b, age)[civ];
  return {
    hp: S.hp,
    atk: S.atk,
    rng: S.rng,
    ma: S.ma,
    pa: S.pa,
    baseProj: arrows?.baseProjectiles ?? 0,
    maxProj: arrows?.maxProjectiles ?? 0,
  };
}

export function evaluateMonkAxis(
  ctx: CivEvalContext,
  simCtx: SimContext,
  age: EvalAge,
  unitRankCache: Map<number, UnitCivRankResult>,
): Record<string, MonkAxisEvidence> {
  const monkUnit = ctx.core.unitById[MONK_ID]!;
  let monkRank = unitRankCache.get(MONK_ID);
  if (!monkRank) {
    monkRank = buildUnitCivRank(simCtx, monkUnit, age);
    unitRankCache.set(MONK_ID, monkRank);
  }
  const monkRowByCiv = new Map(monkRank.rows.map((r) => [r.civ, r]));
  const monkPowerByCiv = new Map<string, number>();
  const monkStatsByCiv = new Map<string, { hp: number; ma: number; pa: number; spd: number; rng: number; cost: number }>();

  for (const row of monkRank.rows) {
    const S = simulate(simCtx, monkUnit, row.civ, age, new Set(row.selTechIds), new Set(), undefined, 0);
    monkStatsByCiv.set(row.civ, { hp: S.hp, ma: S.ma, pa: S.pa, spd: S.spd, rng: S.rng, cost: row.totalCost });
    monkPowerByCiv.set(
      row.civ,
      (S.hp / 45) * 0.34 + ((S.ma + S.pa) / 6) * 0.18 + (S.spd / 0.805) * 0.2 + (S.rng / 12) * 0.18 + (100 / Math.max(60, row.totalCost)) * 0.1,
    );
  }
  const monkPowers = [...monkPowerByCiv.values()].sort((a, b) => a - b);
  const rawMonk = new Map<string, number>();
  const metaByCiv = new Map<string, { owned: string[]; missing: string[]; bonuses: string[]; unmodeled: string[]; lines: EvalEvidenceLine[] }>();

  for (const c of ctx.civs) {
    const st = civStatus(ctx.trees, c.en);
    const owned: string[] = [];
    const missing: string[] = [];
    for (const tid of MONK_DIFF_TECH_IDS) {
      const zh = ctx.core.techById[tid]?.zh ?? String(tid);
      if (st['t' + tid] === 1) owned.push(zh);
      else missing.push(zh);
    }
    const techPart = (owned.length / 10) * 5.5;
    const pct = evalRankPercentile(monkPowerByCiv.get(c.en) ?? 0, monkPowers);
    const hasMiss = ctx.core.unitById[MISSIONARY_ID]?.civs.includes(c.en) ?? false;
    const hasWP = ctx.core.unitById[WARRIOR_PRIEST_ID]?.civs.includes(c.en) ?? false;
    const unitPart = pct * 2.4 + (hasMiss || hasWP ? 0.6 : 0);

    let extra = 0;
    const bonuses: string[] = [];
    const addB = (s: string) => {
      if (s && !bonuses.includes(s)) bonuses.push(s);
    };
    const ecoRows = ctx.eco.civEco[c.en] ?? [];
    if (
      ecoRows.some(
        (r) =>
          r.source !== 'team' &&
          r.effects.some((e) => (e.kind === 'techCost' && e.tech !== undefined && MONK_DIFF_TECH_IDS.includes(e.tech)) || (e.kind === 'res' && e.res === 85)),
      )
    ) {
      extra += 0.7;
      addB('修道院/全科技费用折价');
    }
    if (GARRISON_TECH_DATA.civs[c.en]?.free.includes(441)) {
      extra += 0.25;
      addB('免费草药');
    }
    const relUts = ctx.core.techs.filter((t) => RELIGIOUS_UT_IDS.has(t.id) && t.civs.includes(c.en));
    extra += Math.min(1.0, relUts.length * 0.65);
    for (const ut of relUts) addB(`独特科技「${ut.zh}」`);
    if (Object.values(ctx.relicIncome.modifiers).some((m) => m.civ === c.en) || c.en === 'Armenians' || c.en === 'Lithuanians') {
      extra += 0.55;
      addB('具备圣物额外增益或机制');
    }
    if (c.en === 'Muisca') extra += 0.45;
    if (c.en === 'Lithuanians') extra += 0.25;
    for (const line of c.bon) {
      if (MONK_BON_RE.test(line) && bonuses.length < 4) addB(line);
    }

    const ms = monkStatsByCiv.get(c.en);
    const lines: EvalEvidenceLine[] = [];
    if (ms) {
      const mRow = monkRowByCiv.get(c.en)!;
      const hpRank = monkRank.rows.filter((x) => x.hp > mRow.hp + 1e-6).length + 1;
      lines.push({
        id: MONK_ID,
        zh: monkUnit.zh,
        summary: `${Math.round(ms.hp)} HP 全站 #${hpRank}/${monkRank.rows.length} / ${Math.round(ms.ma)}/${Math.round(ms.pa)} 甲 / ${ms.rng} 射程 / 持有 ${owned.length}/10 差异化科技（不含全文明共有虔诚）`,
      });
    }
    if (hasMiss) {
      const u = ctx.core.unitById[MISSIONARY_ID]!;
      lines.push({ id: u.id, zh: u.zh, summary: '西班牙特色骑乘宗教单位（高机动治疗与招降，不可拾取圣物）' });
    }
    if (hasWP) {
      const u = ctx.core.unitById[WARRIOR_PRIEST_ID]!;
      lines.push({ id: u.id, zh: u.zh, summary: '亚美尼亚特色战斗宗教单位（可近战作战、治疗并拾取圣物）' });
    }

    const unmodeled: string[] = [];
    if (c.en === 'Byzantines') unmodeled.push('僧侣治疗速度翻倍，未压入单标量');
    if (c.en === 'Spanish') unmodeled.push('宗教法庭加快招降节奏与传教士射程，未压入单标量');
    if (c.en === 'Teutons') unmodeled.push('僧侣治疗射程翻倍与团队抗招降光环，未压入单标量');
    if (c.en === 'Bengalis') unmodeled.push('僧侣 +3/+3 护甲之外的招降时机与群疗价值未压入单标量');
    if (c.en === 'Armenians' || c.en === 'Georgians') unmodeled.push('强化教堂自动提供周边单位治疗与防御箭矢');
    if (c.en === 'Bohemians') unmodeled.push('胡斯革新将修道院科技黄金费用转为食物，未压入单标量');
    if (c.en === 'Muisca') unmodeled.push('修道院科技与单位回复机制未全部压入单标量');

    rawMonk.set(c.en, techPart + unitPart + Math.min(2.0, extra));
    metaByCiv.set(c.en, { owned, missing, bonuses: bonuses.slice(0, 5), unmodeled: unmodeled.slice(0, 3), lines });
  }

  const minM = Math.min(...rawMonk.values());
  const maxM = Math.max(...rawMonk.values());
  const out: Record<string, MonkAxisEvidence> = {};
  for (const c of ctx.civs) {
    const meta = metaByCiv.get(c.en)!;
    const score = evalRound1(2.0 + ((rawMonk.get(c.en)! - minM) / Math.max(0.1, maxM - minM)) * 7.6);
    out[c.en] = {
      score,
      status: 'ok',
      lines: meta.lines,
      ownedTechs: meta.owned,
      missingTechs: meta.missing,
      bonuses: meta.bonuses,
      unmodeled: meta.unmodeled,
    };
  }
  return out;
}

export function evaluateDefenseAxis(ctx: CivEvalContext, simCtx: SimContext, age: EvalAge): Record<string, DefenseAxisEvidence> {
  const bCtx = { core: ctx.core, trees: ctx.trees };
  const bCastle = ctx.core.buildingById[82]!;
  const bKeep = ctx.core.buildingById[235]!;
  const bGuard = ctx.core.buildingById[234]!;
  const bWatch = ctx.core.buildingById[79]!;
  const bBBT = ctx.core.buildingById[236]!;
  const bFWall = ctx.core.buildingById[155]!;
  const bSWall = ctx.core.buildingById[117]!;
  const bTC = ctx.core.buildingById[109]!;
  const bDonjon = ctx.core.buildingById[1665]!;
  const bKrepost = ctx.core.buildingById[1251]!;
  const bFChurch = ctx.core.buildingById[1806]!;

  const rCastle = buildBuildingCivRank(bCtx, bCastle, age, { status: 'ready', byCiv: garrisonArrowsFor(ctx, bCastle, age) });
  const rKeep = buildBuildingCivRank(bCtx, bKeep, age, { status: 'ready', byCiv: garrisonArrowsFor(ctx, bKeep, age) });
  const rGuard = buildBuildingCivRank(bCtx, bGuard, age, { status: 'ready', byCiv: garrisonArrowsFor(ctx, bGuard, age) });
  const rWatch = buildBuildingCivRank(bCtx, bWatch, age, { status: 'ready', byCiv: garrisonArrowsFor(ctx, bWatch, age) });
  const rBBT = buildBuildingCivRank(bCtx, bBBT, age);
  const rFWall = buildBuildingCivRank(bCtx, bFWall, age);
  const rSWall = buildBuildingCivRank(bCtx, bSWall, age);
  const rTC = buildBuildingCivRank(bCtx, bTC, age, { status: 'ready', byCiv: garrisonArrowsFor(ctx, bTC, age) });

  const toMap = (rows: readonly BuildingCivRankRow[]) => new Map(rows.map((x) => [x.civ, x]));
  const mCastle = toMap(rCastle.rows);
  const mKeep = toMap(rKeep.rows);
  const mGuard = toMap(rGuard.rows);
  const mWatch = toMap(rWatch.rows);
  const mBBT = toMap(rBBT.rows);
  const mFWall = toMap(rFWall.rows);
  const mSWall = toMap(rSWall.rows);
  const mTC = toMap(rTC.rows);

  const castleP = new Map<string, number>();
  const towerP = new Map<string, number>();
  const bbtP = new Map<string, number>();
  const wallP = new Map<string, number>();
  const tcP = new Map<string, number>();
  const uniqueSimByCiv = new Map<string, { b: Building; sim: UniqueDefSimResult }>();

  for (const c of ctx.civs) {
    const cr = mCastle.get(c.en)!;
    castleP.set(
      c.en,
      (cr.hp / 4800) * 0.3 +
        ((cr.atk ?? 0) / 11) * 0.22 +
        ((cr.rng ?? 0) / 11) * 0.22 +
        (((cr.baseProj ?? 5) + 0.5 * (cr.maxProj ?? 21)) / 15.5) * 0.16 +
        (650 / Math.max(350, cr.stone ?? 650)) * 0.1,
    );
    const tr = mKeep.get(c.en) ?? mGuard.get(c.en) ?? mWatch.get(c.en);
    if (tr) {
      towerP.set(
        c.en,
        (tr.hp / 2250) * 0.28 + ((tr.atk ?? 0) / 11) * 0.26 + ((tr.rng ?? 0) / 11) * 0.22 + (((tr.baseProj ?? 1) + 0.5 * (tr.maxProj ?? 5)) / 3.5) * 0.24,
      );
    } else if (bDonjon.civs.includes(c.en)) {
      const dr = simulateUniqueDefBuilding(ctx, simCtx, bDonjon, c.en, age);
      uniqueSimByCiv.set(c.en, { b: bDonjon, sim: dr });
      towerP.set(c.en, (dr.hp / 2250) * 0.28 + (dr.atk / 11) * 0.26 + (dr.rng / 11) * 0.22 + ((dr.baseProj + 0.5 * dr.maxProj) / 3.5) * 0.24);
    }
    if (bKrepost.civs.includes(c.en)) {
      uniqueSimByCiv.set(c.en, { b: bKrepost, sim: simulateUniqueDefBuilding(ctx, simCtx, bKrepost, c.en, age) });
    } else if (bFChurch.civs.includes(c.en)) {
      uniqueSimByCiv.set(c.en, { b: bFChurch, sim: simulateUniqueDefBuilding(ctx, simCtx, bFChurch, c.en, age) });
    }
    const br = mBBT.get(c.en);
    if (br) bbtP.set(c.en, (br.hp / 2220) * 0.35 + ((br.rng ?? 8) / 11) * 0.45 + ((br.atk ?? 120) / 120) * 0.2);
    const wr = mFWall.get(c.en) ?? mSWall.get(c.en);
    if (wr) wallP.set(c.en, (wr.hp / 3000) * 0.7 + ((wr.ma + wr.pa) / 24) * 0.3);
    const tcr = mTC.get(c.en)!;
    tcP.set(c.en, (tcr.hp / 2400) * 0.4 + ((tcr.rng ?? 6) / 6) * 0.25 + ((tcr.gar ?? 15) / 15) * 0.15 + ((tcr.maxProj ?? 10) / 10) * 0.2);
  }

  const distCastle = [...castleP.values()].sort((a, b) => a - b);
  const distTower = [...towerP.values()].sort((a, b) => a - b);
  const distBBT = [...bbtP.values()].sort((a, b) => a - b);
  const distWall = [...wallP.values()].sort((a, b) => a - b);
  const distTC = [...tcP.values()].sort((a, b) => a - b);

  const out: Record<string, DefenseAxisEvidence> = {};
  for (const c of ctx.civs) {
    const st = civStatus(ctx.trees, c.en);
    const ownedDefCount = DEF_TECH_IDS.filter((id) => st['t' + id] === 1).length;
    const scCastle = 2.0 + 8.0 * evalRankPercentile(castleP.get(c.en)!, distCastle);
    const scTower = towerP.has(c.en) ? 1.5 + 8.5 * evalRankPercentile(towerP.get(c.en)!, distTower) : 0;
    const scBBT = bbtP.has(c.en) ? 7.0 + 3.0 * evalRankPercentile(bbtP.get(c.en)!, distBBT) : 0;
    const scWall = wallP.has(c.en) ? 2.5 + 7.5 * evalRankPercentile(wallP.get(c.en)!, distWall) : 0;
    const scTC = 2.0 + 8.0 * evalRankPercentile(tcP.get(c.en)!, distTC);
    const scTech = (ownedDefCount / DEF_TECH_IDS.length) * 10;
    const hasUniqueDef = UNIQUE_DEF_BLDG_IDS.some((id) => ctx.core.buildingById[id]?.civs.includes(c.en));
    const score = evalRound1(0.3 * scCastle + 0.22 * scTower + 0.15 * scBBT + 0.13 * scWall + 0.08 * scTC + 0.12 * scTech + (hasUniqueDef ? 0.65 : 0));

    const cr = mCastle.get(c.en)!;
    const crHpRank = rCastle.rows.filter((x) => x.hp > cr.hp + 1e-6).length + 1;
    const lines: EvalEvidenceLine[] = [
      {
        id: 82,
        zh: bCastle.zh,
        summary: `${Math.round(cr.hp)} HP 全站 #${crHpRank}/${rCastle.rows.length} / ${cr.atk ?? 0} 攻 / ${cr.rng ?? 0} 射程 / 基础 ${cr.baseProj ?? 0} 箭（最大 ${cr.maxProj ?? 0} 箭）`,
      },
    ];
    const udef = uniqueSimByCiv.get(c.en);
    if (udef) {
      lines.push({
        id: udef.b.id,
        zh: udef.b.zh,
        summary: `${Math.round(udef.sim.hp)} HP / ${udef.sim.atk} 攻 / ${udef.sim.rng} 射程 / 基础 ${udef.sim.baseProj} 箭（最大 ${udef.sim.maxProj} 箭）`,
      });
    }
    const towerPair = mKeep.has(c.en)
      ? [bKeep, mKeep.get(c.en)!]
      : mGuard.has(c.en)
        ? [bGuard, mGuard.get(c.en)!]
        : mWatch.has(c.en)
          ? [bWatch, mWatch.get(c.en)!]
          : null;
    if (towerPair) {
      const [tb, tr] = towerPair as [Building, BuildingCivRankRow];
      lines.push({
        id: tb.id,
        zh: tb.zh,
        summary: `${Math.round(tr.hp)} HP / ${tr.atk ?? 0} 攻 / ${tr.rng ?? 0} 射程 / 基础 ${tr.baseProj ?? 0} 箭（最大 ${tr.maxProj ?? 0} 箭）`,
      });
    }
    const br = mBBT.get(c.en);
    if (br) lines.push({ id: bBBT.id, zh: bBBT.zh, summary: `${Math.round(br.hp)} HP / ${br.atk ?? 0} 攻 / ${br.rng ?? 0} 射程` });
    const wr = mFWall.get(c.en) ?? mSWall.get(c.en);
    if (wr) {
      const wb = mFWall.has(c.en) ? bFWall : bSWall;
      lines.push({ id: wb.id, zh: wb.zh, summary: `${Math.round(wr.hp)} HP / ${Math.round(wr.ma)}/${Math.round(wr.pa)} 甲` });
    }

    const bonuses: string[] = [`持有 ${ownedDefCount}/${DEF_TECH_IDS.length} 项防御与投射科技`];
    for (const line of c.bon) {
      if (DEF_BON_RE.test(line) && bonuses.length < 4) bonuses.push(line);
    }
    const gaps: string[] = [];
    if (!br) gaps.push('缺炮塔');
    if (!mKeep.has(c.en) && !bDonjon.civs.includes(c.en)) gaps.push('缺大型箭塔');
    if (!mFWall.has(c.en)) gaps.push(mSWall.has(c.en) ? '缺垛墙' : '缺石墙与垛墙');
    if (st['t51'] !== 1) gaps.push('缺建筑学');
    if (st['t608'] !== 1) gaps.push('缺射箭槽');
    if (st['t379'] !== 1) gaps.push('缺围墙');
    if (st['t201'] !== 1) gaps.push('缺护腕');

    const unmodeled = [...new Set([...cr.tags, ...(br?.tags ?? [])].filter((t) => t.startsWith('未计入：')).map((t) => t.replace(/^未计入：/, '')))];
    out[c.en] = { score, status: 'ok', lines: lines.slice(0, 4), bonuses, gaps: gaps.slice(0, 5), unmodeled: unmodeled.slice(0, 3) };
  }
  return out;
}
