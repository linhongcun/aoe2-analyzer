/**
 * Issue 1563 / Issue 1564 / Issue 1565: Defense objective evaluation engine (general + single-civ unique buildings,
 * age & goldState gated) plus shared effectiveBuildingAge and garrisonArrowsFor helpers reused by naval Harbor 1189.
 * Split from civEvaluationSystems.ts to keep every TS module well below the 500-line ceiling.
 */
import { buildingAge, militaryTechAge } from './availabilityAge';
import { buildBuildingCivRank, type BuildingCivRankRow, type BuildingGarrisonArrowEntry } from './buildingCivRank';
import { buildingSimTechs, simulateBuilding } from './buildingSim';
import { fmtTrim } from './civRankShared';
import {
  evalClamp,
  evalRankPercentile,
  evalRound1,
  type CivEvalContext,
  type DefenseAxisEvidence,
  type EvalAge,
  type EvalEvidenceLine,
  type GoldState,
} from './civEvaluationTypes';
import { clampBonusDamageResistance } from './damageCore';
import { calculateGeneralGarrison, getFreeGarrisonTechs, getGarrisonTechs } from './garrisonGeneral';
import { civStatus, type SimContext } from './simulator';
import type { Building, Trees } from './types';

/** 16 defense and projectile tech IDs for Defense completeness. */
export const DEF_TECH_IDS: readonly number[] = [50, 51, 54, 63, 64, 140, 194, 322, 380, 608, 379, 93, 47, 199, 200, 201];
/** Single-civ unique defensive buildings; Donjon uses single entry 1665 (aligns with Issue 1564 excluding 1786-1788). */
export const UNIQUE_DEF_BLDG_IDS: readonly number[] = [1251, 1665, 1806];

/** Issue 1627: Semantic defense bonus matcher excluding era mentions and non-defensive TC/Castle/Church lines. */
const DEF_BON_RE =
  /(?<!敌方)(?:城堡(?!(?:\/[^，。；\s]{1,6})?时代)|城镇中心|强化教堂)(?:[^，。；]{0,16}(?:费用|成本|生命值?|护甲|视野|驻扎|建造速度|射程|攻击)|.{0,16}箭矢)|额外建造.{0,4}城镇中心|箭塔|炮塔|城墙|城楼|营垒|防御|建筑[^，。；]{0,18}生命值?|射箭槽/;

export interface UniqueDefSimResult {
  hp: number;
  atk: number;
  rng: number;
  ma: number;
  pa: number;
  bdr: number;
  regenPerMin: number;
  baseProj: number;
  maxProj: number;
}

const BLDG_BDR_EXPOSURE = 0.8;
const BLDG_REGEN_REF_PER_MIN = 3600;

/** Issue 1871: Effective siege-resistant building HP folding bonus-damage resistance (s_bldg=0.80) and HP/game-min regen (D_ref=60 HP/s). */
export function effectiveDefenseHp(hp: number, bdr = 0, regenPerMin = 0): number {
  const safeBdr = clampBonusDamageResistance(bdr);
  const safeRegen = Number.isFinite(regenPerMin) && regenPerMin > 0 ? regenPerMin : 0;
  const bdrMult = 1 / Math.max(0.5, 1 - BLDG_BDR_EXPOSURE * safeBdr);
  const regenMult = 1 / Math.max(0.65, 1 - safeRegen / BLDG_REGEN_REF_PER_MIN);
  return hp * bdrMult * regenMult;
}

function defenseMechSuffix(bdr = 0, regenPerMin = 0): string {
  const parts: string[] = [];
  const safeBdr = clampBonusDamageResistance(bdr);
  if (safeBdr > 0) parts.push(`额外伤 −${Number((safeBdr * 100).toFixed(1))}%`);
  if (Number.isFinite(regenPerMin) && regenPerMin > 0) parts.push(`自愈 ${fmtTrim(regenPerMin, 1)} HP/分`);
  return parts.length ? ` / ${parts.join(' / ')}` : '';
}

/** Avoids trees.json row=0 misclassifying Sicilian Donjon (1665) as Dark Age; strictly gates 1251/1806 at age 3. */
export function effectiveBuildingAge(b: Pick<Building, 'id' | 'age'>, civ: string, trees: Trees): number {
  return b.id === 1665 ? 2 : buildingAge(b, civ, trees);
}

/** Computes garrison projectile stats for a defensive building across its owning civs (reused by Malay Harbor 1189). */
export function garrisonArrowsFor(ctx: CivEvalContext, b: Building, age: EvalAge): Record<string, BuildingGarrisonArrowEntry> {
  const bCtx = { core: ctx.core, trees: ctx.trees };
  const out: Record<string, BuildingGarrisonArrowEntry> = {};
  for (const civ of b.civs) {
    if (effectiveBuildingAge(b, civ, ctx.trees) > age) continue;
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
  const avail = buildingSimTechs(simCtx, b, civ).filter((x) => militaryTechAge(civ, x.t.id, x.t.age) <= age);
  const S = simulateBuilding(simCtx, b, civ, age, new Set(avail.map((x) => x.t.id)));
  const arrows = garrisonArrowsFor(ctx, b, age)[civ];
  return {
    hp: S.hp,
    atk: S.atk,
    rng: S.rng,
    ma: S.ma,
    pa: S.pa,
    bdr: clampBonusDamageResistance(S.bdr),
    regenPerMin: Number.isFinite(S.regenPerMin) && S.regenPerMin > 0 ? S.regenPerMin : 0,
    baseProj: arrows?.baseProjectiles ?? 0,
    maxProj: arrows?.maxProjectiles ?? 0,
  };
}

export function evaluateDefenseAxis(ctx: CivEvalContext, simCtx: SimContext, age: EvalAge, goldState: GoldState = 'full'): Record<string, DefenseAxisEvidence> {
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

  const rankIfAvailable = (b: Building, useGarrison: boolean): BuildingCivRankRow[] => {
    if (!b.civs.some((civ) => effectiveBuildingAge(b, civ, ctx.trees) <= age)) return [];
    const res = useGarrison
      ? buildBuildingCivRank(bCtx, b, age, { status: 'ready', byCiv: garrisonArrowsFor(ctx, b, age) })
      : buildBuildingCivRank(bCtx, b, age);
    return res.rows.filter((r) => effectiveBuildingAge(b, r.civ, ctx.trees) <= age);
  };

  const rCastleRows = rankIfAvailable(bCastle, true);
  const rKeepRows = rankIfAvailable(bKeep, true);
  const rGuardRows = rankIfAvailable(bGuard, true);
  const rWatchRows = rankIfAvailable(bWatch, true);
  const rBBTRows = goldState === 'none' ? [] : rankIfAvailable(bBBT, false);
  const rFWallRows = rankIfAvailable(bFWall, false);
  const rSWallRows = rankIfAvailable(bSWall, false);
  const rTCRows = rankIfAvailable(bTC, true);

  const toMap = (rows: readonly BuildingCivRankRow[]) => new Map(rows.map((x) => [x.civ, x]));
  const mCastle = toMap(rCastleRows);
  const mKeep = toMap(rKeepRows);
  const mGuard = toMap(rGuardRows);
  const mWatch = toMap(rWatchRows);
  const mBBT = toMap(rBBTRows);
  const mFWall = toMap(rFWallRows);
  const mSWall = toMap(rSWallRows);
  const mTC = toMap(rTCRows);

  const castleP = new Map<string, number>();
  const towerP = new Map<string, number>();
  const bbtP = new Map<string, number>();
  const wallP = new Map<string, number>();
  const tcP = new Map<string, number>();
  const uniqueSimByCiv = new Map<string, { b: Building; sim: UniqueDefSimResult }>();

  for (const c of ctx.civs) {
    const cr = mCastle.get(c.en);
    if (cr) {
      castleP.set(
        c.en,
        (effectiveDefenseHp(cr.hp, cr.bdr, cr.regenPerMin) / 4800) * 0.3 +
          ((cr.atk ?? 0) / 11) * 0.22 +
          ((cr.rng ?? 0) / 11) * 0.22 +
          (((cr.baseProj ?? 5) + 0.5 * (cr.maxProj ?? 21)) / 15.5) * 0.16 +
          (650 / Math.max(350, cr.stone ?? 650)) * 0.1,
      );
    }
    const tr = mKeep.get(c.en) ?? mGuard.get(c.en) ?? mWatch.get(c.en);
    if (tr) {
      towerP.set(
        c.en,
        (effectiveDefenseHp(tr.hp, tr.bdr, tr.regenPerMin) / 2250) * 0.28 +
          ((tr.atk ?? 0) / 11) * 0.26 +
          ((tr.rng ?? 0) / 11) * 0.22 +
          (((tr.baseProj ?? 1) + 0.5 * (tr.maxProj ?? 5)) / 3.5) * 0.24,
      );
    } else if (bDonjon.civs.includes(c.en) && effectiveBuildingAge(bDonjon, c.en, ctx.trees) <= age) {
      const dr = simulateUniqueDefBuilding(ctx, simCtx, bDonjon, c.en, age);
      uniqueSimByCiv.set(c.en, { b: bDonjon, sim: dr });
      towerP.set(
        c.en,
        (effectiveDefenseHp(dr.hp, dr.bdr, dr.regenPerMin) / 2250) * 0.28 +
          (dr.atk / 11) * 0.26 +
          (dr.rng / 11) * 0.22 +
          ((dr.baseProj + 0.5 * dr.maxProj) / 3.5) * 0.24,
      );
    }
    if (bKrepost.civs.includes(c.en) && effectiveBuildingAge(bKrepost, c.en, ctx.trees) <= age) {
      uniqueSimByCiv.set(c.en, { b: bKrepost, sim: simulateUniqueDefBuilding(ctx, simCtx, bKrepost, c.en, age) });
    } else if (bFChurch.civs.includes(c.en) && effectiveBuildingAge(bFChurch, c.en, ctx.trees) <= age) {
      uniqueSimByCiv.set(c.en, { b: bFChurch, sim: simulateUniqueDefBuilding(ctx, simCtx, bFChurch, c.en, age) });
    }
    const br = mBBT.get(c.en);
    if (br) bbtP.set(c.en, (effectiveDefenseHp(br.hp, br.bdr, br.regenPerMin) / 2220) * 0.35 + ((br.rng ?? 8) / 11) * 0.45 + ((br.atk ?? 120) / 120) * 0.2);
    const wr = mFWall.get(c.en) ?? mSWall.get(c.en);
    if (wr) wallP.set(c.en, (effectiveDefenseHp(wr.hp, wr.bdr, wr.regenPerMin) / 3000) * 0.7 + ((wr.ma + wr.pa) / 24) * 0.3);
    const tcr = mTC.get(c.en);
    if (tcr) {
      tcP.set(
        c.en,
        (effectiveDefenseHp(tcr.hp, tcr.bdr, tcr.regenPerMin) / 2400) * 0.4 +
          ((tcr.rng ?? 6) / 6) * 0.25 +
          ((tcr.gar ?? 15) / 15) * 0.15 +
          ((tcr.maxProj ?? 10) / 10) * 0.2,
      );
    }
  }

  const distCastle = [...castleP.values()].sort((a, b) => a - b);
  const maxCastle = distCastle[distCastle.length - 1] ?? 1;
  const distTower = [...towerP.values()].sort((a, b) => a - b);
  const distBBT = [...bbtP.values()].sort((a, b) => a - b);
  const distWall = [...wallP.values()].sort((a, b) => a - b);
  const distTC = [...tcP.values()].sort((a, b) => a - b);
  const stdDefTechs = DEF_TECH_IDS.filter((id) => (ctx.core.techById[id]?.age ?? 99) <= age);

  const out: Record<string, DefenseAxisEvidence> = {};
  for (const c of ctx.civs) {
    const st = civStatus(ctx.trees, c.en);
    const ownedDefCount = DEF_TECH_IDS.filter((id) => {
      const t = ctx.core.techById[id];
      return st['t' + id] === 1 && !!t && militaryTechAge(c.en, id, t.age) <= age;
    }).length;
    const cVal = castleP.get(c.en);
    const scCastle =
      cVal !== undefined
        ? 2.0 + 8.0 * (0.4 * evalRankPercentile(cVal, distCastle) + 0.6 * evalClamp((cVal / Math.max(1e-6, maxCastle) - 0.55) / 0.45, 0, 1))
        : 0;
    const scTower = towerP.has(c.en) ? 1.5 + 8.5 * evalRankPercentile(towerP.get(c.en)!, distTower) : 0;
    const scWall = wallP.has(c.en) ? 2.5 + 7.5 * evalRankPercentile(wallP.get(c.en)!, distWall) : 0;
    const scTC = tcP.has(c.en) ? 2.0 + 8.0 * evalRankPercentile(tcP.get(c.en)!, distTC) : 0;
    const scTech = stdDefTechs.length > 0 ? Math.min(10, (ownedDefCount / stdDefTechs.length) * 10) : 0;
    const hasUniqueDef = UNIQUE_DEF_BLDG_IDS.some((id) => {
      const ub = ctx.core.buildingById[id];
      return !!ub && ub.civs.includes(c.en) && effectiveBuildingAge(ub, c.en, ctx.trees) <= age;
    });

    let score: number;
    if (age === 4) {
      const nonBbtBase = 0.9 * (0.28 * scCastle + 0.3 * scTower + 0.16 * scWall + 0.1 * scTC + 0.16 * scTech) + (hasUniqueDef ? 0.55 : 0);
      const bbtBonus = goldState === 'none' || !bbtP.has(c.en) ? 0 : 0.45 + 0.35 * evalRankPercentile(bbtP.get(c.en)!, distBBT);
      score = evalRound1(nonBbtBase + bbtBonus);
    } else if (age === 3) {
      score = evalRound1(0.35 * scCastle + 0.25 * scTower + 0.16 * scWall + 0.1 * scTC + 0.14 * scTech + (hasUniqueDef ? 0.65 : 0));
    } else {
      score = evalRound1(0.4 * scTower + 0.28 * scWall + 0.24 * scTC + 0.08 * scTech + (hasUniqueDef ? 0.85 : 0));
    }

    const lines: EvalEvidenceLine[] = [];
    const cr = mCastle.get(c.en);
    if (cr) {
      const crHpRank = rCastleRows.filter((x) => x.hp > cr.hp + 1e-6).length + 1;
      lines.push({
        id: 82,
        zh: bCastle.zh,
        summary: `${Math.round(cr.hp)} HP 全站 #${crHpRank}/${rCastleRows.length} / ${cr.atk ?? 0} 攻 / ${cr.rng ?? 0} 射程 / 基础 ${cr.baseProj ?? 0} 箭（最大 ${cr.maxProj ?? 0} 箭）${defenseMechSuffix(cr.bdr, cr.regenPerMin)}`,
      });
    }
    const udef = uniqueSimByCiv.get(c.en);
    if (udef) {
      lines.push({
        id: udef.b.id,
        zh: udef.b.zh,
        summary: `${Math.round(udef.sim.hp)} HP / ${udef.sim.atk} 攻 / ${udef.sim.rng} 射程 / 基础 ${udef.sim.baseProj} 箭（最大 ${udef.sim.maxProj} 箭）${defenseMechSuffix(udef.sim.bdr, udef.sim.regenPerMin)}`,
      });
    }
    const towerPair: [Building, BuildingCivRankRow] | null = mKeep.has(c.en)
      ? [bKeep, mKeep.get(c.en)!]
      : mGuard.has(c.en)
        ? [bGuard, mGuard.get(c.en)!]
        : mWatch.has(c.en)
          ? [bWatch, mWatch.get(c.en)!]
          : null;
    if (towerPair) {
      const [tb, tr] = towerPair;
      lines.push({
        id: tb.id,
        zh: tb.zh,
        summary: `${Math.round(tr.hp)} HP / ${tr.atk ?? 0} 攻 / ${tr.rng ?? 0} 射程 / 基础 ${tr.baseProj ?? 0} 箭（最大 ${tr.maxProj ?? 0} 箭）${defenseMechSuffix(tr.bdr, tr.regenPerMin)}`,
      });
    }
    const br = mBBT.get(c.en);
    if (br) {
      lines.push({
        id: bBBT.id,
        zh: bBBT.zh,
        summary: `${Math.round(br.hp)} HP / ${br.atk ?? 0} 攻 / ${br.rng ?? 0} 射程${defenseMechSuffix(br.bdr, br.regenPerMin)}`,
      });
    }
    const wr = mFWall.get(c.en) ?? mSWall.get(c.en);
    if (wr) {
      const wb = mFWall.has(c.en) ? bFWall : bSWall;
      lines.push({
        id: wb.id,
        zh: wb.zh,
        summary: `${Math.round(wr.hp)} HP / ${Math.round(wr.ma)}/${Math.round(wr.pa)} 甲${defenseMechSuffix(wr.bdr, wr.regenPerMin)}`,
      });
    }
    const tcr = mTC.get(c.en);
    if (age === 2 && tcr) {
      lines.push({
        id: bTC.id,
        zh: bTC.zh,
        summary: `${Math.round(tcr.hp)} HP / ${tcr.atk ?? 0} 攻 / ${tcr.rng ?? 0} 射程 / 最大 ${tcr.maxProj ?? 0} 箭${defenseMechSuffix(tcr.bdr, tcr.regenPerMin)}`,
      });
    }

    const techDenom = Math.max(stdDefTechs.length, ownedDefCount);
    const bonuses: string[] = [`持有 ${ownedDefCount}/${techDenom} 项防御与投射科技`];
    for (const line of c.bon) {
      if (DEF_BON_RE.test(line) && bonuses.length < 4) bonuses.push(line);
    }

    const gaps: string[] = [];
    if (age === 2) {
      if (!mSWall.has(c.en)) gaps.push('缺石墙');
      if (!mWatch.has(c.en) && !bDonjon.civs.includes(c.en)) gaps.push('缺瞭望箭塔');
      if (st['t199'] !== 1) gaps.push('缺箭羽');
    } else if (age === 3) {
      if (!mGuard.has(c.en) && !bDonjon.civs.includes(c.en)) gaps.push('缺警戒箭塔');
      if (!mFWall.has(c.en)) gaps.push(mSWall.has(c.en) ? '缺垛墙' : '缺石墙与垛墙');
      if (st['t50'] !== 1) gaps.push('缺石工术');
      if (st['t322'] !== 1) gaps.push('缺近射孔');
      if (st['t93'] !== 1) gaps.push('缺弹道学');
      if (st['t200'] !== 1) gaps.push('缺锥子箭');
    } else {
      if (goldState === 'none') {
        if (bBBT.civs.includes(c.en)) gaps.push('炮塔需消耗黄金，后期缺金态已剔除');
      } else if (!br) {
        gaps.push('缺炮塔');
      }
      if (!mKeep.has(c.en) && !bDonjon.civs.includes(c.en)) gaps.push('缺大型箭塔');
      if (!mFWall.has(c.en)) gaps.push(mSWall.has(c.en) ? '缺垛墙' : '缺石墙与垛墙');
      if (st['t51'] !== 1) gaps.push('缺建筑学');
      if (st['t608'] !== 1) gaps.push('缺射箭槽');
      if (st['t379'] !== 1) gaps.push('缺围墙');
      if (st['t201'] !== 1) gaps.push('缺护腕');
    }

    const rowUnmodeled = (row: BuildingCivRankRow | undefined): string[] =>
      (row?.tags ?? [])
        .filter((t) => t.startsWith('未计入：'))
        .map((t) => t.replace(/^未计入：/, ''))
        .filter((label) => {
          if (row && row.bdr > 0 && label.startsWith('受额外伤害减少 · ')) return false;
          if (row && row.regenPerMin > 0 && /^每分钟回复\s+[\d.]+\s+生命\s*·\s*/.test(label)) return false;
          return true;
        });
    const unmodeled = [...new Set([...rowUnmodeled(cr), ...rowUnmodeled(br), ...rowUnmodeled(towerPair?.[1]), ...rowUnmodeled(tcr)])];
    out[c.en] = { score, status: 'ok', lines: lines.slice(0, 4), bonuses, gaps: gaps.slice(0, 5), unmodeled: unmodeled.slice(0, 3) };
  }
  return out;
}
