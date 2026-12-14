import { CIV_FORMATION_COUNTERS } from '../data/civFormationCounters';
import type { CivFormationRoute, FormationCatalog, FormationEntityLink } from './civFormations';
import {
  classifyEnemyUnit,
  deriveSingleThreatCounter,
  sameIdList,
} from './formationCounterDerive';
import type { FormationReadiness } from './formationEconomics';
import type { EnemyIntel, EnemyPartnerMode, EnemyThreatKind } from './formationEnemyCatalog';
import { CUMAN_MERCENARY_KIPCHAK_ID } from './gameIds';
import { unitAvailable } from './unitAvailability';

export { classifyEnemyUnit, deriveSingleThreatCounter, routeVerifiedCombinations } from './formationCounterDerive';
export {
  buildDirectedDuelLink,
  buildDirectedProductionLink,
  isDeclaredTechEffective,
  projectDirectedFormationActions,
  resolveEffectiveEnemySide,
} from './formationDirectedProjector';

export type CounterActionKind = 'keep' | 'add' | 'replace' | 'pause';

export interface OptionalFieldDropSpec {
  readonly unitId: number;
  readonly toggleLabel: string;
  readonly restoreLabel: string;
  readonly note: string;
  readonly requireAdopted?: boolean;
}

export interface DeclaredTechExceptionSpec {
  readonly techId: number;
  readonly requiredUnitId: number;
  readonly toggleLabel: string;
  readonly scopeNote: string;
}

export interface CounterProposalSpec {
  readonly proposedUnits: readonly number[];
  readonly addedIds?: readonly number[];
  readonly pausedIds?: readonly number[];
  readonly mapsToChoiceGroup?: readonly number[];
  readonly optionalFieldDrop?: OptionalFieldDropSpec;
  readonly declaredTechException?: DeclaredTechExceptionSpec;
  readonly tightFallback?: {
    readonly headline: string;
    readonly reason: string;
  };
  readonly assumedCompletedTechs?: readonly number[];
}

export interface ResolvedCounterProposal extends CounterProposalSpec {
  readonly unchanged: boolean;
}

export interface SpecificMatchupRule {
  readonly id: string;
  readonly ourCiv: string;
  readonly ourAge: 2 | 3 | 4;
  readonly ourRouteIds?: readonly string[];
  readonly ourMustInclude?: readonly number[];
  readonly enemyMatch: {
    readonly civs?: readonly string[];
    readonly ages?: readonly (2 | 3 | 4)[];
    readonly mainUnitIds?: readonly number[];
    readonly mainKinds?: readonly EnemyThreatKind[];
    readonly partnerMode?: readonly EnemyPartnerMode[];
    readonly partnerUnitIds?: readonly number[];
    readonly partnerKinds?: readonly EnemyThreatKind[];
    readonly excludeEnemyUnitIds?: readonly number[];
  };
  readonly excluded?: true;
  readonly coverage: 'full' | 'partial' | 'insufficient' | 'none';
  readonly headline: string;
  readonly reason: string;
  readonly invalidWhen: string;
  readonly alternative?: {
    readonly condition: string;
    readonly advice: string;
  };
  readonly proposal?: CounterProposalSpec;
  readonly evidenceNote: string;
  readonly reviewIssue: number;
}

export interface SingleThreatOverride {
  readonly civ: string;
  readonly age: 2 | 3 | 4;
  readonly routeId?: string;
  readonly ourMustInclude?: readonly number[];
  readonly kind: EnemyThreatKind;
  readonly action: CounterActionKind;
  readonly targetUnitId?: number;
  readonly replaceUnitId?: number;
  readonly pauseUnitIds?: readonly number[];
  readonly note?: string;
}

export interface CivFormationCountersData {
  readonly version: 1;
  readonly threatTemplates: Record<
    EnemyThreatKind,
    {
      readonly label: string;
      readonly actionGuide: string;
      readonly pivotWhen: string;
      readonly examples: Record<'2' | '3' | '4', { readonly civ: string; readonly unitId: number; readonly limited?: true }>;
    }
  >;
  readonly specialUnitTags: ReadonlyArray<{
    readonly unitIds: readonly number[];
    readonly tag: string;
    readonly blockGenericKind?: readonly EnemyThreatKind[];
    readonly explain: string;
  }>;
  readonly specificMatchups: readonly SpecificMatchupRule[];
  readonly singleThreatOverrides: readonly SingleThreatOverride[];
}

export interface CounterMatchInput {
  readonly ourCiv: string;
  readonly ourAge: 2 | 3 | 4;
  readonly route: CivFormationRoute;
  readonly baseUnits: readonly number[];
  readonly enemy: EnemyIntel;
  readonly catalog: FormationCatalog;
  readonly data?: CivFormationCountersData;
}

export interface CounterMatchResult {
  readonly basis: 'by-unit' | 'by-category' | 'partial' | 'insufficient' | 'none';
  readonly basisLabel: string;
  readonly coverage: 'full' | 'partial' | 'insufficient' | 'none';
  readonly ruleId: string;
  readonly headline: string;
  readonly reason: string;
  readonly invalidWhen: string;
  readonly uncoveredPartnerNote?: string;
  readonly alternative?: { readonly condition: string; readonly advice: string };
  readonly proposal: ResolvedCounterProposal | null;
  readonly reviewIssue: number;
  readonly evidenceNote: string;
}

export interface EffectiveEnemySide {
  readonly civ: string;
  readonly age: 2 | 3 | 4;
  readonly unitIds: readonly number[];
  readonly isExample: boolean;
  readonly seenOnly: boolean;
  readonly limited?: true;
}

export interface DirectedDuelResult {
  readonly duelHref?: string;
  readonly aFieldUnits: readonly number[];
  readonly aTechIds: readonly number[];
  readonly bSide: EffectiveEnemySide | null;
  readonly trebuchetExcluded: boolean;
  readonly trebuchetNote: string | null;
  readonly ourTooManyRows: boolean;
  readonly ourTooManyRowsNote: string | null;
  readonly ourUnsupportedUnits: readonly string[];
  readonly enemyUnsupportedUnits: readonly string[];
}

export interface DirectedActionSelection {
  readonly tight?: boolean;
  readonly act?: readonly number[];
  readonly field?: boolean;
  readonly hold?: readonly number[];
  readonly tech?: readonly number[];
}

export interface DirectedFormationProjection {
  readonly ourCiv: string;
  readonly ourAge: 2 | 3 | 4;
  readonly route: CivFormationRoute;
  readonly defaultUnits: readonly number[];
  readonly baseUnits: readonly number[];
  readonly effectiveOurUnits: readonly number[];
  readonly effectiveOurEntities: readonly FormationEntityLink[];
  readonly enemy: EnemyIntel;
  readonly enemyError: string | null;
  readonly adjustmentError: string | null;
  readonly match: CounterMatchResult | null;
  readonly adopted: boolean;
  readonly tightActive: boolean;
  readonly fieldDropActive: boolean;
  readonly holdActive: boolean;
  readonly activeTechIds: readonly number[];
  readonly canToggleFieldDrop: boolean;
  readonly canToggleDeclaredTech: boolean;
  readonly duel: DirectedDuelResult;
  readonly productionHref?: string;
  readonly productionUnitIds: readonly number[];
  readonly readiness: FormationReadiness;
  readonly exampleSpec: {
    readonly civ: string;
    readonly age: 2 | 3 | 4;
    readonly unitId: number;
    readonly unitZh: string;
    readonly limited?: true;
  } | null;
}

function scoreSpecificRule(rule: SpecificMatchupRule): number {
  return (
    (rule.ourRouteIds?.length ? 100 : 0) +
    (rule.ourMustInclude?.length ? 40 : 0) +
    (rule.enemyMatch.civs?.length ? 30 : 0) +
    (rule.enemyMatch.mainUnitIds?.length ? 50 : 20) +
    (rule.enemyMatch.partnerUnitIds?.length ? 50 : rule.enemyMatch.partnerKinds?.length ? 25 : 0) +
    (rule.enemyMatch.partnerMode?.length ? 20 : 0)
  );
}

function specificRuleMatches(
  rule: SpecificMatchupRule,
  input: CounterMatchInput,
  mainKind: EnemyThreatKind | null,
  partnerKind: EnemyThreatKind | null,
): boolean {
  if (input.enemy.mode !== 'specific') return false;
  if (rule.ourCiv !== input.ourCiv || rule.ourAge !== input.ourAge) return false;
  if (rule.ourRouteIds && !rule.ourRouteIds.includes(input.route.id)) return false;
  if (rule.ourMustInclude && !rule.ourMustInclude.every((id) => input.baseUnits.includes(id))) return false;

  const em = rule.enemyMatch;
  const enemy = input.enemy;
  if (em.civs && !em.civs.includes(enemy.civ)) return false;
  if (em.ages && !em.ages.includes(enemy.age)) return false;
  if (em.partnerMode && !em.partnerMode.includes(enemy.partnerMode)) return false;

  const enemyIds = enemy.partnerUnitId !== undefined ? [enemy.mainUnitId, enemy.partnerUnitId] : [enemy.mainUnitId];
  if (em.excludeEnemyUnitIds && enemyIds.some((id) => em.excludeEnemyUnitIds!.includes(id))) return false;

  if (enemy.partnerMode === 'known' && enemy.partnerUnitId !== undefined && em.mainUnitIds && em.partnerUnitIds) {
    const direct = em.mainUnitIds.includes(enemy.mainUnitId) && em.partnerUnitIds.includes(enemy.partnerUnitId);
    const reversed = em.mainUnitIds.includes(enemy.partnerUnitId) && em.partnerUnitIds.includes(enemy.mainUnitId);
    return direct || reversed;
  }

  if (em.mainUnitIds && !em.mainUnitIds.includes(enemy.mainUnitId)) return false;
  if (em.mainKinds && (!mainKind || !em.mainKinds.includes(mainKind))) return false;
  if (em.partnerUnitIds && (enemy.partnerUnitId === undefined || !em.partnerUnitIds.includes(enemy.partnerUnitId))) return false;
  if (em.partnerKinds && (!partnerKind || !em.partnerKinds.includes(partnerKind))) return false;
  return true;
}

/** 静态配置歧义检查：同分多命中视为错误，CI 单测强制拦截。 */
export function findAmbiguousSpecificMatches(input: CounterMatchInput): SpecificMatchupRule[] {
  if (input.enemy.mode !== 'specific') return [];
  const data = input.data ?? CIV_FORMATION_COUNTERS;
  const mainUnit = input.catalog.core.unitById[input.enemy.mainUnitId];
  const partnerUnit = input.enemy.partnerUnitId !== undefined ? input.catalog.core.unitById[input.enemy.partnerUnitId] : undefined;
  const mainCls = mainUnit ? classifyEnemyUnit(mainUnit, data) : null;
  const partnerCls = partnerUnit ? classifyEnemyUnit(partnerUnit, data) : null;
  const matched = data.specificMatchups
    .filter((rule) => specificRuleMatches(rule, input, mainCls?.effectiveGenericKind ?? null, partnerCls?.effectiveGenericKind ?? null))
    .map((rule) => ({ rule, score: scoreSpecificRule(rule) }))
    .sort((a, b) => b.score - a.score);
  if (matched.length < 2) return [];
  const top = matched[0]!.score;
  const tied = matched.filter((entry) => entry.score === top).map((entry) => entry.rule);
  return tied.length > 1 ? tied : [];
}

export function matchFormationCounter(input: CounterMatchInput): CounterMatchResult | null {
  if (input.enemy.mode === 'none') return null;
  const data = input.data ?? CIV_FORMATION_COUNTERS;

  if (input.enemy.mode === 'kind') {
    return deriveSingleThreatCounter({
      ourCiv: input.ourCiv,
      ourAge: input.ourAge,
      route: input.route,
      baseUnits: input.baseUnits,
      kind: input.enemy.kind,
      enemy: input.enemy,
      data,
      catalog: input.catalog,
      basis: 'by-category',
    });
  }

  const enemy = input.enemy;
  const mainUnit = input.catalog.core.unitById[enemy.mainUnitId];
  const partnerUnit = enemy.partnerUnitId !== undefined ? input.catalog.core.unitById[enemy.partnerUnitId] : undefined;
  if (!mainUnit) return null;

  const mainCls = classifyEnemyUnit(mainUnit, data);
  const partnerCls = partnerUnit ? classifyEnemyUnit(partnerUnit, data) : null;

  const scored = data.specificMatchups
    .filter((rule) => specificRuleMatches(rule, input, mainCls.effectiveGenericKind, partnerCls?.effectiveGenericKind ?? null))
    .map((rule) => ({ rule, score: scoreSpecificRule(rule) }))
    .sort((a, b) => b.score - a.score);

  if (scored.length > 0) {
    const rule = scored[0]!.rule;
    const basis: CounterMatchResult['basis'] =
      rule.coverage === 'partial' ? 'partial' : rule.coverage === 'insufficient' ? 'insufficient' : 'by-unit';
    const basisLabel =
      basis === 'partial'
        ? '部分覆盖 · 策略建议'
        : basis === 'insufficient'
          ? '条件不足 · 策略建议'
          : '按所选兵种 · 策略建议';

    if (rule.excluded || !rule.proposal) {
      return {
        basis,
        basisLabel,
        coverage: rule.coverage,
        ruleId: rule.id,
        headline: rule.headline,
        reason: rule.reason,
        invalidWhen: rule.invalidWhen,
        ...(rule.coverage === 'partial' && partnerUnit
          ? { uncoveredPartnerNote: `暂未收录针对「${partnerUnit.zh}」搭档的专门对位，以下仅针对主力「${mainUnit.zh}」分析。` }
          : {}),
        ...(rule.alternative ? { alternative: rule.alternative } : {}),
        proposal: null,
        reviewIssue: rule.reviewIssue,
        evidenceNote: rule.evidenceNote,
      };
    }

    const legal = rule.proposal.proposedUnits.every(
      (uid) => uid !== CUMAN_MERCENARY_KIPCHAK_ID && input.catalog.core.unitById[uid] && unitAvailable(input.catalog, input.ourCiv, uid, input.ourAge),
    );
    const proposedUnits = legal ? [...rule.proposal.proposedUnits] : [...input.baseUnits];
    const unchanged = sameIdList(proposedUnits, input.baseUnits);
    return {
      basis,
      basisLabel,
      coverage: rule.coverage,
      ruleId: rule.id,
      headline: rule.headline,
      reason: rule.reason,
      invalidWhen: rule.invalidWhen,
      ...(rule.coverage === 'partial' && partnerUnit
        ? { uncoveredPartnerNote: `暂未收录针对「${partnerUnit.zh}」搭档的专门对位，以下仅针对主力「${mainUnit.zh}」分析。` }
        : {}),
      ...(rule.alternative ? { alternative: rule.alternative } : {}),
      proposal: { ...rule.proposal, proposedUnits, unchanged },
      reviewIssue: rule.reviewIssue,
      evidenceNote: rule.evidenceNote,
    };
  }

  if (mainCls.effectiveGenericKind === null) {
    const missingLine = partnerUnit ? `「${mainUnit.zh}」与「${partnerUnit.zh}」` : `「${mainUnit.zh}」`;
    return {
      basis: 'none',
      basisLabel: '条件不足 · 策略建议',
      coverage: 'none',
      ruleId: `uncovered:${enemy.civ}:${mainUnit.id}`,
      headline: '暂时没有这组对位的专门建议',
      reason: mainCls.explain
        ? `${mainCls.explain}目前缺少针对${missingLine}的核实对位分析，可直接查看单位资料或带入实算核验。`
        : `目前缺少针对${missingLine}的核实对位分析，不套用常规克制模板；可直接核对资料或进入工具手动试算。`,
      invalidWhen: '特殊单位、火药或骑射不能只按兵种名称归类；确认具体兵力与科技后再作判断。',
      proposal: null,
      reviewIssue: 2178,
      evidenceNote: '缺档明确标示，不伪造未核实对位建议。',
    };
  }

  if (enemy.partnerMode === 'unknown') {
    const tpl = data.threatTemplates[mainCls.effectiveGenericKind];
    return {
      basis: 'insufficient',
      basisLabel: '条件不足 · 策略建议',
      coverage: 'insufficient',
      ruleId: `unknown-partner:${mainCls.effectiveGenericKind}`,
      headline: `只看见${mainUnit.zh}，先确认搭档和退路`,
      reason: `未知搭档不能按固定组合处理。先按「${tpl.label}」稳住阵线：${tpl.actionGuide}`,
      invalidWhen: `确认第二行兵种后再决定是否大成本换线；${tpl.pivotWhen}`,
      proposal: null,
      reviewIssue: 2178,
      evidenceNote: '未知信息不冒充已知；开启「只测所见主力」可仅带入已见主力核对。',
    };
  }

  if (enemy.partnerMode === 'known' && partnerUnit) {
    const fallback = deriveSingleThreatCounter({
      ourCiv: input.ourCiv,
      ourAge: input.ourAge,
      route: input.route,
      baseUnits: input.baseUnits,
      kind: mainCls.effectiveGenericKind,
      enemy,
      data,
      catalog: input.catalog,
      basis: 'partial',
    });
    return {
      ...fallback,
      basis: 'partial',
      basisLabel: '部分覆盖 · 策略建议',
      coverage: 'partial',
      uncoveredPartnerNote: `暂未收录针对「${partnerUnit.zh}」搭档的专门对位，以下仅针对主力「${mainUnit.zh}」分析。`,
    };
  }

  return deriveSingleThreatCounter({
    ourCiv: input.ourCiv,
    ourAge: input.ourAge,
    route: input.route,
    baseUnits: input.baseUnits,
    kind: mainCls.effectiveGenericKind,
    enemy,
    data,
    catalog: input.catalog,
    basis: 'by-unit',
  });
}
