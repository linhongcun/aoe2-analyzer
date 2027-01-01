/** Single-hop lossless redirect resolver for legacy dashboard paths (issue 2643). */
import type { DashboardSlug } from '../shared/nav/pageRegistry';
import {
  boardAnchorTarget,
  dashboardPath,
  isCivModelAnchorConflict,
  normalizeBoardParams,
  serializeBoardSearch,
} from './dashboardUrl';
import { asSearchParams } from '../shared/utils/queryCodec';

type LegacyTab = 'windows' | 'nogold' | 'ceilings' | 'early' | 'economy' | 'combat';

const LEGACY_TABS = new Set<LegacyTab>(['windows', 'nogold', 'ceilings', 'early', 'economy', 'combat']);

const LEGACY_TAB_SUBS: Readonly<Partial<Record<LegacyTab, Readonly<Record<string, { readonly slug: DashboardSlug; readonly sub?: string }>>>>> = Object.freeze({
  ceilings: {
    range: { slug: 'ceilings', sub: 'range' },
    dominance: { slug: 'ceilings', sub: 'dominance' },
  },
  economy: {
    physical: { slug: 'gathering', sub: 'physical' },
    'pop-hybrid': { slug: 'gathering', sub: 'pop-hybrid' },
    relic: { slug: 'gold-and-cost', sub: 'relic' },
    resources: { slug: 'gold-and-cost', sub: 'resources' },
    payoff: { slug: 'eco-benchmarks', sub: 'payoff' },
    production: { slug: 'eco-benchmarks', sub: 'production' },
    construction: { slug: 'eco-benchmarks', sub: 'construction' },
  },
  combat: {
    breakpoints: { slug: 'breakpoints' },
    mechanisms: { slug: 'mechanisms' },
    'team-bonuses': { slug: 'team-bonuses' },
  },
});

const LEGACY_DEFAULT_TARGET: Readonly<Record<LegacyTab, { readonly slug: DashboardSlug; readonly sub?: string }>> = Object.freeze({
  windows: { slug: 'civ-model', sub: 'windows' },
  nogold: { slug: 'civ-model', sub: 'nogold' },
  ceilings: { slug: 'ceilings', sub: 'range' },
  early: { slug: 'early-unlocks' },
  economy: { slug: 'gathering', sub: 'physical' },
  combat: { slug: 'breakpoints' },
});

const LEGACY_PARAM_OWNERS: Readonly<Partial<Record<LegacyTab, readonly { readonly keys: readonly string[]; readonly slug: DashboardSlug; readonly sub?: string }[]>>> = Object.freeze({
  ceilings: [
    { keys: ['ra', 'rc', 'rl'], slug: 'ceilings', sub: 'range' },
    { keys: ['da', 'dc', 'dl', 'metric', 'civ'], slug: 'ceilings', sub: 'dominance' },
  ],
  economy: [
    { keys: ['age', 'cost'], slug: 'gold-and-cost', sub: 'resources' },
    { keys: ['tech', 'order', 'farm'], slug: 'eco-benchmarks', sub: 'payoff' },
    { keys: ['knight', 'xbow', 'pike', 'scout'], slug: 'eco-benchmarks', sub: 'production' },
    { keys: ['res'], slug: 'gathering', sub: 'pop-hybrid' },
    { keys: ['farms', 'hc'], slug: 'gathering', sub: 'physical' },
  ],
  combat: [
    { keys: ['age', 'effect'], slug: 'breakpoints' },
    { keys: ['armor'], slug: 'mechanisms' },
    { keys: ['use', 'scope', 'q', 'water', 'limited'], slug: 'team-bonuses' },
  ],
});

const LEGACY_CROSS_ANCHORS: Readonly<Record<string, { readonly allowedTabs: readonly LegacyTab[]; readonly slug: DashboardSlug; readonly sub?: string }>> = Object.freeze({
  'dash-scissors': { allowedTabs: ['windows', 'nogold'], slug: 'civ-model', sub: 'nogold' },
  'thresholds-early': { allowedTabs: ['ceilings', 'early'], slug: 'early-unlocks' },
});

function readFocusSection(state: unknown): string | null {
  if (!state || typeof state !== 'object') return null;
  const v = (state as Record<string, unknown>).focusSection;
  return typeof v === 'string' && v.trim() ? v.trim() : null;
}

function sameDomainAnchor(tab: LegacyTab, anchorSlug: DashboardSlug): boolean {
  if (tab === 'windows' || tab === 'nogold') return anchorSlug === 'civ-model';
  if (tab === 'ceilings') return anchorSlug === 'ceilings';
  if (tab === 'early') return anchorSlug === 'early-unlocks';
  if (tab === 'economy') return anchorSlug === 'gathering' || anchorSlug === 'gold-and-cost' || anchorSlug === 'eco-benchmarks';
  return anchorSlug === 'breakpoints' || anchorSlug === 'mechanisms' || anchorSlug === 'team-bonuses';
}

export interface LegacyRedirectResult {
  readonly slug: DashboardSlug;
  readonly pathname: string;
  readonly sub?: string;
  readonly search: string;
  readonly hash: string;
  readonly invalidNotice: boolean;
  readonly invalidKeys: readonly string[];
  readonly focusSection?: string;
}

export function resolveLegacyDashboardRedirect(
  input: string | URLSearchParams,
  hash = '',
  state: unknown = null,
): LegacyRedirectResult {
  const params = asSearchParams(input);
  const rawHash = hash.trim();
  const anchorInfo = rawHash ? boardAnchorTarget(rawHash) : null;
  const focusSection = readFocusSection(state);

  const tabValues = params.getAll('tab');
  const viewValues = params.getAll('view');
  const hasTab = tabValues.length > 0;
  let invalidNotice = false;
  let fallbackTab = false;
  let tab: LegacyTab = 'windows';

  if (hasTab) {
    if (tabValues.length === 1 && tabValues[0] && LEGACY_TABS.has(tabValues[0] as LegacyTab)) {
      tab = tabValues[0] as LegacyTab;
    } else {
      invalidNotice = true;
      fallbackTab = true;
    }
  } else if (viewValues.length > 0) {
    if (viewValues.length === 1 && viewValues[0] && LEGACY_TABS.has(viewValues[0] as LegacyTab)) {
      tab = viewValues[0] as LegacyTab;
    } else {
      invalidNotice = true;
      fallbackTab = true;
    }
  }

  const cleanParams = new URLSearchParams(params);
  cleanParams.delete('tab');
  cleanParams.delete('view');

  const subValues = cleanParams.getAll('sub');
  const subMap = LEGACY_TAB_SUBS[tab];
  let explicitValidSub: { readonly slug: DashboardSlug; readonly sub?: string } | null = null;
  let subInvalid = false;

  if (subValues.length > 0) {
    cleanParams.delete('sub');
    if (subMap && subValues.length === 1 && subValues[0] && Object.hasOwn(subMap, subValues[0]) && subMap[subValues[0]]) {
      explicitValidSub = subMap[subValues[0]]!;
    } else {
      subInvalid = true;
      invalidNotice = true;
    }
  }

  let target: { readonly slug: DashboardSlug; readonly sub?: string } | null =
    explicitValidSub ?? (subInvalid ? LEGACY_DEFAULT_TARGET[tab] : null);

  // Priority: explicit valid sub > cross-board legacy anchor > same-domain anchor > matching state.focusSection > exclusive param > default.
  if (!target && !fallbackTab && anchorInfo) {
    const cross = Object.hasOwn(LEGACY_CROSS_ANCHORS, anchorInfo.anchorId) ? LEGACY_CROSS_ANCHORS[anchorInfo.anchorId] : undefined;
    if (cross && (!hasTab || cross.allowedTabs.includes(tab))) {
      target = { slug: cross.slug, ...(cross.sub ? { sub: cross.sub } : {}) };
    } else if (sameDomainAnchor(tab, anchorInfo.slug)) {
      target = { slug: anchorInfo.slug, ...(anchorInfo.sub ? { sub: anchorInfo.sub } : {}) };
    }
  }

  if (!target && !fallbackTab && focusSection === 'dash-econ-a2' && (!hasTab || tab === 'economy')) {
    target = { slug: 'gold-and-cost', sub: 'resources' };
  }

  if (!target && !fallbackTab) {
    const owners = LEGACY_PARAM_OWNERS[tab];
    if (owners) {
      const presentKeys = new Set(cleanParams.keys());
      const hit = owners.find((entry) => entry.keys.some((k) => presentKeys.has(k)));
      if (hit) target = { slug: hit.slug, ...(hit.sub ? { sub: hit.sub } : {}) };
    }
  }

  if (!target) target = LEGACY_DEFAULT_TARGET[tab];

  // Bare #dash-naval with no conflicting land params injects theater=naval on the single hop.
  if (
    target.slug === 'civ-model' &&
    target.sub === 'windows' &&
    anchorInfo?.anchorId === 'dash-naval' &&
    !cleanParams.has('theater') &&
    !cleanParams.has('span') &&
    !cleanParams.has('scope')
  ) {
    cleanParams.set('theater', 'naval');
  }

  const normalized = normalizeBoardParams(target.slug, cleanParams, target.sub);
  const invalidKeys = subInvalid ? [...new Set([...normalized.invalidKeys, 'sub'])].sort() : normalized.invalidKeys;

  const navalConflict =
    target.slug === 'civ-model' &&
    target.sub === 'windows' &&
    isCivModelAnchorConflict(normalized.params.theater, anchorInfo?.anchorId);

  const anchorMatches = Boolean(
    anchorInfo &&
    !navalConflict &&
    anchorInfo.slug === target.slug &&
    (!anchorInfo.sub || anchorInfo.sub === target.sub),
  );

  if (invalidKeys.length > 0 || navalConflict || (rawHash && !anchorMatches)) {
    invalidNotice = true;
  }

  const search = serializeBoardSearch(target.slug, normalized.params, target.sub);
  const keepFocus = focusSection === 'dash-econ-a2' && target.slug === 'gold-and-cost' && target.sub === 'resources';

  return {
    slug: target.slug,
    pathname: dashboardPath(target.slug),
    ...(target.sub ? { sub: target.sub } : {}),
    search,
    hash: anchorInfo && anchorMatches ? `#${anchorInfo.anchorId}` : '',
    invalidNotice,
    invalidKeys,
    ...(keepFocus ? { focusSection } : {}),
  };
}
