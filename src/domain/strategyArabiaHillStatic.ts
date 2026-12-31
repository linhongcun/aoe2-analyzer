/**
 * 阿拉伯高地控坡 56 国确定性静态伤害与 HTK 纯领域引擎（issue 2682）。
 * 严禁引入 sim2d/index.ts、engine.ts、runSim2d、React、features 或 mapModels JSON。
 */
import { civs, type Core } from '../data';
import { hitCount } from './damageCore';
import { DAT, resolveCivElevationModifiers } from './datEffects';
import { fighterCanAttack, fighterFrom } from './duelFighter';
import { damagePerHitWithElevation, resolveSecondaryVolley } from './secondaryProjectileModel';
import { resolveDuelSelection } from './duelSideContract';
import { applicableTrainingTechs } from './duelTrainingCost';
import { TECH_EFFECTS } from './effects';
import { createElevationContext } from './sim2d/battleEnv';
import { applyEffects, makeSimContext, simTechs, simulate, type SimContext } from './simulator';
import type { ResolvedEvidenceDetail } from './strategyEvidence';
import { techUsableInAge, unitUsableInAge } from './strategyMatrixHelpers';
import type { StrategyAge } from './strategyRoute';
import type { StatSet, Trees, Unit } from './types';

export type HillStaticTechTier = 'full' | 'none';
export const HILL_NEUTRAL_TARGET_CIV = 'Chinese';
const STANDARD_COMBAT_TECH_CHECKS = [875, 436, 377, 907] as const;
const THUMB_RING_TECH_ID = 437;
const BALLISTICS_TECH_ID = 93;
const MANGONEL_UNIT_ID = 280;
const ROCKET_CART_UNIT_ID = 1904;
const RAM_UNIT_ID = 1258;
const ARMORED_ELEPHANT_UNIT_ID = 1744;
const XBOW_UNIT_ID = 24;
const CAV_ARCHER_UNIT_ID = 39;

export interface NeutralTargetCheckResult {
  readonly neutral: boolean;
  readonly reason: string | null;
}

export interface ArabiaHillStaticRow {
  readonly civEn: string;
  readonly civZh: string;
  readonly py?: string;
  readonly pyi?: string;
  readonly highDmgMul: number;
  readonly highDefMul: number;
  readonly lowDefMul: number;
  readonly hasUnit: boolean;
  readonly dmgHigh: number | null;
  readonly htkHigh: number | null;
  readonly dmgBackHigh: number | null;
  readonly htkBackHigh: number | null;
  readonly selfHp: number | null;
  readonly selfRange: number | null;
  readonly selfRof: number | null;
  readonly selfMa: number | null;
  readonly selfPa: number | null;
  readonly hasXbowCastle: boolean;
  readonly hasCavArcherCastle: boolean;
  readonly hasThumbRingCastle: boolean;
  readonly hasBallisticsCastle: boolean;
  readonly antiRangedSiegeLabel: string;
  readonly ramLabel: string;
}

export interface ArabiaHillStatic56Result {
  readonly unit: Unit | null;
  readonly age: StrategyAge;
  readonly techTier: HillStaticTechTier;
  readonly targetCheck: NeutralTargetCheckResult;
  readonly canAttack: boolean;
  readonly isRanged: boolean;
  readonly baselineDmgHigh: number | null;
  readonly baselineHtkHigh: number | null;
  readonly baselineDmgBackHigh: number | null;
  readonly baselineHtkBackHigh: number | null;
  readonly targetHp: number | null;
  readonly usableCount: number;
  readonly rows: readonly ArabiaHillStaticRow[];
}

/** 纯 civ-less 白板求值（保留通用时代被动并叠加标准非独特科技，避免空的 trees.t[''] 吞掉科技）。 */
function computeVanillaFighterStats(
  core: Core,
  simCtx: SimContext,
  unit: Unit,
  age: StrategyAge,
  standardTechIds: Iterable<number>,
): StatSet {
  const st = simulate(simCtx, unit, '', age, new Set(), new Set());
  for (const tid of standardTechIds) {
    const t = core.techById[tid];
    if (!t || t.type === 'UniqueTech') continue;
    const rules = TECH_EFFECTS[t.en];
    if (!rules) continue;
    for (const [pred, fx] of rules) {
      if (pred(unit)) applyEffects(st, fx);
    }
  }
  if (st.rofx !== 1 && st.rofx > 0) {
    st.rof = st.rof / st.rofx;
    st.rofx = 1;
  }
  return st;
}

/** 动态机审 Chinese 在指定 (unitId, age, techTier) 下是否为战斗与造价双零通用标靶。 */
export function checkChineseNeutralTargetStatic(
  core: Core,
  trees: Trees,
  simCtx: SimContext,
  unitId: number,
  age: StrategyAge,
  techTier: HillStaticTechTier,
): NeutralTargetCheckResult {
  const u = core.unitById[unitId];
  if (!u || !unitUsableInAge(core, trees, HILL_NEUTRAL_TARGET_CIV, unitId, age)) {
    return { neutral: false, reason: '此组合尚未核实通用标靶，暂不复验。' };
  }
  if (u.civs.length <= 1) {
    return { neutral: false, reason: '此组合尚未核实通用标靶，暂不复验。' };
  }
  if (resolveCivElevationModifiers(HILL_NEUTRAL_TARGET_CIV, age, []).hasAny) {
    return { neutral: false, reason: '此组合尚未核实通用标靶，暂不复验。' };
  }
  if ((DAT.costDiscounts?.[HILL_NEUTRAL_TARGET_CIV] ?? []).some((d) => d.groups.some((g) => g.units.includes(unitId)))) {
    return { neutral: false, reason: '此组合尚未核实通用标靶，暂不复验。' };
  }
  for (const b of DAT.civs[HILL_NEUTRAL_TARGET_CIV]?.bonus ?? []) {
    if (b.age > age) continue;
    for (const r of b.rules ?? []) {
      if (r.t?.includes(unitId)) {
        return { neutral: false, reason: '此组合尚未核实通用标靶，暂不复验。' };
      }
    }
  }
  if (techTier === 'full') {
    const availB = simTechs(simCtx, u, HILL_NEUTRAL_TARGET_CIV);
    const selB = resolveDuelSelection('c', availB, age, applicableTrainingTechs(simCtx, u, HILL_NEUTRAL_TARGET_CIV, age), HILL_NEUTRAL_TARGET_CIV, u);
    for (const tid of selB) {
      const t = core.techById[tid];
      if (t && t.civs.length === 1 && t.civs[0] === HILL_NEUTRAL_TARGET_CIV) {
        return { neutral: false, reason: '此组合尚未核实通用标靶，暂不复验。' };
      }
    }
    for (const stdTid of STANDARD_COMBAT_TECH_CHECKS) {
      const stdTech = core.techById[stdTid];
      if (!stdTech || stdTech.age > age || techUsableInAge(core, trees, HILL_NEUTRAL_TARGET_CIV, stdTid, age)) continue;
      for (const otherCiv of u.civs) {
        if (!unitUsableInAge(core, trees, otherCiv, unitId, age)) continue;
        const otherAvail = simTechs(simCtx, u, otherCiv);
        if (!otherAvail.some((st) => st.t.id === stdTid)) continue;
        const otherSel = resolveDuelSelection('c', otherAvail, age, applicableTrainingTechs(simCtx, u, otherCiv, age), otherCiv, u);
        if (otherSel.has(stdTid)) {
          return { neutral: false, reason: '此组合尚未核实通用标靶，暂不复验。' };
        }
        break;
      }
    }
  }
  return { neutral: true, reason: null };
}

/** 构造全 56 国确定性居高静态伤害/HTK 结果（独立空文明攻击方对经核验中国标靶）。 */
export function buildArabiaHillStatic56(
  core: Core,
  trees: Trees,
  unitId: number,
  age: StrategyAge,
  techTier: HillStaticTechTier,
): ArabiaHillStatic56Result {
  const unit = core.unitById[unitId] ?? null;
  const simCtx = makeSimContext(core.techs, trees);
  const targetCheck = unit
    ? checkChineseNeutralTargetStatic(core, trees, simCtx, unit.id, age, techTier)
    : { neutral: false, reason: '所选单位不存在，暂不估算单伤与击杀次数。' };

  const selB = unit && targetCheck.neutral && techTier === 'full'
    ? resolveDuelSelection('c', simTechs(simCtx, unit, HILL_NEUTRAL_TARGET_CIV), age, applicableTrainingTechs(simCtx, unit, HILL_NEUTRAL_TARGET_CIV, age), HILL_NEUTRAL_TARGET_CIV, unit)
    : new Set<number>();

  const selectedTechsB = simCtx.techs.filter((t) => selB.has(t.id));
  const statsB = unit && targetCheck.neutral ? simulate(simCtx, unit, HILL_NEUTRAL_TARGET_CIV, age, selB, selB) : null;
  const secB = unit && statsB ? resolveSecondaryVolley(unit, statsB, { civ: HILL_NEUTRAL_TARGET_CIV, age, selectedTechs: selectedTechsB }) : undefined;
  const fB = unit && statsB ? fighterFrom(unit, statsB, secB ? { secondaryVolley: secB } : undefined) : null;
  const vanillaStats = unit && targetCheck.neutral ? computeVanillaFighterStats(core, simCtx, unit, age, selB) : null;
  const secVanillaA = unit && vanillaStats ? resolveSecondaryVolley(unit, vanillaStats, { civ: '', age, selectedTechs: selectedTechsB }) : undefined;
  const fVanillaA = unit && vanillaStats ? fighterFrom(unit, vanillaStats, secVanillaA ? { secondaryVolley: secVanillaA } : undefined) : null;

  const canAttack = Boolean(fVanillaA && fB && fighterCanAttack(fVanillaA) && fighterCanAttack(fB));
  const isRanged = Boolean(unit && (unit.rng ?? 0) > 1);
  const modZero = resolveCivElevationModifiers(HILL_NEUTRAL_TARGET_CIV, age, []);

  let baselineDmgHigh: number | null = null;
  let baselineHtkHigh: number | null = null;
  let baselineDmgBackHigh: number | null = null;
  let baselineHtkBackHigh: number | null = null;

  if (targetCheck.neutral && fVanillaA && fB && canAttack) {
    const baseCtx = createElevationContext({ elevation: 'a', elevationModifiers: { a: modZero, b: modZero } });
    const dAB = damagePerHitWithElevation(fVanillaA, fB, baseCtx.kAB);
    const dBA = damagePerHitWithElevation(fB, fVanillaA, baseCtx.kBA);
    baselineDmgHigh = dAB > 0 && Number.isFinite(dAB) ? dAB : null;
    baselineHtkHigh = baselineDmgHigh !== null ? hitCount(fB.hp, baselineDmgHigh) : null;
    baselineDmgBackHigh = dBA > 0 && Number.isFinite(dBA) ? dBA : null;
    baselineHtkBackHigh = baselineDmgBackHigh !== null ? hitCount(fVanillaA.hp, baselineDmgBackHigh) : null;
  }

  let usableCount = 0;
  const rows: ArabiaHillStaticRow[] = civs.map((c) => {
    const modA = resolveCivElevationModifiers(c.en, age, []);
    const eCtx = createElevationContext({ elevation: 'a', elevationModifiers: { a: modA, b: modZero } });
    const highDmgMul = eCtx.kAB;
    const highDefMul = eCtx.kBA;
    const lowDefMul = 1.25 + modA.highDefenseMod;
    const hasUnit = Boolean(unit && unitUsableInAge(core, trees, c.en, unit.id, age));
    if (hasUnit) usableCount += 1;

    const hasXbowCastle = unitUsableInAge(core, trees, c.en, XBOW_UNIT_ID, 3);
    const hasCavArcherCastle = unitUsableInAge(core, trees, c.en, CAV_ARCHER_UNIT_ID, 3);
    const hasThumbRingCastle = techUsableInAge(core, trees, c.en, THUMB_RING_TECH_ID, 3);
    const hasBallisticsCastle = techUsableInAge(core, trees, c.en, BALLISTICS_TECH_ID, 3);
    const antiRangedSiegeLabel = unitUsableInAge(core, trees, c.en, ROCKET_CART_UNIT_ID, 3)
      ? '火箭推车'
      : unitUsableInAge(core, trees, c.en, MANGONEL_UNIT_ID, 3)
        ? '轻型投石车'
        : '无';
    const ramLabel = unitUsableInAge(core, trees, c.en, ARMORED_ELEPHANT_UNIT_ID, 3)
      ? '装甲战象'
      : unitUsableInAge(core, trees, c.en, RAM_UNIT_ID, 3)
        ? '攻城锤'
        : '无';

    let dmgHigh: number | null = null;
    let htkHigh: number | null = null;
    let dmgBackHigh: number | null = null;
    let htkBackHigh: number | null = null;
    let selfHp: number | null = null;
    let selfRange: number | null = null;
    let selfRof: number | null = null;
    let selfMa: number | null = null;
    let selfPa: number | null = null;

    if (unit && hasUnit && targetCheck.neutral && fB && canAttack) {
      const selA = techTier === 'full'
        ? resolveDuelSelection('c', simTechs(simCtx, unit, c.en), age, applicableTrainingTechs(simCtx, unit, c.en, age), c.en, unit)
        : new Set<number>();
      const sA = simulate(simCtx, unit, c.en, age, selA, selA);
      const selectedTechsA = simCtx.techs.filter((t) => selA.has(t.id));
      const secA = resolveSecondaryVolley(unit, sA, { civ: c.en, age, selectedTechs: selectedTechsA });
      const fA = fighterFrom(unit, sA, secA ? { secondaryVolley: secA } : undefined);
      selfHp = sA.hp;
      selfRange = sA.rng;
      selfRof = sA.rof;
      selfMa = sA.ma;
      selfPa = sA.pa;
      const dAB = damagePerHitWithElevation(fA, fB, highDmgMul);
      const dBA = damagePerHitWithElevation(fB, fA, highDefMul);
      if (dAB > 0 && Number.isFinite(dAB)) {
        dmgHigh = dAB;
        const hits = hitCount(fB.hp, dAB);
        htkHigh = Number.isFinite(hits) && hits > 0 ? hits : null;
      }
      if (dBA > 0 && Number.isFinite(dBA)) {
        dmgBackHigh = dBA;
        const backHits = hitCount(fA.hp, dBA);
        htkBackHigh = Number.isFinite(backHits) && backHits > 0 ? backHits : null;
      }
    }

    return {
      civEn: c.en,
      civZh: c.zh,
      py: c.py,
      pyi: c.pyi,
      highDmgMul,
      highDefMul,
      lowDefMul,
      hasUnit,
      dmgHigh,
      htkHigh,
      dmgBackHigh,
      htkBackHigh,
      selfHp,
      selfRange,
      selfRof,
      selfMa,
      selfPa,
      hasXbowCastle,
      hasCavArcherCastle,
      hasThumbRingCastle,
      hasBallisticsCastle,
      antiRangedSiegeLabel,
      ramLabel,
    };
  });

  return {
    unit,
    age,
    techTier,
    targetCheck,
    canAttack,
    isRanged,
    baselineDmgHigh,
    baselineHtkHigh,
    baselineDmgBackHigh,
    baselineHtkBackHigh,
    targetHp: fB ? fB.hp : null,
    usableCount,
    rows,
  };
}

export function buildArabiaHillStaticEvidence(
  row: ArabiaHillStaticRow,
  unitZh: string,
  hitWord: '发' | '次',
  tradeBlocked: boolean,
): ResolvedEvidenceDetail {
  const geoNote = row.highDefMul < 0.75 ? '（仅居高承伤减免，坡下仍 ×1.25）' : '';
  const staticPart = tradeBlocked
    ? '当前单位、时代或科技条件待修正，暂不输出静态单伤与击杀次数。'
    : !row.hasUnit
      ? `当前条件无${unitZh}。`
      : row.dmgHigh !== null && row.htkHigh !== null
        ? `${unitZh}居高 ${row.dmgHigh.toFixed(2)} 伤 / ${row.htkHigh} ${hitWord}击杀` +
          `${row.dmgBackHigh !== null && row.htkBackHigh !== null ? `，反伤 ${row.dmgBackHigh.toFixed(2)} 伤 / ${row.htkBackHigh} ${hitWord}` : ''}` +
          `${row.selfHp !== null && row.selfMa !== null && row.selfPa !== null ? `（HP ${row.selfHp}，甲 ${row.selfMa}/${row.selfPa}${row.selfRange !== null && row.selfRange > 1 ? `，射程 ${row.selfRange}` : ''}）` : ''}。`
        : '此组合暂未核实通用标靶或无法普攻，仅核对地形倍率。';

  return {
    id: `hill-row:${row.civEn}`,
    subject: `${row.civZh}高地倍率与静态对射`,
    condition: tradeBlocked ? '固有高地倍率（兵种条件待修正）' : `居高对同型标靶静态计算（${unitZh}）`,
    dataBasis: `居高输出 ×${row.highDmgMul.toFixed(2)}，居高承伤 ×${row.highDefMul.toFixed(2)}${geoNote}，坡下承伤 ×${row.lowDefMul.toFixed(2)}；${staticPart}城堡树：弩手${row.hasXbowCastle ? '有' : '无'}、骑射${row.hasCavArcherCastle ? '有' : '无'}、扳指${row.hasThumbRingCastle ? '有' : '无'}、弹道学${row.hasBallisticsCastle ? '有' : '无'}；攻城：${row.antiRangedSiegeLabel} / ${row.ramLabel}。`,
    version: 'DE Update 188329',
    sourceLabel: '游戏数据高地修正与静态伤害模型',
    participates: 'calculated',
  };
}
