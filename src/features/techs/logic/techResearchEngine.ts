/** 科技详情按需研究资格、7 对冲突核查、分时代条件报价与研究关系图（仅经动态 import 按需加载）。 */
import { civByEn, civs, type Core } from '../../../data';
import { ARMY_RESEARCH } from '../../../data/armyResearch';
import { ECO } from '../../../data/eco';
import { hasLitTreeNode, militaryTechAge, treeNodeEarliestAge } from '../../../domain/availabilityAge';
import { AGE_BY_TECH } from '../../../domain/gameIds';
import { productionTechAge } from '../../../domain/productionTechAge';
import { AGE_SHORT_ZH, AGE_ZH, RES_ZH } from '../../../domain/ratings';
import { ARMY_RES } from '../../../domain/researchCostMath';
import { quoteSimTechPrice, type SimTechResearchQuote } from '../../../domain/simResearchCost';
import type { Building, Cost, Tech, Trees } from '../../../domain/types';
import { SPIES_TECH_ID, uniqueValidCivs } from './techDetailSummary';

export type TechQualificationStatus = 'available' | 'unavailable' | 'conflict' | 'missing-node';
export type TechConflictDirection = 'tree-only' | 'dat-only';

export interface TechQualificationConflict {
  readonly civEn: string;
  readonly direction: TechConflictDirection;
}

export interface TechQualificationResult {
  readonly status: TechQualificationStatus;
  readonly civEn: string;
  readonly civZh: string;
  readonly earliestAge: number;
  readonly earlyEcoNote: string | null;
  readonly altBuildings: readonly Building[];
  readonly franksBloodlinesNote: boolean;
  readonly conflictDirection?: TechConflictDirection;
}

export interface TechPriceBand {
  readonly startAge: number;
  readonly endAge: number;
  readonly label: string;
  readonly quote: SimTechResearchQuote;
  readonly isHighlighted: boolean;
}

export interface TechPriceSchedule {
  readonly kind: 'ready' | 'dynamic' | 'too-early' | 'paused';
  readonly bands: readonly TechPriceBand[];
  readonly earliestAge: number;
  readonly dynamicTitle?: string;
  readonly dynamicNote?: string;
}

export interface TechRelationPrereqItem {
  readonly id: number;
  readonly kind: 'age' | 'tech' | 'auto';
  readonly label: string;
  readonly tech?: Tech;
  readonly detail?: string;
}

export interface TechRelationFollowupItem {
  readonly tech: Tech;
  readonly required: boolean;
}

export interface TechRelationsModel {
  readonly hasNode: boolean;
  readonly directPrereqs: readonly TechRelationPrereqItem[];
  readonly directNeededCount: number;
  readonly isMultiChoice: boolean;
  readonly directFollowups: readonly TechRelationFollowupItem[];
  readonly primaryBuilding: Building | null;
  readonly civBuildings: readonly Building[];
  readonly catalogPrevious: Tech | null;
  readonly catalogNext: readonly Tech[];
  readonly preIsCatalogOnly: boolean;
}

const CIV_ZH_BY_NODE_ID = new Map<number, string>(
  Object.entries(ARMY_RESEARCH.civs).map(([en, data]) => [data.id, civByEn(en)?.zh ?? en]),
);

const isAgeUpTech = (techId: number) => techId === 101 || techId === 102 || techId === 103;

const ownCiv = (en: string) => (Object.hasOwn(ARMY_RESEARCH.civs, en) ? ARMY_RESEARCH.civs[en] : undefined);
const REENABLED = new Set(Object.values(ARMY_RESEARCH.civs).flatMap((c) => c.enabled ?? []));
const REGIONAL_DISABLED = new Set(
  Object.values(ARMY_RESEARCH.nodes)
    .filter((n) => n.civ < 0 && n.location <= 0 && !n.requires.length && !n.count && !n.time && !n.cost.length)
    .flatMap((n) => n.mods.filter((m) => m.Type === 102).map((m) => Math.round(m.D)))
    .filter((d) => REENABLED.has(d)),
);

const isDatAvailable = (tid: number, en: string): boolean => {
  const n = Object.hasOwn(ARMY_RESEARCH.nodes, String(tid)) ? ARMY_RESEARCH.nodes[String(tid)] : undefined;
  const c = ownCiv(en);
  return !!n && !!c && (n.civ < 0 || n.civ === c.id) && !c.disabled.includes(tid) && (!REGIONAL_DISABLED.has(tid) || !!c.enabled?.includes(tid));
};

/** 扫描全文明与当前科技树，找出正向（树亮研究表禁）与反向（树暗研究表未禁）的资格冲突。 */
export function detectTechQualificationConflicts(tech: Tech, trees: Trees | null): TechQualificationConflict[] {
  const cat = new Set(uniqueValidCivs(tech.civs));
  return civs.flatMap<TechQualificationConflict>(({ en }) => {
    const ok = cat.has(en) && (!trees || hasLitTreeNode(trees, en, 't', tech.id));
    if (ok && ownCiv(en)?.disabled.includes(tech.id)) return [{ civEn: en, direction: 'tree-only' as const }];
    return !ok && trees && isDatAvailable(tech.id, en) ? [{ civEn: en, direction: 'dat-only' as const }] : [];
  });
}

export function findCivAltResearchBuildings(tech: Tech, civEn: string, trees: Trees, core: Pick<Core, 'buildingById'>): Building[] {
  const blocks = Object.hasOwn(trees.t, civEn) ? trees.t[civEn] : undefined;
  if (!Array.isArray(blocks)) return [];
  const seen = new Set<number>();
  const out: Building[] = [];
  for (const block of blocks) {
    const bId = block[0];
    if (bId === tech.b || seen.has(bId)) continue;
    if (!block[3].some((cell) => cell[2] === 't' && cell[3] === tech.id && cell[4] === 1)) continue;
    const b = core.buildingById[bId];
    if (b) { seen.add(bId); out.push(b); }
  }
  return out;
}

export function evaluateTechQualification(tech: Tech, civEn: string, trees: Trees, core: Pick<Core, 'buildingById'>): TechQualificationResult {
  const civZh = civByEn(civEn)?.zh ?? civEn;
  const blocked = (status: Exclude<TechQualificationStatus, 'available'>, franksBloodlinesNote = false, conflictDirection?: TechConflictDirection): TechQualificationResult => ({
    status, civEn, civZh, earliestAge: tech.age, earlyEcoNote: null, altBuildings: [], franksBloodlinesNote, ...(conflictDirection ? { conflictDirection } : {}),
  });
  if (!uniqueValidCivs(tech.civs).includes(civEn) || !hasLitTreeNode(trees, civEn, 't', tech.id)) {
    return isDatAvailable(tech.id, civEn) ? blocked('conflict', false, 'dat-only') : blocked('unavailable', tech.id === 435 && civEn === 'Franks');
  }
  if (ownCiv(civEn)?.disabled.includes(tech.id)) return blocked('conflict', false, 'tree-only');
  if (!Object.hasOwn(ARMY_RESEARCH.nodes, String(tech.id))) return blocked('missing-node');

  const rowAge = treeNodeEarliestAge(trees, civEn, 't', tech.id);
  const earliestAge = isAgeUpTech(tech.id)
    ? tech.age
    : Math.max(1, Math.min(4, militaryTechAge(civEn, tech.id, Math.max(tech.age, Number.isFinite(rowAge) ? rowAge : tech.age))));
  let earlyEcoNote: string | null = null;
  if (civEn === 'Burgundians' && ECO.ecoTechs?.[String(tech.id)]) {
    const prodAge = productionTechAge(tech, civEn);
    if (prodAge < earliestAge) earlyEcoNote = `仅生产与经济收益按${AGE_ZH[prodAge] ?? String(prodAge)}起算。`;
  }

  return {
    status: 'available', civEn, civZh, earliestAge, earlyEcoNote,
    altBuildings: findCivAltResearchBuildings(tech, civEn, trees, core),
    franksBloodlinesNote: false,
  };
}

const quoteSignature = (q: SimTechResearchQuote): string =>
  [q.state, q.free ? '1' : '0', q.zero ? '1' : '0', q.reason, ...ARMY_RES.map((r) => (q.cost?.[r] === undefined ? '_' : String(q.cost[r])))].join('|');

export function buildTechPriceSchedule(
  tech: Tech,
  qual: TechQualificationResult,
  selectedAge: number | null,
  highlightedAge: number | null,
): TechPriceSchedule {
  if (qual.status !== 'available') return { kind: 'paused', bands: [], earliestAge: qual.earliestAge };
  if (tech.id === SPIES_TECH_ID) {
    return {
      kind: 'dynamic', bands: [], earliestAge: qual.earliestAge,
      dynamicTitle: '目录单价，按模式计费',
      dynamicNote: '间谍按敌方村民人数计费。叛徒按模式单独计费，无法给出固定总价。',
    };
  }
  if (selectedAge !== null && selectedAge < qual.earliestAge) return { kind: 'too-early', bands: [], earliestAge: qual.earliestAge };

  if (isAgeUpTech(tech.id) || selectedAge !== null) {
    const age = selectedAge ?? qual.earliestAge;
    return {
      kind: 'ready',
      earliestAge: qual.earliestAge,
      bands: [{ startAge: age, endAge: age, label: AGE_ZH[age] ?? String(age), quote: quoteSimTechPrice(tech, qual.civEn, age), isHighlighted: true }],
    };
  }

  const merged: TechPriceBand[] = [];
  for (let age = qual.earliestAge; age <= 4; age++) {
    const quote = quoteSimTechPrice(tech, qual.civEn, age);
    const prev = merged[merged.length - 1];
    if (prev && quoteSignature(prev.quote) === quoteSignature(quote) && prev.endAge + 1 === age) {
      merged[merged.length - 1] = {
        ...prev,
        endAge: age,
        label: `${AGE_SHORT_ZH[prev.startAge as 1 | 2 | 3 | 4]}至${AGE_SHORT_ZH[age as 1 | 2 | 3 | 4]}`,
        isHighlighted: highlightedAge !== null && highlightedAge >= prev.startAge && highlightedAge <= age,
      };
    } else {
      merged.push({ startAge: age, endAge: age, label: AGE_ZH[age] ?? String(age), quote, isHighlighted: highlightedAge === age });
    }
  }
  return { kind: 'ready', bands: merged, earliestAge: qual.earliestAge };
}

export interface FormattedResourceEntry {
  readonly key: 'Food' | 'Wood' | 'Gold' | 'Stone';
  readonly label: string;
  readonly value: number;
}

function collectVisibleCostEntries(cost: Cost, baseCost?: Cost): FormattedResourceEntry[] {
  const out: FormattedResourceEntry[] = [];
  for (const r of ARMY_RES) {
    const cur = cost[r], base = baseCost?.[r];
    if (cur !== undefined && (cur > 0 || (base !== undefined && base > 0))) out.push({ key: r, label: RES_ZH[r] ?? r, value: cur });
  }
  return out;
}

/** 保留单资源归零（如西班牙铁匠铺黄金归零仍列 0 金），最多两位小数。 */
export function orderedQuoteResources(quote: SimTechResearchQuote): FormattedResourceEntry[] {
  return !quote.cost || quote.free || quote.zero ? [] : collectVisibleCostEntries(quote.cost, quote.baseCost);
}

export function formatCostTextCompact(cost: Cost, baseCost?: Cost): string {
  const entries = collectVisibleCostEntries(cost, baseCost);
  return entries.length ? entries.map((e) => `${e.value} ${e.label}`).join(' ') : '0 资源';
}

function describeAutoConditionNode(reqId: number, core: Pick<Core, 'techById'>): TechRelationPrereqItem {
  const node = ARMY_RESEARCH.nodes[String(reqId)];
  const civZh = node && node.civ >= 0 ? CIV_ZH_BY_NODE_ID.get(node.civ) : undefined;
  const subLabels = (node?.requires ?? [])
    .map((subId) => (AGE_BY_TECH[subId] ? (AGE_ZH[AGE_BY_TECH[subId]!] ?? `时代 ${AGE_BY_TECH[subId]}`) : core.techById[subId]?.zh))
    .filter((s): s is string => Boolean(s));
  return {
    id: reqId,
    kind: 'auto',
    label: civZh ? `${civZh}自动条件` : node?.name ? `自动条件（${node.name}）` : `自动条件 #${reqId}`,
    detail: subLabels.length > 0 ? `需满足：${subLabels.join(' + ')}` : undefined,
  };
}

export function buildTechRelations(
  tech: Tech,
  core: Pick<Core, 'techs' | 'techById' | 'buildingById'>,
  selectedCiv: string,
  qual: TechQualificationResult | null,
  trees: Trees | null,
): TechRelationsModel {
  const primaryBuilding = core.buildingById[tech.b] ?? null;
  const civBuildings = selectedCiv && qual?.status === 'available' && trees ? qual.altBuildings : [];
  const catalogPrevious = tech.pre != null ? (core.techById[tech.pre] ?? null) : null;
  const catalogNext = core.techs.filter((item) => item.pre === tech.id);
  const node = ARMY_RESEARCH.nodes[String(tech.id)];
  if (!node) {
    return {
      hasNode: false, directPrereqs: [], directNeededCount: 0, isMultiChoice: false, directFollowups: [],
      primaryBuilding, civBuildings, catalogPrevious, catalogNext, preIsCatalogOnly: false,
    };
  }

  const arCiv = selectedCiv && qual?.status === 'available' ? ARMY_RESEARCH.civs[selectedCiv] : undefined;
  const isReqReachableForCiv = (reqId: number): boolean => {
    if (!arCiv) return true;
    const reqNode = ARMY_RESEARCH.nodes[String(reqId)];
    return Boolean(reqNode && (reqNode.civ < 0 || reqNode.civ === arCiv.id) && !arCiv.disabled.includes(reqId));
  };

  const directPrereqs: TechRelationPrereqItem[] = node.requires.filter(isReqReachableForCiv).map((reqId) => {
    const ageNum = AGE_BY_TECH[reqId];
    if (ageNum !== undefined) {
      const ageTech = core.techById[reqId];
      return { id: reqId, kind: 'age', label: AGE_ZH[ageNum] ?? `第 ${ageNum} 时代`, ...(ageTech ? { tech: ageTech } : {}) };
    }
    const catalogTech = core.techById[reqId];
    return catalogTech ? { id: reqId, kind: 'tech', label: catalogTech.zh, tech: catalogTech } : describeAutoConditionNode(reqId, core);
  });

  const directNeededCount = Math.min(node.count, directPrereqs.length);
  const directFollowups: TechRelationFollowupItem[] = [];
  for (const candidate of core.techs) {
    if (candidate.id === tech.id) continue;
    const cNode = ARMY_RESEARCH.nodes[String(candidate.id)];
    if (!cNode || !cNode.requires.includes(tech.id)) continue;
    if (arCiv && trees && (!candidate.civs.includes(selectedCiv) || arCiv.disabled.includes(candidate.id) || !hasLitTreeNode(trees, selectedCiv, 't', candidate.id))) continue;
    const viableOthers = cNode.requires.filter((rid) => rid !== tech.id && isReqReachableForCiv(rid));
    directFollowups.push({ tech: candidate, required: viableOthers.length < cNode.count });
  }

  return {
    hasNode: true,
    directPrereqs,
    directNeededCount,
    isMultiChoice: directPrereqs.length > directNeededCount && directNeededCount > 0,
    directFollowups,
    primaryBuilding,
    civBuildings,
    catalogPrevious,
    catalogNext,
    preIsCatalogOnly: Boolean(catalogPrevious && !node.requires.includes(catalogPrevious.id)),
  };
}

export const ALL_CIV_COUNT = civs.length;
