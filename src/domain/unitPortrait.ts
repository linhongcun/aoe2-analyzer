/** 单位详情实时战力画像纯领域模型：5 类分型、固定全局标尺、夹紧与科技短效果派生。 */
import { militaryTechAge } from './availabilityAge';
import { DPS_UNAVAILABLE_REASON, NO_NORMAL_ATTACK_REASON } from './duel';
import { formatHp } from './hpFormat';
import { clampAxisRatio, type RadarClampKind } from './shared/radarGeometry';
import { mergeSimCostTechs, type SimCostTech } from './simEffectiveCost';
import { isNumericSimTech, simGroup, type SimTech } from './simulator';
import type { Effect, StatSet, Tech, Unit } from './types';
import { deltaOf, EPSILON, fmtFixed2, fmtTrim2, type SourceTotals, type UnitCoreDeltaTone, type UnitCoreStatDelta } from './unitCoreDelta';

export type UnitPortraitArchetype = 'ranged-combat' | 'melee-combat' | 'suicide' | 'caster' | 'non-combat';
export type UnitRadarAxisKey = 'dps' | 'singleAtk' | 'hp' | 'ma' | 'pa' | 'spd' | 'rng' | 'los';
export type UnitRadarClampKind = RadarClampKind;

export interface RadarScaleSpec {
  readonly max: number;
  readonly scaleText: string;
  readonly label: string;
}
export const RADAR_SCALES: Readonly<Record<UnitRadarAxisKey, RadarScaleSpec>> = Object.freeze({
  dps: { max: 12, scaleText: '12', label: '裸 DPS' },
  singleAtk: { max: 120, scaleText: '120', label: '单次攻击' },
  hp: { max: 250, scaleText: '250', label: '生命值' },
  ma: { max: 10, scaleText: '10', label: '近战护甲' },
  pa: { max: 10, scaleText: '10', label: '穿刺护甲' },
  spd: { max: 1.8, scaleText: '1.80', label: '移动速度' },
  rng: { max: 12, scaleText: '12', label: '射程' },
  los: { max: 14, scaleText: '14', label: '视野' },
});
export const STAT_BAR_ATK_MAX = 25;

export interface UnitRadarAxisPoint {
  key: UnitRadarAxisKey;
  label: string;
  srLabel: string;
  scaleMax: number;
  scaleText: string;
  baseValue: number;
  baseText: string;
  currentValue: number;
  currentText: string;
  baseRatio: number;
  currentRatio: number;
  baseClampKind: UnitRadarClampKind;
  clampKind: UnitRadarClampKind;
  clampNoteText: string | null;
  changed: boolean;
  tone: UnitCoreDeltaTone | null;
}
export interface UnitPortraitDpsView {
  applicable: boolean;
  unavailableReason: string | null;
  baseValue: number | null;
  baseText: string | null;
  value: number | null;
  valueText: string | null;
  delta: UnitCoreStatDelta | null;
  clampKind: UnitRadarClampKind;
  clampNoteText: string | null;
  isMultiProjectile: boolean;
  footnote: string;
}
export interface UnitPortraitRadarModel {
  archetype: UnitPortraitArchetype;
  axes: readonly UnitRadarAxisPoint[];
  hasComparison: boolean;
  ariaLabel: string;
}
export interface UnitCoreSelectableTech {
  tech: Tech;
  age: number;
  shortEffect: string;
  isCost: boolean;
  isUnique: boolean;
  selected: boolean;
  aboveAge: boolean;
}
export interface UnitCoreSelectableGroup {
  building: string;
  items: UnitCoreSelectableTech[];
}

const ARCHETYPE_AXES: Readonly<Record<UnitPortraitArchetype, readonly UnitRadarAxisKey[]>> = Object.freeze({
  'ranged-combat': ['dps', 'hp', 'ma', 'pa', 'spd', 'rng'],
  'melee-combat': ['dps', 'hp', 'ma', 'pa', 'spd', 'los'],
  suicide: ['singleAtk', 'hp', 'ma', 'pa', 'spd', 'los'],
  caster: ['hp', 'ma', 'pa', 'spd', 'rng', 'los'],
  'non-combat': ['hp', 'ma', 'pa', 'spd', 'los'],
});

export const unitHasAttack = (u: Pick<Unit, 'atk' | 'atks'>): boolean => u.atk > 0 || u.atks.some(([, amount]) => amount > 0);
export const isMultiProjectileUnit = (u: Pick<Unit, 'totalProjectiles' | 'hasSecondaryProjectile'>): boolean =>
  (u.totalProjectiles ?? 1) > 1 || Boolean(u.hasSecondaryProjectile);

/** 纯数据 5 类能力分型：D 类锁定 !hasAttack && baseRng > 0，保证攻城塔不随攻城技师跳变。 */
export function classifyUnitArchetype(u: Pick<Unit, 'atk' | 'atks' | 'rof'>, baseRng: number, currentRng: number): UnitPortraitArchetype {
  const hasAttack = unitHasAttack(u);
  if (hasAttack && u.rof > 0) return baseRng > 0 || currentRng > 0 ? 'ranged-combat' : 'melee-combat';
  return hasAttack ? 'suicide' : baseRng > 0 ? 'caster' : 'non-combat';
}

/** 固定全局标尺归一化与超限/负护甲夹紧（委托 shared/radarGeometry.clampAxisRatio）。 */
export function clampRadarRatio(
  value: number,
  scaleMax: number,
  valueText: string,
): { ratio: number; clampKind: UnitRadarClampKind; clampNoteText: string | null } {
  const { ratio, clampKind } = clampAxisRatio(value, scaleMax, 0);
  const clampNoteText = clampKind === 'negative' ? `负护甲（实值 ${valueText}）` : clampKind === 'high' ? `超标尺上限（实值 ${valueText}）` : null;
  return { ratio, clampKind, clampNoteText };
}

export function statBarScale(key: 'hp' | 'atk' | 'ma' | 'pa' | 'spd' | 'rng' | 'los', archetype: UnitPortraitArchetype): { max: number; scaleText: string } {
  if (key === 'atk')
    return archetype === 'suicide'
      ? { max: RADAR_SCALES.singleAtk.max, scaleText: RADAR_SCALES.singleAtk.scaleText }
      : { max: STAT_BAR_ATK_MAX, scaleText: String(STAT_BAR_ATK_MAX) };
  const spec = RADAR_SCALES[key];
  return { max: spec.max, scaleText: spec.scaleText };
}

/** 构建裸 DPS 主读数视图（含固定两位小数四源守恒拆解与多弹道副注）。 */
export function buildUnitPortraitDps(
  unit: Pick<Unit, 'atk' | 'atks' | 'rof' | 'totalProjectiles' | 'hasSecondaryProjectile'>,
  base: Pick<StatSet, 'atk' | 'rof'>,
  cur: Pick<StatSet, 'atk' | 'rof'>,
  dpsTotals: SourceTotals | undefined,
  hasComparison: boolean,
  hasExtraProjectiles = false,
): UnitPortraitDpsView {
  const hasAttack = unitHasAttack(unit),
    isMulti = isMultiProjectileUnit(unit) || hasExtraProjectiles;
  if (!(hasAttack && unit.rof > 0 && base.rof > 0 && cur.rof > 0)) {
    return {
      applicable: false,
      unavailableReason: hasAttack ? DPS_UNAVAILABLE_REASON : NO_NORMAL_ATTACK_REASON,
      baseValue: null,
      baseText: null,
      value: null,
      valueText: null,
      delta: null,
      clampKind: null,
      clampNoteText: null,
      isMultiProjectile: isMulti,
      footnote: '',
    };
  }
  const baseValue = base.atk / base.rof,
    value = cur.atk / cur.rof,
    baseText = fmtFixed2(baseValue),
    valueText = fmtFixed2(value);
  const delta = hasComparison ? deltaOf(baseValue, value, dpsTotals, false, '', 'fixed2') : null;
  const clamp = clampRadarRatio(value, RADAR_SCALES.dps.max, valueText);
  return {
    applicable: true,
    unavailableReason: null,
    baseValue,
    baseText,
    value,
    valueText,
    delta,
    clampKind: clamp.clampKind,
    clampNoteText: clamp.clampNoteText,
    isMultiProjectile: isMulti,
    footnote: isMulti ? '按单发主攻击 ÷ 间隔，不含额外弹道' : '单次主攻击 ÷ 攻击间隔',
  };
}

/** 构建纯数据驱动的 5-6 轴双轮廓客观雷达图模型。 */
export function buildUnitPortraitRadar(
  unit: Pick<Unit, 'zh' | 'atk' | 'atks' | 'rof'>,
  base: Pick<StatSet, 'hp' | 'atk' | 'ma' | 'pa' | 'spd' | 'rng' | 'los'>,
  cur: Pick<StatSet, 'hp' | 'atk' | 'ma' | 'pa' | 'spd' | 'rng' | 'los'>,
  dps: UnitPortraitDpsView,
  hasComparison: boolean,
  gridDeltas?: Partial<Record<'hp' | 'atk' | 'ma' | 'pa' | 'spd' | 'rng' | 'los', UnitCoreStatDelta | null>>,
): UnitPortraitRadarModel {
  const archetype = classifyUnitArchetype(unit, base.rng, cur.rng);
  const axes: UnitRadarAxisPoint[] = ARCHETYPE_AXES[archetype].map((key) => {
    const spec = RADAR_SCALES[key],
      srLabel = archetype === 'caster' && key === 'rng' ? '射程（招降/治疗）' : spec.label;
    const [baseValue, currentValue, baseText, currentText, delta] =
      key === 'dps'
        ? [dps.baseValue ?? 0, dps.value ?? 0, dps.baseText ?? '0.00', dps.valueText ?? '0.00', dps.delta]
        : key === 'singleAtk'
          ? [base.atk, cur.atk, fmtTrim2(base.atk), fmtTrim2(cur.atk), gridDeltas?.atk ?? null]
          : key === 'hp'
            ? [base.hp, cur.hp, formatHp(base.hp), formatHp(cur.hp), gridDeltas?.hp ?? null]
            : [base[key], cur[key], fmtTrim2(base[key]), fmtTrim2(cur[key]), gridDeltas?.[key] ?? null];
    const baseClamp = clampRadarRatio(baseValue, spec.max, baseText),
      curClamp = clampRadarRatio(currentValue, spec.max, currentText);
    const changed = hasComparison && delta !== null;
    return {
      key,
      label: spec.label,
      srLabel,
      scaleMax: spec.max,
      scaleText: spec.scaleText,
      baseValue,
      baseText,
      currentValue,
      currentText,
      baseRatio: baseClamp.ratio,
      currentRatio: curClamp.ratio,
      baseClampKind: baseClamp.clampKind,
      clampKind: curClamp.clampKind,
      clampNoteText: curClamp.clampNoteText,
      changed,
      tone: changed ? delta!.tone : null,
    };
  });
  const modeDesc = hasComparison ? '虚线为目录基础，实线为当前配置' : '目录基础轮廓';
  const details = axes
    .map((a) => {
      const c = a.clampNoteText ? `，${a.clampNoteText}` : '';
      return hasComparison && a.changed
        ? `${a.srLabel}由基础 ${a.baseText} 变为 ${a.currentText}（标尺 ${a.scaleText}${c}）`
        : `${a.srLabel} ${a.currentText}（标尺 ${a.scaleText}${c}）`;
    })
    .join('；');
  return { archetype, axes, hasComparison, ariaLabel: `${unit.zh}实时战力雷达图（${axes.length} 轴，固定全库标尺，${modeDesc}）：${details}` };
}

const fmtSigned = (v: number) => `${v > 0 ? '+' : ''}${fmtTrim2(v)}`;
const fmtSignedPct = (ratio: number) => {
  const p = Math.round((ratio - 1) * 100);
  return `${p > 0 ? '+' : ''}${p}%`;
};

/** 规则派生科技芯片简短效果标签（按战斗主属性优先级取前 2 项拼接，零手写科技 ID 映射）。 */
export function deriveTechShortEffect(ef: readonly Effect[] | null, isCost: boolean): string {
  const tags: { priority: number; order: number; text: string }[] = [];
  let seq = 0;
  const push = (priority: number, text: string) => {
    if (text) tags.push({ priority, order: seq++, text });
  };

  if (ef?.length) {
    const adds = new Map<string, number>(),
      muls = new Map<string, number>(),
      sets = new Map<string, number>();
    const bonuses = new Map<string, { add: number; mul: number }>(),
      armcs = new Map<string, { add: number; mul: number }>();
    let rofx = 1,
      ignoreArmor = false,
      bdr = 0;
    const accMap = (map: Map<string, { add: number; mul: number }>, vs: string, op: string | undefined, v: number) => {
      const e = map.get(vs) ?? { add: 0, mul: 1 };
      if (op === 'mul') e.mul *= v;
      else e.add += v;
      map.set(vs, e);
    };
    for (const e of ef) {
      if (e.s === 'rof') rofx *= e.m !== undefined ? 1 / e.m : 1 + e.v;
      else if (e.s === 'bonus') accMap(bonuses, e.vs, e.op, e.v);
      else if (e.s === 'armc') accMap(armcs, e.vs, e.op, e.v);
      else if (e.s === 'ca') {
        if ((e.v & 1) !== 0) ignoreArmor = true;
      } else if (e.s === 'bdr') bdr = e.op === 'set' ? e.v : bdr + e.v;
      else if (e.op === 'mul') muls.set(e.s, (muls.get(e.s) ?? 1) * e.v);
      else if (e.op === 'set') sets.set(e.s, e.v);
      else adds.set(e.s, (adds.get(e.s) ?? 0) + e.v);
    }
    const emitScalar = (stat: string, priority: number, unitLabel: string) => {
      const addV = adds.get(stat) ?? 0,
        mulV = muls.get(stat) ?? 1,
        setV = sets.get(stat);
      if (Math.abs(addV) > EPSILON) push(priority, `${fmtSigned(addV)}${unitLabel}`);
      if (Math.abs(mulV - 1) > EPSILON) push(priority, `${fmtSignedPct(mulV)}${unitLabel}`);
      if (setV !== undefined) push(priority, `${fmtTrim2(setV)}${unitLabel}`);
    };

    emitScalar('atk', 1, '攻');
    if (Math.abs(rofx - 1) > EPSILON) push(2, `${fmtSignedPct(rofx)}攻速`);
    emitScalar('hp', 3, '生命');
    const maAdd = adds.get('ma') ?? 0,
      paAdd = adds.get('pa') ?? 0,
      maMul = muls.get('ma') ?? 1,
      paMul = muls.get('pa') ?? 1;
    if (Math.abs(maAdd) > EPSILON && Math.abs(paAdd) > EPSILON && Math.abs(maMul - 1) <= EPSILON && Math.abs(paMul - 1) <= EPSILON) {
      push(4, `${fmtSigned(maAdd)}/${fmtSigned(paAdd)}甲`);
    } else {
      emitScalar('ma', 4, '近甲');
      emitScalar('pa', 4, '穿甲');
    }
    if (ignoreArmor) push(4, '无视护甲');
    if (bdr > EPSILON) push(4, `减免${Math.round(bdr * 100)}%克制`);
    emitScalar('rng', 5, '射程');
    emitScalar('spd', 6, '速');
    emitScalar('acc', 7, '%命中');

    const minrSet = sets.get('minr'),
      minrAdd = adds.get('minr') ?? 0;
    if (minrSet !== undefined) push(8, minrSet === 0 ? '无最小射程' : `最小射程${fmtTrim2(minrSet)}`);
    else if (Math.abs(minrAdd) > EPSILON) push(8, `${fmtSigned(minrAdd)}最小射程`);
    emitScalar('los', 9, '视野');

    for (const [vs, val] of bonuses) {
      if (Math.abs(val.add) > EPSILON) push(10, `对${vs}${fmtSigned(val.add)}`);
      else if (Math.abs(val.mul - 1) > EPSILON) push(10, `对${vs}${fmtSignedPct(val.mul)}`);
    }
    for (const [cls, val] of armcs) {
      if (Math.abs(val.add) > EPSILON) push(11, `${cls}甲${fmtSigned(val.add)}`);
      else if (Math.abs(val.mul - 1) > EPSILON) push(11, `${cls}甲${fmtSignedPct(val.mul)}`);
    }
    emitScalar('gar', 11, '载量');
    const regenAdd = adds.get('regenPerMin') ?? 0,
      regenSet = sets.get('regenPerMin');
    if (Math.abs(regenAdd) > EPSILON) push(11, `回血${fmtSigned(regenAdd)}/分`);
    else if (regenSet !== undefined && Math.abs(regenSet) > EPSILON) push(11, `回血${fmtTrim2(regenSet)}/分`);
    const btMul = muls.get('bt') ?? 1,
      btAdd = adds.get('bt') ?? 0;
    if (Math.abs(btMul - 1) > EPSILON) push(12, `训练${fmtSignedPct(btMul)}`);
    else if (Math.abs(btAdd) > EPSILON) push(12, `训练${fmtSigned(btAdd)}秒`);
    emitScalar('barm', 12, '建筑甲');
  }

  if (isCost) push(8, '影响造价');
  tags.sort((a, b) => a.priority - b.priority || a.order - b.order);
  const picked: string[] = [];
  for (const tag of tags) if (!picked.includes(tag.text) && picked.push(tag.text) >= 2) break;
  return picked.join(' · ');
}

/** 按建筑分组构建内联可选科技池（与 useSimState 100% 同源）。 */
export function buildSelectableTechGroups(
  avail: readonly SimTech[],
  costTechs: readonly SimCostTech[],
  civ: string,
  activeAge: number,
  selectedIds: ReadonlySet<number>,
): UnitCoreSelectableGroup[] {
  const costTechIds = new Set(costTechs.map((item) => item.tech.id)),
    byGroup = new Map<string, UnitCoreSelectableTech[]>();
  for (const row of mergeSimCostTechs(avail, costTechs)) {
    const isCost = costTechIds.has(row.t.id);
    if (!isNumericSimTech(row) && !isCost) continue;
    const age = militaryTechAge(civ, row.t.id, row.t.age),
      selected = selectedIds.has(row.t.id);
    const building = simGroup(row.t),
      list = byGroup.get(building) ?? [];
    list.push({
      tech: row.t,
      age,
      shortEffect: deriveTechShortEffect(row.ef, isCost),
      isCost,
      isUnique: row.t.type === 'UniqueTech',
      selected,
      aboveAge: age > activeAge && !selected,
    });
    byGroup.set(building, list);
  }
  return [...byGroup.entries()].map(([building, items]) => ({
    building,
    items: items.sort((a, b) => a.age - b.age || Number(a.isUnique) - Number(b.isUnique) || a.tech.id - b.tech.id),
  }));
}
