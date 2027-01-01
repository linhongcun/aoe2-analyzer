/** issue 214 / issue 2614：固定人口的单项经济科技收益；游戏数值只从固定导出读取。 */
import { ECO as eco } from '../data/eco';
import { civByEn } from '../data';
import { isCivTechEnabled, litTreeIds, treeNodeEarliestAge } from './availabilityAge';
import { DAT } from './datEffects';
import {
  evaluatePayoffPrecision,
  FARM_PAYOFF_TARGET_SET,
  isEcoPayoffGatherWarningRelevant,
  WHEEL_PAYOFF_TARGET_SET,
  type PayoffBlockingReason,
  type PayoffOmission,
  type PayoffPrecision,
} from './ecoPayoffPrecision';
import {
  buildFarmReseed,
  buildTcOccupancy,
  payoffTcWorkRate,
  type PayoffFarmReseed,
  type PayoffTcOccupancy,
} from './ecoPayoffSpecial';
import { evaluateFarmFoodForKnown } from './foodAmountFacts';
import { TC_BY_AGE } from './gameIds';
import { formatMarketPercent, TRADE_FEE_RES } from './marketFeeFacts';
import type { ProductionContext } from './production';
import { RES_ZH } from './ratings';
import { gatherModel, gatherUnsupportedSources, hasGatherAttrEffect, type GatherRes } from './realCost';
import { civStatus } from './simulator';
import type { Cost, Tech } from './types';

import {
  DEFAULT_FARM_TILES,
  DEFAULT_PAYOFF,
  decodeEcoPayoff,
  encodeEcoPayoff,
  PAYOFF_RESOURCES,
  type EcoPayoffConfig,
} from './ecoPayoffCodec';
export {
  DEFAULT_FARM_TILES,
  DEFAULT_PAYOFF,
  decodeEcoPayoff,
  encodeEcoPayoff,
  PAYOFF_RESOURCES,
  type EcoPayoffConfig,
};
export {
  isEcoPayoffGatherWarningRelevant,
  type PayoffBlockingReason,
  type PayoffImpactDirection,
  type PayoffOmission,
  type PayoffPrecision,
} from './ecoPayoffPrecision';
export type { PayoffFarmReseed, PayoffTcOccupancy } from './ecoPayoffSpecial';

export const PAYOFF_CAMP_TARGETS = [202, 203, 221, 55, 182, 278, 279] as const;
export const PAYOFF_WHEEL_TARGETS = [213, 249] as const;
export const PAYOFF_FARM_TARGETS = [14, 13, 12] as const;
export const PAYOFF_TARGETS = [
  ...PAYOFF_CAMP_TARGETS,
  ...PAYOFF_WHEEL_TARGETS,
  ...PAYOFF_FARM_TARGETS,
] as const;
export const PAYOFF_BASELINE = [...PAYOFF_TARGETS] as const;

export const PAYOFF_TARGET_GROUPS = [
  { key: 'camp', label: '营地采集', ids: PAYOFF_CAMP_TARGETS },
  { key: 'wheel', label: '城镇中心推车', ids: PAYOFF_WHEEL_TARGETS },
  { key: 'farm', label: '磨坊农田', ids: PAYOFF_FARM_TARGETS },
] as const;

export type PayoffTargetCategory = 'camp' | 'wheel' | 'farm' | 'civ';

const TASK = { Food: 'farm', Wood: 'wood', Gold: 'gold', Stone: 'stone' } as const;
const RELIC_GOLD_RES = 191;
const TRADE_UNIT_TARGETS = new Set(['unit:17', 'unit:128']);
const GATHER_TASK_SCOPE_ZH: Record<string, string> = {
  'task:farm': '纯农田采集',
  'task:wood': '纯伐木',
  'task:gold': '纯采金',
  'task:stone': '纯采石',
};

const op = (n: number, kind: string | undefined, v: number) => (kind === 'set' ? v : kind === 'mul' ? n * v : n + v);
const own = <T>(m: Readonly<Record<PropertyKey, T>>, k: PropertyKey): T | undefined => (Object.hasOwn(m, k) ? m[k] : undefined);
const unique = (x: string[]) => [...new Set(x)];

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

export function payoffTargetCategory(id: number): PayoffTargetCategory | null {
  if (WHEEL_PAYOFF_TARGET_SET.has(id)) return 'wheel';
  if (FARM_PAYOFF_TARGET_SET.has(id)) return 'farm';
  if (PAYOFF_CAMP_TARGETS.some((tid) => tid === id)) return 'camp';
  if (isPayoffCivTechId(id)) return 'civ';
  return null;
}

function isPayoffTargetId(id: number): boolean {
  return payoffTargetCategory(id) !== null;
}

/** 当前文明与时代可用的文明采集独特科技（以固定科技树最早时代为准）。 */
export function payoffCivTargets(ctx: ProductionContext, config: Pick<EcoPayoffConfig, 'civ' | 'age'>): Tech[] {
  const st = civStatus(ctx.trees, config.civ);
  return payoffCivTechEntries()
    .filter((entry) => entry.civ === config.civ)
    .map((entry) => ctx.core.techById[entry.id])
    .filter(
      (t): t is Tech =>
        !!t &&
        isCivTechEnabled(t, config.civ, st) &&
        treeNodeEarliestAge(ctx.trees, config.civ, 't', t.id) <= config.age &&
        (eco.civEcoTechs?.[t.id]?.age ?? t.age) <= config.age,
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

/** 通用基准 12 项固定在前（使用 treeNodeEarliestAge 门控），适用的文明独特科技追加于末尾。 */
export function payoffAvailable(ctx: ProductionContext, config: Pick<EcoPayoffConfig, 'civ' | 'age'>): Tech[] {
  const st = civStatus(ctx.trees, config.civ);
  const generic = PAYOFF_BASELINE.map((id) => ctx.core.techById[id]).filter(
    (t): t is Tech => !!t && isCivTechEnabled(t, config.civ, st) && treeNodeEarliestAge(ctx.trees, config.civ, 't', t.id) <= config.age,
  );
  const civTechs = payoffCivTargets(ctx, config).filter((t) => !PAYOFF_BASELINE.some((id) => id === t.id));
  return [...generic, ...civTechs];
}

/** issue 2614：收益页专用免费科技判定（覆盖法兰克 14/13/12、维京 213/249、缅甸伐木、波希米亚采矿）。 */
export function freePayoffTechs(ctx: ProductionContext, config: Pick<EcoPayoffConfig, 'civ' | 'age'>): Set<number> {
  const entries = (own(DAT.civs, config.civ)?.bonus ?? []).filter((r) => r.age <= config.age);
  const zeroes = entries.flatMap((r) => r.eco).filter((e) => e.tid !== undefined && e.op === 'set' && e.v === 0);
  const resName: Record<string, string> = { Food: '食物', Wood: '木材', Gold: '黄金', Stone: '石料' };
  return new Set(
    payoffAvailable(ctx, config)
      .filter((t) => {
        const zeros = zeroes.filter((e) => e.tid === t.id);
        return (
          zeros.some((e) => e.what === '研究时间') &&
          Object.entries(t.cost)
            .filter(([, v]) => v > 0)
            .every(([r]) => zeros.some((e) => e.what === resName[r]))
        );
      })
      .map((t) => t.id),
  );
}

/** 非零倍率读取 eco（其科研 op 已修正），零值由 effects 保留的明确 set0 补齐；TC 科技纳入波斯 workRate。 */
export function payoffResearch(config: Pick<EcoPayoffConfig, 'civ' | 'age'>, t: Tech) {
  const base = eco.techs[t.id] ?? eco.civEcoTechs?.[t.id];
  const cost: Cost = { ...(base?.cost ?? t.cost) };
  let time = base?.researchTime ?? t.rt;
  let allCost = 1,
    allTime = 1;
  const notes: string[] = [],
    warnings: string[] = [];
  const rows = [...(own(eco.civEco, config.civ) ?? [])].filter((r) => r.age <= config.age).sort((a, b) => a.age - b.age);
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
  const tcWorkRate = t.b === TC_BY_AGE[0] ? payoffTcWorkRate(config.civ, config.age) : 1;
  if (tcWorkRate !== 1) {
    time /= tcWorkRate;
    notes.push('当前时代的城镇中心工作效率');
  }
  const resourceName: Record<string, GatherRes> = { 食物: 'Food', 木材: 'Wood', 黄金: 'Gold', 石料: 'Stone' };
  for (const row of own(DAT.civs, config.civ)?.bonus ?? []) {
    if (row.age > config.age) continue;
    for (const e of row.eco)
      if (e.tid === t.id && e.op === 'set' && e.v === 0) {
        if (e.what === '研究时间') time = 0;
        else if (e.what && resourceName[e.what]) cost[resourceName[e.what]!] = 0;
        notes.push(e.what === '研究时间' ? '文明免研究时间' : `文明免${e.what ?? '科研费用'}`);
      }
  }
  PAYOFF_RESOURCES.forEach((r) => {
    if (cost[r] !== undefined) cost[r] = Math.max(0, Math.round(cost[r]!));
  });
  if (!Number.isFinite(time) || time < 0 || PAYOFF_RESOURCES.some((r) => !Number.isFinite(cost[r] ?? 0))) warnings.push('费用或研究时间不是有效数值。');
  return { cost, time, tcWorkRate, notes: unique(notes), warnings: unique(warnings) };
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
  /** false 表示该资源的采集模型在当前阻断条件下不可靠，界面不得输出其分项数值。 */
  reliable: boolean;
}

export interface EcoPayoffResult {
  state: 'ready' | 'already' | 'free' | 'invalid';
  targetCategory: PayoffTargetCategory | null;
  precision: PayoffPrecision;
  errors: string[];
  warnings: string[];
  omissions: PayoffOmission[];
  blockingReasons: PayoffBlockingReason[];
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
  tcOccupancy: PayoffTcOccupancy | null;
  farmReseed: PayoffFarmReseed | null;
}

function collectMissingPrereqIds(ctx: ProductionContext, id: number, known: ReadonlySet<number>): number[] {
  const missing: number[] = [];
  const seen = new Set<number>([id]);
  let cur = ctx.core.techById[id]?.pre ?? null;
  while (cur != null && !seen.has(cur)) {
    seen.add(cur);
    if (!known.has(cur)) missing.unshift(cur);
    cur = ctx.core.techById[cur]?.pre ?? null;
  }
  return missing;
}

export function calculateEcoPayoff(ctx: ProductionContext, config: EcoPayoffConfig): EcoPayoffResult {
  const errors: string[] = [];
  const target = own(ctx.core.techById, config.target) ?? null;
  const targetCategory = payoffTargetCategory(config.target);
  const validCiv = civByEn(config.civ) !== undefined;
  const allowed = new Set(validCiv ? payoffAvailable(ctx, config).map((t) => t.id) : []);
  const free = validCiv ? freePayoffTechs(ctx, config) : new Set<number>();
  const known = new Set([...config.known, ...free]);
  if (!validCiv) errors.push('文明不存在，请重新选择。');
  if (![1, 2, 3, 4].includes(config.age)) errors.push('时代无效。');
  if (!isPayoffTargetId(config.target) || !target) errors.push('请选择支持的经济科技作为目标。');
  else if (!allowed.has(config.target)) errors.push(`${target.zh}在当前文明或时代不可用。`);
  for (const id of config.known) {
    if (allowed.has(id)) continue;
    const knownTech = own(ctx.core.techById, id);
    errors.push(knownTech ? `已有科技「${knownTech.zh}」在当前文明或时代不可用。` : `已有科技 ID ${id} 在当前文明或时代不可用。`);
  }
  const checkPre = (id: number, label: string) => {
    const missing = collectMissingPrereqIds(ctx, id, known);
    if (missing.length) {
      errors.push(`${label}缺少前置：${missing.map((m) => ctx.core.techById[m]?.zh ?? String(m)).join('、')}。请在已有科技中明确勾选。`);
    }
  };
  for (const id of known) if (allowed.has(id)) checkPre(id, `已有${ctx.core.techById[id]?.zh ?? '科技'}`);
  if (target && !known.has(target.id)) checkPre(target.id, target.zh);
  for (const r of PAYOFF_RESOURCES) {
    if (!/^\d+$/.test(config.workers[r]) || +config.workers[r] > 200) {
      errors.push(`${RES_ZH[r]}村民数须为 0–200 的整数。`);
    }
  }
  const distance = Number(config.distance),
    minutes = Number(config.minutes);
  if (!config.distance.trim() || !Number.isFinite(distance) || distance < 0 || distance > 10) errors.push('木金石单程距离须为 0–10 格。');
  if (typeof config.farmTiles !== 'number' || !Number.isFinite(config.farmTiles) || config.farmTiles < 0 || config.farmTiles > 10) {
    errors.push('农田单程距离须为 0–10 格。');
  }
  if (!config.minutes.trim() || !Number.isFinite(minutes) || minutes <= 0 || minutes > 120) errors.push('观察时长须大于 0 且不超过 120 分钟。');
  const emptyResult: EcoPayoffResult = {
    state: 'invalid',
    targetCategory,
    precision: 'complete',
    errors: unique(errors),
    warnings: [],
    omissions: [],
    blockingReasons: [],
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
    tcOccupancy: null,
    farmReseed: null,
  };
  if (errors.length || !target || !targetCategory) return emptyResult;

  const isKnown = known.has(target.id);
  const isFree = free.has(target.id);
  const state: EcoPayoffResult['state'] = isFree ? 'free' : isKnown ? 'already' : 'ready';
  const afterKnown = new Set([...known, target.id]);
  const availableTechIds = litTreeIds(ctx.trees, config.civ, 't');
  const farmTiles = config.farmTiles;
  const before = gatherModel(config.age, config.civ, { techIds: known, availableTechIds, walkTiles: distance, farmTiles, includeCivEcoTechs: true });
  const after = gatherModel(config.age, config.civ, { techIds: afterKnown, availableTechIds, walkTiles: distance, farmTiles, includeCivEcoTechs: true });
  const research = payoffResearch(config, target);
  const time = isKnown ? 0 : research.time;
  const cost = isKnown ? {} : research.cost;
  const isZeroResearch = time === 0 && PAYOFF_RESOURCES.every((r) => (cost[r] ?? 0) === 0);

  const workerCounts: Record<GatherRes, number> = {
    Food: +config.workers.Food,
    Wood: +config.workers.Wood,
    Gold: +config.workers.Gold,
    Stone: +config.workers.Stone,
  };
  const activeResources = new Set<GatherRes>();
  for (const r of PAYOFF_RESOURCES) {
    if (workerCounts[r] > 0 || (cost[r] ?? 0) > 0) activeResources.add(r);
  }
  if (targetCategory === 'farm' && workerCounts.Food > 0) activeResources.add('Wood');

  const gatherSources = [
    ...gatherUnsupportedSources(config.age, config.civ, { techIds: known, availableTechIds, farmTiles }),
    ...gatherUnsupportedSources(config.age, config.civ, { techIds: afterKnown, availableTechIds, farmTiles }),
  ].filter((x) => isEcoPayoffGatherWarningRelevant(x.key, activeResources, farmTiles));

  const beforeFarmFood = targetCategory === 'farm' ? evaluateFarmFoodForKnown(ctx, config.civ, known) : null;
  const afterFarmFood = targetCategory === 'farm' ? evaluateFarmFoodForKnown(ctx, config.civ, afterKnown) : null;
  const farmFoodStatus =
    targetCategory === 'farm' ? (beforeFarmFood?.status === 'known' && afterFarmFood?.status === 'known' ? 'known' : 'pending') : null;

  const precisionEval =
    state === 'ready'
      ? evaluatePayoffPrecision({
          civ: config.civ,
          age: config.age,
          targetId: target.id,
          targetCategory,
          isKnown,
          isFree,
          isZeroResearch,
          cost,
          workers: workerCounts,
          activeResources,
          farmTiles,
          beforeFarmRate: before.rate.farm,
          relevantGatherSources: gatherSources,
          researchWarnings: research.warnings,
          farmFoodStatus,
        })
      : { precision: 'complete' as PayoffPrecision, omissions: [], blockingReasons: [], unreliableResources: new Set<GatherRes>(), warnings: [] };

  const effectiveWindowSec = Math.max(0, minutes * 60 - time);
  const resources: PayoffResource[] = PAYOFF_RESOURCES.map((key) => {
    const beforeRate = before.rate[TASK[key]],
      afterRate = after.rate[TASK[key]],
      workers = workerCounts[key];
    const delta = workers * (afterRate - beforeRate);
    return {
      key,
      workers,
      beforeRate,
      afterRate,
      beforeIncome: workers * beforeRate * 60,
      afterIncome: workers * afterRate * 60,
      gainPerMinute: delta * 60,
      gain: delta * effectiveWindowSec,
      cost: cost[key] ?? 0,
      reliable: !precisionEval.unreliableResources.has(key),
    };
  });

  const investment = resources.reduce((n, r) => n + r.cost / r.beforeRate, 0);
  const blocked = precisionEval.precision === 'blocked';
  const farmReseed =
    state === 'ready' &&
    targetCategory === 'farm' &&
    !blocked &&
    beforeFarmFood?.value != null &&
    afterFarmFood?.value != null
      ? buildFarmReseed({
          core: ctx.core,
          civ: config.civ,
          age: config.age,
          beforeFoodAmount: beforeFarmFood.value,
          afterFoodAmount: afterFarmFood.value,
          foodWorkers: workerCounts.Food,
          beforeFarmRate: before.rate.farm,
          afterFarmRate: after.rate.farm,
          beforeWoodRate: before.rate.wood,
          effectiveWindowSec,
        })
      : null;

  const baseLabourGainPerSec = resources.reduce((n, r) => n + r.gainPerMinute / 60 / r.beforeRate, 0);
  const labourGainPerSecond = farmReseed ? farmReseed.immediateLabourGainPerSec + farmReseed.reseedLabourGainPerSec : baseLabourGainPerSec;
  const windowLabourGain = farmReseed ? labourGainPerSecond * effectiveWindowSec : resources.reduce((n, r) => n + r.gain / r.beforeRate, 0);
  const balance = state === 'ready' && !blocked && labourGainPerSecond > 0 ? time + investment / labourGainPerSecond : null;

  const tcOccupancy =
    state === 'ready' && targetCategory === 'wheel'
      ? buildTcOccupancy({
          core: ctx.core,
          civ: config.civ,
          age: config.age,
          researchSeconds: time,
          tcWorkRate: research.tcWorkRate,
          farmTiles,
          foodWorkers: workerCounts.Food,
          labourGainPerSecond,
          blocked,
        })
      : null;

  return {
    ...emptyResult,
    state,
    precision: precisionEval.precision,
    errors: [],
    warnings: precisionEval.warnings,
    omissions: precisionEval.omissions,
    blockingReasons: precisionEval.blockingReasons,
    extraNotes: state === 'ready' ? civEcoExtraNotes(target.id) : [],
    resources,
    time,
    cost,
    costNotes: research.notes,
    investment,
    labourGainPerSecond,
    balance,
    windowLabourGain,
    complete: precisionEval.precision === 'complete',
    tcOccupancy,
    farmReseed,
  };
}
