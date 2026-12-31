import type { CivFormationRoute, FormationBatchEvaluation, FormationCatalog, ImperialGoldTierId } from '../../../domain/civFormations';
import { clampSaxonControlled, formatFrontlineParam, hasDetinetsEligibleRow } from '../../../domain/frontlineRoute';
import { FORMATION_AGE_DEFAULT_POP } from '../../../domain/formationBatchAlloc';
import type { FormationImperialSteadyRow, FormationImperialSteadySuccess } from '../../../domain/formationImperialSteady';
import type { FormationTrialPopQuery } from '../../../domain/formationBatchRoute';
import {
  formatQueueParam,
  type FormationBatchQuery,
  type FormationQueueQuery,
  type FormationQueueRowSpec,
  type FormationsSearchParams,
} from '../../../domain/formationRoute';
import {
  SPLIT_NO_FACILITY_MIN,
  shouldEmitExplicitZeroFeitoria,
} from '../../../domain/formationSplitBounds';
import {
  formatChurchAuraParam,
  formatFormationSteadySites,
  stripCivSpecificSteadyValues,
  type FormationSteadyQuery,
  type FormationSteadyQueryValues,
} from '../../../domain/formationSteadyRoute';
import { findFirstImperialTierTarget, minTotalForRouteLineup, type ProjectedFormationBundle } from './formationsLoader';

export function fmtVal(value: number): string {
  return value.toLocaleString('zh-CN', { maximumFractionDigits: 3 });
}

function normalizeZero(value: number): number {
  return Object.is(value, -0) || value === 0 ? 0 : value;
}

/** 补齐时长转分秒：先按秒四舍五入再拆分，不足 60 秒仅写秒，整分不加 0 秒，空值返回空串。 */
export function fmtDurationSec(minutes: number | null | undefined): string {
  if (minutes === null || minutes === undefined || !Number.isFinite(minutes)) return '';
  const totalSec = Math.max(0, Math.round(minutes * 60));
  if (totalSec < 60) return `${totalSec} 秒`;
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return secs === 0 ? `${mins} 分` : `${mins} 分 ${secs} 秒`;
}

/** 整数千分位展示（去 -0），仅用于显示不参与回算。 */
export function fmtInt(value: number): string {
  return normalizeZero(Math.round(value)).toLocaleString('zh-CN', { maximumFractionDigits: 0 });
}

/** 产速与占比展示：至多 1 位小数，去 -0。 */
export function fmtOneDec(value: number): string {
  const rounded = normalizeZero(Math.round(value * 10) / 10);
  return rounded.toLocaleString('zh-CN', { maximumFractionDigits: 1 });
}

/** 毫人口展示：整人口写整数，非整人口保留至多 1 位小数，去 -0。 */
export function fmtPopMilli(milli: number): string {
  const rounded = normalizeZero(Math.round(milli / 100) / 10);
  return rounded.toLocaleString('zh-CN', { maximumFractionDigits: 1 });
}

/** 人口值展示：整人口写整数，非整人口保留至多 1 位小数，去 -0。 */
export function fmtPopValue(value: number): string {
  const rounded = normalizeZero(Math.round(value * 10) / 10);
  return rounded.toLocaleString('zh-CN', { maximumFractionDigits: 1 });
}

/** 有符号百分点差值（至多 1 位小数，去 -0，负号用 U+2212）。 */
export function fmtSignedPp(value: number): string {
  const rounded = normalizeZero(Math.round(value * 10) / 10);
  if (rounded === 0) return '0 pp';
  const abs = Math.abs(rounded).toLocaleString('zh-CN', { maximumFractionDigits: 1 });
  return rounded > 0 ? `+${abs} pp` : `−${abs} pp`;
}

export function formatSteadyPaceShort(paceMinutes: 4.5 | 3 | 2): string {
  if (paceMinutes === 4.5) return '稳健 4 分 30 秒';
  if (paceMinutes === 2) return '激战 2 分';
  return '常规 3 分';
}

export function formatSteadyModeBadge(values: Pick<FormationSteadyQueryValues, 'mode' | 'paceMinutes'>): string {
  if (values.mode === 'split') return '按农军人口';
  if (values.mode === 'bldg') return '按建筑座数';
  if (values.paceMinutes === 4.5) return '稳健 · 4 分 30 秒目标';
  if (values.paceMinutes === 2) return '激战 · 2 分目标';
  return '常规 · 3 分目标';
}

export function isImperialBudgetSameAsSteady(total: number, steady: FormationImperialSteadySuccess): boolean {
  return Math.round(total * 1000) === steady.heroPopMilli + steady.remainingPopMilli;
}

export interface PopulationDiffDescriptor {
  readonly isSimple: boolean;
  readonly showUsed: boolean;
  readonly showQty: boolean;
  readonly showUnspent: boolean;
  readonly unspentReason: '已达上限' | '不足一整步' | null;
}

export function describePopulationDiff(input: {
  readonly targetMilli: number;
  readonly usedMilli: number;
  readonly unspentMilli: number;
  readonly totalQty: number;
  readonly hasHero: boolean;
  readonly allCapped: boolean;
}): PopulationDiffDescriptor {
  const qtyMilli = input.totalQty * 1000;
  const showUnspent = input.unspentMilli > 0;
  const showUsed = input.usedMilli !== input.targetMilli || showUnspent;
  const showQty = qtyMilli !== input.usedMilli || input.hasHero;
  const isSimple = !showUnspent && input.targetMilli === input.usedMilli && qtyMilli === input.usedMilli && !input.hasHero;
  const unspentReason = showUnspent ? (input.allCapped ? '已达上限' : '不足一整步') : null;
  return { isSimple, showUsed, showQty, showUnspent, unspentReason };
}

export function formatBuildingSummary(rows: readonly FormationImperialSteadyRow[]): string {
  const totals = new Map<string, number>();
  for (const row of rows) {
    if (row.paused || row.count <= 0) continue;
    totals.set(row.buildingZh, (totals.get(row.buildingZh) ?? 0) + row.count);
  }
  return [...totals.entries()].map(([name, count]) => `${fmtInt(count)} 座${name}`).join('、');
}

export function formatSteadyReseedNotice(steady: FormationImperialSteadySuccess): { primary: string; detail: string | null } | null {
  const reseed = steady.farmReseed;
  const fmtWoodPerMin = (v: number) => v.toFixed(2);
  if (steady.farmReseedClosed) {
    if (reseed.kind === 'zero-food') {
      return { primary: '已计入农田补种木耗闭环。', detail: '无需农田供粮，补种为 0。' };
    }
    if (reseed.kind === 'ok') {
      if (reseed.isPasture) {
        const animals = reseed.pastureAnimals ?? 9;
        return {
          primary: `牧场补种 ${fmtWoodPerMin(reseed.woodPerMin)} 木/分 · ${fmtInt(reseed.farmWoodCost)} 木 / ${fmtInt(reseed.foodPerFarm)} 食`,
          detail: `牧场补种 · 已计入总人数。直产 ${fmtInt(steady.baseVillagers)} 名 + 补种 ${fmtInt(steady.reseedVillagersApplied)} 名 = ${fmtInt(steady.villagers)} 名村民（畜牧季移 ${fmtInt(animals)} 只）。产食村民人数暂以农田速率代理，双牧民实收待实测。`,
        };
      }
      const mayanNote = reseed.mayanDatNote
        ? `按 .dat 资源持续 ×1.15（${fmtVal(reseed.foodPerFarm)} 粮/田）折算，客户端末次交粮取整未实测。`
        : '';
      return {
        primary: '已计入农田补种木耗闭环。',
        detail: `其中含补种伐木工 ${fmtInt(steady.reseedVillagersApplied)} 名，已计入总人数。${reseed.polishNote ? '未计入大庄园即时收获。' : ''}${mayanNote}`,
      };
    }
  }
  if (reseed.kind === 'zero-food') return null;
  if (reseed.kind === 'ok' && reseed.isPasture) {
    return {
      primary: `牧场补种 ${fmtWoodPerMin(reseed.woodPerMin)} 木/分 · ${fmtInt(reseed.farmWoodCost)} 木 / ${fmtInt(reseed.foodPerFarm)} 食`,
      detail: `牧场补种 · 另计。补种另需 ${fmtInt(reseed.villagers)} 名伐木工，未计入总人数。产食村民人数暂以农田速率代理，双牧民实收待实测。`,
    };
  }
  const primary = '与持续生产一致，不含农田补种。';
  if (reseed.kind === 'unmodeled-khitans') return { primary, detail: '缺少牧场储量数据，暂未估算补种木耗。' };
  if (reseed.kind === 'unmodeled-pending') return { primary, detail: '持久农田实收待核，暂不估算补种木耗。' };
  if (reseed.kind === 'unavailable') return { primary, detail: '暂无法估算补种木耗。' };
  const extraPopMilli = Math.max(0, reseed.referenceVillagerPopMilli - steady.villagerPopMilli);
  const armyBudgetMilli = steady.heroPopMilli + steady.remainingPopMilli;
  const mayanNote = reseed.mayanDatNote
    ? `按 .dat 资源持续 ×1.15（${fmtVal(reseed.foodPerFarm)} 粮/田）折算，客户端末次交粮取整未实测。`
    : '';
  if (extraPopMilli > armyBudgetMilli) {
    return {
      primary,
      detail: `补种另需约 ${fmtInt(reseed.villagers)} 名伐木工，当前余军不足以预留。${mayanNote}`,
    };
  }
  return {
    primary,
    detail: `补种另需约 ${fmtInt(reseed.villagers)} 名伐木工，预留后余军少 ${fmtPopMilli(extraPopMilli)} 人口。${reseed.polishNote ? '未计入大庄园即时收获。' : ''}${mayanNote}`,
  };
}

export interface BatchSearchInput {
  readonly total: number;
  readonly age?: 2 | 3 | 4;
  readonly unlockTechIds?: readonly number[];
  readonly costTechIds?: readonly number[];
  readonly saxonTcCastles?: number;
  readonly explicitTotal?: boolean;
}

export function batchToSearchParams(input: BatchSearchInput, options: { readonly fullShare?: boolean } = {}): Partial<FormationsSearchParams> {
  const full = options.fullShare === true;
  const defaultTotal = FORMATION_AGE_DEFAULT_POP[input.age ?? 4];
  const includeN = input.age === 4
    ? input.explicitTotal === true || (input.explicitTotal === undefined && input.total !== defaultTotal)
    : full || input.explicitTotal === true || input.total !== defaultTotal;
  const stc = clampSaxonControlled(input.saxonTcCastles);
  return {
    ...(includeN ? { n: input.total } : {}),
    ...(input.unlockTechIds?.length ? { unlock: [...input.unlockTechIds].sort((a, b) => a - b).join('.') } : {}),
    ...(input.costTechIds?.length ? { ctech: [...input.costTechIds].sort((a, b) => a - b).join('.') } : {}),
    ...(stc > 0 ? { stc } : {}),
  };
}

export function evaluationToBatchSearchParams(
  evaluation: FormationBatchEvaluation,
  options: { readonly fullShare?: boolean } = {},
): Partial<FormationsSearchParams> {
  return batchToSearchParams(
    {
      total: evaluation.total,
      age: evaluation.age,
      unlockTechIds: evaluation.activePaidUnlockIds,
      costTechIds: evaluation.activeCostTechIds,
      saxonTcCastles: evaluation.civ === 'Saxons' ? evaluation.saxonTcCastles : 0,
      explicitTotal: evaluation.hasExplicitTotal,
    },
    options,
  );
}

export function queueToSearchParams(
  rows: readonly FormationQueueRowSpec[] | undefined,
  defaultRows?: readonly FormationQueueRowSpec[],
  options: { readonly force?: boolean } = {},
): Partial<FormationsSearchParams> {
  if (!rows?.length) return {};
  if (options.force === true) return { queue: formatQueueParam(rows) };
  if (
    defaultRows &&
    defaultRows.length === rows.length &&
    rows.every((r, idx) => r.unit === defaultRows[idx]?.unit && r.building === defaultRows[idx]?.building && r.count === defaultRows[idx]?.count)
  ) {
    return {};
  }
  return { queue: formatQueueParam(rows) };
}

export function steadyToSearchParams(query: FormationSteadyQuery, civ?: string): Partial<FormationsSearchParams> {
  if (query.kind !== 'valid') return {};
  const v = query.values;
  const fc = formatChurchAuraParam(v.churchAura);
  const emitZeroFeit = shouldEmitExplicitZeroFeitoria({
    civ,
    mode: v.mode,
    splitVillagerPop: v.splitVillagerPop,
    feitoria: v.feitoria,
  });
  return {
    ...(v.mode !== 'pace' ? { sm: v.mode } : {}),
    ...(v.mode === 'pace' && v.paceMinutes !== 3 ? { pace: String(v.paceMinutes) } : {}),
    ...(v.mode === 'split' && v.splitVillagerPop !== 100 ? { sv: v.splitVillagerPop } : {}),
    ...(v.sites.length ? { sites: formatFormationSteadySites(v.sites) } : {}),
    ...(v.walk !== 3 ? { sw: v.walk } : {}),
    ...(v.farm !== 1 ? { sf: v.farm } : {}),
    ...(v.stech !== undefined ? { stech: v.stech === 'none' ? 'none' : v.stech.join('.') } : {}),
    ...(v.mahayana === false ? { maha: '0' } : {}),
    ...(v.closeFarmReseed ? { reseed: '1' } : {}),
    ...(v.relics > 0 ? { relics: v.relics } : {}),
    ...(v.atheism ? { ath: '1' } : {}),
    ...(v.feitoria > 0 ? { feit: v.feitoria } : emitZeroFeit ? { feit: 0 } : {}),
    ...(fc ? { fc } : {}),
    ...(v.millSheep > 0 ? { msheep: v.millSheep } : {}),
    ...(v.millCows > 0 ? { mcow: v.millCows } : {}),
    ...(v.tuntian ? { tuntian: '1' } : {}),
    ...(v.tuntianSoldiers > 0 ? { tunt: v.tuntianSoldiers } : {}),
    ...(v.vineyards ? { vin: '1' } : {}),
    ...(v.paperMoney ? { pm: '1' } : {}),
    ...(v.frontline?.length ? { fb: formatFrontlineParam(v.frontline) } : {}),
    ...(v.frontlineDetinets && hasDetinetsEligibleRow(v.frontline) ? { fb455: '1' } : {}),
  };
}

export function serializeBatchKey(query: FormationBatchQuery): string {
  if (query.kind === 'invalid') return `invalid:${query.reason}`;
  const v = query.values;
  const unlocks = v.unlockTechIds?.join('.') ?? '';
  const ctechs = v.costTechIds?.join('.') ?? '';
  const stc = clampSaxonControlled(v.saxonTcCastles);
  return `v:${v.hasExplicitTotal ? `explicit:${v.total ?? 'missing'}` : 'auto-or-default'}|${unlocks}|${ctechs}${stc > 0 ? `|stc=${stc}` : ''}`;
}

export function serializeQueueKey(query: FormationQueueQuery): string {
  if (query.kind === 'default') return 'default';
  if (query.kind === 'invalid') return `invalid:${query.reason}`;
  return `q:${formatQueueParam(query.rows)}`;
}

export function buildDisplayedFormationShareParams(input: {
  readonly activeCiv?: { readonly en: string };
  readonly activeRoute?: Pick<CivFormationRoute, 'age' | 'id'> | null;
  readonly canonicalPick: string;
  readonly displayedBundle: ProjectedFormationBundle | null;
  readonly steadyQuery?: FormationSteadyQuery;
  readonly trialPopQuery?: FormationTrialPopQuery;
}): FormationsSearchParams {
  const { activeCiv, activeRoute, canonicalPick, displayedBundle, steadyQuery, trialPopQuery } = input;
  if (!activeCiv || !activeRoute || !displayedBundle) return {};
  const prod = displayedBundle.batch.production;
  const activeQueue = prod.steady?.ok && prod.steady.mode === 'bldg' ? prod.activeQueue : prod.isCustomQueue ? prod.activeQueue : undefined;
  return buildFormationShareParams({
    civEn: activeCiv.en,
    age: activeRoute.age,
    routeId: activeRoute.id,
    canonicalPick,
    evaluation: displayedBundle.batch.evaluation,
    activeQueue,
    defaultQueue: displayedBundle.batch.production.defaultQueue,
    queueInvalid: Boolean(displayedBundle.batch.production.queueError),
    ...(steadyQuery ? { steadyQuery } : {}),
    ...(trialPopQuery ? { trialPopQuery } : {}),
  });
}

/** issue 2584: 以实际解析出的文明/时代/路线生成供给面板作用域键，避免缺省 URL 补全触发卸载。 */
export function resolveFormationSupplyScopeKey(civEn: string, age: 2 | 3 | 4, routeId: string | null | undefined): string {
  return civEn && routeId ? `${civEn}|${age}|${routeId}` : '';
}

/** issue 2584 / issue 2621: 切换文明/路线/分支/候选未重建队列时统一回退 bldg->pace，并按目标文明上限钳制 sv。 */
export function sanitizeSteadyValuesForLineupSwitch(
  values: FormationSteadyQueryValues,
  opts: { readonly civChanged: boolean; readonly nextCiv?: string; readonly lineupChanged: boolean; readonly nextMaxSplit?: number },
): FormationSteadyQueryValues {
  const base = opts.civChanged && opts.nextCiv ? stripCivSpecificSteadyValues(values, opts.nextCiv) : values;
  const maxSplit = opts.nextMaxSplit ?? 180;
  const strippedFeitoria = opts.civChanged && opts.nextCiv !== 'Portuguese' && values.feitoria > 0;
  let clampedSplit = base.splitVillagerPop;
  if (base.mode === 'split') {
    if (clampedSplit > maxSplit) clampedSplit = maxSplit;
    if ((strippedFeitoria || base.feitoria === 0) && opts.nextCiv !== 'Portuguese' && clampedSplit < SPLIT_NO_FACILITY_MIN) {
      clampedSplit = SPLIT_NO_FACILITY_MIN;
    }
  }
  if (!opts.lineupChanged) return clampedSplit === base.splitVillagerPop ? base : { ...base, splitVillagerPop: clampedSplit };
  return {
    ...base,
    splitVillagerPop: clampedSplit,
    mode: base.mode === 'bldg' ? 'pace' : base.mode,
    sites: [],
    stech: undefined,
    requiresQueue: false,
  };
}

export function buildFormationShareParams(input: {
  readonly civEn: string;
  readonly age: 2 | 3 | 4;
  readonly routeId: string;
  readonly canonicalPick: string;
  readonly evaluation?: FormationBatchEvaluation;
  readonly activeQueue?: readonly FormationQueueRowSpec[];
  readonly defaultQueue?: readonly FormationQueueRowSpec[];
  readonly queueInvalid?: boolean;
  readonly steadyQuery?: FormationSteadyQuery;
  readonly trialPopQuery?: FormationTrialPopQuery;
}): FormationsSearchParams {
  const isImperial = input.age === 4 || input.evaluation?.age === 4;
  const trialN = isImperial && input.trialPopQuery?.kind === 'valid' ? input.trialPopQuery.total : undefined;
  const stcVal = input.civEn === 'Saxons' && input.evaluation?.saxonTcCastles ? input.evaluation.saxonTcCastles : undefined;
  const batchParams =
    input.evaluation && !input.evaluation.linkError
      ? isImperial
        ? {
            ...(trialN !== undefined ? { n: trialN } : {}),
            ...(input.evaluation.activePaidUnlockIds.length ? { unlock: [...input.evaluation.activePaidUnlockIds].sort((a, b) => a - b).join('.') } : {}),
            ...(input.evaluation.activeCostTechIds.length ? { ctech: [...input.evaluation.activeCostTechIds].sort((a, b) => a - b).join('.') } : {}),
            ...(stcVal ? { stc: stcVal } : {}),
          }
        : evaluationToBatchSearchParams(input.evaluation, { fullShare: true })
      : {};
  return {
    civ: input.civEn,
    age: input.age,
    route: input.routeId,
    ...(input.canonicalPick ? { pick: input.canonicalPick } : {}),
    ...batchParams,
    ...(!input.queueInvalid && input.activeQueue?.length ? queueToSearchParams(input.activeQueue, input.defaultQueue, { force: input.steadyQuery?.kind === 'valid' && input.steadyQuery.values.mode === 'bldg' }) : {}),
    ...(input.steadyQuery && input.evaluation?.age === 4 ? steadyToSearchParams(input.steadyQuery, input.civEn) : {}),
  };
}

function stripStateKeys(state: unknown, keys: readonly string[]): unknown {
  if (!state || typeof state !== 'object') return state;
  const obj = state as Record<string, unknown>;
  if (!keys.some((k) => k in obj)) return state;
  const rest = { ...obj };
  for (const k of keys) delete rest[k];
  return Object.keys(rest).length > 0 ? rest : null;
}

export const stripFocusRouteState = (state: unknown) => stripStateKeys(state, ['focusFormationRoute', 'focusUnlockTechId']);
export const stripBackfillReceiptState = (state: unknown) => stripStateKeys(state, ['formationBackfillReceipt']);

export function buildFunShareParams(input: {
  readonly civEn: string;
  readonly isDetail: boolean;
  readonly routeId?: string;
  readonly isScaled: boolean;
  readonly targetFieldTotal?: number;
  readonly funCategory: import('../../../domain/formationRoute').FunCategoryFilter;
}): FormationsSearchParams {
  return {
    ...(input.civEn ? { civ: input.civEn } : {}),
    mode: 'fun',
    ...(input.isDetail && input.routeId ? { route: input.routeId } : {}),
    ...(input.isDetail && input.isScaled && input.targetFieldTotal !== undefined ? { n: input.targetFieldTotal } : {}),
    ...(!input.isDetail && input.funCategory !== 'all' ? { funCategory: input.funCategory } : {}),
  };
}

export function resolveTierSwitch(
  routes: readonly CivFormationRoute[],
  age: 2 | 3 | 4,
  rememberedTier: ImperialGoldTierId | null,
  catalog: FormationCatalog | null,
) {
  if (age === 4 && rememberedTier) {
    const target = findFirstImperialTierTarget(routes, rememberedTier, catalog);
    if (target) return { routeId: target.routeId, pick: target.pick || undefined, minTotal: target.minTotal };
  }
  return { routeId: undefined, pick: undefined, minTotal: minTotalForRouteLineup(routes.find((r) => r.age === age && r.candidate !== true), '', catalog) };
}
