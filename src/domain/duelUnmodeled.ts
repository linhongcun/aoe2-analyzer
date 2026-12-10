/**
 * issue 1296 / 1367：单位 PK 未建模核心战斗机制检测（纯函数，无 React/UI 依赖）。
 * 100% 由固定 DAT / units.json / effects.json 数据驱动，零硬编码单位或科技 ID 白名单。
 */
import { applyCombatAbilityEco, DAT, type DatEco } from './datEffects';
import { modeledFullProjectiles } from './duelFighter';
import {
  allowsRangedChargeTarget,
  getProjectileGuidanceScope,
  hasPositiveDamageReflection,
  hasPositiveEcoAttr,
  hasPositiveExtraProjectiles,
  hasPositiveRegen,
  hasPositiveSplash,
  hasProjectileGuidance,
  hasProjectilePassThrough,
  hasProjectilePoison,
  isSingleShotChargeProjectileEco,
  keepsScopedUnmodeledTech,
  projectileGuidanceDuelDetail,
  projectileGuidanceLabel,
  resolveTechChargeGrant,
  type TechChargeGrant,
} from './duelUnmodeledEco';
import { detectScriptedUnmodeled, hasScriptedUnmodeledTechForUnit, type ScriptedDetectedMechanism } from './scriptedUnmodeled';
import { resolveMeleeTrample } from './meleeTrample';
import { resolvePassThrough, resolveRangedSplash } from './rangedAoe';
import type { Sim2dSpecialMechId } from './sim2d/types';
import type { SimTech } from './simulator';
import type { Tech, Unit } from './types';

export {
  hasPositiveDamageReflection,
  hasPositiveEcoAttr,
  isSingleShotChargeProjectileEco,
  keepsScopedUnmodeledTech,
  resolveTechChargeGrant,
  type TechChargeGrant,
};

export type UnmodeledKind =
  | 'charge'
  | 'multi-projectile'
  | 'splash'
  | 'dismount'
  | 'form-switch'
  | 'armor-strip'
  | 'aura'
  | 'on-hit'
  | 'pass-through'
  | 'damaged-bonus'
  | 'low-hp-transform'
  | 'regen'
  | 'death-heal'
  | 'damage-reflection'
  | 'projectile-guidance'
  | 'kill-scaling'
  | 'death-explosion';

export interface UnmodeledMechanism {
  kind: UnmodeledKind;
  pill: string;
  detail: string;
  techId?: number;
  techEn?: string;
  readonly sim2dMechId?: Sim2dSpecialMechId;
}

export interface DuelUnmodeledInput {
  side: 'a' | 'b';
  badge: string;
  unit: Unit;
  civ: string;
  age: number;
  selectedTechs: readonly Tech[];
  rowIndex?: number;
  count?: number;
}

export interface DuelUnmodeledEntry {
  side: 'a' | 'b';
  badge: string;
  unit: Unit;
  civ: string;
  mechanisms: UnmodeledMechanism[];
  rowIndex?: number;
  count?: number;
}

const EPS = 1e-9;
const mech = (kind: UnmodeledKind, pill: string, detail: string, tech?: Tech, sim2dMechId?: Sim2dSpecialMechId): UnmodeledMechanism => ({
  kind,
  pill: tech ? `${pill} · ${tech.zh}` : pill,
  detail,
  ...(tech ? { techId: tech.id, techEn: tech.en } : {}),
  ...(sim2dMechId ? { sim2dMechId } : {}),
});
const isOrganGunScatter = (u: Unit): boolean =>
  (u.totalProjectiles ?? 0) > 1 && !u.hasSecondaryProjectile && u.blast === 0 && !u.projectilePassThrough && u.acc === 0 && (u.accuracyDispersion ?? 0) > 0;
function mapScriptedSim2dMechId(s: ScriptedDetectedMechanism): Sim2dSpecialMechId | undefined {
  if (s.scriptedId === 'aztecs-jaguar-warrior-kill-scaling' || s.scriptedId === 'wei-tiger-cavalry-kill-scaling') return 'kill-scaling';
  if (s.scriptedId === 'bohemians-hussite-wagon-rear-mitigation') return 'hussite-cover';
  if (s.techId === 1007) return 'regen';
  if (s.techId === 1070 || s.techId === 1464) return 'formation-aura';
  return undefined;
}
const techClause = (tech: Tech) => `（已选科技「${tech.zh}」；未勾选该科技时本项不会触发）`;

export function normalizeCombatAbility(ca?: number): number {
  return typeof ca === 'number' && Number.isFinite(ca) ? Math.max(0, Math.trunc(ca)) : 0;
}

const unmodeledCombatAbilitySig = (ca: number) => {
  const n = normalizeCombatAbility(ca);
  return (n & 4 ? 1 : 0) | (n & 96 ? 2 : 0) | (n & 128 ? 4 : 0);
};

const ecoAttrMaskCache = new WeakMap<readonly DatEco[], number>();
const ECO_ATTR_BITS: Readonly<Record<number, number>> = { 22: 1, 102: 2, 107: 2, 109: 4, 118: 8, 62: 16, 63: 32 };

function getEcoAttrMask(eco: readonly DatEco[] | undefined): number {
  if (!eco?.length) return 0;
  let mask = ecoAttrMaskCache.get(eco);
  if (mask === undefined) {
    mask = 0;
    for (const item of eco) if (item.a !== undefined) mask |= ECO_ATTR_BITS[item.a] ?? 0;
    ecoAttrMaskCache.set(eco, mask);
  }
  return mask;
}

function applyEffectiveCombatAbility(
  baseCa: number | undefined,
  unitId: number,
  activeCivBonuses: readonly { eco: readonly DatEco[] }[],
  selectedTechs: readonly Tech[],
  civMask?: number,
  techMask?: number,
): number {
  let ca = normalizeCombatAbility(baseCa);
  if (civMask === undefined || (civMask & 32) !== 0) {
    for (const entry of activeCivBonuses) if ((getEcoAttrMask(entry.eco) & 32) !== 0) ca = applyCombatAbilityEco(ca, entry.eco, unitId);
  }
  if (techMask === undefined || (techMask & 32) !== 0) {
    for (const tech of selectedTechs) {
      const eco = DAT.techs[tech.en]?.eco;
      if ((getEcoAttrMask(eco) & 32) !== 0) ca = applyCombatAbilityEco(ca, eco, unitId);
    }
  }
  return normalizeCombatAbility(ca);
}

export function effectiveCombatAbility(baseCa: number | undefined, unitId: number, civ: string, age: number, selectedTechs: readonly Tech[]): number {
  const selectedEn = new Set(selectedTechs.map((t) => t.en));
  const activeCivBonuses = (DAT.civs[civ]?.bonus ?? []).filter(
    (entry) => entry.age <= age && (!entry.req.length || entry.req.every((reqEn) => selectedEn.has(reqEn))),
  );
  return applyEffectiveCombatAbility(baseCa, unitId, activeCivBonuses, selectedTechs);
}

export function applicableUnmodeledTechIds(
  avail: readonly SimTech[],
  unitId: number,
  baseCombatAbility = 0,
  baseChargeType = 0,
  unitCls?: readonly number[],
): Set<number> {
  const ids = new Set<number>();
  const baseSig = unmodeledCombatAbilitySig(baseCombatAbility);
  for (const { t } of avail) {
    if (
      hasProjectilePoison(t.en, unitId) ||
      hasProjectilePassThrough(t.en, unitId) ||
      hasProjectileGuidance(t.en, unitId) ||
      hasScriptedUnmodeledTechForUnit(t.en, unitId, unitCls)
    ) {
      ids.add(t.id);
      continue;
    }
    const eco = DAT.techs[t.en]?.eco;
    const mask = getEcoAttrMask(eco);
    if (
      mask !== 0 &&
      (((mask & 1) !== 0 && hasPositiveSplash(eco, unitId)) ||
        ((mask & 2) !== 0 && hasPositiveExtraProjectiles(eco, unitId)) ||
        ((mask & 4) !== 0 && hasPositiveRegen(eco, unitId)) ||
        ((mask & 8) !== 0 && hasPositiveDamageReflection(eco, unitId)) ||
        ((mask & 16) !== 0 && resolveTechChargeGrant(eco, unitId, baseChargeType) !== null) ||
        ((mask & 32) !== 0 && unmodeledCombatAbilitySig(applyCombatAbilityEco(normalizeCombatAbility(baseCombatAbility), eco!, unitId)) !== baseSig))
    ) {
      ids.add(t.id);
    }
  }
  return ids;
}

function detectChargeMechanism(
  unit: Pick<Unit, 'chargeType' | 'chargeEvent' | 'chargeMultiProjectiles' | 'chargeTarget' | 'cls'>,
  opponents?: readonly Unit[],
): UnmodeledMechanism | null {
  const ct = unit.chargeType ?? 0;
  if (!Number.isFinite(ct) || ct <= 0) return null;
  if (ct === 4) return mech('charge', '充能投射物闪避', '当前未计入充能投射物闪避护盾；抗远程生存能力通常高于此处估算。', undefined, 'dodge-shield');
  if (ct === 5) return mech('charge', '充能近战格挡', '当前未计入充能近战格挡护盾；抗近战生存能力通常高于此处估算。', undefined, 'melee-shield');
  if (ct === 2) return mech('charge', '生命值充能', '当前未计入生命值充能机制；实战生存能力可能高于此处估算。');
  if (ct === 1 || ct === 3) {
    return unit.chargeEvent === 1
      ? mech('charge', '蓄力增伤攻击', '当前仅按基础主攻击逐击结算，未计入蓄力攻击的周期额外增伤；实战爆发输出通常高于此处估算。', undefined, 'charge-attack')
      : mech('charge', '充能特殊机制', '当前未计入该单位的充能特殊机制（非普通攻击增伤）；实战接敌或技能表现可能偏离此处估算。');
  }
  if (ct === 6 || ct === 7) {
    if (!allowsRangedChargeTarget(unit, opponents)) return null;
    return unit.chargeMultiProjectiles === true
      ? mech('charge', '充能多箭齐射', '当前仅按基础单次主攻击逐击结算，未计入充能多弹丸齐射；实战爆发输出通常高于此处估算。')
      : mech('charge', '充能远程攻击', '当前仅按基础主攻击逐击结算，未计入充能远程攻击；实战输出或压制能力可能高于此处估算。');
  }
  return mech('charge', '充能特殊机制', '当前未计入该单位的充能特殊机制；实战表现可能偏离此处估算。');
}

const ON_HIT_MAP: Record<string, readonly [string, string]> = {
  dot: ['命中后持续伤害', '当前未计入命中后的持续伤害；实际输出通常高于此处估算。'],
  slow: ['命中减速', '当前未计入命中后使目标减速；目标更难脱离或追击，实战表现通常高于此处估算。'],
  'attack-speed': ['越战越快', '当前按固定攻击间隔结算，未计入持续作战后攻击速度的提升；长时间缠斗时实际输出通常高于此处估算。'],
};

const FORM_ORIGIN_MAP: Record<string, readonly [UnmodeledKind, string, string]> = {
  dismount: ['dismount', '单形态下马阶段', '当前仅按阵亡后的下马步兵形态独立结算，未计入阵亡前的骑乘阶段承伤与输出。'],
  weapon: ['form-switch', '可切换形态', '当前仅按近战模式持续交战结算，未计入战斗中切换为远程模式的效果。'],
  barrage: ['form-switch', '可切换形态', '当前仅按掩护模式持续交战结算，未计入战斗中切换为集中射击的效果。'],
};

function formatTechChargeMechanism(base: UnmodeledMechanism, tech: Tech): UnmodeledMechanism {
  const insert = techClause(tech);
  const semiIdx = base.detail.indexOf('；');
  const detail = semiIdx >= 0 ? `${base.detail.slice(0, semiIdx)}${insert}${base.detail.slice(semiIdx)}` : `${base.detail}${insert}`;
  return mech('charge', base.pill, detail, tech, base.sim2dMechId);
}

export function detectUnitUnmodeled(input: {
  unit: Unit;
  civ: string;
  age: number;
  selectedTechs: readonly Tech[];
  allies?: readonly Unit[];
  opponents?: readonly Unit[];
  omitModeledMeleeTrample?: boolean;
  omitModeledRangedSplash?: boolean;
  omitModeledPassThrough?: boolean;
}): UnmodeledMechanism[] {
  const {
    unit,
    civ,
    age,
    selectedTechs,
    allies,
    opponents,
    omitModeledMeleeTrample = false,
    omitModeledRangedSplash = false,
    omitModeledPassThrough = false,
  } = input;
  const out: UnmodeledMechanism[] = [];
  const ranged = unit.rng > 1;
  const selectedEn = new Set(selectedTechs.map((t) => t.en));
  const activeCivBonuses = (DAT.civs[civ]?.bonus ?? []).filter(
    (entry) => entry.age <= age && (!entry.req.length || entry.req.every((reqEn) => selectedEn.has(reqEn))),
  );
  let civMask = 0,
    techMask = 0;
  for (const entry of activeCivBonuses) civMask |= getEcoAttrMask(entry.eco);
  for (const tech of selectedTechs) techMask |= getEcoAttrMask(DAT.techs[tech.en]?.eco);

  const forTechBit = (bit: number, fn: (tech: Tech, eco: readonly DatEco[]) => void) => {
    if ((techMask & bit) === 0) return;
    for (const tech of selectedTechs) {
      const eco = DAT.techs[tech.en]?.eco;
      if (eco && (getEcoAttrMask(eco) & bit) !== 0) fn(tech, eco);
    }
  };

  // 1. 充能机制
  const charge = detectChargeMechanism(unit, opponents);
  if (charge) out.push(charge);
  const techChargeById = new Map<number, TechChargeGrant>();
  forTechBit(16, (tech, eco) => {
    const grant = resolveTechChargeGrant(eco, unit.id, unit.chargeType ?? 0);
    if (!grant) return;
    techChargeById.set(tech.id, grant);
    const granted = detectChargeMechanism(
      { chargeType: grant.chargeType, chargeEvent: grant.chargeEvent, chargeMultiProjectiles: false, chargeTarget: unit.chargeTarget, cls: unit.cls },
      opponents,
    );
    if (granted) out.push(formatTechChargeMechanism(granted, tech));
  });

  // 2. 多弹丸 / 额外弹矢
  const multiDetail = (note: string) =>
    ranged
      ? `当前仅按主箭单次攻击结算，未计入额外副弹丸伤害${note}；对高远程护甲目标的实际输出明显高于此处估算。`
      : `当前仅按常规近战主攻击结算，未计入额外远程弹矢伤害${note}；实战输出通常高于此处估算。`;
  const intrinsicMulti = (unit.totalProjectiles ?? 0) > 1 && modeledFullProjectiles(unit) <= 1;
  const civMulti = (civMask & 2) !== 0 && activeCivBonuses.some((entry) => hasPositiveExtraProjectiles(entry.eco, unit.id));
  if (intrinsicMulti || civMulti) {
    const multiSim2d: Sim2dSpecialMechId | undefined = unit.secondaryProjectile || isOrganGunScatter(unit) ? 'secondary-projectile' : undefined;
    out.push(
      mech(
        'multi-projectile',
        '多弹丸 / 副弹丸',
        multiDetail(intrinsicMulti && civMulti ? '（含固有与文明加成额外弹矢）' : civMulti ? '（含文明加成额外弹矢）' : ''),
        undefined,
        multiSim2d,
      ),
    );
  }
  forTechBit(2, (tech, eco) => {
    if (!hasPositiveExtraProjectiles(eco, unit.id) || isSingleShotChargeProjectileEco(eco, unit.id, techChargeById.get(tech.id) ?? null)) return;
    const techMultiSim2d: Sim2dSpecialMechId | undefined = unit.secondaryProjectile ? 'secondary-projectile' : undefined;
    out.push(mech('multi-projectile', '额外弹矢', multiDetail(`（已选科技「${tech.zh}」）`), tech, techMultiSim2d));
  });

  // 3. 践踏 / 溅射伤害
  const omitSplash =
    (omitModeledMeleeTrample && resolveMeleeTrample(unit, civ, age, selectedTechs) !== null) ||
    (omitModeledRangedSplash && resolveRangedSplash(unit, civ, age, selectedTechs) !== null);
  if (!omitSplash) {
    if (unit.blast > 0 || ((civMask & 1) !== 0 && activeCivBonuses.some((entry) => hasPositiveSplash(entry.eco, unit.id)))) {
      out.push(mech('splash', '固有溅射伤害', '当前按单体逐击结算，未计入范围践踏/溅射伤害；群战表现可能明显强于此处估算。'));
    }
    forTechBit(1, (tech, eco) => {
      if (hasPositiveSplash(eco, unit.id))
        out.push(mech('splash', '践踏 / 溅射伤害', `当前按单体逐击结算，未计入范围践踏/溅射伤害${techClause(tech)}；群战表现可能明显强于此处估算。`, tech));
    });
  }

  // 4–5. 形态 / 下马
  if (unit.form?.kind === 'dismount') {
    out.push(mech('dismount', '阵亡下马步兵阶段', '骑乘单位阵亡后的下马步兵二阶段未计入本场结算；实际总承伤与续战输出高于此处估算。', undefined, 'dismount'));
  } else if (unit.form?.kind === 'barrage' || unit.form?.kind === 'weapon') {
    out.push(mech('form-switch', '可切换形态', '仅按当前所选形态结算，未计入战斗中切换形态的效果。'));
  }
  const origin = unit.formOrigin?.kind ? FORM_ORIGIN_MAP[unit.formOrigin.kind] : undefined;
  if (origin) out.push(mech(origin[0], origin[1], origin[2]));

  // 6–8. combatAbility 位驱动未建模机制
  const effectiveCa = applyEffectiveCombatAbility(unit.combatAbility, unit.id, activeCivBonuses, selectedTechs, civMask, techMask);
  if ((effectiveCa & 4) !== 0)
    out.push(mech('armor-strip', '撕裂护甲', '当前未计入每次攻击对目标护甲的削减；目标护甲越打越薄，实际输出通常高于此处估算。', undefined, 'armor-strip'));
  if ((effectiveCa & 96) !== 0) {
    const auraSim2d: Sim2dSpecialMechId = (effectiveCa & 64) !== 0 ? 'formation-aura' : 'unit-aura';
    out.push(mech('aura', '光环 / 编队增益', '当前未计入附近友军之间的光环或编队增益；成群作战时实际表现通常强于此处估算。', undefined, auraSim2d));
  }
  if ((effectiveCa & 128) !== 0) {
    const [pill, detail] = (unit.onHitEffect && ON_HIT_MAP[unit.onHitEffect]) || [
      '命中特效',
      '当前未计入该单位命中时附带的特殊效果；实战表现可能偏离此处估算。',
    ];
    out.push(mech('on-hit', pill, detail));
  }
  for (const tech of selectedTechs) {
    if (hasProjectilePoison(tech.en, unit.id)) {
      out.push(mech('on-hit', '命中后持续伤害', `当前未计入命中后的中毒持续伤害${techClause(tech)}；实际输出通常高于此处估算。`, tech));
    }
  }

  // 9. 直线穿透
  if (!(omitModeledPassThrough && resolvePassThrough(unit, civ, selectedTechs) !== null)) {
    const ptPrefix = '当前只按主目标逐击结算，未计入投射物穿过主目标、命中同一直线上其他单位的伤害';
    const ptTail = '；对密集阵型的实际输出通常高于此处估算。';
    if (unit.projectilePassThrough === true) out.push(mech('pass-through', '直线穿透', `${ptPrefix}${ptTail}`));
    for (const tech of selectedTechs) {
      if (hasProjectilePassThrough(tech.en, unit.id)) out.push(mech('pass-through', '直线穿透', `${ptPrefix}${techClause(tech)}${ptTail}`, tech));
    }
  }

  // 10–11. 伤员增伤 & 低血变形态
  if (unit.damagedTargetBonus === true)
    out.push(mech('damaged-bonus', '对伤员递增伤害', '当前未计入对已受伤目标的递增伤害；越打越痛，实际输出通常高于此处估算。'));
  if (unit.lowHpTransform === true)
    out.push(mech('low-hp-transform', '受伤后变形态', '当前未计入受到一定伤害后的形态变化（移动和攻击变强、护甲变弱）；实战表现可能偏离此处估算。'));

  // 12. 生命回复
  const regenDetail = (src: string) => `当前未计入战斗中的生命回复${src}；持久战中实际生存能力通常高于此处估算。`;
  if (typeof unit.regenRate === 'number' && Number.isFinite(unit.regenRate) && unit.regenRate > EPS)
    out.push(mech('regen', '生命回复', regenDetail('（单位固有）'), undefined, 'regen'));
  if (
    (civMask & 4) !== 0 &&
    hasPositiveRegen(
      activeCivBonuses.flatMap((entry) => entry.eco),
      unit.id,
    )
  )
    out.push(mech('regen', '生命回复', regenDetail('（文明加成）'), undefined, 'regen'));
  forTechBit(4, (tech, eco) => {
    if (hasPositiveRegen(eco, unit.id)) out.push(mech('regen', '生命回复', regenDetail(techClause(tech)), tech, 'regen'));
  });

  // 13–14. 阵亡回血 & 近战反伤
  if (unit.deathHealAura === true)
    out.push(mech('death-heal', '同伴阵亡回血', '当前未计入附近格查战士被击败时的生命回复；成群作战、持续减员时实际生存能力通常高于此处估算。'));
  forTechBit(8, (tech, eco) => {
    if (hasPositiveDamageReflection(eco, unit.id))
      out.push(
        mech(
          'damage-reflection',
          '近战伤害反弹',
          `当前未计入受到近战攻击时的伤害反弹${techClause(tech)}；近战对拼时实际换血能力通常高于此处估算。`,
          tech,
          'melee-reflection',
        ),
      );
  });

  // 15. 投射物追踪与弹速提升
  for (const tech of selectedTechs) {
    const scope = getProjectileGuidanceScope(tech.en);
    if (!scope || !tech.civs.includes(civ) || !scope.units.includes(unit.id)) continue;
    const label = projectileGuidanceLabel(scope);
    const detail = projectileGuidanceDuelDetail(scope, tech.zh);
    if (label && detail) out.push(mech('projectile-guidance', label, detail, tech));
  }

  // 16. 脚本驱动未建模机制
  for (const s of detectScriptedUnmodeled({ unit, civ, selectedTechs, allies, opponents })) {
    const sim2dMechId = mapScriptedSim2dMechId(s);
    out.push({
      kind: s.kind,
      pill: s.pill,
      detail: s.detail,
      ...(s.techId !== undefined ? { techId: s.techId } : {}),
      ...(s.techEn !== undefined ? { techEn: s.techEn } : {}),
      ...(sim2dMechId ? { sim2dMechId } : {}),
    });
  }
  return out;
}

export interface DuelSpecialPartition {
  readonly modeled: DuelUnmodeledEntry[];
  readonly unmodeled: DuelUnmodeledEntry[];
  readonly hasRecoverable: boolean;
}

/**
 * issue 2017：按当前真实引擎模式与实际启用的 2D 机制集合，将检测结果无损分流为「本场已计入特色机制」与「剩余未建模提示」。
 * 非 sim2d 引擎时 modeled 恒为空且全部恢复至 unmodeled（带 hasRecoverable 标记），绝不改动 detectUnitUnmodeled 跨页默认行为。
 */
export function partitionDuelSpecialMechanisms(
  entries: readonly DuelUnmodeledEntry[],
  opts: { engineMode: 'sim2d' | 'analytic' | 'static'; activeSim2dMechs?: ReadonlySet<Sim2dSpecialMechId> },
): DuelSpecialPartition {
  const modeled: DuelUnmodeledEntry[] = [];
  const unmodeled: DuelUnmodeledEntry[] = [];
  let hasRecoverable = false;

  for (const entry of entries) {
    if (opts.engineMode === 'sim2d' && opts.activeSim2dMechs?.size) {
      const mList: UnmodeledMechanism[] = [];
      const uList: UnmodeledMechanism[] = [];
      for (const item of entry.mechanisms) {
        if (item.sim2dMechId && opts.activeSim2dMechs.has(item.sim2dMechId)) mList.push(item);
        else uList.push(item);
      }
      if (mList.length) modeled.push({ ...entry, mechanisms: mList });
      if (uList.length) unmodeled.push({ ...entry, mechanisms: uList });
    } else {
      if (entry.mechanisms.some((m) => m.sim2dMechId !== undefined)) hasRecoverable = true;
      unmodeled.push(entry);
    }
  }

  return { modeled, unmodeled, hasRecoverable };
}

export function collectDuelUnmodeled(
  entries: readonly DuelUnmodeledInput[],
  options: { omitModeledMeleeTrample?: boolean; omitModeledRangedSplash?: boolean; omitModeledPassThrough?: boolean } = {},
): DuelUnmodeledEntry[] {
  const seen = new Set<string>();
  const out: DuelUnmodeledEntry[] = [];
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i]!;
    const key = `${entry.side}:${entry.unit.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const allies = entries.filter((e, idx) => idx !== i && e.side === entry.side && e.unit.id !== entry.unit.id).map((e) => e.unit);
    const opponents = entries.filter((e) => e.side !== entry.side).map((e) => e.unit);
    const mechanisms = detectUnitUnmodeled({ ...entry, allies, opponents, ...options });
    if (mechanisms.length) {
      out.push({
        side: entry.side,
        badge: entry.badge,
        unit: entry.unit,
        civ: entry.civ,
        mechanisms,
        ...(entry.rowIndex !== undefined ? { rowIndex: entry.rowIndex } : {}),
        ...(entry.count !== undefined ? { count: entry.count } : {}),
      });
    }
  }
  return out;
}
