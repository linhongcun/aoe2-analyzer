/** 建筑详情统一条件状态机、前置闭包级联清洗、施工计划与研究费口径（零 React / garrisonGeneral / garrisonHealing 依赖）。 */
import { civByEn, type Core } from '../data';
import { buildingAge, isCivTechEnabled, militaryTechAge } from './availabilityAge';
import type { BuildingSurface } from './buildingDetailView';
import { buildingSimTechs, simulateBuilding } from './buildingSim';
import { TOWN_CENTER_ID } from './buildTimeFacts';
import { civStatus } from './civStatus';
import {
  CONSTRUCTION_DATA,
  DEFAULT_CONSTRUCTION,
  calculateConstruction,
  constructionLink,
  constructionShapeUnlockChain,
  freeConstructionTechs,
  type ConstructionContext,
} from './construction';
import { prereqChain } from './prereq';
import { productionTechAge } from './productionTechAge';
import { AGE_ZH } from './ratings';
import {
  applicableSimCostTechs,
  buildSimEffectiveCost,
  mergeSimCostTechs,
  presetCostTechIds,
  type SimCostTech,
  type SimEffectiveCostView,
} from './simEffectiveCost';
import { quoteSimTechPrice, summarizeSimResearch, type SimResearchSummary, type SimTechResearchQuote } from './simResearchCost';
import { makeSimContext, type SimTech } from './simulator';
import type { Building, StatSet, Tech, Trees } from './types';

export type BuildingProfileMode = 'base' | 'full' | 'custom';

export interface RemovedBuildingTech {
  readonly id: number;
  readonly zh: string;
  readonly reason: string;
}

export interface BuildingConditionResolved {
  readonly civ: string | null;
  readonly requestedCivRaw: string | null;
  readonly invalidCivKind: 'unknown' | 'unowned' | null;
  readonly age: number;
  readonly minAge: number;
  readonly ageAdjustedTo: number | null;
  readonly profile: BuildingProfileMode;
  readonly selectedTechIds: readonly number[];
  readonly shapeUnlockSelectedIds: readonly number[];
  readonly removedTechs: readonly RemovedBuildingTech[];
  readonly fullTechIds: readonly number[];
  readonly simTechs: readonly SimTech[];
  readonly costTechs: readonly SimCostTech[];
  readonly simAvail: readonly SimTech[];
  readonly currentStats: StatSet | null;
  readonly effectiveCost: SimEffectiveCostView | null;
}

export interface ShapeUnlockTechItem {
  readonly id: number;
  readonly zh: string;
  readonly isPrereq: boolean;
  readonly tech: Tech | null;
  readonly available: boolean;
  readonly requiresAge: number | null;
  readonly free: boolean;
  readonly quote: SimTechResearchQuote | null;
}

export interface BuildingConstructionPlan {
  readonly status: 'ready' | 'needs-civ' | 'unsupported-building' | 'tc-feudal-blocked' | 'needs-shape-unlock' | 'trees-pending' | 'trees-error';
  readonly href: string | null;
  readonly singleSeconds: number | null;
  readonly fourBuilderSeconds: number | null;
  readonly fourBuilderVillagerSeconds: number | null;
  readonly isStartTownCenter: boolean;
  readonly reason: string | null;
  readonly missingUnlockTechs: readonly ShapeUnlockTechItem[];
  readonly canConfirmUnlock: boolean;
}

export interface BuildingResearchSummaryView {
  readonly simSummary: SimResearchSummary;
  readonly extraUnlockQuotes: readonly { readonly id: number; readonly zh: string; readonly quote: SimTechResearchQuote }[];
}

export function defaultHasTownCenterForAge(buildingId: number, age: number): boolean {
  return !(buildingId === TOWN_CENTER_ID && age === 1);
}

export function parseTechIdList(raw: string | null): number[] {
  if (!raw) return [];
  const seen = new Set<number>();
  const out: number[] = [];
  for (const token of raw.split(',')) {
    const trimmed = token.trim();
    if (!/^[1-9]\d*$/.test(trimmed)) continue;
    const id = Number(trimmed);
    if (!Number.isSafeInteger(id) || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

function parseRawAge(raw: string | null): number | null {
  if (!raw || !/^[1-4]$/.test(raw)) return null;
  return Number(raw);
}

export function resolveBuildingCondition(input: {
  readonly core: Core;
  readonly trees: Trees | null;
  readonly building: Building;
  readonly search: string;
  readonly surface: BuildingSurface;
}): BuildingConditionResolved {
  const { core, trees, building, search, surface } = input;
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  const uniqueCivs = [...new Set(building.civs)];
  const requestedCivRaw = params.get('civ');

  let civ: string | null = null;
  let invalidCivKind: 'unknown' | 'unowned' | null = null;
  if (requestedCivRaw) {
    if (uniqueCivs.includes(requestedCivRaw)) {
      civ = requestedCivRaw;
    } else if (civByEn(requestedCivRaw)) {
      invalidCivKind = 'unowned';
    } else {
      invalidCivKind = 'unknown';
    }
  }

  const rawAge = parseRawAge(params.get('age'));
  const rawProfile = params.get('profile');
  const rawTechIds = parseTechIdList(params.get('techs'));

  if (!civ) {
    return {
      civ: null,
      requestedCivRaw,
      invalidCivKind,
      age: building.age,
      minAge: building.age,
      ageAdjustedTo: null,
      profile: 'base',
      selectedTechIds: [],
      shapeUnlockSelectedIds: [],
      removedTechs: [],
      fullTechIds: [],
      simTechs: [],
      costTechs: [],
      simAvail: [],
      currentStats: null,
      effectiveCost: null,
    };
  }

  if (!trees) {
    const fallbackAge = rawAge ?? (surface === 'sim' ? 4 : surface === 'garrison' ? Math.max(3, building.age) : building.age);
    const pendingProfile: BuildingProfileMode = rawProfile === 'full' ? 'full' : rawProfile === 'custom' || rawTechIds.length > 0 ? 'custom' : 'base';
    return {
      civ,
      requestedCivRaw,
      invalidCivKind: null,
      age: pendingProfile === 'full' ? 4 : Math.max(1, Math.min(4, fallbackAge)),
      minAge: building.age,
      ageAdjustedTo: null,
      profile: pendingProfile,
      selectedTechIds: [],
      shapeUnlockSelectedIds: [],
      removedTechs: [],
      fullTechIds: [],
      simTechs: [],
      costTechs: [],
      simAvail: [],
      currentStats: null,
      effectiveCost: null,
    };
  }

  const minAge = buildingAge(building, civ, trees);
  const simCtx = makeSimContext(core.techs, trees);
  const simTechs = buildingSimTechs(simCtx, building, civ);
  const costTechs = applicableSimCostTechs(simCtx, building, civ);
  const simAvail = mergeSimCostTechs(simTechs, costTechs);
  const simAvailIds = new Set(simAvail.map((x) => x.t.id));

  const fullTechIds = [
    ...new Set([...simTechs.filter((x) => x.ef && militaryTechAge(civ, x.t.id, x.t.age) <= 4).map((x) => x.t.id), ...presetCostTechIds(costTechs, 4)]),
  ].sort((a, b) => a - b);

  let profile: BuildingProfileMode;
  if (rawProfile === 'full') profile = 'full';
  else if (rawProfile === 'custom') profile = 'custom';
  else if (rawTechIds.length > 0) profile = 'custom';
  else profile = 'base';

  const defaultAge =
    profile === 'full' ? 4 : rawAge !== null ? rawAge : surface === 'sim' ? 4 : surface === 'garrison' ? Math.max(3, minAge, building.age) : building.age;

  let age = Math.max(1, Math.min(4, defaultAge));
  let ageAdjustedTo: number | null = null;
  if (age < minAge) {
    age = minAge;
    ageAdjustedTo = minAge;
  }

  const removedTechs: RemovedBuildingTech[] = [];
  let selectedTechIds: number[];

  if (profile === 'full') {
    age = Math.max(minAge, 4);
    selectedTechIds = fullTechIds;
  } else if (profile === 'base') {
    selectedTechIds = [];
  } else {
    const st = civStatus(trees, civ);
    const shapeChainIds = new Set(constructionShapeUnlockChain({ core }, building.id));
    const numericAtAge = new Set(simTechs.filter((x) => x.ef && militaryTechAge(civ, x.t.id, x.t.age) <= age).map((x) => x.t.id));
    const numericAnyAge = new Set(simTechs.filter((x) => x.ef).map((x) => x.t.id));
    const costAtAge = new Set(costTechs.filter((item) => item.tech.age <= age).map((item) => item.tech.id));
    const costAnyAge = new Set(costTechs.map((item) => item.tech.id));

    const kept = new Set<number>();
    for (const tid of rawTechIds) {
      const tech = core.techById[tid];
      if (!tech) {
        removedTechs.push({ id: tid, zh: `科技 ${tid}`, reason: '未知科技编号' });
        continue;
      }
      const inNumeric = numericAtAge.has(tid);
      const inCost = costAtAge.has(tid);
      const inShape = shapeChainIds.has(tid) && isCivTechEnabled(tech, civ, st) && productionTechAge(tech, civ) <= age;
      if (inNumeric || inCost || inShape) {
        kept.add(tid);
        continue;
      }
      if (numericAnyAge.has(tid) || costAnyAge.has(tid) || (shapeChainIds.has(tid) && isCivTechEnabled(tech, civ, st))) {
        removedTechs.push({ id: tid, zh: tech.zh, reason: `在${AGE_ZH[age] ?? `第 ${age} 时代`}不可用` });
      } else {
        removedTechs.push({ id: tid, zh: tech.zh, reason: `${civByEn(civ)?.zh ?? civ}不可研究或不适用` });
      }
    }

    const freeTechs = freeConstructionTechs(
      { core, trees },
      {
        ...DEFAULT_CONSTRUCTION,
        buildingId: building.id,
        civ,
        age,
        hasTownCenter: defaultHasTownCenterForAge(building.id, age),
        techs: [...kept],
      },
    );

    const allLegalPool = new Set<number>([
      ...numericAtAge,
      ...costAtAge,
      ...[...shapeChainIds].filter((sid) => {
        const t = core.techById[sid];
        return !!t && isCivTechEnabled(t, civ, st) && productionTechAge(t, civ) <= age;
      }),
    ]);

    // 迭代前置闭包清洗：涵盖位于 buildingSimTechs 之外的形态解锁升级科技（如取消化学联动移除炮塔）
    let changed = true;
    while (changed) {
      changed = false;
      for (const tid of [...kept]) {
        const tech = core.techById[tid];
        if (!tech) continue;
        const chain = prereqChain(tech, core.techById);
        const missingPrereq = chain.find((pre) => {
          if (kept.has(pre.id) || freeTechs.has(pre.id)) return false;
          if (shapeChainIds.has(tid) && shapeChainIds.has(pre.id)) return true;
          return allLegalPool.has(pre.id);
        });
        if (missingPrereq) {
          kept.delete(tid);
          removedTechs.push({ id: tid, zh: tech.zh, reason: `缺少前置科技「${missingPrereq.zh}」` });
          changed = true;
        }
      }
    }

    selectedTechIds = [...kept].sort((a, b) => a - b);
  }

  const selSet = new Set(selectedTechIds);
  const shapeUnlockSelectedIds = selectedTechIds.filter((id) => !simAvailIds.has(id));
  const currentStats = simulateBuilding(simCtx, building, civ, age, selSet, new Set());
  const effectiveCost = buildSimEffectiveCost(building, 'building', civ, age, selSet, costTechs);

  return {
    civ,
    requestedCivRaw,
    invalidCivKind: null,
    age,
    minAge,
    ageAdjustedTo,
    profile,
    selectedTechIds,
    shapeUnlockSelectedIds,
    removedTechs,
    fullTechIds,
    simTechs,
    costTechs,
    simAvail,
    currentStats,
    effectiveCost,
  };
}

export function resolveBuildingConstructionPlan(input: {
  readonly core: Core;
  readonly trees: Trees | null;
  readonly treesPending: boolean;
  readonly treesError: boolean;
  readonly building: Building;
  readonly civ: string | null;
  readonly age: number;
  readonly selectedTechIds: readonly number[];
}): BuildingConstructionPlan {
  const { core, trees, treesPending, treesError, building, civ, age, selectedTechIds } = input;
  const bd = CONSTRUCTION_DATA.buildings[building.id];
  if (bd && !bd.supported) {
    return {
      status: 'unsupported-building',
      href: null,
      singleSeconds: null,
      fourBuilderSeconds: null,
      fourBuilderVillagerSeconds: null,
      isStartTownCenter: false,
      reason: building.id === 199 ? '养鱼场由渔船建造，不支持村民施工。' : bd.reason,
      missingUnlockTechs: [],
      canConfirmUnlock: false,
    };
  }
  if (!civ) {
    return {
      status: 'needs-civ',
      href: null,
      singleSeconds: null,
      fourBuilderSeconds: null,
      fourBuilderVillagerSeconds: null,
      isStartTownCenter: false,
      reason: null,
      missingUnlockTechs: [],
      canConfirmUnlock: false,
    };
  }
  if (treesError) {
    return {
      status: 'trees-error',
      href: null,
      singleSeconds: null,
      fourBuilderSeconds: null,
      fourBuilderVillagerSeconds: null,
      isStartTownCenter: false,
      reason: '文明数据未能读取，暂不能核验施工条件。',
      missingUnlockTechs: [],
      canConfirmUnlock: false,
    };
  }
  if (!trees || treesPending) {
    return {
      status: 'trees-pending',
      href: null,
      singleSeconds: null,
      fourBuilderSeconds: null,
      fourBuilderVillagerSeconds: null,
      isStartTownCenter: false,
      reason: '正在读取文明数据…',
      missingUnlockTechs: [],
      canConfirmUnlock: false,
    };
  }

  const isStartTownCenter = building.id === TOWN_CENTER_ID && age === 1;
  const hasTownCenter = defaultHasTownCenterForAge(building.id, age);

  if (building.id === TOWN_CENTER_ID && age === 2 && civ !== 'Cumans') {
    return {
      status: 'tc-feudal-blocked',
      href: null,
      singleSeconds: null,
      fourBuilderSeconds: null,
      fourBuilderVillagerSeconds: null,
      isStartTownCenter: false,
      reason: '封建时代只有库曼可建额外城镇中心。重建条件待核。',
      missingUnlockTechs: [],
      canConfirmUnlock: false,
    };
  }

  const ctx: ConstructionContext = { core, trees };
  const baseCfg = {
    ...DEFAULT_CONSTRUCTION,
    buildingId: building.id,
    civ,
    age,
    hasTownCenter,
    builders: '4',
    baseline: '1',
    techs: [...selectedTechIds],
  };
  const free = freeConstructionTechs(ctx, baseCfg);
  const selectedSet = new Set([...selectedTechIds, ...free]);
  const st = civStatus(trees, civ);
  const chain = constructionShapeUnlockChain({ core }, building.id);

  if (chain.length > 0) {
    const missingIds = chain.filter((id) => !selectedSet.has(id));
    if (missingIds.length > 0) {
      const targetId = chain[chain.length - 1]!;
      const missingUnlockTechs: ShapeUnlockTechItem[] = missingIds.map((id) => {
        const tech = core.techById[id] ?? null;
        const enabled = !!tech && isCivTechEnabled(tech, civ, st);
        const techAge = tech ? productionTechAge(tech, civ) : null;
        const available = enabled && techAge !== null && techAge <= age;
        return {
          id,
          zh: tech?.zh ?? `科技 ${id}`,
          isPrereq: id !== targetId,
          tech,
          available,
          requiresAge: enabled && techAge !== null && techAge > age ? techAge : null,
          free: free.has(id),
          quote: tech ? quoteSimTechPrice(tech, civ, age) : null,
        };
      });
      const targetName = core.techById[targetId]?.zh ?? `科技 ${targetId}`;
      return {
        status: 'needs-shape-unlock',
        href: null,
        singleSeconds: null,
        fourBuilderSeconds: null,
        fourBuilderVillagerSeconds: null,
        isStartTownCenter,
        reason: `建造此形态须先研究${targetName}。`,
        missingUnlockTechs,
        canConfirmUnlock: missingUnlockTechs.every((item) => item.available || item.free),
      };
    }
  }

  const res = calculateConstruction(ctx, baseCfg);
  if (res.errors.length > 0 || res.single === null || !res.target) {
    return {
      status: 'unsupported-building',
      href: null,
      singleSeconds: null,
      fourBuilderSeconds: null,
      fourBuilderVillagerSeconds: null,
      isStartTownCenter,
      reason: res.errors[0] ?? '当前条件暂不支持施工计算。',
      missingUnlockTechs: [],
      canConfirmUnlock: false,
    };
  }

  const href = constructionLink(ctx, {
    buildingId: building.id,
    civ,
    age,
    techs: selectedTechIds,
    hasTownCenter,
  });

  return {
    status: 'ready',
    href,
    singleSeconds: res.single,
    fourBuilderSeconds: res.target.seconds,
    fourBuilderVillagerSeconds: res.target.villagerSeconds,
    isStartTownCenter,
    reason: null,
    missingUnlockTechs: [],
    canConfirmUnlock: false,
  };
}

export function summarizeBuildingResearch(input: {
  readonly core: Core;
  readonly simAvail: readonly SimTech[];
  readonly selectedTechIds: readonly number[];
  readonly shapeUnlockSelectedIds: readonly number[];
  readonly civ: string;
  readonly age: number;
}): BuildingResearchSummaryView {
  const { core, simAvail, selectedTechIds, shapeUnlockSelectedIds, civ, age } = input;
  const selSet = new Set(selectedTechIds);
  const simSummary = summarizeSimResearch(simAvail, selSet, civ, age);
  const extraUnlockQuotes = shapeUnlockSelectedIds
    .map((id) => {
      const tech = core.techById[id];
      if (!tech) return null;
      return { id, zh: tech.zh, quote: quoteSimTechPrice(tech, civ, age) };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null);
  return { simSummary, extraUnlockQuotes };
}

export function buildBuildingConditionPatch(input: {
  readonly civ: string | null;
  readonly age?: number | null;
  readonly profile?: BuildingProfileMode;
  readonly techs?: readonly number[];
}): Record<string, string | null> {
  if (!input.civ) {
    return { civ: null, age: null, profile: null, techs: null };
  }
  const profile = input.profile ?? 'base';
  if (profile === 'full') {
    return {
      civ: input.civ,
      age: '4',
      profile: 'full',
      techs: null,
    };
  }
  if (profile === 'base') {
    return {
      civ: input.civ,
      age: input.age !== undefined && input.age !== null ? String(input.age) : null,
      profile: null,
      techs: null,
    };
  }
  const sorted = [...new Set(input.techs ?? [])].sort((a, b) => a - b);
  return {
    civ: input.civ,
    age: input.age !== undefined && input.age !== null ? String(input.age) : null,
    profile: 'custom',
    techs: sorted.length ? sorted.join(',') : null,
  };
}
