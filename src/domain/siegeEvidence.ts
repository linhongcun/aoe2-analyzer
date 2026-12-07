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

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const isIntSet = (ids: readonly number[]) => Array.isArray(ids) && ids.every((id) => Number.isInteger(id)) && new Set(ids).size === ids.length;
const sameNumberArray = (a: readonly number[], b: readonly number[]) => a.length === b.length && a.every((v, i) => v === b[i]);
const own = <T>(rec: Readonly<Record<string, T>> | undefined, key: string): T | undefined => (rec && Object.hasOwn(rec, key) ? rec[key] : undefined);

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
] as const;

const NEUTRAL_ATK_MODS: readonly [string, number][] = [
  ['blastDamage', 1],
  ['accuracy', 100],
  ['projectiles', 1],
  ['maxProjectiles', 1],
  ['secondaryProjectile', -1],
  ['specialAbility', 0],
  ['chargeType', 0],
  ['chargeEvent', 0],
  ['rear', 0],
  ['flank', 1],
];

const validModifiers = (m: Readonly<Record<string, number>>) =>
  !!m && Object.keys(m).length === MODIFIER_KEYS.length && MODIFIER_KEYS.every((k) => Number.isFinite(m[k]));

const validDefenderOverride = (o: SiegeEvidenceDefenderOverride): boolean =>
  isRecord(o) &&
  Number.isFinite(o.hp) &&
  o.hp > 0 &&
  Number.isFinite(o.ma) &&
  Number.isFinite(o.pa) &&
  Number.isFinite(o.barm) &&
  Number.isFinite(o.bdr) &&
  o.bdr >= 0 &&
  o.bdr <= 1 &&
  Number.isFinite(o.regenPerMin) &&
  o.regenPerMin >= 0 &&
  typeof o.dciv === 'string';

const readBuildingArmors = (armors: readonly (readonly number[])[]) => {
  const get = (id: number) => armors.find(([k]) => k === id)?.[1];
  return [get(4), get(3), get(11)] as const;
};

function applyClassDelta(map: Map<number, number>, rows: readonly (readonly number[])[], mode: 'mul' | 'add'): boolean {
  const seen = new Set<number>();
  for (const row of rows) {
    if (!Array.isArray(row) || row.length !== 2) return false;
    const [cls, v] = row;
    if (!Number.isInteger(cls) || !Number.isFinite(v) || (mode === 'mul' && v! <= 0) || seen.has(cls!) || !map.has(cls!)) return false;
    seen.add(cls!);
    const next = mode === 'mul' ? map.get(cls!)! * v! : map.get(cls!)! + v!;
    if (!Number.isFinite(next)) return false;
    map.set(cls!, next);
  }
  return true;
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
    !isRecord(classes) ||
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
    NEUTRAL_ATK_MODS.some(([k, expected]) => attacker.modifiers[k] !== expected) ||
    defender.modifiers.bonusResistance !== 0 ||
    defender.modifiers.reflection !== 0
  )
    return undefined;
  const names = attacker.attacks.map(([id]) => own(classes, String(id)));
  if (names.some((name) => !name) || new Set(names).size !== names.length) return undefined;
  const explicit = new Map(defender.armors.map(([id, amount]) => [id!, amount!]));
  const attacks: Record<string, number> = {};
  const armors: Record<string, number> = {};
  attacker.attacks.forEach(([id, amount], i) => {
    const name = names[i]!;
    attacks[name] = amount!;
    armors[name] = explicit.get(id!) ?? defender.baseArmor;
  });
  const rows = damageRows(attacks, armors, { negativeAttack: false, missingArmor: 'error', bonusDamageResistance });
  if (rows.problems.length) return undefined;
  const damage = totalDamage(rows.rows);
  if (!Number.isFinite(damage) || damage <= 0) return undefined;
  const bdrEval = evaluateBonusDamageReduction(rows.rows);
  if (bdrEval.active && bdrEval.netPositive) {
    const baseDamage = rows.rows.filter((r) => r.category === '近战' || r.category === '穿刺').reduce((sum, r) => sum + r.damage, 0);
    return { damage, bdr: { rate: bdrEval.rate, baseDamage, rawBonusDamage: bdrEval.rawBonusSum, reducedBonusDamage: bdrEval.reducedBonusSum } };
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

function applyCivModifier(attacker: SiegeCombatEvidence, modifier: SiegeCivModifier | undefined) {
  if (!modifier) return { attacker, interval: attacker.reload };
  if (!Array.isArray(modifier.attackMul) || !Number.isFinite(modifier.reloadMul) || modifier.reloadMul <= 0) return undefined;
  const map = new Map(attacker.attacks.map(([id, amount]) => [id!, amount!]));
  if (!applyClassDelta(map, modifier.attackMul, 'mul')) return undefined;
  const interval = Math.round(attacker.reload * modifier.reloadMul * 1e9) / 1e9;
  if (!Number.isFinite(interval) || interval <= 0) return undefined;
  return { attacker: { ...attacker, attacks: attacker.attacks.map(([id]) => [id!, map.get(id!)!]) }, interval };
}

function applyAttackerTechs(
  attacker: SiegeCombatEvidence,
  attackerTechIds: readonly number[],
  attackerTechs: Readonly<Record<string, SiegeAttackerTechEvidence>>,
): SiegeCombatEvidence | undefined {
  if (!attackerTechIds.length) return attacker;
  if (!isRecord(attackerTechs) || !validClasses(attacker.attacks)) return undefined;
  const map = new Map(attacker.attacks.map(([id, amount]) => [id!, amount!]));
  for (const tid of attackerTechIds) {
    const tech = own(attackerTechs, String(tid));
    if (!tech || tech.verified !== true || !Array.isArray(tech.attackMul) || !tech.attackMul.length || !applyClassDelta(map, tech.attackMul, 'mul')) return undefined;
  }
  return { ...attacker, attacks: attacker.attacks.map(([id]) => [id!, map.get(id!)!]) };
}

function applyAgeAutoBuilding(
  defender: SiegeCombatEvidence,
  buildingKey: string,
  targetAge: number,
  ageAutoBuildings: Readonly<Record<string, SiegeAgeAutoBuildingEvidence>>,
): SiegeCombatEvidence | undefined {
  if (!isRecord(ageAutoBuildings)) return undefined;
  const rule = own(ageAutoBuildings, buildingKey);
  if (!rule) return defender;
  if (rule.verified !== true || !Number.isInteger(rule.age) || rule.age < 1 || rule.age > 4 || !Number.isFinite(rule.hpMul) || rule.hpMul <= 0) return undefined;
  if (targetAge < rule.age) return defender;
  const hp = defender.hp * rule.hpMul;
  return Number.isFinite(hp) && hp > 0 ? { ...defender, hp } : undefined;
}

function applyArmorTechs(
  defender: SiegeCombatEvidence,
  armorIds: readonly number[],
  armorTechs: Readonly<Record<string, SiegeArmorTechEvidence>>,
): SiegeCombatEvidence | undefined {
  if (!armorIds.length) return defender;
  if (!isRecord(armorTechs) || !Number.isInteger(defender.class) || !validClasses(defender.armors)) return undefined;
  let hp = defender.hp;
  const map = new Map(defender.armors.map(([id, amount]) => [id!, amount!]));
  for (const tid of armorIds) {
    const tech = own(armorTechs, String(tid));
    if (
      !tech ||
      tech.verified !== true ||
      !Array.isArray(tech.classes) ||
      !tech.classes.includes(defender.class) ||
      !Number.isFinite(tech.hpMul) ||
      tech.hpMul <= 0 ||
      !Array.isArray(tech.armorAdd) ||
      !tech.armorAdd.length ||
      !applyClassDelta(map, tech.armorAdd, 'add')
    )
      return undefined;
    hp *= tech.hpMul;
    if (!Number.isFinite(hp) || hp <= 0) return undefined;
  }
  return { ...defender, hp, armors: defender.armors.map(([id]) => [id!, map.get(id!)!]) };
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
  if (evidence.schemaVersion !== SIEGE_EVIDENCE_SCHEMA_VERSION || !Number.isInteger(targetAge) || targetAge < 1 || targetAge > 4) return undefined;
  if (!isIntSet(armor) || !isIntSet(attackerTechs)) return undefined;
  const sortedArmor = [...armor].sort((x, y) => x - y);
  const sortedAttackerTechs = [...attackerTechs].sort((x, y) => x - y);
  const hasOverride = defenderOverride !== undefined;
  if (hasOverride && (evidence.defenderClass13Invariant !== true || !validDefenderOverride(defenderOverride))) return undefined;

  const covered =
    Array.isArray(evidence.coverage) &&
    evidence.coverage.some(
      (c) =>
        c.status === 'verified' &&
        c.unit === u.id &&
        c.building === b.id &&
        Array.isArray(c.civs) &&
        c.civs.includes(civ) &&
        (hasOverride || (Array.isArray(c.armors) && c.armors.some((a: readonly number[]) => Array.isArray(a) && sameNumberArray(a, sortedArmor)))) &&
        Array.isArray(c.attackerTechs) &&
        c.attackerTechs.some((a: readonly number[]) => Array.isArray(a) && sameNumberArray(a, sortedAttackerTechs)),
    );
  if (!covered) return undefined;

  const a = own(evidence.attackers, String(u.id));
  const bKey = String(b.id);
  const d = own(evidence.buildings, bKey);
  if (!d || !a || a.id !== u.id || !validClasses(a.attacks) || !validClasses(d.armors)) return undefined;
  const names = a.attacks.map(([id]) => own(evidence.classes, String(id)));
  const [dMa, dPa, dBarm] = readBuildingArmors(d.armors);
  if (
    names.some((name) => !name) ||
    new Set(names).size !== names.length ||
    u.atks.length !== a.attacks.length ||
    new Set(u.atks.map(([name]) => name)).size !== names.length ||
    a.attacks.some(([id, amount]) => !u.atks.some(([name, value]) => name === evidence.classes[String(id)] && value === amount)) ||
    u.hp !== a.hp ||
    u.rof !== a.reload ||
    b.hp !== d.hp ||
    b.ma !== dMa ||
    b.pa !== dPa ||
    b.barm !== dBarm
  )
    return undefined;

  const modifiedAttacker = applyCivModifier(a, own(evidence.civModifiers, civ));
  if (!modifiedAttacker) return undefined;
  const techAttacker = applyAttackerTechs(modifiedAttacker.attacker, sortedAttackerTechs, evidence.attackerTechs);
  if (!techAttacker) return undefined;

  if (!hasOverride) {
    const aged = applyAgeAutoBuilding(d, bKey, targetAge, evidence.ageAutoBuildings);
    const modifiedDefender = aged && applyArmorTechs(aged, sortedArmor, evidence.armorTechs);
    const breakdown = modifiedDefender && siegeEvidenceBreakdown(techAttacker, modifiedDefender, evidence.classes, 0);
    return breakdown ? { damage: breakdown.damage, hp: modifiedDefender.hp, interval: modifiedAttacker.interval } : undefined;
  }

  if (defenderOverride.dciv === '' && sortedArmor.every((id) => id === 50 || id === 51)) {
    const aged = applyAgeAutoBuilding(d, bKey, targetAge, evidence.ageAutoBuildings);
    const checked = aged && applyArmorTechs(aged, sortedArmor, evidence.armorTechs);
    if (!checked) return undefined;
    const [checkedMa, checkedPa, checkedBarm] = readBuildingArmors(checked.armors);
    if (
      Math.round(checked.hp) !== Math.round(defenderOverride.hp) ||
      checkedMa !== defenderOverride.ma ||
      checkedPa !== defenderOverride.pa ||
      checkedBarm !== defenderOverride.barm
    )
      return undefined;
  }

  const effectiveDefender: SiegeCombatEvidence = {
    ...d,
    hp: defenderOverride.hp,
    armors: d.armors.map(([id, amount]) => (id === 4 ? [4, defenderOverride.ma] : id === 3 ? [3, defenderOverride.pa] : id === 11 ? [11, defenderOverride.barm] : [id!, amount!])),
  };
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
