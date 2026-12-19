/** 全部 .form 子形态的纯领域解析、属性投影与三类语义元数据（零 React/UI 依赖）。 */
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

/** 将目录父单位与嵌套 .form 投影为完整的运行时 Unit 对象（显式构造，杜绝隐式继承父单位可选字段）。 */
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
    projectilePassThrough: form.projectilePassThrough,
    projectilePassThroughRatio: form.projectilePassThroughRatio,
    attackDelaySeconds: form.attackDelaySeconds,
    frameDelay: form.frameDelay,
    garrisonCapacity: form.garrisonCapacity,
    formOrigin: { ownerId: owner.id, ownerZh: owner.zh, ownerCost: owner.cost, ownerTt: owner.tt, ownerBz: owner.bz, kind: form.kind },
  };
}

function finishResolve(direct: Unit | undefined, findOwner: () => Unit | undefined): ResolvedUnitOrForm | undefined {
  if (direct) return { owner: direct, alternate: undefined, unit: direct, isSubform: false };
  const owner = findOwner();
  return owner?.form ? { owner, alternate: owner.form, unit: projectSubformUnit(owner, owner.form), isSubform: true } : undefined;
}

export const resolveUnitOrForm = (units: readonly Unit[], unitById: Record<number, Unit>, id: number | undefined): ResolvedUnitOrForm | undefined =>
  id !== undefined && Number.isInteger(id) ? finishResolve(unitById[id], () => units.find((u) => u.form?.id === id)) : undefined;

export const resolveUnitOrFormFromMap = (byId: Record<number, Unit>, id: number | undefined): ResolvedUnitOrForm | undefined =>
  id !== undefined && Number.isInteger(id) ? finishResolve(byId[id], () => Object.values(byId).find((u) => u.form?.id === id)) : undefined;

export const findFormOwnersForSubform = (units: readonly Unit[], subId: number): Unit[] => units.filter((u) => u.form?.id === subId);

export const subformBudgetNote = (origin: NonNullable<Unit['formOrigin']>): string =>
  origin.kind === 'dismount'
    ? `下马步兵由骑乘单位阵亡生成、无独立造价；派出数量与训练投入暂按骑乘原单位「${origin.ownerZh}」造价折算，不含骑乘阶段战力与一次研究费用。`
    : `本形态不可直接训练，派出数量与训练投入按原单位「${origin.ownerZh}」训练价计算，不含一次研究费用。`;
