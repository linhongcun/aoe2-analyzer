import { civByEn, type Core } from '../../../data';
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
  const affectedGroupCount =
    entries.length > 0 ? listedGroupCount(entries, core.units, core.unitById, core.fam) : 0;
  const affectsHref = affectedGroupCount > 0 ? `/tech/${tech.id}?tab=affects` : null;

  const specialPriceNote =
    tech.id === SPIES_TECH_ID ? '间谍费用随敌方村民数变化。目录只列基础值，实际总价待核。' : null;

  const isGenericPayoff = PAYOFF_TARGETS.some((id) => id === tech.id);
  const isCivPayoff = isPayoffCivTechId(tech.id);

  if (!isGenericPayoff && !isCivPayoff) {
    return {
      specialPriceNote,
      affectedGroupCount,
      affectsHref,
      payoff: {
        supported: false,
        civLocked: false,
        civBadge: '',
        effectiveCiv: '',
        isTrialCiv: false,
        effectiveAge: tech.age,
        summary: '',
        prereqs: [],
        ready: false,
        href: null,
        note: '这项科技不适用经济科技收益。',
      },
    };
  }

  const civEcoRec = ECO.civEcoTechs?.[String(tech.id)];
  const exclusiveCiv = isCivPayoff && civEcoRec ? civEcoRec.civ : tech.civs.length === 1 ? (tech.civs[0] ?? '') : '';
  const civLocked = Boolean(exclusiveCiv);
  const isTrialCiv = !exclusiveCiv && !pickedCiv;
  const effectiveCiv = exclusiveCiv || pickedCiv || 'Byzantines';
  const civZh = civByEn(effectiveCiv)?.zh ?? effectiveCiv;
  const civBadge = exclusiveCiv ? `${civZh} · 专属` : '';
  const civPrefix = isTrialCiv ? `以${civZh}试算` : civZh;

  const defaultAge = (isCivPayoff && civEcoRec ? civEcoRec.age : tech.age) || 2;
  const parsedAge = /^[1-4]$/.test(pickedAge) ? Number(pickedAge) : null;
  const effectiveAge = parsedAge ?? defaultAge;
  const ageZh = AGE_ZH[effectiveAge] ?? String(effectiveAge);

  if (treesError) {
    return {
      specialPriceNote,
      affectedGroupCount,
      affectsHref,
      payoff: {
        supported: true,
        civLocked,
        civBadge,
        effectiveCiv,
        isTrialCiv,
        effectiveAge,
        summary: `${civPrefix} · ${ageZh} · 待核对${tech.zh}`,
        prereqs: [],
        ready: false,
        href: null,
        note: '暂时无法核对工具条件。',
      },
    };
  }

  if (!trees) {
    return {
      specialPriceNote,
      affectedGroupCount,
      affectsHref,
      payoff: {
        supported: true,
        civLocked,
        civBadge,
        effectiveCiv,
        isTrialCiv,
        effectiveAge,
        summary: `${civPrefix} · ${ageZh} · 待核对${tech.zh}`,
        prereqs: [],
        ready: false,
        href: null,
        note: '正在核对研究条件…',
      },
    };
  }

  const ctx = { core, trees };
  const avail = payoffAvailable(ctx, { civ: effectiveCiv, age: effectiveAge });
  const allowedIds = new Set(avail.map((item) => item.id));
  const freeSet = new Set([...freeProductionTechs(ctx, { civ: effectiveCiv, age: effectiveAge })].filter((id) => allowedIds.has(id)));

  if (!allowedIds.has(tech.id)) {
    return {
      specialPriceNote,
      affectedGroupCount,
      affectsHref,
      payoff: {
        supported: true,
        civLocked,
        civBadge,
        effectiveCiv,
        isTrialCiv,
        effectiveAge,
        summary: `${civPrefix} · ${ageZh} · 待核对${tech.zh}`,
        prereqs: [],
        ready: false,
        href: null,
        note: '当前条件不可研究，请改选文明或时代。',
      },
    };
  }

  if (freeSet.has(tech.id)) {
    return {
      specialPriceNote,
      affectedGroupCount,
      affectsHref,
      payoff: {
        supported: true,
        civLocked,
        civBadge,
        effectiveCiv,
        isTrialCiv,
        effectiveAge,
        summary: `${civPrefix} · ${ageZh} · ${tech.zh}`,
        prereqs: [],
        ready: false,
        href: null,
        note: '该文明免费获得这项科技，无需计算回本。',
      },
    };
  }

  const prereqChain = collectPrereqChain(tech, core.techById);
  const prereqs: TechPrereqItem[] = prereqChain.map((item) => ({
    id: item.id,
    zh: item.zh,
    checked: freeSet.has(item.id) || checkedPrereqs.has(item.id),
    isFree: freeSet.has(item.id),
  }));

  const missingManual = prereqs.filter((item) => !item.isFree && !item.checked);
  const knownManual = prereqs.filter((item) => !item.isFree && item.checked).map((item) => item.id);

  if (missingManual.length > 0) {
    return {
      specialPriceNote,
      affectedGroupCount,
      affectsHref,
      payoff: {
        supported: true,
        civLocked,
        civBadge,
        effectiveCiv,
        isTrialCiv,
        effectiveAge,
        summary: `${civPrefix} · ${ageZh} · 待核对${tech.zh}`,
        prereqs,
        ready: false,
        href: null,
        note: '请先确认已研究前置科技。',
      },
    };
  }

  const evalRes = calculateEcoPayoff(ctx, {
    ...DEFAULT_PAYOFF,
    civ: effectiveCiv,
    age: effectiveAge,
    target: tech.id,
    known: knownManual,
  });

  if (evalRes.state === 'free') {
    return {
      specialPriceNote,
      affectedGroupCount,
      affectsHref,
      payoff: {
        supported: true,
        civLocked,
        civBadge,
        effectiveCiv,
        isTrialCiv,
        effectiveAge,
        summary: `${civPrefix} · ${ageZh} · ${tech.zh}`,
        prereqs,
        ready: false,
        href: null,
        note: '该文明免费获得这项科技，无需计算回本。',
      },
    };
  }

  if (evalRes.state === 'already') {
    return {
      specialPriceNote,
      affectedGroupCount,
      affectsHref,
      payoff: {
        supported: true,
        civLocked,
        civBadge,
        effectiveCiv,
        isTrialCiv,
        effectiveAge,
        summary: `${civPrefix} · ${ageZh} · ${tech.zh}`,
        prereqs,
        ready: false,
        href: null,
        note: '已获得这项科技。',
      },
    };
  }

  if (evalRes.state !== 'ready') {
    return {
      specialPriceNote,
      affectedGroupCount,
      affectsHref,
      payoff: {
        supported: true,
        civLocked,
        civBadge,
        effectiveCiv,
        isTrialCiv,
        effectiveAge,
        summary: `${civPrefix} · ${ageZh} · 待核对${tech.zh}`,
        prereqs,
        ready: false,
        href: null,
        note: evalRes.errors[0] ?? '当前条件不可研究，请改选文明或时代。',
      },
    };
  }

  const hrefParams = new URLSearchParams({
    civ: effectiveCiv,
    target: String(tech.id),
    age: String(effectiveAge),
  });
  if (knownManual.length > 0) {
    hrefParams.set('known', knownManual.join(','));
  }

  return {
    specialPriceNote,
    affectedGroupCount,
    affectsHref,
    payoff: {
      supported: true,
      civLocked,
      civBadge,
      effectiveCiv,
      isTrialCiv,
      effectiveAge,
      summary: `${civPrefix} · ${ageZh} · 待研究${tech.zh}`,
      prereqs,
      ready: true,
      href: `/eco-payoff?${hrefParams.toString()}`,
      note: '',
    },
  };
}
