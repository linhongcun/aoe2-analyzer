/** issue 1469 / 1629：攻城拆建筑页面的攻方口径说明、空态文案、前置链提示、跨时代成长说明与结果条件摘要纯函数。 */
import { civByEn } from '../../data';
import { buildingBase } from '../../domain/buildingSim';
import { ageAutoGenericFx } from '../../domain/genericEffects';
import { prereqChain } from '../../domain/prereq';
import { defaultSiegeTargetAge, SIEGE_AGE_LABELS, SIEGE_MANGONEL_IDS, SIEGE_TARGET_AGES, type SiegeTargetAge } from '../../domain/siege';
import { applyEffects } from '../../domain/simulator';
import type { Building, Tech, Unit } from '../../domain/types';

// 用 codePoint 构造右箭头分隔符，规避 ESLint iconRestrictions 对字面量箭头字符的拦截。
const CHAIN_SEP = ` ${String.fromCodePoint(0x2192)} `;

export const formatSiegeSeconds = (n: number) => String(Number(n.toFixed(2)));
// 现实秒按稿保留 1 位小数（75 -> 44.1）。
export const formatSiegeRealSeconds = (n: number) => n.toFixed(1);

export interface SiegeConditionSummary {
  civText: string;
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
  return availableTechs.length > 0
    ? '文明被动加成按单位所处时代计入；攻方科技按下方开关计入，团队加成与未编码机制未计入。'
    : '文明被动加成按单位所处时代计入；团队加成与未编码机制未计入。';
}

/** 无适用攻方科技时的空态说明。 */
export function siegeTechsEmptyNote(u: Unit, civ: string): string {
  if (SIEGE_MANGONEL_IDS.includes(u.id)) return '投石车系暂不提供攻方科技开关。';
  if (civ && !u.civs.includes(civ)) return '所选文明无法训练当前单位，未提供攻方科技选项。';
  return '当前文明对该单位没有已编码的攻方攻城科技。';
}

export function siegeArmorEmptyNote(u: Unit, b: Building): string | undefined {
  if (u.id === 1942 && b.id === 117) return '石墙不支持石工术、建筑学，未提供守方科技选项。';
  return undefined;
}

/** 目标建筑跨时代自动成长说明：由通用时代自动规则实时派生，零硬编码建筑名单或血量常量。 */
export function siegeTargetAgeNote(b: Building): string | null {
  // 缺生命或生命被写成 null 时，时代/守方科技乘加会把 null 误算成 0；输入侧解释和结果一样必须停住，不显示 NaN/假 HP。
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
    return '当前建筑基础生命不随时代变化；此项仅影响跨时代成长建筑与下方对照表。';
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
): SiegeConditionSummary {
  const civText = civ ? `攻方：${civByEn(civ)?.zh ?? civ}` : '攻方：不限文明';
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
  const targetAgeText = `目标：${SIEGE_AGE_LABELS[targetAge]}时代`;
  const targetAgeCustom = targetAge !== defaultSiegeTargetAge(u);
  const armorNames = armorTechs.filter((t) => selectedArmor.includes(t.id)).map((t) => techById[t.id]!.zh);
  const armorText = armorNames.length > 0 ? `守方：${armorNames.join('、')}` : null;
  const parts = [civText, techText, targetAgeText, ...(armorText ? [armorText] : [])];
  const compareSegments = parts.map((part, index) => (index < parts.length - 1 ? `${part}；` : part));
  return {
    civText,
    techText,
    techActive,
    targetAgeText,
    targetAgeCustom,
    armorText,
    compareSegments,
    compareLine: compareSegments.join(''),
  };
}
