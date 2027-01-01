/**
 * 黑森林窄口专题 168 组（56 国 × 3 时代）代表兵种派生与零偷注纯战斗科技混编深链（issue 2781）。
 * 只读复用 mixedCombatTechs.ts 既有导出，严禁直接静态导入 productionToDuel / unitBlast / unitAoeProfile / secondaryProjectileModel / civFormations / sim2d。
 */
import type { Core } from '../data';
import { militaryTechAge } from './availabilityAge';
import { DAT } from './datEffects';
import { isDuelExcludedUnit } from './gameIds';
import {
  collectFieldMixedTechOptions,
  selectEraMixedCombatTechIds,
  type MixedFieldUnitEntry,
  type MixedTechOption,
} from './mixedCombatTechs';
import { MIXED_RULE } from './mixedFight';
import { prereqChain } from './prereq';
import { makeSimContext, simTechs, type SimContext } from './simulator';
import { isBfChokeLandUnit, keepHighestUsableTier } from './strategyBlackForestChokeFirepower';
import { unitUsableInAge } from './strategyMatrixHelpers';
import { buildStrategyMixedDuelPendingBHref } from './strategyMixLink';
import type { StrategyAge } from './strategyRoute';
import type { Trees, Unit } from './types';
import { resolveUnitOrForm } from './unitForm';

const NON_COMBAT_OR_ANTI_BUILDING_ONLY_IDS = new Set([83, 293, 125, 775, 128, 204, 440, 1263, 1105, 331, 1942]);
const CASTLE_RAM_IDS = new Set([1258, 1744, 422, 548]);
const IMP_RAM_IDS = new Set([548, 1746]);
const AGE_SHORT_ZH: Readonly<Record<StrategyAge, string>> = { 1: '黑暗', 2: '封建', 3: '城堡', 4: '帝王' };

export interface BfChokeMixRowSpec {
  readonly unitId: number;
  readonly unitZh: string;
  readonly qty: number;
}

export interface BfChokeMixPlan {
  readonly ok: true;
  readonly civ: string;
  readonly age: StrategyAge;
  readonly rows: readonly BfChokeMixRowSpec[];
  readonly techIds: readonly number[];
  readonly totalQty: number;
  readonly href: string;
  readonly previewText: string;
}

export interface BfChokeMixError {
  readonly ok: false;
  readonly reason: string;
}

export type BfChokeMixResult = BfChokeMixPlan | BfChokeMixError;

const EPS = 1e-9;

function dedupeByEnMinId(units: readonly Unit[]): Unit[] {
  const byEn = new Map<string, Unit>();
  for (const u of units) {
    const prev = byEn.get(u.en);
    if (!prev || u.id < prev.id) byEn.set(u.en, u);
  }
  return [...byEn.values()].sort((a, b) => a.id - b.id);
}

/** 合法参战候选池：陆战、非海军、非限训/非战斗/自爆/攻城塔/纯拆建、同名孪生取小 ID、沿 from_ 去前阶。 */
export function collectEligibleBfChokeFighters(core: Core, trees: Trees, civ: string, age: StrategyAge): Unit[] {
  const raw = core.units.filter(
    (u) =>
      isBfChokeLandUnit(u) &&
      !isDuelExcludedUnit(u.id) &&
      !NON_COMBAT_OR_ANTI_BUILDING_ONLY_IDS.has(u.id) &&
      u.trainLimit === undefined &&
      unitUsableInAge(core, trees, civ, u.id, age) &&
      u.rof > 0 &&
      u.atks.some(([, v]) => v > 0) &&
      (u.collisionRadiusX ?? 0) > 0 &&
      (u.collisionRadiusY ?? 0) > 0,
  );
  return keepHighestUsableTier(core, dedupeByEnMinId(raw));
}

function isHeavyMidRowUnit(u: Unit): boolean {
  return u.cls.includes(20) || u.cls.includes(5) || u.zh.includes('战车');
}

function pickFirstId(pool: readonly Unit[], ids: readonly number[]): Unit | undefined {
  for (const id of ids) {
    const hit = pool.find((u) => u.id === id);
    if (hit) return hit;
  }
  return undefined;
}

function hasHandCannonOrScorpionUniqueBoost(core: Core, trees: Trees, civ: string, age: StrategyAge, uid: number): boolean {
  for (const t of core.techs) {
    if (t.type !== 'UniqueTech' || !t.civs.includes(civ) || militaryTechAge(civ, t.id, t.age) > age) continue;
    const dt = DAT.techs[t.en];
    if (dt?.rules.some((r) => !r.b && r.t.includes(uid) && r.fx.some((f) => f.s === 'rng' || f.s === 'atk' || f.s === 'rof' || f.s === 'acc'))) {
      return true;
    }
    if (dt?.eco.some((e) => (e.a === 102 || e.a === 22) && Array.isArray(e.t) && e.t.includes(uid))) return true;
    if (DAT.projectilePassThrough?.[t.en]?.units.includes(uid)) return true;
  }
  if (uid === 36) {
    for (const b of DAT.civs[civ]?.bonus ?? []) {
      if (b.age > age) continue;
      if (b.rules.some((r) => !r.b && r.t.includes(uid) && r.fx.some((f) => f.s === 'atk' || f.s === 'rng' || f.s === 'rof'))) {
        return true;
      }
    }
    for (const t of core.techs) {
      if (!t.civs.includes(civ) || militaryTechAge(civ, t.id, t.age) > age) continue;
      const g = DAT.projectileGuidance?.[t.en];
      if (g && (g.tracking || g.speed) && g.units.includes(uid)) return true;
    }
  }
  if (uid === 542) {
    const teamRng = DAT.civs[civ]?.team?.rules?.some((r) => !r.b && r.t.includes(uid) && r.fx.some((f) => f.s === 'rng'));
    if (teamRng) return true;
  }
  void trees;
  return false;
}

function hasScorpionTeamRangeAndVolleyBoost(core: Core, civ: string, age: StrategyAge, uid: number): boolean {
  const teamRng = Boolean(
    DAT.civs[civ]?.team?.rules?.some((r) => !r.b && r.t.includes(uid) && r.fx.some((f) => f.s === 'rng')),
  );
  if (!teamRng) return false;
  return core.techs.some(
    (t) =>
      t.type === 'UniqueTech' &&
      t.civs.includes(civ) &&
      militaryTechAge(civ, t.id, t.age) <= age &&
      Boolean(DAT.techs[t.en]?.eco.some((e) => e.a === 102 && e.op === 'add' && e.v > 0 && Array.isArray(e.t) && e.t.includes(uid))),
  );
}

function hasUniqueTechPassThrough(core: Core, civ: string, age: StrategyAge, uid: number): boolean {
  return core.techs.some(
    (t) =>
      t.type === 'UniqueTech' &&
      t.civs.includes(civ) &&
      militaryTechAge(civ, t.id, t.age) <= age &&
      Boolean(DAT.projectilePassThrough?.[t.en]?.units.includes(uid)),
  );
}

function hasUniqueTechRangeBoost(core: Core, civ: string, age: StrategyAge, uid: number): boolean {
  return core.techs.some(
    (t) =>
      t.type === 'UniqueTech' &&
      t.civs.includes(civ) &&
      militaryTechAge(civ, t.id, t.age) <= age &&
      Boolean(DAT.techs[t.en]?.rules.some((r) => !r.b && r.t.includes(uid) && r.fx.some((f) => f.s === 'rng'))),
  );
}

function castleC1Tier(u: Unit): number | null {
  if (!u.cls.includes(19)) return null;
  if ((u.blast ?? 0) >= 0.5 - EPS) return 1;
  if (u.cls.includes(20)) return 2;
  if (u.projectilePassThrough) return 3;
  if (u.cls.includes(23)) return 4;
  if ((u.totalProjectiles ?? 1) > 1) return 5;
  return null;
}

function castleC2Sort(a: Unit, b: Unit): number {
  const castleA = a.b === 82 ? 0 : a.b === 87 ? 1 : 2;
  const castleB = b.b === 82 ? 0 : b.b === 87 ? 1 : 2;
  if (castleA !== castleB) return castleA - castleB;
  const rng4A = a.rng >= 4 ? 0 : 1;
  const rng4B = b.rng >= 4 ? 0 : 1;
  if (rng4A !== rng4B) return rng4A - rng4B;
  return b.rng - a.rng || a.id - b.id;
}

function impTier1Rank(core: Core, civ: string, age: StrategyAge, u: Unit): number | null {
  if (!u.cls.includes(19)) return null;
  if ((u.blast ?? 0) >= 0.5 - EPS) return 1;
  if (u.cls.includes(20)) return 2;
  if ((u.blast ?? 0) > EPS) return 3;
  if (u.projectilePassThrough) return 4;
  if ((u.totalProjectiles ?? 1) > 1) return 5;
  if (u.cls.includes(23)) return 6;
  if (hasUniqueTechPassThrough(core, civ, age, u.id)) return 7;
  // 必须同时检查弓兵类 cls=15 与射程 >= 6，防止法兰克/马里近战投掷独兵误占 Tier 1。
  if (u.cls.includes(15) && u.rng >= 6) return 8;
  return null;
}

function selectRepresentativeRows(core: Core, trees: Trees, civ: string, age: StrategyAge, pool: readonly Unit[]): BfChokeMixRowSpec[] {
  const push = (out: BfChokeMixRowSpec[], u: Unit | undefined, qty: number) => {
    if (!u || out.some((r) => r.unitId === u.id)) return;
    out.push({ unitId: u.id, unitZh: u.zh, qty });
  };

  if (age === 2) {
    const out: BfChokeMixRowSpec[] = [];
    push(out, pickFirstId(pool, [358, 93]), 10);
    push(out, pickFirstId(pool, [4, 7]), 10);
    return out;
  }

  if (age === 3) {
    const out: BfChokeMixRowSpec[] = [];
    const front = pickFirstId(pool, [359, 358]);
    if (front) push(out, front, 12);
    else {
      const camelOrSpear = pickFirstId(pool, [329, 93]);
      push(out, camelOrSpear, 8);
    }
    const back = pickFirstId(pool, [1904, 280]);
    const usedIds = new Set([out[0]?.unitId, back?.id].filter((x): x is number => x !== undefined));
    const midCands = pool.filter((u) => !usedIds.has(u.id) && !CASTLE_RAM_IDS.has(u.id) && u.rng > 1);

    let mid: Unit | undefined;
    const c1 = midCands
      .map((u) => ({ u, tier: castleC1Tier(u) }))
      .filter((x): x is { u: Unit; tier: number } => x.tier !== null)
      .sort((a, b) => a.tier - b.tier || b.u.rng - a.u.rng || a.u.id - b.u.id);
    if (c1[0]) mid = c1[0].u;
    if (!mid) {
      const c2 = midCands.filter((u) => u.cls.includes(19)).sort(castleC2Sort);
      if (c2[0]) mid = c2[0];
    }
    if (!mid) mid = pickFirstId(midCands, [474, 873, 185, 5]);
    if (!mid) mid = pickFirstId(midCands, [24, 39, 279, 7, 6]);
    if (!mid) mid = [...midCands].sort((a, b) => b.rng - a.rng || a.id - b.id)[0];

    if (mid) push(out, mid, isHeavyMidRowUnit(mid) ? 4 : 8);
    if (back) push(out, back, 4);
    return out;
  }

  // 帝王时代（age = 4）：先定 Row 1 前排与 Row 3 核心后排攻城，再选 Row 2 中排/副炮火。
  const row1Pick: { u: Unit | undefined; qty: number } = (() => {
    const halb = pickFirstId(pool, [359]);
    if (halb) return { u: halb, qty: 16 };
    const lightCav = pickFirstId(pool, [1707, 441]);
    if (lightCav) return { u: lightCav, qty: 10 };
    const camel = pickFirstId(pool, [330]);
    if (camel) return { u: camel, qty: 10 };
    const inf = pickFirstId(pool, [567, 2587]);
    if (inf) return { u: inf, qty: 16 };
    return { u: pickFirstId(pool, [358, 93]), qty: 16 };
  })();

  const hasBoostedBbc = pool.some((u) => u.id === 36) && hasHandCannonOrScorpionUniqueBoost(core, trees, civ, age, 36);
  const hasTeamVolleyScorp = pool.some((u) => u.id === 542) && hasScorpionTeamRangeAndVolleyBoost(core, civ, age, 542);
  const row3Pick: { u: Unit | undefined; qty: number } = (() => {
    const so = pickFirstId(pool, [588]);
    if (so) return { u: so, qty: 4 };
    const hrc = pickFirstId(pool, [1907]);
    if (hrc) return { u: hrc, qty: 4 };
    const houf = pickFirstId(pool, [1709]);
    if (houf) return { u: houf, qty: 3 };
    if (hasBoostedBbc) return { u: pickFirstId(pool, [36]), qty: 3 };
    if (hasTeamVolleyScorp) return { u: pickFirstId(pool, [542]), qty: 6 };
    const onager = pickFirstId(pool, [550]);
    if (onager) return { u: onager, qty: 4 };
    return { u: pickFirstId(pool, [280]), qty: 4 };
  })();

  const usedIds = new Set([row1Pick.u?.id, row3Pick.u?.id].filter((x): x is number => x !== undefined));
  const midCands = pool.filter((u) => !usedIds.has(u.id) && !IMP_RAM_IDS.has(u.id) && u.rng > 1);

  let mid: Unit | undefined;
  const t1 = midCands
    .map((u) => ({ u, tier: impTier1Rank(core, civ, age, u) }))
    .filter((x): x is { u: Unit; tier: number } => x.tier !== null)
    .sort((a, b) => a.tier - b.tier || b.u.rng - a.u.rng || a.u.id - b.u.id);
  if (t1[0]) mid = t1[0].u;

  if (!mid) {
    const t2Hc = midCands.find((u) => u.id === 5 && hasHandCannonOrScorpionUniqueBoost(core, trees, civ, age, 5));
    const t2Scorp = midCands.find((u) => u.id === 542 && hasHandCannonOrScorpionUniqueBoost(core, trees, civ, age, 542));
    const t2Slinger = midCands.find((u) => u.id === 185);
    const t2Mangudai = midCands.find((u) => u.id === 561);
    const t2Hca = midCands.find((u) => u.id === 474 && hasUniqueTechRangeBoost(core, civ, age, 474));
    const t2SouthAsia = pickFirstId(midCands, [1761, 875]);
    mid = t2Hc ?? t2Scorp ?? t2Slinger ?? t2Mangudai ?? t2Hca ?? t2SouthAsia;
  }
  if (!mid) mid = pickFirstId(midCands, [36, 542]);
  if (!mid) mid = pickFirstId(midCands, [492, 474, 5]);
  if (!mid) mid = [...midCands].sort((a, b) => b.rng - a.rng || a.id - b.id)[0];

  const out: BfChokeMixRowSpec[] = [];
  if (row1Pick.u) push(out, row1Pick.u, row1Pick.qty);
  if (mid) {
    const qty = [36, 1709, 1923].includes(mid.id) ? 3 : isHeavyMidRowUnit(mid) ? 6 : 10;
    push(out, mid, qty);
  }
  if (row3Pick.u) push(out, row3Pick.u, row3Pick.qty);
  return out;
}

function hasNonBtNumericCombatEffect(
  ctx: SimContext,
  civ: string,
  resolvedRows: readonly MixedFieldUnitEntry[],
  opt: MixedTechOption,
): boolean {
  for (const rowIdx of opt.rows) {
    const u = resolvedRows[rowIdx]?.unit;
    if (!u) continue;
    const hit = simTechs(ctx, u, civ).find((s) => s.t.id === opt.t.id);
    if (hit?.ef?.some((e) => e.s !== 'bt')) return true;
  }
  return false;
}

function isPureCombatMixedTechOption(
  ctx: SimContext,
  civ: string,
  resolvedRows: readonly MixedFieldUnitEntry[],
  opt: MixedTechOption,
): boolean {
  return Boolean(
    opt.ballistics ||
    opt.trample ||
    opt.rangedSplash ||
    opt.passThrough ||
    opt.unmodeled ||
    hasNonBtNumericCombatEffect(ctx, civ, resolvedRows, opt),
  );
}

/** 单源预览文本（卡底与 duel-mix 工具链接逐字同源，严格 <= 64 字符）。 */
export function formatBfChokeMixPreviewText(
  rows: readonly BfChokeMixRowSpec[],
  age: StrategyAge,
  techCount: number,
): string {
  const rowText = rows.map((r) => `${r.unitZh} ×${r.qty}`).join(' ');
  return `己方 ${rowText} 含${AGE_SHORT_ZH[age]}战斗科技 ${techCount} 项 固定 4 格窄口，另选 B 方`;
}

/** 构造指定文明与时代的黑森林窄口纯单方混编深链与预览（零偷注纯战斗科技）。 */
export function buildBfChokeMixPlan(
  core: Core,
  trees: Trees,
  civ: string,
  age: StrategyAge,
  sources: Parameters<typeof buildStrategyMixedDuelPendingBHref>[1],
): BfChokeMixResult {
  try {
    const pool = collectEligibleBfChokeFighters(core, trees, civ, age);
    const rows = selectRepresentativeRows(core, trees, civ, age, pool);
    if (rows.length === 0) {
      return { ok: false, reason: '暂时无法带入这支队伍，请重新选择文明或时代。' };
    }
    const ctx = makeSimContext(core.techs, trees);
    const resolvedRows: MixedFieldUnitEntry[] = rows.map((r) => {
      const resolved = resolveUnitOrForm(core.units, core.unitById, r.unitId);
      return { unit: resolved?.unit, owner: resolved?.owner };
    });
    const candidates = collectFieldMixedTechOptions({ ctx, civ, age, rows: resolvedRows });
    const pureOptions = [...candidates.values()].filter((opt) =>
      isPureCombatMixedTechOption(ctx, civ, resolvedRows, opt),
    );
    const selectedSet = new Set(selectEraMixedCombatTechIds(pureOptions, civ, age));
    // 闭环补入候选池内且当时代可用的前置科技，避免缺少前置触发校验警告。
    for (const tid of [...selectedSet]) {
      const tech = core.techById[tid];
      if (!tech) continue;
      for (const pre of prereqChain(tech, core.techById)) {
        if (candidates.has(pre.id) && militaryTechAge(civ, pre.id, pre.age) <= age) {
          selectedSet.add(pre.id);
        }
      }
    }
    const techIds = [...selectedSet].sort((a, b) => a - b);
    const href = buildStrategyMixedDuelPendingBHref(
      {
        rule: MIXED_RULE,
        terrain: 'chokepoint',
        a: {
          civ,
          age: String(age) as '2' | '3' | '4',
          techs: techIds.map(String),
          rows: rows.map((r) => ({ uid: String(r.unitId), qty: String(r.qty) })),
        },
      },
      sources,
    );
    const totalQty = rows.reduce((s, r) => s + r.qty, 0);
    return {
      ok: true,
      civ,
      age,
      rows,
      techIds,
      totalQty,
      href,
      previewText: formatBfChokeMixPreviewText(rows, age, techIds.length),
    };
  } catch {
    return { ok: false, reason: '暂时无法带入这支队伍，请重新选择文明或时代。' };
  }
}
