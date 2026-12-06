/** 单位详情实时战力画像纯领域模型：5 类分型、固定全局标尺、夹紧与科技短效果派生（issue 1941）。 */
import { militaryTechAge } from './availabilityAge';
import { DPS_UNAVAILABLE_REASON, NO_NORMAL_ATTACK_REASON } from './duel';
import { formatHp } from './hpFormat';
import { mergeSimCostTechs, type SimCostTech } from './simEffectiveCost';
import { simGroup, type SimTech } from './simulator';
import type { Effect, StatSet, Tech, Unit } from './types';
import {
  deltaOf,
  EPSILON,
  fmtFixed2,
  fmtTrim2,
  type SourceTotals,
  type UnitCoreDeltaTone,
  type UnitCoreStatDelta,
} from './unitCoreDelta';

export type UnitPortraitArchetype = 'ranged-combat' | 'melee-combat' | 'suicide' | 'caster' | 'non-combat';
export type UnitRadarAxisKey = 'dps' | 'singleAtk' | 'hp' | 'ma' | 'pa' | 'spd' | 'rng' | 'los';
export type UnitRadarClampKind = 'high' | 'negative' | null;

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

/** 常规有攻单位（A/B 类）属性条中「攻击力」进度条的固定参考上限（全库 p95 = 25，与雷达裸 DPS 轴独立）。 */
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

/** 纯数据判断单位是否具备普通攻击能力（与 unitHasNormalAttack 全库零差异）。 */
export function unitHasAttack(u: Pick<Unit, 'atk' | 'atks'>): boolean {
  return u.atk > 0 || u.atks.some(([, amount]) => amount > 0);
}

/** 固有齐射/副弹道多弹道判定（全库命中 22 个形态）。 */
export function isMultiProjectileUnit(u: Pick<Unit, 'totalProjectiles' | 'hasSecondaryProjectile'>): boolean {
  return (u.totalProjectiles ?? 1) > 1 || Boolean(u.hasSecondaryProjectile);
}

/**
 * 纯数据 5 类能力分型：
 * - D 类锁定 !hasAttack && baseRng > 0，保证攻城塔（unit 1105）点亮攻城技师后仍维持 E 类 5 轴不跳变。
 */
export function classifyUnitArchetype(
  u: Pick<Unit, 'atk' | 'atks' | 'rof'>,
  baseRng: number,
  currentRng: number,
): UnitPortraitArchetype {
  const hasAttack = unitHasAttack(u);
  if (hasAttack && u.rof > 0) return baseRng > 0 || currentRng > 0 ? 'ranged-combat' : 'melee-combat';
  if (hasAttack) return 'suicide';
  return baseRng > 0 ? 'caster' : 'non-combat';
}

/** 固定全局标尺归一化与超限/负护甲夹紧（恒落于 [0, 1]，非有限数 fail-closed 返回 0）。 */
export function clampRadarRatio(
  value: number,
  scaleMax: number,
  valueText: string,
): { ratio: number; clampKind: UnitRadarClampKind; clampNoteText: string | null } {
  if (!Number.isFinite(value) || !Number.isFinite(scaleMax) || scaleMax <= 0) {
    return { ratio: 0, clampKind: null, clampNoteText: null };
  }
  if (value < 0) {
    return { ratio: 0, clampKind: 'negative', clampNoteText: `负护甲（实值 ${valueText}）` };
  }
  if (value > scaleMax) {
    return { ratio: 1, clampKind: 'high', clampNoteText: `超标尺上限（实值 ${valueText}）` };
  }
  return { ratio: value / scaleMax, clampKind: null, clampNoteText: null };
}

/** 属性条中各项指标的固定参考标尺（自爆单位攻击采用单次攻击 120，其余常规攻击采用 25）。 */
export function statBarScale(
  key: 'hp' | 'atk' | 'ma' | 'pa' | 'spd' | 'rng' | 'los',
  archetype: UnitPortraitArchetype,
): { max: number; scaleText: string } {
  if (key === 'atk') {
    if (archetype === 'suicide') {
      return { max: RADAR_SCALES.singleAtk.max, scaleText: RADAR_SCALES.singleAtk.scaleText };
    }
    return { max: STAT_BAR_ATK_MAX, scaleText: String(STAT_BAR_ATK_MAX) };
  }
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
): UnitPortraitDpsView {
  const hasAttack = unitHasAttack(unit);
  const isMulti = isMultiProjectileUnit(unit);
  const applicable = hasAttack && unit.rof > 0 && base.rof > 0 && cur.rof > 0;
  if (!applicable) {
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
  const baseValue = base.atk / base.rof;
  const value = cur.atk / cur.rof;
  const baseText = fmtFixed2(baseValue);
  const valueText = fmtFixed2(value);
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
  const keys = ARCHETYPE_AXES[archetype];
  const axes: UnitRadarAxisPoint[] = keys.map((key) => {
    const spec = RADAR_SCALES[key];
    const srLabel = archetype === 'caster' && key === 'rng' ? '射程（招降/治疗）' : spec.label;
    let baseValue: number;
    let currentValue: number;
    let baseText: string;
    let currentText: string;
    let delta: UnitCoreStatDelta | null;
    if (key === 'dps') {
      baseValue = dps.baseValue ?? 0;
      currentValue = dps.value ?? 0;
      baseText = dps.baseText ?? '0.00';
      currentText = dps.valueText ?? '0.00';
      delta = dps.delta;
    } else if (key === 'singleAtk') {
      baseValue = base.atk;
      currentValue = cur.atk;
      baseText = fmtTrim2(base.atk);
      currentText = fmtTrim2(cur.atk);
      delta = gridDeltas?.atk ?? null;
    } else if (key === 'hp') {
      baseValue = base.hp;
      currentValue = cur.hp;
      baseText = formatHp(base.hp);
      currentText = formatHp(cur.hp);
      delta = gridDeltas?.hp ?? null;
    } else {
      baseValue = base[key];
      currentValue = cur[key];
      baseText = fmtTrim2(base[key]);
      currentText = fmtTrim2(cur[key]);
      delta = gridDeltas?.[key] ?? null;
    }
    const baseClamp = clampRadarRatio(baseValue, spec.max, baseText);
    const curClamp = clampRadarRatio(currentValue, spec.max, currentText);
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
      const clampDesc = a.clampNoteText ? `，${a.clampNoteText}` : '';
      if (hasComparison && a.changed) return `${a.srLabel}由基础 ${a.baseText} 变为 ${a.currentText}（标尺 ${a.scaleText}${clampDesc}）`;
      return `${a.srLabel} ${a.currentText}（标尺 ${a.scaleText}${clampDesc}）`;
    })
    .join('；');
  return {
    archetype,
    axes,
    hasComparison,
    ariaLabel: `${unit.zh}实时战力雷达图（${axes.length} 轴，固定全库标尺，${modeDesc}）：${details}`,
  };
}

function fmtSigned(value: number): string {
  return `${value > 0 ? '+' : ''}${fmtTrim2(value)}`;
}
function fmtSignedPct(ratio: number): string {
  const pct = Math.round((ratio - 1) * 100);
  return `${pct > 0 ? '+' : ''}${pct}%`;
}

interface ShortTag {
  priority: number;
  order: number;
  text: string;
}

/** 规则派生科技芯片简短效果标签（按战斗主属性优先级取前 2 项拼接，零手写科技 ID 映射）。 */
export function deriveTechShortEffect(ef: readonly Effect[] | null, isCost: boolean): string {
  const tags: ShortTag[] = [];
  let seq = 0;
  const push = (priority: number, text: string) => {
    if (text) tags.push({ priority, order: seq++, text });
  };

  if (ef && ef.length > 0) {
    const adds = new Map<string, number>();
    const muls = new Map<string, number>();
    const sets = new Map<string, number>();
    const bonuses = new Map<string, { add: number; mul: number }>();
    const armcs = new Map<string, { add: number; mul: number }>();
    let rofx = 1;
    let ignoreArmor = false;
    let bdr = 0;

    for (const e of ef) {
      if (e.s === 'rof') {
        rofx *= e.m !== undefined ? 1 / e.m : 1 + e.v;
      } else if (e.s === 'bonus') {
        const entry = bonuses.get(e.vs) ?? { add: 0, mul: 1 };
        if (e.op === 'mul') entry.mul *= e.v;
        else entry.add += e.v;
        bonuses.set(e.vs, entry);
      } else if (e.s === 'armc') {
        const entry = armcs.get(e.vs) ?? { add: 0, mul: 1 };
        if (e.op === 'mul') entry.mul *= e.v;
        else entry.add += e.v;
        armcs.set(e.vs, entry);
      } else if (e.s === 'ca') {
        if ((e.v & 1) !== 0) ignoreArmor = true;
      } else if (e.s === 'bdr') {
        bdr = e.op === 'set' ? e.v : bdr + e.v;
      } else if (e.op === 'mul') {
        muls.set(e.s, (muls.get(e.s) ?? 1) * e.v);
      } else if (e.op === 'set') {
        sets.set(e.s, e.v);
      } else {
        adds.set(e.s, (adds.get(e.s) ?? 0) + e.v);
      }
    }

    const emitScalar = (stat: string, priority: number, unitLabel: string, setPrefix = '') => {
      const addV = adds.get(stat) ?? 0;
      const mulV = muls.get(stat) ?? 1;
      const setV = sets.get(stat);
      if (Math.abs(addV) > EPSILON) push(priority, `${fmtSigned(addV)}${unitLabel}`);
      if (Math.abs(mulV - 1) > EPSILON) push(priority, `${fmtSignedPct(mulV)}${unitLabel}`);
      if (setV !== undefined) push(priority, setPrefix ? `${setPrefix}${fmtTrim2(setV)}` : `${fmtTrim2(setV)}${unitLabel}`);
    };

    emitScalar('atk', 1, '攻');
    if (Math.abs(rofx - 1) > EPSILON) push(2, `${fmtSignedPct(rofx)}攻速`);
    emitScalar('hp', 3, '生命');

    const maAdd = adds.get('ma') ?? 0;
    const paAdd = adds.get('pa') ?? 0;
    const maMul = muls.get('ma') ?? 1;
    const paMul = muls.get('pa') ?? 1;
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

    const minrSet = sets.get('minr');
    const minrAdd = adds.get('minr') ?? 0;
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
    const regenAdd = adds.get('regenPerMin') ?? 0;
    const regenSet = sets.get('regenPerMin');
    if (Math.abs(regenAdd) > EPSILON) push(11, `回血${fmtSigned(regenAdd)}/分`);
    else if (regenSet !== undefined && Math.abs(regenSet) > EPSILON) push(11, `回血${fmtTrim2(regenSet)}/分`);

    const btMul = muls.get('bt') ?? 1;
    const btAdd = adds.get('bt') ?? 0;
    if (Math.abs(btMul - 1) > EPSILON) push(12, `训练${fmtSignedPct(btMul)}`);
    else if (Math.abs(btAdd) > EPSILON) push(12, `训练${fmtSigned(btAdd)}秒`);
    emitScalar('barm', 12, '建筑甲');
  }

  if (isCost) push(8, '影响造价');
  tags.sort((a, b) => a.priority - b.priority || a.order - b.order);
  const picked: string[] = [];
  for (const tag of tags) {
    if (!picked.includes(tag.text)) picked.push(tag.text);
    if (picked.length >= 2) break;
  }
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
  const costTechIds = new Set(costTechs.map((item) => item.tech.id));
  const merged = mergeSimCostTechs(avail, costTechs);
  const groupOrder: string[] = [];
  const byGroup = new Map<string, UnitCoreSelectableTech[]>();
  for (const row of merged) {
    const isCost = costTechIds.has(row.t.id);
    if (row.ef === null && !isCost) continue;
    const age = militaryTechAge(civ, row.t.id, row.t.age);
    const selected = selectedIds.has(row.t.id);
    const item: UnitCoreSelectableTech = {
      tech: row.t,
      age,
      shortEffect: deriveTechShortEffect(row.ef, isCost),
      isCost,
      isUnique: row.t.type === 'UniqueTech',
      selected,
      aboveAge: age > activeAge && !selected,
    };
    const building = simGroup(row.t);
    let list = byGroup.get(building);
    if (!list) {
      list = [];
      byGroup.set(building, list);
      groupOrder.push(building);
    }
    list.push(item);
  }
  return groupOrder.map((building) => ({
    building,
    items: byGroup.get(building)!.sort((a, b) => a.age - b.age || Number(a.isUnique) - Number(b.isUnique) || a.tech.id - b.tech.id),
  }));
}
