import {
  SIEGE_EVIDENCE,
  type SiegeAgeAutoBuildingEvidence,
  type SiegeArmorTechEvidence,
  type SiegeAttackerTechEvidence,
  type SiegeCivModifier,
  type SiegeCombatEvidence,
  type SiegeEvidence,
} from '../data/siege';
import { damageRows, evaluateBonusDamageReduction, totalDamage } from './damageCore';
import type { Building, Unit } from './types';

export const SIEGE_EVIDENCE_SCHEMA_VERSION = 4;

export interface SiegeBdrBreakdown {
  readonly rate: number;
  readonly baseDamage: number;
  readonly rawBonusDamage: number;
  readonly reducedBonusDamage: number;
}

export interface SiegeEvidenceDefenderOverride {
  readonly hp: number;
  readonly ma: number;
  readonly pa: number;
  readonly barm: number;
  readonly bdr: number;
  readonly regenPerMin: number;
  readonly dciv: string;
}

export interface SiegeEvidenceInputs {
  readonly damage: number;
  readonly hp: number;
  readonly interval: number;
  readonly bdr?: SiegeBdrBreakdown;
  readonly regenPerMin?: number;
}

const validClasses = (rows: readonly (readonly number[])[]) =>
  Array.isArray(rows) &&
  rows.length > 0 &&
  rows.every((r) => Array.isArray(r) && r.length === 2 && Number.isInteger(r[0]) && Number.isFinite(r[1])) &&
  new Set(rows.map((r) => r[0])).size === rows.length;

const MODIFIER_KEYS = [
  'bonusResistance',
  'reflection',
  'blastDamage',
  'accuracy',
  'projectiles',
  'maxProjectiles',
  'secondaryProjectile',
  'specialAbility',
  'chargeType',
  'chargeEvent',
  'rear',
  'flank',
];
const validModifiers = (modifiers: Readonly<Record<string, number>>) =>
  !!modifiers && Object.keys(modifiers).length === MODIFIER_KEYS.length && MODIFIER_KEYS.every((key) => Number.isFinite(modifiers[key]));

const sameNumberArray = (a: readonly number[], b: readonly number[]) => a.length === b.length && a.every((v, i) => v === b[i]);

function validDefenderOverride(override: SiegeEvidenceDefenderOverride): boolean {
  return (
    !!override &&
    typeof override === 'object' &&
    Number.isFinite(override.hp) &&
    override.hp > 0 &&
    Number.isFinite(override.ma) &&
    Number.isFinite(override.pa) &&
    Number.isFinite(override.barm) &&
    Number.isFinite(override.bdr) &&
    override.bdr >= 0 &&
    override.bdr <= 1 &&
    Number.isFinite(override.regenPerMin) &&
    override.regenPerMin >= 0 &&
    typeof override.dciv === 'string'
  );
}

function siegeEvidenceBreakdown(
  attacker: SiegeCombatEvidence,
  defender: SiegeCombatEvidence,
  classes: Readonly<Record<string, string>> = SIEGE_EVIDENCE.classes,
  bonusDamageResistance = 0,
): { damage: number; bdr?: SiegeBdrBreakdown } | undefined {
  if (
    !attacker ||
    !defender ||
    !classes ||
    typeof classes !== 'object' ||
    Array.isArray(classes) ||
    !Number.isFinite(bonusDamageResistance) ||
    bonusDamageResistance < 0 ||
    bonusDamageResistance > 1 ||
    !validModifiers(attacker.modifiers) ||
    !validModifiers(defender.modifiers) ||
    attacker.attacksComplete !== true ||
    defender.armorsComplete !== true ||
    attacker.modifiersVerified !== true ||
    defender.modifiersVerified !== true ||
    !validClasses(attacker.attacks) ||
    !validClasses(defender.armors) ||
    !Number.isFinite(defender.baseArmor) ||
    defender.baseArmor < 0 ||
    // This bounded model has audited neutral direct-hit modifiers only.
    attacker.modifiers.blastDamage !== 1 ||
    attacker.modifiers.accuracy !== 100 ||
    attacker.modifiers.projectiles !== 1 ||
    attacker.modifiers.maxProjectiles !== 1 ||
    attacker.modifiers.secondaryProjectile !== -1 ||
    attacker.modifiers.specialAbility !== 0 ||
    attacker.modifiers.chargeType !== 0 ||
    attacker.modifiers.chargeEvent !== 0 ||
    attacker.modifiers.rear !== 0 ||
    attacker.modifiers.flank !== 1 ||
    defender.modifiers.bonusResistance !== 0 ||
    defender.modifiers.reflection !== 0
  )
    return undefined;
  const names = attacker.attacks.map(([id]) => (Object.hasOwn(classes, String(id)) ? classes[String(id)] : undefined));
  if (names.some((name) => !name) || new Set(names).size !== names.length) return undefined;
  const explicit = new Map(defender.armors.map(([id, amount]) => [id!, amount!]));
  const attacks: Record<string, number> = {};
  const armors: Record<string, number> = {};
  for (let i = 0; i < attacker.attacks.length; i++) {
    const [id, amount] = attacker.attacks[i]!;
    const name = names[i]!;
    attacks[name] = amount!;
    armors[name] = explicit.get(id!) ?? defender.baseArmor;
  }
  const rows = damageRows(attacks, armors, { negativeAttack: false, missingArmor: 'error', bonusDamageResistance });
  if (rows.problems.length) return undefined;
  const damage = totalDamage(rows.rows);
  if (!Number.isFinite(damage) || damage <= 0) return undefined;
  const bdrEval = evaluateBonusDamageReduction(rows.rows);
  if (bdrEval.active && bdrEval.netPositive) {
    const baseDamage = rows.rows.filter((r) => r.category === '近战' || r.category === '穿刺').reduce((sum, r) => sum + r.damage, 0);
    return {
      damage,
      bdr: {
        rate: bdrEval.rate,
        baseDamage,
        rawBonusDamage: bdrEval.rawBonusSum,
        reducedBonusDamage: bdrEval.reducedBonusSum,
      },
    };
  }
  return { damage };
}

/** Full tables may omit a class: use the recorded base armour, never a guessed 0. */
export function siegeEvidenceDamage(
  attacker: SiegeCombatEvidence,
  defender: SiegeCombatEvidence,
  classes: Readonly<Record<string, string>> = SIEGE_EVIDENCE.classes,
  bonusDamageResistance = 0,
): number | undefined {
  return siegeEvidenceBreakdown(attacker, defender, classes, bonusDamageResistance)?.damage;
}

function applyCivModifier(
  attacker: SiegeCombatEvidence,
  modifier: SiegeCivModifier | undefined,
): { attacker: SiegeCombatEvidence; interval: number } | undefined {
  if (!modifier) return { attacker, interval: attacker.reload };
  if (!Array.isArray(modifier.attackMul) || !Number.isFinite(modifier.reloadMul) || modifier.reloadMul <= 0) return undefined;
  const baseClassIds = new Set(attacker.attacks.map(([id]) => id));
  const mulByClass = new Map<number, number>();
  for (const row of modifier.attackMul) {
    if (!Array.isArray(row) || row.length !== 2) return undefined;
    const [cls, mul] = row;
    if (!Number.isInteger(cls) || !Number.isFinite(mul) || mul <= 0 || mulByClass.has(cls!) || !baseClassIds.has(cls!)) return undefined;
    mulByClass.set(cls!, mul!);
  }
  const attacks =
    mulByClass.size > 0
      ? attacker.attacks.map(([id, amount]) => {
          const mul = mulByClass.get(id!);
          return mul !== undefined ? [id!, amount! * mul] : [id!, amount!];
        })
      : attacker.attacks;
  const interval = Math.round(attacker.reload * modifier.reloadMul * 1e9) / 1e9;
  if (!Number.isFinite(interval) || interval <= 0) return undefined;
  return { attacker: { ...attacker, attacks }, interval };
}

function applyAttackerTechs(
  attacker: SiegeCombatEvidence,
  attackerTechIds: readonly number[],
  attackerTechs: Readonly<Record<string, SiegeAttackerTechEvidence>>,
): SiegeCombatEvidence | undefined {
  if (attackerTechIds.length === 0) return attacker;
  if (!attackerTechs || typeof attackerTechs !== 'object' || Array.isArray(attackerTechs)) return undefined;
  if (!validClasses(attacker.attacks)) return undefined;
  const attackMap = new Map(attacker.attacks.map(([id, amount]) => [id!, amount!]));
  for (const tid of attackerTechIds) {
    const key = String(tid);
    if (!Object.hasOwn(attackerTechs, key)) return undefined;
    const tech = attackerTechs[key];
    if (!tech || tech.verified !== true || !Array.isArray(tech.attackMul) || tech.attackMul.length === 0) return undefined;
    const seen = new Set<number>();
    for (const row of tech.attackMul) {
      if (!Array.isArray(row) || row.length !== 2) return undefined;
      const [cls, mul] = row;
      if (!Number.isInteger(cls) || !Number.isFinite(mul) || mul <= 0 || seen.has(cls!) || !attackMap.has(cls!)) return undefined;
      seen.add(cls!);
      const next = attackMap.get(cls!)! * mul!;
      if (!Number.isFinite(next)) return undefined;
      attackMap.set(cls!, next);
    }
  }
  const attacks = attacker.attacks.map(([id]) => [id!, attackMap.get(id!)!]);
  return { ...attacker, attacks };
}

function applyAgeAutoBuilding(
  defender: SiegeCombatEvidence,
  buildingKey: string,
  targetAge: number,
  ageAutoBuildings: Readonly<Record<string, SiegeAgeAutoBuildingEvidence>>,
): SiegeCombatEvidence | undefined {
  if (!ageAutoBuildings || typeof ageAutoBuildings !== 'object' || Array.isArray(ageAutoBuildings)) return undefined;
  if (!Object.hasOwn(ageAutoBuildings, buildingKey)) return defender;
  const rule = ageAutoBuildings[buildingKey];
  if (!rule || rule.verified !== true || !Number.isInteger(rule.age) || rule.age < 1 || rule.age > 4 || !Number.isFinite(rule.hpMul) || rule.hpMul <= 0)
    return undefined;
  if (targetAge < rule.age) return defender;
  const hp = defender.hp * rule.hpMul;
  if (!Number.isFinite(hp) || hp <= 0) return undefined;
  return { ...defender, hp };
}

function applyArmorTechs(
  defender: SiegeCombatEvidence,
  armorIds: readonly number[],
  armorTechs: Readonly<Record<string, SiegeArmorTechEvidence>>,
): SiegeCombatEvidence | undefined {
  if (armorIds.length === 0) return defender;
  if (!armorTechs || typeof armorTechs !== 'object' || Array.isArray(armorTechs)) return undefined;
  if (!Number.isInteger(defender.class) || !validClasses(defender.armors)) return undefined;
  let hp = defender.hp;
  const armorMap = new Map(defender.armors.map(([id, amount]) => [id!, amount!]));
  for (const tid of armorIds) {
    const key = String(tid);
    if (!Object.hasOwn(armorTechs, key)) return undefined;
    const tech = armorTechs[key];
    if (
      !tech ||
      tech.verified !== true ||
      !Array.isArray(tech.classes) ||
      !tech.classes.includes(defender.class) ||
      !Number.isFinite(tech.hpMul) ||
      tech.hpMul <= 0 ||
      !Array.isArray(tech.armorAdd) ||
      tech.armorAdd.length === 0
    )
      return undefined;
    const seen = new Set<number>();
    for (const row of tech.armorAdd) {
      if (!Array.isArray(row) || row.length !== 2) return undefined;
      const [cls, delta] = row;
      if (!Number.isInteger(cls) || !Number.isFinite(delta) || seen.has(cls!) || !armorMap.has(cls!)) return undefined;
      seen.add(cls!);
      armorMap.set(cls!, armorMap.get(cls!)! + delta!);
    }
    hp *= tech.hpMul;
    if (!Number.isFinite(hp) || hp <= 0) return undefined;
  }
  const armors = defender.armors.map(([id]) => [id!, armorMap.get(id!)!]);
  return { ...defender, hp, armors };
}

/** Exact configurations plus catalog consistency; legal unsupported selections stay unknown. */
export function verifiedSiegeInputs(
  u: Unit,
  b: Building,
  civ: string,
  armor: readonly number[],
  attackerTechs: readonly number[] = [],
  targetAge = 4,
  evidence: SiegeEvidence = SIEGE_EVIDENCE,
  defenderOverride?: SiegeEvidenceDefenderOverride,
): SiegeEvidenceInputs | undefined {
  if (evidence.schemaVersion !== SIEGE_EVIDENCE_SCHEMA_VERSION) return undefined;
  if (!Number.isInteger(targetAge) || targetAge < 1 || targetAge > 4) return undefined;
  if (!Array.isArray(armor) || !armor.every((id) => Number.isInteger(id)) || new Set(armor).size !== armor.length) return undefined;
  if (!Array.isArray(attackerTechs) || !attackerTechs.every((id) => Number.isInteger(id)) || new Set(attackerTechs).size !== attackerTechs.length)
    return undefined;
  const sortedArmor = [...armor].sort((x, y) => x - y);
  const sortedAttackerTechs = [...attackerTechs].sort((x, y) => x - y);
  const hasOverride = defenderOverride !== undefined;
  if (hasOverride && (evidence.defenderClass13Invariant !== true || !validDefenderOverride(defenderOverride))) return undefined;

  if (
    !Array.isArray(evidence.coverage) ||
    !evidence.coverage.some(
      (c) =>
        c.status === 'verified' &&
        c.unit === u.id &&
        c.building === b.id &&
        Array.isArray(c.civs) &&
        c.civs.includes(civ) &&
        (hasOverride ||
          (Array.isArray(c.armors) && c.armors.some((allowed: readonly number[]) => Array.isArray(allowed) && sameNumberArray(allowed, sortedArmor)))) &&
        Array.isArray(c.attackerTechs) &&
        c.attackerTechs.some((allowed: readonly number[]) => Array.isArray(allowed) && sameNumberArray(allowed, sortedAttackerTechs)),
    )
  )
    return undefined;

  const aKey = String(u.id);
  const a = evidence.attackers && Object.hasOwn(evidence.attackers, aKey) ? evidence.attackers[aKey] : undefined;
  const bKey = String(b.id);
  const d = evidence.buildings && Object.hasOwn(evidence.buildings, bKey) ? evidence.buildings[bKey] : undefined;
  if (!d || !a || a.id !== u.id) return undefined;
  if (!validClasses(a.attacks) || !validClasses(d.armors)) return undefined;
  const names = a.attacks.map(([id]) => (evidence.classes && Object.hasOwn(evidence.classes, String(id)) ? evidence.classes[String(id)] : undefined));
  const dMa = d.armors.find(([id]) => id === 4)?.[1];
  const dPa = d.armors.find(([id]) => id === 3)?.[1];
  const dBarm = d.armors.find(([id]) => id === 11)?.[1];
  if (
    names.some((name) => !name) ||
    new Set(names).size !== names.length ||
    u.atks.length !== a.attacks.length ||
    new Set(u.atks.map(([name]) => name)).size !== names.length ||
    a.attacks.some(([id, amount]) => !u.atks.some(([name, value]) => name === evidence.classes[String(id)] && value === amount)) ||
    u.hp !== a.hp ||
    u.rof !== a.reload ||
    b.hp !== d.hp ||
    dMa === undefined ||
    dPa === undefined ||
    dBarm === undefined ||
    b.ma !== dMa ||
    b.pa !== dPa ||
    b.barm !== dBarm
  )
    return undefined;
  const civMod = evidence.civModifiers && Object.hasOwn(evidence.civModifiers, civ) ? evidence.civModifiers[civ] : undefined;
  const modifiedAttacker = applyCivModifier(a, civMod);
  if (!modifiedAttacker) return undefined;
  const techAttacker = applyAttackerTechs(modifiedAttacker.attacker, sortedAttackerTechs, evidence.attackerTechs);
  if (!techAttacker) return undefined;

  if (!hasOverride) {
    const agedDefender = applyAgeAutoBuilding(d, bKey, targetAge, evidence.ageAutoBuildings);
    if (!agedDefender) return undefined;
    const modifiedDefender = applyArmorTechs(agedDefender, sortedArmor, evidence.armorTechs);
    if (!modifiedDefender) return undefined;
    const breakdown = siegeEvidenceBreakdown(techAttacker, modifiedDefender, evidence.classes, 0);
    if (!breakdown) return undefined;
    return { damage: breakdown.damage, hp: modifiedDefender.hp, interval: modifiedAttacker.interval };
  }

  // 当使用通用守方且护甲科技为 {50, 51} 子集时，交叉核验审计表 ageAutoBuildings / armorTechs，保留对证据表篡改的 fail-closed 护栏。
  if (defenderOverride.dciv === '' && sortedArmor.every((id) => id === 50 || id === 51)) {
    const aged = applyAgeAutoBuilding(d, bKey, targetAge, evidence.ageAutoBuildings);
    if (!aged) return undefined;
    const checked = applyArmorTechs(aged, sortedArmor, evidence.armorTechs);
    if (!checked) return undefined;
    const checkedMa = checked.armors.find(([id]) => id === 4)?.[1];
    const checkedPa = checked.armors.find(([id]) => id === 3)?.[1];
    const checkedBarm = checked.armors.find(([id]) => id === 11)?.[1];
    if (
      Math.round(checked.hp) !== Math.round(defenderOverride.hp) ||
      checkedMa !== defenderOverride.ma ||
      checkedPa !== defenderOverride.pa ||
      checkedBarm !== defenderOverride.barm
    )
      return undefined;
  }

  const effectiveArmors = d.armors.map(([id, amount]) => {
    if (id === 4) return [4, defenderOverride.ma];
    if (id === 3) return [3, defenderOverride.pa];
    if (id === 11) return [11, defenderOverride.barm];
    return [id!, amount!];
  });
  const effectiveDefender: SiegeCombatEvidence = { ...d, hp: defenderOverride.hp, armors: effectiveArmors };
  const breakdown = siegeEvidenceBreakdown(techAttacker, effectiveDefender, evidence.classes, defenderOverride.bdr);
  if (!breakdown) return undefined;
  return {
    damage: breakdown.damage,
    hp: effectiveDefender.hp,
    interval: modifiedAttacker.interval,
    ...(breakdown.bdr ? { bdr: breakdown.bdr } : {}),
    regenPerMin: defenderOverride.regenPerMin,
  };
}
