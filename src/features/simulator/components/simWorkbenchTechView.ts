import type { SimResearchPricesData } from '../../../data/simResearchPrices';
import { militaryTechAge } from '../../../domain/availabilityAge';
import { prereqChain } from '../../../domain/prereq';
import { AGE_ZH } from '../../../domain/ratings';
import { ARMY_RES, roundArmyCost } from '../../../domain/researchCostMath';
import { costTechBadgeMap, type SimCostBadgeKind } from '../../../domain/simEffectiveCost';
import { quoteSimTechPrice, type SimTechResearchQuote } from '../../../domain/simResearchCost';
import { simGroup, type SimContext, type SimTech } from '../../../domain/simulator';
import { toggleWorkbenchTech, type SimCatalogInput, type SimReadyState } from '../../../domain/simWorkbench';
import type { Cost, Tech } from '../../../domain/types';

export type SimTechRowStatus = 'selected' | 'available' | 'upgrade-preview' | 'blocked' | 'text-only';
export type SimTechEffectTag = 'text-only' | 'cost-only' | 'cost' | 'partial' | 'undecoded' | null;

export interface SimTechRowView {
  item: SimTech;
  tech: Tech;
  effAge: number;
  effAgeShort: string;
  status: SimTechRowStatus;
  selected: boolean;
  checkable: boolean;
  disabled: boolean;
  effectTag: SimTechEffectTag;
  effectTagLabel: string | null;
  quote: SimTechResearchQuote;
  quoteAge: number;
  baseCost: Cost;
  hasBaseCost: boolean;
  upgradeToAge: number | null;
  addedPrereqNames: readonly string[];
  prereqNames: readonly string[];
  hintText: string | null;
  hintTone: 'warn' | 'muted' | null;
  descText: string | null;
}

export interface SimTechGroupView {
  building: string;
  rows: readonly SimTechRowView[];
}

export interface SimTechGroupsModel {
  groups: readonly SimTechGroupView[];
  hasSelectableTechs: boolean;
}

export interface SimSelectedReceiptRow {
  tech: Tech;
  quote: SimTechResearchQuote;
  hasBaseCost: boolean;
}

function normalizePositiveCost(cost: Cost): Cost {
  const out: Cost = {};
  for (const r of ARMY_RES) {
    const v = cost[r];
    if (v !== undefined && v > 0) out[r] = roundArmyCost(v);
  }
  return out;
}

function hasAnyPositiveCost(cost: Cost): boolean {
  return ARMY_RES.some((r) => (cost[r] ?? 0) > 0);
}

function catalogOnlyQuote(tech: Pick<Tech, 'cost'>): SimTechResearchQuote {
  const baseCost = normalizePositiveCost(tech.cost);
  return {
    state: 'normal',
    cost: baseCost,
    baseCost,
    free: false,
    zero: !hasAnyPositiveCost(baseCost),
    discounted: false,
    hasDecimal: false,
    reason: '',
  };
}

function resolveEffectTag(inSelectable: boolean, hasEf: boolean, badge: SimCostBadgeKind | undefined): { tag: SimTechEffectTag; label: string | null } {
  if (!inSelectable) return { tag: 'text-only', label: '仅文本' };
  if (badge === 'partial') return { tag: 'partial', label: '影响造价 · 部分支持' };
  if (badge === 'undecoded') return { tag: 'undecoded', label: '含未解码效果' };
  if (badge === 'cost') {
    return hasEf ? { tag: 'cost', label: '影响造价' } : { tag: 'cost-only', label: '仅改造价' };
  }
  return { tag: null, label: null };
}

function buildTextOnlyDescription(item: SimTech): string {
  const raw = (item.scopeNote ?? item.t.desc ?? '').trim();
  if (!raw) return '仅供查阅，不计入方案。';
  return raw.endsWith('。') ? `${raw}仅供查阅，不计入方案。` : `${raw}。仅供查阅，不计入方案。`;
}

function buildRowView(
  item: SimTech,
  state: SimReadyState,
  catalog: SimCatalogInput,
  ctx: SimContext,
  costBadges: ReadonlyMap<number, SimCostBadgeKind>,
  prices?: SimResearchPricesData,
): SimTechRowView {
  const { t, ef } = item;
  const effAge = militaryTechAge(state.civ, t.id, t.age);
  const effAgeShort = AGE_ZH[effAge]?.slice(0, 2) ?? '';
  const selected = state.sel.has(t.id);
  const inSelectable = state.selectableAll.has(t.id);
  const badge = costBadges.get(t.id);
  const { tag: effectTag, label: effectTagLabel } = resolveEffectTag(inSelectable, Boolean(ef), badge);
  const baseCost = normalizePositiveCost(t.cost);
  const hasBaseCost = hasAnyPositiveCost(baseCost);
  const selectablePrereqs = prereqChain(t, catalog.techById).filter((p) => state.selectableAll.has(p.id));
  const orderedExistingPrereqs = [...selectablePrereqs].reverse().filter((p) => state.sel.has(p.id));

  if (!inSelectable) {
    return {
      item,
      tech: t,
      effAge,
      effAgeShort,
      status: 'text-only',
      selected: false,
      checkable: false,
      disabled: false,
      effectTag,
      effectTagLabel,
      quote: catalogOnlyQuote(t),
      quoteAge: effAge,
      baseCost,
      hasBaseCost,
      upgradeToAge: null,
      addedPrereqNames: [],
      prereqNames: [],
      hintText: null,
      hintTone: null,
      descText: buildTextOnlyDescription(item),
    };
  }

  const descText = !ef && (item.scopeNote || t.desc) ? (item.scopeNote ?? t.desc ?? null) : null;

  if (selected) {
    const quote = quoteSimTechPrice(t, state.civ, state.age, prices);
    const prereqNames = orderedExistingPrereqs.map((p) => p.zh);
    return {
      item,
      tech: t,
      effAge,
      effAgeShort,
      status: 'selected',
      selected: true,
      checkable: true,
      disabled: false,
      effectTag,
      effectTagLabel,
      quote,
      quoteAge: state.age,
      baseCost: quote.baseCost,
      hasBaseCost: hasAnyPositiveCost(quote.baseCost),
      upgradeToAge: null,
      addedPrereqNames: [],
      prereqNames,
      hintText: prereqNames.length > 0 ? `前置 ${prereqNames.join('、')}` : null,
      hintTone: prereqNames.length > 0 ? 'muted' : null,
      descText,
    };
  }

  // Dry-run toggleWorkbenchTech to verify eligibility & determine effective target age before quoting.
  const preview = toggleWorkbenchTech(state, t.id, catalog, ctx);
  if (!preview.sel.has(t.id)) {
    return {
      item,
      tech: t,
      effAge,
      effAgeShort,
      status: 'blocked',
      selected: false,
      checkable: true,
      disabled: true,
      effectTag,
      effectTagLabel,
      quote: catalogOnlyQuote(t),
      quoteAge: effAge,
      baseCost,
      hasBaseCost,
      upgradeToAge: null,
      addedPrereqNames: [],
      prereqNames: selectablePrereqs.map((p) => p.zh),
      hintText: '当前条件无法满足前置',
      hintTone: 'warn',
      descText,
    };
  }

  const quoteAge = preview.age;
  const quote = quoteSimTechPrice(t, state.civ, quoteAge, prices);
  const addedPrereqNames = selectablePrereqs.filter((p) => preview.sel.has(p.id) && !state.sel.has(p.id)).map((p) => p.zh);
  const existingPrereqNames = orderedExistingPrereqs.map((p) => p.zh);

  if (preview.age > state.age) {
    const targetAgeShort = AGE_ZH[preview.age]?.slice(0, 2) ?? '';
    let hintText = `升至${targetAgeShort}`;
    if (addedPrereqNames.length > 0) {
      hintText = `升至${targetAgeShort} · 同选${addedPrereqNames.join('、')}`;
    } else if (existingPrereqNames.length > 0) {
      hintText = `升至${targetAgeShort} · 前置 ${existingPrereqNames.join('、')}`;
    }
    return {
      item,
      tech: t,
      effAge,
      effAgeShort,
      status: 'upgrade-preview',
      selected: false,
      checkable: true,
      disabled: false,
      effectTag,
      effectTagLabel,
      quote,
      quoteAge,
      baseCost: quote.baseCost,
      hasBaseCost: hasAnyPositiveCost(quote.baseCost),
      upgradeToAge: preview.age,
      addedPrereqNames,
      prereqNames: existingPrereqNames,
      hintText,
      hintTone: 'warn',
      descText,
    };
  }

  const hintText =
    addedPrereqNames.length > 0 ? `同选${addedPrereqNames.join('、')}` : existingPrereqNames.length > 0 ? `前置 ${existingPrereqNames.join('、')}` : null;

  return {
    item,
    tech: t,
    effAge,
    effAgeShort,
    status: 'available',
    selected: false,
    checkable: true,
    disabled: false,
    effectTag,
    effectTagLabel,
    quote,
    quoteAge,
    baseCost: quote.baseCost,
    hasBaseCost: hasAnyPositiveCost(quote.baseCost),
    upgradeToAge: null,
    addedPrereqNames,
    prereqNames: existingPrereqNames,
    hintText,
    hintTone: hintText ? 'muted' : null,
    descText,
  };
}

/** Build grouped tech rows for the standalone simulator workbench, placing 铁匠铺 first when present. */
export function buildSimTechGroups(state: SimReadyState, catalog: SimCatalogInput, ctx: SimContext, prices?: SimResearchPricesData): SimTechGroupsModel {
  const costBadges = costTechBadgeMap(state.costTechs);
  const buckets = new Map<string, { index: number; row: SimTechRowView }[]>();
  const order: string[] = [];

  state.avail.forEach((item, index) => {
    const building = simGroup(item.t);
    let list = buckets.get(building);
    if (!list) {
      list = [];
      buckets.set(building, list);
      order.push(building);
    }
    list.push({ index, row: buildRowView(item, state, catalog, ctx, costBadges, prices) });
  });

  const sortedBuildings = [...order].sort((a, b) => {
    if (a === '铁匠铺' && b !== '铁匠铺') return -1;
    if (b === '铁匠铺' && a !== '铁匠铺') return 1;
    return order.indexOf(a) - order.indexOf(b);
  });

  const groups: SimTechGroupView[] = sortedBuildings.map((building) => {
    const list = buckets.get(building) ?? [];
    const sortedRows = [...list]
      .sort((a, b) => {
        if (a.row.checkable !== b.row.checkable) return a.row.checkable ? -1 : 1;
        if (a.row.effAge !== b.row.effAge) return a.row.effAge - b.row.effAge;
        return a.index - b.index;
      })
      .map((entry) => entry.row);
    return { building, rows: sortedRows };
  });

  return {
    groups,
    hasSelectableTechs: state.selectableAll.size > 0,
  };
}

/** Build deduplicated itemized receipt of selected techs quoted at the final active age. */
export function buildSelectedTechReceipt(state: SimReadyState, prices?: SimResearchPricesData): SimSelectedReceiptRow[] {
  const seen = new Set<number>();
  const rows: SimSelectedReceiptRow[] = [];
  for (const item of state.avail) {
    const id = item.t.id;
    if (!state.sel.has(id) || seen.has(id)) continue;
    seen.add(id);
    const quote = quoteSimTechPrice(item.t, state.civ, state.age, prices);
    rows.push({
      tech: item.t,
      quote,
      hasBaseCost: hasAnyPositiveCost(quote.baseCost),
    });
  }
  return rows;
}
