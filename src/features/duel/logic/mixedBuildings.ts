/**
 * issue 2075：#/duel 混编防御建筑槽领域适配、三路建筑科技并集、驻军候选过滤、120 实体上限唯一真源与 URL 领域层清洗。
 * 零静态 CORE/raw/JSON 导入，严格守住 issue 412 懒加载分包与 lint:layers 门禁。
 */
import { buildingAge, militaryTechAge, treeBlocks } from '../../../domain/availabilityAge';
import { isDuelExcludedUnit } from '../../../domain/duelBudget';
import { applicableTrainingTechs } from '../../../domain/duelTrainingCost';
import {
  calculateGeneralGarrison,
  canonicalGarrisonUnitId,
  GENERAL_GARRISON_DATA,
  GENERAL_GARRISON_LIMIT,
  getGarrisonCandidates,
  getGarrisonTechs,
  type GarrisonCandidate,
  type GeneralGarrisonContext,
} from '../../../domain/garrisonGeneral';
import { collectBuildingCombatTechs, type MixedBuildingTechItem } from '../../../domain/mixedBuildingTechs';
import {
  BOMBARD_TOWER_ID,
  computeMixedSideEntityTotal,
  FORTIFIED_CHURCH_ID,
  RELIC_GARRISON_ID,
  type MixedSideEntityCounts,
} from '../../../domain/mixedCombatTechs';
import {
  MIXED_MAX_GARRISON_GROUPS,
  type MixedBuildingGarrisonInput,
  type MixedBuildingInput,
  type MixedGarrisonEntry,
} from '../../../domain/mixedDuelParams';
import {
  SIM2D_DEFENSE_BUILDING_IDS,
  type Sim2dBuildingSlotInput,
} from '../../../domain/sim2d/client';
import {
  compileSim2dBuildingSlot,
  type Sim2dBuildingCompilePreview,
  type Sim2dBuildingCompileResult,
  type Sim2dBuildingGarrisonSpec,
} from '../../../domain/sim2dBuildingAdapter';
import { civStatus, simTechs, type SimContext } from '../../../domain/simulator';
import { perUnitCost, unitTrainCount } from '../../../domain/trainBatch';
import type { Building, StatSet, Unit } from '../../../domain/types';
import { resolveUnitOrForm } from '../../../domain/unitForm';
import type { IconName } from '../../../shared/ui/Icon';
import { isUnavail, resolve, type Resolved } from './duelSide';
import { BUILDING_PLACEMENT_META } from './mixedBuildingMeta';

export {
  BOMBARD_TOWER_ID,
  BUILDING_PLACEMENT_META,
  collectBuildingCombatTechs,
  computeMixedSideEntityTotal,
  FORTIFIED_CHURCH_ID,
  RELIC_GARRISON_ID,
  type MixedBuildingTechItem,
  type MixedSideEntityCounts,
};

export const MAX_GARRISON_ROWS_PER_BUILDING = MIXED_MAX_GARRISON_GROUPS;

/** 非陆战战斗/重复占位驻军排除表（女村民 293 合并至 83；牧畜由 herdableIds 排除；保留西西里 Age 2 萨金特 1660 由 variants 去重）。 */
const EXCLUDED_GARRISON_UNIT_IDS = new Set([125, 286, 293, 434, 1808]);
const HERDABLE_ID_SET = new Set(GENERAL_GARRISON_DATA.herdableIds);

const DEFAULT_BUILDING_PRIORITY: Readonly<Record<number, readonly number[]>> = {
  4: [82, 236, 1251, 1665, 235, 234, 1806, 79, 109],
  3: [82, 1251, 1665, 234, 1806, 79, 109],
  2: [1665, 79, 109],
  1: [109, 1665],
};

export interface MixedBuildingGarrisonCandidate {
  readonly id: number;
  readonly zh: string;
  readonly en: string;
  readonly pic: number | string | null;
  readonly fallbackIcon?: IconName;
  readonly defaultEntry: MixedGarrisonEntry;
  readonly addsProjectile: boolean;
  readonly isRelic: boolean;
  readonly siteBadge: string;
  readonly optionMeta: string;
  readonly py?: string;
  readonly pyi?: string;
}

export interface MixedResolvedGarrisonRow {
  readonly input: MixedBuildingGarrisonInput;
  readonly canonicalId: number;
  readonly unit?: Unit;
  readonly candidate?: MixedBuildingGarrisonCandidate;
  readonly entry: MixedGarrisonEntry;
  readonly count: number;
  readonly isRelic: boolean;
  readonly valid: boolean;
  readonly error?: string;
  /** issue 2580：仅供适配层编译驻军特色机制，绝不跨 Worker 传输 */
  readonly resolved?: Resolved;
}

export interface MixedResolvedBuildingSlot {
  readonly index: number;
  readonly input: MixedBuildingInput;
  readonly bid: number | null;
  readonly building?: Building;
  readonly available: boolean;
  readonly stats?: StatSet;
  readonly maxProjectiles: number;
  readonly candidates: readonly MixedBuildingGarrisonCandidate[];
  readonly garrisonRows: readonly MixedResolvedGarrisonRow[];
  readonly compileResult?: Sim2dBuildingCompileResult;
  readonly slot?: Sim2dBuildingSlotInput;
  readonly preview?: Sim2dBuildingCompilePreview;
  readonly hasMurderHolesTech: boolean;
  readonly errors: readonly { field: string; message: string }[];
}

import { simulateBuilding } from '../../../domain/buildingSim';

const posInt = (raw: string): number | null => (/^[1-9]\d*$/.test(raw) && Number.isSafeInteger(+raw) ? +raw : null);

/** 按文明与时代动态过滤首批 9 种陆战防御建筑。 */
export function availableDefenseBuildings(ctx: GeneralGarrisonContext, civ: string, age: number): Building[] {
  if (!civ || !treeBlocks(ctx.trees, civ) || !Number.isInteger(age) || age < 1 || age > 4) return [];
  const out: Building[] = [];
  for (const id of SIM2D_DEFENSE_BUILDING_IDS) {
    const b = ctx.core.buildingById[id];
    if (b && b.civs.includes(civ) && buildingAge(b, civ, ctx.trees) <= age) out.push(b);
  }
  return out;
}

/** 确定性默认防御建筑选型（确保任意文明 × 时代均有合法建筑返回）。 */
export function defaultDefenseBuildingId(ctx: GeneralGarrisonContext, civ: string, age: number): number | null {
  const avail = availableDefenseBuildings(ctx, civ, age);
  if (!avail.length) return null;
  const availSet = new Set(avail.map((b) => b.id));
  const prio = DEFAULT_BUILDING_PRIORITY[age] ?? DEFAULT_BUILDING_PRIORITY[4]!;
  for (const id of prio) {
    if (availSet.has(id)) return id;
  }
  return avail[0]!.id;
}

/** 获取单座防御建筑在当前文明/时代/已选科技下的合法驻军候选（保留西西里 Age 2 萨金特 1660 与强化教堂圣物 285）。 */
export function getMixedBuildingGarrisonCandidates(
  gctx: GeneralGarrisonContext,
  b: Building,
  civ: string,
  age: number,
  selectedTechIds: readonly number[] = [],
): MixedBuildingGarrisonCandidate[] {
  if (!civ || !treeBlocks(gctx.trees, civ) || !b.civs.includes(civ) || age < buildingAge(b, civ, gctx.trees)) return [];
  const rawCands = getGarrisonCandidates(gctx, b, { civ, age, techs: [], rows: [] });
  const filtered: { c: GarrisonCandidate; defaultEntry: MixedGarrisonEntry; isRelic: boolean; unit?: Unit }[] = [];
  for (const c of rawCands) {
    if (c.id === RELIC_GARRISON_ID) {
      if (b.id === FORTIFIED_CHURCH_ID && c.canDeposit) {
        filtered.push({ c, defaultEntry: 'deposit', isRelic: true });
      }
      continue;
    }
    if (!c.canEnter && !c.canCreate) continue;
    if (EXCLUDED_GARRISON_UNIT_IDS.has(c.id) || HERDABLE_ID_SET.has(c.id) || isDuelExcludedUnit(c.id)) continue;
    const unit = gctx.core.unitById[c.id];
    if (!unit) continue;
    filtered.push({ c, defaultEntry: c.canEnter ? 'enter' : 'created', isRelic: false, unit });
  }

  // 批量用 count='0' 探针一次算出每个候选在当前科技下的精确单人驻军火力贡献与上限约束（尊重开垛口及 17 国炮塔 maxProjectiles===1 锁定）
  const garAvail = new Set(getGarrisonTechs(gctx, b, { civ, age, techs: [], rows: [] }).map((t) => t.id));
  const validGarTechs = selectedTechIds.filter((id) => garAvail.has(id));
  const powerByKey = new Map<string, number | null>();
  let bldgCanAddProjectile = false;
  for (let i = 0; i < filtered.length; i += GENERAL_GARRISON_LIMIT) {
    const chunk = filtered.slice(i, i + GENERAL_GARRISON_LIMIT);
    const res = calculateGeneralGarrison(gctx, b, {
      civ,
      age,
      techs: validGarTechs,
      rows: chunk.map((item) => ({ unitId: item.c.id, entry: item.defaultEntry, count: '0' })),
    });
    if (res.maxProjectiles > res.baseProjectiles) bldgCanAddProjectile = true;
    for (const r of res.rows) powerByKey.set(`${r.unitId}:${r.entry}`, r.powerEach);
  }

  const isCannon = b.id === BOMBARD_TOWER_ID;
  return filtered.map(({ c, defaultEntry, isRelic, unit }) => {
    if (isRelic) {
      return {
        id: RELIC_GARRISON_ID,
        zh: '圣物',
        en: 'Relic',
        pic: null,
        fallbackIcon: 'church',
        defaultEntry: 'deposit',
        addsProjectile: true,
        isRelic: true,
        siteBadge: '存放加箭',
        optionMeta: '加箭 · 不占人口且不弹出',
      };
    }
    const power = powerByKey.get(`${c.id}:${defaultEntry}`);
    const addsProjectile = bldgCanAddProjectile && typeof power === 'number' && power > 0;
    const siteBadge = addsProjectile ? (isCannon ? '加炮弹' : '加箭') : '伏兵（不增弹）';
    const optionMeta = addsProjectile
      ? isCannon
        ? '可增副炮弹 · 爆塔满血弹出'
        : '可增副箭 · 爆塔满血弹出'
      : '伏兵（不增弹） · 爆塔满血弹出';
    return {
      id: c.id,
      zh: unit?.zh ?? c.zh,
      en: unit?.en ?? c.en,
      pic: unit?.pic ?? c.pic ?? null,
      defaultEntry,
      addsProjectile,
      isRelic: false,
      siteBadge,
      optionMeta,
      py: unit?.py,
      pyi: unit?.pyi,
    };
  });
}

/** 校验并编译单座防御建筑槽（严格 fail-closed，统一调用 compileSim2dBuildingSlot）。 */
export function resolveMixedBuildingSlot(params: {
  simCtx: SimContext;
  gctx: GeneralGarrisonContext;
  civ: string;
  age: number | null;
  side: 'a' | 'b';
  slotIndex: number;
  slotInput: MixedBuildingInput;
  selectedTechIds: readonly number[];
  sideRelics: number;
  hasMurderHolesTech: boolean;
}): MixedResolvedBuildingSlot {
  const { simCtx, gctx, civ, age, side, slotIndex, slotInput, selectedTechIds, sideRelics, hasMurderHolesTech } = params;
  const errors: { field: string; message: string }[] = [];
  const label = `${side.toUpperCase()} 方第 ${slotIndex + 1} 座防御建筑`;
  const fail = (suffix: string, message: string) => errors.push({ field: `mix-${side}-bldg-${slotIndex}${suffix}`, message });
  const bid = posInt(slotInput.bid);
  const b = bid !== null ? gctx.core.buildingById[bid] : undefined;
  const isKnownDefense = bid !== null && (SIM2D_DEFENSE_BUILDING_IDS as readonly number[]).includes(bid);
  const validCiv = Boolean(civ && treeBlocks(gctx.trees, civ));
  const validAge = age !== null && age >= 1 && age <= 4;
  const available = Boolean(b && isKnownDefense && validCiv && validAge && b.civs.includes(civ) && buildingAge(b, civ, gctx.trees) <= age!);

  if (!b || !isKnownDefense) {
    fail('', `${label}无效，请重新选择防御建筑`);
    return { index: slotIndex, input: slotInput, bid, available: false, maxProjectiles: 0, candidates: [], garrisonRows: [], hasMurderHolesTech, errors };
  }
  if (!available) {
    fail('', `${label}（${b.zh}）在当前文明或时代不可建造，请更换建筑、调整时代或删除该槽位`);
    return { index: slotIndex, input: slotInput, bid, building: b, available: false, maxProjectiles: 0, candidates: [], garrisonRows: [], hasMurderHolesTech, errors };
  }

  const st = civStatus(gctx.trees, civ);
  const validTechSet = new Set<number>();
  for (const tid of selectedTechIds) {
    const t = gctx.core.techById[tid];
    if (!t || !st['t' + tid]) continue;
    if (t.type === 'UniqueTech' && !t.civs.includes(civ)) continue;
    if (militaryTechAge(civ, tid, t.age) > age!) continue;
    validTechSet.add(tid);
  }
  const stats = simulateBuilding(simCtx, b, civ, age!, validTechSet);
  const candidates = getMixedBuildingGarrisonCandidates(gctx, b, civ, age!, [...validTechSet]);
  const candById = new Map(candidates.map((c) => [c.id, c]));

  const rawGar = slotInput.garrison ?? [];
  const garrisonRows: MixedResolvedGarrisonRow[] = [];
  const garrisonSpecs: Sim2dBuildingGarrisonSpec[] = [];
  const seenGarIds = new Set<number>();
  let usedSlots = 0;

  for (let j = 0; j < rawGar.length; j++) {
    const g = rawGar[j]!;
    const rawUid = posInt(g.uid);
    const qty = posInt(g.qty);
    const canonicalId = rawUid !== null ? canonicalGarrisonUnitId(gctx, rawUid, civ, age!) : -1;
    const cand = candById.get(canonicalId);
    const entry: MixedGarrisonEntry = cand?.isRelic ? 'deposit' : g.entry && g.entry !== 'deposit' ? g.entry : (cand?.defaultEntry ?? 'enter');
    const unit = canonicalId > 0 && !cand?.isRelic ? gctx.core.unitById[canonicalId] : undefined;

    if (!cand) {
      const msg = `${label}第 ${j + 1} 组驻军在当前文明/时代/建筑下不可用，请更换或移除`;
      fail(`-gar-${j}`, msg);
      garrisonRows.push({ input: g, canonicalId, unit, entry, count: qty ?? 0, isRelic: rawUid === RELIC_GARRISON_ID, valid: false, error: msg });
      continue;
    }
    if (seenGarIds.has(canonicalId)) {
      const msg = `${label}第 ${j + 1} 组驻军重复（${cand.zh}），请合并数量或移除`;
      fail(`-gar-${j}`, msg);
      garrisonRows.push({ input: g, canonicalId, unit, candidate: cand, entry, count: qty ?? 0, isRelic: cand.isRelic, valid: false, error: msg });
      continue;
    }
    seenGarIds.add(canonicalId);
    if (qty === null || qty < 1) {
      const msg = `${label}第 ${j + 1} 组驻军数量须为正整数`;
      fail(`-gar-${j}`, msg);
      garrisonRows.push({ input: g, canonicalId, unit, candidate: cand, entry, count: 0, isRelic: cand.isRelic, valid: false, error: msg });
      continue;
    }
    usedSlots += qty;

    if (cand.isRelic) {
      garrisonRows.push({ input: g, canonicalId, candidate: cand, entry: 'deposit', count: qty, isRelic: true, valid: true });
      garrisonSpecs.push({ unitId: RELIC_GARRISON_ID, count: qty, entry: 'deposit' });
      continue;
    }

    const uForm = resolveUnitOrForm(gctx.core.units, gctx.core.unitById, canonicalId);
    const u = uForm?.unit;
    if (!u || !uForm) {
      const msg = `${label}第 ${j + 1} 组驻军单位数据缺失`;
      fail(`-gar-${j}`, msg);
      garrisonRows.push({ input: g, canonicalId, candidate: cand, entry, count: qty, isRelic: false, valid: false, error: msg });
      continue;
    }
    // issue 2749：同步并入训练费用科技集合，防止非独特训练费用科技在驻军解析时被过滤
    const unitAvailTechIds = new Set([
      ...simTechs(simCtx, u, civ).map((x) => x.t.id),
      ...applicableTrainingTechs(simCtx, uForm.owner, civ, age!).map((x) => x.tech.id),
    ]);
    const unitSelectedTechs = [...validTechSet].filter((tid) => unitAvailTechIds.has(tid));
    const resolvedUnit = resolve(simCtx, gctx.core.unitById, { uid: u.id, civ, age: age!, ageSet: true, techs: unitSelectedTechs }, u.id, sideRelics);
    if (isUnavail(resolvedUnit)) {
      const msg = `${label}第 ${j + 1} 组驻军（${u.zh}）在当前文明/时代下不可用`;
      fail(`-gar-${j}`, msg);
      garrisonRows.push({ input: g, canonicalId, unit: u, candidate: cand, entry, count: qty, isRelic: false, valid: false, error: msg });
      continue;
    }
    const trainCount = unitTrainCount(resolvedUnit.owner);
    const unitCost = perUnitCost(resolvedUnit.training.price.cost, trainCount);
    garrisonRows.push({ input: g, canonicalId, unit: u, candidate: cand, entry, count: qty, isRelic: false, valid: true, resolved: resolvedUnit });
    garrisonSpecs.push({
      unitId: u.id,
      count: qty,
      entry,
      fighter: { ...resolvedUnit.F, cost: unitCost },
      pic: u.pic,
      ...(u.datClass !== undefined ? { datClass: u.datClass } : {}),
    });
  }

  // 查询基础容量与最大弹丸上限（即使超容也能准确向 UI 展示上限）
  const garAvail = new Set(getGarrisonTechs(gctx, b, { civ, age: age!, techs: [], rows: [] }).map((t) => t.id));
  const emptyCalc = calculateGeneralGarrison(gctx, b, {
    civ,
    age: age!,
    techs: [...validTechSet].filter((tid) => garAvail.has(tid)),
    rows: [],
  });
  const capacity = emptyCalc.capacity;
  const maxProjectiles = emptyCalc.maxProjectiles;
  if (usedSlots > capacity) {
    fail('-cap', `${label}（${b.zh}）驻军合计 ${usedSlots} 超过容量上限 ${capacity}，请删减驻军人数`);
  }

  if (errors.length > 0) {
    return {
      index: slotIndex,
      input: slotInput,
      bid,
      building: b,
      available: true,
      stats,
      maxProjectiles,
      candidates,
      garrisonRows,
      hasMurderHolesTech,
      errors,
    };
  }

  const compileResult = compileSim2dBuildingSlot(gctx, {
    civ,
    age: age!,
    buildingId: b.id,
    placement: slotInput.pos,
    selectedTechIds: [...validTechSet],
    garrison: garrisonSpecs,
  });

  if (!compileResult.ok || !compileResult.slot || !compileResult.preview) {
    fail('', `${label}（${b.zh}）：${compileResult.errors.join('；') || '暂不支持带入 2D 仿真'}`);
  }

  return {
    index: slotIndex,
    input: slotInput,
    bid,
    building: b,
    available: true,
    stats,
    maxProjectiles,
    candidates,
    garrisonRows,
    compileResult,
    slot: compileResult.ok ? compileResult.slot : undefined,
    preview: compileResult.ok ? compileResult.preview : undefined,
    hasMurderHolesTech,
    errors,
  };
}
