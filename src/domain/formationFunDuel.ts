/**
 * 趣味玩法版阵地详情投影、野战等比缩放（最大余数法）、单批核费与一键带建筑进 PK URL 编码（issue 2635）。
 * 严守分包隔离：零 React / 零静态 CORE / 仅在路线含 duelBuildings 时按需动态 import('./mixedBuildingTechs')。
 */
import { DATA_SOURCES } from '../data/sources';
import type { CivFormationRoute, FormationCatalog, FunDuelBuildingSpec, FunFieldRowSpec } from './civFormations';
import {
  computeEraMixedCombatTechIds,
  computeMixedSideEntityTotal,
  RELIC_GARRISON_ID,
  type MixedSideEntityCounts,
} from './mixedCombatTechs';
import { encodeMixedDuelPendingB, mixedDataVersion, type MixedBuildingInput } from './mixedDuelParams';
import { MIXED_RULE } from './mixedFight';
import {
  FUN_CATEGORY_META,
  FUN_MAX_FIELD_INPUT,
  FUN_SIM2D_CAP,
  parseFunFieldCountDraft,
  scaleFunFieldRows,
  type ScaledFunFieldRow,
} from './formationFunScale';
import { makeSimContext } from './simulator';
import { evaluateTrainTotal, type TrainTotalEvaluation } from './trainTotal';
import { unitCost } from './unitCost';

export {
  FUN_CATEGORY_META,
  FUN_MAX_FIELD_INPUT,
  FUN_SIM2D_CAP,
  parseFunFieldCountDraft,
  scaleFunFieldRows,
  type ScaledFunFieldRow,
};

export const FUN_PLACEMENT_ZH: Readonly<Record<FunDuelBuildingSpec['pos'], string>> = {
  front: '阵前',
  middle: '阵中',
  rear: '阵后',
};

export interface FunDuelBuildingGarrisonDetail {
  readonly uid: number;
  readonly zh: string;
  readonly qty: number;
  readonly isRelic: boolean;
  readonly entry?: 'deposit';
}

export interface FunDuelBuildingDetail {
  readonly slotIndex: number;
  readonly bid: number;
  readonly zh: string;
  readonly pos: FunDuelBuildingSpec['pos'];
  readonly posZh: string;
  readonly baseCost: Readonly<Record<string, number>>;
  readonly garrison: readonly FunDuelBuildingGarrisonDetail[];
}

export interface FunScalePlan {
  readonly beforeTotal: number;
  readonly afterTotal: number;
  readonly beforeFromRecommended: boolean;
  readonly beforeRows: readonly ScaledFunFieldRow[];
  readonly afterRows: readonly ScaledFunFieldRow[];
  readonly afterEntityTotal: number;
  readonly duelHref: string;
}

export interface FunFormationPreview {
  readonly civ: string;
  readonly route: CivFormationRoute;
  readonly baseRows: readonly FunFieldRowSpec[];
  readonly baseFieldTotal: number;
  readonly minFieldTotal: number;
  readonly maxFieldTotal: number;
  readonly targetFieldTotal: number;
  readonly isScaledFromDefault: boolean;
  readonly fieldRows: readonly ScaledFunFieldRow[];
  readonly buildings: readonly FunDuelBuildingDetail[];
  readonly hasBuildings: boolean;
  readonly entityCounts: MixedSideEntityCounts;
  readonly fixedEntityCount: number;
  readonly max2dFieldTotal: number;
  readonly overSim2dCap: boolean;
  readonly trainTotal: TrainTotalEvaluation | null;
  readonly trainTotalError: boolean;
  readonly includesChemistryAuto: boolean;
  readonly aTechIds: readonly number[];
  readonly aTechNames: readonly string[];
  readonly duelHref: string;
  readonly scaledTo2dFieldTotal: number;
  readonly scaledTo2dRows: readonly ScaledFunFieldRow[];
  readonly scaledTo2dDuelHref: string;
  /** 单源缩编方案：一次生成缩编前后行、实体合计与最终 PK href（issue 2635 R1 P1-2）。 */
  readonly scalePlan: FunScalePlan;
}

/** 将趣味路线建筑规范转换为混编 URL 编码结构（普通驻军省 entry，圣物 285 留 deposit）。 */
export function toMixedBuildingInputs(specs?: readonly FunDuelBuildingSpec[]): MixedBuildingInput[] | undefined {
  if (!specs?.length) return undefined;
  return specs.map((slot) => ({
    bid: String(slot.bid),
    pos: slot.pos,
    ...(slot.garrison?.length
      ? {
          garrison: slot.garrison.map((g) => ({
            uid: String(g.uid),
            qty: String(g.qty),
            ...(g.uid === RELIC_GARRISON_ID || g.entry === 'deposit' ? { entry: 'deposit' as const } : {}),
          })),
        }
      : {}),
  }));
}

/** 构造一键带 A 方（含可选建筑/驻军与完整时代科技）进入 #/duel?m=mix 的链接。 */
export function buildFunDuelHref({
  civ,
  techIds,
  rows,
  buildings,
}: {
  readonly civ: string;
  readonly techIds: readonly number[];
  readonly rows: readonly { readonly uid: number; readonly qty: number }[];
  readonly buildings?: readonly MixedBuildingInput[];
}): string {
  const params = encodeMixedDuelPendingB({
    rule: MIXED_RULE,
    data: mixedDataVersion(DATA_SOURCES),
    a: {
      civ,
      age: '4',
      techs: techIds.map(String),
      rows: rows.map((r) => ({ uid: String(r.uid), qty: String(r.qty) })),
      ...(buildings?.length ? { buildings: buildings.map((b) => ({ ...b })) } : {}),
    },
  });
  return `/duel?${params.toString()}`;
}

/** 计算指定趣味路线在给定野战规模下的完整视图数据（按需动态加载 mixedBuildingTechs）。 */
export async function projectFunFormation(
  civ: string,
  route: CivFormationRoute,
  catalog: FormationCatalog,
  requestedFieldTotal?: number | null,
): Promise<FunFormationPreview> {
  const baseRows = route.funFieldRows ?? route.units.core.map((uid) => ({ uid, qty: 10 }));
  const baseFieldTotal = baseRows.reduce((s, r) => s + r.qty, 0);
  const minFieldTotal = baseRows.length;
  const maxFieldTotal = FUN_MAX_FIELD_INPUT;
  const targetFieldTotal =
    requestedFieldTotal != null && Number.isSafeInteger(requestedFieldTotal) && requestedFieldTotal >= minFieldTotal && requestedFieldTotal <= maxFieldTotal
      ? requestedFieldTotal
      : baseFieldTotal;

  const fieldRows = targetFieldTotal === baseFieldTotal
    ? baseRows.map((r) => ({ uid: r.uid, baseQty: r.qty, qty: r.qty, baseRatioPct: Math.round((r.qty / baseFieldTotal) * 1000) / 10 }))
    : scaleFunFieldRows(baseRows, targetFieldTotal);

  const mixedBuildings = toMixedBuildingInputs(route.duelBuildings);
  const entityCounts = computeMixedSideEntityTotal(targetFieldTotal, mixedBuildings);
  const fixedEntityCount = entityCounts.buildingCount + entityCounts.combatGarrisonCount;
  const max2dFieldTotal = Math.max(minFieldTotal, FUN_SIM2D_CAP - fixedEntityCount);
  // P1-2：无论 requestedFieldTotal 是否 > 200（rejected 时回落为推荐数），合法缩编目标一律按 max2dFieldTotal 生成（如高丽 108，波希米亚 120）
  const scaledTo2dFieldTotal = max2dFieldTotal;
  const scaledTo2dRows = scaleFunFieldRows(baseRows, scaledTo2dFieldTotal);

  const buildings: FunDuelBuildingDetail[] = (route.duelBuildings ?? []).map((slot, slotIndex) => {
    const b = catalog.core.buildingById[slot.bid];
    const baseCost: Record<string, number> = {};
    if (b?.cost) {
      for (const [k, v] of Object.entries(unitCost(b, civ, route.age).discount.cost)) {
        if (typeof v === 'number' && v > 0) baseCost[k] = v;
      }
    }
    return {
      slotIndex,
      bid: slot.bid,
      zh: b?.zh ?? `建筑 ${slot.bid}`,
      pos: slot.pos,
      posZh: FUN_PLACEMENT_ZH[slot.pos],
      baseCost,
      garrison: (slot.garrison ?? []).map((g) => {
        const isRelic = g.uid === RELIC_GARRISON_ID || g.entry === 'deposit';
        return {
          uid: g.uid,
          zh: isRelic ? '圣物' : (catalog.core.unitById[g.uid]?.zh ?? `单位 ${g.uid}`),
          qty: g.qty,
          isRelic,
          ...(isRelic ? { entry: 'deposit' as const } : {}),
        };
      }),
    };
  });

  // 严禁把 route.techs 直传给 extraTechIds（防止西西里 756 被误选入 20 项，issue 2635）
  const simCtx = makeSimContext(catalog.core.techs, catalog.trees);
  const unitIds = baseRows.map((r) => r.uid);
  let aTechIds: number[];
  if (mixedBuildings?.length) {
    const { computeEraMixedCombatTechIdsWithBuildings } = await import('./mixedBuildingTechs');
    aTechIds = computeEraMixedCombatTechIdsWithBuildings({
      simCtx,
      gctx: { core: catalog.core, trees: catalog.trees },
      civ,
      age: 4,
      unitIds,
      buildings: mixedBuildings,
    });
  } else {
    aTechIds = computeEraMixedCombatTechIds({
      ctx: simCtx,
      units: catalog.core.units,
      unitById: catalog.core.unitById,
      civ,
      age: 4,
      unitIds,
    });
  }

  const includesChemistryAuto = civ === 'Bohemians';
  let trainTotal: TrainTotalEvaluation | null;
  let trainTotalError = false;
  try {
    trainTotal = evaluateTrainTotal(catalog, {
      civ,
      age: 4,
      ageRaw: null,
      techs: includesChemistryAuto ? [47] : [],
      rows: fieldRows.map((r) => ({ unit: r.uid, qty: String(r.qty) })),
    });
    if (trainTotal.lines.some((l) => l.status !== 'ok')) trainTotalError = true;
  } catch {
    trainTotal = null;
    trainTotalError = true;
  }

  const aTechNames = aTechIds.map((id) => catalog.core.techById[id]?.zh ?? `科技 ${id}`);
  const duelHref = buildFunDuelHref({
    civ,
    techIds: aTechIds,
    rows: fieldRows.map((r) => ({ uid: r.uid, qty: r.qty })),
    buildings: mixedBuildings,
  });
  const scaledTo2dDuelHref = buildFunDuelHref({
    civ,
    techIds: aTechIds,
    rows: scaledTo2dRows.map((r) => ({ uid: r.uid, qty: r.qty })),
    buildings: mixedBuildings,
  });
  const over200Draft = requestedFieldTotal != null && requestedFieldTotal > maxFieldTotal;
  const scalePlan: FunScalePlan = {
    beforeTotal: over200Draft ? baseFieldTotal : targetFieldTotal,
    afterTotal: scaledTo2dFieldTotal,
    beforeFromRecommended: over200Draft,
    beforeRows: over200Draft
      ? baseRows.map((r) => ({ uid: r.uid, baseQty: r.qty, qty: r.qty, baseRatioPct: Math.round((r.qty / baseFieldTotal) * 1000) / 10 }))
      : fieldRows,
    afterRows: scaledTo2dRows,
    afterEntityTotal: scaledTo2dFieldTotal + fixedEntityCount,
    duelHref: scaledTo2dDuelHref,
  };

  return {
    civ,
    route,
    baseRows,
    baseFieldTotal,
    minFieldTotal,
    maxFieldTotal,
    targetFieldTotal,
    isScaledFromDefault: targetFieldTotal !== baseFieldTotal,
    fieldRows,
    buildings,
    hasBuildings: buildings.length > 0,
    entityCounts,
    fixedEntityCount,
    max2dFieldTotal,
    overSim2dCap: entityCounts.entityTotal > FUN_SIM2D_CAP,
    trainTotal,
    trainTotalError,
    includesChemistryAuto,
    aTechIds,
    aTechNames,
    duelHref,
    scaledTo2dFieldTotal,
    scaledTo2dRows,
    scaledTo2dDuelHref,
    scalePlan,
  };
}
