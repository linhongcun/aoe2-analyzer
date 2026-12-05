import type { VisibleDiscount } from './costDiscount';
import { costSum } from './duel';
import { TRAINING_RESOURCES, type TrainingQuote } from './duelTrainingCost';
import { rankSourceTitle, type AutoGroup, type AutoMetric, type RankDifference, type RankProbe } from './rankSource';
import type { Effect, StatSet, Cost } from './types';
import type { AppliedCostOp, UnitCostResource } from './unitCost';
import { quantizeRankMetric, RANK_METRIC_COLS, type RankMetricCol } from './unitCivRankMeta';
import type { UnitCivRankUniqueTech } from './unitCivRankUniqueTech';

export type RankCombatKind = 'normal' | 'suicide' | 'non-attacking';
type DirectMetric = Exclude<AutoMetric, 'dps'>;
const DIRECT_COLS = RANK_METRIC_COLS.map(({ col }) => col).filter((col): col is DirectMetric => col !== 'dps' && col !== 'totalCost' && col !== 'gold');
export const isUnitRankAttribute = (f: Effect) => (DIRECT_COLS as readonly string[]).includes(f.s);

export function rankCombatSnapshot(
  stats: StatSet,
  kind: RankCombatKind,
  normalize = (value: number) => value,
  hasRange = true,
): Record<AutoMetric, number | null> {
  const atk = kind === 'non-attacking' ? null : normalize(stats.atk);
  const rof = kind === 'normal' && Number.isFinite(stats.rof) && stats.rof > 0 ? stats.rof : null;
  return {
    hp: normalize(stats.hp),
    atk,
    rof,
    dps: atk !== null && rof !== null ? atk / rof : null,
    ma: normalize(stats.ma),
    pa: normalize(stats.pa),
    rng: hasRange ? normalize(stats.rng) : null,
    spd: normalize(stats.spd),
    bt: normalize(stats.bt),
  };
}

export function rankMetricDifference<C extends RankMetricCol>(col: C, before: number | null, after: number | null): RankDifference<C> | null {
  if (before === null || after === null || !Number.isFinite(before) || !Number.isFinite(after)) return null;
  return quantizeRankMetric(col, before) === quantizeRankMetric(col, after) ? null : { col, before, after };
}

export function unitAutoDifferences(before: StatSet, after: StatSet, kind: RankCombatKind, fx: readonly Effect[], hasRange = true): RankDifference[] {
  const a = rankCombatSnapshot(before, kind, undefined, hasRange);
  const b = rankCombatSnapshot(after, kind, undefined, hasRange);
  const cols: AutoMetric[] = [...DIRECT_COLS];
  if (fx.some((f) => f.s === 'atk' || f.s === 'rof')) cols.push('dps');
  return cols.flatMap((col) => rankMetricDifference(col, a[col], b[col]) ?? []);
}

export function describeUnitAutoGroup(
  origin: Parameters<NonNullable<RankProbe['onApplied']>>[0],
  fx: readonly Effect[],
  diffs: RankDifference[],
  age: number,
  unitZh: string,
  teamTitle?: string,
): AutoGroup {
  return {
    key: origin.key,
    kind: origin.kind,
    age: origin.kind === 'regional' ? origin.stepAge : age,
    title: origin.kind === 'regional' ? `${unitZh}升时代强化` : rankSourceTitle(origin.kind === 'own-team' && teamTitle ? teamTitle : origin.note, age, fx),
    diffs,
    notes: [],
  };
}

type QuoteRole = 'catalog' | 'standing' | 'final';
export type RankPriceStage = {
  roles: QuoteRole[];
  cost: Cost;
  total: number;
  estimated: boolean;
  techIds: number[];
};
export type RankPriceResearch = {
  id: number;
  zh: string;
  kind: 'Research' | 'UniqueTech';
  changes: TrainingQuote['deltas'][number]['changes'];
  partial: boolean;
  ops: readonly AppliedCostOp[];
};
export type RankTrainingQuote = {
  quoteKey: string;
  ownerTriggerKey: string;
  age: number;
  resources: UnitCostResource[];
  stages: RankPriceStage[];
  appliedDiscounts: VisibleDiscount[];
  appliedResearch: RankPriceResearch[];
  notCounted: string[];
};

export const STANDING_QUOTE_TRIGGER = 'standing-training-price';
export const researchTriggerKey = (id: number) => `research:${id}`;

const samePrice = (a: Cost, b: Cost) => TRAINING_RESOURCES.every((r) => (a[r] ?? 0) === (b[r] ?? 0));

export function projectRankTrainingQuote(
  unitId: number,
  civ: string,
  training: TrainingQuote,
  estimated: boolean,
  appliedDiscounts: VisibleDiscount[],
  operations: ReadonlyMap<number, readonly AppliedCostOp[]>,
): RankTrainingQuote | undefined {
  const { price, before } = training;
  const { discount } = price;
  const costTechs = new Map(training.costs.map(({ tech, supported, partial }) => [tech.id, { tech, supported, partial }]));
  const appliedResearch: RankPriceResearch[] = [];
  const seen = new Set<number>();
  for (const { id, zh, changes } of training.deltas) {
    const entry = costTechs.get(id);
    if (!entry || seen.has(id)) continue;
    seen.add(id);
    appliedResearch.push({
      id,
      zh,
      changes,
      kind: entry.tech.type === 'UniqueTech' ? 'UniqueTech' : 'Research',
      partial: Boolean(entry.partial),
      ops: operations.get(id) ?? [],
    });
  }
  const visibleResearch = appliedResearch.filter(({ changes }) => changes.length);
  const ordinary = visibleResearch.find((r) => r.kind === 'Research');
  const owner = ordinary ?? visibleResearch[0];
  const standingChanged = !samePrice(discount.base, before);
  const finalChanged = !samePrice(before, price.cost);
  if (!standingChanged && !finalChanged) return undefined;
  const visibleStanding = standingChanged && appliedDiscounts.length > 0;
  if (!visibleStanding && (!finalChanged || !owner)) return undefined;
  const notCounted = [
    ...new Set([
      ...discount.unsupported.map((entry) => entry.text || '部分文明训练费效果未能核实'),
      ...price.undecoded.map(({ tech, reason }) => `${tech}：${reason}`),
      ...training.costs
        .filter((entry) => !entry.supported && !price.undecoded.some((u) => u.techId === entry.tech.id))
        .map(({ tech }) => `${tech.zh}：费用效果未能解码`),
      ...training.costs
        .filter((entry) => entry.partial && !seen.has(entry.tech.id) && !price.undecoded.some((u) => u.techId === entry.tech.id))
        .map(({ tech }) => `${tech.zh}：含未解码的资源或条件效果`),
    ]),
  ];
  const stages: RankPriceStage[] = [];
  function stage(role: QuoteRole, cost: Cost, estimated: boolean, techIds: number[] = []) {
    const prev = stages.at(-1);
    if (prev && prev.estimated === estimated && samePrice(prev.cost, cost)) {
      prev.roles.push(role);
      prev.techIds.push(...techIds);
      if (role === 'final') prev.cost = cost;
    } else stages.push({ roles: [role], cost, total: costSum(cost), estimated, techIds });
  }
  stage('catalog', discount.base, false);
  stage('standing', before, discount.unsupported.length > 0);
  stage(
    'final',
    price.cost,
    estimated,
    appliedResearch.map(({ id }) => id),
  );
  return {
    quoteKey: `${unitId}:${civ}:training-price`,
    ownerTriggerKey: visibleStanding ? STANDING_QUOTE_TRIGGER : researchTriggerKey(owner!.id),
    age: discount.age,
    resources: TRAINING_RESOURCES.filter((r) => stages.some(({ cost }) => (cost[r] ?? 0) > 0)),
    stages,
    appliedDiscounts: visibleStanding ? appliedDiscounts : [],
    appliedResearch,
    notCounted,
  };
}

export type UnitRankTrigger =
  | { key: string; auto: AutoGroup; quoteKey?: never; research?: never }
  | { key: string; auto?: never; quoteKey?: string; research?: UnitCivRankUniqueTech; name: string; standing?: boolean };

export function unitRankTriggers(row: { autoSources?: AutoGroup[]; rankQuote?: RankTrainingQuote; uniqueTechs?: UnitCivRankUniqueTech[] }): UnitRankTrigger[] {
  const out: UnitRankTrigger[] = (row.autoSources ?? []).map((auto) => ({ key: auto.key, auto }));
  const quote = row.rankQuote;
  if (quote) {
    if (quote.ownerTriggerKey === STANDING_QUOTE_TRIGGER) out.push({ key: STANDING_QUOTE_TRIGGER, name: '训练价', standing: true, quoteKey: quote.quoteKey });
    for (const tech of quote.appliedResearch) {
      const key = researchTriggerKey(tech.id);
      if (tech.changes.length && (tech.kind === 'Research' || key === quote.ownerTriggerKey)) {
        const research = row.uniqueTechs?.find((item) => item.techId === tech.id);
        out.push({ key, name: tech.zh, quoteKey: quote.quoteKey, research });
      }
    }
  }
  for (const research of row.uniqueTechs ?? []) {
    const key = researchTriggerKey(research.techId);
    if (!out.some((trigger) => trigger.key === key)) out.push({ key, name: research.zh, research });
  }
  return out;
}
