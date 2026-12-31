/** 帝王稳态农军模式状态裁决、草稿校验与原串替换辅助（零 core / eco / production 依赖）。 */
import type { FormationImperialSteadySuccess } from '../../../domain/formationImperialSteady';
import {
  computeSplitTargetBounds,
  validateSplitTarget,
  type SplitTargetBounds,
} from '../../../domain/formationSplitBounds';
import type { FormationQueueRowSpec } from '../../../domain/formationRoute';
import type { FormationSteadyMode, FormationSteadyQueryValues, FormationSteadySiteSpec, FormationSteadyTechOverride } from '../../../domain/formationSteadyRoute';
import type { FrontlineBuildingRow } from '../../../domain/frontlineRoute';
import type { GatherRes } from '../../../domain/realCost';
import { fmtInt, fmtPopMilli } from './formationQueryParams';

export interface FormationSteadyControlPatch {
  readonly mode?: FormationSteadyMode;
  readonly paceMinutes?: 4.5 | 3 | 2;
  readonly splitVillagerPop?: number;
  readonly sites?: readonly FormationSteadySiteSpec[];
  readonly walk?: number;
  readonly farm?: number;
  readonly stech?: FormationSteadyTechOverride | 'default';
  readonly mahayana?: boolean;
  readonly closeFarmReseed?: boolean;
  readonly relics?: number;
  readonly atheism?: boolean;
  readonly feitoria?: number;
  readonly churchAura?: readonly GatherRes[];
  readonly millSheep?: number;
  readonly millCows?: number;
  readonly tuntian?: boolean;
  readonly tuntianSoldiers?: number;
  readonly vineyards?: boolean;
  readonly paperMoney?: boolean;
  readonly frontline?: readonly FrontlineBuildingRow[];
  readonly frontlineDetinets?: boolean;
  readonly queueRows?: readonly FormationQueueRowSpec[];
}

export function buildNextSteadyValues(
  cur: FormationSteadyQueryValues,
  patch: FormationSteadyControlPatch,
  convertedSites: readonly FormationSteadySiteSpec[] | undefined,
  clampedSplit: number | undefined,
): FormationSteadyQueryValues {
  const nextMode = patch.mode ?? cur.mode;
  return {
    mode: nextMode,
    paceMinutes: patch.paceMinutes ?? cur.paceMinutes,
    splitVillagerPop: patch.splitVillagerPop ?? clampedSplit ?? cur.splitVillagerPop,
    sites: nextMode === 'bldg' ? [] : patch.sites ?? convertedSites ?? cur.sites,
    walk: patch.walk ?? cur.walk,
    farm: patch.farm ?? cur.farm,
    ...(patch.stech === 'default' ? {} : patch.stech !== undefined ? { stech: patch.stech } : cur.stech !== undefined ? { stech: cur.stech } : {}),
    ...(patch.mahayana !== undefined ? { mahayana: patch.mahayana } : cur.mahayana !== undefined ? { mahayana: cur.mahayana } : {}),
    closeFarmReseed: patch.closeFarmReseed ?? cur.closeFarmReseed,
    relics: patch.relics ?? cur.relics,
    atheism: patch.atheism ?? cur.atheism,
    feitoria: patch.feitoria ?? cur.feitoria,
    churchAura: patch.churchAura ?? cur.churchAura,
    millSheep: patch.millSheep ?? cur.millSheep,
    millCows: patch.millCows ?? cur.millCows,
    tuntian: patch.tuntian ?? cur.tuntian,
    tuntianSoldiers: patch.tuntianSoldiers ?? cur.tuntianSoldiers,
    vineyards: patch.vineyards ?? cur.vineyards,
    paperMoney: patch.paperMoney ?? cur.paperMoney,
    frontline: patch.frontline ?? cur.frontline ?? [],
    frontlineDetinets: patch.frontlineDetinets ?? cur.frontlineDetinets ?? false,
    requiresQueue: nextMode === 'bldg',
  };
}

export function evaluateSteadyDraftState(input: {
  readonly isImperial: boolean;
  readonly mode: FormationSteadyMode | undefined;
  readonly rawSplitDraftValue: string | null;
  readonly steadyBounds: SplitTargetBounds | null;
  readonly steadyMaxSplit: number;
  readonly effectiveQueue: readonly FormationQueueRowSpec[];
  readonly countDrafts: Readonly<Record<number, string>>;
}) {
  const { isImperial, mode, rawSplitDraftValue, steadyBounds, steadyMaxSplit, effectiveQueue, countDrafts } = input;
  const steadySplitInvalid = Boolean(
    isImperial &&
    mode === 'split' &&
    rawSplitDraftValue !== null &&
    (steadyBounds
      ? steadyBounds.canFieldArmy && !isValidSplitDraft(rawSplitDraftValue, steadyBounds)
      : !/^\d+$/.test(rawSplitDraftValue.trim()) || Number(rawSplitDraftValue.trim()) < 20 || Number(rawSplitDraftValue.trim()) > steadyMaxSplit),
  );
  const steadyDraftRows = effectiveQueue.map((row) => {
    const raw = countDrafts[row.unit];
    if (raw === undefined) return { unit: row.unit, value: row.count, valid: true };
    const trimmed = raw.trim();
    const ok = /^\d+$/.test(trimmed) && Number(trimmed) >= 0 && Number(trimmed) <= 100;
    return { unit: row.unit, value: ok ? Number(trimmed) : -1, valid: ok };
  });
  const steadyCountInvalid = isImperial && steadyDraftRows.some((item) => !item.valid);
  const steadyAllPausedDraft = isImperial && steadyDraftRows.length > 0 && steadyDraftRows.every((item) => item.valid && item.value === 0);
  const steadyDraftError = steadySplitInvalid
    ? `请输入 ${steadyBounds?.minSplit ?? 20}–${steadyBounds?.maxSplit ?? steadyMaxSplit} 的整数。`
    : steadyAllPausedDraft
      ? '请至少保留一路大于 0 座建筑。草稿未生效，当前显示与下方测算仍为上次有效结果。'
      : steadyCountInvalid
        ? '请输入 0 至 100 的整数建筑座数。草稿未生效，当前显示与下方测算仍为上次有效结果。'
        : null;
  return { steadySplitInvalid, steadyCountInvalid, steadyAllPausedDraft, steadyDraftError };
}

export function resolveFallbackQueueRows(
  defaultQueue: readonly FormationQueueRowSpec[],
  rowSites: readonly { readonly unitId: number; readonly allowedSites: readonly number[] }[],
  sites: readonly FormationSteadySiteSpec[],
): FormationQueueRowSpec[] {
  return defaultQueue.map((row) => {
    const override = sites.find((s) => s.unit === row.unit);
    const allowed = rowSites.find((s) => s.unitId === row.unit)?.allowedSites ?? [];
    return override && allowed.includes(override.building) ? { ...row, building: override.building } : row;
  });
}

export const SPLIT_QUICK_PRESETS = [100, 120, 130] as const;

export type SplitDisplayKind =
  | 'ok'
  | 'hero-only'
  | 'facility-full'
  | 'pool-below-min-army'
  | 'draft-error'
  | 'split-exceeds-pool'
  | 'split-below-min'
  | 'split-zero-vil-short'
  | 'building-insufficient-army'
  | 'building-unreachable';

export interface SplitDisplayState {
  readonly kind: SplitDisplayKind;
  readonly topTitle: string;
  readonly topTone: 'ok' | 'bad' | 'warn';
  readonly isBlocked: boolean;
  readonly isDraftError: boolean;
  readonly showJumpButton: boolean;
  readonly costBlockedText: string | null;
}

export function boundsFromSteady(steady: FormationImperialSteadySuccess): SplitTargetBounds {
  return computeSplitTargetBounds({
    popCapMilli: steady.popCapMilli,
    heroPopMilli: steady.heroPopMilli,
    facilityPopMilli: steady.facilityPopMilli,
    fishingShipPopMilli: steady.fishingShipPopMilli,
    minExactMilli: steady.minExactMilli,
  });
}

export function isValidSplitDraft(raw: string, bounds: SplitTargetBounds): boolean {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return false;
  const n = Number(trimmed);
  return Number.isSafeInteger(n) && n >= bounds.minSplit && n <= bounds.maxSplit;
}

/** 单源裁决顶部结论与补兵安排插槽显示态：满池高于草稿错，草稿错高于深链阻断。 */
export function resolveSplitDisplayState(input: {
  readonly mode: FormationSteadyMode;
  readonly steady: FormationImperialSteadySuccess;
  readonly bounds: SplitTargetBounds;
  readonly rawSplitDraftValue: string | null;
}): SplitDisplayState {
  const { mode, steady, bounds, rawSplitDraftValue } = input;
  if (!bounds.canFieldArmy) {
    const isFull = bounds.facilityPopMilli >= bounds.popCapMilli;
    return isFull
      ? {
          kind: 'facility-full',
          topTitle: '大商站已占满人口上限',
          topTone: 'warn',
          isBlocked: true,
          isDraftError: false,
          showJumpButton: true,
          costBlockedText: '大商站已占满人口上限，请减少座数后再核费。',
        }
      : {
          kind: 'pool-below-min-army',
          topTitle: '没有足够的军队人口',
          topTone: 'warn',
          isBlocked: true,
          isDraftError: false,
          showJumpButton: true,
          costBlockedText: '可用人口不足以编齐最低编制，请减少占用人口的供给后再核费。',
        };
  }
  if (mode === 'split' && rawSplitDraftValue !== null && !isValidSplitDraft(rawSplitDraftValue, bounds)) {
    return {
      kind: 'draft-error',
      topTitle: '村民目标待修正',
      topTone: 'bad',
      isBlocked: true,
      isDraftError: true,
      showJumpButton: true,
      costBlockedText: '请先修正目标村民人口后再核费。',
    };
  }
  if (mode === 'split' && steady.blockReason === 'split-exceeds-pool') {
    return {
      kind: 'split-exceeds-pool',
      topTitle: '村民目标超出可用上限',
      topTone: 'bad',
      isBlocked: true,
      isDraftError: false,
      showJumpButton: true,
      costBlockedText: '村民目标超出可用上限，请调整目标后再核费。',
    };
  }
  if (mode === 'split' && steady.blockReason === 'split-below-min') {
    return {
      kind: 'split-below-min',
      topTitle: '村民目标低于下限',
      topTone: 'bad',
      isBlocked: true,
      isDraftError: false,
      showJumpButton: true,
      costBlockedText: '村民目标低于无设施下限，请修改目标后再核费。',
    };
  }
  if (mode === 'split' && steady.blockReason === 'split-zero-vil-short') {
    return {
      kind: 'split-zero-vil-short',
      topTitle: '仅靠大商站无法持续补兵',
      topTone: 'warn',
      isBlocked: true,
      isDraftError: false,
      showJumpButton: true,
      costBlockedText: '仅靠大商站无法维持各路满产，请增加村民目标后再核费。',
    };
  }
  if (steady.status === 'unreachable') {
    return {
      kind: 'building-unreachable',
      topTitle: `满产需 ${fmtInt(steady.villagers)} 名村民，稳态余军不足。`,
      topTone: 'bad',
      isBlocked: true,
      isDraftError: false,
      showJumpButton: true,
      costBlockedText: '稳态余军不足，减少建筑座数后再核费。',
    };
  }
  if (steady.status === 'insufficient-army') {
    return {
      kind: 'building-insufficient-army',
      topTitle: '余军不足以编齐各路，请减少建筑座数。',
      topTone: 'bad',
      isBlocked: true,
      isDraftError: false,
      showJumpButton: true,
      costBlockedText: '稳态余军不足，减少建筑座数后再核费。',
    };
  }
  if (steady.status === 'hero-only') {
    return {
      kind: 'hero-only',
      topTitle: '仅有固定英雄，无需持续补兵。',
      topTone: 'ok',
      isBlocked: false,
      isDraftError: false,
      showJumpButton: false,
      costBlockedText: null,
    };
  }
  return {
    kind: 'ok',
    topTitle: '',
    topTone: 'ok',
    isBlocked: false,
    isDraftError: false,
    showJumpButton: false,
    costBlockedText: null,
  };
}

export function isCommittedSplitInRange(committedSplit: number, bounds: SplitTargetBounds): boolean {
  return validateSplitTarget(committedSplit, bounds).ok;
}

/** 仅原地替换原查询串中的 sv，完整保留文明、路线、解锁、座数与无关参数。 */
export function buildSplitClampSearch(search: string, nextSplit: number): string {
  const params = new URLSearchParams(search);
  params.set('sv', String(nextSplit));
  const encoded = params.toString();
  return encoded ? `?${encoded}` : '';
}

/** 毫人口精确展示：整人口不带小数；小数位不为零时保留至多 3 位不截断。 */
export function fmtPopMilliExact(milli: number): string {
  if (milli % 100 === 0) return fmtPopMilli(milli);
  const rounded = Object.is(milli, -0) || milli === 0 ? 0 : Math.round(milli) / 1000;
  return rounded.toLocaleString('zh-CN', { maximumFractionDigits: 3 });
}
