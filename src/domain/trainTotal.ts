/**
 * 同文明、同时代的多形态训练总价。
 * 单价只走 unitCost（内部先 discountedCost）；能否训练沿用 productionUnits。
 * 不把研究费、升级费或示意数量写进结果。
 */
import { civByEn } from '../data';
import { militaryTechAge, trainingUnitAge } from './availabilityAge';
import { priceAge } from './costDiscount';
import { applicableTrainingTechs, type TrainingCostTech } from './duelTrainingCost';
import {
  DEFAULT_PRODUCTION,
  PRODUCTION_UNLOCK_TECH_IDS,
  freeProductionTechs,
  productionBuildings,
  productionTechAge,
  productionTechs,
  productionUnits,
  type ProductionConfig,
  type ProductionContext,
} from './productionCatalog';
import { clampSaxonControlled } from './frontlineRoute';
import { AGE_ZH, RES_ZH } from './ratings';
import { makeSimContext } from './simulator';
import { batchesForQty, deliveredQty, unitTrainCount } from './trainBatch';
import type { Cost, Tech, Unit } from './types';
import { unitCost, type UnitCostTech } from './unitCost';
import { DAT } from './datEffects';
import { applicablePopSpaceTechs, validPopulationEffectsOf, type PopSpaceTechOption } from './unitPopulation';

export const TRAIN_TOTAL_QTY_MAX = 1000;
export const TRAIN_TOTAL_DEFAULT_AGE = 4;
const RES = ['Food', 'Wood', 'Gold', 'Stone'] as const;
const UNLOCK_IDS: readonly number[] = PRODUCTION_UNLOCK_TECH_IDS;

export interface TrainTotalRow {
  unit: number;
  qty: string;
}
export interface TrainTotalConfig {
  civ: string;
  age: number | null;
  /** 链接里显式写出、但不是 1–4 的时代原文。合法或缺失时为 null。 */
  ageRaw: string | null;
  techs: number[];
  rows: TrainTotalRow[];
  /** 撒克逊已控城镇中心与城堡数（0..4，缺省 0，issue 2636）。 */
  saxonTcCastles?: number;
}
export interface TrainTotalLine {
  unit: Unit | null;
  trainCount: number;
  qty: string;
  qtyValue: number | null;
  billedBatches: number | null;
  deliveredQty: number | null;
  status: 'ok' | 'pending' | 'badqty' | 'unavail';
  reason: string;
  /** 右栏原因，已带「第 n 行」。 */
  summary: string;
  needUnlockId: number | null;
  unlockName: string;
  unlockSelectable: boolean;
  cost: Cost | null;
  subtotal: Cost | null;
  notes: string[];
  pricingProblems?: string[];
  blockingPricingProblems?: string[];
}
export interface TrainTotalTechChoice {
  id: number;
  zh: string;
  tech: Tech | null;
  panel: 'unlock' | 'cost';
  selected: boolean;
  selectable: boolean;
  free: boolean;
  invalidReason: string;
  hint: string;
  appliedSomewhere: boolean;
  supported: boolean;
  partial: boolean;
  /** 费用、人口空间或二者兼有；缺省等同 cost（兼容既有调用方）。 */
  effectKind?: 'cost' | 'pop-space' | 'both';
}
export interface TrainTotalEvaluation {
  blocked: string[];
  lines: TrainTotalLine[];
  total: Cost;
  validCount: number;
  incomplete: boolean;
  techs: TrainTotalTechChoice[];
  invalidTechIds: number[];
}

export function emptyTrainTotal(civ = DEFAULT_PRODUCTION.civ, age = TRAIN_TOTAL_DEFAULT_AGE): TrainTotalConfig {
  return { civ, age, ageRaw: null, techs: [], rows: [] };
}

export function encodeTrainTotal(config: TrainTotalConfig): string {
  const params = new URLSearchParams();
  params.set('mode', 'train-total');
  params.set('civ', config.civ);
  params.set('age', config.ageRaw != null ? config.ageRaw : String(config.age ?? TRAIN_TOTAL_DEFAULT_AGE));
  if (config.techs.length) params.set('techs', [...new Set(config.techs)].sort((a, b) => a - b).join(','));
  if (config.rows.length) params.set('units', config.rows.map((row) => `${row.unit}:${row.qty}`).join(','));
  const stc = clampSaxonControlled(config.saxonTcCastles);
  if (config.civ === 'Saxons' && stc > 0) params.set('stc', String(stc));
  return params.toString();
}

export function pickNewUnit(availableIds: readonly number[]): number {
  return availableIds[0] ?? 0;
}

export function defaultTrainUnit(ctx: ProductionContext, config: TrainTotalConfig): number {
  if (!civLegal(config.civ) || config.age == null) return 0;
  return pickNewUnit(productionUnits(ctx, shell(config.civ, config.age, config.techs)).map((unit) => unit.id));
}

const heroLimitOf = (unit: Pick<Unit, 'trainLimit'> | null | undefined): number | null =>
  unit && typeof unit.trainLimit === 'number' && Number.isFinite(unit.trainLimit) && unit.trainLimit > 0 ? Math.trunc(unit.trainLimit) : null;

/** 新增或切换至某单位时的默认数量（唯一英雄默认限额，成对训练单位默认 2，常规单位默认 1）。 */
export function defaultTrainQty(unit: Pick<Unit, 'trainCount' | 'trainLimit'> | null | undefined): string {
  const lim = heroLimitOf(unit);
  return lim !== null ? String(lim) : String(unitTrainCount(unit));
}

function shell(civ: string, age: number, techs: number[]): ProductionConfig {
  return { civ, age, techs, walk: 0, farm: 0, rows: [] };
}
function civLegal(civ: string) {
  return civByEn(civ) !== undefined;
}
function civZh(civ: string) {
  return civByEn(civ)?.zh ?? civ;
}
function asInput(tech: Tech): UnitCostTech {
  return { id: tech.id, en: tech.en, zh: tech.zh };
}
function qtyOf(raw: string): number | null {
  if (!/^[1-9]\d*$/.test(raw)) return null;
  const n = Number(raw);
  return Number.isSafeInteger(n) && n <= TRAIN_TOTAL_QTY_MAX ? n : null;
}
function scale(cost: Cost, n: number): Cost {
  const out: Cost = {};
  for (const key of RES) {
    const value = cost[key];
    if (!value) continue;
    out[key] = value * n;
  }
  return out;
}
function addCost(total: Cost, part: Cost) {
  for (const key of RES) {
    const value = (total[key] ?? 0) + (part[key] ?? 0);
    if (value) total[key] = Math.round(value * 1000) / 1000;
  }
}
function formatDelta(n: number) {
  const abs = Math.abs(Math.round(n * 1000) / 1000);
  const text = Number.isInteger(abs) ? String(abs) : String(abs);
  return `${n > 0 ? '+' : '−'}${text}`;
}
function listed(ctx: ProductionContext, civ: string, age: number, id: number) {
  return productionTechs(ctx, { civ, age }).some((tech) => tech.id === id);
}
function unlockNames(ctx: ProductionContext, civ: string, age: number, id: number): string[] {
  const tech = ctx.core.techById[id];
  if (!tech || !tech.civs.includes(civ)) return [];
  const probeAge = Math.max(age, productionTechAge(tech, civ));
  if (!listed(ctx, civ, probeAge, id)) return [];
  const before = new Set(productionUnits(ctx, shell(civ, probeAge, [])).map((unit) => unit.id));
  return productionUnits(ctx, shell(civ, probeAge, [id]))
    .filter((unit) => !before.has(unit.id))
    .sort((a, b) => a.id - b.id)
    .map((unit) => unit.zh);
}
function ageReason(tech: Tech, civ: string) {
  const need = productionTechAge(tech, civ);
  return `${tech.zh}在当前时代不可用，已停止计入。${AGE_ZH[need] ?? ''}起可研究。`;
}
function rowSummary(index: number, name: string, reason: string, badQty: boolean) {
  if (badQty) return `第 ${index + 1} 行训练数量须为 1–1000 的整数，未计入下面的小计。`;
  return `第 ${index + 1} 行${name ? `（${name}）` : ''}：${reason}`;
}

function blocker(ctx: ProductionContext, config: TrainTotalConfig, unit: Unit) {
  if (config.age == null) return null;
  const age = config.age;
  if (productionBuildings(ctx, shell(config.civ, age, config.techs), unit).length) return null;
  for (const id of UNLOCK_IDS) {
    const tech = ctx.core.techById[id];
    if (!tech) continue;
    const need = productionTechAge(tech, config.civ);
    const probeAge = Math.max(age, need);
    const rest = config.techs.filter((item) => item !== id);
    const without = productionBuildings(ctx, shell(config.civ, probeAge, rest), unit);
    const withTech = productionBuildings(ctx, shell(config.civ, probeAge, [...rest, id]), unit);
    if (without.length || !withTech.length) continue;
    return { id, name: tech.zh, selectable: age >= need && listed(ctx, config.civ, age, id), selected: config.techs.includes(id), need };
  }
  return null;
}

function quoteRow(config: TrainTotalConfig, unit: Unit, inputs: UnitCostTech[], selected: TrainTotalTechChoice[]) {
  const tier = priceAge(unit.age, config.age);
  const priced = unitCost(
    { id: unit.id, cost: unit.cost, datClass: unit.datClass },
    config.civ,
    tier,
    inputs,
    { saxonsControlled: clampSaxonControlled(config.saxonTcCastles) },
  );
  const notes: string[] = [];
  const name = civZh(config.civ);
  for (const line of priced.discount.applied) notes.push(`已计入：${name} ${line.text}`);
  const pricingProblems = priced.discount.unsupported.map((line) => `折扣未计入：${line.text || line.label}`);
  const blockingPricingProblems = [...pricingProblems];
  notes.push(...pricingProblems);
  const byId = new Map(inputs.map((item) => [item.id, item]));
  const applied = new Set<number>();
  const stepped: UnitCostTech[] = [];
  let prev = unitCost({ id: unit.id, cost: unit.cost }, config.civ, tier, []).cost;
  for (const item of priced.appliedTechs) {
    const tech = byId.get(item.id);
    if (!tech) continue;
    stepped.push(tech);
    const next = unitCost({ id: unit.id, cost: unit.cost }, config.civ, tier, stepped).cost;
    const changes = RES.flatMap((key) => {
      const delta = (next[key] ?? 0) - (prev[key] ?? 0);
      return delta === 0 ? [] : [`${RES_ZH[key]} ${formatDelta(delta)}`];
    });
    notes.push(changes.length ? `已计入：${item.zh}（${changes.join('，')}）` : `已计入：${item.zh}`);
    applied.add(item.id);
    prev = next;
  }
  const choiceById = new Map(selected.map((choice) => [choice.id, choice]));
  const undecoded = new Set<number>();
  for (const item of priced.undecoded) {
    if (undecoded.has(item.techId)) continue;
    undecoded.add(item.techId);
    const choice = choiceById.get(item.techId);
    const note = applied.has(item.techId)
      ? `已按可解码条目计入：${item.tech}；另含未解码资源或条件效果，结果仅为估算。`
      : choice?.partial
        ? `${item.tech}含未解码资源或条件效果，对本单位未改单价，结果仅为估算。`
        : `未能完整计入：${item.tech}，单价未改。`;
    pricingProblems.push(note);
    if (!(choice?.supported && choice.partial)) blockingPricingProblems.push(note);
    notes.push(note);
  }
  for (const choice of selected) {
    if (choice.panel !== 'cost' || !choice.selected || choice.invalidReason || applied.has(choice.id) || undecoded.has(choice.id)) continue;
    if (choice.effectKind === 'pop-space') {
      const pop = popSpaceHit(choice.tech, unit);
      if (pop !== null) notes.push(`已计入：${choice.zh}（每只占 ${fmtPopSpace(pop)} 人口，单价未改）`);
      continue;
    }
    notes.push(`已选${choice.zh}，不作用于该单位，单价未改。`);
  }
  return { cost: priced.cost, notes, applied: [...applied], pricingProblems, blockingPricingProblems };
}

/** 跨单位合并训练总价候选费用科技：保守保留 partial（任一单位为 partial 即保持 partial=true），与 mixedDuel 一致。 */
export function mergeTrainTotalCostTech(prev: TrainingCostTech | undefined, item: TrainingCostTech): TrainingCostTech {
  if (!prev) return item;
  const supported = prev.supported || item.supported;
  const partial = Boolean(prev.partial || item.partial);
  return partial ? { tech: item.tech, supported, partial: true } : { tech: item.tech, supported };
}

function popSpaceHit(tech: Tech | null | undefined, unit: Unit | null | undefined): number | null {
  if (!tech || !unit) return null;
  let pop: number | null = null;
  for (const effect of validPopulationEffectsOf(DAT.techs[tech.en]?.eco ?? [])) {
    if (effect.t?.includes(unit.id)) pop = Math.abs(effect.v);
  }
  return pop;
}
function fmtPopSpace(pop: number): string {
  const rounded = Math.round(pop * 1000) / 1000;
  return Number.isInteger(rounded) ? String(rounded) : String(rounded);
}

export function evaluateTrainTotal(ctx: ProductionContext, config: TrainTotalConfig): TrainTotalEvaluation {
  const blocked: string[] = [];
  if (!civLegal(config.civ)) blocked.push('文明无效，请重新选择。');
  if (config.age == null) blocked.push('时代无效，请重新选择。');
  const age = config.age;
  const open = blocked.length === 0 && age != null;
  const unlocks: TrainTotalTechChoice[] = [];
  for (const id of UNLOCK_IDS) {
    const tech = ctx.core.techById[id];
    const selected = config.techs.includes(id);
    const names = open ? unlockNames(ctx, config.civ, age!, id) : [];
    if (!selected && !names.length) continue;
    const selectable = open && names.length > 0 && listed(ctx, config.civ, age!, id);
    let invalidReason = '';
    if (selected && !selectable) {
      if (!tech) invalidReason = `科技 ${id} 无法识别，已停止计入。`;
      else if (!civLegal(config.civ) || !tech.civs.includes(config.civ)) invalidReason = `${tech.zh}在当前文明不可用，已停止计入。`;
      else if (age == null || productionTechAge(tech, config.civ) > age) invalidReason = ageReason(tech, config.civ);
      else invalidReason = `${tech.zh}在当前条件下不可用，已停止计入。`;
    }
    const when =
      !selected && !selectable && tech && civLegal(config.civ) && tech.civs.includes(config.civ)
        ? `${AGE_ZH[productionTechAge(tech, config.civ)] ?? ''}起可研究。`
        : '';
    const lead = names.length ? `用于解锁${names.join('、')}，不改变单价。研究费用不含在合计里。` : '这项科技当前不能解锁可训练形态。研究费用不含在合计里。';
    unlocks.push({
      id,
      zh: tech?.zh ?? `科技 ${id}`,
      tech: tech ?? null,
      panel: 'unlock',
      selected,
      selectable,
      free: false,
      invalidReason,
      hint: [lead, when, invalidReason].filter(Boolean).join(''),
      appliedSomewhere: false,
      supported: true,
      partial: false,
    });
  }

  const found = new Map<number, TrainingCostTech>();
  const popFound = new Map<number, { option: PopSpaceTechOption; affectedUnitIds: number[] }>();
  if (open) {
    const sim = makeSimContext(ctx.core.techs, ctx.trees);
    const units = productionUnits(ctx, shell(config.civ, age!, [...UNLOCK_IDS]));
    for (const unit of units) {
      for (const item of applicableTrainingTechs(sim, unit, config.civ, age!)) {
        if (UNLOCK_IDS.includes(item.tech.id)) continue;
        found.set(item.tech.id, mergeTrainTotalCostTech(found.get(item.tech.id), item));
      }
      for (const option of applicablePopSpaceTechs(sim, unit, config.civ, age!)) {
        if (UNLOCK_IDS.includes(option.tech.id)) continue;
        const existing = popFound.get(option.tech.id);
        if (existing) {
          if (!existing.affectedUnitIds.includes(unit.id)) existing.affectedUnitIds.push(unit.id);
        } else popFound.set(option.tech.id, { option, affectedUnitIds: [unit.id] });
      }
    }
  }
  const free = open ? freeProductionTechs(ctx, { civ: config.civ, age: age! }) : new Set<number>();
  const costs: TrainTotalTechChoice[] = [];
  const effectTechIds = [...new Set([...found.keys(), ...popFound.keys()])].sort((a, b) => a - b);
  for (const techId of effectTechIds) {
    const item = found.get(techId);
    const popItem = popFound.get(techId);
    const tech = item?.tech ?? popItem?.option.tech;
    if (!tech) continue;
    const partial = Boolean(item?.partial);
    const effectKind: NonNullable<TrainTotalTechChoice['effectKind']> = item && popItem ? 'both' : popItem ? 'pop-space' : 'cost';
    if (free.has(tech.id)) {
      costs.push({
        id: tech.id,
        zh: tech.zh,
        tech,
        panel: 'cost',
        selected: true,
        selectable: false,
        free: true,
        invalidReason: '',
        hint: effectKind === 'pop-space' ? '免费，已计入人口效果。研究费用不计。' : '免费，已计入。研究费用不计。',
        appliedSomewhere: false,
        supported: item?.supported ?? true,
        partial,
        effectKind,
      });
      continue;
    }
    costs.push({
      id: tech.id,
      zh: tech.zh,
      tech,
      panel: 'cost',
      selected: config.techs.includes(tech.id),
      selectable: true,
      free: false,
      invalidReason: '',
      hint: '',
      appliedSomewhere: false,
      supported: item?.supported ?? true,
      partial,
      effectKind,
    });
  }
  for (const id of config.techs) {
    if (UNLOCK_IDS.includes(id) || found.has(id) || popFound.has(id)) continue;
    const tech = ctx.core.techById[id];
    const need = tech ? militaryTechAge(config.civ, tech.id, tech.age) : null;
    let invalidReason = `科技 ${id} 无法识别，已停止计入。`;
    if (tech && (!civLegal(config.civ) || !tech.civs.includes(config.civ))) invalidReason = `${tech.zh}在当前文明不可用，已停止计入。`;
    else if (tech && (age == null || need! > age)) invalidReason = `${tech.zh}在当前时代不可用，已停止计入。${AGE_ZH[need!] ?? ''}起可研究。`;
    else if (tech) invalidReason = `${tech.zh}在当前条件下不可用，已停止计入。`;
    costs.push({
      id,
      zh: tech?.zh ?? `科技 ${id}`,
      tech: tech ?? null,
      panel: 'cost',
      selected: true,
      selectable: false,
      free: false,
      invalidReason,
      hint: invalidReason,
      appliedSomewhere: false,
      supported: false,
      partial: false,
    });
  }
  for (const choice of costs) {
    if (choice.free || choice.invalidReason || choice.hint) continue;
    if (choice.effectKind === 'pop-space') {
      if (!choice.selected) {
        const pop = popFound.get(choice.id)?.option.effectivePopSpace;
        choice.hint = `可选。仅影响人口占用（每只占 ${fmtPopSpace(pop ?? 1)} 人口），不改训练单价，研究费用不计。`;
      }
      continue;
    }
    if (!choice.selected)
      choice.hint = choice.partial
        ? '可选。部分费用条目可计入，另含未解码的条件或资源触发效果；研究费用不计。'
        : '可选。只作用于能够完整计入的单位，研究费用不计。';
    else if (!choice.supported) choice.hint = '已选，费用效果未能完整计入，单价未改。研究费用不计。';
    else if (choice.partial) choice.hint = '已选，部分费用条目可计入，另含未解码效果。研究费用不计。';
    else choice.hint = '已选。研究费用不计。';
  }

  const active: UnitCostTech[] = [];
  for (const choice of costs) {
    if (choice.selected && !choice.invalidReason && choice.tech && choice.effectKind !== 'pop-space') active.push(asInput(choice.tech));
  }
  const lines: TrainTotalLine[] = [];
  const total: Cost = {};
  let incomplete = costs.some((choice) => choice.selected && !choice.invalidReason && (!choice.supported || choice.partial));
  const appliedSomewhere = new Set<number>();
  config.rows.forEach((row, index) => {
    const unit = row.unit ? (ctx.core.unitById[row.unit] ?? null) : null;
    const trainCount = unitTrainCount(unit);
    const base = {
      trainCount,
      qty: row.qty,
      qtyValue: qtyOf(row.qty),
      billedBatches: null as number | null,
      deliveredQty: null as number | null,
      needUnlockId: null as number | null,
      unlockName: '',
      unlockSelectable: false,
      cost: null as Cost | null,
      subtotal: null as Cost | null,
      notes: [] as string[],
    };
    if (!open) {
      const reason = '文明或时代无效，未计入下面的小计。';
      lines.push({ ...base, unit, status: row.unit ? 'unavail' : 'pending', reason, summary: rowSummary(index, unit?.zh ?? '', reason, false) });
      return;
    }
    if (!row.unit) {
      const reason = '请选择当前可训练的单位形态。未计入下面的小计。';
      lines.push({ ...base, unit: null, status: 'pending', reason, summary: rowSummary(index, '', reason, false) });
      return;
    }
    if (!unit) {
      const reason = '无法识别该单位形态，行已保留，未计入下面的小计。';
      lines.push({ ...base, unit: null, status: 'unavail', reason, summary: rowSummary(index, '', reason, false) });
      return;
    }
    const buildings = productionBuildings(ctx, shell(config.civ, age!, config.techs), unit);
    if (!buildings.length) {
      const gate = blocker(ctx, config, unit);
      let reason = '当前条件下不可训练，未计入下面的小计。';
      if (!unit.civs.includes(config.civ)) reason = '本文明没有这个单位形态，未计入下面的小计。';
      else if (gate && gate.selected && !gate.selectable)
        reason = `需要已研究${gate.name}才能训练。${gate.name}在当前时代不可用，已停止计入。${AGE_ZH[gate.need] ?? ''}起可研究。研究费用不计。未计入下面的小计。`;
      else if (gate && gate.selectable) reason = `需要已研究${gate.name}才能训练，研究费用不计。未计入下面的小计。`;
      else if (gate) reason = `需要已研究${gate.name}才能训练。当前还不能研究${gate.name}。研究费用不计。未计入下面的小计。`;
      else if (trainingUnitAge(config.civ, unit.id, unit.age) > age!) reason = '当前时代尚未到达该形态，未计入下面的小计。';
      lines.push({
        ...base,
        unit,
        status: 'unavail',
        reason,
        summary: rowSummary(index, unit.zh, reason, false),
        needUnlockId: gate && !gate.selected ? gate.id : null,
        unlockName: gate?.name ?? '',
        unlockSelectable: !!gate && !gate.selected && gate.selectable,
      });
      return;
    }
    const lim = heroLimitOf(unit);
    if (lim !== null && /^\d+$/.test(row.qty) && Number(row.qty) > lim) {
      const reason = `同场仅限 ${lim} 名，请减少数量。`;
      lines.push({ ...base, unit, qtyValue: qtyOf(row.qty), status: 'badqty', reason, summary: `第 ${index + 1} 行（${unit.zh}）：${reason}` });
      return;
    }
    const count = qtyOf(row.qty);
    if (count == null) {
      const reason = lim === null ? '训练数量须为 1–1000 的整数，未计入下面的小计。' : lim === 1 ? '训练数量须为 1（同场限 1 名），未计入下面的小计。' : `训练数量须为 1–${lim} 的整数，未计入下面的小计。`;
      lines.push({ ...base, unit, status: 'badqty', reason, summary: rowSummary(index, unit.zh, reason, lim === null) });
      return;
    }
    const quote = quoteRow(config, unit, active, costs);
    if (quote.pricingProblems.length) incomplete = true;
    for (const id of quote.applied) appliedSomewhere.add(id);
    const billedBatches = batchesForQty(count, trainCount);
    const subtotal = scale(quote.cost, billedBatches);
    lines.push({ ...base, unit, qtyValue: count, billedBatches, deliveredQty: deliveredQty(count, trainCount), status: 'ok', reason: '', summary: '', cost: quote.cost, subtotal, notes: quote.notes, ...(quote.pricingProblems.length ? { pricingProblems: quote.pricingProblems } : {}), ...(quote.blockingPricingProblems.length ? { blockingPricingProblems: quote.blockingPricingProblems } : {}) });
  });
  const heroBuckets = new Map<number, { lim: number; name: string; idxs: number[]; sum: number }>();
  lines.forEach((line, idx) => {
    const lim = line.status === 'unavail' ? null : heroLimitOf(line.unit);
    if (!line.unit || lim === null) return;
    const raw = config.rows[idx]!.qty;
    const cur = heroBuckets.get(line.unit.id) ?? { lim, name: line.unit.zh, idxs: [], sum: 0 };
    cur.idxs.push(idx);
    cur.sum += /^\d+$/.test(raw) ? Number(raw) : 0;
    heroBuckets.set(line.unit.id, cur);
  });
  for (const bucket of heroBuckets.values()) {
    if (bucket.idxs.length < 2 || bucket.sum <= bucket.lim) continue;
    const dupMsg = bucket.idxs.length === 2 ? `${bucket.name}合计 ${bucket.sum} 名，请删除一行。` : `${bucket.name}合计 ${bucket.sum} 名，请移除重复行。`;
    for (const idx of bucket.idxs) {
      const line = lines[idx]!, raw = config.rows[idx]!.qty;
      line.status = 'badqty';
      line.reason = /^\d+$/.test(raw) && Number(raw) > bucket.lim ? `同场仅限 ${bucket.lim} 名，请减少数量。` : dupMsg;
      line.summary = `第 ${idx + 1} 行（${bucket.name}）：${line.reason}`;
      line.billedBatches = null; line.deliveredQty = null; line.cost = null; line.subtotal = null;
    }
  }
  for (const line of lines) if (line.status === 'ok' && line.subtotal) addCost(total, line.subtotal);
  for (const choice of costs) {
    if (choice.effectKind === 'pop-space' && !choice.invalidReason) {
      const hitUnits = [...new Set(lines.flatMap((line) => {
        if (line.status !== 'ok' || !line.unit) return [] as string[];
        return popSpaceHit(choice.tech, line.unit) !== null ? [line.unit.zh] : [];
      }))];
      const firstHitLine = lines.find((line) => line.status === 'ok' && line.unit && popSpaceHit(choice.tech, line.unit) !== null);
      const pop = firstHitLine?.unit ? popSpaceHit(choice.tech, firstHitLine.unit) : null;
      if (!choice.selected) {
        // 未选文案已在通用扫描阶段给出；这里仅覆盖 free 之外遗漏的边界。
        if (!choice.hint) choice.hint = `可选。仅影响人口占用（每只占 ${fmtPopSpace(pop ?? 1)} 人口），不改训练单价，研究费用不计。`;
      } else if (hitUnits.length > 0) {
        choice.hint = `已选，仅影响人口占用（当前命中：${hitUnits.join('、')}，每只占 ${fmtPopSpace(pop ?? 1)} 人口），不改训练单价。研究费用不计。`;
      } else {
        choice.hint = '已选，仅影响人口占用，未命中当前已计入的单位，单价未改。研究费用不计。';
      }
      continue;
    }
    if (appliedSomewhere.has(choice.id)) {
      choice.appliedSomewhere = true;
      if (choice.selected && !choice.free && choice.supported && !choice.invalidReason) {
        choice.hint = choice.partial ? '已按可解码条目计入至少一行，另含未解码效果，合计仅为估算。研究费用不计。' : '已计入至少一行。研究费用不计。';
      }
    } else if (choice.selected && !choice.free && choice.supported && !choice.invalidReason) {
      choice.hint = choice.partial
        ? '已选，可解码费用条目未作用到当前已计入的单位，另含未解码效果，合计仅为估算。研究费用不计。'
        : '已选，没有作用到当前已计入的单位。研究费用不计。';
    }
  }
  const techs = [...unlocks, ...costs];
  return {
    blocked,
    lines,
    total,
    validCount: lines.filter((line) => line.status === 'ok').length,
    incomplete: incomplete && lines.some((line) => line.status === 'ok'),
    techs,
    invalidTechIds: techs.filter((tech) => tech.selected && tech.invalidReason).map((tech) => tech.id),
  };
}
