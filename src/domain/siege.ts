/** issue 308 / 1469 / 1629 / 1873 / 2583：固定生成数据驱动的理想齐射模型，按全建筑护甲类解码并在残缺数据时 fail-closed。 */
import { SIEGE_EVIDENCE } from '../data/siege';
import { militaryTechAge } from './availabilityAge';
import { BUILDING_EFFECTS, buildingBase, simulateBuilding } from './buildingSim';
import { damageRows, evaluateBonusDamageReduction, hitCount, totalDamage } from './damageCore';
import { DAT, toEffects } from './datEffects';
import { mainAttackType } from './duelFighter';
import { ageAutoGenericFx } from './genericEffects';
import { prereqChain } from './prereq';
import { verifiedSiegeInputs, type SiegeBdrBreakdown } from './siegeEvidence';
import { buildTechById, DEFENDER_SURVIVAL_STATS, normalizeSiegeTechs, siegeArmorTechs, siegeAttackerTechs } from './siegeTechs';
import {
  defaultSiegeAttackerAge,
  defaultSiegeTargetAge,
  isEvidenceSiegeUnit,
  isRegularSiegeUnit,
  parseSiegeBudgetInput,
  SIEGE_BUDGET_MAX,
  SIEGE_BUDGET_MIN,
  SIEGE_COMPARE_IDS,
  SIEGE_DEFAULT_BUDGET,
  SIEGE_DEFAULT_BUILDING_ID,
  SIEGE_DEFAULT_N,
  SIEGE_DEFAULT_UNIT_ID,
  SIEGE_IRRELEVANT_ATTACK_CLASSES,
  SIEGE_MANGONEL_IDS,
  SIEGE_MANGONEL_REASON,
  SIEGE_MAX_COUNT,
  SIEGE_SPEED,
  SIEGE_STONE_DEFENSE_REASON,
  SIEGE_UNIT_DEFAULT_AGE,
  SIEGE_UNIT_IDS,
  type DecodedSiegeConfig,
  type SiegeCanonical,
  type SiegeCatalog,
  type SiegeConfig,
  type SiegeDecodeWithTrim,
  type SiegeFailureCode,
  type SiegeRegenInfo,
  type SiegeResult,
  type SiegeTargetAge,
  type SiegeTechContext,
  type SiegeUnbreakableInfo,
} from './siegeTypes';
import { applyEffects, baseStats, makeSimContext } from './simulator';
import type { Building, StatSet, Unit } from './types';

export * from './siegeTypes';
export { isSiegeCostOnlyTech, normalizeSiegeTechs, siegeArmorTechs, siegeAttackerTechs, toggleSiegeTech } from './siegeTechs';

/** 石墙、城门不从建筑页进入攻城工具。对照表仍按既有攻城页显示。 */
const SIEGE_BUILDING_ENTRY_EXCLUDED = new Set([117, 487]);

const unknown = (reason: string, code?: SiegeFailureCode, missingCategory?: string, unbreakable?: SiegeUnbreakableInfo): SiegeResult => ({
  verified: false,
  reason,
  ...(code ? { code } : {}),
  ...(missingCategory ? { missingCategory } : {}),
  ...(unbreakable ? { unbreakable } : {}),
});

/** 确定性三态齐射求解（含无自愈、首轮 0 秒击毁、乘 60 整数化有限轮与持续打不掉）。 */
export function solveSiegeVolleys(hp: number, damage: number, interval: number, n: number, regenPerMin = 0, bdr?: SiegeBdrBreakdown): SiegeResult {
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
    return { verified: true, damage, hits, gameSeconds, realSeconds, targetHp, ...(bdr ? { bdr } : {}) };
  }

  const regenPerInterval = (regenPerMin * interval) / 60;
  const withoutRegenHits = hitCount(hp, volleyDamage, { roundHp: true, epsilon: 0 });
  const withoutRegenGameSeconds = (withoutRegenHits - 1) * interval;
  if (!Number.isFinite(regenPerInterval) || !Number.isSafeInteger(withoutRegenHits) || withoutRegenHits < 1 || !Number.isFinite(withoutRegenGameSeconds)) {
    return unknown('伤害或用时数据待补。');
  }
  const regen: SiegeRegenInfo = { regenPerMin, regenPerInterval, interval, withoutRegenHits, withoutRegenGameSeconds };

  if (volleyDamage >= targetHp) {
    return { verified: true, damage, hits: 1, gameSeconds: 0, realSeconds: 0, targetHp, ...(bdr ? { bdr } : {}), regen };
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
    });
  }
  const extraHits = Math.ceil((60 * (targetHp - volleyDamage)) / net60 - 1e-9);
  const hits = 1 + extraHits;
  const gameSeconds = (hits - 1) * interval;
  const realSeconds = gameSeconds / SIEGE_SPEED;
  if (!Number.isSafeInteger(hits) || hits < 1 || !Number.isFinite(gameSeconds) || !Number.isFinite(realSeconds)) {
    return unknown('伤害或用时数据待补。');
  }
  return { verified: true, damage, hits, gameSeconds, realSeconds, targetHp, ...(bdr ? { bdr } : {}), regen };
}

interface RawSiegeInputs {
  unit: number;
  n: number;
  bldg: number;
  civ: string;
  dciv: string;
  rawArmor: readonly number[];
  rawTechs: readonly number[];
  bage: number | null;
  aage: number | null;
  budget: number | null;
}

function normalizeSiegeInputs(raw: RawSiegeInputs, catalog: SiegeCatalog, options: { explicitAage: boolean }): SiegeDecodeWithTrim {
  const target = catalog.buildings.find((b) => b.id === raw.bldg) ?? catalog.buildings.find((b) => b.id === SIEGE_DEFAULT_BUILDING_ID)!;
  const civ = DAT.civs[raw.civ]?.dat ? raw.civ : '';
  const dciv = DAT.civs[raw.dciv]?.dat ? raw.dciv : '';
  const resolvedUnitId = SIEGE_UNIT_IDS.includes(raw.unit) && catalog.units.some((u) => u.id === raw.unit) ? raw.unit : SIEGE_DEFAULT_UNIT_ID;
  const resolvedUnit = catalog.units.find((u) => u.id === resolvedUnitId);
  const defaultAage: SiegeTargetAge = resolvedUnit ? defaultSiegeAttackerAge(resolvedUnit) : 3;
  const defaultBage: SiegeTargetAge = resolvedUnit ? defaultSiegeTargetAge(resolvedUnit) : 3;
  const bage: SiegeTargetAge = raw.bage !== null && Number.isInteger(raw.bage) && raw.bage >= 1 && raw.bage <= 4 ? (raw.bage as SiegeTargetAge) : defaultBage;
  const budget =
    raw.budget !== null && Number.isSafeInteger(raw.budget) && raw.budget >= SIEGE_BUDGET_MIN && raw.budget <= SIEGE_BUDGET_MAX
      ? raw.budget
      : SIEGE_DEFAULT_BUDGET;

  const techCtx = catalog.techs ? { techs: catalog.techs, trees: catalog.trees } : undefined;
  const techById = catalog.techs ? buildTechById(catalog.techs) : null;
  let aage: SiegeTargetAge;
  if (options.explicitAage) {
    aage = raw.aage !== null && Number.isInteger(raw.aage) && raw.aage >= defaultAage && raw.aage <= 4 ? (raw.aage as SiegeTargetAge) : defaultAage;
  } else if (resolvedUnit && techCtx && techById) {
    const validAnyAge = normalizeSiegeTechs(raw.rawTechs, siegeAttackerTechs(resolvedUnit, civ, techCtx), techById);
    const inferred = validAnyAge.reduce((maxAge, id) => Math.max(maxAge, militaryTechAge(civ, id, techById[id]!.age)), defaultAage);
    aage = Math.max(defaultAage, Math.min(4, inferred)) as SiegeTargetAge;
  } else {
    aage = defaultAage;
  }

  let techs: number[] = [];
  if (resolvedUnit && techCtx && techById) {
    techs = normalizeSiegeTechs(raw.rawTechs, siegeAttackerTechs(resolvedUnit, civ, techCtx, aage), techById);
  }
  const keptTechs = new Set(techs);
  const trimmedTechs = [...new Set(raw.rawTechs.filter((id) => !keptTechs.has(id)))].sort((a, b) => a - b);

  const allowedArmor = siegeArmorTechs(target, dciv, techCtx).map((t) => t.id);
  const armor = [...new Set(raw.rawArmor.filter((id) => allowedArmor.includes(id)))].sort((a, b) => a - b);
  const keptArmor = new Set(armor);
  const trimmedArmor = [...new Set(raw.rawArmor.filter((id) => !keptArmor.has(id)))].sort((a, b) => a - b);

  const resolvedN = Number.isInteger(raw.n) && raw.n > 0 ? Math.min(SIEGE_MAX_COUNT, raw.n) : SIEGE_DEFAULT_N;
  return {
    config: { unit: resolvedUnitId, n: resolvedN, bldg: target.id, civ, dciv, armor, techs, aage, bage, budget },
    trimmedTechs,
    trimmedArmor,
  };
}

/** 内存规范化：保留调用方显式指定的 aage，彻底避免 aage=4 切回 aage=3 时经 URL 反推回弹。 */
export function normalizeSiegeConfig(config: SiegeConfig, catalog: SiegeCatalog): SiegeDecodeWithTrim {
  return normalizeSiegeInputs(
    {
      unit: config.unit,
      n: config.n,
      bldg: config.bldg,
      civ: config.civ,
      dciv: config.dciv ?? '',
      rawArmor: config.armor,
      rawTechs: config.techs,
      bage: config.bage,
      aage: config.aage ?? null,
      budget: config.budget ?? SIEGE_DEFAULT_BUDGET,
    },
    catalog,
    { explicitAage: config.aage !== undefined },
  );
}

const parseIdList = (raw: string | null) =>
  (raw ?? '')
    .split(',')
    .map((part) => part.trim())
    .filter((part) => /^\d+$/.test(part))
    .map(Number);

export function decodeSiegeWithTrim(search: string, catalog: SiegeCatalog): SiegeDecodeWithTrim {
  const params = new URLSearchParams(search);
  const nRaw = params.get('n') ?? '';
  const n = /^\d+$/.test(nRaw) && Number(nRaw) > 0 ? Math.min(SIEGE_MAX_COUNT, Number(nRaw)) : SIEGE_DEFAULT_N;
  const bageRaw = params.get('bage') ?? '';
  const aageRaw = params.get('aage') ?? '';
  return normalizeSiegeInputs(
    {
      unit: Number(params.get('unit')),
      n,
      bldg: Number(params.get('bldg')),
      civ: params.get('civ') ?? '',
      dciv: params.get('dciv') ?? '',
      rawArmor: parseIdList(params.get('armor')),
      rawTechs: parseIdList(params.get('techs')),
      bage: /^[1-4]$/.test(bageRaw) ? Number(bageRaw) : null,
      aage: /^[1-4]$/.test(aageRaw) ? Number(aageRaw) : null,
      budget: parseSiegeBudgetInput(params.get('budget') ?? ''),
    },
    catalog,
    { explicitAage: params.has('aage') },
  );
}

export function decodeSiege(search: string, catalog: SiegeCatalog): DecodedSiegeConfig {
  return decodeSiegeWithTrim(search, catalog).config;
}

export function encodeSiege(config: SiegeConfig, defaultBage?: SiegeTargetAge, defaultAage?: SiegeTargetAge): string {
  const params = new URLSearchParams({ unit: String(config.unit), n: String(config.n), bldg: String(config.bldg) });
  if (config.civ) params.set('civ', config.civ);
  if (config.dciv) params.set('dciv', config.dciv);
  if (config.armor.length) params.set('armor', [...new Set(config.armor)].sort((a, b) => a - b).join(','));
  if (config.techs.length) params.set('techs', [...new Set(config.techs)].sort((a, b) => a - b).join(','));
  const baseAage = defaultAage ?? SIEGE_UNIT_DEFAULT_AGE[config.unit];
  if (config.aage !== undefined && config.aage !== baseAage) params.set('aage', String(config.aage));
  const baseBage = defaultBage ?? SIEGE_UNIT_DEFAULT_AGE[config.unit];
  if (config.bage !== baseBage) params.set('bage', String(config.bage));
  if (config.budget !== undefined && config.budget !== SIEGE_DEFAULT_BUDGET) params.set('budget', String(config.budget));
  return params.toString();
}

export function decideSiegeCanonical(liveHash: string, canonicalSearch: string): SiegeCanonical {
  const raw = liveHash.startsWith('#') ? liveHash.slice(1) : liveHash;
  const q = raw.indexOf('?');
  const rawPath = q >= 0 ? raw.slice(0, q) : raw;
  const rawSearch = q >= 0 ? raw.slice(q) : '';
  let decodedPath = rawPath;
  try {
    decodedPath = decodeURIComponent(rawPath);
  } catch {
    // 不完整的百分号编码保持原样，避免一次坏地址打断默认参数同步。
  }
  const path = decodedPath.replace(/\/+$/, '') || '/';
  if (path !== '/siege') return { kind: 'ignore' };
  return rawSearch === canonicalSearch ? { kind: 'keep' } : { kind: 'replace' };
}

/** 单位详情「算拆建筑」：对城堡、缺省数量、无文明、无护甲已核实才显示。 */
export function siegeUnitEntryVerified(unit: Unit, castle: Building | undefined): boolean {
  return !!castle && castle.id === SIEGE_DEFAULT_BUILDING_ID && calculateSiege(unit, castle, SIEGE_DEFAULT_N, '', []).verified;
}

/** 建筑详情「算攻城拆这座」：对照表内、默认攻城锤已核实，且不是石墙或城门。 */
export function siegeBuildingEntryVerified(building: Building, ram: Unit | undefined): boolean {
  if (!ram || ram.id !== SIEGE_DEFAULT_UNIT_ID) return false;
  if (!SIEGE_COMPARE_IDS.includes(building.id) || SIEGE_BUILDING_ENTRY_EXCLUDED.has(building.id)) return false;
  return calculateSiege(ram, building, SIEGE_DEFAULT_N, '', []).verified;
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
): SiegeResult {
  if (SIEGE_MANGONEL_IDS.includes(u.id)) return unknown(SIEGE_MANGONEL_REASON);
  if (!Number.isInteger(n) || n < 1 || n > SIEGE_MAX_COUNT) return unknown('数量须在允许范围内。');
  const resolvedAge = targetAge ?? defaultSiegeTargetAge(u);
  if (!Number.isInteger(resolvedAge) || resolvedAge < 1 || resolvedAge > 4) return unknown('目标建筑时代无效。');
  const minAttackerAge = defaultSiegeAttackerAge(u);
  if (attackerAge !== undefined && (!Number.isInteger(attackerAge) || attackerAge < minAttackerAge || attackerAge > 4)) {
    return unknown('攻方时代无效。');
  }
  if (civ) {
    if (!DAT.civs[civ]?.dat) return unknown('当前文明的单位可用性或效果数据未核实。');
    if (!u.civs.includes(civ)) return unknown('所选文明无法训练当前单位，暂不计算。', 'untrainable');
  }
  if (defenderCiv) {
    if (!DAT.civs[defenderCiv]?.dat) return unknown('当前守方文明的建筑效果数据未核实。');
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

  if (isEvidenceSiegeUnit(u.id)) {
    if (!Number.isFinite(b.hp) || b.hp <= 0) return unknown('目标建筑缺少生命数据。', 'missing-target-hp');
    if (attackerTechs.length > 0 && techCtx !== undefined) {
      if (civ && !techCtx.trees) return unknown('缺少科技目录或科技树数据，暂不计算攻方科技。');
      const availIds = new Set(siegeAttackerTechs(u, civ, techCtx, attackerAge).map((t) => t.id));
      for (const id of attackerTechs) {
        if (!Number.isInteger(id) || !availIds.has(id)) return unknown('当前攻方配置缺少该攻方科技的可核实效果。');
      }
    }
    const defender = resolveDefenderStats(b, defenderCiv, resolvedAge, armor, techCtx);
    if (!defender || !Number.isFinite(defender.hp) || defender.hp <= 0) return unknown('目标建筑缺少生命数据。', 'missing-target-hp');
    const inputs = verifiedSiegeInputs(u, b, civ, armor, attackerTechs, resolvedAge, SIEGE_EVIDENCE, {
      hp: defender.hp,
      ma: defender.ma,
      pa: defender.pa,
      barm: defender.barm,
      bdr: defender.bdr,
      regenPerMin: defender.regenPerMin,
      dciv: defenderCiv,
    });
    if (!inputs) {
      return unknown(u.id === 1709 ? '当前榴弹炮配置的攻击、护甲或修正数据尚未核实。' : '当前手推炮配置的攻击、护甲或修正数据尚未核实。');
    }
    return solveSiegeVolleys(inputs.hp, inputs.damage, inputs.interval, n, inputs.regenPerMin ?? 0, inputs.bdr);
  }

  const selectedTechIds = new Set<number>();
  let resolvedAttackerAge: SiegeTargetAge = attackerAge ?? minAttackerAge;
  if (attackerTechs.length > 0) {
    if (!isRegularSiegeUnit(u.id)) return unknown('当前单位暂不支持攻方科技计算。');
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
      const inferred = [...selectedTechIds].reduce((maxAge, id) => Math.max(maxAge, militaryTechAge(civ, id, techById[id]!.age)), minAttackerAge);
      resolvedAttackerAge = Math.max(minAttackerAge, Math.min(4, inferred)) as SiegeTargetAge;
    }
  }

  const attacker = baseStats(u);
  for (const entry of DAT.civs[civ]?.bonus ?? []) {
    if (entry.age > resolvedAttackerAge || entry.req.length) continue;
    for (const rule of entry.rules) {
      if (!rule.b && rule.t.includes(u.id)) applyEffects(attacker, toEffects(rule.fx));
    }
  }
  if (selectedTechIds.size > 0) {
    for (const entry of Object.values(DAT.techs)) {
      if (!entry.combat || !selectedTechIds.has(entry.id)) continue;
      for (const rule of entry.rules) {
        if (!rule.b && rule.t.includes(u.id)) applyEffects(attacker, toEffects(rule.fx));
      }
    }
  }
  const attacks: Record<string, number> = { ...attacker.bonus };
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
  const damage = totalDamage(applied.rows);
  const interval = attacker.rof / attacker.rofx;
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
  return solveSiegeVolleys(defender.hp, damage, interval, n, defender.regenPerMin, bdr);
}
