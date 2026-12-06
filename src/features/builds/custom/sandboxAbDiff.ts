/**
 * 沙盘 A/B 全维度输入差分、文明连带剥离与三项低摩擦状态转移（issue 1953 · Rule 4 冻结契约）。
 * 零 React 依赖，纯函数可独立单测。
 */
import { civByEn } from '../../../data';
import { buildOrders } from '../../../data/buildOrders';
import {
  cloneHarassmentEvents,
  encodeHarassmentParam,
  summarizeHarassmentEvents,
} from '../../../domain/buildHarassment';
import { formatMapEnvLabel } from '../../../domain/buildMapEnv';
import type { CustomBuildOverrides, CustomMarketGoal, CustomPhase, FeudalTransitionGoal } from '../../../domain/customBuildPlanner';
import { freeProductionTechs } from '../../../domain/production';
import { AGE_SHORT_ZH } from '../../../domain/ratings';
import {
  cloneCustomBuildDraft,
  type CustomBuildDraft,
  type MilestoneGoalRow,
  type ProductionGoalRow,
} from './customBuildCodec';
import {
  ECO_TECH_IDS,
  normalizeCatalogBuilding,
  reconcileDraftForCivAge,
  type CustomPlannerDataContext,
} from './customBuildCatalog';
import { cloneFeudalTransition, cloneMarketGoal } from './customBuildCodecAdvanced';
import { supportsMapHerdChoice } from './customBuildHerdCodec';
import { cloneSandboxSide } from './sandboxAbPresets';
import type {
  SandboxAbState,
  SandboxCascadeAdjustment,
  SandboxDiffKey,
  SandboxInputDiffItem,
  SandboxInputDiffResult,
  SandboxKeepOnlyResult,
  SandboxSideConfig,
} from './sandboxAbTypes';

const ECO_TECH_SET = new Set<number>(ECO_TECH_IDS);
const LOOM_ZH: Record<CustomBuildDraft['loom'], string> = { none: '不开', dark: '黑暗末期', feudal: '封建' };
const HERD_ZH = { sheep: '8 羊', cow: '7 牛' } as const;
const OVERRIDE_SCALAR_LABELS: readonly (readonly [keyof Omit<CustomBuildOverrides, 'phaseSplits'>, string, string])[] = [
  ['feudalClickVils', '点封建村民数', '民'],
  ['feudalAddedVils', '封建补民数', '民'],
  ['castleAddedVils', '城堡补民数', '民'],
  ['stoneStartVil', '采石起始民', '民'],
  ['goldStartVil', '采金起始民', '民'],
  ['heavyBuilders', '重型建筑施工人数', '人'],
];
const PHASES: readonly CustomPhase[] = ['dark', 'feudal', 'castle', 'imperial'];
const PHASE_ZH: Record<CustomPhase, string> = { dark: '黑暗', feudal: '封建', castle: '城堡', imperial: '帝王' };
const RECONCILE_KEYS = new Set<SandboxDiffKey>([
  'civ',
  'mapEnv',
  'targetAge',
  'ecoTechs',
  'buildings',
  'tcVillagers',
  'militaryProduction',
  'feudalTransition',
  'market',
]);

const civZh = (en: string) => (en === 'Generic' ? '通用文明' : (civByEn(en)?.zh ?? en));
const boZh = (id: string) => buildOrders.find((b) => b.id === id)?.name.zh ?? id;
const buildingZh = (ctx: CustomPlannerDataContext, id: number) => ctx.core.buildingById[id]?.zh ?? `建筑 ${id}`;
const unitZh = (ctx: CustomPlannerDataContext, id: number) => ctx.core.unitById[id]?.zh ?? `单位 ${id}`;
const techZh = (ctx: CustomPlannerDataContext, id: number) => ctx.core.techById[id]?.zh ?? `科技 ${id}`;

function fmtMapEnv(mapId: string | null, tier: CustomBuildDraft['tier'], herd?: CustomBuildDraft['herd']): string {
  const base = formatMapEnvLabel(mapId, tier);
  if (mapId && herd && supportsMapHerdChoice(mapId) && herd === 'cow') {
    return `${base} · ${HERD_ZH[herd]}`;
  }
  return base;
}

function fmtEcoTechs(ctx: CustomPlannerDataContext, ids: readonly number[]): string {
  if (!ids.length) return '无';
  return [...ids]
    .sort((a, b) => a - b)
    .map((id) => techZh(ctx, id))
    .join('、');
}

function fmtBuildings(ctx: CustomPlannerDataContext, rows: readonly MilestoneGoalRow[]): string {
  if (!rows.length) return '无';
  return [...rows]
    .sort((a, b) => a.buildingId - b.buildingId)
    .map((r) => `${r.count} ${buildingZh(ctx, r.buildingId)}`)
    .join('、');
}

function fmtMilitary(ctx: CustomPlannerDataContext, rows: readonly ProductionGoalRow[]): string {
  if (!rows.length) return '无';
  return rows.map((r) => `${r.count} ${buildingZh(ctx, r.buildingId)} ${unitZh(ctx, r.unitId)}`).join('、');
}

function fmtFeudalTransition(ctx: CustomPlannerDataContext, ft: FeudalTransitionGoal | null): string {
  if (!ft) return '无';
  return `${ft.buildingCount} ${buildingZh(ctx, ft.buildingId)} ${ft.count} ${unitZh(ctx, ft.unitId)}`;
}

function fmtMarket(m: CustomMarketGoal): string {
  if (m.strategy === 'none') return '不使用市场';
  if (m.strategy === 'buy-stone-castle') return `用金买石拍堡 ${m.buyStoneLots ?? 2} 手`;
  if (m.strategy === 'sell-stone-fast-castle') {
    const s = m.sellStoneLots ?? 2;
    const f = m.buyFoodLots ?? 0;
    return f > 0 ? `卖初始石 ${s} 手 + 买食 ${f} 手` : `卖初始石抢升城 ${s} 手`;
  }
  return `自定义 ${m.orders?.length ?? 0} 项`;
}

const sameNumArr = (a: readonly number[], b: readonly number[]) => {
  const sa = [...a].sort((x, y) => x - y);
  const sb = [...b].sort((x, y) => x - y);
  return sa.length === sb.length && sa.every((v, i) => v === sb[i]);
};

const sameBuildings = (a: readonly MilestoneGoalRow[], b: readonly MilestoneGoalRow[]) => {
  const sa = [...a].sort((x, y) => x.buildingId - y.buildingId);
  const sb = [...b].sort((x, y) => x.buildingId - y.buildingId);
  return sa.length === sb.length && sa.every((v, i) => v.buildingId === sb[i]!.buildingId && v.count === sb[i]!.count);
};

const sameMilitary = (a: readonly ProductionGoalRow[], b: readonly ProductionGoalRow[]) =>
  a.length === b.length &&
  a.every((v, i) => v.unitId === b[i]!.unitId && v.buildingId === b[i]!.buildingId && v.count === b[i]!.count);

const sameFt = (a: FeudalTransitionGoal | null, b: FeudalTransitionGoal | null) => {
  if (!a && !b) return true;
  if (!a || !b) return false;
  return a.unitId === b.unitId && a.buildingId === b.buildingId && a.buildingCount === b.buildingCount && a.count === b.count;
};

const sameMarket = (a: CustomMarketGoal, b: CustomMarketGoal) => JSON.stringify(a) === JSON.stringify(b);

function fmtPhaseSplit(split: { food?: number; wood?: number; gold?: number; stone?: number } | undefined): string {
  if (!split) return '自动';
  return `${split.food ?? 0}/${split.wood ?? 0}/${split.gold ?? 0}/${split.stone ?? 0}`;
}

function diffOverrides(a: CustomBuildOverrides, b: CustomBuildOverrides): { labelZh: string; valueA: string; valueB: string } | null {
  const changed: { label: string; va: string; vb: string }[] = [];
  for (const [key, label, unit] of OVERRIDE_SCALAR_LABELS) {
    if (a[key] !== b[key]) {
      changed.push({
        label,
        va: a[key] === undefined ? '引擎推荐' : `${a[key]} ${unit}`,
        vb: b[key] === undefined ? '引擎推荐' : `${b[key]} ${unit}`,
      });
    }
  }
  const splitChangedPhases: CustomPhase[] = [];
  for (const phase of PHASES) {
    const sa = a.phaseSplits?.[phase];
    const sb = b.phaseSplits?.[phase];
    if (JSON.stringify(sa ?? null) !== JSON.stringify(sb ?? null)) {
      splitChangedPhases.push(phase);
    }
  }
  if (splitChangedPhases.length > 0) {
    changed.push({
      label: '阶段分民微调',
      va: splitChangedPhases.map((p) => `${PHASE_ZH[p]} ${fmtPhaseSplit(a.phaseSplits?.[p])}`).join('；'),
      vb: splitChangedPhases.map((p) => `${PHASE_ZH[p]} ${fmtPhaseSplit(b.phaseSplits?.[p])}`).join('；'),
    });
  }
  if (changed.length === 0) return null;
  if (changed.length === 1) {
    return { labelZh: changed[0]!.label, valueA: changed[0]!.va, valueB: changed[0]!.vb };
  }
  return {
    labelZh: `手动微调（${changed.length} 项）`,
    valueA: changed.map((c) => `${c.label} ${c.va}`).join('；'),
    valueB: changed.map((c) => `${c.label} ${c.vb}`).join('；'),
  };
}

function safeFreeEcoTechs(ctx: CustomPlannerDataContext, civ: string, age: CustomBuildDraft['targetAge']): Set<number> {
  if (civ === 'Generic') return new Set();
  let raw: Set<number>;
  try {
    raw = freeProductionTechs(ctx, { civ, age });
  } catch {
    raw = new Set();
  }
  const out = new Set<number>();
  for (const id of raw) {
    if (ECO_TECH_SET.has(id)) out.add(id);
  }
  if (civ === 'Muisca' && age >= 4) out.add(15);
  return out;
}

function buildCivCascade(
  ctx: CustomPlannerDataContext,
  origA: CustomBuildDraft,
  recA: CustomBuildDraft,
  recNotices: readonly string[],
  targetCiv: string,
): SandboxCascadeAdjustment[] {
  const cascade: SandboxCascadeAdjustment[] = [];
  const bCivZh = civZh(targetCiv);
  const normalizedPairs = new Set<string>();
  const addNormalized = (origId: number, normId: number) => {
    const key = `${origId}:${normId}`;
    if (normalizedPairs.has(key)) return;
    normalizedPairs.add(key);
    cascade.push({
      kind: 'normalized_building',
      textZh: `「${buildingZh(ctx, origId)}」已按${bCivZh}规范化为「${buildingZh(ctx, normId)}」`,
      affectsTarget: false,
    });
  };

  const recBuildingIds = new Set(recA.buildings.map((r) => r.buildingId));
  for (const row of origA.buildings) {
    const normId = normalizeCatalogBuilding(targetCiv, row.buildingId);
    if (normId !== row.buildingId && recBuildingIds.has(normId)) {
      addNormalized(row.buildingId, normId);
    } else if (!recBuildingIds.has(normId)) {
      cascade.push({
        kind: 'removed_building',
        textZh: `「${buildingZh(ctx, row.buildingId)}」在${bCivZh}不可用，已自动移除`,
        affectsTarget: true,
      });
    }
  }

  for (const row of origA.militaryProduction) {
    const normBld = normalizeCatalogBuilding(targetCiv, row.buildingId);
    const matched = recA.militaryProduction.some((r) => r.unitId === row.unitId && r.buildingId === normBld);
    if (matched) {
      if (normBld !== row.buildingId) addNormalized(row.buildingId, normBld);
    } else {
      cascade.push({
        kind: 'removed_unit',
        textZh: `「${unitZh(ctx, row.unitId)}」在${bCivZh}不可训练，已自动移除`,
        affectsTarget: true,
      });
    }
  }

  if (origA.feudalTransition && !recA.feudalTransition) {
    cascade.push({
      kind: 'removed_unit',
      textZh: `封建过渡兵种「${unitZh(ctx, origA.feudalTransition.unitId)}」在${bCivZh}不可训练，已自动关闭`,
      affectsTarget: true,
    });
  }

  const recTechSet = new Set(recA.ecoTechs);
  for (const techId of origA.ecoTechs) {
    if (!recTechSet.has(techId)) {
      cascade.push({
        kind: 'removed_tech',
        textZh: `「${techZh(ctx, techId)}」在${bCivZh}不可用，已自动移除`,
        affectsTarget: false,
      });
    }
  }

  const freeA = safeFreeEcoTechs(ctx, origA.civ, origA.targetAge);
  const freeB = safeFreeEcoTechs(ctx, targetCiv, origA.targetAge);
  for (const id of [...freeB].sort((x, y) => x - y)) {
    if (!freeA.has(id)) {
      cascade.push({
        kind: 'free_tech_diff',
        textZh: `${bCivZh}免费获得「${techZh(ctx, id)}」`,
        affectsTarget: false,
      });
    }
  }
  for (const id of [...freeA].sort((x, y) => x - y)) {
    if (!freeB.has(id)) {
      cascade.push({
        kind: 'free_tech_diff',
        textZh: `${bCivZh}不再免费获得「${techZh(ctx, id)}」`,
        affectsTarget: false,
      });
    }
  }

  if ((origA.civ === 'Huns') !== (targetCiv === 'Huns')) {
    cascade.push({
      kind: 'reconcile_notice',
      textZh: '匈奴无需建造房屋（自动造房已由文明特性豁免）',
      affectsTarget: false,
    });
  }

  for (const notice of recNotices) {
    const alreadyCovered =
      notice.includes('已从落地建筑移除') ||
      notice.includes('已从持续产兵中移除') ||
      notice.includes('已从过程经济科技移除') ||
      notice.includes('已自动关闭封建过渡');
    if (!alreadyCovered && !cascade.some((c) => c.textZh === notice)) {
      cascade.push({ kind: 'reconcile_notice', textZh: notice, affectsTarget: false });
    }
  }
  return cascade;
}

export function diffSandboxInputs(
  ctx: CustomPlannerDataContext,
  sideA: SandboxSideConfig,
  sideB: SandboxSideConfig,
  lastChangedKey: SandboxDiffKey | null = null,
): SandboxInputDiffResult {
  const rawItems: { key: SandboxDiffKey; labelZh: string; valueA: string; valueB: string }[] = [];
  const cascade: SandboxCascadeAdjustment[] = [];

  if (sideA.kind !== sideB.kind) {
    rawItems.push({
      key: 'kind',
      labelZh: '推演口径',
      valueA: sideA.kind === 'preset' ? '经典步骤实算' : '自由推演',
      valueB: sideB.kind === 'preset' ? '经典步骤实算' : '自由推演',
    });
    const civA = sideA.kind === 'preset' ? sideA.civ : sideA.draft.civ;
    const civB = sideB.kind === 'preset' ? sideB.civ : sideB.draft.civ;
    if (civA !== civB) rawItems.push({ key: 'civ', labelZh: '文明', valueA: civZh(civA), valueB: civZh(civB) });
    const mapA = sideA.kind === 'preset' ? sideA.mapId : sideA.draft.mapId;
    const tierA = sideA.kind === 'preset' ? sideA.tier : sideA.draft.tier;
    const mapB = sideB.kind === 'preset' ? sideB.mapId : sideB.draft.mapId;
    const tierB = sideB.kind === 'preset' ? sideB.tier : sideB.draft.tier;
    if (mapA !== mapB || (mapA !== null && tierA !== tierB)) {
      rawItems.push({ key: 'mapEnv', labelZh: '地图与站距', valueA: formatMapEnvLabel(mapA, tierA), valueB: formatMapEnvLabel(mapB, tierB) });
    }
    const distA = sideA.kind === 'preset' ? sideA.dist : sideA.draft.dist;
    const distB = sideB.kind === 'preset' ? sideB.dist : sideB.draft.dist;
    if (distA !== distB) rawItems.push({ key: 'dist', labelZh: '走路距离', valueA: `${distA} 格`, valueB: `${distB} 格` });
    const houseA = sideA.kind === 'preset' ? sideA.house : sideA.draft.house;
    const houseB = sideB.kind === 'preset' ? sideB.house : sideB.draft.house;
    if (houseA !== houseB) rawItems.push({ key: 'house', labelZh: '自动造房', valueA: houseA ? '开' : '关', valueB: houseB ? '开' : '关' });
  } else if (sideA.kind === 'preset' && sideB.kind === 'preset') {
    if (sideA.boId !== sideB.boId) {
      rawItems.push({ key: 'boId', labelZh: '预置场景', valueA: boZh(sideA.boId), valueB: boZh(sideB.boId) });
    }
    if (sideA.civ !== sideB.civ) {
      rawItems.push({ key: 'civ', labelZh: '文明', valueA: civZh(sideA.civ), valueB: civZh(sideB.civ) });
      if ((sideA.civ === 'Huns') !== (sideB.civ === 'Huns')) {
        cascade.push({
          kind: 'reconcile_notice',
          textZh: '匈奴无需建造房屋（自动造房已由文明特性豁免）',
          affectsTarget: false,
        });
      }
    }
    if (sideA.mapId !== sideB.mapId || (sideA.mapId !== null && sideA.tier !== sideB.tier)) {
      rawItems.push({
        key: 'mapEnv',
        labelZh: '地图与站距',
        valueA: formatMapEnvLabel(sideA.mapId, sideA.tier),
        valueB: formatMapEnvLabel(sideB.mapId, sideB.tier),
      });
    }
    if (sideA.dist !== sideB.dist) {
      rawItems.push({ key: 'dist', labelZh: '走路距离', valueA: `${sideA.dist} 格`, valueB: `${sideB.dist} 格` });
    }
    const skipHunsHouse = (sideA.civ === 'Huns' || sideB.civ === 'Huns') && sideA.civ !== sideB.civ;
    if (sideA.house !== sideB.house && !skipHunsHouse && !(sideA.civ === 'Huns' && sideB.civ === 'Huns')) {
      rawItems.push({ key: 'house', labelZh: '自动造房', valueA: sideA.house ? '开' : '关', valueB: sideB.house ? '开' : '关' });
    }
  } else if (sideA.kind === 'custom' && sideB.kind === 'custom') {
    const a = sideA.draft;
    const b = sideB.draft;
    let base = a;
    if (a.civ !== b.civ) {
      rawItems.push({ key: 'civ', labelZh: '文明', valueA: civZh(a.civ), valueB: civZh(b.civ) });
      const rec = reconcileDraftForCivAge(ctx, { ...cloneCustomBuildDraft(a), civ: b.civ });
      base = rec.draft;
      cascade.push(...buildCivCascade(ctx, a, rec.draft, rec.notices, b.civ));
    }
    const mapDiffers = base.mapId !== b.mapId || (base.mapId !== null && base.tier !== b.tier);
    if (mapDiffers) {
      rawItems.push({
        key: 'mapEnv',
        labelZh: '地图与站距',
        valueA: fmtMapEnv(base.mapId, base.tier, base.herd),
        valueB: fmtMapEnv(b.mapId, b.tier, b.herd),
      });
    } else if (supportsMapHerdChoice(base.mapId) && supportsMapHerdChoice(b.mapId) && base.herd !== b.herd) {
      rawItems.push({ key: 'herd', labelZh: '起始牲畜', valueA: HERD_ZH[base.herd], valueB: HERD_ZH[b.herd] });
    }
    if (base.deer !== b.deer) rawItems.push({ key: 'deer', labelZh: '推鹿', valueA: `${base.deer} 鹿`, valueB: `${b.deer} 鹿` });
    if (base.dist !== b.dist) rawItems.push({ key: 'dist', labelZh: '走路距离', valueA: `${base.dist} 格`, valueB: `${b.dist} 格` });
    const skipHunsHouse = (a.civ === 'Huns' || b.civ === 'Huns') && a.civ !== b.civ;
    if (base.house !== b.house && !skipHunsHouse && !(a.civ === 'Huns' && b.civ === 'Huns')) {
      rawItems.push({ key: 'house', labelZh: '自动造房', valueA: base.house ? '开' : '关', valueB: b.house ? '开' : '关' });
    }
    if (base.targetAge !== b.targetAge) {
      rawItems.push({
        key: 'targetAge',
        labelZh: '目标时代',
        valueA: `${AGE_SHORT_ZH[base.targetAge]!}时代`,
        valueB: `${AGE_SHORT_ZH[b.targetAge]!}时代`,
      });
    }
    if (base.loom !== b.loom) rawItems.push({ key: 'loom', labelZh: '织布机', valueA: LOOM_ZH[base.loom], valueB: LOOM_ZH[b.loom] });
    if (!sameNumArr(base.ecoTechs, b.ecoTechs)) {
      rawItems.push({
        key: 'ecoTechs',
        labelZh: '经济科技',
        valueA: fmtEcoTechs(ctx, base.ecoTechs),
        valueB: fmtEcoTechs(ctx, b.ecoTechs),
      });
    }
    if (!sameBuildings(base.buildings, b.buildings)) {
      rawItems.push({
        key: 'buildings',
        labelZh: '落地建筑',
        valueA: fmtBuildings(ctx, base.buildings),
        valueB: fmtBuildings(ctx, b.buildings),
      });
    }
    if (base.tcVillagers !== b.tcVillagers) {
      rawItems.push({
        key: 'tcVillagers',
        labelZh: '城镇中心产民',
        valueA: `${base.tcVillagers} 座 TC`,
        valueB: `${b.tcVillagers} 座 TC`,
      });
    }
    if (!sameMilitary(base.militaryProduction, b.militaryProduction)) {
      rawItems.push({
        key: 'militaryProduction',
        labelZh: '持续产兵',
        valueA: fmtMilitary(ctx, base.militaryProduction),
        valueB: fmtMilitary(ctx, b.militaryProduction),
      });
    }
    if (!sameFt(base.feudalTransition, b.feudalTransition)) {
      rawItems.push({
        key: 'feudalTransition',
        labelZh: '封建过渡',
        valueA: fmtFeudalTransition(ctx, base.feudalTransition),
        valueB: fmtFeudalTransition(ctx, b.feudalTransition),
      });
    }
    if (!sameMarket(base.market, b.market)) {
      rawItems.push({ key: 'market', labelZh: '市场策略', valueA: fmtMarket(base.market), valueB: fmtMarket(b.market) });
    }
    if (base.maintenance !== b.maintenance) {
      rawItems.push({
        key: 'maintenance',
        labelZh: '维护木耗',
        valueA: base.maintenance ? '计入' : '不计入',
        valueB: b.maintenance ? '计入' : '不计入',
      });
    }
    const ovDiff = diffOverrides(base.overrides, b.overrides);
    if (ovDiff) {
      rawItems.push({ key: 'overrides', ...ovDiff });
    }
  }

  const evA = sideA.kind === 'preset' ? (sideA.harassmentEvents ?? []) : sideA.draft.harassmentEvents;
  const evB = sideB.kind === 'preset' ? (sideB.harassmentEvents ?? []) : sideB.draft.harassmentEvents;
  if (encodeHarassmentParam(evA) !== encodeHarassmentParam(evB)) {
    rawItems.push({
      key: 'harassment',
      labelZh: '外部骚扰情景',
      valueA: summarizeHarassmentEvents(evA),
      valueB: summarizeHarassmentEvents(evB),
    });
  }

  const effectiveLastKey =
    lastChangedKey && rawItems.some((item) => item.key === lastChangedKey) ? lastChangedKey : (rawItems.at(-1)?.key ?? null);
  const items: SandboxInputDiffItem[] = rawItems.map((item) => ({
    ...item,
    isLastChanged: rawItems.length >= 2 && item.key === effectiveLastKey,
  }));
  const count = items.length;
  const status = count === 0 ? 'identical' : count === 1 ? 'single' : 'multi';
  const keepableKey = sideA.kind === sideB.kind && count >= 2 ? effectiveLastKey : null;
  const targetChanged = cascade.some((c) => c.affectsTarget);

  return {
    status,
    items,
    count,
    cascade,
    targetChanged,
    singleChangedItem: count === 1 ? items[0]! : null,
    keepableKey,
  };
}

export function resetVariantToBaseline(state: SandboxAbState): SandboxAbState {
  return {
    ...state,
    sideB: cloneSandboxSide(state.sideA),
    lastChangedKey: null,
  };
}

export function promoteVariantToBaseline(state: SandboxAbState): SandboxAbState {
  const promoted = cloneSandboxSide(state.sideB);
  return {
    ...state,
    sideA: promoted,
    sideB: cloneSandboxSide(promoted),
    lastChangedKey: null,
  };
}

export function keepOnlyLastChangedVar(ctx: CustomPlannerDataContext, state: SandboxAbState): SandboxKeepOnlyResult {
  if (state.sideA.kind !== state.sideB.kind) {
    return { state, notices: [] };
  }
  const diff = diffSandboxInputs(ctx, state.sideA, state.sideB, state.lastChangedKey);
  if (diff.status !== 'multi' || !diff.keepableKey) {
    return { state, notices: [] };
  }
  const keepKey = diff.keepableKey;

  if (state.sideA.kind === 'preset' && state.sideB.kind === 'preset') {
    const baseEv = cloneHarassmentEvents(state.sideA.harassmentEvents);
    const nextB = { ...state.sideA, ...(baseEv.length ? { harassmentEvents: baseEv } : { harassmentEvents: undefined }) };
    if (keepKey === 'boId') nextB.boId = state.sideB.boId;
    else if (keepKey === 'civ') nextB.civ = state.sideB.civ;
    else if (keepKey === 'mapEnv') {
      nextB.mapId = state.sideB.mapId;
      nextB.tier = state.sideB.tier;
    } else if (keepKey === 'dist') nextB.dist = state.sideB.dist;
    else if (keepKey === 'house') nextB.house = state.sideB.house;
    else if (keepKey === 'harassment') {
      const evB = cloneHarassmentEvents(state.sideB.harassmentEvents);
      nextB.harassmentEvents = evB.length ? evB : undefined;
    }
    return {
      state: { ...state, sideB: nextB, lastChangedKey: keepKey },
      notices: [],
    };
  }

  if (state.sideA.kind === 'custom' && state.sideB.kind === 'custom') {
    const nextDraft = cloneCustomBuildDraft(state.sideA.draft);
    const b = state.sideB.draft;
    if (keepKey === 'civ') nextDraft.civ = b.civ;
    else if (keepKey === 'mapEnv') {
      nextDraft.mapId = b.mapId;
      nextDraft.tier = b.tier;
      nextDraft.herd = supportsMapHerdChoice(b.mapId) ? b.herd : 'sheep';
    } else if (keepKey === 'herd') nextDraft.herd = b.herd;
    else if (keepKey === 'deer') nextDraft.deer = b.deer;
    else if (keepKey === 'dist') nextDraft.dist = b.dist;
    else if (keepKey === 'house') nextDraft.house = b.house;
    else if (keepKey === 'targetAge') nextDraft.targetAge = b.targetAge;
    else if (keepKey === 'loom') nextDraft.loom = b.loom;
    else if (keepKey === 'ecoTechs') nextDraft.ecoTechs = [...b.ecoTechs];
    else if (keepKey === 'buildings') nextDraft.buildings = b.buildings.map((x) => ({ ...x }));
    else if (keepKey === 'tcVillagers') nextDraft.tcVillagers = b.tcVillagers;
    else if (keepKey === 'militaryProduction') nextDraft.militaryProduction = b.militaryProduction.map((x) => ({ ...x }));
    else if (keepKey === 'feudalTransition') nextDraft.feudalTransition = cloneFeudalTransition(b.feudalTransition);
    else if (keepKey === 'market') nextDraft.market = cloneMarketGoal(b.market);
    else if (keepKey === 'maintenance') nextDraft.maintenance = b.maintenance;
    else if (keepKey === 'overrides') nextDraft.overrides = cloneCustomBuildDraft(b).overrides;
    else if (keepKey === 'harassment') nextDraft.harassmentEvents = cloneHarassmentEvents(b.harassmentEvents);

    let finalDraft = nextDraft;
    let notices: string[] = [];
    if (RECONCILE_KEYS.has(keepKey)) {
      const rec = reconcileDraftForCivAge(ctx, nextDraft);
      finalDraft = rec.draft;
      notices = rec.notices;
    }
    return {
      state: {
        ...state,
        sideB: { ...state.sideA, draft: finalDraft, savedId: undefined },
        lastChangedKey: keepKey,
      },
      notices,
    };
  }

  return { state, notices: [] };
}
