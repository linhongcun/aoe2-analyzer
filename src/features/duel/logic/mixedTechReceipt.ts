/**
 * 混编对战共用科技列表与单位行明细的统一逐行说明推导（纯函数，零 React/DOM 依赖）。
 * 严格按阵营、行序、兵种形态、时代、选中集、费用标志与同场逐行遥测交叉核对，不做整侧回退、默认零值或默认激活。
 */
import { BALLISTICS_TECH_ID, ballisticsScope } from '../../../domain/ballistics';
import { DAT } from '../../../domain/datEffects';
import { applicableTrainingTechs, type TrainingCostTech } from '../../../domain/duelTrainingCost';
import { detectUnitUnmodeled, type UnmodeledMechanism } from '../../../domain/duelUnmodeled';
import {
  getProjectileGuidanceScope,
  hasAnyPositiveDamageReflection,
  hasAnyPositiveTechCharge,
  hasPositiveEcoAttr,
  projectileGuidanceLabel,
} from '../../../domain/duelUnmodeledEco';
import { isModeledMeleeTrampleTech } from '../../../domain/meleeTrample';
import type { MixedSideInput } from '../../../domain/mixedDuelParams';
import { isModeledPassThroughTech, isModeledRangedSplashTech } from '../../../domain/rangedAoe';
import { AGE_ZH } from '../../../domain/ratings';
import { matchesScriptedTechUnit, scriptedTechMechanism } from '../../../domain/scriptedUnmodeled';
import type { Sim2dRowSpecialTelemetry, Sim2dRowSummary, Sim2dSpecialMechId } from '../../../domain/sim2d/types';
import { simTechs, type SimContext } from '../../../domain/simulator';
import { validPopulationEffectsOf } from '../../../domain/unitPopulation';
import type { Tech, Unit } from '../../../domain/types';
import { selectedTechsOf } from './duelSide';
import type { MixedSideView, MixedTechOption } from './mixedDuel';
import type { DuelResolvedOutcome, Sim2dFallbackNotice } from './sim2dAdapter';

export type MixedReceiptPhase = 'idle' | 'legacy' | 'stale' | 'invalid' | 'running' | 'error' | 'result';
export type MixedReceiptPillTone = 'good' | 'warn' | 'neutral';

export interface MixedReceiptPill {
  readonly text: string;
  readonly tone: MixedReceiptPillTone;
}

export interface MixedTechReceiptContext {
  readonly phase: MixedReceiptPhase;
  readonly predictedOverCap: boolean;
  readonly outcome: DuelResolvedOutcome | null;
  readonly opponents?: readonly Unit[];
  readonly opponentHasBuildings?: boolean;
}

export interface MixedTechScopeSegment {
  readonly key: string;
  readonly kind: 'effect' | 'excluded' | 'building' | 'garrison' | 'needs-check';
  readonly modePrefix?: '2D' | '仅 2D';
  readonly applyPrefix?: boolean;
  readonly rowCodes: readonly string[];
  readonly text: string;
  readonly isBallisticsChargeOnly?: boolean;
}

export interface MixedTechOptionReceipt {
  readonly useLegacyFixedFormat: boolean;
  readonly ageLabel: string;
  readonly pills: readonly MixedReceiptPill[];
  readonly segments: readonly MixedTechScopeSegment[];
}

export interface MixedRowReceiptItem {
  readonly key: string;
  readonly techId: number;
  readonly techZh: string;
  readonly modePrefix?: '2D' | '仅 2D';
  readonly effectText: string;
  readonly pill: MixedReceiptPill | null;
}

type VerdictKind = 'none' | 'active' | 'inactive' | 'zero-regen' | 'scope-only' | 'needs-check' | 'pending' | 'overcap-warn' | 'fallback' | 'unmodeled' | 'partial-cost';

interface RowEffectEntry {
  readonly rowIndex: number;
  readonly rowCode: string;
  readonly category: 'sim2d-special' | 'ballistics' | 'unmodeled' | 'cost' | 'pop-space' | 'fixed' | 'text' | 'needs-check';
  readonly requires2d: boolean;
  readonly checklistText: string;
  readonly rowText: string;
  readonly isBallisticsChargeOnly?: boolean;
  readonly verdictKind: VerdictKind;
  readonly pill: MixedReceiptPill | null;
}

const PILL_ACTIVE: MixedReceiptPill = { text: '已生效', tone: 'good' };
const PILL_INACTIVE: MixedReceiptPill = { text: '已判断，未触发', tone: 'neutral' };
const PILL_ZERO_REGEN: MixedReceiptPill = { text: '已计算，无回复', tone: 'neutral' };
const PILL_SCOPE_ONLY: MixedReceiptPill = { text: '仅说明适用范围', tone: 'neutral' };
const PILL_ONLY_2D: MixedReceiptPill = { text: '仅 2D 实算', tone: 'neutral' };
const PILL_UNMODELED: MixedReceiptPill = { text: '未建模', tone: 'warn' };
const PILL_PARTIAL_COST: MixedReceiptPill = { text: '带入时按估算', tone: 'neutral' };
const PILL_NEEDS_CHECK: MixedReceiptPill = { text: '待核对适用范围', tone: 'neutral' };
const DEFAULT_CTX: MixedTechReceiptContext = { phase: 'idle', predictedOverCap: false, outcome: null };

const rowCodeOf = (side: 'a' | 'b', rowIndex: number) => `${side.toUpperCase()}${rowIndex + 1}`;
const isFiniteNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isRowVerdict = (k: VerdictKind) => k === 'active' || k === 'inactive' || k === 'zero-regen';
const stripTechSuffix = (pill: string, techZh: string) => (pill.endsWith(` · ${techZh}`) ? pill.slice(0, -techZh.length - 3) : pill);

function hasAnyPositiveAttrTarget(eco: readonly { a?: number; t?: readonly number[] }[] | undefined, attr: number, minSet: number): boolean {
  if (!eco?.length) return false;
  const targets = new Set<number>();
  for (const item of eco) if (item.a === attr && item.t?.length) for (const id of item.t) targets.add(id);
  for (const id of targets) if (hasPositiveEcoAttr(eco as Parameters<typeof hasPositiveEcoAttr>[0], id, attr, minSet)) return true;
  return false;
}

function techHasScopedSpecialTarget(tech: Tech): boolean {
  if (tech.id === BALLISTICS_TECH_ID || DAT.projectilePoison?.[tech.en] || getProjectileGuidanceScope(tech.en) || scriptedTechMechanism(tech.en)) {
    return true;
  }
  const eco = DAT.techs[tech.en]?.eco;
  if (!eco?.length) return false;
  return (
    hasAnyPositiveAttrTarget(eco, 109, 1e-9) ||
    hasAnyPositiveAttrTarget(eco, 102, 1) ||
    hasAnyPositiveAttrTarget(eco, 107, 1) ||
    hasAnyPositiveDamageReflection(eco) ||
    hasAnyPositiveTechCharge(eco)
  );
}

function specialMechEffectLabel(m: UnmodeledMechanism, techZh: string): string {
  if (m.sim2dMechId === 'regen') return '战斗中回复生命';
  if (m.sim2dMechId === 'formation-aura') {
    if (m.techId === 1070) return '邻近长矛兵系或白毦兵时提高生命上限';
    if (m.techId === 1464) return '附近其他步兵达标时增加护甲';
    return '附近合格友军达标时获得编队增益';
  }
  if (m.sim2dMechId === 'projectile-guidance') {
    const scope = m.techEn ? getProjectileGuidanceScope(m.techEn) : undefined;
    return (scope ? projectileGuidanceLabel(scope) : null) ?? '弹丸追踪与提速';
  }
  const LABELS: Partial<Record<Sim2dSpecialMechId, string>> = {
    'charge-attack': '周期蓄力增伤攻击',
    'ranged-charge': '充能远程攻击',
    'secondary-projectile': '额外独立副弹丸',
    'melee-reflection': '受近战攻击时反弹伤害',
    'on-hit-dot': '命中附加中毒持续伤害',
    'damaged-bonus': '失血时提高近战攻击',
  };
  return (m.sim2dMechId && LABELS[m.sim2dMechId]) || stripTechSuffix(m.pill, techZh);
}

function fallbackPillFor(engineKind: 'analytic-fallback' | 'static-fallback', notice?: Sim2dFallbackNotice): MixedReceiptPill {
  const engineName = engineKind === 'static-fallback' ? '静态对照' : '快速解析';
  if (notice?.kind === 'over-unit-cap' || notice?.reason === 'over-unit-cap') return { text: `超限，${engineName}未计入`, tone: 'warn' };
  if (notice?.kind === 'worker-error' || notice?.reason === 'worker-error') {
    return { text: `${notice.isTimeout ? '推演超时' : '推演异常'}，${engineName}未计入`, tone: 'warn' };
  }
  return { text: `${engineName}未计入`, tone: 'warn' };
}

function staticCountedPill(engineKind: 'analytic-fallback' | 'static-fallback', predicted: boolean): MixedReceiptPill {
  return { text: `${engineKind === 'static-fallback' ? '静态对照' : '快速解析'}${predicted ? '将计入' : '已计入'}`, tone: 'neutral' };
}

function staticFallbackKind(receiptCtx: MixedTechReceiptContext): 'analytic-fallback' | 'static-fallback' {
  return receiptCtx.outcome?.engineKind === 'static-fallback' ? 'static-fallback' : 'analytic-fallback';
}

function resolvePending2dStatus(receiptCtx: MixedTechReceiptContext, isSelected: boolean): { kind: VerdictKind; pill: MixedReceiptPill | null } {
  if (!isSelected) {
    return receiptCtx.predictedOverCap && receiptCtx.phase !== 'invalid' && receiptCtx.phase !== 'legacy'
      ? { kind: 'overcap-warn', pill: { text: '超限，将转快速解析', tone: 'warn' } }
      : { kind: 'none', pill: null };
  }
  if (receiptCtx.phase === 'legacy') return { kind: 'pending', pill: { text: '待切换规则', tone: 'neutral' } };
  if (receiptCtx.phase === 'invalid') return { kind: 'pending', pill: { text: '请先修正配置', tone: 'neutral' } };
  if (receiptCtx.phase === 'running') return { kind: 'pending', pill: { text: '计算中', tone: 'neutral' } };
  if (receiptCtx.phase === 'error') return { kind: 'pending', pill: { text: '结果未生成', tone: 'neutral' } };
  if (receiptCtx.phase === 'stale') {
    return receiptCtx.predictedOverCap ? { kind: 'overcap-warn', pill: { text: '待重算 · 超限，将转快速解析', tone: 'warn' } } : { kind: 'pending', pill: { text: '待重算', tone: 'neutral' } };
  }
  if (receiptCtx.phase === 'idle') {
    return receiptCtx.predictedOverCap ? { kind: 'overcap-warn', pill: { text: '待计算 · 超限，将转快速解析', tone: 'warn' } } : { kind: 'pending', pill: { text: '待计算', tone: 'neutral' } };
  }
  return { kind: 'scope-only', pill: PILL_SCOPE_ONLY };
}

function resolveSim2dSpecialVerdict(
  mechId: Sim2dSpecialMechId,
  techId: number,
  side: 'a' | 'b',
  rowIndex: number,
  unitId: number,
  allRowMechs: readonly UnmodeledMechanism[],
  outcome: DuelResolvedOutcome,
): { kind: VerdictKind; pill: MixedReceiptPill } {
  const scopeOnly = { kind: 'scope-only' as const, pill: PILL_SCOPE_ONLY };
  if (outcome.engineKind !== 'sim2d' || !outcome.sim2d) {
    return { kind: 'fallback', pill: fallbackPillFor(outcome.engineKind === 'static-fallback' ? 'static-fallback' : 'analytic-fallback', outcome.fallbackNotice) };
  }
  const sim = outcome.sim2d;
  if (!sim.activeSim2dMechs?.has(mechId)) return scopeOnly;
  const sameMech = allRowMechs.filter((m) => m.sim2dMechId === mechId);
  if (sameMech.length !== 1 || sameMech[0]?.techId !== techId) return scopeOnly;

  const rowSummary: Sim2dRowSummary | undefined = sim.summary[side].rows[rowIndex];
  if (!rowSummary || rowSummary.uid !== unitId) return scopeOnly;
  if (mechId === 'projectile-guidance') {
    if (!isFiniteNum(rowSummary.shotsFired)) return scopeOnly;
    return rowSummary.shotsFired > 0 ? { kind: 'active', pill: PILL_ACTIVE } : { kind: 'inactive', pill: PILL_INACTIVE };
  }

  const rowTel: Sim2dRowSpecialTelemetry | undefined = sim.summary.specialTelemetry?.[side]?.rows[rowIndex];
  if (!rowTel) return scopeOnly;

  if (mechId === 'regen') {
    if (!isFiniteNum(rowTel.regenHealed)) return scopeOnly;
    return rowTel.regenHealed > 0 ? { kind: 'active', pill: PILL_ACTIVE } : { kind: 'zero-regen', pill: PILL_ZERO_REGEN };
  }
  if (mechId === 'formation-aura') {
    if (!isFiniteNum(rowTel.formationPeakValue) || !isFiniteNum(rowTel.formationPeakAllies)) return scopeOnly;
    return rowTel.formationPeakValue > 0 ? { kind: 'active', pill: PILL_ACTIVE } : { kind: 'inactive', pill: PILL_INACTIVE };
  }
  if (mechId === 'secondary-projectile') {
    if (!isFiniteNum(rowTel.secondaryHits) || !isFiniteNum(rowTel.secondaryDamage)) return scopeOnly;
    return rowTel.secondaryHits > 0 || rowTel.secondaryDamage > 0 ? { kind: 'active', pill: PILL_ACTIVE } : { kind: 'inactive', pill: PILL_INACTIVE };
  }
  const counterKey: Partial<Record<Sim2dSpecialMechId, keyof Sim2dRowSpecialTelemetry>> = {
    'charge-attack': 'chargeHits',
    'ranged-charge': 'rangedChargeShots',
    'melee-reflection': 'meleeReflectionHits',
    'on-hit-dot': 'poisonTriggers',
    'damaged-bonus': 'hamaskBonusMaxAtk',
  };
  const key = counterKey[mechId];
  if (!key) return scopeOnly;
  const val = rowTel[key];
  if (!isFiniteNum(val)) return scopeOnly;
  return val > 0 ? { kind: 'active', pill: PILL_ACTIVE } : { kind: 'inactive', pill: PILL_INACTIVE };
}

function popSpaceHit(tech: Tech, unitId: number): number | null {
  let pop: number | null = null;
  for (const effect of validPopulationEffectsOf(DAT.techs[tech.en]?.eco ?? [])) {
    if (effect.t?.includes(unitId)) pop = Math.abs(effect.v);
  }
  return pop;
}
function fmtPopSpace(pop: number): string {
  const rounded = Math.round(pop * 1000) / 1000;
  return Number.isInteger(rounded) ? String(rounded) : String(rounded);
}

function classifyTechOnRow(
  ctx: SimContext,
  side: 'a' | 'b',
  rowIndex: number,
  tech: Tech,
  isSelected: boolean,
  input: MixedSideInput,
  sideView: MixedSideView,
  receiptCtx: MixedTechReceiptContext,
): { entries: RowEffectEntry[]; hasAnyRealEffect: boolean; needsCheck: boolean } {
  const rowView = sideView.rows[rowIndex];
  const rowCode = rowCodeOf(side, rowIndex);
  const unit = rowView?.unit;
  const owner = rowView?.owner ?? unit;
  const resolved = rowView?.resolved;

  if (!unit || !owner) {
    return {
      entries: [{ rowIndex, rowCode, category: 'needs-check', requires2d: false, checklistText: '待核对适用范围', rowText: '待核对适用范围', verdictKind: isSelected ? 'needs-check' : 'none', pill: isSelected ? PILL_NEEDS_CHECK : null }],
      hasAnyRealEffect: false,
      needsCheck: true,
    };
  }

  const validAge = /^[1-4]$/.test(input.age) ? Number(input.age) : null;
  const effAge = resolved?.age ?? validAge ?? 4;
  const avail = resolved?.avail ?? simTechs(ctx, unit, input.civ);
  const availEntry = avail.find((a) => a.t.id === tech.id);
  const baseSel = resolved ? selectedTechsOf(resolved) : [];
  const querySelectedTechs = isSelected
    ? baseSel.some((x) => x.id === tech.id)
      ? baseSel
      : [...baseSel, tech]
    : [...baseSel.filter((x) => x.id !== tech.id), tech];

  const allies = sideView.rows.filter((rv, idx) => idx !== rowIndex && rv.unit && rv.unit.id !== unit.id).map((rv) => rv.unit!);
  const allRowMechs = detectUnitUnmodeled({ unit, civ: input.civ, age: effAge, selectedTechs: querySelectedTechs, allies, opponents: receiptCtx.opponents, opponentHasBuildings: receiptCtx.opponentHasBuildings, omitModeledMeleeTrample: true, omitModeledRangedSplash: true, omitModeledPassThrough: true });
  const techMechs = allRowMechs.filter((m) => m.techId === tech.id);

  const costs: readonly TrainingCostTech[] =
    resolved?.training.costs ?? (Object.hasOwn(ctx.trees.t, input.civ) ? applicableTrainingTechs(ctx, owner, input.civ, effAge) : []);
  const costItem = costs.find((c) => c.tech.id === tech.id);
  const isNumeric = Boolean(availEntry?.ef);
  const isTrample = isModeledMeleeTrampleTech(unit, tech);
  const isSplash = isModeledRangedSplashTech(unit, tech);
  const isPassThrough = isModeledPassThroughTech(unit, tech, input.civ);
  const balScope = tech.id === BALLISTICS_TECH_ID ? ballisticsScope(unit.id) : null;
  const entries: RowEffectEntry[] = [];
  const push = (
    category: RowEffectEntry['category'],
    requires2d: boolean,
    checklistText: string,
    rowText: string,
    verdictKind: VerdictKind,
    pill: MixedReceiptPill | null,
    isBallisticsChargeOnly?: boolean,
  ) => entries.push({ rowIndex, rowCode, category, requires2d, checklistText, rowText, verdictKind, pill, ...(isBallisticsChargeOnly ? { isBallisticsChargeOnly: true } : {}) });

  for (const m of techMechs) {
    if (m.sim2dMechId) {
      const label = specialMechEffectLabel(m, tech.zh);
      const isComputedFallback = receiptCtx.phase === 'result' && Boolean(receiptCtx.outcome && receiptCtx.outcome.engineKind !== 'sim2d');
      const isPredictedFallback = receiptCtx.phase !== 'result' && receiptCtx.predictedOverCap && receiptCtx.phase !== 'invalid' && receiptCtx.phase !== 'legacy';
      if (m.staticModeled && isSelected && (isComputedFallback || isPredictedFallback)) {
        const countedPill = staticCountedPill(staticFallbackKind(receiptCtx), !isComputedFallback);
        if (m.staticModeled === 'full') {
          push('sim2d-special', false, label, label, 'active', countedPill);
        } else {
          push('sim2d-special', false, '单目标副弹伤害', '单目标副弹伤害', 'active', countedPill);
          push('sim2d-special', true, '副弹穿透后排', '副弹穿透后排', 'scope-only', PILL_ONLY_2D);
        }
        continue;
      }
      const st =
        !isSelected || receiptCtx.phase !== 'result' || !receiptCtx.outcome
          ? resolvePending2dStatus(receiptCtx, isSelected)
          : resolveSim2dSpecialVerdict(m.sim2dMechId, tech.id, side, rowIndex, unit.id, allRowMechs, receiptCtx.outcome);
      push('sim2d-special', true, label, label, st.kind, st.pill);
    } else {
      const label = stripTechSuffix(m.pill, tech.zh);
      push('unmodeled', false, label, label, isSelected ? 'unmodeled' : 'none', isSelected ? PILL_UNMODELED : null);
    }
  }

  if (balScope) {
    const isChargeOnly = balScope === 'charge-only';
    const st =
      !isSelected || receiptCtx.phase !== 'result' || !receiptCtx.outcome
        ? resolvePending2dStatus(receiptCtx, isSelected)
        : receiptCtx.outcome.engineKind !== 'sim2d'
          ? { kind: 'fallback' as const, pill: fallbackPillFor(receiptCtx.outcome.engineKind === 'static-fallback' ? 'static-fallback' : 'analytic-fallback', receiptCtx.outcome.fallbackNotice) }
          : { kind: 'scope-only' as const, pill: PILL_SCOPE_ONLY };
    push(
      'ballistics',
      true,
      isChargeOnly ? '仅蓄力远程攻击适用' : '普通弹道预判',
      isChargeOnly ? '仅蓄力远程攻击适用，普通攻击不受影响' : '普通弹道预判',
      st.kind,
      st.pill,
      isChargeOnly,
    );
  }

  const popHit = popSpaceHit(tech, unit.id);
  if (popHit !== null) {
    const label = `仅影响人口占用（每只 ${fmtPopSpace(popHit)} 人口），不改战斗与单价`;
    push('pop-space', false, label, label, 'none', null);
  }

  const hasOtherOnRow = entries.length > 0 || isNumeric || isTrample || isSplash || isPassThrough;
  if (costItem) {
    if (costItem.supported && costItem.partial) {
      push('cost', false, '训练费部分可算', '训练费部分可算', isSelected ? 'partial-cost' : 'none', isSelected ? PILL_PARTIAL_COST : null);
    } else if (costItem.supported) {
      const label = hasOtherOnRow ? '影响训练费' : '仅影响训练费';
      push('cost', false, label, label, 'none', null);
    } else {
      push('cost', false, '仅记录费用，未计入训练费', '仅记录费用，未计入训练费', 'none', null);
    }
  }

  if (isNumeric) push('fixed', false, '面板数值', '面板数值', 'none', null);
  if (isTrample) push('fixed', false, '近战践踏', '近战践踏', 'none', null);
  if (isSplash) push('fixed', false, '远程溅射', '远程溅射', 'none', null);
  if (isPassThrough) push('fixed', false, '直线穿透', '直线穿透', 'none', null);

  return { entries, hasAnyRealEffect: entries.length > 0, needsCheck: false };
}

function buildingEffectLabel(opt: MixedTechOption): string {
  if (opt.buildingNumeric) return '防御建筑战斗数值计入';
  if (opt.buildingBallistics) return '防御建筑 2D 弹道预判计入';
  if (opt.buildingGarrison) return '防御建筑驻军火力计入';
  if (opt.buildingSpecial) return '防御建筑特色机制计入';
  return '防御建筑适用';
}

function evaluateTargetScopedGarrison(
  sideView: MixedSideView,
  opt: MixedTechOption,
  input: MixedSideInput,
  receiptCtx: MixedTechReceiptContext,
): { activeIndices: number[]; inactiveIndices: number[]; label: string } | null {
  const entry = scriptedTechMechanism(opt.t.en);
  if (!entry?.targets?.length || !opt.garrisonBuildingIndices?.length) return null;
  const effAge = /^[1-4]$/.test(input.age) ? Number(input.age) : 4;
  const activeIndices: number[] = [];
  const inactiveIndices: number[] = [];
  let label = entry.label;
  for (const bIdx of opt.garrisonBuildingIndices) {
    const slot = sideView.buildings?.[bIdx];
    if (!slot) continue;
    let matched = false;
    for (const gRow of slot.garrisonRows) {
      if (gRow.isRelic || !gRow.unit || !matchesScriptedTechUnit(entry, gRow.unit.id, gRow.unit.cls)) continue;
      const baseSel = gRow.resolved ? selectedTechsOf(gRow.resolved) : [];
      const querySel = baseSel.some((x) => x.id === opt.t.id) ? baseSel : [...baseSel, opt.t];
      const allies = sideView.rows.filter((rv) => rv.unit && rv.unit.id !== gRow.unit!.id).map((rv) => rv.unit!);
      const mechs = detectUnitUnmodeled({
        unit: gRow.unit,
        civ: input.civ,
        age: gRow.resolved?.age ?? effAge,
        selectedTechs: querySel,
        allies,
        opponents: receiptCtx.opponents,
        opponentHasBuildings: receiptCtx.opponentHasBuildings,
        omitModeledMeleeTrample: true,
        omitModeledRangedSplash: true,
        omitModeledPassThrough: true,
      }).filter((m) => m.techId === opt.t.id);
      if (mechs.length) {
        matched = true;
        label = stripTechSuffix(mechs[0]!.pill, opt.t.zh);
      }
    }
    if (matched) activeIndices.push(bIdx);
    else inactiveIndices.push(bIdx);
  }
  return activeIndices.length || inactiveIndices.length ? { activeIndices, inactiveIndices, label } : null;
}

/** 生成共用科技列表中单项的逐行说明、副标分段与状态胶囊。 */
export function buildMixedTechOptionReceipt(params: {
  ctx: SimContext;
  side: 'a' | 'b';
  opt: MixedTechOption;
  input: MixedSideInput;
  sideView: MixedSideView;
  receiptCtx?: MixedTechReceiptContext;
}): MixedTechOptionReceipt {
  const { ctx, side, opt, input, sideView } = params;
  const receiptCtx = params.receiptCtx ?? DEFAULT_CTX;
  const ageLabel = AGE_ZH[opt.t.age] ?? '时代待确认';
  const isSelected = input.techs.includes(String(opt.t.id));
  const targetGarrison = evaluateTargetScopedGarrison(sideView, opt, input, receiptCtx);
  if (opt.rows.length === 0 && !targetGarrison) return { useLegacyFixedFormat: true, ageLabel, pills: [], segments: [] };

  const perRow = opt.rows.map((rowIndex) => ({
    rowIndex,
    rowCode: rowCodeOf(side, rowIndex),
    ...classifyTechOnRow(ctx, side, rowIndex, opt.t, isSelected, input, sideView, receiptCtx),
  }));
  const allPureFixed =
    !targetGarrison &&
    opt.t.id !== BALLISTICS_TECH_ID && !opt.ballistics && !opt.chargeOnlyRows?.length && !opt.cost && !opt.partial && !opt.popSpace && !opt.unmodeled && !opt.unmodeledRows?.length &&
    perRow.every((r) => !r.needsCheck && r.entries.length > 0 && r.entries.every((e) => e.category === 'fixed'));
  if (allPureFixed) return { useLegacyFixedFormat: true, ageLabel, pills: [], segments: [] };

  const hasAnyRealAcrossTech = perRow.some((r) => r.hasAnyRealEffect);
  const hasNonCostAcrossTech = perRow.some((r) => r.entries.some((e) => e.category !== 'cost'));
  const scopedSpecialTech = techHasScopedSpecialTarget(opt.t);
  const isActiveSim2d = isSelected && receiptCtx.phase === 'result' && receiptCtx.outcome?.engineKind === 'sim2d';

  const normalized: RowEffectEntry[] = [];
  const excludedCodes: string[] = [];
  for (const r of perRow) {
    if (r.entries.length > 0) {
      for (const e of r.entries) {
        normalized.push(e.category === 'cost' && e.checklistText === '仅影响训练费' && hasNonCostAcrossTech ? { ...e, checklistText: '影响训练费', rowText: '影响训练费' } : e);
      }
    } else if (hasAnyRealAcrossTech || scopedSpecialTech) {
      excludedCodes.push(r.rowCode);
    } else {
      normalized.push({ rowIndex: r.rowIndex, rowCode: r.rowCode, category: 'text', requires2d: false, checklistText: '仅作文字说明', rowText: '仅作文字说明', verdictKind: 'none', pill: null });
    }
  }

  const segments: MixedTechScopeSegment[] = [];
  const segMap = new Map<string, string[]>();
  for (const e of normalized) {
    const modePrefix: '2D' | '仅 2D' | undefined = e.requires2d ? (isActiveSim2d ? '2D' : '仅 2D') : undefined;
    const applyPrefix = e.requires2d && !isSelected;
    const vKey = isRowVerdict(e.verdictKind) ? e.verdictKind : (e.pill?.text ?? '');
    const mergeKey = `${e.category}|${modePrefix ?? ''}|${applyPrefix ? '1' : '0'}|${e.checklistText}|${vKey}`;
    const existing = segMap.get(mergeKey);
    if (existing) {
      if (!existing.includes(e.rowCode)) existing.push(e.rowCode);
    } else {
      const codes = [e.rowCode];
      segMap.set(mergeKey, codes);
      segments.push({
        key: mergeKey,
        kind: e.category === 'needs-check' ? 'needs-check' : 'effect',
        ...(modePrefix ? { modePrefix } : {}),
        ...(applyPrefix ? { applyPrefix: true } : {}),
        rowCodes: codes,
        text: e.checklistText,
        ...(e.isBallisticsChargeOnly ? { isBallisticsChargeOnly: true } : {}),
      });
    }
  }
  if (targetGarrison?.inactiveIndices.length) {
    excludedCodes.push(`驻军（建筑 ${targetGarrison.inactiveIndices.map((i) => i + 1).join('、')}）`);
  }
  if (excludedCodes.length) segments.push({ key: `excluded|${excludedCodes.join(',')}`, kind: 'excluded', rowCodes: excludedCodes, text: '不适用' });
  if (opt.buildingIndices?.length) {
    segments.push({ key: `building|${opt.buildingIndices.join(',')}`, kind: 'building', rowCodes: [`建筑 ${opt.buildingIndices.map((i) => i + 1).join('、')}`], text: buildingEffectLabel(opt) });
  }
  if (targetGarrison) {
    if (targetGarrison.activeIndices.length) {
      segments.push({
        key: `garrison|${targetGarrison.activeIndices.join(',')}`,
        kind: 'garrison',
        rowCodes: [`驻军（建筑 ${targetGarrison.activeIndices.map((i) => i + 1).join('、')}）`],
        text: targetGarrison.label,
      });
    }
  } else if (opt.garrisonBuildingIndices?.length) {
    segments.push({
      key: `garrison|${opt.garrisonBuildingIndices.join(',')}`,
      kind: 'garrison',
      rowCodes: [`驻军（建筑 ${opt.garrisonBuildingIndices.map((i) => i + 1).join('、')}）`],
      text: opt.ballistics ? '弹出驻军 2D 弹道预判计入' : '弹出驻军战斗数值计入',
    });
  }

  const pillEntries = normalized.filter((e) => e.pill !== null);
  const pills: MixedReceiptPill[] = [];
  if (pillEntries.length > 0) {
    const distinctKeys = new Set(pillEntries.map((e) => `${e.verdictKind}|${e.pill!.text}|${e.pill!.tone}`));
    const hasRowVerdict = pillEntries.some((e) => isRowVerdict(e.verdictKind));
    if (distinctKeys.size === 1 && !hasRowVerdict) {
      pills.push(pillEntries[0]!.pill!);
    } else {
      const grouped = new Map<string, { pill: MixedReceiptPill; rowScoped: boolean; codes: string[] }>();
      for (const e of pillEntries) {
        const gKey = `${e.verdictKind}|${e.pill!.text}|${e.pill!.tone}`;
        const cur = grouped.get(gKey);
        if (cur) {
          if (!cur.codes.includes(e.rowCode)) cur.codes.push(e.rowCode);
        } else {
          grouped.set(gKey, { pill: e.pill!, rowScoped: isRowVerdict(e.verdictKind) || distinctKeys.size > 1, codes: [e.rowCode] });
        }
      }
      for (const item of grouped.values()) {
        pills.push({ text: item.rowScoped ? `${item.codes.join('、')} ${item.pill.text}` : item.pill.text, tone: item.pill.tone });
      }
    }
  }
  if (isSelected && targetGarrison?.activeIndices.length && !pills.some((p) => p.text === PILL_UNMODELED.text && p.tone === PILL_UNMODELED.tone)) {
    pills.push(PILL_UNMODELED);
  }
  return { useLegacyFixedFormat: false, ageLabel, pills, segments };
}

/** 生成单位行「生效属性与未计入效果」内「已选科技」紧凑分组条目（已在数值区列过的固定属性不重复）。 */
export function buildMixedRowTechReceipts(params: {
  ctx: SimContext;
  side: 'a' | 'b';
  rowIndex: number;
  input: MixedSideInput;
  sideView: MixedSideView;
  receiptCtx?: MixedTechReceiptContext;
}): MixedRowReceiptItem[] {
  const { ctx, side, rowIndex, input, sideView } = params;
  const receiptCtx = params.receiptCtx ?? DEFAULT_CTX;
  const rowView = sideView.rows[rowIndex];
  const resolved = rowView?.resolved;
  if (!rowView?.unit || !resolved) return [];

  const isActiveSim2d = receiptCtx.phase === 'result' && receiptCtx.outcome?.engineKind === 'sim2d';
  const items: MixedRowReceiptItem[] = [];
  for (const opt of sideView.techs) {
    if (!opt.rows.includes(rowIndex) || !resolved.sel.has(opt.t.id)) continue;
    const { entries, hasAnyRealEffect, needsCheck } = classifyTechOnRow(ctx, side, rowIndex, opt.t, true, input, sideView, receiptCtx);
    if (needsCheck) continue;
    if (entries.length === 0) {
      const anyOtherMatched = opt.rows.some((otherIdx) => otherIdx !== rowIndex && classifyTechOnRow(ctx, side, otherIdx, opt.t, true, input, sideView, receiptCtx).hasAnyRealEffect);
      if (anyOtherMatched || techHasScopedSpecialTarget(opt.t)) continue;
      items.push({ key: `${opt.t.id}-text`, techId: opt.t.id, techZh: opt.t.zh, effectText: '仅作文字说明', pill: null });
      continue;
    }
    if (!hasAnyRealEffect) continue;
    entries.forEach((e, idx) => {
      if (e.category === 'fixed') return;
      const modePrefix: '2D' | '仅 2D' | undefined = e.requires2d ? (isActiveSim2d ? '2D' : '仅 2D') : undefined;
      items.push({ key: `${opt.t.id}-${e.category}-${idx}`, techId: opt.t.id, techZh: opt.t.zh, ...(modePrefix ? { modePrefix } : {}), effectText: e.rowText, pill: e.pill });
    });
  }
  return items;
}
