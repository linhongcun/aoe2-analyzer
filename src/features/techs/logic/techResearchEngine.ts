/**
 * 科技详情按需研究资格、7 对冲突核查、分时代条件报价与研究关系图（仅经动态 import 按需加载）。
 */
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

export interface TechQualificationResult {
  readonly status: TechQualificationStatus;
  readonly civEn: string;
  readonly civZh: string;
  readonly earliestAge: number;
  readonly earlyEcoNote: string | null;
  readonly altBuildings: readonly Building[];
  readonly franksBloodlinesNote: boolean;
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

const CIV_ZH_BY_NODE_ID = new Map<number, string>();
for (const [en, data] of Object.entries(ARMY_RESEARCH.civs)) {
  const zh = civByEn(en)?.zh ?? en;
  CIV_ZH_BY_NODE_ID.set(data.id, zh);
}

/** 扫描当前科技的目录文明，找出科技树点亮但研究表禁用的冲突文明（不擅改可用性）。 */
export function detectTechQualificationConflicts(tech: Tech, trees: Trees | null): string[] {
  const valid = uniqueValidCivs(tech.civs);
  const out: string[] = [];
  for (const civEn of valid) {
    const arCiv = ARMY_RESEARCH.civs[civEn];
    if (!arCiv?.disabled.includes(tech.id)) continue;
    if (!trees || hasLitTreeNode(trees, civEn, 't', tech.id)) {
      out.push(civEn);
    }
  }
  return out;
}

export function findCivAltResearchBuildings(tech: Tech, civEn: string, trees: Trees, core: Pick<Core, 'buildingById'>): Building[] {
  const blocks = Object.hasOwn(trees.t, civEn) ? trees.t[civEn] : undefined;
  if (!Array.isArray(blocks)) return [];
  const seen = new Set<number>();
  const out: Building[] = [];
  for (const block of blocks) {
    const bId = block[0];
    if (bId === tech.b || seen.has(bId)) continue;
    const hasLit = block[3].some((cell) => cell[2] === 't' && cell[3] === tech.id && cell[4] === 1);
    if (!hasLit) continue;
    const b = core.buildingById[bId];
    if (b) {
      seen.add(bId);
      out.push(b);
    }
  }
  return out;
}

function isAgeUpTech(techId: number): boolean {
  return techId === 101 || techId === 102 || techId === 103;
}

export function evaluateTechQualification(tech: Tech, civEn: string, trees: Trees, core: Pick<Core, 'buildingById'>): TechQualificationResult {
  const civZh = civByEn(civEn)?.zh ?? civEn;
  const valid = uniqueValidCivs(tech.civs);
  const inCatalog = valid.includes(civEn);
  const lit = hasLitTreeNode(trees, civEn, 't', tech.id);

  if (!inCatalog || !lit) {
    return {
      status: 'unavailable',
      civEn,
      civZh,
      earliestAge: tech.age,
      earlyEcoNote: null,
      altBuildings: [],
      franksBloodlinesNote: tech.id === 435 && civEn === 'Franks',
    };
  }

  const arCiv = ARMY_RESEARCH.civs[civEn];
  if (arCiv?.disabled.includes(tech.id)) {
    return {
      status: 'conflict',
      civEn,
      civZh,
      earliestAge: tech.age,
      earlyEcoNote: null,
      altBuildings: [],
      franksBloodlinesNote: false,
    };
  }

  const node = ARMY_RESEARCH.nodes[String(tech.id)];
  if (!node) {
    return {
      status: 'missing-node',
      civEn,
      civZh,
      earliestAge: tech.age,
      earlyEcoNote: null,
      altBuildings: [],
      franksBloodlinesNote: false,
    };
  }

  const rowAge = treeNodeEarliestAge(trees, civEn, 't', tech.id);
  const earliestAge = isAgeUpTech(tech.id)
    ? tech.age
    : Math.max(1, Math.min(4, militaryTechAge(civEn, tech.id, Math.max(tech.age, Number.isFinite(rowAge) ? rowAge : tech.age))));

  let earlyEcoNote: string | null = null;
  if (civEn === 'Burgundians' && ECO.ecoTechs?.[String(tech.id)]) {
    const prodAge = productionTechAge(tech, civEn);
    if (prodAge < earliestAge) {
      earlyEcoNote = `仅生产与经济收益按${AGE_ZH[prodAge] ?? String(prodAge)}起算。`;
    }
  }

  const altBuildings = findCivAltResearchBuildings(tech, civEn, trees, core);

  return {
    status: 'available',
    civEn,
    civZh,
    earliestAge,
    earlyEcoNote,
    altBuildings,
    franksBloodlinesNote: false,
  };
}

function quoteSignature(q: SimTechResearchQuote): string {
  const parts = [q.state, q.free ? '1' : '0', q.zero ? '1' : '0', q.reason];
  for (const r of ARMY_RES) {
    const v = q.cost?.[r];
    parts.push(v === undefined ? '_' : String(v));
  }
  return parts.join('|');
}

export function buildTechPriceSchedule(
  tech: Tech,
  qual: TechQualificationResult,
  selectedAge: number | null,
  highlightedAge: number | null,
): TechPriceSchedule {
  if (qual.status !== 'available') {
    return { kind: 'paused', bands: [], earliestAge: qual.earliestAge };
  }
  if (tech.id === SPIES_TECH_ID) {
    return {
      kind: 'dynamic',
      bands: [],
      earliestAge: qual.earliestAge,
      dynamicTitle: '目录单价，按模式计费',
      dynamicNote: '间谍按敌方村民人数计费。叛徒按模式单独计费，无法给出固定总价。',
    };
  }
  if (selectedAge !== null && selectedAge < qual.earliestAge) {
    return { kind: 'too-early', bands: [], earliestAge: qual.earliestAge };
  }

  if (isAgeUpTech(tech.id)) {
    const age = selectedAge ?? qual.earliestAge;
    const quote = quoteSimTechPrice(tech, qual.civEn, age);
    return {
      kind: 'ready',
      earliestAge: qual.earliestAge,
      bands: [
        {
          startAge: age,
          endAge: age,
          label: AGE_ZH[age] ?? String(age),
          quote,
          isHighlighted: true,
        },
      ],
    };
  }

  if (selectedAge !== null) {
    const quote = quoteSimTechPrice(tech, qual.civEn, selectedAge);
    return {
      kind: 'ready',
      earliestAge: qual.earliestAge,
      bands: [
        {
          startAge: selectedAge,
          endAge: selectedAge,
          label: AGE_ZH[selectedAge] ?? String(selectedAge),
          quote,
          isHighlighted: true,
        },
      ],
    };
  }

  const raw: { age: number; quote: SimTechResearchQuote; sig: string }[] = [];
  for (let a = qual.earliestAge; a <= 4; a++) {
    const quote = quoteSimTechPrice(tech, qual.civEn, a);
    raw.push({ age: a, quote, sig: quoteSignature(quote) });
  }

  const merged: TechPriceBand[] = [];
  for (const item of raw) {
    const prev = merged[merged.length - 1];
    if (prev && quoteSignature(prev.quote) === item.sig && prev.endAge + 1 === item.age) {
      const isHighlighted = highlightedAge !== null && highlightedAge >= prev.startAge && highlightedAge <= item.age;
      merged[merged.length - 1] = {
        ...prev,
        endAge: item.age,
        label: `${AGE_SHORT_ZH[prev.startAge as 1 | 2 | 3 | 4]}至${AGE_SHORT_ZH[item.age as 1 | 2 | 3 | 4]}`,
        isHighlighted,
      };
    } else {
      merged.push({
        startAge: item.age,
        endAge: item.age,
        label: AGE_ZH[item.age] ?? String(item.age),
        quote: item.quote,
        isHighlighted: highlightedAge === item.age,
      });
    }
  }

  return { kind: 'ready', bands: merged, earliestAge: qual.earliestAge };
}

export interface FormattedResourceEntry {
  readonly key: 'Food' | 'Wood' | 'Gold' | 'Stone';
  readonly label: string;
  readonly value: number;
}

/** 保留单资源归零（如西班牙铁匠铺黄金归零仍列 0 金），最多两位小数。 */
export function orderedQuoteResources(quote: SimTechResearchQuote): FormattedResourceEntry[] {
  if (!quote.cost || quote.free || quote.zero) return [];
  const out: FormattedResourceEntry[] = [];
  for (const r of ARMY_RES) {
    const cur = quote.cost[r];
    const base = quote.baseCost[r];
    if (cur !== undefined && (cur > 0 || (base !== undefined && base > 0))) {
      out.push({ key: r, label: RES_ZH[r] ?? r, value: cur });
    }
  }
  return out;
}

export function formatCostTextCompact(cost: Cost, baseCost?: Cost): string {
  const parts: string[] = [];
  for (const r of ARMY_RES) {
    const cur = cost[r];
    const base = baseCost?.[r];
    if (cur !== undefined && (cur > 0 || (base !== undefined && base > 0))) {
      parts.push(`${cur} ${RES_ZH[r] ?? r}`);
    }
  }
  return parts.length ? parts.join(' ') : '0 资源';
}

function describeAutoConditionNode(reqId: number, core: Pick<Core, 'techById'>): TechRelationPrereqItem {
  const node = ARMY_RESEARCH.nodes[String(reqId)];
  const civZh = node && node.civ >= 0 ? CIV_ZH_BY_NODE_ID.get(node.civ) : undefined;
  const subLabels: string[] = [];
  if (node) {
    for (const subId of node.requires) {
      if (AGE_BY_TECH[subId]) {
        subLabels.push(AGE_ZH[AGE_BY_TECH[subId]!] ?? `时代 ${AGE_BY_TECH[subId]}`);
      } else if (core.techById[subId]) {
        subLabels.push(core.techById[subId]!.zh);
      }
    }
  }
  const label = civZh ? `${civZh}自动条件` : node?.name ? `自动条件（${node.name}）` : `自动条件 #${reqId}`;
  const detail = subLabels.length > 0 ? `需满足：${subLabels.join(' + ')}` : undefined;
  return { id: reqId, kind: 'auto', label, detail };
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
      hasNode: false,
      directPrereqs: [],
      directNeededCount: 0,
      isMultiChoice: false,
      directFollowups: [],
      primaryBuilding,
      civBuildings,
      catalogPrevious,
      catalogNext,
      preIsCatalogOnly: false,
    };
  }

  const arCiv = selectedCiv && qual?.status === 'available' ? ARMY_RESEARCH.civs[selectedCiv] : undefined;

  const isReqReachableForCiv = (reqId: number): boolean => {
    if (!arCiv) return true;
    const reqNode = ARMY_RESEARCH.nodes[String(reqId)];
    if (!reqNode) return false;
    if (reqNode.civ >= 0 && reqNode.civ !== arCiv.id) return false;
    if (arCiv.disabled.includes(reqId)) return false;
    return true;
  };

  const filteredReqIds = node.requires.filter(isReqReachableForCiv);
  const directPrereqs: TechRelationPrereqItem[] = filteredReqIds.map((reqId) => {
    const ageNum = AGE_BY_TECH[reqId];
    if (ageNum !== undefined) {
      const ageTech = core.techById[reqId];
      return {
        id: reqId,
        kind: 'age',
        label: AGE_ZH[ageNum] ?? `第 ${ageNum} 时代`,
        ...(ageTech ? { tech: ageTech } : {}),
      };
    }
    const catalogTech = core.techById[reqId];
    if (catalogTech) {
      return { id: reqId, kind: 'tech', label: catalogTech.zh, tech: catalogTech };
    }
    return describeAutoConditionNode(reqId, core);
  });

  const directNeededCount = Math.min(node.count, directPrereqs.length);
  const isMultiChoice = directPrereqs.length > directNeededCount && directNeededCount > 0;

  const directFollowups: TechRelationFollowupItem[] = [];
  for (const candidate of core.techs) {
    if (candidate.id === tech.id) continue;
    const cNode = ARMY_RESEARCH.nodes[String(candidate.id)];
    if (!cNode || !cNode.requires.includes(tech.id)) continue;
    if (arCiv && trees) {
      if (!candidate.civs.includes(selectedCiv) || arCiv.disabled.includes(candidate.id) || !hasLitTreeNode(trees, selectedCiv, 't', candidate.id)) {
        continue;
      }
    }
    const viableOthers = cNode.requires.filter((rid) => rid !== tech.id && isReqReachableForCiv(rid));
    const required = viableOthers.length < cNode.count;
    directFollowups.push({ tech: candidate, required });
  }

  const preIsCatalogOnly = Boolean(catalogPrevious && !node.requires.includes(catalogPrevious.id));

  return {
    hasNode: true,
    directPrereqs,
    directNeededCount,
    isMultiChoice,
    directFollowups,
    primaryBuilding,
    civBuildings,
    catalogPrevious,
    catalogNext,
    preIsCatalogOnly,
  };
}

export const ALL_CIV_COUNT = civs.length;
