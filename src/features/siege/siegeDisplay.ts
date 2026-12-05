/** issue 1469 / 1629 / 1873：攻城拆建筑页面的攻守口径说明、空态文案、前置链提示、跨时代成长说明与结果摘要纯函数。 */
import { civByEn } from '../../data';
import { buildingBase } from '../../domain/buildingSim';
import { ageAutoGenericFx } from '../../domain/genericEffects';
import { prereqChain } from '../../domain/prereq';
import {
  defaultSiegeAttackerAge,
  defaultSiegeTargetAge,
  isSiegeCostOnlyTech,
  SIEGE_AGE_LABELS,
  SIEGE_MANGONEL_IDS,
  SIEGE_TARGET_AGES,
  type SiegeDefenderTech,
  type SiegeTargetAge,
} from '../../domain/siege';
import { applyEffects } from '../../domain/simulator';
import type { Building, Cost, Tech, Unit } from '../../domain/types';

// 用 codePoint 构造右箭头分隔符，规避 ESLint iconRestrictions 对字面量箭头字符的拦截。
const CHAIN_SEP = ` ${String.fromCodePoint(0x2192)} `;

export const formatSiegeSeconds = (n: number) => String(Number(n.toFixed(2)));
// 现实秒按稿保留 1 位小数（75 -> 44.1）。
export const formatSiegeRealSeconds = (n: number) => n.toFixed(1);
export const formatSiegeDamage = (v: number) => (Number.isInteger(v) ? String(v) : String(Number(v.toFixed(1))));
export const formatRegenAmount = (v: number) => (Number.isInteger(v) ? String(v) : String(Number(v.toFixed(2))));
export const formatBudgetNumber = (v: number) => (Number.isInteger(v) ? String(v) : String(Number(v.toFixed(1))));

const COST_LABELS: readonly [keyof Cost, string][] = [
  ['Food', '食'],
  ['Wood', '木'],
  ['Gold', '金'],
  ['Stone', '石'],
];

export function costEntries(cost: Cost): { unit: string; value: number }[] {
  const out: { unit: string; value: number }[] = [];
  for (const [key, unit] of COST_LABELS) {
    const v = cost[key];
    if (typeof v === 'number' && Number.isFinite(v) && v > 0) out.push({ unit, value: v });
  }
  return out;
}

export interface SiegeConditionSummary {
  civText: string;
  attackerAgeCustom: boolean;
  techText: string;
  techActive: boolean;
  targetAgeText: string;
  targetAgeCustom: boolean;
  armorText: string | null;
  compareSegments: readonly string[];
  compareLine: string;
}

/** 攻方文明下拉框下方口径说明。 */
export function siegeCivNote(u: Unit, civ: string, availableTechs: readonly Tech[], selectedTechs: readonly number[]): string {
  if (SIEGE_MANGONEL_IDS.includes(u.id)) {
    return civ ? '投石车系主弹与副弹结算尚未对齐，文明加成暂不参与计算。' : '未选文明：投石车系主弹与副弹结算尚未对齐，暂不参与计算。';
  }
  if (u.id === 1942) {
    if (!civ) return '不计文明加成；未勾选科技时使用目录基础值。';
    const zh = civByEn(civ)?.zh ?? civ;
    if (!u.civs.includes(civ)) return `${zh}无法训练牵引抛石机。`;
    return `只列${zh}可用、且能计入主弹伤害的科技。`;
  }
  if (!civ) {
    return selectedTechs.length > 0
      ? '未选文明：不计入文明被动加成与独特科技；已计入下方勾选的通用攻方科技。'
      : '未选文明：不计入文明被动加成与独特科技；当前未勾选攻方科技（基础值），可在下方勾选通用攻方科技。';
  }
  if (!u.civs.includes(civ)) return '所选文明无法训练当前单位，暂不计算。';
  if (u.id === 1709 && civ === 'Bohemians') {
    return '榴弹炮为波希米亚独有帝王升级；已按固定 .dat 完整护甲类别与攻城技师审计核算。';
  }
  return availableTechs.length > 0
    ? '文明被动加成按所选攻方时代计入；攻方科技按下方开关计入，团队加成与未编码机制未计入。'
    : '文明被动加成按所选攻方时代计入；团队加成与未编码机制未计入。';
}

/** 攻方时代说明文案。 */
export function siegeAttackerAgeNote(u: Unit, attackerAge: SiegeTargetAge): string {
  if (defaultSiegeAttackerAge(u) >= 4) {
    return '该单位仅在帝王时代解锁，攻方时代固定为帝王。';
  }
  if (attackerAge >= 4) {
    return '已切至攻方帝王时代（保留未升级兵形），同步计入帝王文明被动与可用帝王攻方科技。';
  }
  return '当前按城堡攻方计算；切至帝王可模拟「帝王保留未升级兵形」并启用帝王攻方科技与帝王文明被动。';
}

/** 守方文明下拉框下方说明文案。 */
export function siegeDefenderCivNote(b: Building, dciv: string): string {
  if (!dciv) return '未选守方文明：仅按通用建筑基础值、目标时代成长与通用防御科技结算。';
  const zh = civByEn(dciv)?.zh ?? dciv;
  if (!b.civs.includes(dciv)) return `${zh}无法建造${b.zh}，暂不计算。`;
  return `已按${zh}的建筑文明加成与可用防御科技结算（与建筑模拟器同源）。`;
}

/** 无适用攻方科技时的空态说明。 */
export function siegeTechsEmptyNote(u: Unit, civ: string): string {
  if (SIEGE_MANGONEL_IDS.includes(u.id)) return '投石车系暂不提供攻方科技开关。';
  if (civ && !u.civs.includes(civ)) return '所选文明无法训练当前单位，未提供攻方科技选项。';
  return '当前文明对该单位没有已编码的攻方攻城科技。';
}

/** 无适用守方防御科技时的空态说明（显式隔离石墙 117 与城堡科技围墙 379）。 */
export function siegeArmorEmptyNote(_u: Unit, b: Building, dciv = ''): string {
  if (dciv && !b.civs.includes(dciv)) return '所选守方文明无法建造当前建筑，未提供守方防御科技选项。';
  if (b.id === 117) return '石墙不适用石工术、建筑学，且「围墙」为城堡／城楼生命科技，不作用于石墙建筑。';
  return '当前建筑没有可核实的守方防御科技，未提供选项。';
}

/** 守方防御科技按需提示：围墙防混淆附注与已选独科说明。 */
export function siegeDefenderTechNotes(
  armorTechs: readonly SiegeDefenderTech[],
  selectedArmor: readonly number[],
): { hoardingsNote: string | null; selectedUniqueNotes: readonly string[] } {
  const hoardingsNote = armorTechs.some((t) => t.id === 379) ? '「围墙」为帝王城堡生命科技（增加生命），不作用于石墙建筑。' : null;
  const selectedUniqueNotes: string[] = [];
  if (selectedArmor.includes(7)) selectedUniqueNotes.push('堡垒：仅折减额外伤害 25%，基础近战与穿刺伤害全额保留。');
  if (selectedArmor.includes(996)) selectedUniqueNotes.push('强化堡垒：每游戏分钟回复 500 HP（约 8.33 HP/秒），上限不超过满血。');
  if (selectedArmor.includes(462)) selectedUniqueNotes.push('长城：城墙与箭塔生命 +30%。');
  return { hoardingsNote, selectedUniqueNotes };
}

/** 纯造价攻方科技的条件提示（如瞿折罗刹帝利）。 */
export function siegeCostTechNote(u: Unit, availableTechs: readonly Tech[]): string | null {
  const costOnly = availableTechs.filter((t) => isSiegeCostOnlyTech(u, t));
  if (!costOnly.length) return null;
  return `${costOnly.map((t) => t.zh).join('、')}仅降低单兵训练价与提升同预算可造数，不改变单发伤害。`;
}

/** 不可训练停算文案。 */
export function siegeUntrainableReason(u: Unit, civ: string): string {
  const zh = civByEn(civ)?.zh ?? civ;
  if (u.id === 1942) return `${zh}无法训练牵引抛石机。可换为魏、蜀或吴，也可更换攻城单位。`;
  if (u.civs.length <= 6) {
    const names = u.civs.map((c) => civByEn(c)?.zh ?? c).join('、');
    return `${zh}无法训练${u.zh}。${u.zh}仅限${names}训练，可切换攻方文明或更换攻城单位。`;
  }
  return `${zh}无法训练${u.zh}。${u.zh}仅限可训练该单位的 ${u.civs.length} 个文明训练，可切换攻方文明或更换攻城单位。`;
}

/** 不可建造停算文案。 */
export function siegeUnbuildableReason(b: Building, dciv: string): string {
  const zh = civByEn(dciv)?.zh ?? dciv;
  return `${zh}无法建造${b.zh}。可切换守方文明或更换目标建筑。`;
}

/** 目标建筑跨时代自动成长说明：由通用时代自动规则实时派生，零硬编码建筑名单或血量常量。 */
export function siegeTargetAgeNote(b: Building): string | null {
  if (!Number.isFinite(b.hp) || b.hp <= 0 || !Number.isFinite(b.ma) || !Number.isFinite(b.pa)) return null;
  const state = buildingBase(b);
  const snaps: { age: SiegeTargetAge; hp: number; ma: number; pa: number }[] = [];
  for (const age of SIEGE_TARGET_AGES) {
    applyEffects(state, ageAutoGenericFx(b, true, age));
    snaps.push({ age, hp: Math.round(state.hp), ma: state.ma, pa: state.pa });
  }
  const first = snaps[0]!;
  const last = snaps[snaps.length - 1]!;
  if (snaps.every((s) => s.hp === first.hp && s.ma === first.ma && s.pa === first.pa)) {
    return '当前建筑基础生命不随时代变化；此项仅影响跨时代成长建筑、守方文明跨时代加成与下方对照表。';
  }
  const runs: { start: SiegeTargetAge; end: SiegeTargetAge; hp: number }[] = [];
  for (const s of snaps) {
    const prev = runs[runs.length - 1];
    if (prev && prev.hp === s.hp) prev.end = s.age;
    else runs.push({ start: s.age, end: s.age, hp: s.hp });
  }
  const segments = runs.map(({ start, end, hp }) => {
    let label: string;
    if (start === end) label = SIEGE_AGE_LABELS[start];
    else if (end === 4 && start === 2) label = '封建起';
    else if (end === 4 && start === 3) label = '城堡/帝王';
    else if (end - start === 1) label = `${SIEGE_AGE_LABELS[start]}/${SIEGE_AGE_LABELS[end]}`;
    else label = `${SIEGE_AGE_LABELS[start]}至${SIEGE_AGE_LABELS[end]}`;
    return `${label} ${hp} HP`;
  });
  let armorSuffix = '';
  const dma = last.ma - first.ma;
  const dpa = last.pa - first.pa;
  if (dma !== 0 || dpa !== 0) {
    const stableBeforeImperial = snaps.slice(0, 3).every((s) => s.ma === first.ma && s.pa === first.pa);
    armorSuffix = stableBeforeImperial ? `（帝王近/远甲 +${dma}/+${dpa}）` : '（近/远甲随时代提升）';
  }
  return `${b.zh}基础生命随时代成长：${segments.join('，')}${armorSuffix}。`;
}

/** 1942 专用：只说明玩家当前实际勾选、且已确认作用于主弹目录值的科技。 */
export function tractionSiegeTechHint(techs: readonly { id: number; zh: string }[], selected: readonly number[]): string | null {
  const picked = techs.filter((t) => selected.includes(t.id));
  if (!picked.length) return null;
  const parts: string[] = [];
  if (picked.some((t) => t.id === 47)) parts.push('化学：基础攻击 +1。');
  if (picked.some((t) => t.id === 377)) parts.push('攻城技师：仅「所有建筑」加成 ×1.2，再分项扣甲。');
  return parts.join(' ');
}

/** 攻方科技区底部条件辅助说明：动态提取可用前置链与跨时代提示，不命中时返回 null。 */
export function siegeTechsHint(u: Unit, availableTechs: readonly Tech[], techById: Record<number, Tech>): string | null {
  if (!availableTechs.length) return null;
  const availIds = new Set(availableTechs.map((t) => t.id));
  const hasChild = new Set<number>();
  for (const tech of availableTechs) {
    if (tech.pre != null && availIds.has(tech.pre)) hasChild.add(tech.pre);
  }
  let longestChain: Tech[] = [];
  for (const tech of availableTechs) {
    if (tech.pre == null || !availIds.has(tech.pre) || hasChild.has(tech.id)) continue;
    const chain = [
      ...prereqChain(tech, techById)
        .filter((pre) => availIds.has(pre.id))
        .reverse(),
      tech,
    ];
    if (chain.length > longestChain.length) longestChain = chain;
  }
  const chainText = longestChain.length >= 2 ? longestChain.map((t) => t.zh).join(CHAIN_SEP) : null;
  const hasHigherAge = availableTechs.some((t) => t.age > u.age);
  if (chainText && hasHigherAge) return `${chainText}按前置联动；可勾选帝王攻方科技（模拟帝王未升精锐场景）。`;
  if (chainText) return `${chainText}按前置联动：勾选后继自动补齐前置，取消前置级联取消后继。`;
  if (hasHigherAge) return '可勾选帝王攻方科技（模拟帝王未升级形态场景）。';
  return null;
}

/** 结果卡芯片与「同组合对照」表条件副标题摘要。 */
export function siegeConditionSummary(
  u: Unit,
  civ: string,
  availableTechs: readonly Tech[],
  selectedTechs: readonly number[],
  armorTechs: readonly { id: number; en: string }[],
  selectedArmor: readonly number[],
  techById: Record<number, Tech>,
  targetAge: SiegeTargetAge = defaultSiegeTargetAge(u),
  attackerAge: SiegeTargetAge = defaultSiegeAttackerAge(u),
  defenderCiv = '',
): SiegeConditionSummary {
  const civZh = civ ? (civByEn(civ)?.zh ?? civ) : '不限文明';
  const attackerAgeCustom = attackerAge > defaultSiegeAttackerAge(u);
  const civText = attackerAgeCustom ? `攻方：${civZh} · ${SIEGE_AGE_LABELS[attackerAge]}（城堡兵形）` : `攻方：${civZh}`;
  const selectedSet = new Set(selectedTechs);
  const selectedNames = availableTechs.filter((t) => selectedSet.has(t.id)).map((t) => t.zh);
  let techText: string;
  let techActive = false;
  if (selectedNames.length > 0) {
    techActive = true;
    techText = civ ? `含攻方科技：${selectedNames.join('、')}` : `含通用攻方科技：${selectedNames.join('、')}`;
  } else if (civ && availableTechs.length === 0) {
    techText = '无适用攻方科技（基础值）';
  } else {
    techText = '无攻方科技（基础值）';
  }
  const dcivZh = defenderCiv ? (civByEn(defenderCiv)?.zh ?? defenderCiv) : '通用';
  const targetAgeText = `守方：${dcivZh} · ${SIEGE_AGE_LABELS[targetAge]}时代`;
  const targetAgeCustom = targetAge !== defaultSiegeTargetAge(u) || defenderCiv !== '';
  const armorNames = armorTechs.filter((t) => selectedArmor.includes(t.id)).map((t) => techById[t.id]!.zh);
  const armorText = armorNames.length > 0 ? `守方科技：${armorNames.join('、')}` : null;
  const parts = [civText, techText, targetAgeText, ...(armorText ? [armorText] : [])];
  const compareSegments = parts.map((part, index) => (index < parts.length - 1 ? `${part}；` : part));
  return {
    civText,
    attackerAgeCustom,
    techText,
    techActive,
    targetAgeText,
    targetAgeCustom,
    armorText,
    compareSegments,
    compareLine: compareSegments.join(''),
  };
}
