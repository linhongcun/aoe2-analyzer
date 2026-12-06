/**
 * issue 1393：建筑详情「各文明满科技对照」纯领域计算引擎（无 React / UI / core.ts / garrisonGeneral.ts 静态依赖）。
 * 100% 复用建筑科技模拟器、有效造价与多人施工领域函数；A 类驻军箭数由调用方按需懒加载后注入。
 */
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
import { finiteOr, fmtTrim, RANK_EPS } from './civRankShared';
import { civStatus } from './civStatus';
import { evaluateFarmFood, type FarmFoodEvaluation, type FarmFoodStatus } from './foodAmountFacts';
import { calculateConstruction, constructionTechs, DEFAULT_CONSTRUCTION } from './construction';
import { clampBonusDamageResistance } from './damageCore';
import { DAT } from './datEffects';
import { getProjectileGuidanceScope, projectileGuidanceLabel } from './duelUnmodeledEco';
import { costSum } from './duel';
import { BUILDING_EFFECTS, GENERIC_FX, genericBuildingTriggerReqs } from './effects';
import { collectRankSources, rankSourceTitle, type AutoGroup, type RankExplanation } from './rankSource';
import { applicableSimCostTechs, buildSimEffectiveCost, presetCostTechIds } from './simEffectiveCost';
import { makeSimContext, type SimContext } from './simulator';
import type { Building, StatSet, Tech, Trees } from './types';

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
  /** 已剔除免费科技（含二次依赖剔除）的手动满驻军科技 ID，直接传给 ?tab=garrison 零报错。 */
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
  baseProj: number | null;
  maxProj: number | null;
  totalCost: number;
  stone: number | null;
  gold: number | null;
  bt: number | null;
  btReason: string | null;
  estimatedCost: boolean;
  /** 满科技模拟产出的建筑额外伤害减免比例（0..1，已钳制；未展示为表列，供防御轴与下游同源消费）。 */
  readonly bdr: number;
  /** 满科技模拟产出的建筑生命回复速率（HP/游戏分钟，非负有限值；未展示为表列，供防御轴与下游同源消费）。 */
  readonly regenPerMin: number;
  missingTechs: BuildingCivRankMissingTech[];
  tags: string[];
  simTechIds: number[];
  garrisonTechIds: number[];
  constructionTechIds: number[];
}

export interface BuildingCivRankChampion {
  col: BuildingRankMetricCol;
  label: string;
  bestDir: SortDir;
  value: number;
  formattedValue: string;
  civs: { civ: string; civZh: string }[];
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

export interface BuildingCivRankContext {
  core: Core;
  trees: Trees;
}

const MIN_CIV_COL_PX = 200;
const OPEN_SLOT_PX = 44;

function displayedStatsDiffer(a: StatSet, b: StatSet, cat: BuildingRankCategory, includeBt: boolean): boolean {
  const diff = (x: number, y: number) => Math.abs(x - y) > RANK_EPS;
  if (diff(a.hp, b.hp) || diff(a.ma, b.ma) || diff(a.pa, b.pa) || diff(a.barm, b.barm)) return true;
  if (cat !== 'D' && diff(a.gar, b.gar)) return true;
  if (includeBt && diff(a.bt, b.bt)) return true;
  if (cat === 'A' || cat === 'B') {
    if (diff(a.atk, b.atk) || diff(a.rng, b.rng) || diff(a.minr, b.minr)) return true;
    if (cat === 'B' && diff(a.rof, b.rof)) return true;
    const keys = new Set([...Object.keys(a.bonus), ...Object.keys(b.bonus)]);
    for (const key of keys) if (diff(a.bonus[key] ?? 0, b.bonus[key] ?? 0)) return true;
  }
  return false;
}

const genericBuildingCandidatesCache = new WeakMap<readonly Tech[], WeakMap<Building, Tech[]>>();

function findGenericBuildingCandidates(simCtx: SimContext, b: Building): Tech[] {
  let byBuilding: WeakMap<Building, Tech[]> | undefined;
  if (Object.isFrozen(simCtx.techs)) {
    byBuilding = genericBuildingCandidatesCache.get(simCtx.techs);
    if (!byBuilding) {
      byBuilding = new WeakMap();
      genericBuildingCandidatesCache.set(simCtx.techs, byBuilding);
    }
    const cached = byBuilding.get(b);
    if (cached) return cached;
  }
  const out: Tech[] = [];
  const seen = new Set<number>();
  for (const [en, rules] of Object.entries(BUILDING_EFFECTS)) {
    const t = simCtx.techByEn[en];
    if (!t || t.type === 'UniqueTech' || seen.has(t.id)) continue;
    if (rules.some(([pred]) => pred(b))) {
      seen.add(t.id);
      out.push(t);
    }
  }
  for (const g of GENERIC_FX) {
    if (!g.b || !g.pred(b)) continue;
    const rem = genericBuildingTriggerReqs(g, b);
    if (rem.length !== 1) continue;
    const t = simCtx.techByEn[rem[0]!];
    if (!t || t.type === 'UniqueTech' || seen.has(t.id)) continue;
    seen.add(t.id);
    out.push(t);
  }
  byBuilding?.set(b, out);
  return out;
}

function findMoveSpeedTechNames(simCtx: SimContext, b: Building): string[] {
  const out: string[] = [];
  for (const [en, rules] of Object.entries(BUILDING_EFFECTS)) {
    const t = simCtx.techByEn[en];
    if (!t) continue;
    if (rules.some(([pred, fx]) => pred(b) && fx.some((e) => e.s === 'spd'))) out.push(t.zh);
  }
  return out;
}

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
        let list = byCiv.get(c);
        if (!list) {
          list = [];
          byCiv.set(c, list);
        }
        list.push(t);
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
    const genericRules: typeof GENERIC_FX = [];
    for (const g of GENERIC_FX) {
      if (!g.b || g.age > age || (g.civs && !g.civs.includes(civ)) || !g.pred(b)) continue;
      const rem = genericBuildingTriggerReqs(g, b);
      if (rem.length === 1 && rem[0] === t.en) genericRules.push(g);
    }
    const ecoHits = (dt?.eco ?? []).filter((e) => e.t?.includes(b.id));
    const hasPoison = DAT.projectilePoison?.[t.en]?.buildings.includes(b.id) ?? false;
    const guidanceScope = getProjectileGuidanceScope(t.en);
    const guidanceLabel = guidanceScope?.buildings.includes(b.id) ? projectileGuidanceLabel(guidanceScope) : null;
    if (!matchingRules.length && !genericRules.length && !ecoHits.length && !hasPoison && !guidanceLabel) continue;

    if ((matchingRules.length || genericRules.length) && sel.has(t.id)) {
      const without = new Set(sel);
      without.delete(t.id);
      const baseWithout = simulateBuilding(simCtx, b, civ, age, without);
      if (displayedStatsDiffer(fullStats, baseWithout, category, hasValidConstruction)) {
        add(`${t.zh}（已计入）`);
      } else if (matchingRules.some((r) => r.fx.some((f) => f.s === 'rof')) || genericRules.some((g) => g.fx.some((f) => f.s === 'rof'))) {
        add(`未计入：攻速加快 · ${t.zh}`);
      }
    }

    const extraProj = ecoHits.find((e) => e.a === 102 && e.op === 'add' && e.v > 0);
    if (extraProj) {
      tags.push({ text: `额外箭矢 +${fmtTrim(extraProj.v, 2)} · ${t.zh}`, arrow: true });
    }

    const stoneToWood = ecoHits.some((e) => e.a === 104 && e.v > 0) && ecoHits.some((e) => e.a === 106 && e.v < 0);
    if (stoneToWood && costPresetIds.has(t.id)) {
      add(`${t.zh} · 石料改木材（已计入造价）`);
    }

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

type BuildingRankBase = Omit<BuildingCivRankResult, 'rows' | 'garrisonStatus' | 'sortableCols' | 'commonTags' | 'bestValues' | 'champions'> & {
  entries: { row: BuildingCivRankRow; rawTags: BuildingTechTag[] }[];
};

/** 计算指定建筑与时代下的全部可建造文明满科技对照数据。 */
export function buildBuildingCivRank(
  ctx: BuildingCivRankContext,
  b: Building,
  requestedAge = 4,
  garrisonArrows: BuildingGarrisonArrowsState = { status: 'idle' },
  explain?: RankExplanation,
): BuildingCivRankResult {
  return projectBuildingCivRank(buildBuildingCivRankBase(ctx, b, requestedAge, explain), garrisonArrows);
}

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
  const category = buildingRankCategory(b);
  const isGarrisonHost = GARRISON_HOST_SET.has(b.id);
  const visibleCols = buildingRankVisibleCols(b);

  const buildableCivs = b.civs.filter((c) => buildingAge(b, c, ctx.trees) <= age);
  const genericCandidates = findGenericBuildingCandidates(simCtx, b);
  const unionGenericTechs = new Map<number, Tech>();

  interface PendingRow {
    civ: string;
    civZh: string;
    st: Record<string, number>;
    sel: Set<number>;
    costPresetIds: Set<number>;
    fullStats: StatSet;
    row: BuildingCivRankRow;
    rawTags: BuildingTechTag[];
  }

  const pending: PendingRow[] = [];
  let hasValidConstruction = false;

  for (const civ of buildableCivs) {
    const info = civByEn(civ);
    const civZh = info?.zh ?? civ;
    const st = civStatus(ctx.trees, civ);
    const avail = buildingSimTechs(simCtx, b, civ);
    const costTechs = applicableSimCostTechs(simCtx, b, civ);
    const costPresetIds = presetCostTechIds(costTechs, age);
    const sel = new Set<number>([...avail.filter((x) => x.ef && militaryTechAge(civ, x.t.id, x.t.age) <= age).map((x) => x.t.id), ...costPresetIds]);
    const sources = explain && collectRankSources((f) => f.s === 'hp');
    const team = new Set<number>();
    explain?.onEvent?.('full', civ);
    const S = simulateBuilding(simCtx, b, civ, age, sel, team, sources && { onApplied: sources.onApplied });
    const autoSources = sources?.candidates().flatMap(({ origin, fx }): AutoGroup<'hp'>[] => {
      explain?.onEvent?.('omit', civ, origin.key);
      const { hp: before } = simulateBuilding(simCtx, b, civ, age, sel, team, { omit: origin.key });
      if (!Number.isFinite(before) || !Number.isFinite(S.hp) || quantizeBuildingRankMetric('hp', before) === quantizeBuildingRankMetric('hp', S.hp)) return [];
      const title = rankSourceTitle(origin.kind === 'own-team' && info?.tb ? info.tb : origin.note, age, fx);
      return [{ key: origin.key, kind: origin.kind, age, title, diffs: [{ col: 'hp', before, after: S.hp }], notes: [] }];
    });
    const eff = buildSimEffectiveCost(b, 'building', civ, age, sel, costTechs);
    const totalCost = finiteOr(costSum(eff.cost));
    const estimatedCost = costTechs.some((c) => c.partial || !c.supported) || eff.undecodedTechNames.length > 0 || eff.unsupportedDiscountLabels.length > 0;

    const baseConstructionCfg = { ...DEFAULT_CONSTRUCTION, buildingId: b.id, civ, age, builders: '1', techs: [] as number[] };
    const constructionTechIds = constructionTechs(ctx, baseConstructionCfg)
      .map((t) => t.id)
      .sort((a, c) => a - c);
    const constructionRes = calculateConstruction(ctx, { ...baseConstructionCfg, techs: constructionTechIds });
    const bt = constructionRes.single !== null && Number.isFinite(constructionRes.single) ? constructionRes.single : null;
    if (bt !== null) hasValidConstruction = true;

    const foodFact = b.id === 50 ? evaluateFarmFood(ctx, civ, age) : null;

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
        baseProj: null,
        maxProj: null,
        totalCost,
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
      const baseWithout = simulateBuilding(simCtx, b, entry.civ, age, without);
      if (displayedStatsDiffer(entry.fullStats, baseWithout, category, hasValidConstruction)) {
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

  const openSlots: BuildingOpenSlot[] = ['sim'];
  if (isGarrisonHost) openSlots.push('garrison');
  if (hasValidConstruction) openSlots.push('construction');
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
    totalCivCount: b.civs.length,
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
  const { category, visibleCols, defaultSortCol } = meta;
  const garrisonStatus = category === 'A' ? arrows.status : 'idle';
  const garrisonReady = garrisonStatus === 'ready';
  const projected = entries.map(({ row, rawTags }) => {
    const arrow = garrisonReady ? arrows.byCiv?.[row.civ] : undefined;
    const tags = [...new Set(rawTags.map((tag) => (tag.arrow && garrisonReady ? `${tag.text}（已计入箭数）` : tag.text)))];
    return {
      ...row,
      tags,
      ...(arrow ? { baseProj: arrow.baseProjectiles, maxProj: arrow.maxProjectiles, garrisonTechIds: [...arrow.garrisonTechIds] } : {}),
    };
  });
  let commonTags: string[] = [];
  if (projected.length >= 2) {
    commonTags = projected[0]!.tags.filter((tag) => projected.every((row) => row.tags.includes(tag)));
    if (commonTags.length > 0) {
      const commonSet = new Set(commonTags);
      for (const row of projected) {
        row.tags = row.tags.filter((tag) => !commonSet.has(tag));
      }
    }
  }

  const rows = sortBuildingCivRankRows(projected, defaultSortCol, BUILDING_RANK_COL_META_BY_KEY[defaultSortCol].bestDir);

  const sortableCols = visibleCols.filter((col) => {
    if ((col === 'baseProj' || col === 'maxProj') && !garrisonReady) return false;
    return rows.some((r) => r[col] !== null);
  });

  const bestValues: Partial<Record<BuildingRankMetricCol, number>> = {};
  const champions: BuildingCivRankChampion[] = [];
  if (rows.length >= 2) {
    for (const col of sortableCols) {
      const meta = BUILDING_RANK_COL_META_BY_KEY[col];
      const valid = rows.filter((r) => r[col] !== null);
      if (valid.length < 2) continue;
      let best = quantizeBuildingRankMetric(col, valid[0]![col]!);
      for (let i = 1; i < valid.length; i++) {
        const v = quantizeBuildingRankMetric(col, valid[i]![col]!);
        if (meta.bestDir === 'desc' ? v > best : v < best) best = v;
      }
      const leaders = valid.filter((r) => Math.abs(quantizeBuildingRankMetric(col, r[col]!) - best) <= RANK_EPS);
      const qualifies = leaders.length < valid.length / 2 || (valid.length === 2 && leaders.length === 1);
      if (!qualifies) continue;
      bestValues[col] = best;
      champions.push({
        col,
        label: meta.championLabel,
        bestDir: meta.bestDir,
        value: best,
        formattedValue: formatBuildingRankMetric(col, best),
        civs: leaders.map((r) => ({ civ: r.civ, civZh: r.civZh })),
      });
    }
  }

  return {
    ...meta,
    sortableCols,
    garrisonStatus,
    rows,
    bestValues,
    champions,
    commonTags,
  };
}
