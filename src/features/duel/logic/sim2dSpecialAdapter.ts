/**
 * issue 2017：#/duel 单兵与混编共用的 2D 特色战斗机制配置适配器（纯函数，零 React/UI）。
 * 严守：副弹丸增量仅聚合 a === 107（禁叠加 a === 102）；下马步兵经 projectSubformUnit + simTechs + selectTrainingIds 精确派生且 cost = {}。
 */
import { DAT, extractRegenPerMinEffects, type DatEco } from '../../../domain/datEffects';
import { fighterFrom } from '../../../domain/duel';
import { selectTrainingIds } from '../../../domain/duelTrainingCost';
import { resolveDamageReflectionRatio, resolveTechChargeGrant } from '../../../domain/duelUnmodeledEco';
import { isOrganGunScatter } from '../../../domain/duelUnmodeledMeta';
import { detectScriptedUnmodeled, hasScriptedUnmodeledTechForUnit, SCRIPTED_UNMODELED_DATA, scriptedTechMechanism } from '../../../domain/scriptedUnmodeled';
import {
  SIM2D_SPECIAL_MECH_ORDER,
  type Sim2dBuildingsBySide,
  type Sim2dBuildingSlotInput,
  type Sim2dGarrisonGroupInput,
  type Sim2dRowChargeConfig,
  type Sim2dRowFormationAuraConfig,
  type Sim2dRowInput,
  type Sim2dRowMeleeReflectionConfig,
  type Sim2dRowMeleeShieldConfig,
  type Sim2dRowSpecialConfig,
  type Sim2dRowUnitAuraConfig,
  type Sim2dSpecialMechId,
  type Sim2dUnitAuraKind,
} from '../../../domain/sim2d/types';
import { simTechs, simulate, type SimContext } from '../../../domain/simulator';
import type { Tech, Unit } from '../../../domain/types';
import { projectSubformUnit } from '../../../domain/unitForm';
import { selectedTechsOf, type Resolved } from './duelSide';
import { buildSim2dRowInput } from './sim2dAdapter';
import { deriveStatusAndChargeConfigs, hasActiveRangedCharge } from './sim2dSpecialStatusAdapter';

const EPS = 1e-9;
const HUSSITE_SCRIPTED_ENTRY = SCRIPTED_UNMODELED_DATA.units.find((e) => e.id === 'bohemians-hussite-wagon-rear-mitigation');
const HUSSITE_CIVS = new Set<string>(HUSSITE_SCRIPTED_ENTRY?.civs ?? ['Bohemians']);
const HUSSITE_UIDS = new Set<number>(HUSSITE_SCRIPTED_ENTRY?.units ?? [1704, 1706]);

function applyOp(val: number, op: string | undefined, v: number): number {
  if (op === 'set') return v;
  if (op === 'mul') return val * v;
  return val + v;
}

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

/** 实算副弹丸每轮额外枚数（单一真源，供 sim2d 配置与 L1 账本文案共用）。 */
export function computeSecondaryProjectileExtraCount(
  civ: string,
  age: number,
  unit: Unit,
  selectedTechs: readonly Tech[],
): number {
  const selectedEn = new Set(selectedTechs.map((t) => t.en));
  const activeBonuses = activeCivBonusEntries(civ, age, selectedEn);
  let extraProj = 0;
  for (const bonus of activeBonuses) extraProj += extraProjFromEcoA107(bonus.eco, unit.id);
  for (const tech of selectedTechs) extraProj += extraProjFromEcoA107(DAT.techs[tech.en]?.eco, unit.id);
  return Math.max(0, (unit.totalProjectiles ?? 1) - 1) + extraProj;
}

function deriveChargeConfig(u: Unit, selectedTechs: readonly Tech[]): Sim2dRowChargeConfig | undefined {
  const ct = u.chargeType ?? 0;
  if ((ct === 1 || ct === 3) && u.chargeEvent === 1 && (u.maxCharge ?? 0) > 0 && (u.rechargeRate ?? 0) > 0) {
    return {
      type: ct,
      maxCharge: u.maxCharge!,
      rechargeRate: u.rechargeRate!,
      ...(u.chargeTarget !== undefined ? { targetMask: u.chargeTarget } : {}),
      ...(ct === 3 && u.blast > 0 && (u.blastDamage ?? 0) > 0 ? { blastRadius: u.blast, blastDamage: u.blastDamage } : {}),
    };
  }
  // 科技赋予近战蓄力（如罗马 884 野战军：a:62=1, a:61=1, a:59+5, a:60+0.25）；严禁涵盖 chargeType 6/7
  for (const tech of selectedTechs) {
    const eco = DAT.techs[tech.en]?.eco;
    const grant = resolveTechChargeGrant(eco, u.id, ct);
    if (!grant || (grant.chargeType !== 1 && grant.chargeType !== 3) || grant.chargeEvent !== 1) continue;
    let maxCharge = 0;
    let rechargeRate = 0;
    for (const item of eco ?? []) {
      if (!item.t?.includes(u.id) || typeof item.v !== 'number' || !Number.isFinite(item.v)) continue;
      if (item.a === 59) maxCharge = applyOp(maxCharge, item.op, item.v);
      else if (item.a === 60) rechargeRate = applyOp(rechargeRate, item.op, item.v);
    }
    if (maxCharge > 0 && rechargeRate > 0) {
      return {
        type: grant.chargeType,
        maxCharge,
        rechargeRate,
        ...(u.chargeTarget !== undefined ? { targetMask: u.chargeTarget } : {}),
      };
    }
  }
  return undefined;
}

function deriveDismountConfig(ctx: SimContext, resolved: Resolved): Sim2dRowSpecialConfig['dismount'] | undefined {
  const u = resolved.u;
  if (u.form?.kind !== 'dismount') return undefined;
  const dismountUnit = projectSubformUnit(u, u.form);
  const avail = simTechs(ctx, dismountUnit, resolved.civ);
  let dSel: Set<number>;
  if (resolved.spec.techs === 'f' || resolved.spec.techs === 'c') {
    dSel = selectTrainingIds(
      resolved.spec.techs,
      avail,
      resolved.age,
      [],
      resolved.civ,
      dismountUnit.id,
      dismountUnit.chargeType ?? 0,
      dismountUnit.combatAbility ?? 0,
      dismountUnit.cls,
    );
  } else {
    const availIds = new Set(avail.map((x) => x.t.id));
    dSel = new Set(resolved.spec.techs.filter((id) => availIds.has(id)));
  }
  const dStats = simulate(ctx, dismountUnit, resolved.civ, resolved.age, dSel, new Set());
  const dFighter = { ...fighterFrom(dismountUnit, dStats), cost: {} };
  return {
    uid: dismountUnit.id,
    fighter: dFighter,
    pic: u.pic,
    ...(dismountUnit.datClass !== undefined ? { datClass: dismountUnit.datClass } : {}),
    collisionRadius: dismountUnit.collisionRadiusX ?? 0.2,
    outlineRadius: dismountUnit.outlineRadiusX ?? 0.2,
  };
}

function deriveUnitAuraConfig(u: Unit): Sim2dRowUnitAuraConfig | undefined {
  const tasks = u.auraTasks?.filter((t) => t.mode === 'aura');
  if (!tasks?.length) return undefined;
  let range = 0;
  let speedMult: number | undefined;
  let reloadReduce: number | undefined;
  let regenPerSec: number | undefined;
  const targetUnitsSet = new Set<number>();
  const targetClassesSet = new Set<number>();

  for (const t of tasks) {
    if (t.range > range) range = t.range;
    if (t.targetUnits) for (const id of t.targetUnits) targetUnitsSet.add(id);
    if (t.targetClasses) for (const c of t.targetClasses) targetClassesSet.add(c);
    if (t.attr === 5 && t.v1 > 1) speedMult = Math.max(speedMult ?? 0, t.v1);
    else if (t.attr === 10 && t.v1 > 0 && t.v1 < 1) reloadReduce = Math.max(reloadReduce ?? 0, t.v1);
    else if (t.attr === 109 && t.v1 > 0) regenPerSec = Math.max(regenPerSec ?? 0, t.v1 / 60);
  }
  if (!(range > 0) || (!speedMult && !reloadReduce && !regenPerSec)) return undefined;

  let kind: Sim2dUnitAuraKind;
  if (speedMult && reloadReduce) kind = range >= 12 ? 'elite-centurion' : 'centurion';
  else if (reloadReduce) kind = 'caocao';
  else if (regenPerSec) kind = 'liubei';
  else kind = 'sunjian';

  const targetUnits = targetUnitsSet.size ? [...targetUnitsSet].sort((a, b) => a - b) : undefined;
  const targetClasses = targetClassesSet.size ? [...targetClassesSet].sort((a, b) => a - b) : undefined;
  return {
    kind,
    range,
    ...(targetUnits ? { targetUnits } : {}),
    ...(targetClasses ? { targetClasses } : {}),
    ...(speedMult ? { speedMult } : {}),
    ...(reloadReduce ? { reloadReduce } : {}),
    ...(regenPerSec ? { regenPerSec } : {}),
  };
}

function deriveFormationAuraConfig(u: Unit, scripted: readonly { techId?: number; techEn?: string }[]): Sim2dRowFormationAuraConfig | undefined {
  const formTask = u.auraTasks?.find((t) => t.mode === 'formation' && t.attr === 9 && t.v1 > 0 && t.v2 > 0 && t.range > 0);
  if (formTask) {
    return {
      kind: 'monaspa',
      range: formTask.range,
      maxBonus: formTask.v1,
      capCount: formTask.v2,
      sourceUnits: formTask.targetUnits?.length ? [...formTask.targetUnits] : [38, 283, 569, 1803, 1805, 1813],
    };
  }
  for (const s of scripted) {
    if (s.techId === 1070) {
      const entry = s.techEn ? scriptedTechMechanism(s.techEn) : undefined;
      return {
        kind: 'coiled-serpent',
        range: 15,
        maxPct: 0.15,
        capCount: 30,
        sourceUnits: entry?.units?.length ? [...entry.units] : [93, 358, 359, 1959, 1961],
      };
    }
    if (s.techId === 1464) {
      return {
        kind: 'shield-wall',
        range: 7,
        maxArmor: 3,
        capCount: 44,
        sourceClasses: [6],
      };
    }
  }
  return undefined;
}

function deriveRowSpecial(
  ctx: SimContext,
  resolved: Resolved,
  allies: readonly Unit[],
  opponents: readonly Unit[],
  hussiteCoverEligible?: boolean,
): { special?: Sim2dRowSpecialConfig; mechIds: Sim2dSpecialMechId[] } {
  const u = resolved.u;
  const selectedTechs = selectedTechsOf(resolved);
  const selectedEn = new Set(selectedTechs.map((t) => t.en));
  const activeBonuses = activeCivBonusEntries(resolved.civ, resolved.age, selectedEn);

  const mechIds: Sim2dSpecialMechId[] = [];
  let regen: Sim2dRowSpecialConfig['regen'];
  let armorStrip: true | undefined;
  let killScaling: Sim2dRowSpecialConfig['killScaling'];
  let secondaryProjectile: Sim2dRowSpecialConfig['secondaryProjectile'];
  let dodgeShield: Sim2dRowSpecialConfig['dodgeShield'];
  let meleeShield: Sim2dRowMeleeShieldConfig | undefined;
  let meleeReflection: Sim2dRowMeleeReflectionConfig | undefined;
  let hussiteCover: true | undefined;

  // 〇 外放英雄/百夫长光环（100% 数据驱动，1v1/独行态亦启用以保绿卡分流）
  const unitAura = deriveUnitAuraConfig(u);
  if (unitAura) mechIds.push('unit-aura');

  // ① 蓄力 / 冲锋攻击
  const charge = deriveChargeConfig(u, selectedTechs);
  if (charge) mechIds.push('charge-attack');

  // ② 阵亡下马二阶段
  const dismount = deriveDismountConfig(ctx, resolved);
  if (dismount) mechIds.push('dismount');

  // ③ 战斗生命回复（固有 + 文明/科技 a:109 + 脚本科技 1007 斡鲁朵骑兵）
  let regenPerMin = typeof u.regenRate === 'number' && Number.isFinite(u.regenRate) && u.regenRate > EPS ? u.regenRate : 0;
  for (const bonus of activeBonuses) {
    for (const ef of extractRegenPerMinEffects(bonus.eco, u.id)) {
      if (ef.s === 'regenPerMin') regenPerMin = applyOp(regenPerMin, ef.op, ef.v);
    }
  }
  for (const tech of selectedTechs) {
    for (const ef of extractRegenPerMinEffects(DAT.techs[tech.en]?.eco, u.id)) {
      if (ef.s === 'regenPerMin') regenPerMin = applyOp(regenPerMin, ef.op, ef.v);
    }
  }
  const flatRatePerSec = regenPerMin > EPS ? regenPerMin / 60 : 0;
  const hasOrdo = selectedTechs.some((t) => t.id === 1007 && hasScriptedUnmodeledTechForUnit(t.en, u.id, u.cls));
  const combatPctPerSec = hasOrdo ? 0.025 : undefined;
  if (flatRatePerSec > EPS || combatPctPerSec) {
    regen = { flatRatePerSec, ...(combatPctPerSec ? { combatPctPerSec } : {}) };
    mechIds.push('regen');
  }

  // ④ 撕裂护甲（combatAbility & 4）
  if ((resolved.S.ca & 4) !== 0) {
    armorStrip = true;
    mechIds.push('armor-strip');
  }

  // ⑤ 击杀属性成长、⑦B 胡斯派后排减伤 & 编队光环（莫纳斯帕/盘蛇阵/盾墙）
  const scripted = detectScriptedUnmodeled({ unit: u, civ: resolved.civ, selectedTechs, allies, opponents });
  const formationAura = deriveFormationAuraConfig(u, scripted);
  if (formationAura) mechIds.push('formation-aura');
  for (const s of scripted) {
    if (s.scriptedId === 'aztecs-jaguar-warrior-kill-scaling') {
      killScaling = { attackPerKill: 1, hpPerKill: 0, maxStacks: 4 };
      mechIds.push('kill-scaling');
    } else if (s.scriptedId === 'wei-tiger-cavalry-kill-scaling') {
      killScaling = { attackPerKill: 1, hpPerKill: 10, maxStacks: 4 };
      mechIds.push('kill-scaling');
    } else if (s.scriptedId === 'bohemians-hussite-wagon-rear-mitigation') {
      hussiteCover = true;
      mechIds.push('hussite-cover');
    }
  }
  if (!hussiteCover && hussiteCoverEligible && HUSSITE_CIVS.has(resolved.civ) && HUSSITE_UIDS.has(u.id)) {
    hussiteCover = true;
    mechIds.push('hussite-cover');
  }

  // ⑥ 独立副弹丸与风琴炮散射（含 issue 2628 高棉 623 穿透副弹、1120/1122 化学 +1、蜀 1069 弓手独立精度）
  if (u.secondaryProjectile) {
    const count = computeSecondaryProjectileExtraCount(resolved.civ, resolved.age, u, selectedTechs);
    if (count > 0) {
      const attacks: Record<string, number> = {};
      for (const [clsName, amt] of u.secondaryProjectile.atks) attacks[clsName] = amt;
      if ((u.id === 1120 || u.id === 1122) && selectedTechs.some((t) => t.id === 47)) {
        attacks['穿刺'] = (attacks['穿刺'] ?? 0) + 1;
      }
      secondaryProjectile = {
        mode: 'secondary-entity',
        count,
        speed: u.secondaryProjectile.speed,
        attacks,
        ...(u.secondaryProjectile.passThrough ? { passThrough: true, passThroughRatio: 0.5 } : {}),
        ...(u.secondaryProjectile.acc !== undefined ? { accuracy: u.secondaryProjectile.acc / 100 } : {}),
        ...(u.secondaryProjectile.disp !== undefined ? { dispersion: u.secondaryProjectile.disp } : {}),
      };
      mechIds.push('secondary-projectile');
    }
  } else if (isOrganGunScatter(u)) {
    const count = Math.max(0, (u.totalProjectiles ?? 1) - 1);
    if (count > 0) {
      secondaryProjectile = {
        mode: 'scatter-self',
        count,
        dispersion: u.accuracyDispersion ?? 0.6,
      };
      mechIds.push('secondary-projectile');
    }
  }

  // ⑥B issue 2628：古拉姆 / 精锐（bal === 130）前向窄廊直线穿透
  const meleePassThrough =
    u.rng <= 1 && u.blast > 0 && u.blastAttackLevel === 130 && (u.blastDamage ?? 0) > 0
      ? { length: u.blast, ratio: u.blastDamage!, halfWidth: 0.25 }
      : undefined;
  if (meleePassThrough) mechIds.push('melee-pass-through');

  // ⑦A 施里瓦姆沙充能躲箭盾（chargeType === 4）
  if (u.chargeType === 4 && (u.maxCharge ?? 0) > 0 && (u.rechargeRate ?? 0) > 0) {
    dodgeShield = { maxCharges: u.maxCharge!, rechargeRate: u.rechargeRate! };
    mechIds.push('dodge-shield');
  }

  // ⑧ 女真铁浮屠充能近战格挡盾（chargeType === 5）
  if (u.chargeType === 5 && (u.maxCharge ?? 0) > 0 && (u.rechargeRate ?? 0) > 0) {
    meleeShield = { maxCharges: u.maxCharge!, rechargeRate: u.rechargeRate! };
    mechIds.push('melee-shield');
  }

  // ⑨ 契丹札甲近战反伤（100% 由 effects.json a=118 驱动）
  let reflectRatio = 0;
  for (const tech of selectedTechs) {
    const r = resolveDamageReflectionRatio(DAT.techs[tech.en]?.eco, u.id);
    if (r > 0) reflectRatio += r;
  }
  if (reflectRatio > EPS) {
    meleeReflection = { ratio: reflectRatio };
    mechIds.push('melee-reflection');
  }

  // ⑩ issue 2046：命中状态特效、伤员/低血/阵亡、陆战充能远程与火绳枪弹速闭环
  const statusAndCharge = deriveStatusAndChargeConfigs(resolved, selectedTechs);
  for (const id of statusAndCharge.mechIds) mechIds.push(id);

  if (!mechIds.length) return { mechIds };
  return {
    special: {
      ...(unitAura ? { unitAura } : {}),
      ...(formationAura ? { formationAura } : {}),
      ...(charge ? { charge } : {}),
      ...(dismount ? { dismount } : {}),
      ...(regen ? { regen } : {}),
      ...(armorStrip ? { armorStrip } : {}),
      ...(killScaling ? { killScaling } : {}),
      ...(secondaryProjectile ? { secondaryProjectile } : {}),
      ...(dodgeShield ? { dodgeShield } : {}),
      ...(meleeShield ? { meleeShield } : {}),
      ...(meleeReflection ? { meleeReflection } : {}),
      ...(hussiteCover ? { hussiteCover } : {}),
      ...(statusAndCharge.onHitDot ? { onHitDot: statusAndCharge.onHitDot } : {}),
      ...(statusAndCharge.onHitSlow ? { onHitSlow: statusAndCharge.onHitSlow } : {}),
      ...(statusAndCharge.onHitAttackSpeed ? { onHitAttackSpeed: statusAndCharge.onHitAttackSpeed } : {}),
      ...(statusAndCharge.damagedBonus ? { damagedBonus: statusAndCharge.damagedBonus } : {}),
      ...(statusAndCharge.lowHpTransform ? { lowHpTransform: statusAndCharge.lowHpTransform } : {}),
      ...(statusAndCharge.deathHeal ? { deathHeal: statusAndCharge.deathHeal } : {}),
      ...(statusAndCharge.rangedCharge ? { rangedCharge: statusAndCharge.rangedCharge } : {}),
      ...(statusAndCharge.projectileGuidance ? { projectileGuidance: statusAndCharge.projectileGuidance } : {}),
      ...(meleePassThrough ? { meleePassThrough } : {}),
    },
    mechIds,
  };
}

export interface Sim2dSpecialRowSource {
  readonly resolved: Resolved;
  readonly count: number;
  /** issue 2628：冲车行驻军（已解析乘员 Resolved 与每车人数）；弹出后完整继承 21 项特色机制。 */
  readonly ramGarrison?: { readonly resolved: Resolved; readonly countPerRam: number };
}

export interface Sim2dSpecialBuildingSlotContext {
  readonly slot: Sim2dBuildingSlotInput;
  /** 仅含可战斗驻军（已过滤 deposit / 圣物），与 slot.garrison 一一配对 */
  readonly garrison?: readonly (Resolved | undefined)[];
}

export interface Sim2dSpecialBuildingContext {
  readonly a?: readonly Sim2dSpecialBuildingSlotContext[];
  readonly b?: readonly Sim2dSpecialBuildingSlotContext[];
}

export interface Sim2dSpecialBundle {
  readonly a: Sim2dRowInput[];
  readonly b: Sim2dRowInput[];
  readonly buildings?: Sim2dBuildingsBySide;
  readonly enabledHookIds: Sim2dSpecialMechId[];
  readonly activeMechs: ReadonlySet<Sim2dSpecialMechId>;
}

function sideHasNonHussiteAlly(
  fieldItems: readonly Sim2dSpecialRowSource[],
  bldgCtx: readonly Sim2dSpecialBuildingSlotContext[] | undefined,
): boolean {
  if (fieldItems.some((it) => it.count > 0 && !HUSSITE_UIDS.has(it.resolved.u.id))) return true;
  if (!bldgCtx?.length) return false;
  for (const bc of bldgCtx) {
    for (const g of bc.slot.garrison ?? []) {
      if (g.count > 0 && !HUSSITE_UIDS.has(g.uid)) return true;
    }
  }
  return false;
}

function sideHasProjectileThreat(
  fieldItems: readonly Sim2dSpecialRowSource[],
  bldgCtx: readonly Sim2dSpecialBuildingSlotContext[] | undefined,
): boolean {
  for (const it of fieldItems) {
    if (it.count <= 0) continue;
    if (it.resolved.F.ranged || hasActiveRangedCharge(it.resolved, selectedTechsOf(it.resolved))) return true;
  }
  if (!bldgCtx?.length) return false;
  for (const bc of bldgCtx) {
    if (bc.slot.primaryShots + (bc.slot.secondary?.count ?? 0) > 0) return true;
    const garGroups = bc.slot.garrison ?? [];
    for (let gi = 0; gi < garGroups.length; gi++) {
      const g = garGroups[gi]!;
      if (g.count <= 0) continue;
      if (g.fighter.ranged) return true;
      const gRes = bc.garrison?.[gi];
      if (gRes && hasActiveRangedCharge(gRes, selectedTechsOf(gRes))) return true;
    }
  }
  return false;
}

function collectSideUnits(
  fieldItems: readonly Sim2dSpecialRowSource[],
  bldgCtx: readonly Sim2dSpecialBuildingSlotContext[] | undefined,
): Unit[] {
  const out = fieldItems.map((x) => x.resolved.u);
  if (!bldgCtx?.length) return out;
  for (const bc of bldgCtx) {
    for (const gRes of bc.garrison ?? []) {
      if (gRes) out.push(gRes.u);
    }
  }
  return out;
}

/** 统一构造含全部 20 项特色机制配置（含建筑驻军）与拓扑序 enabledHookIds 的 2D 输入包。 */
export function buildSim2dSpecialBundle(
  ctx: SimContext,
  aItems: readonly Sim2dSpecialRowSource[],
  bItems: readonly Sim2dSpecialRowSource[],
  buildingCtx?: Sim2dSpecialBuildingContext,
): Sim2dSpecialBundle {
  const activeSet = new Set<Sim2dSpecialMechId>();
  const aUnits = collectSideUnits(aItems, buildingCtx?.a);
  const bUnits = collectSideUnits(bItems, buildingCtx?.b);
  const hussiteEligibleA = sideHasNonHussiteAlly(aItems, buildingCtx?.a) && sideHasProjectileThreat(bItems, buildingCtx?.b);
  const hussiteEligibleB = sideHasNonHussiteAlly(bItems, buildingCtx?.b) && sideHasProjectileThreat(aItems, buildingCtx?.a);

  const buildSide = (
    items: readonly Sim2dSpecialRowSource[],
    ownUnits: readonly Unit[],
    oppUnits: readonly Unit[],
    hussiteEligible: boolean,
  ): Sim2dRowInput[] =>
    items.map((item) => {
      const base = buildSim2dRowInput(item.resolved, item.count);
      const allies = ownUnits.filter((u) => u.id !== item.resolved.u.id);
      const { special, mechIds } = deriveRowSpecial(ctx, item.resolved, allies, oppUnits, hussiteEligible);
      for (const id of mechIds) activeSet.add(id);
      let ramGarrison: Sim2dRowInput['ramGarrison'];
      if (item.ramGarrison && item.ramGarrison.countPerRam > 0 && item.ramGarrison.resolved.u.datClass !== undefined) {
        const rgBase = buildSim2dRowInput(item.ramGarrison.resolved, item.count * item.ramGarrison.countPerRam);
        const rgAllies = ownUnits.filter((u) => u.id !== item.ramGarrison!.resolved.u.id);
        const rgSpec = deriveRowSpecial(ctx, item.ramGarrison.resolved, rgAllies, oppUnits, hussiteEligible);
        for (const id of rgSpec.mechIds) activeSet.add(id);
        ramGarrison = {
          uid: item.ramGarrison.resolved.u.id,
          countPerRam: item.ramGarrison.countPerRam,
          fighter: rgBase.fighter,
          ...(rgBase.pic !== undefined ? { pic: rgBase.pic } : {}),
          datClass: item.ramGarrison.resolved.u.datClass,
          ...(rgSpec.special ? { special: rgSpec.special } : {}),
        };
      }
      return { ...base, ...(special ? { special } : {}), ...(ramGarrison ? { ramGarrison } : {}) };
    });

  const buildSideBuildings = (
    bldgCtx: readonly Sim2dSpecialBuildingSlotContext[] | undefined,
    ownUnits: readonly Unit[],
    oppUnits: readonly Unit[],
    hussiteEligible: boolean,
  ): Sim2dBuildingSlotInput[] | undefined => {
    if (!bldgCtx?.length) return undefined;
    return bldgCtx.map((bc) => {
      const garGroups = bc.slot.garrison;
      if (!garGroups?.length || !bc.garrison?.length) return bc.slot;
      const nextGar: Sim2dGarrisonGroupInput[] = garGroups.map((g, gi) => {
        const gRes = bc.garrison?.[gi];
        if (!gRes) return g;
        const allies = ownUnits.filter((u) => u.id !== gRes.u.id);
        const { special, mechIds } = deriveRowSpecial(ctx, gRes, allies, oppUnits, hussiteEligible);
        for (const id of mechIds) activeSet.add(id);
        return special ? { ...g, special } : g;
      });
      return { ...bc.slot, garrison: nextGar };
    });
  };

  const a = buildSide(aItems, aUnits, bUnits, hussiteEligibleA);
  const b = buildSide(bItems, bUnits, aUnits, hussiteEligibleB);
  const aBlds = buildSideBuildings(buildingCtx?.a, aUnits, bUnits, hussiteEligibleA);
  const bBlds = buildSideBuildings(buildingCtx?.b, bUnits, aUnits, hussiteEligibleB);
  const buildings: Sim2dBuildingsBySide | undefined =
    aBlds?.length || bBlds?.length
      ? { ...(aBlds?.length ? { a: aBlds } : {}), ...(bBlds?.length ? { b: bBlds } : {}) }
      : undefined;
  const enabledHookIds = SIM2D_SPECIAL_MECH_ORDER.filter((id) => activeSet.has(id));
  return { a, b, ...(buildings ? { buildings } : {}), enabledHookIds, activeMechs: activeSet };
}
