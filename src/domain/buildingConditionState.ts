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
import { asSearchParams, parseIdListParam } from '../shared/utils/queryCodec';
import { civZhOf } from './shared/formatNumbers';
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

export const defaultHasTownCenterForAge = (buildingId: number, age: number): boolean => !(buildingId === TOWN_CENTER_ID && age === 1);
export const parseTechIdList = (raw: string | null): number[] => parseIdListParam(raw);

const parseRawAge = (raw: string | null): number | null => (raw && /^[1-4]$/.test(raw) ? Number(raw) : null);

const emptyCondition = (
  overrides: Partial<BuildingConditionResolved> & Pick<BuildingConditionResolved, 'requestedCivRaw' | 'age' | 'minAge'>,
): BuildingConditionResolved => ({
  civ: null,
  invalidCivKind: null,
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
  ...overrides,
});

const emptyPlan = (
  status: BuildingConstructionPlan['status'],
  reason: string | null,
  extra: Partial<BuildingConstructionPlan> = {},
): BuildingConstructionPlan => ({
  status,
  href: null,
  singleSeconds: null,
  fourBuilderSeconds: null,
  fourBuilderVillagerSeconds: null,
  isStartTownCenter: false,
  reason,
  missingUnlockTechs: [],
  canConfirmUnlock: false,
  ...extra,
});

export function resolveBuildingCondition(input: {
  readonly core: Core;
  readonly trees: Trees | null;
  readonly building: Building;
  readonly search: string;
  readonly surface: BuildingSurface;
}): BuildingConditionResolved {
  const { core, trees, building, search, surface } = input;
  const params = asSearchParams(search);
  const uniqueCivs = [...new Set(building.civs)];
  const requestedCivRaw = params.get('civ');

  let civ: string | null = null;
  let invalidCivKind: 'unknown' | 'unowned' | null = null;
  if (requestedCivRaw) {
    if (uniqueCivs.includes(requestedCivRaw)) civ = requestedCivRaw;
    else invalidCivKind = civByEn(requestedCivRaw) ? 'unowned' : 'unknown';
  }

  const rawAge = parseRawAge(params.get('age'));
  const rawProfile = params.get('profile');
  const rawTechIds = parseTechIdList(params.get('techs'));

  if (!civ) return emptyCondition({ requestedCivRaw, invalidCivKind, age: building.age, minAge: building.age });

  const profile: BuildingProfileMode = rawProfile === 'full' ? 'full' : rawProfile === 'custom' || rawTechIds.length > 0 ? 'custom' : 'base';

  if (!trees) {
    const fallbackAge = rawAge ?? (surface === 'sim' ? 4 : surface === 'garrison' ? Math.max(3, building.age) : building.age);
    return emptyCondition({
      civ,
      requestedCivRaw,
      profile,
      minAge: building.age,
      age: profile === 'full' ? 4 : Math.max(1, Math.min(4, fallbackAge)),
    });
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
      const shapeEnabled = shapeChainIds.has(tid) && isCivTechEnabled(tech, civ, st);
      if (numericAtAge.has(tid) || costAtAge.has(tid) || (shapeEnabled && productionTechAge(tech, civ) <= age)) {
        kept.add(tid);
      } else if (numericAnyAge.has(tid) || costAnyAge.has(tid) || shapeEnabled) {
        removedTechs.push({ id: tid, zh: tech.zh, reason: `在${AGE_ZH[age] ?? `第 ${age} 时代`}不可用` });
      } else {
        removedTechs.push({ id: tid, zh: tech.zh, reason: `${civZhOf(civ)}不可研究或不适用` });
      }
    }

    const freeTechs = freeConstructionTechs(
      { core, trees },
      { ...DEFAULT_CONSTRUCTION, buildingId: building.id, civ, age, hasTownCenter: defaultHasTownCenterForAge(building.id, age), techs: [...kept] },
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
        const missingPrereq = prereqChain(tech, core.techById).find((pre) => {
          if (kept.has(pre.id) || freeTechs.has(pre.id)) return false;
          return (shapeChainIds.has(tid) && shapeChainIds.has(pre.id)) || allLegalPool.has(pre.id);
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
  return {
    civ,
    requestedCivRaw,
    invalidCivKind: null,
    age,
    minAge,
    ageAdjustedTo,
    profile,
    selectedTechIds,
    shapeUnlockSelectedIds: selectedTechIds.filter((id) => !simAvailIds.has(id)),
    removedTechs,
    fullTechIds,
    simTechs,
    costTechs,
    simAvail,
    currentStats: simulateBuilding(simCtx, building, civ, age, selSet, new Set()),
    effectiveCost: buildSimEffectiveCost(building, 'building', civ, age, selSet, costTechs),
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
  if (bd && !bd.supported) return emptyPlan('unsupported-building', building.id === 199 ? '养鱼场由渔船建造，不支持村民施工。' : bd.reason);
  if (!civ) return emptyPlan('needs-civ', null);
  if (treesError) return emptyPlan('trees-error', '文明数据未能读取，暂不能核验施工条件。');
  if (!trees || treesPending) return emptyPlan('trees-pending', '正在读取文明数据…');

  const isStartTownCenter = building.id === TOWN_CENTER_ID && age === 1;
  const hasTownCenter = defaultHasTownCenterForAge(building.id, age);
  if (building.id === TOWN_CENTER_ID && age === 2 && civ !== 'Cumans') {
    return emptyPlan('tc-feudal-blocked', '封建时代只有库曼可建额外城镇中心。重建条件待核。');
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
        return {
          id,
          zh: tech?.zh ?? `科技 ${id}`,
          isPrereq: id !== targetId,
          tech,
          available: enabled && techAge !== null && techAge <= age,
          requiresAge: enabled && techAge !== null && techAge > age ? techAge : null,
          free: free.has(id),
          quote: tech ? quoteSimTechPrice(tech, civ, age) : null,
        };
      });
      const targetName = core.techById[targetId]?.zh ?? `科技 ${targetId}`;
      return emptyPlan('needs-shape-unlock', `建造此形态须先研究${targetName}。`, {
        isStartTownCenter,
        missingUnlockTechs,
        canConfirmUnlock: missingUnlockTechs.every((item) => item.available || item.free),
      });
    }
  }

  const res = calculateConstruction(ctx, baseCfg);
  if (res.errors.length > 0 || res.single === null || !res.target) {
    return emptyPlan('unsupported-building', res.errors[0] ?? '当前条件暂不支持施工计算。', { isStartTownCenter });
  }
  return emptyPlan('ready', null, {
    href: constructionLink(ctx, { buildingId: building.id, civ, age, techs: selectedTechIds, hasTownCenter }),
    singleSeconds: res.single,
    fourBuilderSeconds: res.target.seconds,
    fourBuilderVillagerSeconds: res.target.villagerSeconds,
    isStartTownCenter,
  });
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
  const extraUnlockQuotes = shapeUnlockSelectedIds.flatMap((id) => {
    const tech = core.techById[id];
    return tech ? [{ id, zh: tech.zh, quote: quoteSimTechPrice(tech, civ, age) }] : [];
  });
  return { simSummary: summarizeSimResearch(simAvail, new Set(selectedTechIds), civ, age), extraUnlockQuotes };
}

export function buildBuildingConditionPatch(input: {
  readonly civ: string | null;
  readonly age?: number | null;
  readonly profile?: BuildingProfileMode;
  readonly techs?: readonly number[];
}): Record<string, string | null> {
  if (!input.civ) return { civ: null, age: null, profile: null, techs: null };
  const profile = input.profile ?? 'base';
  if (profile === 'full') return { civ: input.civ, age: '4', profile: 'full', techs: null };
  const ageStr = input.age !== undefined && input.age !== null ? String(input.age) : null;
  if (profile === 'base') return { civ: input.civ, age: ageStr, profile: null, techs: null };
  const sorted = [...new Set(input.techs ?? [])].sort((a, b) => a - b);
  return { civ: input.civ, age: ageStr, profile: 'custom', techs: sorted.length ? sorted.join(',') : null };
}
