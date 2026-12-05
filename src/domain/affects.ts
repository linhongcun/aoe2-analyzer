/**
 * 科技“作用对象”：直接复用单位/建筑模拟器的效果表与判定（单一事实来源）。
 */
import { BUILDING_EFFECTS } from './buildingSim';
import { BUILDING_TYPE_ZH } from './buildings';
import { GENERIC_FX, TECH_EFFECTS } from './effects';
import { linkify, type Linker } from './linker';
import type { Building, Effect, Tech, Unit } from './types';
import { hasCls, isArcher, isInf, isMounted } from './unitClass';

const STAT_ZH: Record<string, [string, string]> = {
  hp: ['生命值', 'hp'],
  atk: ['攻击', 'atk'],
  ma: ['近战护甲', 'marm'],
  pa: ['穿刺护甲', 'parm'],
  rng: ['射程', 'range'],
  spd: ['移动速度', 'speed'],
  los: ['视野', ''],
  acc: ['准确度', ''],
  minr: ['最小射程', ''],
  gar: ['驻扎容量', ''],
  bt: ['建造时间', 'time'],
  barm: ['建筑护甲', ''],
  rof: ['攻击速度', 'rof'],
};
export interface EffectPart {
  icon: string;
  text: string;
}
const pct = (x: number) => `${Math.round(x * 100)}%`;
/** Genie 护甲类别 39 正式中文名（Issue 1445：由误标「村民」正名为「骑乘减伤」）。 */
export const MOUNTED_REDUCTION_CLASS = '骑乘减伤';
/** 护甲类别 39（骑乘减伤）与埃塞俄比亚「龙脉（574）」减伤机制精简说明（Issue 1445）。 */
export const ARMC_CLASS_NOTE =
  '「骑乘减伤」基础护甲为 -3，与骑乘单位自带的 -3 同类攻击相互抵消；研究龙脉使该护甲 +3 至 0 后，受带此攻击的骑乘单位命中时伤害 -3（总伤害最低仍为 1）。';
export function effectParts(ef: readonly Effect[]): EffectPart[] {
  return ef.map((e) => {
    if (e.s === 'bonus')
      return { icon: '', text: e.op === 'mul' ? `对 ${e.vs} 加成伤害 ${e.v >= 1 ? '+' : ''}${pct(e.v - 1)}` : `对 ${e.vs} 加成 ${e.v > 0 ? '+' : ''}${e.v}` };
    if (e.s === 'armc') return { icon: '', text: `护甲类别「${e.vs}」${e.v > 0 ? '+' : ''}${e.v}` };
    if (e.s === 'ca') {
      const op = e.op ?? 'add';
      if (op === 'add' && e.v === 1) return { icon: '', text: '攻击无视护甲' };
      if (op === 'set') return { icon: '', text: `特殊能力标记 → ${e.v}` };
      if (op === 'mul') return { icon: '', text: `特殊能力标记 ×${e.v}` };
      return { icon: '', text: `特殊能力标记 ${e.v > 0 ? '+' : ''}${e.v}` };
    }
    if (e.s === 'bdr') {
      const op = e.op ?? 'add';
      const pct1 = (x: number) => `${Number((Math.abs(x) * 100).toFixed(1))}%`;
      if (op === 'set' && e.v > 0) return { icon: '', text: `受到的额外伤害 -${pct1(Math.min(1, e.v))}` };
      if (op === 'set') return { icon: '', text: `额外伤害减免 → ${Number((e.v * 100).toFixed(1))}%` };
      if (op === 'mul') return { icon: '', text: `额外伤害减免 ×${Number(e.v.toFixed(2))}` };
      if (e.v === 0) return { icon: '', text: '额外伤害减免 0%' };
      return { icon: '', text: `额外伤害减免 ${e.v > 0 ? '+' : '-'}${pct1(e.v)}` };
    }
    if (e.s === 'regenPerMin') {
      const op = e.op ?? 'add';
      const v = Number(e.v.toFixed(2));
      if (op === 'set') return { icon: '', text: `生命回复 → ${v} HP/游戏分钟` };
      if (op === 'mul') return { icon: '', text: `生命回复 ×${v}` };
      if (v === 0) return { icon: '', text: '生命回复 0 HP/游戏分钟' };
      return { icon: '', text: `生命回复 ${v > 0 ? '+' : '-'}${Math.abs(v)} HP/游戏分钟` };
    }
    const [n, icon] = STAT_ZH[e.s] ?? [e.s, ''];
    if (e.s === 'rof') return { icon, text: `${n} +${pct(e.v)}` };
    if (e.s === 'bt' && 'op' in e && e.op === 'mul') return { icon, text: `建造速度 +${pct(1 / e.v - 1)}` };
    if ('op' in e && e.op === 'mul') return { icon, text: `${n} ${e.v >= 1 ? '+' : ''}${pct(e.v - 1)}` };
    if ('op' in e && e.op === 'set') return { icon, text: `${n} → ${e.v}` };
    return { icon, text: `${n} ${e.v > 0 ? '+' : ''}${e.v}` };
  });
}
export const effectKey = (ef: readonly Effect[]) =>
  effectParts(ef)
    .map((p) => p.text)
    .join('，');

export function unitGroup(u: Unit): string {
  if (hasCls(u, 16)) return '船只';
  if (hasCls(u, 20)) return '攻城';
  if (isArcher(u)) return '弓兵';
  if (isMounted(u)) return '骑兵';
  if (isInf(u)) return '步兵';
  return '其他';
}
const GROUP_ORDER = ['步兵', '骑兵', '弓兵', '攻城', '船只', '其他', ...Object.values(BUILDING_TYPE_ZH).map((x) => x + '建筑')];

export interface AffectRow {
  effect: string;
  parts: EffectPart[];
  units: Unit[];
  buildings: Building[];
}
export interface AffectGroup {
  group: string;
  rows: AffectRow[];
}

/** 编码了数值的作用对象（与模拟器相同的判定）；按类别、相同效果合并 */
export function techAffects(t: Tech, units: readonly Unit[], buildings: readonly Building[]): AffectGroup[] {
  const G = new Map<string, Map<string, AffectRow>>();
  const add = (g: string, ef: Effect[], u?: Unit, b?: Building) => {
    const parts =
      t.id === 437
        ? ef.map((e) => (e.s === 'rof' ? { icon: 'rof', text: `攻击间隔约 ×${Number((1 / (1 + e.v)).toFixed(5))}（v:${e.v}）` } : effectParts([e])[0]!))
        : effectParts(ef);
    const k = t.id === 437 ? JSON.stringify(ef) : effectKey(ef);
    const m = G.get(g) ?? new Map<string, AffectRow>();
    G.set(g, m);
    const r = m.get(k) ?? { effect: parts.map((p) => p.text).join('，'), parts, units: [], buildings: [] };
    m.set(k, r);
    if (u) r.units.push(u);
    if (b) r.buildings.push(b);
  };
  const ur = TECH_EFFECTS[t.en];
  if (ur)
    units.forEach((u) => {
      const ef = ur.filter(([f]) => f(u)).flatMap((x) => x[1]);
      if (ef.length) add(unitGroup(u), ef, u);
    });
  const br = BUILDING_EFFECTS[t.en];
  if (br)
    buildings.forEach((b) => {
      const ef = br.filter(([f]) => f(b)).flatMap((x) => x[1]);
      if (ef.length) add(BUILDING_TYPE_ZH[b.type] + '建筑', ef, undefined, b);
    });
  // .dat 组合触发的隐藏科技（如 Thalassocracy + Fletching → 巨港；Arrowslits + Keep；仅依赖本科技的建筑条件规则直接归入建筑分组）
  GENERIC_FX.filter((g) => g.req.includes(t.en)).forEach((g) => {
    const others = g.req.filter((r) => r !== t.en);
    if (!others.length) {
      if (g.b) buildings.forEach((b) => g.pred(b) && add(BUILDING_TYPE_ZH[b.type] + '建筑', g.fx, undefined, b));
      else units.forEach((u) => g.pred(u) && add(unitGroup(u), g.fx, u));
      return;
    }
    const label = '组合触发（需 ' + others.join(' + ') + '）';
    if (g.b) buildings.forEach((b) => g.pred(b) && add(label, g.fx, undefined, b));
    else units.forEach((u) => g.pred(u) && add(label, g.fx, u));
  });
  return [...G.entries()].sort((a, b) => GROUP_ORDER.indexOf(a[0]) - GROUP_ORDER.indexOf(b[0])).map(([group, m]) => ({ group, rows: [...m.values()] }));
}

/** 文本推断：说明文字中提到的单位/建筑（不计入数值） */
export function textMentions(t: Tech, L: Linker, unitById: Record<number, Unit>, buildingById: Record<number, Building>) {
  const us = new Map<number, Unit>(),
    bs = new Map<number, Building>();
  linkify(t.desc, L).forEach((s) => {
    if (!s.href) return;
    if (s.kind === 'unit') {
      const u = unitById[+s.href.replace(/\D/g, '')];
      if (u) us.set(u.id, u);
    }
    if (s.kind === 'building') {
      const b = buildingById[+s.href.replace(/\D/g, '')];
      if (b) bs.set(b.id, b);
    }
  });
  return { units: [...us.values()], buildings: [...bs.values()] };
}
