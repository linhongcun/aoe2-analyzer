import {
  evaluateBonusDamageReduction,
  evaluateIgnoreArmor,
  hasIgnoreArmor,
  totalDamage,
  type BonusDamageReductionEvaluation,
  type DamageRow,
  type IgnoreArmorEvaluation,
} from './damageCore';
import { damageByClass, fighterCanAttack, fighterFrom } from './duel';
import { fighterProjectiles, type FighterSecondaryVolley } from './duelFighter';
import { secondaryDamageByClass } from './secondaryProjectileModel';
import { baseStats, simulate, type SimContext, type SimStep } from './simulator';
import type { Unit } from './types';

export interface DamageSource {
  source: string;
  techId?: number;
  changes: { stat: string; before: number; after: number; kind?: 'boolean' | 'bdr' }[];
}

/** 按引擎实际施加顺序记录，乘法和覆盖效果也以施加前后的数值呈现。 */
export function damageSources(ctx: SimContext, u: Unit, civ: string, age: number, sel: ReadonlySet<number>, team: ReadonlySet<number>, relics = 0) {
  const sources: DamageSource[] = [];
  const record = ({ source, techId, before, after }: SimStep) => {
    const changes: DamageSource['changes'] = [];
    for (const [key, name] of [
      ['atk', '攻击'],
      ['ma', '近战护甲'],
      ['pa', '穿刺护甲'],
    ] as const) {
      if (before[key] !== after[key]) changes.push({ stat: name, before: before[key], after: after[key] });
    }
    for (const key of new Set([...Object.keys(before.bonus), ...Object.keys(after.bonus)])) {
      const a = before.bonus[key] ?? 0,
        b = after.bonus[key] ?? 0;
      if (a !== b) changes.push({ stat: `对${key}加成`, before: a, after: b });
    }
    for (const key of new Set([...Object.keys(before.armc), ...Object.keys(after.armc)])) {
      const a = before.armc[key] ?? 0,
        b = after.armc[key] ?? 0;
      if (a !== b) changes.push({ stat: `护甲类别「${key}」`, before: a, after: b });
    }
    const beforeIgnore = hasIgnoreArmor(before.ca);
    const afterIgnore = hasIgnoreArmor(after.ca);
    if (beforeIgnore !== afterIgnore) {
      changes.push({ stat: '攻击无视护甲', before: beforeIgnore ? 1 : 0, after: afterIgnore ? 1 : 0, kind: 'boolean' });
    }
    if (Math.abs(before.bdr - after.bdr) > 1e-9) {
      changes.push({ stat: '额外伤害减免', before: before.bdr, after: after.bdr, kind: 'bdr' });
    }
    if (changes.length) sources.push({ source, techId, changes });
  };
  const stats = simulate(ctx, u, civ, age, sel, team, record, relics);
  return { sources, base: fighterFrom(u, baseStats(u)), fighter: fighterFrom(u, stats) };
}

type DamageBreakdownResult =
  | { canAttack: false; rows: []; subtotal: 0; minimum: 0; total: 0; expected: 0 }
  | {
      canAttack: true;
      rows: DamageRow[];
      subtotal: number;
      minimum: number;
      perProjectile: number;
      projectiles: number;
      primaryTotal: number;
      primaryAcc: number;
      /** 主弹全轮期望伤害，供穿透/溅射副伤展示严格隔离副弹。 */
      primaryExpected: number;
      /** 整轮命中伤害 = 主弹 + 独立副弹。 */
      total: number;
      /** 整轮期望伤害 = 主弹期望 + 独立副弹期望。 */
      expected: number;
      ignoreArmor: IgnoreArmorEvaluation;
      bonusDamageReduction: BonusDamageReductionEvaluation;
      secondary?: {
        rows: DamageRow[];
        count: number;
        subtotal: number;
        minimum: number;
        single: number;
        total: number;
        acc: number;
        hasIndependentAcc: boolean;
        expected: number;
        ignoreArmor: IgnoreArmorEvaluation;
        bonusDamageReduction: BonusDamageReductionEvaluation;
        isBurstSequential: boolean;
        burstStepSeconds: number;
        effectiveCycleRof: number;
        exemptFromElevation: true;
      };
    };

export function damageBreakdown(a: ReturnType<typeof fighterFrom>, b: ReturnType<typeof fighterFrom>): DamageBreakdownResult {
  if (!fighterCanAttack(a)) return { canAttack: false, rows: [], subtotal: 0, minimum: 0, total: 0, expected: 0 };
  const rows = damageByClass(a, b);
  const secondaryRows = a.secondaryVolley ? secondaryDamageByClass(a, b) : [];
  const subtotal = rows.reduce((sum, row) => sum + row.damage, 0);
  const perProjectile = totalDamage(rows);
  const projectiles = fighterProjectiles(a);
  const primaryTotal = perProjectile * projectiles;
  const primaryAcc = !a.ranged || a.accuracyMode === 'assume-hit' ? 1 : a.acc;
  const primaryExpected = primaryTotal * primaryAcc;
  const secondaryVolley: FighterSecondaryVolley | undefined = a.secondaryVolley;
  const secondarySubtotal = secondaryRows.reduce((sum, row) => sum + row.damage, 0);
  const secondarySingle = totalDamage(secondaryRows);
  const secondary = secondaryVolley && secondaryVolley.count > 0
    ? {
        rows: secondaryRows,
        count: secondaryVolley.count,
        subtotal: secondarySubtotal,
        minimum: Math.max(0, 1 - secondarySubtotal),
        single: secondarySingle,
        total: secondarySingle * secondaryVolley.count,
        acc: secondaryVolley.acc,
        hasIndependentAcc: secondaryVolley.hasIndependentAcc === true,
        expected: secondarySingle * secondaryVolley.count * secondaryVolley.acc,
        ignoreArmor: evaluateIgnoreArmor({ attack: secondaryVolley.attack as Record<string, number>, canAttack: a.canAttack, combatAbility: a.combatAbility }, b),
        bonusDamageReduction: evaluateBonusDamageReduction(secondaryRows),
        isBurstSequential: secondaryVolley.isBurstSequential,
        burstStepSeconds: secondaryVolley.burstStepSeconds,
        effectiveCycleRof: secondaryVolley.effectiveCycleRof,
        exemptFromElevation: true as const,
      }
    : undefined;
  return {
    canAttack: true,
    rows,
    subtotal,
    minimum: Math.max(0, 1 - subtotal),
    perProjectile,
    projectiles,
    primaryTotal,
    primaryAcc,
    primaryExpected,
    total: primaryTotal + (secondary?.total ?? 0),
    expected: primaryExpected + (secondary?.expected ?? 0),
    ignoreArmor: evaluateIgnoreArmor(a, b),
    bonusDamageReduction: evaluateBonusDamageReduction(rows),
    ...(secondary ? { secondary } : {}),
  };
}
