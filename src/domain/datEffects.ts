/**
 * .dat 原始效果表（scripts/effects_build.py 生成的 data/game/effects.json）的类型与转换。
 * 数据源与新鲜度见 effects.json 的 meta.sources 与 docs/reports/EFFECTS-AUDIT.md。
 */
import raw from '../../data/game/effects.json';
import { applyEffectValue } from './numericEffects';
import type { Effect, NumStat, Tech, Unit } from './types';

export type DatOp = 'add' | 'mul' | 'set';
export interface DatFx {
  s: string;
  op?: DatOp;
  v: number;
  m?: number;
  vs?: string;
}
export interface DatRule {
  t: number[];
  fx: DatFx[];
  /** 目标为建筑 */
  b?: 1;
}
/** 经济/费用类效果（不进属性面板，结构化文本展示） */
export interface DatEco {
  /** 属性号（13 工作效率、14 携带量、100 造价、103-106 分资源造价、109 回血、24 克制抗性、107 箭矢数…） */
  a?: number;
  op: string;
  v: number;
  t?: number[];
  cls?: number | null;
  unit?: number | null;
  /** 资源效果（type 1/6）；depRes/resMode 保留 Type=1 的来源资源与 B 模式 */
  res?: number;
  depRes?: number;
  resMode?: number;
  name?: string;
  /** 科技费用/时间修改（type 101/103） */
  tech?: string;
  tid?: number;
  what?: string;
  /** 同一建筑各时代形态的倍率（黑暗到帝王）。v 仍是目录里那个形态的值。 */
  byAge?: number[];
}
export interface DatCondition {
  kind: 'relics';
  min: number;
}
export interface DatEntry {
  tech: number;
  name: string;
  age: number;
  req: string[];
  combat: boolean;
  rules: DatRule[];
  /** true = 全部 rules 目标均为本文明不可拥有的单位/建筑（保留原始 rules 供证据弹层查验，不参与战斗属性编码） */
  rulesUnowned?: true;
  eco: DatEco[];
  idx: number | null;
  linked: 'auto' | 'manual';
}
export interface DatConditionalEntry extends DatEntry {
  condition: DatCondition;
}
export interface DatFresh {
  ok: boolean | null;
  dat: unknown[];
  text: number[];
}
export interface DatCiv {
  dat: boolean;
  bonus: DatEntry[];
  conditional?: DatConditionalEntry[];
  team: { combat: boolean; rules: DatRule[]; eco: DatEco[] };
  fresh: Record<string, DatFresh>;
}
export interface DatTech {
  id: number;
  combat: boolean;
  rules: DatRule[];
  eco: DatEco[];
  /** .dat 乘法抵消残差清除后无剩余规则/经济命中的显式排除单位 ID（仅非空时存在） */
  excluded?: number[];
}
export interface DatGenericReqMarker {
  tech: number;
  civs: string[];
  buildings: number[];
  age: number;
}
export interface DatGeneric {
  tech: number;
  name: string;
  age: number;
  req: string[];
  any: boolean;
  civs?: string[];
  reqMarkers?: DatGenericReqMarker[];
  rules: DatRule[];
}
/** #24 结构化训练费用折扣（scripts/effects_build.py cost_discounts）：tiers 为该时代的累计乘数，由 .dat 费用效果算出 */
export interface DatCostGroup {
  units: number[];
  res: string[];
  tiers: Record<string, number>;
}
export interface DatCostDiscount {
  idx: number | null;
  techs: number[];
  groups: DatCostGroup[];
  /** 加成文本里的百分比（只用于对账，不是乘数） */
  text: Record<string, number> | null;
  /** 生成器的整条对账结果。运行时按 costPolicy 分组决定，不拿这个总开关一刀切。 */
  ok: boolean;
}
export interface DatBallistics {
  units: number[];
  chargeOnly: number[];
  buildings: number[];
}
export interface DatProjectileScope {
  units: number[];
  buildings: number[];
}
export interface DatProjectilePassThroughScope extends DatProjectileScope {
  /** Issue 1919：固定 DAT 科技效果属性 119 规范化穿透伤害倍率（严格正有限数，如烟火之术 0.15、突袭 0.3）。 */
  ratio: number;
}
export interface DatProjectileGuidanceScope extends DatProjectileScope {
  tracking: boolean;
  speed: boolean;
  unitSpeedDeltas?: Readonly<Record<string, number>>;
  buildingSpeedDeltas?: Readonly<Record<string, number>>;
}
export interface DatFile {
  costDiscounts: Record<string, DatCostDiscount[]>;
  meta: { newIds: number[]; sources: { id: string; repo: string; commit: string; file: string; patch: string; use: string }[] };
  techs: Record<string, DatTech>;
  civs: Record<string, DatCiv>;
  generic: DatGeneric[];
  ballistics?: DatBallistics;
  projectilePoison?: Record<string, DatProjectileScope>;
  projectilePassThrough?: Record<string, DatProjectilePassThroughScope>;
  projectileGuidance?: Record<string, DatProjectileGuidanceScope>;
  civProjectileGuidance?: Record<string, Readonly<Record<string, number>>>;
  combatAbilityBase?: Record<string, number>;
  treeDisabled?: Readonly<Record<string, readonly number[]>>;
  treeEnabled?: Readonly<Record<string, readonly number[]>>;
}
const rawDat = raw as unknown as DatFile;
let datTechsVersion = 0;
export const getDatTechsVersion = (): number => datTechsVersion;
// Use enumerable accessors rather than a Proxy so structuredClone(DAT) remains supported.
for (const key of Object.keys(rawDat.techs)) {
  let current = rawDat.techs[key]!;
  Object.defineProperty(rawDat.techs, key, {
    enumerable: true,
    configurable: true,
    get() {
      return current;
    },
    set(value: DatTech) {
      datTechsVersion++;
      current = value;
    },
  });
}
export const DAT = rawDat;

const NUM = new Set(['hp', 'atk', 'ma', 'pa', 'rng', 'spd', 'los', 'acc', 'minr', 'gar', 'bt', 'barm']);
/** dat 效果 → 模拟器 Effect。armc 按生成表里的类别名加减护甲，不把它解释成另一种属性。 */
export function toEffects(fx: readonly DatFx[]): Effect[] {
  const out: Effect[] = [];
  fx.forEach((f) => {
    if (f.s === 'rof') out.push(f.m !== undefined ? { s: 'rof', v: f.v, m: f.m } : { s: 'rof', v: f.v });
    else if (f.s === 'bonus' && f.vs) out.push(f.op === 'mul' ? { s: 'bonus', vs: f.vs, v: f.v, op: 'mul' } : { s: 'bonus', vs: f.vs, v: f.v });
    else if (f.s === 'armc' && f.vs) out.push(f.op === 'mul' ? { s: 'armc', vs: f.vs, v: f.v, op: 'mul' } : { s: 'armc', vs: f.vs, v: f.v });
    else if (NUM.has(f.s)) out.push({ s: f.s as Exclude<NumStat, 'rof'>, op: f.op ?? 'add', v: f.v } as Effect);
  });
  return out;
}

/** 按原 .dat 顺序提取属性 24（额外伤害减免）命令；严格白名单校验 op 与有限数值，未知 op 不静默回退为 add。 */
export function extractBonusDamageResistanceEffects(eco: readonly DatEco[] | undefined, unitId: number): Effect[] {
  if (!eco?.length) return [];
  const out: Effect[] = [];
  for (const item of eco) {
    if (
      item.a === 24 &&
      item.t?.includes(unitId) &&
      (item.op === 'add' || item.op === 'mul' || item.op === 'set') &&
      typeof item.v === 'number' &&
      Number.isFinite(item.v)
    ) {
      out.push({ s: 'bdr', op: item.op, v: item.v });
    }
  }
  return out;
}

/** 共享属性 24（额外伤害减免）折叠纯函数：按原 .dat 顺序叠加 set/add/mul。 */
export function applyBonusDamageResistanceEco(baseBdr: number, eco: readonly DatEco[] | undefined, unitId: number): number {
  let bdr = baseBdr;
  for (const effect of extractBonusDamageResistanceEffects(eco, unitId)) {
    if (effect.s === 'bdr') bdr = applyEffectValue(bdr, effect.op, effect.v);
  }
  return bdr;
}

/** 按原 .dat 顺序提取属性 109（生命回复，单位 HP/游戏分钟）命令；严格白名单校验 op 与有限数值，未知 op 不静默回退为 add。 */
export function extractRegenPerMinEffects(eco: readonly DatEco[] | undefined, targetId: number): Effect[] {
  if (!eco?.length) return [];
  const out: Effect[] = [];
  for (const item of eco) {
    if (
      item.a === 109 &&
      item.t?.includes(targetId) &&
      (item.op === 'add' || item.op === 'mul' || item.op === 'set') &&
      typeof item.v === 'number' &&
      Number.isFinite(item.v)
    ) {
      out.push({ s: 'regenPerMin', op: item.op, v: item.v });
    }
  }
  return out;
}

/** 按原 .dat 顺序提取属性 63（combatAbility）命令；严格白名单校验 op 与有限数值，未知 op 不静默回退为 add。 */
export function extractCombatAbilityEffects(eco: readonly DatEco[] | undefined, unitId: number): Effect[] {
  if (!eco?.length) return [];
  const out: Effect[] = [];
  for (const item of eco) {
    if (
      item.a === 63 &&
      item.t?.includes(unitId) &&
      (item.op === 'add' || item.op === 'mul' || item.op === 'set') &&
      typeof item.v === 'number' &&
      Number.isFinite(item.v)
    ) {
      out.push({ s: 'ca', op: item.op, v: item.v });
    }
  }
  return out;
}

/** 共享属性 63（combatAbility）折叠纯函数：按 Genie 整数算术 set/add/mul 顺序叠加（绝不用按位 OR 替代 add），供 effects.ts 与 issue 1367 共用。 */
export function applyCombatAbilityEco(baseCa: number, eco: readonly DatEco[] | undefined, unitId: number): number {
  let ca = baseCa;
  for (const effect of extractCombatAbilityEffects(eco, unitId)) {
    if (effect.s === 'ca') ca = applyEffectValue(ca, effect.op, effect.v);
  }
  return ca;
}

export interface FriendlyFireDamageInfo {
  /** 目录基础受击友伤倍率（缺省 1；掷弹兵 1911 为 0.5） */
  readonly base: number;
  /** 按原 .dat 顺序折叠生效文明加成与已选科技后的最终倍率（夹紧 >= 0） */
  readonly effective: number;
  /** 是否存在来自文明加成的友伤减免（如女真 Tech[1009] 对 12 军事大类 ×0.5） */
  readonly civReduced: boolean;
  /** 文明加成带来的净乘数（无减免为 1；女真军事单位为 0.5） */
  readonly civFactor: number;
}

function applyFriendlyFireEco(baseVal: number, eco: readonly DatEco[] | undefined, unitId: number): number {
  let val = baseVal;
  if (!eco?.length) return val;
  for (const item of eco) {
    if (
      item.a === 119 &&
      item.t?.includes(unitId) &&
      (item.op === 'set' || item.op === 'add' || item.op === 'mul') &&
      typeof item.v === 'number' &&
      Number.isFinite(item.v)
    ) {
      val = applyEffectValue(val, item.op, item.v);
    }
  }
  return val;
}

/** issue 2022：纯 .dat 驱动的受击友军误伤倍率（属性 119）折叠纯函数，零硬编码文明/单位 ID。 */
export function resolveFriendlyFireDamage(
  unit: Pick<Unit, 'id' | 'friendlyFireDamage'>,
  civ: string,
  age: number,
  selTechs: readonly Pick<Tech, 'en'>[],
  dat: Pick<DatFile, 'civs' | 'techs'> = DAT,
): FriendlyFireDamageInfo {
  const base =
    typeof unit.friendlyFireDamage === 'number' && Number.isFinite(unit.friendlyFireDamage) && unit.friendlyFireDamage >= 0
      ? unit.friendlyFireDamage
      : 1;
  const selEn = new Set(selTechs.map((t) => t.en));
  let afterCiv = base;
  for (const entry of dat.civs[civ]?.bonus ?? []) {
    if (entry.age <= age && (!entry.req.length || entry.req.every((reqEn) => selEn.has(reqEn)))) {
      afterCiv = applyFriendlyFireEco(afterCiv, entry.eco, unit.id);
    }
  }
  let val = afterCiv;
  for (const tech of selTechs) {
    val = applyFriendlyFireEco(val, dat.techs[tech.en]?.eco, unit.id);
  }
  const safeAfterCiv = Number.isFinite(afterCiv) ? Math.max(0, afterCiv) : base;
  const effective = Number.isFinite(val) ? Math.max(0, val) : base;
  const civReduced = safeAfterCiv < base - 1e-9;
  const civFactor = base > 1e-9 ? safeAfterCiv / base : 1;
  return { base, effective, civReduced, civFactor };
}

export interface CivElevationModifiersInfo {
  /** res 211：高打低额外伤害倍率加算（常规 0，鞑靼 +0.25） */
  readonly highAttackBonus: number;
  /** res 212：低打高额外伤害倍率加算（当前全 56 国 0） */
  readonly lowAttackBonus: number;
  /** res 272：低地受高地攻击承伤倍率加算（当前全 56 国 0） */
  readonly highDefenseMod: number;
  /** res 273：高地受低地攻击承伤倍率加算（常规 0，格鲁吉亚 -0.15） */
  readonly lowDefenseMod: number;
  readonly hasAny: boolean;
}

function applyElevationEco(
  acc: { r211: number; r212: number; r272: number; r273: number },
  eco: readonly DatEco[] | undefined,
): void {
  if (!eco?.length) return;
  for (const item of eco) {
    if ((item.op !== 'set' && item.op !== 'add' && item.op !== 'mul') || typeof item.v !== 'number' || !Number.isFinite(item.v)) continue;
    if (item.res === 211) acc.r211 = applyEffectValue(acc.r211, item.op, item.v);
    else if (item.res === 212) acc.r212 = applyEffectValue(acc.r212, item.op, item.v);
    else if (item.res === 272) acc.r272 = applyEffectValue(acc.r272, item.op, item.v);
    else if (item.res === 273) acc.r273 = applyEffectValue(acc.r273, item.op, item.v);
  }
}

/** issue 2047：纯 .dat 驱动的文明高地坡度攻防修饰（res 211/212/272/273）折叠纯函数，零硬编码文明名。 */
export function resolveCivElevationModifiers(
  civ: string,
  age: number,
  selTechs: readonly Pick<Tech, 'en'>[] = [],
  dat: Pick<DatFile, 'civs' | 'techs'> = DAT,
): CivElevationModifiersInfo {
  const acc = { r211: 0, r212: 0, r272: 0, r273: 0 };
  const selEn = new Set(selTechs.map((t) => t.en));
  for (const entry of dat.civs[civ]?.bonus ?? []) {
    if (entry.age <= age && (!entry.req.length || entry.req.every((reqEn) => selEn.has(reqEn)))) {
      applyElevationEco(acc, entry.eco);
    }
  }
  for (const tech of selTechs) {
    applyElevationEco(acc, dat.techs[tech.en]?.eco);
  }
  const clean = (n: number) => (Number.isFinite(n) ? n : 0);
  const highAttackBonus = clean(acc.r211);
  const lowAttackBonus = clean(acc.r212);
  const highDefenseMod = clean(acc.r272);
  const lowDefenseMod = clean(acc.r273);
  const hasAny =
    Math.abs(highAttackBonus) > 1e-9 ||
    Math.abs(lowAttackBonus) > 1e-9 ||
    Math.abs(highDefenseMod) > 1e-9 ||
    Math.abs(lowDefenseMod) > 1e-9;
  return { highAttackBonus, lowAttackBonus, highDefenseMod, lowDefenseMod, hasAny };
}
export const idPred = (ids: readonly number[]) => {
  const s = new Set(ids);
  return (x: { id: number }) => s.has(x.id);
};

const ECO_ATTR: Record<number, string> = {
  10: '信仰恢复时间',
  13: '工作效率',
  14: '携带量',
  100: '造价',
  101: '生产时间',
  103: '食物造价',
  104: '木材造价',
  105: '黄金造价',
  106: '石料造价',
  102: '箭矢数',
  107: '箭矢数',
  22: '溅射半径',
  115: '溅射伤害',
  24: '受到的克制伤害',
  108: '驻扎回血',
  109: '每分钟回血',
  110: '人口空间',
  63: '特殊能力标记',
  59: '最大充能',
  60: '充能速率',
  61: '充能触发事件',
  62: '充能类型',
  118: '近战伤害反弹',
  119: '友军误伤伤害',
};
const CLS_ZH: Record<number, string> = {
  0: '弓兵类',
  2: '贸易船',
  3: '建筑',
  4: '村民',
  6: '步兵',
  12: '骑兵',
  13: '攻城武器',
  18: '僧侣',
  20: '运输船',
  21: '渔船',
  22: '战船',
  23: '征服者',
  27: '城墙',
  35: '冲车',
  36: '骑射手',
  39: '城门',
  43: '携圣物僧侣',
  44: '大象弓手',
  47: '侦察骑兵',
  51: '攻城武器',
  52: '塔',
  53: '战船',
  54: '军事单位',
  55: '攻城武器',
};
const signed = (x: number) => (x > 0 ? '+' : '') + (Math.round(x * 100) / 100).toString();
const pct = (x: number) => signed(Math.round(x * 1000) / 10) + '%';
/** 经济项 → 一行结构化文本；nameOf 提供单位/建筑中文名 */
export function ecoText(x: DatEco, nameOf: (id: number) => string | undefined): string {
  if (x.tech) {
    const what = x.what ?? '';
    if (x.op === 'set') return `科技「${x.tech}」${what} = ${x.v}`;
    // 101/103：c=2 为乘法，显示乘号与倍率；研究时间的加法才带「秒」
    if (x.op === 'mul') return `科技「${x.tech}」${what} ×${x.v}`;
    return `科技「${x.tech}」${what} ${what === '研究时间' ? `${signed(x.v)} 秒` : signed(x.v)}`;
  }
  if (x.res !== undefined) {
    const n = x.name && !x.name.startsWith('资源') ? x.name : `游戏资源 #${x.res}`;
    if ((x.op === 'dep-add' || x.op === 'dep-set') && x.depRes !== undefined) {
      const verb = x.op === 'dep-add' ? '增加' : '按来源重设';
      return `${n}${verb}：依赖资源 #${x.depRes} × ${x.v}`;
    }
    return `${n} ${x.op === 'mul' ? '×' + x.v : x.op === 'set' ? '= ' + x.v : signed(x.v)}`;
  }
  const who =
    x.unit !== null && x.unit !== undefined
      ? (nameOf(x.unit) ?? `单位 #${x.unit}`)
      : x.cls !== null && x.cls !== undefined
        ? (CLS_ZH[x.cls] ?? `类别 ${x.cls}`)
        : '';
  const attr = ECO_ATTR[x.a ?? -1] ?? `属性 ${x.a}`;
  if (x.a === 110 && x.op === 'set' && Number.isFinite(x.v) && x.v < 0) {
    const absV = Math.round(Math.abs(x.v) * 1000) / 1000;
    return `${who ? `${who} ` : ''}每名占 ${absV} 人口`;
  }
  if (x.op === 'mul' && x.byAge && x.byAge.length > 1) {
    const ps = x.byAge.map((v) => Math.round((v - 1) * 1000) / 10);
    const same = ps.every((p) => p >= 0) || ps.every((p) => p < 0);
    const body = same ? ps.map((p) => String(Math.abs(p))).join('/') : ps.map((p) => (p > 0 ? '+' : '') + p).join('/');
    const sign = same ? (ps[0]! >= 0 ? '+' : '-') : '';
    return `${who} ${attr} ${sign}${body}%`;
  }
  if (x.op === 'mul') return `${who} ${attr} ${pct(x.v - 1)}`;
  if (x.op === 'set') return `${who} ${attr} = ${x.v}`;
  return `${who} ${attr} ${signed(x.v)}`;
}
