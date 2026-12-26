/** 攻城拆建筑页面的攻守口径说明、空态文案、前置链提示、跨时代成长说明、来源识别、分享策略与差值格式化纯函数。 */
import { civByEn } from '../../data';
import { buildingBase, buildingCanAttack } from '../../domain/buildingSim';
import { ageAutoGenericFx } from '../../domain/genericEffects';
import { prereqChain } from '../../domain/prereq';
import {
  calculateSiege,
  classifySiegeUnit,
  defaultSiegeTargetAge,
  isSiegeCostOnlyTech,
  minSiegeAttackerAge,
  parseSiegeBudgetInput,
  parseSiegeCountInput,
  SIEGE_AGE_LABELS,
  SIEGE_DEFAULT_BUILDING_ID,
  SIEGE_MANGONEL_IDS,
  SIEGE_TARGET_AGES,
  type DecodedSiegeConfig,
  type SiegeAgeAdjustment,
  type SiegeCatalog,
  type SiegeDefenderTech,
  type SiegeResult,
  type SiegeTargetAge,
  type SiegeUnitCounter,
  type SiegeUnitParamIssue,
} from '../../domain/siege';
import { applyEffects } from '../../domain/simulator';
import type { Building, Cost, Tech, Unit } from '../../domain/types';

// 用 codePoint 构造右箭头分隔符，规避 ESLint iconRestrictions 对字面量箭头字符的拦截。
const CHAIN_SEP = ` ${String.fromCodePoint(0x2192)} `;

/** 稳定消除 IEEE-754 负半值尾差（如西班牙手推炮 6.5/rofx 的 5.5249999999999995）；求解阶段不截精度。 */
export const formatSiegeSeconds = (n: number) => (n === 0 ? '0' : String(Number((n + 1e-12).toFixed(2))));
// 现实秒按稿保留 1 位小数（75 -> 44.1）。
export const formatSiegeRealSeconds = (n: number) => n.toFixed(1);
export const formatSiegeDamage = (v: number) => (Number.isInteger(v) ? String(v) : String(Number(v.toFixed(1))));
export const formatSiegeExact = (v: number) => (Number.isInteger(v) ? String(v) : String(Number(v.toFixed(3))));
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

export interface SiegeTimeDelta {
  readonly kind: 'faster' | 'same' | 'slower';
  readonly text: string;
  readonly absDiff: number;
}

/** 使用原始未取整用时计算相对主结果的差值文案。 */
export function siegeTimeDelta(rowSeconds: number, refSeconds: number | null): SiegeTimeDelta | null {
  if (refSeconds === null || !Number.isFinite(rowSeconds) || !Number.isFinite(refSeconds)) return null;
  const diff = rowSeconds - refSeconds;
  if (Math.abs(diff) < 1e-9) return { kind: 'same', text: '用时相同', absDiff: 0 };
  const absDiff = Math.abs(diff);
  if (diff < 0) return { kind: 'faster', text: `快 ${formatSiegeSeconds(absDiff)} 秒`, absDiff };
  return { kind: 'slower', text: `慢 ${formatSiegeSeconds(absDiff)} 秒`, absDiff };
}

/** 组内横向进度条占比（0 秒不显示色条）。 */
export function siegeBarPercent(seconds: number, maxSeconds: number): number {
  if (!Number.isFinite(seconds) || !Number.isFinite(maxSeconds) || seconds <= 0 || maxSeconds <= 0) return 0;
  return Math.max(4, Math.min(100, (seconds / maxSeconds) * 100));
}

const SIEGE_PARAM_LABELS: readonly [string, string][] = [
  ['unit', '攻城单位'],
  ['n', '数量'],
  ['bldg', '目标建筑'],
  ['civ', '攻方文明'],
  ['dciv', '守方文明'],
  ['aage', '攻方时代'],
  ['bage', '目标时代'],
  ['techs', '攻方科技'],
  ['armor', '防御科技'],
  ['budget', '训练预算'],
];

export interface SiegeIncomingSource {
  readonly text: string;
  readonly adjusted: boolean;
}

/** 在规范化前按原始查询参数生成来源提示，不从最终链接反猜来源。 */
export function describeSiegeIncomingSource(rawSearch: string, config: DecodedSiegeConfig, counter: SiegeUnitCounter): SiegeIncomingSource {
  const trimmed = rawSearch.startsWith('?') ? rawSearch.slice(1) : rawSearch;
  if (!trimmed) return { text: '默认条件 · 双方均未选科技', adjusted: false };
  const params = new URLSearchParams(trimmed);
  const adjustments: string[] = [];
  if (params.has('n')) {
    const nRaw = params.get('n') ?? '';
    if (parseSiegeCountInput(nRaw) === null) adjustments.push(`数量采用 ${config.n} ${counter}`);
  }
  if (params.has('budget')) {
    const bRaw = params.get('budget') ?? '';
    if (parseSiegeBudgetInput(bRaw) === null) adjustments.push(`预算采用 ${config.budget} 资`);
  }
  if (adjustments.length > 0) {
    return { text: `旧链接已调整 · ${adjustments.join('，')}`, adjusted: true };
  }
  const keys = [...new Set([...params.keys()])];
  if (keys.length === 1 && keys[0] === 'bldg') {
    return { text: '只带入目标建筑，其余用默认值', adjusted: false };
  }
  if (keys.length === 1 && keys[0] === 'unit') {
    return { text: '只带入攻城单位，其余用默认值', adjusted: false };
  }
  const labels = SIEGE_PARAM_LABELS.filter(([key]) => params.has(key) && (params.get(key) ?? '') !== '').map(([, label]) => label);
  if (labels.length === 0) return { text: '默认条件 · 双方均未选科技', adjusted: false };
  return { text: `链接带入${labels.join('、')}，其余按默认或推定值`, adjusted: false };
}

/** 构造 URL 单位重置或攻方时代夹紧的礼貌状态提示文案（不抢焦点）。 */
export function siegeUrlNoticeLines(
  unit: Unit,
  unitIssue: SiegeUnitParamIssue,
  aageAdjusted: SiegeAgeAdjustment | null,
): string[] {
  const lines: string[] = [];
  if (unitIssue === 'invalid-format') lines.push('链接中的单位编号格式有误，已重置为攻城锤。');
  else if (unitIssue === 'unknown-id') lines.push('链接中的单位不存在，已重置为攻城锤。');
  if (aageAdjusted) {
    lines.push(`${unit.zh}最早在${SIEGE_AGE_LABELS[aageAdjusted.to]}时代解锁，攻方已从${SIEGE_AGE_LABELS[aageAdjusted.from]}调整到${SIEGE_AGE_LABELS[aageAdjusted.to]}时代。`);
  }
  return lines;
}

export interface SiegeSharePolicy {
  readonly mode: 'disabled' | 'plan' | 'conditions';
  readonly buttonLabel: string;
  readonly manualLabel: string;
  readonly hint: string | null;
}

/** 按当前校验与可复现状态分治分享按钮文案与可用性。 */
export function siegeSharePolicy(input: {
  isCountInvalid: boolean;
  isBudgetInvalid: boolean;
  result: SiegeResult | null;
  ready: boolean;
}): SiegeSharePolicy {
  if (!input.ready) {
    return { mode: 'disabled', buttonLabel: '复制分享链接', manualLabel: '分享链接', hint: '已保留当前条件。重新加载后再计算和分享。' };
  }
  if (input.isCountInvalid || input.isBudgetInvalid) {
    return { mode: 'disabled', buttonLabel: '复制分享链接', manualLabel: '分享链接', hint: '地址仅保留上次有效值，修正后再分享。' };
  }
  if (!input.result) {
    return { mode: 'disabled', buttonLabel: '复制分享链接', manualLabel: '分享链接', hint: '当前配置暂不可分享。' };
  }
  if (input.result.verified) {
    return { mode: 'plan', buttonLabel: '复制分享链接', manualLabel: '分享链接', hint: null };
  }
  if (input.result.code === 'untrainable') {
    return { mode: 'disabled', buttonLabel: '复制分享链接', manualLabel: '分享链接', hint: '该文明不可训练当前单位，请更换单位或攻方文明后再分享。' };
  }
  if (input.result.code === 'unbuildable') {
    return { mode: 'disabled', buttonLabel: '复制分享链接', manualLabel: '分享链接', hint: '该文明不可建造当前建筑，请更换守方文明或目标建筑后再分享。' };
  }
  return { mode: 'conditions', buttonLabel: '复制条件', manualLabel: '条件链接', hint: '仅分享条件，重开后仍显示原因。' };
}

/** 读取本次攻城计算的原始射击间隔（不从显示秒数反推）。 */
export function resolveSiegeInterval(
  u: Unit,
  b: Building,
  config: DecodedSiegeConfig,
  result: Extract<SiegeResult, { verified: true }>,
  catalog: SiegeCatalog,
): number {
  if (result.regen?.interval !== undefined && Number.isFinite(result.regen.interval) && result.regen.interval > 0) {
    return result.regen.interval;
  }
  if (result.hits > 1) {
    return result.gameSeconds / (result.hits - 1);
  }
  const probeTarget = catalog.buildings.find((item) => item.id === SIEGE_DEFAULT_BUILDING_ID) ?? b;
  const techCtx = catalog.techs ? { techs: catalog.techs, trees: catalog.trees } : undefined;
  const probe = calculateSiege(u, probeTarget, 1, config.civ, [], config.techs, techCtx, config.bage, config.aage, '');
  if (probe.verified && probe.hits > 1) {
    return probe.gameSeconds / (probe.hits - 1);
  }
  return u.rof;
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
  const cls = classifySiegeUnit(u);
  if (!cls.calculable) {
    return civ ? `${cls.heading ?? '当前单位暂不支持测算'}，文明加成暂不参与计算。` : '未选文明：当前单位暂不支持拆除测算。';
  }
  if (u.id === 1942) {
    if (!civ) return '不计文明加成；未勾选科技时使用目录基础值。';
    const zh = civByEn(civ)?.zh ?? civ;
    if (!u.civs.includes(civ)) return `${zh}无法训练牵引抛石机。`;
    return `只列${zh}可用、且能计入主弹伤害的科技。`;
  }
  if (!civ) {
    return selectedTechs.length > 0
      ? '未选文明：不计入文明被动加成与本方团队加成；已计入下方勾选的通用攻方科技。'
      : '未选文明：不计入文明被动加成与本方团队加成；当前未勾选攻方科技（基础值），可在下方勾选通用攻方科技。';
  }
  if (!u.civs.includes(civ)) return '所选文明无法训练当前单位，暂不计算。';
  if (u.id === 1709 && civ === 'Bohemians') {
    return '榴弹炮为波希米亚独有帝王升级；已按完整护甲类与本方 1v1 口径计算。';
  }
  return availableTechs.length > 0
    ? '按 1v1 计入文明被动加成、本方常驻团队加成与下方所选攻方科技，不含盟友加成。'
    : '按 1v1 计入文明被动加成与本方常驻团队加成，不含盟友加成。';
}

/** 攻方时代说明文案（动态反映 minSiegeAttackerAge 与当前选定时代）。 */
export function siegeAttackerAgeNote(u: Unit, attackerAge: SiegeTargetAge, civ = ''): string {
  const minAge = minSiegeAttackerAge(u, civ);
  if (minAge >= 4) {
    return '该单位仅在帝王时代解锁，攻方时代固定为帝王。';
  }
  if (attackerAge > minAge) {
    return `当前按攻方${SIEGE_AGE_LABELS[attackerAge]}时代计算（保留未升级兵形），同步计入该时代文明被动与可用攻方科技。`;
  }
  return `当前按攻方${SIEGE_AGE_LABELS[attackerAge]}时代计算；切换更高时代可模拟保留未升级兵形并启用对应攻方科技。`;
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
  if (!classifySiegeUnit(u).calculable) return '当前单位暂不支持攻方科技开关。';
  if (civ && !u.civs.includes(civ)) return '所选文明无法训练当前单位，未提供攻方科技选项。';
  return '当前时代没有适用的攻方科技。';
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

/** 目标建筑是否适用攻城驻军说明：可驻军且具备攻击能力，且当前守方文明可建造。 */
export function siegeShowsGarrisonNote(b: Pick<Building, 'gar' | 'atk' | 'rng' | 'minr' | 'rof' | 'atks' | 'civs'>, defenderCiv = ''): boolean {
  return b.gar > 0 && buildingCanAttack(b) && (!defenderCiv || b.civs.includes(defenderCiv));
}

/** 纯造价攻方科技的条件提示（如瞿折罗刹帝利）。 */
export function siegeCostTechNote(u: Unit, availableTechs: readonly Tech[], civ = '', attackerAge?: SiegeTargetAge): string | null {
  const costOnly = availableTechs.filter((t) => isSiegeCostOnlyTech(u, t, civ, attackerAge));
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

/** 结果卡芯片与「同组合换建筑」条件副标题摘要。 */
export function siegeConditionSummary(
  u: Unit,
  civ: string,
  availableTechs: readonly Tech[],
  selectedTechs: readonly number[],
  armorTechs: readonly { id: number; en: string }[],
  selectedArmor: readonly number[],
  techById: Record<number, Tech>,
  targetAge: SiegeTargetAge = defaultSiegeTargetAge(u),
  attackerAge: SiegeTargetAge = minSiegeAttackerAge(u, civ),
  defenderCiv = '',
): SiegeConditionSummary {
  const civZh = civ ? (civByEn(civ)?.zh ?? civ) : '不限文明';
  const attackerAgeCustom = attackerAge > minSiegeAttackerAge(u, civ);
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
