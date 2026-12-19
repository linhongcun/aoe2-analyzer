import type { Core } from '../../../data';
import { ECO } from '../../../data/eco';
import {
  DEFAULT_PAYOFF,
  PAYOFF_TARGETS,
  calculateEcoPayoff,
  isPayoffCivTechId,
  payoffAvailable,
} from '../../../domain/ecoPayoff';
import { freeProductionTechs } from '../../../domain/production';
import { AGE_ZH } from '../../../domain/ratings';
import { listedGroupCount, techEffectEntries } from '../../../domain/techDetailView';
import type { Tech, Trees } from '../../../domain/types';
import { parsePreviewAge, resolvePreviewCiv } from '../../../shared/utils/entityPreviewShared';

export const SPIES_TECH_ID = 408;

export interface TechPrereqItem {
  readonly id: number;
  readonly zh: string;
  readonly checked: boolean;
  readonly isFree: boolean;
}

export interface TechPayoffToolState {
  supported: boolean;
  civLocked: boolean;
  civBadge: string;
  effectiveCiv: string;
  isTrialCiv: boolean;
  effectiveAge: number;
  summary: string;
  prereqs: readonly TechPrereqItem[];
  ready: boolean;
  href: string | null;
  note: string;
}

export interface TechPreviewToolsResult {
  specialPriceNote: string | null;
  affectedGroupCount: number;
  affectsHref: string | null;
  payoff: TechPayoffToolState;
}

function collectPrereqChain(tech: Tech, techById: Readonly<Record<number, Tech>>): Tech[] {
  const chain: Tech[] = [];
  const seen = new Set<number>([tech.id]);
  let cur = tech.pre;
  while (cur != null && !seen.has(cur)) {
    seen.add(cur);
    const prev = techById[cur];
    if (!prev) break;
    chain.unshift(prev);
    cur = prev.pre;
  }
  return chain;
}

export function evaluateTechPreviewTools(input: {
  tech: Tech;
  core: Core;
  trees: Trees | null;
  treesError: boolean;
  pickedCiv: string;
  pickedAge: string;
  checkedPrereqs: ReadonlySet<number>;
}): TechPreviewToolsResult {
  const { tech, core, trees, treesError, pickedCiv, pickedAge, checkedPrereqs } = input;
  const entries = techEffectEntries(tech, core.units, core.buildings);
  const affectedGroupCount = entries.length > 0 ? listedGroupCount(entries, core.units, core.unitById, core.fam) : 0;
  const affectsHref = affectedGroupCount > 0 ? `/tech/${tech.id}?tab=affects` : null;
  const specialPriceNote = tech.id === SPIES_TECH_ID ? '间谍费用随敌方村民数变化。目录只列基础值，实际总价待核。' : null;
  const baseResult = (payoff: TechPayoffToolState): TechPreviewToolsResult => ({
    specialPriceNote, affectedGroupCount, affectsHref, payoff,
  });

  const isGenericPayoff = PAYOFF_TARGETS.some((id) => id === tech.id);
  const isCivPayoff = isPayoffCivTechId(tech.id);
  if (!isGenericPayoff && !isCivPayoff) {
    return baseResult({
      supported: false, civLocked: false, civBadge: '', effectiveCiv: '', isTrialCiv: false,
      effectiveAge: tech.age, summary: '', prereqs: [], ready: false, href: null, note: '这项科技不适用经济科技收益。',
    });
  }

  const civEcoRec = ECO.civEcoTechs?.[String(tech.id)];
  const { effectiveCiv, civLocked, civZh, civBadge, isTrialCiv } = resolvePreviewCiv(tech.civs, {
    pickedCiv,
    exclusiveOverride: isCivPayoff && civEcoRec ? civEcoRec.civ : undefined,
    fallbackTrialCiv: 'Byzantines',
  });
  const civPrefix = isTrialCiv ? `以${civZh}试算` : civZh;
  const effectiveAge = parsePreviewAge(pickedAge) ?? ((isCivPayoff && civEcoRec ? civEcoRec.age : tech.age) || 2);
  const ageZh = AGE_ZH[effectiveAge] ?? String(effectiveAge);
  const pendingSummary = `${civPrefix} · ${ageZh} · 待核对${tech.zh}`;
  const doneSummary = `${civPrefix} · ${ageZh} · ${tech.zh}`;

  const makePayoff = (
    note: string,
    opts?: { summary?: string; prereqs?: readonly TechPrereqItem[]; ready?: boolean; href?: string | null },
  ): TechPreviewToolsResult =>
    baseResult({
      supported: true, civLocked, civBadge, effectiveCiv, isTrialCiv, effectiveAge,
      summary: opts?.summary ?? pendingSummary,
      prereqs: opts?.prereqs ?? [],
      ready: Boolean(opts?.ready),
      href: opts?.href ?? null,
      note,
    });

  if (treesError) return makePayoff('暂时无法核对工具条件。');
  if (!trees) return makePayoff('正在核对研究条件…');

  const ctx = { core, trees };
  const allowedIds = new Set(payoffAvailable(ctx, { civ: effectiveCiv, age: effectiveAge }).map((i) => i.id));
  const freeSet = new Set([...freeProductionTechs(ctx, { civ: effectiveCiv, age: effectiveAge })].filter((id) => allowedIds.has(id)));

  if (!allowedIds.has(tech.id)) return makePayoff('当前条件不可研究，请改选文明或时代。');
  if (freeSet.has(tech.id)) return makePayoff('该文明免费获得这项科技，无需计算回本。', { summary: doneSummary });

  const prereqs: TechPrereqItem[] = collectPrereqChain(tech, core.techById).map((item) => ({
    id: item.id,
    zh: item.zh,
    checked: freeSet.has(item.id) || checkedPrereqs.has(item.id),
    isFree: freeSet.has(item.id),
  }));
  const knownManual = prereqs.filter((item) => !item.isFree && item.checked).map((item) => item.id);
  if (prereqs.some((item) => !item.isFree && !item.checked)) {
    return makePayoff('请先确认已研究前置科技。', { prereqs });
  }

  const evalRes = calculateEcoPayoff(ctx, {
    ...DEFAULT_PAYOFF,
    civ: effectiveCiv,
    age: effectiveAge,
    target: tech.id,
    known: knownManual,
  });

  if (evalRes.state === 'free') return makePayoff('该文明免费获得这项科技，无需计算回本。', { summary: doneSummary, prereqs });
  if (evalRes.state === 'already') return makePayoff('已获得这项科技。', { summary: doneSummary, prereqs });
  if (evalRes.state !== 'ready') return makePayoff(evalRes.errors[0] ?? '当前条件不可研究，请改选文明或时代。', { prereqs });

  const hrefParams = new URLSearchParams({ civ: effectiveCiv, target: String(tech.id), age: String(effectiveAge) });
  if (knownManual.length > 0) hrefParams.set('known', knownManual.join(','));
  return makePayoff('', {
    summary: `${civPrefix} · ${ageZh} · 待研究${tech.zh}`,
    prereqs,
    ready: true,
    href: `/eco-payoff?${hrefParams.toString()}`,
  });
}
