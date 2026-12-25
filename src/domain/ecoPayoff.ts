/** issue 214：固定人口的单项经济科技收益；游戏数值只从固定导出读取。 */
import { ECO as eco } from '../data/eco';
import { civByEn } from '../data';
import { DAT } from './datEffects';
import { freeProductionTechs, productionTechAge, type ProductionContext } from './production';
import { isCivTechEnabled, litTreeIds } from './availabilityAge';
import { formatMarketPercent, TRADE_FEE_RES } from './marketFeeFacts';
import { gatherModel, gatherUnsupportedSources, hasGatherAttrEffect, type GatherRes } from './realCost';
import { civStatus } from './simulator';
import type { Cost, Tech } from './types';

export const PAYOFF_TARGETS = [202, 203, 221, 55, 182, 278, 279] as const;
export const PAYOFF_BASELINE = [...PAYOFF_TARGETS, 213, 249];
export const PAYOFF_RESOURCES: GatherRes[] = ['Food', 'Wood', 'Gold', 'Stone'];
const TASK = { Food: 'farm', Wood: 'wood', Gold: 'gold', Stone: 'stone' } as const;
const RELIC_GOLD_RES = 191;
const TRADE_UNIT_TARGETS = new Set(['unit:17', 'unit:128']);
const GATHER_TASK_SCOPE_ZH: Record<string, string> = {
  'task:farm': '纯农田采集',
  'task:wood': '纯伐木',
  'task:gold': '纯采金',
  'task:stone': '纯采石',
};
export interface EcoPayoffConfig {
  civ: string;
  age: number;
  target: number;
  known: number[];
  workers: Record<GatherRes, string>;
  distance: string;
  minutes: string;
  /** 可选农田单程步距（格）；缺省或非有限/非正数按 0（紧邻磨坊）处理，保持现网页面文案与 URL 协议不变。 */
  farmTiles?: number;
}
export const DEFAULT_PAYOFF: EcoPayoffConfig = {
  civ: 'Franks',
  age: 2,
  target: 202,
  known: [],
  workers: { Food: '0', Wood: '10', Gold: '0', Stone: '0' },
  distance: '3',
  minutes: '10',
};
const op = (n: number, kind: string | undefined, v: number) => (kind === 'set' ? v : kind === 'mul' ? n * v : n + v);
const unique = (x: string[]) => [...new Set(x)];

const NON_BLOCKING_GATHER_KEYS: ReadonlySet<string> = new Set(['res:69', 'res:267']);
const RESOURCE_BOUND_GATHER_KEYS: ReadonlyMap<string, GatherRes> = new Map([
  ['civ:pasture', 'Food'],
  ['task:farm:workRate', 'Food'],
  ['res:237', 'Food'],
  ['res:238', 'Food'],
  ['res:239', 'Food'],
  ['res:299', 'Food'],
  ['task:wood:workRate', 'Wood'],
  ['res:502', 'Wood'],
  ['task:gold:workRate', 'Gold'],
  ['res:276', 'Gold'],
  ['task:stone:workRate', 'Stone'],
  ['res:241', 'Stone'],
]);
const CARRY_OR_SPEED_GATHER_KEYS: ReadonlySet<string> = new Set(['class:4:carry', 'class:4:speed']);
const WOOD_PAYOFF_TARGETS: ReadonlySet<number> = new Set([202, 203, 221]);

/** issue 2583：按参与计算的资源集合与农田步距过滤未建模采集告警；未知键一律 fail-closed 拦截。 */
export function isEcoPayoffGatherWarningRelevant(key: string, activeResources: ReadonlySet<GatherRes>, farmTiles: number): boolean {
  if (NON_BLOCKING_GATHER_KEYS.has(key)) return false;
  const bound = RESOURCE_BOUND_GATHER_KEYS.get(key);
  if (bound !== undefined) return activeResources.has(bound);
  if (CARRY_OR_SPEED_GATHER_KEYS.has(key)) {
    return (
      activeResources.has('Wood') ||
      activeResources.has('Gold') ||
      activeResources.has('Stone') ||
      (farmTiles > 0 && activeResources.has('Food'))
    );
  }
  return true;
}

type CivEcoTechRecord = NonNullable<typeof eco.civEcoTechs>[string];

function isPayoffCivEcoRecord(rec: CivEcoTechRecord | undefined): rec is CivEcoTechRecord {
  return !!rec && hasGatherAttrEffect(rec.effects);
}

/** Issue 1477：按固定 eco.civEcoTechs 推导全部触及村民采集属性的文明独特科技，不硬编码科技 ID。 */
function payoffCivTechEntries(): { id: number; civ: string; age: number }[] {
  return Object.entries(eco.civEcoTechs ?? {})
    .filter(([id, rec]) => /^\d+$/.test(id) && isPayoffCivEcoRecord(rec))
    .map(([id, rec]) => ({ id: Number(id), civ: rec.civ, age: rec.age }))
    .filter((entry) => Number.isSafeInteger(entry.id))
    .sort((a, b) => a.age - b.age || a.id - b.id);
}

/** 是否属于固定 eco.civEcoTechs 登记且触及村民采集属性的文明独特科技。 */
export function isPayoffCivTechId(id: number): boolean {
  return Boolean(eco.civEcoTechs && Object.hasOwn(eco.civEcoTechs, String(id)) && isPayoffCivEcoRecord(eco.civEcoTechs[String(id)]));
}

function isPayoffTargetId(id: number): boolean {
  return PAYOFF_TARGETS.some((tid) => tid === id) || isPayoffCivTechId(id);
}

/** 当前文明与时代可用的文明采集独特科技（经 eco.civEcoTechs、目录、科技树与时代四重门控）。 */
export function payoffCivTargets(ctx: ProductionContext, config: Pick<EcoPayoffConfig, 'civ' | 'age'>): Tech[] {
  const st = civStatus(ctx.trees, config.civ);
  return payoffCivTechEntries()
    .filter((entry) => entry.civ === config.civ)
    .map((entry) => ctx.core.techById[entry.id])
    .filter(
      (t): t is Tech =>
        !!t && isCivTechEnabled(t, config.civ, st) && productionTechAge(t, config.civ) <= config.age && (eco.civEcoTechs?.[t.id]?.age ?? t.age) <= config.age,
    );
}

/** 科技详情页直达经济科技收益工具的链接；不支持的科技返回 null。 */
export function payoffEntryHref(tech: Pick<Tech, 'id' | 'age'>): string | null {
  if (PAYOFF_TARGETS.some((id) => id === tech.id)) {
    return `/eco-payoff?civ=Byzantines&target=${tech.id}&age=${tech.age}`;
  }
  const rec = eco.civEcoTechs && Object.hasOwn(eco.civEcoTechs, String(tech.id)) ? eco.civEcoTechs[String(tech.id)] : undefined;
  if (isPayoffCivEcoRecord(rec)) {
    return `/eco-payoff?civ=${encodeURIComponent(rec.civ)}&target=${tech.id}&age=${rec.age}`;
  }
  return null;
}

const formatMulDeltaPct = (v: number) => {
  const pct = Math.round((v - 1) * 100 * 1e6) / 1e6;
  const clean = Object.is(pct, -0) ? 0 : pct;
  return `${clean >= 0 ? '+' : '\u2212'}${Math.abs(clean)}%`;
};
const gapBeforeZh = (s: string) => (/[A-Za-z0-9%]$/.test(s) ? `${s} ` : s);
const joinZhList = (items: string[]) => {
  if (items.length <= 1) return items[0] ?? '';
  if (items.length === 2) return `${gapBeforeZh(items[0]!)}与${items[1]!}`;
  return `${gapBeforeZh(items.slice(0, -1).join('、'))}与${items.at(-1)!}`;
};

/** 从固定 civEcoTechs 效果提取未计入基础村民采集劳动量回本的非阻断额外收益说明（绝不写入 warnings）。 */
function civEcoExtraNotes(techId: number): string[] {
  const rec = eco.civEcoTechs && Object.hasOwn(eco.civEcoTechs, String(techId)) ? eco.civEcoTechs[String(techId)] : undefined;
  if (!isPayoffCivEcoRecord(rec)) return [];
  const nonGather = rec.effects.filter((e) => !hasGatherAttrEffect([e]));
  if (!nonGather.length) return [];

  const parts: string[] = [];
  const relicMul = nonGather.find(
    (e) => e.kind === 'res' && e.res === RELIC_GOLD_RES && e.op === 'mul' && typeof e.v === 'number' && Number.isFinite(e.v) && e.v !== 1,
  );
  if (relicMul) parts.push(`圣物 ${formatMulDeltaPct(relicMul.v!)}`);

  const tradeMuls = nonGather
    .filter(
      (e) =>
        e.kind === 'attr' &&
        e.attr === 'workRate' &&
        e.target !== undefined &&
        TRADE_UNIT_TARGETS.has(e.target) &&
        e.op === 'mul' &&
        typeof e.v === 'number' &&
        Number.isFinite(e.v) &&
        e.v !== 1,
    )
    .map((e) => e.v!);
  if (tradeMuls.length) {
    const uniqueTrade = [...new Set(tradeMuls.map((v) => Math.round(v * 1e6)))];
    parts.push(uniqueTrade.length === 1 ? `商路 ${formatMulDeltaPct(tradeMuls[0]!)}` : '商路收益');
  }

  const feeSet = nonGather.find((e) => e.kind === 'res' && e.res === TRADE_FEE_RES && e.op === 'set' && typeof e.v === 'number' && Number.isFinite(e.v));
  if (feeSet) parts.push(`市场交易税降至 ${formatMarketPercent(feeSet.v!)}`);

  const gatherTargets = [...new Set(rec.effects.filter((e) => hasGatherAttrEffect([e])).map((e) => e.target ?? ''))];
  const scopeLabel = gatherTargets.length === 1 && GATHER_TASK_SCOPE_ZH[gatherTargets[0]!] ? GATHER_TASK_SCOPE_ZH[gatherTargets[0]!]! : '基础采集';

  if (!parts.length) return [`该科技另含未计入本次${scopeLabel}劳动量回本的其他效果。`];
  return [`${gapBeforeZh(joinZhList(parts))}属于未计入本次${scopeLabel}劳动量回本的额外收益。`];
}

/** 通用基准三组固定在前，适用的文明采集独特科技追加于末尾，切换文明/时代不引起通用分组跳动。 */
export function payoffAvailable(ctx: ProductionContext, config: Pick<EcoPayoffConfig, 'civ' | 'age'>): Tech[] {
  const st = civStatus(ctx.trees, config.civ);
  const generic = ctx.core.techs.filter(
    (t) => PAYOFF_BASELINE.includes(t.id) && isCivTechEnabled(t, config.civ, st) && productionTechAge(t, config.civ) <= config.age,
  );
  const civTechs = payoffCivTargets(ctx, config).filter((t) => !PAYOFF_BASELINE.includes(t.id));
  return [...generic, ...civTechs];
}

/** 非零倍率读取 eco（其科研 op 已修正），零值由 effects 保留的明确 set0 补齐。 */
export function payoffResearch(config: Pick<EcoPayoffConfig, 'civ' | 'age'>, t: Tech) {
  const base = eco.techs[t.id] ?? eco.civEcoTechs?.[t.id];
  const cost: Cost = { ...(base?.cost ?? t.cost) };
  let time = base?.researchTime ?? t.rt;
  let allCost = 1,
    allTime = 1;
  const notes: string[] = [],
    warnings: string[] = [];
  const rows = [...(eco.civEco[config.civ] ?? [])].filter((r) => r.age <= config.age).sort((a, b) => a.age - b.age);
  for (const row of rows)
    for (const e of row.effects) {
      if (e.kind === 'res' && e.res === 85) {
        if (e.op === 'set' && Number.isFinite(e.v)) {
          allCost = e.v!;
          notes.push('当前时代的文明科研费用倍率');
        } else warnings.push(`${row.name}：科研费用倍率未核实。`);
      }
      if (e.kind === 'res' && e.res === 86) {
        if (e.op === 'set' && Number.isFinite(e.v)) {
          allTime = e.v!;
          notes.push('本文明团队科研时间倍率');
        } else warnings.push(`${row.name}：科研时间倍率未核实。`);
      }
    }
  PAYOFF_RESOURCES.forEach((r) => {
    if (cost[r] !== undefined) cost[r] = cost[r]! * allCost;
  });
  time *= allTime;
  for (const row of rows)
    for (const e of row.effects) {
      if (e.tech !== t.id || !['techCost', 'techTime'].includes(e.kind)) continue;
      if (!['set', 'mul', 'add'].includes(e.op ?? '') || !Number.isFinite(e.v)) {
        warnings.push(`${row.name}：${t.zh}的科研修正未核实。`);
        continue;
      }
      if (e.kind === 'techTime') time = op(time, e.op, e.v!);
      else {
        const affected = String(e.res) === '-1' ? PAYOFF_RESOURCES : PAYOFF_RESOURCES.filter((r) => String(r) === String(e.res));
        if (!affected.length) {
          warnings.push(`${row.name}：费用资源类型未核实。`);
          continue;
        }
        affected.forEach((r) => {
          cost[r] = op(cost[r] ?? 0, e.op, e.v!);
        });
      }
      notes.push(e.kind === 'techTime' ? '本文明的目标科技研究时间修正' : '本文明的目标科技资源费用修正');
    }
  const resourceName: Record<string, GatherRes> = { 食物: 'Food', 木材: 'Wood', 黄金: 'Gold', 石料: 'Stone' };
  for (const row of DAT.civs[config.civ]?.bonus ?? []) {
    if (row.age > config.age) continue;
    for (const e of row.eco)
      if (e.tid === t.id && e.op === 'set' && e.v === 0) {
        if (e.what === '研究时间') time = 0;
        else if (e.what && resourceName[e.what]) cost[resourceName[e.what]!] = 0;
        notes.push(e.what === '研究时间' ? '文明免研究时间' : `文明免${e.what ?? '科研费用'}`);
      }
  }
  // 与既有 buildSim 的科研费用口径一致；不复用单位价格的半资源取整。
  PAYOFF_RESOURCES.forEach((r) => {
    if (cost[r] !== undefined) cost[r] = Math.max(0, Math.round(cost[r]!));
  });
  if (!Number.isFinite(time) || time < 0 || PAYOFF_RESOURCES.some((r) => !Number.isFinite(cost[r] ?? 0))) warnings.push('费用或研究时间不是有效数值。');
  return { cost, time, notes: unique(notes), warnings: unique(warnings) };
}

export interface PayoffResource {
  key: GatherRes;
  workers: number;
  beforeRate: number;
  afterRate: number;
  beforeIncome: number;
  afterIncome: number;
  gainPerMinute: number;
  gain: number;
  cost: number;
}
export interface EcoPayoffResult {
  state: 'ready' | 'already' | 'free' | 'invalid';
  errors: string[];
  warnings: string[];
  extraNotes: string[];
  target: Tech | null;
  resources: PayoffResource[];
  known: Set<number>;
  free: Set<number>;
  time: number;
  cost: Cost;
  costNotes: string[];
  investment: number;
  labourGainPerSecond: number;
  balance: number | null;
  windowLabourGain: number;
  complete: boolean;
}
export function calculateEcoPayoff(ctx: ProductionContext, config: EcoPayoffConfig): EcoPayoffResult {
  const errors: string[] = [],
    warnings: string[] = [];
  const target = ctx.core.techById[config.target] ?? null;
  const available = payoffAvailable(ctx, config),
    allowed = new Set(available.map((t) => t.id));
  const free = new Set([...freeProductionTechs(ctx, config)].filter((id) => allowed.has(id)));
  const known = new Set([...config.known, ...free]);
  if (civByEn(config.civ) === undefined) errors.push('文明不存在，请重新选择。');
  if (![1, 2, 3, 4].includes(config.age)) errors.push('时代无效。');
  if (!isPayoffTargetId(config.target) || !target) errors.push('请选择支持的伐木、采金、采石或适用文明采集科技作为目标。');
  else if (!allowed.has(config.target)) errors.push(`${target.zh}在当前文明或时代不可用。`);
  for (const id of config.known) {
    if (allowed.has(id)) continue;
    const knownTech = ctx.core.techById[id];
    errors.push(knownTech ? `已有科技「${knownTech.zh}」在当前文明或时代不可用。` : `已有科技 ID ${id} 在当前文明或时代不可用。`);
  }
  const checkPre = (id: number, label: string) => {
    const pre = ctx.core.techById[id]?.pre;
    if (pre && !known.has(pre)) errors.push(`${label}缺少前置：${ctx.core.techById[pre]?.zh ?? pre}。请在已有科技中明确勾选。`);
  };
  for (const id of known) if (allowed.has(id)) checkPre(id, `已有${ctx.core.techById[id]?.zh ?? '科技'}`);
  if (target && !known.has(target.id)) checkPre(target.id, target.zh);
  for (const r of PAYOFF_RESOURCES)
    if (!/^\d+$/.test(config.workers[r]) || +config.workers[r] > 200)
      errors.push(`${r === 'Food' ? '食物' : r === 'Wood' ? '木材' : r === 'Gold' ? '黄金' : '石料'}村民数须为 0–200 的整数。`);
  const distance = Number(config.distance),
    minutes = Number(config.minutes);
  if (!config.distance.trim() || !Number.isFinite(distance) || distance < 0 || distance > 10) errors.push('单程距离须为 0–10 格。');
  if (!config.minutes.trim() || !Number.isFinite(minutes) || minutes <= 0 || minutes > 120) errors.push('观察时长须大于 0 且不超过 120 分钟。');
  const result: EcoPayoffResult = {
    state: 'invalid',
    errors: unique(errors),
    warnings,
    extraNotes: [],
    target,
    resources: [],
    known,
    free,
    time: 0,
    cost: {},
    costNotes: [],
    investment: 0,
    labourGainPerSecond: 0,
    balance: null,
    windowLabourGain: 0,
    complete: false,
  };
  if (errors.length || !target) return result;
  const isKnown = known.has(target.id);
  const afterKnown = new Set([...known, target.id]);
  const availableTechIds = litTreeIds(ctx.trees, config.civ, 't');
  const farmTiles = typeof config.farmTiles === 'number' && Number.isFinite(config.farmTiles) && config.farmTiles > 0 ? config.farmTiles : 0;
  // Issue 1477：仅收益页显式开启文明采集独科，不改动 gatherModel() 默认口径（false）。
  const before = gatherModel(config.age, config.civ, { techIds: known, availableTechIds, walkTiles: distance, farmTiles, includeCivEcoTechs: true });
  const after = gatherModel(config.age, config.civ, { techIds: afterKnown, availableTechIds, walkTiles: distance, farmTiles, includeCivEcoTechs: true });
  const research = payoffResearch(config, target);
  const time = isKnown ? 0 : research.time;
  const cost = isKnown ? {} : research.cost;
  const activeResources = new Set<GatherRes>();
  for (const r of PAYOFF_RESOURCES) {
    if (+config.workers[r] > 0 || (cost[r] ?? 0) > 0) activeResources.add(r);
  }
  const gatherSources = [
    ...gatherUnsupportedSources(config.age, config.civ, { techIds: known, availableTechIds }),
    ...gatherUnsupportedSources(config.age, config.civ, { techIds: afterKnown, availableTechIds }),
  ];
  warnings.push(
    ...research.warnings,
    ...gatherSources.filter((x) => isEcoPayoffGatherWarningRelevant(x.key, activeResources, farmTiles)).map((x) => `${x.label}：采集机制未完整计入。`),
  );
  const isZeroResearch = time === 0 && PAYOFF_RESOURCES.every((r) => (cost[r] ?? 0) === 0);
  if (config.civ === 'Muisca' && activeResources.has('Gold')) warnings.push('穆伊斯卡自身团队天然黄金机制尚未完整核实。');
  if (!isKnown && !free.has(target.id) && !isZeroResearch) {
    if (config.civ === 'Wei') warnings.push('魏研究经济科技赠送村民未计入；本模型固定村民人数。');
    if (config.civ === 'Spanish') warnings.push('西班牙研究科技获得黄金的奖励未计入。');
  }
  if (config.civ === 'Vietnamese' && config.age === 4 && (activeResources.has('Wood') || WOOD_PAYOFF_TARGETS.has(target.id))) {
    warnings.push('越南纸币及其与伐木科技的额外产金联动未计入。');
  }
  const resources = PAYOFF_RESOURCES.map((key) => {
    const beforeRate = before.rate[TASK[key]],
      afterRate = after.rate[TASK[key]],
      workers = +config.workers[key];
    const delta = workers * (afterRate - beforeRate);
    return {
      key,
      workers,
      beforeRate,
      afterRate,
      beforeIncome: workers * beforeRate * 60,
      afterIncome: workers * afterRate * 60,
      gainPerMinute: delta * 60,
      gain: delta * Math.max(0, minutes * 60 - time),
      cost: cost[key] ?? 0,
    };
  });
  const investment = resources.reduce((n, r) => n + r.cost / r.beforeRate, 0);
  const labourGainPerSecond = resources.reduce((n, r) => n + r.gainPerMinute / 60 / r.beforeRate, 0);
  const complete = warnings.length === 0;
  const balance = !isKnown && complete && labourGainPerSecond > 0 ? time + investment / labourGainPerSecond : null;
  const state = free.has(target.id) ? 'free' : isKnown ? 'already' : 'ready';
  return {
    ...result,
    state,
    errors: [],
    warnings: unique(warnings),
    extraNotes: state === 'ready' ? civEcoExtraNotes(target.id) : [],
    resources,
    time,
    cost,
    costNotes: research.notes,
    investment,
    labourGainPerSecond,
    balance,
    windowLabourGain: resources.reduce((n, r) => n + r.gain / r.beforeRate, 0),
    complete,
  };
}

export function encodeEcoPayoff(c: EcoPayoffConfig): string {
  return new URLSearchParams({
    civ: c.civ,
    age: String(c.age),
    target: String(c.target),
    known: [...new Set(c.known)].sort((a, b) => a - b).join(','),
    distance: c.distance,
    minutes: c.minutes,
    food: c.workers.Food,
    wood: c.workers.Wood,
    gold: c.workers.Gold,
    stone: c.workers.Stone,
  }).toString();
}
export function decodeEcoPayoff(search: string): { config: EcoPayoffConfig; errors: string[] } {
  const p = new URLSearchParams(search),
    errors: string[] = [];
  const config = { ...DEFAULT_PAYOFF, known: [] as number[], workers: { ...DEFAULT_PAYOFF.workers } };
  for (const key of ['civ', 'age', 'target', 'known', 'distance', 'minutes', 'food', 'wood', 'gold', 'stone'])
    if (p.getAll(key).length > 1) errors.push(`链接参数 ${key} 重复，请重置后重新配置。`);
  if (p.has('civ')) config.civ = p.get('civ')!;
  for (const key of ['age', 'target'] as const)
    if (p.has(key)) {
      const raw = p.get(key)!;
      if (/^\d+$/.test(raw) && Number.isSafeInteger(+raw)) config[key] = +raw;
      else errors.push(`链接参数 ${key} 不是有效整数。`);
    }
  if (p.has('known')) {
    const raw = p.get('known')!;
    if (raw && !/^\d+(,\d+)*$/.test(raw)) errors.push('已有科技链接格式无效。');
    else config.known = raw ? [...new Set(raw.split(',').map(Number))] : [];
  }
  for (const key of ['distance', 'minutes'] as const) if (p.has(key)) config[key] = p.get(key)!;
  for (const key of PAYOFF_RESOURCES) if (p.has(key.toLowerCase())) config.workers[key] = p.get(key.toLowerCase())!;
  return { config, errors };
}
