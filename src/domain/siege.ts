/** issue 308 / 1469 / 1629 / 1873 / 2583 / 2613：统一复用 simulate() 的理想齐射引擎，全护甲解码并在残缺数据时 fail-closed。 */
import { BUILDING_EFFECTS, buildingBase, simulateBuilding } from './buildingSim';
import { damageRows, evaluateBonusDamageReduction, hitCount, totalDamage } from './damageCore';
import { DAT, toEffects } from './datEffects';
import { mainAttackType } from './duelFighter';
import { TEAM_BONUSES, TEAM_BUILDING_BONUSES } from './effects';
import { ageAutoGenericFx } from './genericEffects';
import { prereqChain } from './prereq';
import { computeRamGarrisonEffect, isRamUnitId, RAM_GARRISON_CAPACITY, type RamGarrisonEffect } from './ramGarrison';
import { civZhOf } from './shared/formatNumbers';
import { classifySiegeUnit, isSiegeCalculableUnit, minSiegeAttackerAge } from './siegeCatalog';
import {
  buildTechById,
  DEFENDER_SURVIVAL_STATS,
  firstEffectiveSiegeTechAge,
  siegeArmorTechs,
  siegeAttackerTechs,
} from './siegeTechs';
import {
  defaultSiegeTargetAge,
  SIEGE_DEFAULT_BUILDING_ID,
  SIEGE_DEFAULT_N,
  SIEGE_DEFAULT_UNIT_ID,
  SIEGE_IRRELEVANT_ATTACK_CLASSES,
  SIEGE_MAX_COUNT,
  SIEGE_SPEED,
  SIEGE_STONE_DEFENSE_REASON,
  type SiegeBdrBreakdown,
  type SiegeDamageMeta,
  type SiegeFailureCode,
  type SiegeRegenInfo,
  type SiegeResult,
  type SiegeTargetAge,
  type SiegeTechContext,
  type SiegeUnbreakableInfo,
} from './siegeTypes';
import { applyEffects, baseStats, makeSimContext, simulate, type SimContext } from './simulator';
import type { Building, StatSet, Trees, Unit } from './types';

export * from './siegeTypes';
export * from './siegeCatalog';
export * from './siegeUrl';
export {
  firstEffectiveSiegeTechAge,
  isSiegeCostOnlyTech,
  isSiegeSpeedOnlyTech,
  normalizeSiegeTechs,
  siegeArmorTechs,
  siegeAttackerTechs,
  toggleSiegeTech,
} from './siegeTechs';

const EMPTY_SIM_CTX: SimContext = {
  techs: [],
  trees: { t: {} } as unknown as Trees,
  techByEn: {},
};

const EMPTY_DAMAGE_META: SiegeDamageMeta = {
  damageBreakdown: [],
  minimumDamageFloor: false,
  ownTeamBonusNotes: [],
};

const fmtDeltaNum = (v: number): string => String(Number(v.toFixed(2)));

const unknown = (reason: string, code?: SiegeFailureCode, missingCategory?: string, unbreakable?: SiegeUnbreakableInfo): SiegeResult => ({
  verified: false,
  reason,
  ...(code ? { code } : {}),
  ...(missingCategory ? { missingCategory } : {}),
  ...(unbreakable ? { unbreakable } : {}),
});

/** 确定性三态齐射求解（含无自愈、首轮 0 秒击毁、乘 60 整数化有限轮与持续打不掉）。 */
export function solveSiegeVolleys(
  hp: number,
  damage: number,
  interval: number,
  n: number,
  regenPerMin = 0,
  bdr?: SiegeBdrBreakdown,
  damageMeta: SiegeDamageMeta = EMPTY_DAMAGE_META,
  ramGarrison?: RamGarrisonEffect,
): SiegeResult {
  const volleyDamage = n * damage;
  if (![hp, damage, interval, volleyDamage].every((v) => Number.isFinite(v) && v > 0) || !Number.isFinite(regenPerMin) || regenPerMin < 0) {
    return unknown('生命值、伤害或攻击间隔数据待补。');
  }
  const targetHp = Math.round(hp);
  if (!Number.isSafeInteger(targetHp) || targetHp < 1) return unknown('生命值、伤害或攻击间隔数据待补。');

  if (regenPerMin === 0) {
    const hits = hitCount(hp, volleyDamage, { roundHp: true, epsilon: 0 });
    const gameSeconds = (hits - 1) * interval;
    const realSeconds = gameSeconds / SIEGE_SPEED;
    if (!Number.isSafeInteger(hits) || hits < 1 || !Number.isFinite(gameSeconds) || !Number.isFinite(realSeconds)) {
      return unknown('伤害或用时数据待补。');
    }
    return { verified: true, damage, hits, gameSeconds, realSeconds, targetHp, ...(bdr ? { bdr } : {}), ...(ramGarrison ? { ramGarrison } : {}), ...damageMeta };
  }

  const regenPerInterval = (regenPerMin * interval) / 60;
  const withoutRegenHits = hitCount(hp, volleyDamage, { roundHp: true, epsilon: 0 });
  const withoutRegenGameSeconds = (withoutRegenHits - 1) * interval;
  if (!Number.isFinite(regenPerInterval) || !Number.isSafeInteger(withoutRegenHits) || withoutRegenHits < 1 || !Number.isFinite(withoutRegenGameSeconds)) {
    return unknown('伤害或用时数据待补。');
  }
  const regen: SiegeRegenInfo = { regenPerMin, regenPerInterval, interval, withoutRegenHits, withoutRegenGameSeconds };

  if (volleyDamage >= targetHp) {
    return { verified: true, damage, hits: 1, gameSeconds: 0, realSeconds: 0, targetHp, ...(bdr ? { bdr } : {}), regen, ...(ramGarrison ? { ramGarrison } : {}), ...damageMeta };
  }
  const net60 = 60 * volleyDamage - regenPerMin * interval;
  if (!(net60 > 1e-9)) {
    return unknown('单轮未击毁且轮间回复已抵消伤害，持续打不掉。', 'unbreakable', undefined, {
      damage,
      volleyDamage,
      regenPerMin,
      regenPerInterval,
      interval,
      targetHp,
      ...(bdr ? { bdr } : {}),
      ...damageMeta,
    });
  }
  const extraHits = Math.ceil((60 * (targetHp - volleyDamage)) / net60 - 1e-9);
  const hits = 1 + extraHits;
  const gameSeconds = (hits - 1) * interval;
  const realSeconds = gameSeconds / SIEGE_SPEED;
  if (!Number.isSafeInteger(hits) || hits < 1 || !Number.isFinite(gameSeconds) || !Number.isFinite(realSeconds)) {
    return unknown('伤害或用时数据待补。');
  }
  return { verified: true, damage, hits, gameSeconds, realSeconds, targetHp, ...(bdr ? { bdr } : {}), regen, ...(ramGarrison ? { ramGarrison } : {}), ...damageMeta };
}

/** 单位详情「算拆建筑」：仅对 211 标准可算单位且对城堡已核实时返回 true。 */
export function siegeUnitEntryVerified(unit: Unit, castle: Building | undefined): boolean {
  return isSiegeCalculableUnit(unit) && !!castle && castle.id === SIEGE_DEFAULT_BUILDING_ID && calculateSiege(unit, castle, SIEGE_DEFAULT_N, '', []).verified;
}

/** 建筑详情/速览「算攻城拆这座」：覆盖全部 38 座具备完整 HP/护甲表的建筑。 */
export function siegeBuildingEntryVerified(building: Building, ram: Unit | undefined): boolean {
  if (!ram || ram.id !== SIEGE_DEFAULT_UNIT_ID) return false;
  if (!Number.isFinite(building.hp) || building.hp <= 0) return false;
  if (!Number.isFinite(building.ma) || !Number.isFinite(building.pa) || !Number.isFinite(building.barm)) return false;
  if (!Array.isArray(building.armours)) return false;
  return calculateSiege(ram, building, SIEGE_DEFAULT_N, '', []).verified;
}

function resolveAttackerStats(
  u: Unit,
  civ: string,
  resolvedAttackerAge: SiegeTargetAge,
  selectedTechIds: ReadonlySet<number>,
  techCtx?: SiegeTechContext,
): StatSet {
  if (civ !== '') {
    const simCtx = techCtx?.techs && techCtx.trees ? makeSimContext([...techCtx.techs], techCtx.trees) : EMPTY_SIM_CTX;
    return simulate(simCtx, u, civ, resolvedAttackerAge, selectedTechIds, new Set());
  }
  // civ === ''（不限文明）：保留基础值 + 逐时代通用隐藏规则 + 已选通用科技 + 单次攻速归一。
  const S = baseStats(u);
  for (let a = 1; a <= resolvedAttackerAge; a++) {
    const autoFx = ageAutoGenericFx(u, false, a);
    if (autoFx.length) applyEffects(S, autoFx);
  }
  if (selectedTechIds.size > 0) {
    for (const entry of Object.values(DAT.techs)) {
      if (!entry.combat || !selectedTechIds.has(entry.id)) continue;
      for (const rule of entry.rules) {
        if (!rule.b && rule.t.includes(u.id)) applyEffects(S, toEffects(rule.fx));
      }
    }
  }
  S.rof = S.rof / S.rofx;
  return S;
}

function resolveDefenderStats(b: Building, dciv: string, bage: SiegeTargetAge, armor: readonly number[], techCtx?: SiegeTechContext): StatSet | null {
  if (dciv) {
    if (!techCtx?.trees || !techCtx?.techs) return null;
    return simulateBuilding(makeSimContext([...techCtx.techs], techCtx.trees), b, dciv, bage, new Set(armor));
  }
  const defender = buildingBase(b);
  for (let a = 1; a <= bage; a++) {
    const autoFx = ageAutoGenericFx(b, true, a);
    if (autoFx.length) applyEffects(defender, autoFx);
  }
  if (armor.length > 0) {
    const sel = new Set(armor);
    for (const [en, rules] of Object.entries(BUILDING_EFFECTS)) {
      const entry = DAT.techs[en];
      if (!entry || !sel.has(entry.id)) continue;
      const fx = rules
        .filter(([pred]) => pred(b))
        .flatMap(([, e]) => e)
        .filter((e) => DEFENDER_SURVIVAL_STATS.has(e.s));
      if (fx.length) applyEffects(defender, fx);
    }
  }
  return defender;
}

/** 提取本次攻城实际生效的 1v1 本方常驻团队加成来源（不含盟友加成，过滤未命中目标护甲的条目）。 */
function collectOwnTeamBonusNotes(u: Unit, b: Building, civ: string, defenderCiv: string, armors: Readonly<Record<string, number>>): string[] {
  const notes: string[] = [];
  if (civ) {
    const civZh = civZhOf(civ);
    for (const [teamCiv, , pred, ef] of TEAM_BONUSES) {
      if (teamCiv !== civ || !pred(u)) continue;
      for (const eff of ef(u)) {
        if (eff.s === 'bonus' && Object.hasOwn(armors, eff.vs) && !SIEGE_IRRELEVANT_ATTACK_CLASSES.has(eff.vs)) {
          const val = eff.op === 'mul' ? `×${fmtDeltaNum(eff.v)}` : `${eff.v >= 0 ? '+' : ''}${fmtDeltaNum(eff.v)}`;
          notes.push(`${civZh}本方常驻团队加成 · 对${eff.vs} ${val}`);
        } else if (eff.s === 'atk') {
          const val = eff.op === 'mul' ? `×${fmtDeltaNum(eff.v)}` : `${eff.v >= 0 ? '+' : ''}${fmtDeltaNum(eff.v)}`;
          notes.push(`${civZh}本方常驻团队加成 · 攻击 ${val}`);
        } else if (eff.s === 'rof') {
          const val = eff.m !== undefined ? `×${fmtDeltaNum(eff.m)}` : `${eff.v >= 0 ? '+' : ''}${fmtDeltaNum(eff.v)}`;
          notes.push(`${civZh}本方常驻团队加成 · 攻击间隔 ${val}`);
        }
      }
    }
  }
  if (defenderCiv) {
    const defZh = civZhOf(defenderCiv);
    for (const [teamCiv, , pred, ef] of TEAM_BUILDING_BONUSES) {
      if (teamCiv !== defenderCiv || !pred(b)) continue;
      for (const eff of ef(b)) {
        if (!DEFENDER_SURVIVAL_STATS.has(eff.s)) continue;
        if (eff.s === 'hp') {
          const val =
            eff.op === 'mul'
              ? `${Math.round((eff.v - 1) * 100) >= 0 ? '+' : ''}${Math.round((eff.v - 1) * 100)}%`
              : `${eff.v >= 0 ? '+' : ''}${fmtDeltaNum(eff.v)}`;
          notes.push(`${defZh}本方常驻团队加成 · ${b.zh}生命 ${val}`);
        } else if (eff.s === 'ma' || eff.s === 'pa' || eff.s === 'barm') {
          const label = eff.s === 'ma' ? '近甲' : eff.s === 'pa' ? '远甲' : '建筑甲';
          const val = eff.op === 'mul' ? `×${fmtDeltaNum(eff.v)}` : `${eff.v >= 0 ? '+' : ''}${fmtDeltaNum(eff.v)}`;
          notes.push(`${defZh}本方常驻团队加成 · ${b.zh}${label} ${val}`);
        } else if (eff.s === 'bdr') {
          notes.push(`${defZh}本方常驻团队加成 · 额外伤害减免 ${Math.round(eff.v * 100)}%`);
        } else if (eff.s === 'regenPerMin') {
          notes.push(`${defZh}本方常驻团队加成 · ${b.zh}每分钟回复 ${fmtDeltaNum(eff.v)}`);
        }
      }
    }
  }
  return [...new Set(notes)];
}

export function calculateSiege(
  u: Unit,
  b: Building,
  n: number,
  civ = '',
  armor: readonly number[] = [],
  attackerTechs: readonly number[] = [],
  techCtx?: SiegeTechContext,
  targetAge?: SiegeTargetAge,
  attackerAge?: SiegeTargetAge,
  defenderCiv = '',
  gar = 0,
): SiegeResult {
  const unitCls = classifySiegeUnit(u);
  if (!unitCls.calculable) return unknown(unitCls.reason ?? '当前单位暂不支持攻城测算。');
  if (!Number.isInteger(n) || n < 1 || n > SIEGE_MAX_COUNT) return unknown('数量须在允许范围内。');
  const resolvedAge = targetAge ?? defaultSiegeTargetAge(u);
  if (!Number.isInteger(resolvedAge) || resolvedAge < 1 || resolvedAge > 4) return unknown('目标建筑时代无效。');
  const minAttackerAge = minSiegeAttackerAge(u, civ);
  if (attackerAge !== undefined && (!Number.isInteger(attackerAge) || attackerAge < minAttackerAge || attackerAge > 4)) {
    return unknown('攻方时代无效。');
  }
  if (civ) {
    if (!Object.hasOwn(DAT.civs, civ) || !DAT.civs[civ]?.dat) return unknown('当前文明的单位可用性或效果数据未核实。');
    if (!u.civs.includes(civ)) return unknown('所选文明无法训练当前单位，暂不计算。', 'untrainable');
  }
  if (defenderCiv) {
    if (!Object.hasOwn(DAT.civs, defenderCiv) || !DAT.civs[defenderCiv]?.dat) return unknown('当前守方文明的建筑效果数据未核实。');
    if (!b.civs.includes(defenderCiv)) return unknown('所选守方文明无法建造当前建筑，暂不计算。', 'unbuildable');
    if (!techCtx?.trees || !techCtx?.techs) return unknown('缺少科技目录或科技树数据，暂不计算守方文明。');
  }

  if (!Array.isArray(armor) || !armor.every((id) => Number.isInteger(id)) || new Set(armor).size !== armor.length) {
    return unknown('目标建筑缺少该护甲科技的可核实效果。');
  }
  const availableArmor = siegeArmorTechs(b, defenderCiv, techCtx);
  if (armor.some((id) => !availableArmor.some((t) => t.id === id))) {
    return unknown('目标建筑缺少该护甲科技的可核实效果。');
  }

  const selectedTechIds = new Set<number>();
  let resolvedAttackerAge: SiegeTargetAge = attackerAge ?? minAttackerAge;
  if (!Array.isArray(attackerTechs) || !attackerTechs.every((id) => Number.isInteger(id)) || new Set(attackerTechs).size !== attackerTechs.length) {
    return unknown('当前攻方配置缺少该攻方科技的可核实效果。');
  }
  if (attackerTechs.length > 0) {
    if (!techCtx || (civ && !techCtx.trees)) return unknown('缺少科技目录或科技树数据，暂不计算攻方科技。');
    const availIds = new Set(siegeAttackerTechs(u, civ, techCtx, attackerAge).map((t) => t.id));
    for (const id of attackerTechs) {
      if (!Number.isInteger(id) || !availIds.has(id)) return unknown('当前攻方配置缺少该攻方科技的可核实效果。');
      selectedTechIds.add(id);
    }
    const techById = buildTechById(techCtx.techs);
    for (const id of selectedTechIds) {
      const tech = techById[id];
      if (!tech) return unknown('当前攻方配置缺少该攻方科技的可核实效果。');
      if (prereqChain(tech, techById).some((pre) => availIds.has(pre.id) && !selectedTechIds.has(pre.id))) {
        return unknown('所选攻方科技缺少必需的前置科技。');
      }
    }
    if (attackerAge === undefined) {
      const inferred = [...selectedTechIds].reduce<number>(
        (maxAge, id) => Math.max(maxAge, firstEffectiveSiegeTechAge(u, civ, id, techCtx) ?? minAttackerAge),
        minAttackerAge,
      );
      resolvedAttackerAge = Math.max(minAttackerAge, Math.min(4, inferred)) as SiegeTargetAge;
    }
  }

  const attacker = resolveAttackerStats(u, civ, resolvedAttackerAge, selectedTechIds, techCtx);
  const attacks: Record<string, number> = { ...attacker.bonus };
  let ramGarrison: RamGarrisonEffect | undefined;
  if (isRamUnitId(u.id)) {
    if (!Number.isInteger(gar) || gar < 0 || gar > RAM_GARRISON_CAPACITY) {
      return unknown('驻兵人数须为 0–6 的整数。');
    }
    const eff = computeRamGarrisonEffect({
      ramId: u.id,
      infantryCount: gar,
      baseAllBuildingAttack: attacks['所有建筑'] ?? 0,
      baseSpeed: attacker.spd,
    });
    if (eff) {
      ramGarrison = eff;
      if (gar > 0) attacks['所有建筑'] = eff.effectiveAllBuildingAttack;
    }
  }
  const main = mainAttackType(u);
  for (const [category, amount] of u.atks) {
    if (category === '近战' || category === '穿刺') attacks[category] = category === main ? attacker.atk : amount;
  }
  const armorKinds: Record<string, 'ma' | 'pa' | 'barm'> = { 近战: 'ma', 穿刺: 'pa', 所有建筑: 'barm' };
  const filteredAttackEntries = Object.entries(attacks).filter(
    ([category, amount]) => !SIEGE_IRRELEVANT_ATTACK_CLASSES.has(category) && (category in armorKinds || amount !== 0),
  );
  if (!Number.isFinite(b.hp) || b.hp <= 0) return unknown('目标建筑缺少生命数据。', 'missing-target-hp');
  for (const [category] of filteredAttackEntries) {
    const key = armorKinds[category];
    if (key && !Number.isFinite(b[key])) return unknown(`目标建筑缺少「${category}」类别的护甲数据。`, 'missing-target-armor', category);
  }
  const defender = resolveDefenderStats(b, defenderCiv, resolvedAge, armor, techCtx);
  if (!defender || !Number.isFinite(defender.hp) || defender.hp <= 0) return unknown('目标建筑缺少生命数据。', 'missing-target-hp');

  const rows = b.armours;
  const hasFullArmours = Array.isArray(rows);
  const armors: Record<string, number> = {};
  if (hasFullArmours) {
    for (const row of rows) {
      const label = row.label?.trim();
      if (label) armors[label] = row.amount;
    }
  }
  armors['近战'] = defender.ma;
  armors['穿刺'] = defender.pa;
  armors['所有建筑'] = defender.barm;

  for (const [category] of filteredAttackEntries) {
    if (Object.hasOwn(armors, category) && !Number.isFinite(armors[category])) {
      return unknown(`目标建筑缺少「${category}」类别的护甲数据。`, 'missing-target-armor', category);
    }
  }

  // 对建筑严格不传 ignoredCategories（无视护甲不穿透建筑护甲）。
  const applied = damageRows(Object.fromEntries(filteredAttackEntries), armors, {
    negativeAttack: false,
    missingArmor: hasFullArmours ? 'skip' : 'error',
    bonusDamageResistance: defender.bdr,
  });
  const bad = applied.problems[0];
  if (bad !== undefined) {
    return unknown(
      bad === '石质防御' ? SIEGE_STONE_DEFENSE_REASON : `建筑缺少「${bad}」护甲的可核实数据。`,
      'missing-target-armor',
      bad,
    );
  }
  const rawDamageSum = applied.rows.reduce((sum, row) => sum + row.damage, 0);
  const damage = totalDamage(applied.rows);
  const interval = attacker.rof;
  if (!u.atks.length || !Number.isFinite(defender.hp) || defender.hp <= 0 || !Number.isFinite(interval) || interval <= 0) {
    return unknown('生命值或攻击间隔数据待补。');
  }
  const bdrEval = evaluateBonusDamageReduction(applied.rows);
  const bdr: SiegeBdrBreakdown | undefined =
    bdrEval.active && bdrEval.netPositive
      ? {
          rate: bdrEval.rate,
          baseDamage: applied.rows.filter((r) => r.category === '近战' || r.category === '穿刺').reduce((sum, r) => sum + r.damage, 0),
          rawBonusDamage: bdrEval.rawBonusSum,
          reducedBonusDamage: bdrEval.reducedBonusSum,
        }
      : undefined;
  const damageMeta: SiegeDamageMeta = {
    damageBreakdown: applied.rows,
    minimumDamageFloor: rawDamageSum < 1,
    ownTeamBonusNotes: collectOwnTeamBonusNotes(u, b, civ, defenderCiv, armors),
  };
  return solveSiegeVolleys(defender.hp, damage, interval, n, defender.regenPerMin, bdr, damageMeta, ramGarrison);
}
