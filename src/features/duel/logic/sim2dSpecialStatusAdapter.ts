/**
 * issue 2046：命中状态特效、伤员/低血/阵亡、陆战充能远程与火绳枪弹速的纯数据行配置推导。
 * 从 sim2dSpecialAdapter.ts 抽离，严守 ESLint 行数红线与 100% structuredClone 零函数契约。
 */
import { BALLISTICS_TECH_ID, ballisticsScope } from '../../../domain/ballistics';
import { DAT } from '../../../domain/datEffects';
import { getProjectileGuidanceScope, hasProjectilePoison } from '../../../domain/duelUnmodeledEco';
import { isOrganGunScatter } from '../../../domain/duelUnmodeledMeta';
import { hasScriptedUnmodeledTechForUnit } from '../../../domain/scriptedUnmodeled';
import type {
  Sim2dRangedChargeVariant,
  Sim2dRowDamagedBonusConfig,
  Sim2dRowDeathHealConfig,
  Sim2dRowLowHpTransformConfig,
  Sim2dRowOnHitAttackSpeedConfig,
  Sim2dRowOnHitDotConfig,
  Sim2dRowOnHitSlowConfig,
  Sim2dRowProjectileGuidanceConfig,
  Sim2dRowRangedChargeConfig,
  Sim2dSpecialMechId,
} from '../../../domain/sim2d/types';
import type { Tech } from '../../../domain/types';
import type { Resolved } from './duelSide';

const EPS = 1e-9;

function sumEcoAttrAdd(selectedTechs: readonly Tech[], unitId: number, attr: number): number {
  let sum = 0;
  for (const t of selectedTechs) {
    for (const item of DAT.techs[t.en]?.eco ?? []) {
      if (item.a === attr && item.op === 'add' && item.t?.includes(unitId) && typeof item.v === 'number' && Number.isFinite(item.v)) {
        sum += item.v;
      }
    }
  }
  return sum;
}

function readTechGrantChargeParams(techEn: string, unitId: number): { maxCharge: number; rechargeRate: number; chargeEvent: number } {
  let maxCharge = 1;
  let rechargeRate = 1 / 30;
  let chargeEvent = 3;
  for (const item of DAT.techs[techEn]?.eco ?? []) {
    if (!item.t?.includes(unitId) || typeof item.v !== 'number' || !Number.isFinite(item.v)) continue;
    if (item.a === 59 && item.op === 'set') maxCharge = item.v;
    else if (item.a === 60 && item.op === 'set') rechargeRate = item.v;
    else if (item.a === 61 && item.op === 'set') chargeEvent = item.v;
  }
  return { maxCharge, rechargeRate, chargeEvent };
}

function deriveRangedChargeConfig(resolved: Resolved, selectedTechs: readonly Tech[]): Sim2dRowRangedChargeConfig | undefined {
  const u = resolved.u;
  const rcp = u.rangedChargeProjectile;
  if (!rcp) return undefined;

  let grantTech: Tech | undefined;
  if (rcp.grantedByTechId !== undefined) {
    grantTech = selectedTechs.find((t) => t.id === rcp.grantedByTechId);
    if (!grantTech) return undefined;
  }

  const mode: 'melee-opener' | 'ranged-burst' = !resolved.F.ranged ? 'melee-opener' : 'ranged-burst';
  let variant: Sim2dRangedChargeVariant;
  if (rcp.grantedByTechId === 1474) variant = 'gothikon';
  else if (rcp.secondary) variant = 'xianbei';
  else if (rcp.onHitSlow) variant = 'bolas';
  else if (mode === 'ranged-burst') variant = 'fire-archer';
  else if (rcp.count > 1) variant = 'fire-lancer';
  else variant = 'hearth-troop';

  let maxCharge: number;
  let rechargeRate: number;
  let range: number;
  let minRange: number;
  if (grantTech) {
    const g = readTechGrantChargeParams(grantTech.en, u.id);
    maxCharge = g.maxCharge;
    rechargeRate = g.rechargeRate;
    range = g.chargeEvent + sumEcoAttrAdd(selectedTechs, u.id, 61);
    minRange = 1;
  } else if (variant === 'fire-archer') {
    maxCharge = 0;
    rechargeRate = 0;
    range = resolved.S.rng;
    minRange = resolved.S.minr;
  } else if (mode === 'melee-opener') {
    maxCharge = u.maxCharge ?? 1;
    rechargeRate = u.rechargeRate ?? 1 / 30;
    range = (u.chargeEvent ?? 0) + sumEcoAttrAdd(selectedTechs, u.id, 61);
    minRange = 1;
  } else {
    maxCharge = u.maxCharge ?? 1;
    rechargeRate = u.rechargeRate ?? 1 / 30;
    range = resolved.S.rng;
    minRange = resolved.S.minr;
  }

  const targetMask = u.chargeTarget ?? (variant === 'bolas' ? 63 : variant === 'fire-archer' ? 191 : 127);
  const hasGuidance = Boolean(((rcp.smartMode ?? 0) & 1) !== 0 || (resolved.sel.has(BALLISTICS_TECH_ID) && ballisticsScope(u.id) !== null));

  // PRD 拍板 #1：撒克逊投枪 2702/2707 含疑为克隆火矛残留的 ca=1，保守按常规穿刺甲落地；火矛 1925（无铁匠铺 techMods）启用无视生物护甲
  const ignoreOrganicArmor = Boolean(rcp.rawIgnoreArmor && !rcp.techMods?.length);

  let attacks: Record<string, number> | undefined;
  let secondary: Sim2dRowRangedChargeConfig['secondary'];
  if (!rcp.inheritsUnitAttack) {
    attacks = {};
    for (const [clsName, amt] of rcp.attacks) attacks[clsName] = amt;
    if (rcp.secondary) {
      const secAtks: Record<string, number> = {};
      for (const [clsName, amt] of rcp.secondary.attacks) secAtks[clsName] = amt;
      secondary = {
        count: rcp.secondary.count,
        speed: rcp.secondary.speed,
        dispersion: rcp.secondary.dispersion,
        attacks: secAtks,
      };
    }
    const selIds = new Set(selectedTechs.map((t) => t.id));
    for (const mod of rcp.techMods ?? []) {
      if (!selIds.has(mod.techId)) continue;
      for (const [clsName, delta] of mod.attacks) {
        attacks[clsName] = (attacks[clsName] ?? 0) + delta;
        if (mod.applyToSecondary && secondary) {
          (secondary.attacks as Record<string, number>)[clsName] = (secondary.attacks[clsName] ?? 0) + delta;
        }
      }
    }
  }

  const passThroughRatio = variant === 'bolas' && resolved.passThrough ? resolved.passThrough.ratio : undefined;

  return {
    mode,
    variant,
    maxCharge,
    rechargeRate,
    range,
    minRange,
    targetMask,
    count: rcp.count,
    speed: rcp.speed,
    dispersion: rcp.dispersion,
    hasGuidance,
    ...(attacks ? { attacks } : {}),
    ...(rcp.inheritsUnitAttack ? { inheritsUnitAttack: true } : {}),
    ...(ignoreOrganicArmor ? { ignoreOrganicArmor: true } : {}),
    ...(passThroughRatio !== undefined ? { passThroughRatio } : {}),
    ...(rcp.onHitSlow ? { onHitSlow: rcp.onHitSlow } : {}),
    ...(secondary ? { secondary } : {}),
  };
}

/** issue 2580：供胡斯派战车双层门控与 deriveRangedChargeConfig 同源判断科技授予的先手充能远程威胁 */
export function hasActiveRangedCharge(resolved: Resolved, selectedTechs: readonly Tech[]): boolean {
  return deriveRangedChargeConfig(resolved, selectedTechs) !== undefined;
}

export interface DerivedStatusAndCharge {
  readonly onHitDot?: Sim2dRowOnHitDotConfig;
  readonly onHitSlow?: Sim2dRowOnHitSlowConfig;
  readonly onHitAttackSpeed?: Sim2dRowOnHitAttackSpeedConfig;
  readonly damagedBonus?: Sim2dRowDamagedBonusConfig;
  readonly lowHpTransform?: Sim2dRowLowHpTransformConfig;
  readonly deathHeal?: Sim2dRowDeathHealConfig;
  readonly rangedCharge?: Sim2dRowRangedChargeConfig;
  readonly projectileGuidance?: Sim2dRowProjectileGuidanceConfig;
  readonly mechIds: Sim2dSpecialMechId[];
}

export function deriveStatusAndChargeConfigs(resolved: Resolved, selectedTechs: readonly Tech[]): DerivedStatusAndCharge {
  const u = resolved.u;
  const mechIds: Sim2dSpecialMechId[] = [];
  let onHitDot: Sim2dRowOnHitDotConfig | undefined;
  let onHitSlow: Sim2dRowOnHitSlowConfig | undefined;
  let onHitAttackSpeed: Sim2dRowOnHitAttackSpeedConfig | undefined;
  let damagedBonus: Sim2dRowDamagedBonusConfig | undefined;
  let lowHpTransform: Sim2dRowLowHpTransformConfig | undefined;
  let deathHeal: Sim2dRowDeathHealConfig | undefined;
  let projectileGuidance: Sim2dRowProjectileGuidanceConfig | undefined;

  // ① 命中状态特效（流血 / 箭毒 / 减速 / 越战越快）
  if ((resolved.S.ca & 128) !== 0 && u.onHitParams) {
    if (u.onHitParams.kind === 'dot') {
      onHitDot = {
        kind: 'bleed',
        dps: u.onHitParams.dps,
        duration: u.onHitParams.duration,
        totalPerHit: Math.round(u.onHitParams.dps * u.onHitParams.duration),
      };
      mechIds.push('on-hit-dot');
    } else if (u.onHitParams.kind === 'slow') {
      onHitSlow = { speedMult: u.onHitParams.speedMult, duration: u.onHitParams.duration };
      mechIds.push('on-hit-slow');
    } else if (u.onHitParams.kind === 'attack-speed') {
      const step = Math.abs(u.onHitParams.rofDelta);
      const maxSelfStacks = step > EPS ? Math.max(1, Math.floor(resolved.S.rof / (2 * step))) : 5;
      onHitAttackSpeed = { rofDelta: u.onHitParams.rofDelta, duration: u.onHitParams.duration, maxSelfStacks };
      mechIds.push('on-hit-attack-speed');
    }
  }
  if (!onHitDot && selectedTechs.some((t) => hasProjectilePoison(t.en, u.id))) {
    const totalPerHit = u.id === 2579 || u.id === 2581 ? 2 : 5;
    onHitDot = { kind: 'poison', dps: totalPerHit / 15, duration: 15, totalPerHit };
    mechIds.push('on-hit-dot');
  }

  // ② 伤员 / 失血 / 低血 / 阵亡动态状态
  if (u.damagedTargetBonus && u.damagedTargetParams) {
    const maxBonus = Math.floor((1 - 1e-9) / u.damagedTargetParams.missingHpStep) * u.damagedTargetParams.attackStep;
    damagedBonus = {
      mode: 'target-missing',
      attackStep: u.damagedTargetParams.attackStep,
      missingHpStep: u.damagedTargetParams.missingHpStep,
      maxBonus,
    };
    mechIds.push('damaged-bonus');
  } else if (selectedTechs.some((t) => t.id === 1484 && hasScriptedUnmodeledTechForUnit(t.en, u.id, u.cls))) {
    damagedBonus = { mode: 'self-missing', attackStep: 1, missingHpStep: 0.1, maxBonus: 9 };
    mechIds.push('damaged-bonus');
  }

  if (u.lowHpTransform && u.lowHpTransformDetail) {
    const d = u.lowHpTransformDetail;
    lowHpTransform = {
      threshold: d.threshold,
      meleeAttackDelta: d.meleeAttackDelta,
      pierceArmorDelta: d.pierceArmorDelta,
      meleeArmorDelta: d.meleeArmorDelta,
      speedDelta: d.speedDelta,
      rofDelta: d.rofDelta,
    };
    mechIds.push('low-hp-transform');
  }

  if (u.deathHealAura && u.deathHealDetail) {
    const d = u.deathHealDetail;
    deathHeal = {
      range: d.range,
      duration: d.duration,
      healPerSec: d.healPerSec,
      nonStacking: d.nonStacking,
      targetUnits: d.targetUnits,
    };
    mechIds.push('death-heal');
  }

  // ③ 陆战充能远程爆发
  const rangedCharge = deriveRangedChargeConfig(resolved, selectedTechs);
  if (rangedCharge) mechIds.push('ranged-charge');

  // ④ 弹丸追踪与弹速闭环（科技与文明科技树同源）
  if (u.projectileSpeed !== undefined) {
    let delta = 0;
    for (const tech of selectedTechs) {
      const scope = getProjectileGuidanceScope(tech.en);
      if (!scope?.tracking || !scope.speed || !tech.civs.includes(resolved.civ) || !scope.units.includes(u.id)) continue;
      const d = scope.unitSpeedDeltas?.[String(u.id)];
      if (typeof d === 'number' && Number.isFinite(d) && d > 0) {
        delta = d;
        break;
      }
    }
    if (delta <= 0) {
      const civDelta = DAT.civProjectileGuidance?.[resolved.civ]?.[String(u.id)];
      if (typeof civDelta === 'number' && Number.isFinite(civDelta) && civDelta > 0) delta = civDelta;
    }
    if (delta > 0) {
      projectileGuidance = {
        baseSpeed: u.projectileSpeed,
        boostedSpeed: Number((u.projectileSpeed + delta).toFixed(6)),
        delta,
        isScatter: isOrganGunScatter(u),
      };
      mechIds.push('projectile-guidance');
    }
  }

  return {
    ...(onHitDot ? { onHitDot } : {}),
    ...(onHitSlow ? { onHitSlow } : {}),
    ...(onHitAttackSpeed ? { onHitAttackSpeed } : {}),
    ...(damagedBonus ? { damagedBonus } : {}),
    ...(lowHpTransform ? { lowHpTransform } : {}),
    ...(deathHeal ? { deathHeal } : {}),
    ...(rangedCharge ? { rangedCharge } : {}),
    ...(projectileGuidance ? { projectileGuidance } : {}),
    mechIds,
  };
}
