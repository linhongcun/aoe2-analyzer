/** issue 1393：建筑详情「各文明满科技对照」纯领域计算引擎（CORE-free / garrisonGeneral-free）。 */
import { civByEn, type Core } from '../data';
import { buildingAge, militaryTechAge } from './availabilityAge';
import {
  BUILDING_RANK_COL_META_BY_KEY,
  BUILDING_RANK_METRIC_COLS,
  buildingRankAgeBounds,
  buildingRankCategory,
  buildingRankVisibleCols,
  buildBuildingRankConstructionHref,
  buildBuildingRankGarrisonHref,
  buildBuildingRankSimHref,
  filterBuildingCivRankRows,
  formatBuildingRankMetric,
  GARRISON_HOST_SET,
  isBuildingRankBestCell,
  quantizeBuildingRankMetric,
  sortBuildingCivRankRows,
  supportsBuildingCivRank,
  type BuildingOpenSlot,
  type BuildingRankCategory,
  type BuildingRankColMeta,
  type BuildingRankMetricCol,
  type BuildingRankSortCol,
  type SortDir,
} from './buildingCivRankMeta';
import { buildingSimTechs, simulateBuilding } from './buildingSim';
import { computeCivRankSummary, extractCommonRankTags, finiteOr, fmtTrim, RANK_EPS, type CivRankChampionItem } from './civRankShared';
import { civStatus } from './civStatus';
import { evaluateFarmFood, type FarmFoodEvaluation, type FarmFoodStatus } from './foodAmountFacts';
import { TOWN_CENTER_ID } from './buildTimeFacts';
import { calculateConstruction, constructionTechs, DEFAULT_CONSTRUCTION } from './construction';
import { clampBonusDamageResistance } from './damageCore';
import { DAT } from './datEffects';
import { getProjectileGuidanceScope, projectileGuidanceLabel } from './duelUnmodeledEco';
import { costSum } from './duel';
import { BUILDING_EFFECTS, GENERIC_FX, genericBuildingTriggerReqs } from './effects';
import { collectRankSources, rankSourceTitle, type AutoGroup, type RankExplanation } from './rankSource';
import { applicableSimCostTechs, buildSimEffectiveCost, presetCostTechIds } from './simEffectiveCost';
import { makeSimContext, type SimContext } from './simulator';
import type { Building, Cost, StatSet, Tech, Trees } from './types';

export {
  BUILDING_RANK_COL_META_BY_KEY,
  BUILDING_RANK_METRIC_COLS,
  buildingRankAgeBounds,
  buildingRankCategory,
  buildingRankVisibleCols,
  buildBuildingRankConstructionHref,
  buildBuildingRankGarrisonHref,
  buildBuildingRankSimHref,
  filterBuildingCivRankRows,
  formatBuildingRankMetric,
  isBuildingRankBestCell,
  quantizeBuildingRankMetric,
  sortBuildingCivRankRows,
  supportsBuildingCivRank,
  type BuildingOpenSlot,
  type BuildingRankCategory,
  type BuildingRankColMeta,
  type BuildingRankMetricCol,
  type BuildingRankSortCol,
  type SortDir,
};

export interface BuildingGarrisonArrowEntry {
  baseProjectiles: number;
  maxProjectiles: number;
  garrisonTechIds: number[];
}
export interface BuildingGarrisonArrowsState {
  status: 'idle' | 'loading' | 'ready' | 'error';
  byCiv?: Readonly<Record<string, BuildingGarrisonArrowEntry>>;
}
export interface BuildingCivRankMissingTech {
  id: number;
  zh: string;
  age: number;
}
export type BuildingCivRankChampion = CivRankChampionItem<BuildingRankMetricCol>;
export interface BuildingCivRankContext {
  core: Core;
  trees: Trees;
}

export interface BuildingCivRankRawMetrics {
  readonly hp: number | null;
  readonly ma: number | null;
  readonly pa: number | null;
  readonly atk: number | null;
  readonly rng: number | null;
  readonly gar: number | null;
  readonly los: number | null;
}

export interface BuildingCivRankRow {
  civ: string;
  civZh: string;
  earlyUnlock: boolean;
  food: number | null;
  foodStatus: FarmFoodStatus | null;
  foodReason: string | null;
  foodFact: FarmFoodEvaluation | null;
  hp: number;
  autoSources?: AutoGroup<'hp'>[];
  atk: number | null;
  rof: number | null;
  rng: number | null;
  ma: number;
  pa: number;
  barm: number;
  gar: number | null;
  los: number | null;
  baseProj: number | null;
  maxProj: number | null;
  totalCost: number;
  costBreakdown: Cost;
  rawMetrics: BuildingCivRankRawMetrics;
  stone: number | null;
  gold: number | null;
  bt: number | null;
  btReason: string | null;
  estimatedCost: boolean;
  readonly bdr: number;
  readonly regenPerMin: number;
  missingTechs: BuildingCivRankMissingTech[];
  tags: string[];
  simTechIds: number[];
  garrisonTechIds: number[];
  constructionTechIds: number[];
}

export interface BuildingCivRankResult {
  buildingId: number;
  buildingZh: string;
  category: BuildingRankCategory;
  isGarrisonHost: boolean;
  age: number;
  minAge: number;
  standardAge: number;
  availableAges: number[];
  totalCivCount: number;
  defaultSortCol: BuildingRankMetricCol;
  visibleCols: readonly BuildingRankMetricCol[];
  sortableCols: readonly BuildingRankMetricCol[];
  openSlots: readonly BuildingOpenSlot[];
  desktopMinWidthPx: number;
  garrisonStatus: BuildingGarrisonArrowsState['status'];
  rows: BuildingCivRankRow[];
  bestValues: Partial<Record<BuildingRankMetricCol, number>>;
  champions: BuildingCivRankChampion[];
  commonTags: string[];
  hasEstimatedCost: boolean;
  hasValidConstruction: boolean;
  moveSpeedTechNames: string[];
}

const MIN_CIV_COL_PX = 200;
const OPEN_SLOT_PX = 44;

function displayedStatsDiffer(a: StatSet, b: StatSet, cat: BuildingRankCategory, includeBt: boolean): boolean {
  const diff = (x: number, y: number) => Math.abs(x - y) > RANK_EPS;
  if (diff(a.hp, b.hp) || diff(a.ma, b.ma) || diff(a.pa, b.pa) || diff(a.barm, b.barm)) return true;
  if ((cat !== 'D' && diff(a.gar, b.gar)) || (includeBt && diff(a.bt, b.bt))) return true;
  if (cat === 'A' || cat === 'B') {
    if (diff(a.atk, b.atk) || diff(a.rng, b.rng) || diff(a.minr, b.minr) || (cat === 'B' && diff(a.rof, b.rof))) return true;
    for (const key of new Set([...Object.keys(a.bonus), ...Object.keys(b.bonus)])) if (diff(a.bonus[key] ?? 0, b.bonus[key] ?? 0)) return true;
  }
  return false;
}

const genericBuildingCandidatesCache = new WeakMap<readonly Tech[], WeakMap<Building, Tech[]>>();
function findGenericBuildingCandidates(simCtx: SimContext, b: Building): Tech[] {
  let byBuilding: WeakMap<Building, Tech[]> | undefined;
  if (Object.isFrozen(simCtx.techs)) {
    byBuilding = genericBuildingCandidatesCache.get(simCtx.techs) ?? new WeakMap();
    genericBuildingCandidatesCache.set(simCtx.techs, byBuilding);
    const cached = byBuilding.get(b);
    if (cached) return cached;
  }
  const out: Tech[] = [],
    seen = new Set<number>();
  const add = (t: Tech | undefined) => {
    if (t && t.type !== 'UniqueTech' && !seen.has(t.id)) {
      seen.add(t.id);
      out.push(t);
    }
  };
  for (const [en, rules] of Object.entries(BUILDING_EFFECTS)) if (rules.some(([pred]) => pred(b))) add(simCtx.techByEn[en]);
  for (const g of GENERIC_FX) {
    if (!g.b || !g.pred(b)) continue;
    const rem = genericBuildingTriggerReqs(g, b);
    if (rem.length === 1) add(simCtx.techByEn[rem[0]!]);
  }
  byBuilding?.set(b, out);
  return out;
}

const findMoveSpeedTechNames = (simCtx: SimContext, b: Building): string[] =>
  Object.entries(BUILDING_EFFECTS).flatMap(([en, rules]) => {
    const t = simCtx.techByEn[en];
    return t && rules.some(([pred, fx]) => pred(b) && fx.some((e) => e.s === 'spd')) ? [t.zh] : [];
  });

type BuildingTechTag = { text: string; arrow?: true };
const uniqueTechsByCivCache = new WeakMap<readonly Tech[], Map<string, Tech[]>>();

function uniqueTechsForCiv(techs: readonly Tech[], civ: string): readonly Tech[] {
  if (!Object.isFrozen(techs)) return techs.filter((t) => t.type === 'UniqueTech' && t.civs.includes(civ));
  let byCiv = uniqueTechsByCivCache.get(techs);
  if (!byCiv) {
    byCiv = new Map();
    for (const t of techs) {
      if (t.type !== 'UniqueTech') continue;
      for (const c of t.civs) {
        const list = byCiv.get(c) ?? [];
        list.push(t);
        byCiv.set(c, list);
      }
    }
    uniqueTechsByCivCache.set(techs, byCiv);
  }
  return byCiv.get(civ) ?? [];
}

function deriveUniqueTechTags(
  ctx: BuildingCivRankContext,
  simCtx: SimContext,
  b: Building,
  civ: string,
  age: number,
  category: BuildingRankCategory,
  hasValidConstruction: boolean,
  st: Record<string, number>,
  sel: ReadonlySet<number>,
  costPresetIds: ReadonlySet<number>,
  fullStats: StatSet,
): BuildingTechTag[] {
  const tags: BuildingTechTag[] = [];
  const add = (text: string) => tags.push({ text });
  for (const t of uniqueTechsForCiv(ctx.core.techs, civ)) {
    if (!st['t' + t.id] || militaryTechAge(civ, t.id, t.age) > age) continue;
    const dt = DAT.techs[t.en];
    const matchingRules = (dt?.rules ?? []).filter((r) => r.b && r.t.includes(b.id));
    const genericRules = GENERIC_FX.filter(
      (g) => g.b && g.age <= age && (!g.civs || g.civs.includes(civ)) && g.pred(b) && genericBuildingTriggerReqs(g, b).join(',') === t.en,
    );
    const ecoHits = (dt?.eco ?? []).filter((e) => e.t?.includes(b.id));
    const hasPoison = DAT.projectilePoison?.[t.en]?.buildings.includes(b.id) ?? false;
    const guidanceScope = getProjectileGuidanceScope(t.en);
    const guidanceLabel = guidanceScope?.buildings.includes(b.id) ? projectileGuidanceLabel(guidanceScope) : null;
    if (!matchingRules.length && !genericRules.length && !ecoHits.length && !hasPoison && !guidanceLabel) continue;

    if ((matchingRules.length || genericRules.length) && sel.has(t.id)) {
      const without = new Set(sel);
      without.delete(t.id);
      if (displayedStatsDiffer(fullStats, simulateBuilding(simCtx, b, civ, age, without), category, hasValidConstruction)) add(`${t.zh}（已计入）`);
      else if (matchingRules.some((r) => r.fx.some((f) => f.s === 'rof')) || genericRules.some((g) => g.fx.some((f) => f.s === 'rof')))
        add(`未计入：攻速加快 · ${t.zh}`);
    }
    const extraProj = ecoHits.find((e) => e.a === 102 && e.op === 'add' && e.v > 0);
    if (extraProj) tags.push({ text: `额外箭矢 +${fmtTrim(extraProj.v, 2)} · ${t.zh}`, arrow: true });
    if (ecoHits.some((e) => e.a === 104 && e.v > 0) && ecoHits.some((e) => e.a === 106 && e.v < 0) && costPresetIds.has(t.id))
      add(`${t.zh} · 石料改木材（已计入造价）`);
    const regen = ecoHits.find((e) => e.a === 109 && e.v > 0);
    if (regen) add(`未计入：每分钟回复 ${fmtTrim(regen.v, 2)} 生命 · ${t.zh}`);
    const blast = ecoHits.find((e) => e.a === 22 && e.v > 0);
    if (blast) add(`未计入：爆炸半径 +${fmtTrim(blast.v, 2)} · ${t.zh}`);
    if (ecoHits.some((e) => e.a === 24)) add(`未计入：受额外伤害减少 · ${t.zh}`);
    const workRate = ecoHits.find((e) => e.a === 13 && e.op === 'mul' && e.v > 0);
    if (workRate) add(`未计入：训练速度 ×${fmtTrim(workRate.v, 2)} · ${t.zh}`);
    if (hasPoison) add(`未计入：命中后持续伤害 · ${t.zh}`);
    if (guidanceLabel) add(`未计入：${guidanceLabel} · ${t.zh}`);
  }
  return tags;
}

export type BuildingRankBase = Omit<BuildingCivRankResult, 'rows' | 'garrisonStatus' | 'sortableCols' | 'commonTags' | 'bestValues' | 'champions'> & {
  entries: { row: BuildingCivRankRow; rawTags: BuildingTechTag[] }[];
};

export const buildBuildingCivRank = (
  ctx: BuildingCivRankContext,
  b: Building,
  requestedAge = 4,
  garrisonArrows: BuildingGarrisonArrowsState = { status: 'idle' },
  explain?: RankExplanation,
): BuildingCivRankResult => projectBuildingCivRank(buildBuildingCivRankBase(ctx, b, requestedAge, explain), garrisonArrows);

const simContextCache = new WeakMap<readonly Tech[], WeakMap<BuildingCivRankContext['trees'], SimContext>>();
function cachedSimContext(ctx: BuildingCivRankContext): SimContext {
  if (!Object.isFrozen(ctx.core.techs)) return makeSimContext(ctx.core.techs, ctx.trees);
  let byTrees = simContextCache.get(ctx.core.techs);
  if (!byTrees) {
    byTrees = new WeakMap();
    simContextCache.set(ctx.core.techs, byTrees);
  }
  let simCtx = byTrees.get(ctx.trees);
  if (!simCtx) {
    simCtx = makeSimContext(ctx.core.techs, ctx.trees);
    byTrees.set(ctx.trees, simCtx);
  }
  return simCtx;
}

export function buildBuildingCivRankBase(ctx: BuildingCivRankContext, b: Building, requestedAge: number, explain?: RankExplanation): BuildingRankBase {
  explain?.onEvent?.('build');
  const simCtx = cachedSimContext(ctx);
  const { minAge, standardAge, availableAges } = buildingRankAgeBounds(b, ctx.trees);
  const age = Math.max(minAge, Math.min(4, Math.floor(Number.isFinite(requestedAge) ? requestedAge : 4)));
  const category = buildingRankCategory(b),
    isGarrisonHost = GARRISON_HOST_SET.has(b.id),
    visibleCols = buildingRankVisibleCols(b);
  const genericCandidates = findGenericBuildingCandidates(simCtx, b),
    unionGenericTechs = new Map<number, Tech>();

  const uniqueCivs = [...new Set(b.civs)];
  const finiteOrNull = (value: number): number | null => (Number.isFinite(value) ? value : null);
  const pending: {
    civ: string;
    civZh: string;
    st: Record<string, number>;
    sel: Set<number>;
    costPresetIds: Set<number>;
    fullStats: StatSet;
    row: BuildingCivRankRow;
    rawTags: BuildingTechTag[];
  }[] = [];
  let hasValidConstruction = false;

  for (const civ of uniqueCivs.filter((c) => buildingAge(b, c, ctx.trees) <= age)) {
    const info = civByEn(civ),
      civZh = info?.zh ?? civ,
      st = civStatus(ctx.trees, civ);
    const avail = buildingSimTechs(simCtx, b, civ),
      costTechs = applicableSimCostTechs(simCtx, b, civ),
      costPresetIds = presetCostTechIds(costTechs, age);
    const sel = new Set<number>([...avail.filter((x) => x.ef && militaryTechAge(civ, x.t.id, x.t.age) <= age).map((x) => x.t.id), ...costPresetIds]);
    const sources = explain && collectRankSources((f) => f.s === 'hp'),
      team = new Set<number>();
    explain?.onEvent?.('full', civ);
    const S = simulateBuilding(simCtx, b, civ, age, sel, team, sources && { onApplied: sources.onApplied });
    const autoSources = sources?.candidates().flatMap(({ origin, fx }): AutoGroup<'hp'>[] => {
      explain?.onEvent?.('omit', civ, origin.key);
      const { hp: before } = simulateBuilding(simCtx, b, civ, age, sel, team, { omit: origin.key });
      if (!Number.isFinite(before) || !Number.isFinite(S.hp) || quantizeBuildingRankMetric('hp', before) === quantizeBuildingRankMetric('hp', S.hp)) return [];
      return [
        {
          key: origin.key,
          kind: origin.kind,
          age,
          title: rankSourceTitle(origin.kind === 'own-team' && info?.tb ? info.tb : origin.note, age, fx),
          diffs: [{ col: 'hp', before, after: S.hp }],
          notes: [],
        },
      ];
    });
    const eff = buildSimEffectiveCost(b, 'building', civ, age, sel, costTechs);
    const estimatedCost = costTechs.some((c) => c.partial || !c.supported) || eff.undecodedTechNames.length > 0 || eff.unsupportedDiscountLabels.length > 0;

    const baseCfg = {
      ...DEFAULT_CONSTRUCTION,
      buildingId: b.id,
      civ,
      age,
      hasTownCenter: !(b.id === TOWN_CENTER_ID && age === 1),
      builders: '1',
      techs: [] as number[],
    };
    const constructionTechIds = constructionTechs(ctx, baseCfg)
      .map((t) => t.id)
      .sort((a, c) => a - c);
    const constructionRes = calculateConstruction(ctx, { ...baseCfg, techs: constructionTechIds });
    const bt = constructionRes.single !== null && Number.isFinite(constructionRes.single) ? constructionRes.single : null;
    if (bt !== null) hasValidConstruction = true;
    const foodFact = b.id === 50 ? evaluateFarmFood(ctx, civ, age) : null;
    const los = finiteOrNull(S.los);
    const rawMetrics: BuildingCivRankRawMetrics = {
      hp: finiteOrNull(S.hp),
      ma: finiteOrNull(S.ma),
      pa: finiteOrNull(S.pa),
      atk: finiteOrNull(S.atk),
      rng: finiteOrNull(S.rng),
      gar: finiteOrNull(S.gar),
      los,
    };

    for (const item of costTechs) {
      if (
        item.tech.type !== 'UniqueTech' &&
        item.supported &&
        !item.partial &&
        st['t' + item.tech.id] &&
        militaryTechAge(civ, item.tech.id, item.tech.age) <= age
      ) {
        unionGenericTechs.set(item.tech.id, item.tech);
      }
    }
    pending.push({
      civ,
      civZh,
      st,
      sel,
      costPresetIds,
      fullStats: S,
      rawTags: [],
      row: {
        civ,
        civZh,
        earlyUnlock: buildingAge(b, civ, ctx.trees) < standardAge,
        food: foodFact?.value ?? null,
        foodStatus: foodFact?.status ?? null,
        foodReason: foodFact?.pendingReason ?? null,
        foodFact,
        hp: finiteOr(S.hp),
        ...(autoSources?.length ? { autoSources } : {}),
        atk: category === 'A' || category === 'B' ? finiteOr(S.atk) : null,
        rof: category === 'B' && Number.isFinite(S.rof) && S.rof > 0 ? S.rof : null,
        rng: category === 'A' || category === 'B' ? finiteOr(S.rng) : null,
        ma: finiteOr(S.ma),
        pa: finiteOr(S.pa),
        barm: finiteOr(S.barm),
        gar: category !== 'D' ? finiteOr(S.gar) : null,
        los,
        baseProj: null,
        maxProj: null,
        totalCost: finiteOr(costSum(eff.cost)),
        costBreakdown: { ...eff.cost },
        rawMetrics,
        stone: (b.cost.Stone ?? 0) > 0 ? finiteOr(eff.cost.Stone ?? 0) : null,
        gold: (b.cost.Gold ?? 0) > 0 ? finiteOr(eff.cost.Gold ?? 0) : null,
        bt,
        btReason: bt === null ? (constructionRes.errors[0] ?? '当前条件暂不支持施工计算。') : null,
        estimatedCost,
        bdr: clampBonusDamageResistance(S.bdr),
        regenPerMin: Number.isFinite(S.regenPerMin) && S.regenPerMin > 0 ? S.regenPerMin : 0,
        missingTechs: [],
        tags: [],
        simTechIds: [...sel].sort((a, c) => a - c),
        garrisonTechIds: [],
        constructionTechIds,
      },
    });
  }

  for (const t of genericCandidates) {
    if (unionGenericTechs.has(t.id)) continue;
    for (const entry of pending) {
      if (!entry.st['t' + t.id] || militaryTechAge(entry.civ, t.id, t.age) > age || !entry.sel.has(t.id)) continue;
      const without = new Set(entry.sel);
      without.delete(t.id);
      if (displayedStatsDiffer(entry.fullStats, simulateBuilding(simCtx, b, entry.civ, age, without), category, hasValidConstruction)) {
        unionGenericTechs.set(t.id, t);
        break;
      }
    }
  }
  const unionList = [...unionGenericTechs.values()].sort((a, c) => a.age - c.age || a.id - c.id);

  for (const entry of pending) {
    entry.row.missingTechs = unionList
      .filter((t) => !(entry.st['t' + t.id] && militaryTechAge(entry.civ, t.id, t.age) <= age))
      .map((t) => ({ id: t.id, zh: t.zh, age: t.age }));
    entry.rawTags = deriveUniqueTechTags(
      ctx,
      simCtx,
      b,
      entry.civ,
      age,
      category,
      hasValidConstruction,
      entry.st,
      entry.sel,
      entry.costPresetIds,
      entry.fullStats,
    );
  }

  const openSlots: BuildingOpenSlot[] = ['sim', ...(isGarrisonHost ? ['garrison' as const] : []), ...(hasValidConstruction ? ['construction' as const] : [])];
  const fixedColsWidth = visibleCols.reduce((sum, col) => sum + BUILDING_RANK_COL_META_BY_KEY[col].widthPx, 0) + openSlots.length * OPEN_SLOT_PX;
  return {
    buildingId: b.id,
    buildingZh: b.zh,
    category,
    isGarrisonHost,
    age,
    minAge,
    standardAge,
    availableAges,
    totalCivCount: uniqueCivs.length,
    defaultSortCol: 'hp',
    visibleCols,
    openSlots,
    desktopMinWidthPx: fixedColsWidth + MIN_CIV_COL_PX,
    entries: pending.map(({ row, rawTags }) => ({ row, rawTags })),
    hasEstimatedCost: pending.some(({ row }) => row.estimatedCost),
    hasValidConstruction,
    moveSpeedTechNames: findMoveSpeedTechNames(simCtx, b),
  };
}

export function projectBuildingCivRank(base: BuildingRankBase, arrows: BuildingGarrisonArrowsState): BuildingCivRankResult {
  const { entries, ...meta } = base;
  const garrisonStatus = meta.category === 'A' ? arrows.status : 'idle';
  const garrisonReady = garrisonStatus === 'ready';
  const projected = entries.map(({ row, rawTags }) => {
    const arrow = garrisonReady ? arrows.byCiv?.[row.civ] : undefined;
    return {
      ...row,
      tags: [...new Set(rawTags.map((tag) => (tag.arrow && garrisonReady ? `${tag.text}（已计入箭数）` : tag.text)))],
      ...(arrow ? { baseProj: arrow.baseProjectiles, maxProj: arrow.maxProjectiles, garrisonTechIds: [...arrow.garrisonTechIds] } : {}),
    };
  });
  const commonTags = extractCommonRankTags(
    projected,
    (r) => r.tags,
    (r, next) => {
      r.tags = next;
    },
  );
  const rows = sortBuildingCivRankRows(projected, meta.defaultSortCol, BUILDING_RANK_COL_META_BY_KEY[meta.defaultSortCol].bestDir);
  const sortableCols = meta.visibleCols.filter((col) => ((col !== 'baseProj' && col !== 'maxProj') || garrisonReady) && rows.some((r) => r[col] !== null));
  const { bestValues, champions } = computeCivRankSummary(
    rows,
    sortableCols,
    BUILDING_RANK_COL_META_BY_KEY,
    quantizeBuildingRankMetric,
    formatBuildingRankMetric,
  );
  return { ...meta, sortableCols, garrisonStatus, rows, bestValues, champions, commonTags };
}
