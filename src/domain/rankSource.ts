import type { SimStep } from './simulator';
import type { Effect } from './types';
import type { RankMetricCol } from './unitCivRankMeta';

export type AutoOrigin = {
  key: string;
  kind: 'civ' | 'regional' | 'own-team';
  note: string;
  stepAge: number;
};

export type RankProbe = {
  omit?: string;
  onApplied?: (origin: AutoOrigin, fx: readonly Effect[]) => void;
  onTraceOrigin?: (step: SimStep, origin: AutoOrigin) => void;
};

export type AutoMetric = Exclude<RankMetricCol, 'totalCost' | 'gold'>;
export type RankDifference<C extends string = AutoMetric> = { col: C; before: number; after: number };
export type AutoGroup<C extends AutoMetric = AutoMetric> = {
  key: string;
  kind: AutoOrigin['kind'];
  title: string;
  age: number;
  diffs: RankDifference<C>[];
  notes: string[];
};

export type RankExplanation = {
  onEvent?: (event: 'build' | 'full' | 'omit' | 'quote' | 'discount-omit', civ?: string, key?: string) => void;
};

export function keepsRankSource(probe: RankProbe, origin: AutoOrigin, fx: readonly Effect[]): boolean {
  if (probe.omit === origin.key) return false;
  if (fx.length) probe.onApplied?.(origin, fx);
  return true;
}

const KIND_ORDER = { civ: 0, regional: 1, 'own-team': 2 };

export function collectRankSources(matches: (effect: Effect) => boolean) {
  const candidates = new Map<string, { origin: AutoOrigin; fx: Effect[] }>();
  // Retain every step of a source, including steps that do not change a displayed metric.
  const onApplied: NonNullable<RankProbe['onApplied']> = (origin, fx) => {
    const group = candidates.get(origin.key);
    if (group) group.fx.push(...fx);
    else candidates.set(origin.key, { origin, fx: [...fx] });
  };
  return {
    onApplied,
    candidates: () => [...candidates.values()].filter(({ fx }) => fx.some(matches)).sort((a, b) => KIND_ORDER[a.origin.kind] - KIND_ORDER[b.origin.kind]),
  };
}

export function rankSourceTitle(note: string, age: number, fx: readonly Effect[]): string {
  const title = note.replaceAll('生命值', '生命');
  const armor = title.match(/^(.*)近战护甲 ([+-]\d+)\/远程护甲 \2$/);
  if (
    armor &&
    ['ma', 'pa'].every((s) => {
      const effects = fx.filter((f) => f.s === s);
      return effects.length && effects.every((f) => 'op' in f && (f.op ?? 'add') === 'add') && effects.reduce((sum, f) => sum + f.v, 0) === Number(armor[2]);
    })
  ) {
    return `${armor[1]}近甲、远甲各 ${armor[2]}`;
  }
  const tiers = title.match(/^(.*)在黑暗\/封建\/城堡\/帝王时代的生命 \+(\d+\/\d+\/\d+\/\d+)%$/);
  const hp = fx.filter((f) => f.s === 'hp');
  if (tiers && hp.length && hp.every((f) => 'op' in f && f.op === 'mul')) {
    const tier = tiers[2]!.split('/')[age - 1];
    const pct = (hp.reduce((factor, f) => factor * f.v, 1) - 1) * 100;
    if (tier && Math.abs(pct - Number(tier)) < 0.1) return `${tiers[1]}生命 +${tier}%`;
  }
  return title;
}
