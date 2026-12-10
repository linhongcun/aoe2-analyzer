/**
 * Issue 1456：全部 .form 子形态的纯领域解析、属性投影与三类语义元数据（零 React/UI 依赖）。
 * 仅由懒加载功能路由引用，不计入主包体积。
 */
import type { Unit, UnitForm } from './types';

export type FormKind = UnitForm['kind'];

export interface FormKindMeta {
  icon: 'move-horizontal' | 'arrow-right';
  simTag: string;
  hubTag: string;
  duelTitle: string;
  duelBadge: string;
  mainLabel: string;
  subLabel: string;
  simBackLabel: string;
}

/** 按 form.kind 派生的三类统一语义与展示文案（严格按 Issue 1456 体验设计表一.1）。 */
export const FORM_KIND_META: Record<FormKind, FormKindMeta> = {
  weapon: {
    icon: 'move-horizontal',
    simTag: '主动切换 · 近战模式',
    hubTag: '含近战形态',
    duelTitle: '当前形态',
    duelBadge: '主动切换',
    mainLabel: '远程模式',
    subLabel: '近战模式',
    simBackLabel: '切至远程模式模拟',
  },
  barrage: {
    icon: 'move-horizontal',
    simTag: '主动切换 · 掩护模式',
    hubTag: '含掩护模式',
    duelTitle: '当前形态',
    duelBadge: '主动切换',
    mainLabel: '集中射击',
    subLabel: '掩护模式',
    simBackLabel: '切至集中射击模拟',
  },
  dismount: {
    icon: 'arrow-right',
    simTag: '阵亡单向触发 · 下马步兵',
    hubTag: '含下马步兵',
    duelTitle: '参战形态',
    duelBadge: '阵亡单向触发',
    mainLabel: '骑乘形态',
    subLabel: '下马步兵',
    simBackLabel: '查看骑乘形态模拟',
  },
};

export interface ResolvedUnitOrForm {
  owner: Unit;
  alternate: UnitForm | undefined;
  unit: Unit;
  isSubform: boolean;
}

/**
 * 将目录父单位与嵌套 .form 投影为完整的运行时 Unit 对象。
 * 显式逐项覆写全部可选 .dat 字段并清除仅属父单位的字段，杜绝缺省字段隐式回落继承父单位属性。
 */
export function projectSubformUnit(owner: Unit, form: UnitForm): Unit {
  return {
    id: form.id,
    en: form.en,
    zh: form.zh,
    type: owner.type,
    age: owner.age,
    b: owner.b,
    pic: owner.pic,
    from_: null,
    cost: owner.cost,
    tt: owner.tt,
    desc: owner.desc,
    civs: owner.civs,
    bz: owner.bz,
    ben: owner.ben,
    dlc: owner.dlc,
    py: owner.py,
    pyi: owner.pyi,
    up: null,
    hp: form.hp,
    atk: form.atk,
    ma: form.ma,
    pa: form.pa,
    rng: form.rng,
    minr: form.minr,
    spd: form.spd,
    los: form.los,
    rof: form.rof,
    acc: form.acc,
    blast: form.blast,
    atks: form.atks,
    arms: form.arms,
    armc: form.armc,
    cls: form.cls,
    combatAbility: form.combatAbility,
    datClass: form.datClass,
    auraTasks: undefined,
    accuracyDispersion: form.accuracyDispersion,
    collisionRadiusX: form.collisionRadiusX,
    collisionRadiusY: form.collisionRadiusY,
    outlineRadiusX: form.outlineRadiusX,
    outlineRadiusY: form.outlineRadiusY,
    projectileSpeed: form.projectileSpeed,
    blastDamage: form.blastDamage,
    blastAttackLevel: form.blastAttackLevel,
    friendlyFireDamage: form.friendlyFireDamage,
    totalProjectiles: form.totalProjectiles,
    hasSecondaryProjectile: form.hasSecondaryProjectile,
    secondaryProjectile: undefined,
    projectilePassThrough: form.projectilePassThrough,
    projectilePassThroughRatio: form.projectilePassThroughRatio,
    attackDelaySeconds: form.attackDelaySeconds,
    frameDelay: form.frameDelay,
    garrisonCapacity: form.garrisonCapacity,
    form: undefined,
    rngBd: undefined,
    displayedReloadTime: undefined,
    trainCount: undefined,
    conversionResistance: undefined,
    bengaliConversion: undefined,
    casterTasks: undefined,
    chargeType: undefined,
    chargeEvent: undefined,
    chargeTarget: undefined,
    maxCharge: undefined,
    rechargeRate: undefined,
    rechargeDuration: undefined,
    chargeMultiProjectiles: undefined,
    onHitEffect: undefined,
    damagedTargetBonus: undefined,
    lowHpTransform: undefined,
    deathHealAura: undefined,
    regenRate: undefined,
    formOrigin: {
      ownerId: owner.id,
      ownerZh: owner.zh,
      ownerCost: owner.cost,
      ownerTt: owner.tt,
      ownerBz: owner.bz,
      kind: form.kind,
    },
  };
}

/** 按目录数组顺序解析单位或子形态（同子形态多父单位时稳定归属首个目录父单位，如 1252 → 1225）。 */
export function resolveUnitOrForm(units: readonly Unit[], unitById: Record<number, Unit>, id: number | undefined): ResolvedUnitOrForm | undefined {
  if (id === undefined || !Number.isInteger(id)) return undefined;
  const direct = unitById[id];
  if (direct) return { owner: direct, alternate: undefined, unit: direct, isSubform: false };
  const owner = units.find((u) => u.form?.id === id);
  if (!owner?.form) return undefined;
  return { owner, alternate: owner.form, unit: projectSubformUnit(owner, owner.form), isSubform: true };
}

/** 仅持 unitById 映射时的子形态解析入口（JS 整数键升序遍历与目录城堡优先顺序一致）。 */
export function resolveUnitOrFormFromMap(byId: Record<number, Unit>, id: number | undefined): ResolvedUnitOrForm | undefined {
  if (id === undefined || !Number.isInteger(id)) return undefined;
  const direct = byId[id];
  if (direct) return { owner: direct, alternate: undefined, unit: direct, isSubform: false };
  const owner = Object.values(byId).find((u) => u.form?.id === id);
  if (!owner?.form) return undefined;
  return { owner, alternate: owner.form, unit: projectSubformUnit(owner, owner.form), isSubform: true };
}

/** 返回全部以指定子形态 ID 为 .form 的目录父单位（例如 1252 返回城堡 1225 与营垒 1254）。 */
export function findFormOwnersForSubform(units: readonly Unit[], subId: number): Unit[] {
  return units.filter((u) => u.form?.id === subId);
}

/** 单位 PK 等资源（m=r）与等采集时间（m=t）共用的子形态原单位造价口径说明。 */
export function subformBudgetNote(origin: NonNullable<Unit['formOrigin']>): string {
  if (origin.kind === 'dismount') {
    return `下马步兵由骑乘单位阵亡生成、无独立造价；派出数量与训练投入暂按骑乘原单位「${origin.ownerZh}」造价折算，不含骑乘阶段战力与一次研究费用。`;
  }
  return `本形态不可直接训练，派出数量与训练投入按原单位「${origin.ownerZh}」训练价计算，不含一次研究费用。`;
}
