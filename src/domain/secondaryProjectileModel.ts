/**
 * issue 2726：独立副弹丸数量、攻击、命中率、实效周期与 2D 配置的单源派生模型。
 * 供 #/duel、混编 2D 适配器与战略高地页共用；duel-core 不反向依赖本模块。
 */
import { DAT, type DatEco } from './datEffects';
import { totalDamage, type DamageRow } from './damageCore';
import { damageByClass, fighterCanAttack, fighterProjectiles, type Fighter, type FighterSecondaryVolley } from './duelFighter';
import type { Sim2dRowSecondaryProjConfig } from './sim2d/types';
import type { StatSet, Tech, Unit } from './types';

export const BURST_STEP_SECONDS = 0.221667;

function activeCivBonusEntries(civ: string, age: number, selectedEn: ReadonlySet<string>) {
  return (DAT.civs[civ]?.bonus ?? []).filter((entry) => entry.age <= age && (!entry.req.length || entry.req.every((reqEn) => selectedEn.has(reqEn))));
}

/** 仅聚合 a === 107（TotalProjectiles）正增量，严禁叠加 a === 102（MaxTotalProjectiles）防止副弹双计。 */
function extraProjFromEcoA107(eco: readonly DatEco[] | undefined, unitId: number): number {
  if (!eco?.length) return 0;
  let delta = 0;
  for (const item of eco) {
    if (item.a !== 107 || !item.t?.includes(unitId) || typeof item.v !== 'number' || !Number.isFinite(item.v)) continue;
    if (item.op === 'add' && item.v > 0) delta += item.v;
    else if (item.op === 'set' && item.v > 1) delta = Math.max(delta, item.v - 1);
  }
  return Math.max(0, Math.round(delta));
}

/** 实算副弹丸每轮额外枚数（单一真源，供静态、解析回落与 2D 配置共用）。 */
export function computeSecondaryProjectileExtraCount(civ: string, age: number, unit: Unit, selectedTechs: readonly Tech[]): number {
  const selectedEn = new Set(selectedTechs.map((t) => t.en));
  let extraProj = 0;
  for (const bonus of activeCivBonusEntries(civ, age, selectedEn)) extraProj += extraProjFromEcoA107(bonus.eco, unit.id);
  for (const tech of selectedTechs) {
    if (tech.civs.includes(civ)) extraProj += extraProjFromEcoA107(DAT.techs[tech.en]?.eco, unit.id);
  }
  return Math.max(0, (unit.totalProjectiles ?? 1) - 1) + extraProj;
}

const BURST_UNIT_IDS = new Set([73, 559, 1231, 1233, 1260]);
const SHU_BURST_UNIT_IDS = new Set([4, 24, 492]);

/** 逐发连射多箭仅锁定中国诸葛弩、库曼钦察与研发弩箭匣的蜀步弓系。 */
export function isSequentialBurstSecondary(unitId: number, selectedTechs?: readonly Pick<Tech, 'id'>[]): boolean {
  if (BURST_UNIT_IDS.has(unitId)) return true;
  return SHU_BURST_UNIT_IDS.has(unitId) && Boolean(selectedTechs?.some((t) => t.id === 1069));
}

export function computeEffectiveCycleRof(baseRof: number, count: number, isBurstSequential: boolean): number {
  return baseRof + (isBurstSequential ? count * BURST_STEP_SECONDS : 0);
}

export interface ResolveSecondaryVolleyOptions {
  readonly civ: string;
  readonly age: number;
  readonly selectedTechs: readonly Tech[];
}

/** 派生当前文明/时代/科技下的独立副弹丸单轮模型；无有效副弹时返回 undefined。 */
export function resolveSecondaryVolley(unit: Unit, S: StatSet, opts: ResolveSecondaryVolleyOptions): FighterSecondaryVolley | undefined {
  if (!unit.secondaryProjectile) return undefined;
  const count = computeSecondaryProjectileExtraCount(opts.civ, opts.age, unit, opts.selectedTechs);
  if (count <= 0) return undefined;
  const attack: Record<string, number> = {};
  for (const [clsName, amt] of unit.secondaryProjectile.atks) attack[clsName] = amt;
  if ((unit.id === 1120 || unit.id === 1122) && opts.selectedTechs.some((t) => t.id === 47)) {
    attack['穿刺'] = (attack['穿刺'] ?? 0) + 1;
  }
  const clampedAcc = Math.min(100, Math.max(0, S.acc));
  const assumeHit = unit.rng > 1 && unit.acc === 0 && clampedAcc === 0;
  const hasIndependentAcc = unit.secondaryProjectile.acc !== undefined;
  const acc = assumeHit ? 1 : hasIndependentAcc ? unit.secondaryProjectile.acc! / 100 : clampedAcc / 100;
  const isBurstSequential = isSequentialBurstSecondary(unit.id, opts.selectedTechs);
  const burstStepSeconds = isBurstSequential ? BURST_STEP_SECONDS : 0;
  return {
    count,
    attack,
    acc,
    ...(hasIndependentAcc ? { hasIndependentAcc: true } : {}),
    exemptFromElevation: true,
    isBurstSequential,
    burstStepSeconds,
    effectiveCycleRof: computeEffectiveCycleRof(S.rof, count, isBurstSequential),
  };
}

/** 纯数据转换为 2D 行副弹配置；非连射单位不写 burstStepSeconds，保持齐射路径逐比特不变。 */
export function toSim2dSecondaryConfig(unit: Unit, volley: FighterSecondaryVolley): Sim2dRowSecondaryProjConfig {
  const sec = unit.secondaryProjectile;
  return {
    mode: 'secondary-entity',
    count: volley.count,
    ...(sec ? { speed: sec.speed } : {}),
    attacks: volley.attack,
    ...(sec?.passThrough ? { passThrough: true, passThroughRatio: 0.5 } : {}),
    ...(sec?.acc !== undefined ? { accuracy: sec.acc / 100 } : {}),
    ...(sec?.disp !== undefined ? { dispersion: sec.disp } : {}),
    ...(volley.burstStepSeconds > 0 ? { burstStepSeconds: volley.burstStepSeconds } : {}),
  };
}

/** 是否为多弹丸每轮口径（同型满额多弹或独立副弹）。 */
export function fighterHasMultiVolley(f: Pick<Fighter, 'projectiles' | 'secondaryVolley'>): boolean {
  return fighterProjectiles(f) > 1 || Boolean(f.secondaryVolley && f.secondaryVolley.count > 0);
}

/** 独立副弹丸单枚的分类伤害行。 */
export function secondaryDamageByClass(
  a: Pick<Fighter, 'canAttack' | 'contact' | 'combatAbility' | 'secondaryVolley'>,
  d: Pick<Fighter, 'armor' | 'combatAbility' | 'bonusDamageResistance'>,
): DamageRow[] {
  const s = a.secondaryVolley;
  if (!s || s.count <= 0 || !fighterCanAttack({ attack: s.attack as Record<string, number>, canAttack: a.canAttack, contact: a.contact })) return [];
  return damageByClass({ attack: s.attack as Record<string, number>, canAttack: a.canAttack, contact: a.contact, combatAbility: a.combatAbility }, d);
}

export function secondarySingleDamage(
  a: Pick<Fighter, 'canAttack' | 'contact' | 'combatAbility' | 'secondaryVolley'>,
  d: Pick<Fighter, 'armor' | 'combatAbility' | 'bonusDamageResistance'>,
): number {
  return totalDamage(secondaryDamageByClass(a, d));
}

/** 高地/坡下倍率只乘主弹，独立副弹严格免疫高地。 */
export function damagePerHitWithElevation(
  a: Pick<Fighter, 'attack' | 'canAttack' | 'contact' | 'combatAbility' | 'projectiles' | 'secondaryVolley'>,
  d: Pick<Fighter, 'armor' | 'combatAbility' | 'bonusDamageResistance'>,
  elevationMult: number,
): number {
  if (!fighterCanAttack(a)) return 0;
  const primary = totalDamage(damageByClass(a, d)) * fighterProjectiles(a) * elevationMult;
  const secondary = a.secondaryVolley && a.secondaryVolley.count > 0 ? a.secondaryVolley.count * secondarySingleDamage(a, d) : 0;
  return primary + secondary;
}
