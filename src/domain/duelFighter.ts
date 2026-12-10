import type { Cost, StatSet, Unit } from './types';
import { damageRows, evaluateIgnoreArmor, totalDamage } from './damageCore';

export type AccuracyMode = 'catalog' | 'assume-hit';

export interface FighterTrample {
  /** 生效践踏半径（格，> 0） */
  radius: number;
  /** 有符号生效伤害系数（> 0 比例，< 0 无视护甲固定真伤） */
  damage: number;
}

export interface FighterRangedSplash {
  /** 生效远程溅射半径（格，> 0） */
  radius: number;
  /** 有符号生效溅射伤害系数（> 0 比例，< 0 无视护甲固定真伤，与近战践踏同构兼容） */
  damage: number;
}

export interface FighterPassThrough {
  /** 直线穿透副目标伤害倍率（> 0；1.0 / 0.3 / 0.15 来自 .dat，0.5 来自领域引擎默认常量） */
  ratio: number;
}

export interface FighterFromOptions {
  /** issue 2015：是否启用弹道学（t:93 一阶提前量，由调用方按 isBallisticsActiveForUnit 传入，投石车/非葡萄牙手推炮恒 false） */
  ballistics?: boolean;
  /** issue 2015：是否启用特殊投射物导引（如葡萄牙火绳枪 Arquebus / 西班牙炮舰，默认 false） */
  projectileGuidance?: boolean;
  /** issue 2046：投射物飞行速度增量（如葡萄牙火绳枪 +0.5 / +0.2 格/秒，默认 0） */
  projectileSpeedDelta?: number;
  /** issue 2022：经 .dat 属性 119 折叠后的受击友军误伤倍率（缺省回退 u.friendlyFireDamage） */
  friendlyFireDamage?: number;
}

export interface Fighter {
  name: string;
  hp: number;
  /** 攻击类别 → 数值（含主攻击 近战/穿刺） */
  attack: Record<string, number>;
  /** 护甲类别 → 数值（含 近战/穿刺） */
  armor: Record<string, number>;
  /** 攻击间隔（秒） */
  rof: number;
  /** 命中率 0..1 */
  acc: number;
  /** 是否具备普通攻击能力；缺省按 attack 是否非空推导，以兼容手构测试对象。 */
  canAttack?: boolean;
  /** 远程命中口径：'assume-hit' 表示目录准确度 0% 的特殊远程攻击按每次主弹命中主目标估算。 */
  accuracyMode?: AccuracyMode;
  /** 生效 combatAbility（属性 63）位掩码；缺省按 0 计以兼容手构测试对象。 */
  combatAbility?: number;
  /** 额外伤害减免比例（属性 24，0..1）；缺省按 0 计以兼容手构测试对象。 */
  bonusDamageResistance?: number;
  /** 每轮已建模同型满额弹丸数；缺省按 1 计以兼容手构测试对象。 */
  projectiles?: number;
  /** 群战/混编近战践踏参数；缺省表示无已建模常规近战圆形践踏。 */
  trample?: FighterTrample;
  /** 群战/混编单发主弹远程圆形溅射参数；缺省表示无已建模远程溅射。 */
  rangedSplash?: FighterRangedSplash;
  /** 群战/混编单发主弹直线穿透参数；缺省表示无已建模直线穿透。 */
  passThrough?: FighterPassThrough;
  ranged: boolean;
  rng: number;
  cost: Cost;
  /** 群战输入。单挑仍使用原始的同时起手模型。 */
  contact?: {
    radiusX?: number;
    radiusY?: number;
    /** issue 2015：固定 .dat 轮廓半径（格） */
    outlineRadiusX?: number;
    outlineRadiusY?: number;
    speed: number;
    minRange: number;
    firstHitDelay: number;
    /** issue 2015：完整 .dat 攻击前摇（秒），近战与远程统一透传 u.attackDelaySeconds ?? 0 */
    attackDelaySeconds?: number;
    /** issue 2015：主投射物移速（格/秒），来自固定 .dat Projectiles[0].Speed（331 经 Transform→42→371） */
    projectileSpeed?: number;
    /** issue 2015：.dat 落点散布原值 AccuracyDispersion */
    accuracyDispersion?: number;
    /** issue 2015：.dat 发射者本体 BlastAttackLevel（严禁读投射物 p0） */
    blastAttackLevel?: number;
    /** issue 2015：.dat 受方友军范围伤害倍率 FriendlyFireDamage（读取受击友军而非发射者） */
    friendlyFireDamage?: number;
    /** issue 2015：是否启用弹道学一阶提前量（默认 false） */
    ballistics?: boolean;
    /** issue 2015：是否启用特殊投射物导引（默认 false） */
    projectileGuidance?: boolean;
    repeatableAttack: boolean;
  };
}

/** 目录单位是否具备普通攻击能力（与群战 repeatableAttack 同源）。 */
export function unitHasNormalAttack(u: Pick<Unit, 'atks'>): boolean {
  return u.atks.some(([, n]) => n > 0);
}

/** 无普通攻击的僧侣类施法单位（僧侣 125、传教士 775），用于补充招降与治疗未计入提示。 */
export function unitIsNonAttackingCaster(u: Pick<Unit, 'atks' | 'armc'>): boolean {
  return !unitHasNormalAttack(u) && u.armc.some(([n]) => n === '僧侣');
}

/** 参战对象是否具备普通攻击能力。 */
export function fighterCanAttack(f: Pick<Fighter, 'canAttack' | 'attack' | 'contact'>): boolean {
  if (f.canAttack !== undefined) return f.canAttack;
  if (f.contact?.repeatableAttack === false && !Object.values(f.attack).some((n) => n > 0)) return false;
  return Object.keys(f.attack).length > 0;
}

/** 参战对象是否采用「目录准确度 0% → 按每击命中估算」口径。 */
export function fighterUsesAssumeHit(f: Pick<Fighter, 'canAttack' | 'attack' | 'contact' | 'ranged' | 'accuracyMode'>): boolean {
  return fighterCanAttack(f) && f.ranged && f.accuracyMode === 'assume-hit';
}

/** 纯数据判定单位是否适用同型满额多弹丸建模（无独立副弹丸、无散射/溅射/充能/直线穿透且目录准确度 100%）。 */
export function modeledFullProjectiles(
  u: Pick<Unit, 'totalProjectiles' | 'hasSecondaryProjectile' | 'acc' | 'accuracyDispersion' | 'blast' | 'chargeType' | 'projectilePassThrough'>,
): number {
  const tp = u.totalProjectiles ?? 1;
  if (
    Number.isFinite(tp) &&
    tp > 1 &&
    !u.hasSecondaryProjectile &&
    u.acc === 100 &&
    !(u.accuracyDispersion && u.accuracyDispersion > 0) &&
    !(u.blast > 0) &&
    !(u.chargeType && u.chargeType > 0) &&
    !u.projectilePassThrough
  ) {
    return Math.max(1, Math.trunc(tp));
  }
  return 1;
}

/** 归约参战对象每轮已建模同型满额弹丸数（缺省或非正按 1 计）。 */
export function fighterProjectiles(f: Pick<Fighter, 'projectiles'>): number {
  const n = f.projectiles;
  return typeof n === 'number' && Number.isFinite(n) && n > 1 ? Math.trunc(n) : 1;
}

/** 主攻击类别：先非零（近战优先于穿刺），次显式零值（近战优先于穿刺），兜底按射程判定。 */
export function mainAttackType(u: Pick<Unit, 'atks' | 'rng'>): '近战' | '穿刺' {
  const hasNonZero = (name: '近战' | '穿刺') => u.atks.some(([n, v]) => n === name && v !== 0);
  if (hasNonZero('近战')) return '近战';
  if (hasNonZero('穿刺')) return '穿刺';
  const hasAny = (name: '近战' | '穿刺') => u.atks.some(([n]) => n === name);
  if (hasAny('近战')) return '近战';
  if (hasAny('穿刺')) return '穿刺';
  return u.rng > 1 ? '穿刺' : '近战';
}

export function fighterFrom(u: Unit, S: StatSet, opts?: FighterFromOptions): Fighter {
  const canAttack = unitHasNormalAttack(u);
  const attack: Record<string, number> = {};
  if (canAttack) {
    const main = mainAttackType(u);
    attack[main] = S.atk;
    const secondaryName = main === '近战' ? '穿刺' : '近战';
    const secondary = u.atks.find(([n]) => n === secondaryName);
    if (secondary) attack[secondaryName] = secondary[1];
    Object.entries(S.bonus).forEach(([k, v]) => (attack[k] = v));
  }
  const armor: Record<string, number> = { 近战: S.ma, 穿刺: S.pa };
  Object.entries(S.armc).forEach(([k, v]) => (armor[k] = v));
  const clampedAcc = Math.min(100, Math.max(0, S.acc));
  const accuracyMode: AccuracyMode = canAttack && u.rng > 1 && u.acc === 0 && clampedAcc === 0 ? 'assume-hit' : 'catalog';
  const contact: NonNullable<Fighter['contact']> = {
    radiusX: u.collisionRadiusX,
    radiusY: u.collisionRadiusY,
    speed: S.spd,
    minRange: S.minr,
    firstHitDelay: u.rng > 1 ? (u.attackDelaySeconds ?? 0) : 0,
    attackDelaySeconds: u.attackDelaySeconds ?? 0,
    repeatableAttack: canAttack,
  };
  if (u.outlineRadiusX !== undefined) contact.outlineRadiusX = u.outlineRadiusX;
  if (u.outlineRadiusY !== undefined) contact.outlineRadiusY = u.outlineRadiusY;
  if (u.projectileSpeed !== undefined) {
    const delta = opts?.projectileSpeedDelta ?? 0;
    contact.projectileSpeed = delta !== 0 ? Number((u.projectileSpeed + delta).toFixed(6)) : u.projectileSpeed;
  }
  if (u.accuracyDispersion !== undefined) contact.accuracyDispersion = u.accuracyDispersion;
  if (u.blastAttackLevel !== undefined) contact.blastAttackLevel = u.blastAttackLevel;
  const resolvedFfd = opts?.friendlyFireDamage ?? u.friendlyFireDamage;
  if (resolvedFfd !== undefined) contact.friendlyFireDamage = resolvedFfd;
  if (opts?.ballistics !== undefined) contact.ballistics = opts.ballistics;
  if (opts?.projectileGuidance !== undefined) contact.projectileGuidance = opts.projectileGuidance;
  return {
    name: u.zh,
    hp: S.hp,
    attack,
    armor,
    rof: S.rof,
    acc: clampedAcc / 100,
    canAttack,
    accuracyMode,
    combatAbility: S.ca,
    bonusDamageResistance: S.bdr,
    projectiles: canAttack ? modeledFullProjectiles(u) : 1,
    ranged: u.rng > 1,
    rng: S.rng,
    cost: u.cost,
    contact,
  };
}

/** 本场匹配的攻击类别；计算和展示共用，保留零伤害、负攻击扣减及额外伤害减免（属性 24）。 */
export function damageByClass(
  a: Pick<Fighter, 'attack' | 'canAttack' | 'contact' | 'combatAbility'>,
  d: Pick<Fighter, 'armor' | 'combatAbility' | 'bonusDamageResistance'>,
) {
  if (!fighterCanAttack(a)) return [];
  const ignoreArmor = evaluateIgnoreArmor(a, d);
  // Fandom「Armor class」第 2–3 步：先同类相减，再对全部非基础类别统一乘 (1 - bdr)
  return damageRows(a.attack, d.armor, {
    allowInvalid: true,
    ...(ignoreArmor.applied ? { ignoredCategories: new Set(ignoreArmor.categories) } : {}),
    ...(d.bonusDamageResistance !== undefined ? { bonusDamageResistance: d.bonusDamageResistance } : {}),
  }).rows;
}
/** 每轮命中伤害（不含命中率；同型满额多弹丸按每发独立保底再乘发数）；无普通攻击返回 0。 */
export function damagePerHit(
  a: Pick<Fighter, 'attack' | 'canAttack' | 'contact' | 'combatAbility' | 'projectiles'>,
  d: Pick<Fighter, 'armor' | 'combatAbility' | 'bonusDamageResistance'>,
): number {
  if (!fighterCanAttack(a)) return 0;
  const single = totalDamage(damageByClass(a, d));
  return single * fighterProjectiles(a);
}
/** 期望每次攻击伤害（无普通攻击为 0；近战与目录 0% 特殊远程按每击命中估算；常规远程乘命中率）。 */
export function expectedHit(a: Fighter, d: Fighter): number {
  if (!fighterCanAttack(a)) return 0;
  const dmg = damagePerHit(a, d);
  if (!a.ranged || a.accuracyMode === 'assume-hit') return dmg;
  return dmg * a.acc;
}
